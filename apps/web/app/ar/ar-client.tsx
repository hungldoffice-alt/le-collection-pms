'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { useState, useTransition } from 'react';
import { Money } from '@/components/pms/layout';
import { AR_FX_CURRENCIES, currencyDp, vndAt } from '@lc/shared';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { applyReceipt, convertInvoice, createCompany, createReceipt, transferCityLedger, unapply, updateAccount } from './actions';

function useAct() {
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ error?: string }>, ok: string, done?: () => void) =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setMsg(ok);
        done?.();
      }
    });
  const note = (err || msg) && <p role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</p>;
  return { act, pending, note };
}
const digits = (v: string) => v.replace(/\D/g, '');
/** số ngoại tệ / tỷ giá: chữ số và một dấu chấm, tối đa dp số lẻ */
const decimal = (v: string, dp: number) => {
  const [i, f] = v.replace(/,/g, '.').replace(/[^\d.]/g, '').split('.');
  return dp === 0 || f === undefined ? (i ?? '') : `${i}.${f.slice(0, dp)}`;
};
const CURRENCY_OPTS = ['VND', ...AR_FX_CURRENCIES];
const safeVnd = (foreign: string, rate: string, c: string) => {
  try {
    return foreign && rate ? vndAt(foreign, rate, c as (typeof AR_FX_CURRENCIES)[number]).toString() : '';
  } catch {
    return '';
  }
};

export function CompanyForm() {
  const empty = { code: '', name: '', taxCode: '', address: '', billingEmail: '', phone: '', contactName: '', paymentTermDays: '30', creditLimit: '' };
  const [f, setF] = useState(empty);
  const { act, pending, note } = useAct();
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const ok = /^[A-Z0-9_-]{2,20}$/.test(f.code) && f.name.trim().length >= 2;
  const t = (v: string) => v.trim() || undefined;
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Thêm hồ sơ công ty</div>
      <p className="text-2xs text-muted-foreground">Khách doanh nghiệp được ghi nợ (không phải đại lý). Đại lý, lữ hành thêm ở Kinh doanh.</p>
      <input className={ui.input} placeholder="Mã (VD: CTY-ABC)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} aria-label="Mã" />
      <input className={ui.input} placeholder="Tên công ty" value={f.name} onChange={set('name')} aria-label="Tên công ty" />
      <input className={ui.input} placeholder="Mã số thuế" inputMode="numeric" value={f.taxCode} onChange={set('taxCode')} aria-label="Mã số thuế" />
      <input className={ui.input} placeholder="Địa chỉ xuất hoá đơn" value={f.address} onChange={set('address')} aria-label="Địa chỉ" />
      <input className={ui.input} placeholder="Email nhận sao kê" type="email" value={f.billingEmail} onChange={set('billingEmail')} aria-label="Email nhận sao kê" />
      <div className="grid grid-cols-2 gap-2">
        <input className={ui.input} placeholder="Người liên hệ" value={f.contactName} onChange={set('contactName')} aria-label="Người liên hệ" />
        <input className={ui.input} placeholder="Điện thoại" inputMode="tel" value={f.phone} onChange={set('phone')} aria-label="Điện thoại" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted-foreground">Hạn trả (ngày)<input className={ui.input} inputMode="numeric" value={f.paymentTermDays} onChange={(e) => setF({ ...f, paymentTermDays: digits(e.target.value) })} /></label>
        <label className="text-xs text-muted-foreground">Hạn mức (VND)<input className={ui.input} inputMode="numeric" placeholder="Không giới hạn" value={f.creditLimit} onChange={(e) => setF({ ...f, creditLimit: digits(e.target.value) })} /></label>
      </div>
      <GuardButton
        className={cn(ui.primary, 'w-full')}
        disabled={pending} missing={[!ok]}
        onClick={() => act(() => createCompany({ code: f.code, name: f.name.trim(), taxCode: t(f.taxCode), address: t(f.address), billingEmail: t(f.billingEmail), phone: t(f.phone), contactName: t(f.contactName), paymentTermDays: Number(f.paymentTermDays || 0), creditLimit: f.creditLimit && f.creditLimit !== '0' ? f.creditLimit : undefined }), 'Đã thêm công ty', () => setF(empty))}
      >Thêm công ty</GuardButton>
      {note}
    </div>
  );
}

export function AccountEdit({ id, creditLimit, paymentTermDays, billingCurrency }: { id: string; creditLimit: string | null; paymentTermDays: number; billingCurrency: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ creditLimit: creditLimit ?? '', paymentTermDays: String(paymentTermDays), billingCurrency });
  const { act, pending, note } = useAct();
  if (!open) return <button className="text-xs underline" onClick={() => setOpen(true)}>Sửa</button>;
  return (
    <div className="w-44 space-y-1.5">
      <input className={ui.input} inputMode="numeric" placeholder="Hạn mức (trống = không giới hạn)" value={f.creditLimit} onChange={(e) => setF({ ...f, creditLimit: digits(e.target.value) })} aria-label="Hạn mức" />
      <input className={ui.input} inputMode="numeric" value={f.paymentTermDays} onChange={(e) => setF({ ...f, paymentTermDays: digits(e.target.value) })} aria-label="Hạn trả (ngày)" />
      <select className={ui.input} value={f.billingCurrency} onChange={(e) => setF({ ...f, billingCurrency: e.target.value })} aria-label="Lập hoá đơn công nợ bằng" title="Hoá đơn công nợ mới tự quy đổi theo tỷ giá kế toán nhập cho ngày chuyển công nợ">
        {CURRENCY_OPTS.map((c) => <option key={c} value={c}>{c === 'VND' ? 'Hoá đơn bằng VND' : `Hoá đơn bằng ${c}`}</option>)}
      </select>
      <div className="flex gap-1">
        <button className={ui.small} onClick={() => setOpen(false)}>Đóng</button>
        <button className={cn(ui.small, 'flex-1')} disabled={pending} onClick={() => act(() => updateAccount(id, { creditLimit: f.creditLimit || null, paymentTermDays: Number(f.paymentTermDays || 0), billingCurrency: f.billingCurrency }), 'Đã lưu', () => setOpen(false))}>Lưu</button>
      </div>
      {note}
    </div>
  );
}

export function ReceiptForm({ agents, agentId, props, today }: { agents: { id: string; name: string; outstanding: string }[]; agentId?: string; props: { id: string; name: string }[]; today: string }) {
  const [f, setF] = useState({ agentId: agentId ?? agents[0]?.id ?? '', propertyId: '', method: 'BANK' as 'CASH' | 'BANK', amount: '', currency: 'VND', foreignAmount: '', settledFxRate: '', date: today, description: '', autoApply: true });
  const { act, pending, note } = useAct();
  const owed = agents.find((a) => a.id === f.agentId)?.outstanding;
  const fx = f.currency !== 'VND';
  const dp = fx ? currencyDp(f.currency as (typeof AR_FX_CURRENCIES)[number]) : 0;
  const preview = fx ? safeVnd(f.foreignAmount, f.settledFxRate, f.currency) : '';
  const ready = fx ? !!f.foreignAmount && Number(f.foreignAmount) > 0 : !!f.amount && f.amount !== '0';
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Lập phiếu thu công nợ</div>
      <select className={ui.input} value={f.agentId} onChange={(e) => setF({ ...f, agentId: e.target.value })} aria-label="Đối tác">{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      {owed && owed !== '0' && <p className="text-xs text-muted-foreground">Đang nợ <Money value={owed} /></p>}
      <select className={ui.input} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })} aria-label="Ghi sổ cho cơ sở">
        <option value="">Toàn công ty</option>
        {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <select className={ui.input} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as 'CASH' | 'BANK' })} aria-label="Hình thức"><option value="BANK">Ngân hàng (BC)</option><option value="CASH">Tiền mặt (PT)</option></select>
        <DateInput className={ui.input} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Ngày" />
      </div>
      <select className={ui.input} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value, foreignAmount: '', settledFxRate: '' })} aria-label="Đồng tiền thu">
        {CURRENCY_OPTS.map((c) => <option key={c} value={c}>{c === 'VND' ? 'Thu bằng VND' : `Thu bằng ${c}`}</option>)}
      </select>
      {fx ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <input className={ui.input} inputMode="decimal" placeholder={`Số ${f.currency}`} value={f.foreignAmount} onChange={(e) => setF({ ...f, foreignAmount: decimal(e.target.value, dp) })} aria-label={`Số ${f.currency}`} />
            <input className={ui.input} inputMode="decimal" placeholder="Tỷ giá ngân hàng" value={f.settledFxRate} onChange={(e) => setF({ ...f, settledFxRate: decimal(e.target.value, 4) })} aria-label="Tỷ giá lúc thu" />
          </div>
          <p className="text-2xs text-muted-foreground">{preview ? <>Quy đổi <Money value={preview} /></> : 'Bỏ trống tỷ giá = tỷ giá kế toán đã nhập cho ngày thu.'} Chỉ cấn trừ hoá đơn cùng đồng tiền; chênh lệch so với tỷ giá ghi sổ của hoá đơn ghi lãi 515 / lỗ 635.</p>
        </>
      ) : (
        <input className={ui.input} inputMode="numeric" placeholder="Số tiền (VND)" value={f.amount} onChange={(e) => setF({ ...f, amount: digits(e.target.value) })} aria-label="Số tiền" />
      )}
      <input className={ui.input} placeholder="Diễn giải (tuỳ chọn)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Diễn giải" />
      <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={f.autoApply} onChange={(e) => setF({ ...f, autoApply: e.target.checked })} />Tự cấn trừ hoá đơn cũ nhất trước</label>
      <GuardButton
        className={cn(ui.primary, 'w-full')}
        disabled={pending} missing={[!f.agentId && 'đối tác', !ready]}
        onClick={() =>
          act(
            () => createReceipt({ agentId: f.agentId, propertyId: f.propertyId || undefined, method: f.method, date: f.date, autoApply: f.autoApply, description: f.description.trim() || undefined, ...(fx ? { currency: f.currency, foreignAmount: f.foreignAmount, settledFxRate: f.settledFxRate || undefined } : { amount: f.amount }) }),
            'Đã ghi phiếu thu',
            () => setF({ ...f, amount: '', foreignAmount: '', description: '' }),
          )
        }
      >Ghi phiếu thu</GuardButton>
      <p className="text-2xs text-muted-foreground">Ghi sổ Nợ {fx ? '1122/1112 (ngoại tệ)' : '1121/1111'}, Có 131 chi tiết đối tác. Không cấn trừ ngay thì cấn sau ở từng phiếu.</p>
      {note}
    </div>
  );
}

/** Cấn trừ một phiếu thu vào hoá đơn: phiếu VND theo VND; phiếu ngoại tệ theo số ngoại tệ (hoá đơn cùng đồng tiền) */
export function ApplyForm({ receiptId, free, invoices, currency = 'VND' }: { receiptId: string; free: string; invoices: { id: string; label: string; open: string }[]; currency?: string }) {
  const fx = currency !== 'VND';
  const dp = fx ? currencyDp(currency as (typeof AR_FX_CURRENCIES)[number]) : 0;
  const [inv, setInv] = useState(invoices[0]?.id ?? '');
  const max = (id: string) => {
    const o = invoices.find((i) => i.id === id)?.open ?? '0';
    if (fx) return Math.min(Number(o), Number(free)).toFixed(dp).replace(/\.?0+$/, '') || '0';
    const ob = BigInt(o);
    const f = BigInt(free);
    return (ob < f ? ob : f).toString();
  };
  const [amount, setAmount] = useState(max(invoices[0]?.id ?? ''));
  const { act, pending, note } = useAct();
  return (
    <div className="space-y-1.5 border-t pt-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
        <select className={ui.input} value={inv} onChange={(e) => { setInv(e.target.value); setAmount(max(e.target.value)); }} aria-label="Hoá đơn">{invoices.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}</select>
        <input className={ui.input} inputMode={fx ? 'decimal' : 'numeric'} value={amount} onChange={(e) => setAmount(fx ? decimal(e.target.value, dp) : digits(e.target.value))} aria-label={fx ? `Số ${currency} cấn trừ` : 'Số tiền cấn trừ'} />
        <GuardButton className={ui.primary} disabled={pending} missing={[!amount && 'số tiền', Number(amount) <= 0 && 'số tiền']} onClick={() => act(() => applyReceipt(receiptId, [fx ? { invoiceId: inv, foreignAmount: amount } : { invoiceId: inv, amount }]), 'Đã cấn trừ')}>Cấn trừ</GuardButton>
      </div>
      {fx && <p className="text-2xs text-muted-foreground">Số {currency}. Hoá đơn giảm theo tỷ giá ghi sổ, phiếu thu dùng theo tỷ giá lúc thu; phần chênh ghi ngay lãi 515 / lỗ 635. Lần cấn cuối khép hoá đơn về đúng 0.</p>}
      {note}
    </div>
  );
}

/** Chuyển hoá đơn công nợ VND còn mở, chưa cấn trừ sang ngoại tệ */
export function FxConvertButton({ id, invoiceNo, amount }: { id: string; invoiceNo: string; amount: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ currency: 'USD', rate: '' });
  const { act, pending, note } = useAct();
  const ask = useConfirm();
  if (!open) return <button className="text-xs underline" onClick={() => setOpen(true)}>Đổi sang ngoại tệ</button>;
  return (
    <div className="w-48 space-y-1.5">
      <select className={ui.input} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} aria-label="Đồng tiền">{AR_FX_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
      <input className={ui.input} inputMode="decimal" placeholder="Tỷ giá ghi sổ (trống = tỷ giá ngày lập)" value={f.rate} onChange={(e) => setF({ ...f, rate: decimal(e.target.value, 4) })} aria-label="Tỷ giá ghi sổ" />
      <div className="flex gap-1">
        <button className={ui.small} onClick={() => setOpen(false)}>Đóng</button>
        <button
          className={cn(ui.small, 'flex-1')}
          disabled={pending}
          onClick={async () => {
            const ok = await ask({ action: 'ar.fx_convert', subject: `Hoá đơn ${invoiceNo} · ${money(amount)}`, details: [`Lập lại bằng ${f.currency}${f.rate ? ` theo tỷ giá ${f.rate}` : ' theo tỷ giá kế toán nhập cho ngày lập hoá đơn'}. Số VND đã ghi Nợ 131 giữ nguyên; khi thu, chênh lệch tỷ giá ghi lãi 515 / lỗ 635.`] });
            if (ok) act(() => convertInvoice(id, { currency: f.currency, invoicedFxRate: f.rate || undefined, reason: ok.reason }), 'Đã đổi đồng tiền', () => setOpen(false));
          }}
        >Đổi</button>
      </div>
      {note}
    </div>
  );
}

export function UnapplyButton({ id }: { id: string }) {
  const { act, pending, note } = useAct();
  return <span className="inline-flex flex-col items-end"><button className="text-xs text-destructive underline disabled:opacity-50" disabled={pending} onClick={() => act(() => unapply(id), '')}>Huỷ cấn trừ</button>{note}</span>;
}

type Item = { folioId: string; label: string; balance: string; reservation: { id: string; code: string; checkOut: string; guest: string; rooms: string[] }; agent: { id: string; name: string } | null };
export function TransferTable({ propertyId, items, agents }: { propertyId: string; items: Item[]; agents: { id: string; name: string }[] }) {
  const [sel, setSel] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.folioId, i.agent?.id ?? ''])));
  const [on, setOn] = useState<Set<string>>(new Set());
  const [res, setRes] = useState<Record<string, string>>({});
  const { act, pending, note } = useAct();
  const picked = items.filter((i) => on.has(i.folioId));
  const ask = useConfirm();
  const total = picked.reduce((a, i) => a + BigInt(i.balance), 0n);
  const ready = picked.length > 0 && picked.every((i) => sel[i.folioId]);
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2"><input type="checkbox" className="size-4" aria-label="Chọn tất cả" checked={on.size === items.length} onChange={(e) => setOn(e.target.checked ? new Set(items.map((i) => i.folioId)) : new Set())} /></th>
              <th className="px-3 py-2 font-medium">Khách</th><th className="px-3 py-2 font-medium">Phòng</th><th className="px-3 py-2 font-medium">Folio</th><th className="px-3 py-2 text-right font-medium">Còn nợ</th><th className="px-3 py-2 font-medium">Chuyển cho</th><th className="px-3 py-2 font-medium">Kết quả</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.folioId} className="border-t">
                <td className="px-3 py-2"><input type="checkbox" className="size-4" aria-label={`Chọn ${i.reservation.guest}`} checked={on.has(i.folioId)} onChange={(e) => setOn((s) => { const n = new Set(s); if (e.target.checked) n.add(i.folioId); else n.delete(i.folioId); return n; })} /></td>
                <td className="px-3 py-2"><a className="underline" href={`/reservations/${i.reservation.id}`}>{i.reservation.guest}</a><div className="text-xs text-muted-foreground">{i.reservation.code}</div></td>
                <td className="px-3 py-2 tabular-nums">{i.reservation.rooms.join(', ')}</td>
                <td className="px-3 py-2">{i.label}</td>
                <td className="px-3 py-2 text-right"><Money value={i.balance} /></td>
                <td className="px-3 py-2">
                  <select className={cn(ui.input, 'w-52')} value={sel[i.folioId]} onChange={(e) => setSel({ ...sel, [i.folioId]: e.target.value })} aria-label="Đối tác nhận nợ">
                    <option value="">Chọn đối tác</option>
                    {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </td>
                <td className={cn('px-3 py-2 text-xs', res[i.folioId]?.startsWith('Lỗi') ? 'text-destructive' : 'text-success')}>{res[i.folioId]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <GuardButton
          className={ui.primary}
          disabled={pending} missing={[!ready]}
          onClick={async () => {
            if (!(await ask({ action: 'ar.transfer', subject: `${picked.length} folio, tổng ${money(total.toString())}`, details: ['Số dư folio chuyển sang công nợ đối tác và tạo hoá đơn công nợ.'] }))) return;
            act(async () => {
              const r = await transferCityLedger(propertyId, picked.map((i) => ({ folioId: i.folioId, agentId: sel[i.folioId] })));
              if (r.data) {
                setRes((m) => ({ ...m, ...Object.fromEntries(r.data!.results.map((x) => [x.folioId, x.ok ? `Đã chuyển, ${x.invoiceNo}` : `Lỗi: ${x.error}`])) }));
                setOn(new Set());
                const bad = r.data.results.filter((x) => !x.ok);
                return bad.length ? { error: `Đã chuyển ${r.data.done} folio; ${bad.length} folio lỗi: ${bad.map((x) => x.error).join('; ')}` } : {};
              }
              return r;
            }, 'Đã chuyển công nợ, hoá đơn công nợ đã tạo ở tab Hoá đơn');
          }}
        >Chuyển công nợ {picked.length > 0 && `${picked.length} folio`}</GuardButton>
        {picked.length > 0 && <span className="text-sm">Tổng <Money value={total.toString()} /></span>}
        {!ready && picked.length > 0 && <span className="text-xs text-muted-foreground">Chọn đối tác cho mọi folio đã đánh dấu.</span>}
        {note}
      </div>
      <p className="text-2xs text-muted-foreground">Sau khi chuyển, folio về số dư 0 để trả phòng. Kiểm toán đêm ghi Nợ 131 đối tác, Có 131 khách. Huỷ chuyển: huỷ dòng thanh toán công nợ trên folio (chỉ khi hoá đơn chưa cấn trừ).</p>
    </div>
  );
}
