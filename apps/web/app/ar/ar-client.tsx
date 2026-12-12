'use client';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { useState, useTransition } from 'react';
import { Money } from '@/components/pms/layout';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { applyReceipt, createCompany, createReceipt, transferCityLedger, unapply, updateAccount } from './actions';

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
      <button
        className={cn(ui.primary, 'w-full')}
        disabled={pending || !ok}
        onClick={() => act(() => createCompany({ code: f.code, name: f.name.trim(), taxCode: t(f.taxCode), address: t(f.address), billingEmail: t(f.billingEmail), phone: t(f.phone), contactName: t(f.contactName), paymentTermDays: Number(f.paymentTermDays || 0), creditLimit: f.creditLimit && f.creditLimit !== '0' ? f.creditLimit : undefined }), 'Đã thêm công ty', () => setF(empty))}
      >Thêm công ty</button>
      {note}
    </div>
  );
}

export function AccountEdit({ id, creditLimit, paymentTermDays }: { id: string; creditLimit: string | null; paymentTermDays: number }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ creditLimit: creditLimit ?? '', paymentTermDays: String(paymentTermDays) });
  const { act, pending, note } = useAct();
  if (!open) return <button className="text-xs underline" onClick={() => setOpen(true)}>Sửa</button>;
  return (
    <div className="w-44 space-y-1.5">
      <input className={ui.input} inputMode="numeric" placeholder="Hạn mức (trống = không giới hạn)" value={f.creditLimit} onChange={(e) => setF({ ...f, creditLimit: digits(e.target.value) })} aria-label="Hạn mức" />
      <input className={ui.input} inputMode="numeric" value={f.paymentTermDays} onChange={(e) => setF({ ...f, paymentTermDays: digits(e.target.value) })} aria-label="Hạn trả (ngày)" />
      <div className="flex gap-1">
        <button className={ui.small} onClick={() => setOpen(false)}>Đóng</button>
        <button className={cn(ui.small, 'flex-1')} disabled={pending} onClick={() => act(() => updateAccount(id, { creditLimit: f.creditLimit || null, paymentTermDays: Number(f.paymentTermDays || 0) }), 'Đã lưu', () => setOpen(false))}>Lưu</button>
      </div>
      {note}
    </div>
  );
}

export function ReceiptForm({ agents, agentId, props, today }: { agents: { id: string; name: string; outstanding: string }[]; agentId?: string; props: { id: string; name: string }[]; today: string }) {
  const [f, setF] = useState({ agentId: agentId ?? agents[0]?.id ?? '', propertyId: '', method: 'BANK' as 'CASH' | 'BANK', amount: '', date: today, description: '', autoApply: true });
  const { act, pending, note } = useAct();
  const owed = agents.find((a) => a.id === f.agentId)?.outstanding;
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
      <input className={ui.input} inputMode="numeric" placeholder="Số tiền (VND)" value={f.amount} onChange={(e) => setF({ ...f, amount: digits(e.target.value) })} aria-label="Số tiền" />
      <input className={ui.input} placeholder="Diễn giải (tuỳ chọn)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Diễn giải" />
      <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={f.autoApply} onChange={(e) => setF({ ...f, autoApply: e.target.checked })} />Tự cấn trừ hoá đơn cũ nhất trước</label>
      <button className={cn(ui.primary, 'w-full')} disabled={pending || !f.agentId || !f.amount || f.amount === '0'} onClick={() => act(() => createReceipt({ ...f, propertyId: f.propertyId || undefined, description: f.description.trim() || undefined }), 'Đã ghi phiếu thu', () => setF({ ...f, amount: '', description: '' }))}>Ghi phiếu thu</button>
      <p className="text-2xs text-muted-foreground">Ghi sổ Nợ 1121/1111, Có 131 chi tiết đối tác. Không cấn trừ ngay thì cấn sau ở từng phiếu.</p>
      {note}
    </div>
  );
}

export function ApplyForm({ receiptId, free, invoices }: { receiptId: string; free: string; invoices: { id: string; label: string; open: string }[] }) {
  const [inv, setInv] = useState(invoices[0]?.id ?? '');
  const max = (id: string) => {
    const o = BigInt(invoices.find((i) => i.id === id)?.open ?? '0');
    const f = BigInt(free);
    return (o < f ? o : f).toString();
  };
  const [amount, setAmount] = useState(max(invoices[0]?.id ?? ''));
  const { act, pending, note } = useAct();
  return (
    <div className="space-y-1.5 border-t pt-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
        <select className={ui.input} value={inv} onChange={(e) => { setInv(e.target.value); setAmount(max(e.target.value)); }} aria-label="Hoá đơn">{invoices.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}</select>
        <input className={ui.input} inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} aria-label="Số tiền cấn trừ" />
        <button className={ui.primary} disabled={pending || !amount || amount === '0'} onClick={() => act(() => applyReceipt(receiptId, [{ invoiceId: inv, amount }]), 'Đã cấn trừ')}>Cấn trừ</button>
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
        <button
          className={ui.primary}
          disabled={pending || !ready}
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
        >Chuyển công nợ {picked.length > 0 && `${picked.length} folio`}</button>
        {picked.length > 0 && <span className="text-sm">Tổng <Money value={total.toString()} /></span>}
        {!ready && picked.length > 0 && <span className="text-xs text-muted-foreground">Chọn đối tác cho mọi folio đã đánh dấu.</span>}
        {note}
      </div>
      <p className="text-2xs text-muted-foreground">Sau khi chuyển, folio về số dư 0 để trả phòng. Night Audit ghi Nợ 131 đối tác, Có 131 khách. Huỷ chuyển: huỷ dòng thanh toán công nợ trên folio (chỉ khi hoá đơn chưa cấn trừ).</p>
    </div>
  );
}
