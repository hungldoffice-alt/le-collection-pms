'use client';
import { fmtDate } from '@lc/shared';
import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { DateInput } from '@/components/pms/date-input';
import { GuardButton } from '@/components/pms/guard-button';
import { propertyShort } from '@/components/pms/property';
import { vnd, type Property, type Supplier, type SupplierPayables } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { attachInvoices, loadSupplierPayables, settle } from './actions';

const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const digits = (v: string) => v.replace(/\D/g, '');
const money = (v: bigint | string) => `${vnd(String(v))}\u00a0đ`;
const METHOD_VI = { CASH: 'tiền mặt', BANK: 'chuyển khoản' } as const;
type Invoice = SupplierPayables['invoices'][number];
const no = (i: Invoice) => `${i.serial}/${i.invoiceNo}`;
/** "A, B, C và 4 hoá đơn khác": đủ để nhận ra mà hộp xác nhận không dài quá màn hình */
const names = (list: Invoice[]) => (list.length <= 5 ? list.map(no).join(', ') : `${list.slice(0, 4).map(no).join(', ')} và ${list.length - 4} hoá đơn khác`);

/**
 * Trả nhà cung cấp theo hoá đơn (giảm phải trả 331). Chọn nhà cung cấp thì hiện hoá đơn chưa trả để tích; số tiền là tổng các hoá đơn
 * đã tích, hỏi lại trước khi ghi. Không tích hoá đơn nào thì gõ số tiền: khoản trả không gắn hoá đơn (trả trước, trả một phần).
 * Hoá đơn đã được trả bằng một khoản chi ghi từ trước thì "Ghi nhận đã trả", không ghi thêm tiền.
 * Thu tiền đối tác không ghi ở đây: lập phiếu thu ở Công nợ phải thu để hoá đơn công nợ được cấn trừ (máy chủ cũng từ chối).
 */
export function SettlementForm({ suppliers, props, chainWide, defaultProperty }: { suppliers: Supplier[]; props: Property[]; chainWide: boolean; defaultProperty: string }) {
  const [f, setF] = useState({ partnerId: '', method: 'BANK' as 'BANK' | 'CASH', amount: '', postingDate: today(), propertyId: defaultProperty || (chainWide ? '' : props[0]?.id ?? ''), description: '', nonCashPaymentRef: '' });
  const [picked, setPicked] = useState<string[]>([]);
  const [carrier, setCarrier] = useState('');
  const [attachRef, setAttachRef] = useState('');
  const [data, setData] = useState<SupplierPayables | null>(null);
  const [load, setLoad] = useState({ busy: false, error: '' });
  const [tick, setTick] = useState(0);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [pending, start] = useTransition();
  const ask = useConfirm();

  // Nạp công nợ của nhà cung cấp mỗi khi đổi nhà cung cấp, đổi cơ sở, hoặc vừa ghi xong (tick)
  useEffect(() => {
    if (!f.partnerId) {
      setData(null);
      setLoad({ busy: false, error: '' });
      return;
    }
    let stale = false;
    setLoad({ busy: true, error: '' });
    loadSupplierPayables(f.partnerId, f.propertyId || undefined)
      .then((r) => {
        if (stale) return;
        const d = r.data;
        if (r.error || !d) {
          setData(null);
          setLoad({ busy: false, error: r.error ?? 'Không nạp được công nợ của nhà cung cấp.' });
          return;
        }
        setData(d);
        setLoad({ busy: false, error: '' });
        // hoá đơn đang tích mà không còn trong danh sách (vừa được trả, đổi cơ sở) thì bỏ tích
        setPicked((p) => p.filter((id) => d.invoices.some((i) => i.id === id && !i.blocked)));
        setCarrier((c) => (d.payments.some((x) => x.entryId === c) ? c : d.payments.at(-1)?.entryId ?? ''));
      })
      .catch(() => {
        if (stale) return;
        setData(null);
        setLoad({ busy: false, error: 'Không nạp được công nợ của nhà cung cấp. Kiểm tra mạng rồi bấm Nạp lại.' });
      });
    return () => {
      stale = true;
    };
  }, [f.partnerId, f.propertyId, tick]);

  const supplier = suppliers.find((s) => s.id === f.partnerId);
  const invoices = data?.invoices ?? [];
  const open = invoices.filter((i) => !i.blocked);
  const sel = invoices.filter((i) => picked.includes(i.id));
  const sum = sel.reduce((a, i) => a + BigInt(i.payable), 0n);
  const retention = sel.reduce((a, i) => a + BigInt(i.retention), 0n);
  const big = sel.filter((i) => i.needsNonCash);
  const bigVat = big.reduce((a, i) => a + BigInt(i.vat), 0n);
  const unlinked = data ? BigInt(data.unlinked) : 0n;
  // số dư sổ cái chỉ có khi người xem có quyền sổ sách toàn công ty
  const balance = data?.ledgerBalance != null ? BigInt(data.ledgerBalance) : null;
  const owed = balance === null ? null : balance > 0n ? balance : 0n;
  const unbilled = data?.unbilled != null ? BigInt(data.unbilled) : 0n;
  const amount = sel.length ? sum : BigInt(f.amount || '0');
  const pay = data?.payments.find((p) => p.entryId === carrier);
  const canAttach = sel.length > 0 && unlinked > 0n && sum <= unlinked && !!data?.payments.length;
  /** có tiền đã trả chưa gắn hoá đơn nhưng ít hơn các hoá đơn đang tích: nhiều khả năng là hoá đơn trả làm nhiều lần */
  const partPaid = sel.length > 0 && unlinked > 0n && sum > unlinked;
  const ref = f.nonCashPaymentRef.trim();
  const carrierRef = attachRef.trim();
  const overdue = (i: Invoice) => i.dueDate < today();
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const run = <T,>(fn: () => Promise<{ error?: string; data?: T }>, ok: (d: T) => string) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      if (r.error) setMsg({ text: r.error, bad: true });
      else {
        setMsg({ text: ok(r.data as T), bad: false });
        setPicked([]);
        setF((x) => ({ ...x, amount: '', description: '', nonCashPaymentRef: '' }));
        setAttachRef('');
      }
      // số liệu trên máy chủ có thể đã đổi (kể cả khi bị từ chối vì người khác vừa trả): nạp lại
      setTick((t) => t + 1);
    });

  const submitPay = async () => {
    if (!supplier || !data) return;
    const cashBig = f.method === 'CASH' && big.length > 0;
    const warnUnlinked = sel.length > 0 && unlinked > 0n;
    const how = `bằng ${METHOD_VI[f.method]}, ngày ${fmtDate(f.postingDate)}`;
    const subject = `${supplier.code} · ${supplier.name}`;
    const ok = sel.length
      ? await ask({
          action: 'ap.settle',
          subject,
          details: [
            `Trả ${money(sum)} ${how}.`,
            `${sel.length} hoá đơn được ghi đã trả: ${names(sel)}.`,
            retention > 0n && `Đã trừ ${money(retention)} tiền giữ lại bảo hành chưa đến hạn trả.`,
            cashBig && <span className="font-medium text-destructive">Trả tiền mặt hoá đơn từ {money(data.threshold)} ({names(big)}): thuế GTGT đầu vào {money(bigVat)} không được khấu trừ và không tính chi phí được trừ. Phần mềm ghi bút toán chuyển số thuế này vào chi phí.</span>,
            warnUnlinked && <span className="font-medium text-destructive">Sổ cái cho thấy đã trả hoặc đã cấn trừ cho nhà cung cấp này {money(unlinked)} mà chưa gắn hoá đơn nào. {partPaid ? `Nếu khoản đó là tiền trả một phần cho hoá đơn đang chọn thì quay lại: trả phần còn thiếu ${money(sum - unlinked)} không gắn hoá đơn rồi bấm Ghi nhận đã trả.` : 'Nếu khoản đó đã trả cho hoá đơn đang chọn thì quay lại và bấm Ghi nhận đã trả, không trả lần nữa.'}</span>,
            'Trả nhầm thì một kế toán khác đảo phiếu chi ở Sổ nhật ký, hoá đơn trở lại chưa trả.',
          ].filter(Boolean),
          confirmLabel: `Trả ${money(sum)}`,
          danger: cashBig || warnUnlinked,
        })
      : await ask({
          action: 'ap.settle_unlinked',
          subject,
          details: [
            `Trả ${money(amount)} ${how}.`,
            'Không hoá đơn nào được ghi đã trả. Dùng khi trả trước, trả một phần, trả tiền giữ lại bảo hành hoặc công nợ không có hoá đơn trong phần mềm.',
            open.length > 0 && `Nhà cung cấp đang có ${open.length} hoá đơn chưa trả, tổng ${money(open.reduce((a, i) => a + BigInt(i.payable), 0n))}. Trả cho hoá đơn nào thì quay lại tích hoá đơn đó.`,
            owed !== null && amount > owed && `Sổ cái chỉ còn phải trả ${money(owed)}: phần vượt thành tiền trả trước.`,
          ].filter(Boolean),
          confirmLabel: `Trả ${money(amount)}, không gắn hoá đơn`,
        });
    if (!ok) return;
    run(
      () =>
        settle({
          partnerType: 'SUPPLIER', partnerId: f.partnerId, method: f.method, amount: amount.toString(), postingDate: f.postingDate,
          propertyId: f.propertyId || undefined, description: f.description.trim() || undefined,
          nonCashPaymentRef: f.method === 'BANK' && ref ? ref : undefined,
          ...(sel.length ? { purchaseInvoiceIds: sel.map((i) => i.id), acknowledgeCashNonDeductible: cashBig || undefined, acknowledgeUnlinkedPayment: warnUnlinked || undefined } : {}),
        }),
      (d) => `Đã lập ${d.voucherNo}${sel.length ? `, ${sel.length} hoá đơn ghi đã trả` : ', không gắn hoá đơn nào'}`,
    );
  };

  const submitAttach = async () => {
    if (!supplier || !data || !pay) return;
    const cashBig = pay.method === 'CASH' && big.length > 0;
    const ok = await ask({
      action: 'ap.settle_attach',
      subject: `${supplier.code} · ${supplier.name}`,
      details: [
        `${sel.length} hoá đơn (${names(sel)}), tổng ${money(sum)}, được ghi đã trả theo chứng từ ${pay.voucherNo} ngày ${fmtDate(pay.date)} (${METHOD_VI[pay.method]}).`,
        'Không ghi thêm tiền, không thêm phiếu chi: số dư phải trả trên sổ cái giữ nguyên.',
        cashBig && <span className="font-medium text-destructive">Chứng từ đứng tên là phiếu chi tiền mặt, hoá đơn từ {money(data.threshold)} ({names(big)}): thuế GTGT đầu vào {money(bigVat)} không được khấu trừ. Phần mềm ghi bút toán chuyển số thuế này vào chi phí, ngày {fmtDate(pay.date)}.</span>,
        'Ghi nhận nhầm thì phải đảo chứng từ chi đó ở Sổ nhật ký rồi ghi lại.',
      ].filter(Boolean),
      confirmLabel: 'Ghi nhận đã trả',
      danger: cashBig,
      reversible: false,
    });
    if (!ok) return;
    run(
      () => attachInvoices(pay.entryId, { purchaseInvoiceIds: sel.map((i) => i.id), nonCashPaymentRef: pay.method === 'BANK' && carrierRef ? carrierRef : undefined, acknowledgeCashNonDeductible: cashBig || undefined }),
      (d) => `Đã ghi nhận ${d.attached} hoá đơn đã trả theo ${d.voucherNo}, không ghi thêm tiền`,
    );
  };

  const needRefPay = f.method === 'BANK' && big.length > 0;
  const needRefAttach = canAttach && pay?.method === 'BANK' && big.length > 0;
  const refHint = 'số chứng từ chuyển khoản (ít nhất 4 ký tự)';
  const notReady = load.busy ? 'Đang nạp công nợ của nhà cung cấp, chờ một chút rồi bấm lại.' : load.error ? 'Chưa nạp được công nợ của nhà cung cấp: bấm Nạp lại ở trên.' : null;

  return (
    <div className="space-y-3">
      <div className="space-y-3 rounded-lg border border-border p-3 text-sm" data-testid="supplier-payment">
        <div className="font-medium">Trả nhà cung cấp</div>
        <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 xl:grid-cols-1">
          <label>Nhà cung cấp
            <select aria-label="Nhà cung cấp" className={ui.input} value={f.partnerId} onChange={(e) => { setPicked([]); setMsg(null); setF({ ...f, partnerId: e.target.value }); }}>
              <option value="">Chọn nhà cung cấp</option>
              {suppliers.filter((x) => x.isActive).map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}
            </select>
          </label>
          <label>Cơ sở
            <select className={ui.input} value={f.propertyId} onChange={(e) => { setPicked([]); setF({ ...f, propertyId: e.target.value }); }}>
              {chainWide && <option value="">Văn phòng công ty (mọi cơ sở)</option>}
              {props.map((p) => <option key={p.id} value={p.id}>{propertyShort(p.id, props)}</option>)}
            </select>
          </label>
        </div>

        {f.partnerId && load.busy && !data && <p className="text-xs text-muted-foreground" role="status">Đang nạp công nợ của nhà cung cấp…</p>}
        {load.error && (
          <div className="space-y-1" role="alert">
            <p className="text-xs text-destructive">{load.error}</p>
            <button type="button" className={ui.small} onClick={() => setTick((t) => t + 1)}>Nạp lại</button>
          </div>
        )}

        {data && (
          <div className={cn('space-y-3', load.busy && 'opacity-60')} aria-busy={load.busy}>
            {balance !== null && data.unpaidTotal !== null && (
              <div className="rounded-lg bg-muted px-3 py-2 text-xs">
                {f.propertyId && <p className="mb-1 text-muted-foreground">Công nợ với nhà cung cấp, tính toàn công ty</p>}
                <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                  <dt>Sổ cái còn phải trả (TK 331)</dt><dd className="text-right font-semibold tabular-nums" data-testid="ledger-balance">{money(balance)}</dd>
                  <dt>Hoá đơn chưa trả</dt><dd className="text-right tabular-nums">{money(data.unpaidTotal)}</dd>
                </dl>
              </div>
            )}
            {unlinked > 0n && (
              <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs" data-testid="unlinked-note">
                Sổ cái đã ghi trả hoặc cấn trừ <b className="tabular-nums">{money(unlinked)}</b> cho nhà cung cấp này mà chưa gắn hoá đơn nào (trả trước, trả theo cách cũ không chọn hoá đơn, cấn trừ bồi thường, hoá đơn đã trả rồi bị huỷ). Hoá đơn nào đã được trả bằng khoản đó thì tích rồi bấm Ghi nhận đã trả, không trả lần nữa.
                {data.payments.length === 0 && (
                  <span className="mt-1 block">
                    {f.propertyId
                      ? `Ở ${propertyShort(f.propertyId, props)} không có phiếu chi nào của khoản đó: chứng từ ghi ở cơ sở khác hoặc văn phòng công ty, kế toán nơi đó mới ghi nhận được.`
                      : 'Khoản đó không phải phiếu chi hay báo nợ nên chưa có chứng từ đứng tên.'}
                  </span>
                )}
              </p>
            )}
            {unbilled > 0n && (
              <p className="text-xs text-muted-foreground">
                Sổ cái còn phải trả nhiều hơn tổng hoá đơn chưa trả {money(unbilled)}: phần này không có hoá đơn trong phần mềm (số dư đầu kỳ nhập bằng chứng từ tay, mua tài sản ghi nợ, hàng đang đi đường, tiền giữ lại bảo hành đã đến hạn). Trả phần đó thì không tích hoá đơn.
              </p>
            )}

            {invoices.length === 0 ? (
              <p className={ui.empty}>Không có hoá đơn chưa trả{f.propertyId ? ` ở ${propertyShort(f.propertyId, props)}` : ''}. Trả trước thì gõ số tiền bên dưới.</p>
            ) : (
              <fieldset className="space-y-1">
                <legend className="flex w-full items-center justify-between gap-2 text-xs">
                  <span className="font-medium">Tích hoá đơn được trả</span>
                  {open.length > 1 && <button type="button" className={cn(ui.link, '-mr-2')} onClick={() => setPicked(sel.length === open.length ? [] : open.map((i) => i.id))}>{sel.length === open.length ? 'Bỏ chọn hết' : 'Chọn hết'}</button>}
                </legend>
                <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                  {invoices.map((i) => (
                    <li key={i.id}>
                      <label className={cn('flex min-h-11 items-start gap-2 px-2 py-2', i.blocked ? 'text-muted-foreground' : 'cursor-pointer hover:bg-muted')}>
                        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={picked.includes(i.id)} disabled={!!i.blocked} onChange={() => toggle(i.id)} aria-label={`Hoá đơn ${no(i)}, ${money(i.payable)}`} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-medium tabular-nums">{no(i)}</span>
                            <span className="shrink-0 font-semibold tabular-nums">{money(i.payable)}</span>
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            <span className={cn(overdue(i) && !i.blocked && 'font-medium text-destructive')}>Hạn {fmtDate(i.dueDate)}{overdue(i) ? ', quá hạn' : ''}</span>
                            {!f.propertyId && ` · ${propertyShort(i.propertyId, props)}`} · {i.description}
                          </span>
                          {i.needsNonCash && !i.blocked && <span className="block text-xs text-warning">Từ {money(data.threshold)}: chuyển khoản cần số chứng từ, trả tiền mặt mất khấu trừ thuế</span>}
                          {BigInt(i.retention) > 0n && <span className="block text-xs text-muted-foreground">Tổng hoá đơn {money(i.total)}, giữ lại bảo hành {money(i.retention)} chưa đến hạn trả</span>}
                          {i.blocked && <span className="block text-xs text-destructive">Chưa trả được: {i.blocked}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                {partPaid && (
                  <p className="text-xs text-muted-foreground" data-testid="part-paid-hint">
                    Hoá đơn đã tích tổng {money(sum)}, nhiều hơn {money(unlinked)} đã trả chưa gắn hoá đơn. Nếu khoản đó là tiền trả một phần cho các hoá đơn này: bỏ tích, trả phần còn thiếu {money(sum - unlinked)} không gắn hoá đơn, rồi tích lại và bấm Ghi nhận đã trả.
                  </p>
                )}
                {data.invoiceCount > invoices.length && <p className="text-xs text-muted-foreground">Đang hiện {invoices.length} hoá đơn đến hạn sớm nhất trên tổng {data.invoiceCount} hoá đơn chưa trả. Trả xong các hoá đơn này thì danh sách hiện tiếp.</p>}
              </fieldset>
            )}
          </div>
        )}

        {canAttach && data && (
          <div className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-xs" data-testid="attach-box">
            <p className="text-sm font-medium">Đã trả các hoá đơn này bằng khoản chi ghi từ trước?</p>
            <p>Ghi nhận theo chứng từ chi đó. Không ghi thêm tiền, số dư phải trả trên sổ cái giữ nguyên.</p>
            <label className="block">Chứng từ chi đứng tên
              <select aria-label="Chứng từ chi đứng tên" className={ui.input} value={carrier} onChange={(e) => setCarrier(e.target.value)}>
                {data.payments.map((p) => <option key={p.entryId} value={p.entryId}>{p.voucherNo} · {fmtDate(p.date)} · {METHOD_VI[p.method]} · {vnd(p.amount)} đ</option>)}
              </select>
            </label>
            {needRefAttach && (
              <label className="block">Số chứng từ chuyển khoản (bắt buộc: có hoá đơn từ {money(data.threshold)})
                <input className={ui.input} placeholder="Số tham chiếu trên uỷ nhiệm chi, sao kê" value={attachRef} onChange={(e) => setAttachRef(e.target.value)} maxLength={80} />
              </label>
            )}
            <GuardButton disabled={pending} blocked={notReady} missing={[!pay && 'chứng từ chi đứng tên', needRefAttach && carrierRef.length < 4 && refHint]} className={cn(ui.primary, 'w-full')} onClick={submitAttach}>Ghi nhận đã trả, không ghi thêm tiền</GuardButton>
          </div>
        )}
        {canAttach && <p className="pt-1 text-xs font-medium">Hoặc trả thêm tiền mới cho các hoá đơn đã tích</p>}

        <div className="grid grid-cols-2 gap-2 text-xs">
          <label>Hình thức<select className={ui.input} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as 'BANK' | 'CASH' })}><option value="BANK">Chuyển khoản (112)</option><option value="CASH">Tiền mặt (111)</option></select></label>
          <label>Ngày hạch toán<DateInput className={ui.input} value={f.postingDate} onChange={(e) => setF({ ...f, postingDate: e.target.value })} /></label>
          {sel.length > 0 ? (
            <div className="col-span-2 rounded-lg bg-muted px-3 py-2" data-testid="pay-total">
              <div className="flex items-baseline justify-between gap-2"><span>Số tiền trả, tổng {sel.length} hoá đơn đã tích</span><b className="text-base tabular-nums">{money(sum)}</b></div>
              {retention > 0n && <div className="text-muted-foreground">Đã trừ {money(retention)} tiền giữ lại bảo hành</div>}
            </div>
          ) : (
            <label className="col-span-2">Số tiền (trả không gắn hoá đơn)<input className={ui.input} inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: digits(e.target.value).replace(/^0+/, '').slice(0, 15) })} /></label>
          )}
        </div>
        {f.method === 'BANK' && (
          <label className="block text-xs">Số chứng từ chuyển khoản{needRefPay && data ? ` (bắt buộc: có hoá đơn từ ${money(data.threshold)})` : ''}
            <input className={ui.input} placeholder="Số tham chiếu trên uỷ nhiệm chi, sao kê" value={f.nonCashPaymentRef} onChange={(e) => setF({ ...f, nonCashPaymentRef: e.target.value })} maxLength={80} />
          </label>
        )}
        {f.method === 'BANK' && data?.supplier.bankAccount && <p className="text-xs text-muted-foreground">Tài khoản nhận: <span className="tabular-nums text-foreground">{data.supplier.bankAccount}</span></p>}
        {f.method === 'CASH' && big.length > 0 && data && <p className="text-xs text-warning">Hoá đơn từ {money(data.threshold)} trả tiền mặt không được khấu trừ thuế GTGT đầu vào và không tính chi phí được trừ. Phần mềm hỏi lại trước khi ghi.</p>}
        <input className={ui.input} placeholder="Diễn giải (tuỳ chọn)" aria-label="Diễn giải (tuỳ chọn)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={300} />
        {amount > 0n && <p className="text-xs text-muted-foreground">Nợ 331 / Có {f.method === 'CASH' ? '1111' : '1121'}: {money(amount)}</p>}
        <GuardButton
          disabled={pending}
          blocked={f.partnerId ? notReady : null}
          missing={[!f.partnerId && 'nhà cung cấp', !sel.length && !f.amount && 'số tiền, hoặc tích hoá đơn được trả', needRefPay && ref.length < 4 && refHint]}
          className={cn(canAttach ? ui.ghost : ui.primary, 'w-full')}
          onClick={submitPay}
        >
          {sel.length ? `Trả ${money(sum)} cho ${sel.length} hoá đơn` : 'Ghi sổ trả tiền'}
        </GuardButton>

        {msg && <p role={msg.bad ? 'alert' : 'status'} className={cn('text-xs', msg.bad ? 'text-destructive' : 'text-success')}>{msg.text}</p>}
      </div>
      <div className="rounded-lg border border-border p-3 text-sm">
        <div className="font-medium">Thu tiền đối tác</div>
        <p className="mt-1 text-xs text-muted-foreground">Không ghi ở khung này nữa. Lập phiếu thu ở Công nợ phải thu để tiền được cấn vào hoá đơn công nợ: hạn mức, nhắc nợ và sao kê của đối tác mới tính đúng.</p>
        <Link href="/ar?tab=receipts" className={cn(ui.link, '-ml-2')}>Lập phiếu thu ở Công nợ phải thu</Link>
      </div>
    </div>
  );
}
