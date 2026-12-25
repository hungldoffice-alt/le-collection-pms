'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { DateInput } from '@/components/pms/date-input';
import { useState, useTransition } from 'react';
import { vnd, type LedgerAccountRow, type Property, type SalesAgent, type Supplier } from '@/lib/api';
import { cn } from '@/lib/utils';
import { attachNonCashRef, cancelPurchaseInvoice, createPurchaseInvoice, createSupplier, settle, updateSupplier } from './actions';
import { ui } from '@/lib/ui';
import { useConfirm } from '@/components/pms/confirm';

const input = ui.input;
const primary = ui.primary;
const ghost = ui.ghost;
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const digits = (v: string) => v.replace(/\D/g, '');
const PURCHASE_PREFIXES = ['152', '153', '154', '156', '211', '213', '241', '242', '621', '622', '627', '632', '641', '642', '811'];
const DEPTS = [['', 'Không gắn bộ phận'], ['ROOMS', 'Buồng phòng'], ['FB', 'F&B'], ['SPA', 'Spa'], ['AG', 'Hành chính'], ['SM', 'Kinh doanh'], ['POM', 'Bảo trì'], ['UTIL', 'Điện nước']] as const;

function useAct() {
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const act = <T,>(fn: () => Promise<{ error?: string; data?: T }>, ok: (d: T) => string, after?: () => void) =>
    start(async () => {
      setMsg('');
      setErr('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setMsg(ok(r.data as T));
        after?.();
      }
    });
  const note = (msg || err) && <p className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</p>;
  return { act, pending, note };
}

/** Thu tiền đối tác (giảm phải thu 131) hoặc trả tiền nhà cung cấp (giảm phải trả 331) */
export function SettlementForm({ agents, suppliers, props, chainWide, defaultProperty }: { agents: SalesAgent[]; suppliers: Supplier[]; props: Property[]; chainWide: boolean; defaultProperty: string }) {
  const [f, setF] = useState({ partnerType: 'AGENT' as 'AGENT' | 'SUPPLIER', partnerId: '', method: 'BANK', amount: '', postingDate: today(), propertyId: defaultProperty, description: '', nonCashPaymentRef: '' });
  const { act, pending, note } = useAct();
  const list = f.partnerType === 'AGENT' ? agents : suppliers;
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="font-medium">Thu / trả công nợ</div>
      <div className="flex gap-1">
        {(['AGENT', 'SUPPLIER'] as const).map((t) => <button key={t} className={cn('min-h-11 rounded-full border px-3 text-sm', f.partnerType === t ? 'border-brand bg-brand text-brand-fg' : 'border-border')} onClick={() => setF({ ...f, partnerType: t, partnerId: '' })}>{t === 'AGENT' ? 'Thu tiền đối tác' : 'Trả nhà cung cấp'}</button>)}
      </div>
      <select aria-label="Đối tác" className={input} value={f.partnerId} onChange={(e) => setF({ ...f, partnerId: e.target.value })}>
        <option value="">Chọn {f.partnerType === 'AGENT' ? 'đối tác' : 'nhà cung cấp'}</option>
        {list.filter((x) => ('isActive' in x ? x.isActive : true)).map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label>Hình thức<select className={input} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option value="BANK">Chuyển khoản (112)</option><option value="CASH">Tiền mặt (111)</option></select></label>
        <label>Số tiền<input className={input} inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: digits(e.target.value) })} /></label>
        <label>Ngày hạch toán<DateInput className={input} value={f.postingDate} onChange={(e) => setF({ ...f, postingDate: e.target.value })} /></label>
        <label>Cơ sở<select className={input} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>{chainWide && <option value="">Văn phòng công ty</option>}{props.map((p) => <option key={p.id} value={p.id}>{p.id}</option>)}</select></label>
      </div>
      {f.partnerType === 'SUPPLIER' && f.method === 'BANK' && <input className={input} placeholder="Số chứng từ chuyển khoản (bắt buộc với hoá đơn từ 5 triệu)" aria-label="Số chứng từ chuyển khoản (bắt buộc với hoá đơn từ 5 triệu)" value={f.nonCashPaymentRef} onChange={(e) => setF({ ...f, nonCashPaymentRef: e.target.value })} />}
      {f.partnerType === 'SUPPLIER' && f.method === 'CASH' && Number(f.amount) >= 5_000_000 && <p className="text-xs text-warning">Hoá đơn từ 5 triệu trả tiền mặt không được khấu trừ thuế GTGT đầu vào và không tính chi phí được trừ.</p>}
      <input className={input} placeholder="Diễn giải (tuỳ chọn)" aria-label="Diễn giải (tuỳ chọn)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      {f.amount && <p className="text-xs text-muted-foreground">{f.partnerType === 'AGENT' ? `Nợ ${f.method === 'CASH' ? '1111' : '1121'} / Có 131` : `Nợ 331 / Có ${f.method === 'CASH' ? '1111' : '1121'}`}: {vnd(f.amount)} đ</p>}
      <GuardButton disabled={pending} missing={[!f.partnerId && 'đối tác', !f.amount && 'số tiền']} className={primary} onClick={() => act(() => settle({ ...f, propertyId: f.propertyId || undefined, description: f.description || undefined, nonCashPaymentRef: f.partnerType === 'SUPPLIER' && f.method === 'BANK' && f.nonCashPaymentRef.trim() ? f.nonCashPaymentRef.trim() : undefined }), (d) => `Đã lập ${d.voucherNo}`, () => setF({ ...f, amount: '', description: '', nonCashPaymentRef: '' }))}>Ghi sổ</GuardButton>
      {note}
    </div>
  );
}

export function PurchaseInvoiceForm({ suppliers, accounts, props, defaultProperty }: { suppliers: Supplier[]; accounts: LedgerAccountRow[]; props: Property[]; defaultProperty: string }) {
  const blank = { supplierId: '', propertyId: defaultProperty || props[0]?.id || '', serial: '', invoiceNo: '', invoiceDate: today(), description: '', expenseAccount: '152', usaliDept: 'FB', net: '', vatRateBp: '800', vat: '' };
  const [f, setF] = useState(blank);
  const { act, pending, note } = useAct();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: ['net', 'vat', 'invoiceNo'].includes(k) ? digits(e.target.value) : e.target.value });
  const expense = accounts.filter((a) => a.isPostable && a.isActive && PURCHASE_PREFIXES.some((p) => a.code.startsWith(p)));
  const calc = f.net && f.vatRateBp !== '' ? (BigInt(f.net) * BigInt(f.vatRateBp) + 5000n) / 10000n : 0n;
  const vat = f.vat ? BigInt(f.vat) : calc;
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="font-medium">Nhập hoá đơn mua vào</div>
      <select aria-label="Nhà cung cấp" className={input} value={f.supplierId} onChange={set('supplierId')}><option value="">Chọn nhà cung cấp</option>{suppliers.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select>
      <div className="grid grid-cols-3 gap-2 text-xs">
        <label>Ký hiệu<input className={input} placeholder="1C25TAA" value={f.serial} onChange={set('serial')} /></label>
        <label>Số HĐ<input className={input} inputMode="numeric" value={f.invoiceNo} onChange={set('invoiceNo')} /></label>
        <label>Ngày HĐ<DateInput className={input} value={f.invoiceDate} onChange={set('invoiceDate')} /></label>
      </div>
      <input className={input} placeholder="Nội dung mua hàng" aria-label="Nội dung mua hàng" value={f.description} onChange={set('description')} />
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label>Ghi Nợ TK<select className={input} value={f.expenseAccount} onChange={set('expenseAccount')}>{expense.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select></label>
        <label>Bộ phận (USALI)<select className={input} value={f.usaliDept} onChange={set('usaliDept')}>{DEPTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Cơ sở<select className={input} value={f.propertyId} onChange={set('propertyId')}>{props.map((p) => <option key={p.id} value={p.id}>{p.id}</option>)}</select></label>
        <label>Thuế suất<select className={input} value={f.vatRateBp} onChange={set('vatRateBp')}><option value="1000">10%</option><option value="800">8%</option><option value="500">5%</option><option value="0">0%</option><option value="">Không chịu thuế</option></select></label>
        <label>Tiền hàng (chưa thuế)<input className={input} inputMode="numeric" value={f.net} onChange={set('net')} /></label>
        <label>Tiền thuế trên HĐ<input className={input} inputMode="numeric" placeholder={calc ? String(calc) : ''} value={f.vat} onChange={set('vat')} disabled={f.vatRateBp === ''} /></label>
      </div>
      {f.net && <p className="text-xs text-muted-foreground">Nợ {f.expenseAccount} {vnd(f.net)} + Nợ 1331 {vnd(String(vat))} / Có 331: <b>{vnd(String(BigInt(f.net) + vat))} đ</b></p>}
      <GuardButton
        disabled={pending} missing={[!f.supplierId && 'nhà cung cấp', !f.serial && 'số sê-ri', !f.invoiceNo && 'số hoá đơn', !f.net && 'số tiền', f.description.length < 3 && 'mô tả (ít nhất 3 ký tự)']}
        className={primary}
        onClick={() => act(() => createPurchaseInvoice({ ...f, vatRateBp: f.vatRateBp === '' ? undefined : Number(f.vatRateBp), vat: f.vat || undefined, usaliDept: f.usaliDept || undefined }), (d) => `Đã ghi hoá đơn, tổng ${vnd(d.total)} đ`, () => setF({ ...blank, supplierId: f.supplierId, propertyId: f.propertyId, serial: f.serial }))}
      >
        Ghi sổ hoá đơn
      </GuardButton>
      {note}
    </div>
  );
}

/** Phase 96: bổ sung số chứng từ chuyển khoản cho hoá đơn từ 5 triệu đã trả qua ngân hàng */
export function NonCashRefButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ paidAt: today(), ref: '' });
  const { act, pending, note } = useAct();
  if (!open) return <button className="text-xs text-primary hover:underline" onClick={() => setOpen(true)}>Ghi chứng từ CK</button>;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <DateInput aria-label="Ngày thanh toán" className="rounded border border-border px-1 py-0.5 text-xs" value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} />
      <input className="rounded border border-border px-1 py-0.5 text-xs" placeholder="Số chứng từ ngân hàng" aria-label="Số chứng từ ngân hàng" value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} />
      <GuardButton disabled={pending} missing={[f.ref.trim().length < 4 && 'số tham chiếu (ít nhất 4 ký tự)']} className={ghost} onClick={() => act(() => attachNonCashRef(id, f.ref.trim(), f.paidAt), () => 'Đã ghi chứng từ')}>Lưu</GuardButton>
      {note}
    </div>
  );
}

export function CancelInvoiceButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ postingDate: today(), reason: '' });
  const { act, pending, note } = useAct();
  if (!open) return <button className="text-xs text-destructive hover:underline" onClick={() => setOpen(true)}>Huỷ</button>;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <DateInput aria-label="Ngày hạch toán" className="rounded border border-border px-1 py-0.5 text-xs" value={f.postingDate} onChange={(e) => setF({ ...f, postingDate: e.target.value })} />
      <input className="rounded border border-border px-1 py-0.5 text-xs" placeholder="Lý do huỷ" aria-label="Lý do huỷ" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      <GuardButton disabled={pending} missing={[f.reason.length < 5 && 'lý do (ít nhất 5 ký tự)']} className={ghost} onClick={() => act(() => cancelPurchaseInvoice(id, f.postingDate, f.reason), () => 'Đã huỷ')}>Xác nhận</GuardButton>
      {note}
    </div>
  );
}

export function SupplierForm({ supplier }: { supplier?: Supplier }) {
  const blank = { code: '', name: '', taxCode: '', address: '', phone: '', email: '', bankAccount: '', paymentTermDays: '0' };
  const [f, setF] = useState(supplier ? { ...blank, ...Object.fromEntries(Object.entries(supplier).map(([k, v]) => [k, v === null ? '' : String(v)])) } : blank);
  const [open, setOpen] = useState(!supplier);
  const { act, pending, note } = useAct();
  const ask = useConfirm();
  if (!open) return <button className="min-h-11 rounded-md px-2 text-sm hover:bg-muted hover:underline" onClick={() => setOpen(true)}>Sửa</button>;
  const body = () => {
    const b: Record<string, unknown> = { name: f.name, paymentTermDays: Number(f.paymentTermDays || 0) };
    for (const k of ['taxCode', 'address', 'phone', 'email', 'bankAccount'] as const) if (f[k]) b[k] = f[k];
    return b;
  };
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: k === 'code' ? e.target.value.toUpperCase() : e.target.value });
  return (
    <div className={cn('space-y-2 text-sm', !supplier && 'rounded-lg border border-border p-3')}>
      {!supplier && <div className="font-medium">Thêm nhà cung cấp</div>}
      <div className="grid grid-cols-2 gap-2 text-xs">
        {!supplier && <label>Mã<input className={input} value={f.code} onChange={set('code')} /></label>}
        <label className={supplier ? 'col-span-2' : ''}>Tên<input className={input} value={f.name} onChange={set('name')} /></label>
        <label>Mã số thuế<input className={input} value={f.taxCode} onChange={set('taxCode')} /></label>
        <label>Hạn thanh toán (ngày)<input className={input} inputMode="numeric" value={f.paymentTermDays} onChange={(e) => setF({ ...f, paymentTermDays: digits(e.target.value) })} /></label>
        <label>Điện thoại<input className={input} value={f.phone} onChange={set('phone')} /></label>
        <label>Email<input className={input} value={f.email} onChange={set('email')} /></label>
        <label className="col-span-2">Tài khoản ngân hàng<input className={input} value={f.bankAccount} onChange={set('bankAccount')} /></label>
        <label className="col-span-2">Địa chỉ<input className={input} value={f.address} onChange={set('address')} /></label>
      </div>
      <div className="flex gap-2">
        <GuardButton
          disabled={pending || (!supplier && f.code.length < 2)} missing={[f.name.length < 2 && 'tên (ít nhất 2 ký tự)']}
          className={primary}
          onClick={() => (supplier ? act(() => updateSupplier(supplier.id, body()), () => 'Đã lưu', () => setOpen(false)) : act(() => createSupplier({ code: f.code, ...body() }), (d) => `Đã thêm ${d.code}`, () => setF(blank)))}
        >
          Lưu
        </GuardButton>
        {supplier && <button className={ghost} onClick={() => setOpen(false)}>Đóng</button>}
        {supplier && <button disabled={pending} className={ghost} onClick={async () => { if (await ask({ action: 'ap.supplier_toggle', subject: `${supplier.code}: ${supplier.name}`, details: [supplier.isActive ? 'Không chọn được nhà cung cấp này khi nhập hoá đơn mua, trả tiền. Công nợ cũ giữ nguyên.' : 'Nhà cung cấp dùng lại được cho hoá đơn mua mới.'], confirmLabel: supplier.isActive ? 'Ngừng dùng' : 'Dùng lại', danger: supplier.isActive })) act(() => updateSupplier(supplier.id, { isActive: !supplier.isActive }), () => 'Đã lưu'); }}>{supplier.isActive ? 'Ngừng dùng' : 'Dùng lại'}</button>}
      </div>
      {note}
    </div>
  );
}
