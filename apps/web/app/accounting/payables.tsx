import { DEDUCTIBILITY_LABEL, fmtDate } from '@lc/shared';
import Link from 'next/link';
import { vnd, type Aging, type LedgerAccountRow, type PartnerBalances, type PartnerLedger, type Property, type PurchaseInvoiceRow, type Supplier } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { CancelInvoiceButton, PurchaseInvoiceForm, SupplierForm } from './payables-client';
import { SettlementForm } from './supplier-payment';
import { ExportButtons } from '@/components/pms/export-buttons';
import { AddSheet } from '@/components/pms/add-sheet';
import { ui } from '@/lib/ui';
import { propertyShort } from '@/components/pms/property';

const dmy = (s: string | null | undefined) => fmtDate(s);
const n = (s: string) => (s === '0' ? '' : vnd(s));
const ACCOUNTS = [['131', 'Phải thu khách hàng'], ['331', 'Phải trả người bán'], ['334', 'Phải trả người lao động'], ['3388', 'Phải trả khác (SC)'], ['1388', 'Phải thu khác'], ['141', 'Tạm ứng']] as const;
const MATCH_VI: Record<string, string> = { MATCHED: 'Khớp PO, nhập kho', VARIANCE: 'Lệch đối chiếu: chặn trả', VARIANCE_APPROVED: 'Đã duyệt chênh lệch' };
const TYPE_VI: Record<string, string> = { AGENT: 'Đối tác', SUPPLIER: 'Nhà cung cấp', EMPLOYEE: 'Nhân viên', GUEST: 'Khách', NONE: '' };

/** Tab Công nợ: tổng hợp theo đối tượng, sổ chi tiết một đối tượng, tuổi nợ; trả nhà cung cấp (thu tiền đối tác lập ở Công nợ phải thu). */
export async function Partners(p: { from: string; to: string; pid: string; account: string; view: string; partnerType?: string; partnerId?: string; link: (x: Record<string, string>) => string; props: Property[]; chainWide: boolean }) {
  const scope: Record<string, string> = p.pid ? { propertyId: p.pid } : {};
  const qs = new URLSearchParams({ account: p.account, from: p.from, to: p.to, ...scope }).toString();
  const suppliers = await api<Supplier[]>('/accounting/suppliers');
  const chips = (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {ACCOUNTS.map(([a, label]) => <Link key={a} href={p.link({ account: a, view: p.view })} className={cn('rounded-full border px-3 py-1 text-xs', a === p.account ? 'border-brand bg-brand text-brand-fg' : 'border-border')} title={label}>{a} {label}</Link>)}
      <span className="mx-1 text-muted-foreground">|</span>
      {/* Hai nút đổi cách xem cùng kiểu chip với hàng tài khoản: trên màn hình cảm ứng cao 44px (trước là chữ 19px, khó bấm) */}
      <Link href={p.link({ account: p.account, view: 'summary' })} aria-current={p.view !== 'aging' ? 'page' : undefined} className={cn('rounded-full border px-3 py-1 text-xs', p.view !== 'aging' ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>Tổng hợp</Link>
      {(p.account === '131' || p.account === '331') && <Link href={p.link({ account: p.account, view: 'aging' })} aria-current={p.view === 'aging' ? 'page' : undefined} className={cn('rounded-full border px-3 py-1 text-xs', p.view === 'aging' ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>Tuổi nợ</Link>}
    </div>
  );
  let body: React.ReactNode;
  if (p.partnerType) {
    const lq = new URLSearchParams({ account: p.account, from: p.from, to: p.to, partnerType: p.partnerType, ...(p.partnerId ? { partnerId: p.partnerId } : {}), ...scope }).toString();
    const b = await api<PartnerLedger>(`/accounting/partner-ledger?${lq}`);
    body = (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <h2 className="font-medium">Sổ chi tiết công nợ TK {b.account.code}: {b.partner.name}</h2>
          <div className="flex gap-2"><Link className="rounded-md border border-border px-3 py-1.5" href={p.link({ account: p.account })}>← Tổng hợp</Link><ExportButtons href={`/accounting/export/partner-ledger?${lq}`} csv /></div>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Ngày</th><th>Số CT</th><th>Diễn giải</th><th>Đối ứng</th><th className="text-right">Nợ</th><th className="text-right">Có</th><th className="px-3 text-right">Số dư</th></tr></thead>
            <tbody>
              <tr className="border-t border-border font-medium"><td className="px-3 py-1.5" colSpan={6}>Số dư đầu kỳ</td><td className="px-3 text-right tabular-nums">{vnd(b.opening)}</td></tr>
              {b.rows.map((r, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="px-3 py-1 text-xs">{dmy(r.date)}</td><td className="font-mono text-xs">{r.voucherNo}</td><td className="text-xs">{r.description}</td><td className="font-mono text-xs">{r.contra.join(', ')}</td>
                  <td className="text-right tabular-nums">{n(r.debit)}</td><td className="text-right tabular-nums">{n(r.credit)}</td><td className="px-3 text-right tabular-nums">{vnd(r.balance)}</td>
                </tr>
              ))}
              {b.truncated && <tr className="border-t border-border bg-warning/10"><td className="px-3 py-2 text-sm" colSpan={7} data-testid="book-truncated">Kỳ này có {(b.total ?? 0).toLocaleString('vi-VN')} dòng, màn hình hiện {b.rows.length.toLocaleString('vi-VN')} dòng đầu. Cộng phát sinh và số dư cuối kỳ bên dưới đã tính trên toàn bộ dòng. Bấm tải file để có đủ từng dòng, hoặc thu hẹp khoảng ngày.</td></tr>}
              <tr className="border-t-2 border-border font-medium"><td className="px-3 py-1.5" colSpan={4}>Cộng phát sinh</td><td className="text-right tabular-nums">{vnd(b.totals.debit)}</td><td className="text-right tabular-nums">{vnd(b.totals.credit)}</td><td /></tr>
              <tr className="font-semibold"><td className="px-3 py-1.5" colSpan={6}>Số dư cuối kỳ ({b.account.normalSide === 'DEBIT' ? 'dư Nợ' : 'dư Có'})</td><td className="px-3 text-right tabular-nums">{vnd(b.closing)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  } else if (p.view === 'aging' && (p.account === '131' || p.account === '331')) {
    const a = await api<Aging>(`/accounting/aging?${new URLSearchParams({ account: p.account, asOf: p.to, ...scope })}`);
    const cols = [['current', 'Trong hạn'], ['d1_30', '1–30 ngày'], ['d31_60', '31–60'], ['d61_90', '61–90'], ['over90', 'Trên 90'], ['balance', 'Còn nợ'], ['advance', 'Trả trước']] as const;
    body = (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">Tuổi nợ đến {dmy(a.asOf)}, tính quá hạn từ ngày chứng từ cộng hạn thanh toán của đối tượng. Khoản thu/trả được trừ vào khoản nợ cũ nhất trước.</p>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="px-3 py-2 text-left">Đối tượng</th><th className="text-right">Hạn</th>{cols.map(([, h]) => <th key={h} className="px-2 text-right">{h}</th>)}</tr></thead>
            <tbody>
              {a.rows.map((r) => (
                <tr key={`${r.partnerType}:${r.partnerId}`} className="border-t border-border">
                  <td className="px-3 py-1"><Link className="hover:underline" href={p.link({ account: p.account, partnerType: r.partnerType, partnerId: r.partnerId ?? '' })}>{r.name}</Link> <span className="text-xs text-muted-foreground">{TYPE_VI[r.partnerType]}</span></td>
                  <td className="text-right text-xs">{r.termDays} ngày</td>
                  {cols.map(([k]) => <td key={k} className={cn('px-2 text-right tabular-nums', (k === 'd61_90' || k === 'over90') && r[k] !== '0' && 'text-destructive')}>{n(r[k])}</td>)}
                </tr>
              ))}
              <tr className="border-t-2 border-border font-semibold"><td className="px-3 py-2" colSpan={2}>Tổng cộng</td>{cols.map(([k]) => <td key={k} className="px-2 text-right tabular-nums">{n(a.total[k] ?? '0')}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  } else {
    const t = await api<PartnerBalances>(`/accounting/partners?${qs}`);
    body = (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><h2 className="font-medium">Tổng hợp công nợ TK {t.account.code} – {t.account.name}</h2><ExportButtons href={`/accounting/export/partners?${qs}`} csv /></div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr><th className="px-3 py-2 text-left" rowSpan={2}>Đối tượng</th><th colSpan={2}>Đầu kỳ</th><th colSpan={2}>Phát sinh</th><th colSpan={2} className="px-3">Cuối kỳ</th></tr>
              <tr>{['Nợ', 'Có', 'Nợ', 'Có', 'Nợ', 'Có'].map((h, i) => <th key={i} className="px-2 text-right font-normal">{h}</th>)}</tr>
            </thead>
            <tbody>
              {t.lines.length === 0 && <tr><td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">Không có phát sinh</td></tr>}
              {t.lines.map((l) => (
                <tr key={`${l.partnerType}:${l.partnerId}`} className="border-t border-border">
                  <td className="px-3 py-1"><Link className="hover:underline" href={p.link({ account: p.account, partnerType: l.partnerType, partnerId: l.partnerId ?? '' })}>{l.code ? `${l.code} · ` : ''}{l.name}</Link> <span className="text-xs text-muted-foreground">{TYPE_VI[l.partnerType]}</span></td>
                  {[l.opening.debit, l.opening.credit, l.period.debit, l.period.credit, l.closing.debit, l.closing.credit].map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{n(v)}</td>)}
                </tr>
              ))}
              <tr className="border-t-2 border-border font-semibold"><td className="px-3 py-2">Tổng cộng</td>{[t.totals.opening.debit, t.totals.opening.credit, t.totals.period.debit, t.totals.period.credit, t.totals.closing.debit, t.totals.closing.credit].map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{vnd(v)}</td>)}</tr>
            </tbody>
          </table>
        </div>
        {p.account === '131' && <p className="text-xs text-muted-foreground">Dòng “Khách lẻ” là công nợ của khách đang ở và folio chưa thu đủ; chi tiết theo từng folio xem ở màn hình lễ tân. Chuyển công nợ (city ledger) trên folio sẽ chuyển sang đúng đối tác sau kiểm toán đêm.</p>}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      {/* min-w-0: cột co được theo màn hình điện thoại, bảng rộng cuộn trong khung của nó thay vì kéo cả trang tràn ngang */}
      <div className="min-w-0 space-y-3">{chips}{body}</div>
      <SettlementForm suppliers={suppliers} props={p.props} chainWide={p.chainWide} defaultProperty={p.pid} />
    </div>
  );
}

/** Tab Mua vào: hoá đơn đầu vào và danh mục nhà cung cấp. */
export async function Purchases(p: { from: string; to: string; pid: string; props: Property[]; chainWide: boolean }) {
  const qs = new URLSearchParams({ from: p.from, to: p.to, ...(p.pid ? { propertyId: p.pid } : {}) }).toString();
  const [list, suppliers, accounts] = await Promise.all([api<PurchaseInvoiceRow[]>(`/accounting/purchase-invoices?${qs}`), api<Supplier[]>('/accounting/suppliers'), api<LedgerAccountRow[]>('/accounting/accounts')]);
  const live = list.filter((i) => i.status === 'POSTED');
  const sum = (f: (i: PurchaseInvoiceRow) => string) => live.reduce((a, i) => a + BigInt(f(i)), 0n).toString();
  const unpaid = live.filter((i) => !i.paidAt);
  const todayVn = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  // Hai form nhập nằm trong ngăn bên (AddSheet): bảng hoá đơn được cả bề rộng trang, cột thanh toán không bị che ở màn hình 1280px
  return (
    <div className="min-w-0 space-y-4">
      <div className="text-sm"><Link href="/accounting/match" className={`${ui.link} -ml-2`}>Đối chiếu 3 chiều đơn mua / nhập kho / hoá đơn</Link></div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="text-muted-foreground">{live.length} hoá đơn · tiền hàng {vnd(sum((i) => i.net))} · thuế {vnd(sum((i) => i.vat))}{live.length > 0 && <> · chưa trả {unpaid.length} hoá đơn{unpaid.length > 0 && `, tổng ${vnd(unpaid.reduce((a, i) => a + BigInt(i.total), 0n).toString())}`}</>}</span><span className="ml-auto flex flex-wrap items-center gap-2">
          <ExportButtons href={`/accounting/export/purchase-invoices?${qs}`} csv csvLabel="CSV (MISA)" />
          <AddSheet variant="primary" label="Nhập hoá đơn" title="Nhập hoá đơn mua vào" description="Ghi sổ xong ngăn vẫn mở để nhập hoá đơn kế tiếp; nhà cung cấp, cơ sở và ký hiệu được giữ lại." keepOpen>
            <PurchaseInvoiceForm suppliers={suppliers} accounts={accounts} props={p.props} defaultProperty={p.pid} />
          </AddSheet>
        </span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Ngày HĐ</th><th>Ký hiệu / số</th><th className="max-lg:min-w-[10rem]">Nhà cung cấp</th><th className="max-lg:min-w-[12rem]">Nội dung</th><th>TK</th><th className="text-right">Tiền hàng</th><th className="text-right">Thuế</th><th className="text-right">Tổng</th><th className="px-3">Hạn trả, thanh toán</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={10} className="px-3 py-4 text-center text-muted-foreground">Chưa có hoá đơn trong kỳ</td></tr>}
            {list.map((i) => (
              <tr key={i.id} className={cn('border-t border-border', i.status === 'CANCELLED' && 'text-muted-foreground line-through decoration-1')}>
                <td className="px-3 py-1 text-xs">{dmy(i.invoiceDate)}</td>
                <td className="font-mono text-xs">{i.serial}/{i.invoiceNo}{i.matchStatus && i.matchStatus !== 'NOT_APPLICABLE' && <div className={cn('font-sans', i.matchStatus === 'VARIANCE' ? 'text-destructive' : 'text-muted-foreground')}>{MATCH_VI[i.matchStatus]}</div>}</td>
                <td className="text-xs">{i.supplier.name}<div className="text-muted-foreground">{i.supplier.taxCode}</div></td>
                <td className="text-xs">{i.description}<div className="whitespace-nowrap text-muted-foreground">{propertyShort(i.propertyId, p.props)}</div></td>
                <td className="font-mono text-xs">{i.expenseAccount}</td>
                <td className="text-right tabular-nums">{vnd(i.net)}</td>
                <td className="text-right tabular-nums">{i.vatRateBp === null ? 'KCT' : n(i.vat)}</td>
                <td className="text-right tabular-nums">{vnd(i.total)}</td>
                <td className="px-3 text-xs">
                  {i.paidAt ? (
                    <>
                      {/* hoá đơn đã huỷ sau khi trả vẫn hiện ngày trả và chứng từ chi: tiền đó nay là tiền đã trả chưa gắn hoá đơn */}
                      <span className={cn('font-medium', i.status === 'POSTED' && 'text-success')}>Đã trả {dmy(i.paidAt)}</span>
                      {/* số chứng từ chi mở thẳng chứng từ đó ở Sổ nhật ký: trả nhầm thì đảo ở đó, hoá đơn trở lại chưa trả */}
                      {i.paidVoucherNo && <div><Link href={`/accounting?${new URLSearchParams({ tab: 'journal', from: i.paidAt.slice(0, 10), to: i.paidAt.slice(0, 10), q: i.paidVoucherNo, ...(i.paidVoucherPropertyId ? { property: i.paidVoucherPropertyId } : {}) })}`} className={cn(ui.rowLink, 'tabular-nums')} title="Mở chứng từ chi này ở Sổ nhật ký">{i.paidVoucherNo}</Link></div>}
                    </>
                  ) : (
                    <>{dmy(i.dueDate)}{i.status === 'POSTED' && <div className={cn(i.dueDate.slice(0, 10) < todayVn ? 'font-medium text-destructive' : 'text-muted-foreground')}>{i.dueDate.slice(0, 10) < todayVn ? 'Chưa trả, quá hạn' : 'Chưa trả'}</div>}</>
                  )}
                  {/* hoá đơn đã huỷ không còn chờ thanh toán: không hiện "Chờ thanh toán" cạnh "Đã huỷ" */}
                  {i.taxDeductibility && i.taxDeductibility !== 'NOT_REQUIRED' && !(i.status === 'CANCELLED' && i.taxDeductibility === 'PENDING_PAYMENT') && <div className={cn(i.taxDeductibility === 'NON_DEDUCTIBLE_TAX_ADJUSTMENT' ? 'text-destructive' : i.taxDeductibility === 'PENDING_PAYMENT' ? 'text-warning' : 'text-muted-foreground')}>{DEDUCTIBILITY_LABEL[i.taxDeductibility]}{i.nonCashPaymentRef ? ` (${i.nonCashPaymentRef})` : ''}</div>}
                </td>
                <td className="pr-3 text-right">{i.status === 'POSTED' ? <CancelInvoiceButton id={i.id} /> : <span className="text-xs no-underline">Đã huỷ</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">Nhà cung cấp</h2><AddSheet label="Thêm nhà cung cấp"><SupplierForm /></AddSheet></div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Mã</th><th>Tên</th><th>MST</th><th>Hạn</th><th>Liên hệ</th><th className="px-3"><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>
            {suppliers.map((s) => (
              <tr key={s.id} className={cn('border-t border-border align-top', !s.isActive && 'text-muted-foreground')}>
                <td className="px-3 py-1 font-mono text-xs">{s.code}</td><td className="text-xs">{s.name}{!s.isActive && ' (ngừng)'}</td><td className="text-xs">{s.taxCode}</td><td className="text-xs">{s.paymentTermDays} ngày</td><td className="text-xs">{[s.phone, s.email].filter(Boolean).join(' · ')}</td>
                <td className="px-3 py-1"><SupplierForm supplier={s} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
