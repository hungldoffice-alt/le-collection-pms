'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { AFFILIATE_KIND_LABEL, AFFILIATE_KINDS, fmtDate } from '@lc/shared';
import { vnd } from '@/lib/api';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { createAffiliate, evaluateCommissions, payout, previewPayout, updateAffiliate, voidCommission, type PayoutPreview } from './actions';

const pctToBp = (s: string) => Math.round(Number(s.replace(',', '.')) * 100);
const bpText = (bp: number) => String(bp / 100).replace('.', ',');
const TAX = /^[0-9]{10}([0-9]{2}|-[0-9]{3})?$/;

/** Khai cộng tác viên mới: mã giới thiệu ghi trên đặt phòng, tỷ lệ hoa hồng trên tiền phòng net */
export function NewAffiliate({ properties, defaultProperty }: { properties: { id: string; name: string }[]; defaultProperty: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ code: '', name: '', kind: 'INDIVIDUAL', propertyId: defaultProperty, pct: '5', taxCode: '', contact: '', isResident: true, isEmployee: false });
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const bp = pctToBp(f.pct);
  const valid = /^[A-Za-z0-9_-]{3,30}$/.test(f.code.trim()) && f.name.trim().length >= 2 && Number.isFinite(bp) && bp >= 0 && bp <= 3000 && (!f.taxCode || TAX.test(f.taxCode));
  if (!open) return <button className={ui.primary} onClick={() => setOpen(true)}>Thêm cộng tác viên</button>;
  return (
    <form
      className="grid gap-2 rounded-lg border border-border p-3 text-sm sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createAffiliate({ code: f.code.trim(), name: f.name.trim(), kind: f.kind, propertyId: f.propertyId || null, commissionBp: bp, taxCode: f.taxCode || null, contact: f.contact.trim() || null, isResident: f.isResident, isEmployee: f.isEmployee });
          setErr(r.error);
          if (!r.error) setOpen(false);
        });
      }}
    >
      <label className="block text-xs">Mã giới thiệu<input className={ui.input} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} maxLength={30} placeholder="VD: CTV-LAN" /></label>
      <label className="block text-xs">Tên<input className={ui.input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={160} /></label>
      <label className="block text-xs">Loại
        <select className={ui.input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{AFFILIATE_KINDS.map((k) => <option key={k} value={k}>{AFFILIATE_KIND_LABEL[k]}</option>)}</select>
      </label>
      <label className="block text-xs">Dùng ở
        <select className={ui.input} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>
          <option value="">Cả chuỗi</option>
          {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="block text-xs">Hoa hồng (% tiền phòng net, tối đa 30%)<input inputMode="decimal" className={ui.input} value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value.replace(/[^\d,.]/g, '') })} /></label>
      <label className="block text-xs">Mã số thuế / số định danh<input inputMode="numeric" className={ui.input} value={f.taxCode} onChange={(e) => setF({ ...f, taxCode: e.target.value.replace(/[^\d-]/g, '') })} maxLength={14} /></label>
      <label className="block text-xs sm:col-span-2">Liên hệ<input className={ui.input} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} maxLength={160} /></label>
      <div className="flex flex-col justify-end gap-1 text-xs">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.isResident} onChange={(e) => setF({ ...f, isResident: e.target.checked })} /> Cá nhân cư trú</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.isEmployee} onChange={(e) => setF({ ...f, isEmployee: e.target.checked })} /> Là nhân viên có hợp đồng lao động</label>
      </div>
      <div className="flex items-center gap-2 sm:col-span-3">
        <GuardButton className={ui.primary} disabled={busy} missing={[!valid]}>Lưu</GuardButton>
        <button type="button" className={ui.ghost} onClick={() => setOpen(false)}>Huỷ</button>
        {err && <span className="text-xs text-destructive">{err}</span>}
      </div>
    </form>
  );
}

export function EditAffiliate({ a }: { a: { id: string; commissionBp: number; hasTaxCode: boolean; isResident: boolean; isEmployee: boolean; isActive: boolean } }) {
  const [open, setOpen] = useState(false);
  const [pct, setPct] = useState(bpText(a.commissionBp));
  const [tax, setTax] = useState('');
  const [resident, setResident] = useState(a.isResident);
  const [employee, setEmployee] = useState(a.isEmployee);
  const [active, setActive] = useState(a.isActive);
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  if (!open) return <button className={ui.ghost} onClick={() => setOpen(true)}>Sửa</button>;
  const bp = pctToBp(pct);
  const valid = Number.isFinite(bp) && bp >= 0 && bp <= 3000 && (!tax || TAX.test(tax));
  return (
    <div className="space-y-1 text-xs">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Hoa hồng %<input inputMode="decimal" className={cn(ui.input, 'block w-20')} value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d,.]/g, ''))} /></label>
        <label className="block">{a.hasTaxCode ? 'Đổi mã số thuế' : 'Mã số thuế'}<input inputMode="numeric" className={cn(ui.input, 'block w-36')} value={tax} onChange={(e) => setTax(e.target.value.replace(/[^\d-]/g, ''))} maxLength={14} /></label>
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={resident} onChange={(e) => setResident(e.target.checked)} /> Cư trú</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={employee} onChange={(e) => setEmployee(e.target.checked)} /> Nhân viên có hợp đồng</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Đang hợp tác</label>
      <div className="flex items-center gap-2">
        <GuardButton className={ui.small} disabled={busy} missing={[!valid]} onClick={() => start(async () => { const r = await updateAffiliate(a.id, { commissionBp: bp, ...(tax ? { taxCode: tax } : {}), isResident: resident, isEmployee: employee, isActive: active }); setErr(r.error); if (!r.error) setOpen(false); })}>Lưu</GuardButton>
        <button className={ui.ghost} onClick={() => setOpen(false)}>Đóng</button>
      </div>
      {err && <p className="text-destructive">{err}</p>}
    </div>
  );
}

export function EvaluateButton({ propertyId }: { propertyId: string }) {
  const [res, setRes] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.ghost} disabled={busy} onClick={() => start(async () => { const r = await evaluateCommissions(propertyId); setRes(r.error ?? (r.data ? `${r.data.eligible} đủ điều kiện, ${r.data.voided} huỷ, ${r.data.waiting} còn chờ` : '')); })}>{busy ? 'Đang đối chiếu…' : 'Đối chiếu hoa hồng ngay'}</button>
      {res && <span className="text-xs text-muted-foreground">{res}</span>}
    </span>
  );
}

export function VoidButton({ id, subject }: { id: string; subject: string }) {
  const ask = useConfirm();
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span>
      <button className={ui.ghost} disabled={busy} onClick={async () => { const ok = await ask({ action: 'sm.affiliate_void', subject, details: ['Đã ghi sổ thì máy lập bút toán đảo'] }); if (!ok?.reason) return; start(async () => setErr((await voidCommission(id, ok.reason!)).error)); }}>Huỷ</button>
      {err && <span className="block text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** Chi hoa hồng: chọn dòng đủ điều kiện → xem trước thuế khấu trừ → ghi số chứng từ chi → chi */
export function PayoutPanel({ propertyId, affiliate, rows }: { propertyId: string; affiliate: { id: string; code: string; name: string }; rows: { id: string; code: string; checkOut: string; amount: string }[] }) {
  const ask = useConfirm();
  const [sel, setSel] = useState<string[]>(rows.map((r) => r.id));
  const [pv, setPv] = useState<PayoutPreview>();
  const [ref, setRef] = useState('');
  const [err, setErr] = useState<string>();
  const [done, setDone] = useState(false);
  const [busy, start] = useTransition();
  const toggle = (id: string) => { setPv(undefined); setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]); };
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="font-medium">{affiliate.code} {affiliate.name}</div>
      <ul className="space-y-0.5">
        {rows.map((r) => (
          <li key={r.id}><label className="flex items-center gap-2"><input type="checkbox" checked={sel.includes(r.id)} onChange={() => toggle(r.id)} /> Đặt phòng {r.code}, trả phòng {fmtDate(r.checkOut)}: <span className="tabular-nums">{vnd(r.amount)} ₫</span></label></li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <GuardButton className={ui.ghost} disabled={busy} blocked={(!sel.length && 'Chưa chọn mục nào.')} onClick={() => start(async () => { const r = await previewPayout(propertyId, affiliate.id, sel); setErr(r.error); setPv(r.data); })}>Xem trước thuế khấu trừ</GuardButton>
        {pv && (
          <>
            <input className={cn(ui.input, 'w-44')} placeholder="Số chứng từ chi (UNC)" aria-label="Số chứng từ chi" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} />
            <GuardButton
              className={ui.primary}
              disabled={busy} missing={[ref.trim().length < 2 && 'số tham chiếu (ít nhất 2 ký tự)']}
              onClick={async () => {
                const ok = await ask({ action: 'sm.affiliate_payout', subject: `${affiliate.code} ${affiliate.name}`, details: [`Hoa hồng ${vnd(pv.gross)} ₫, khấu trừ TNCN ${vnd(pv.withheld)} ₫, thực chi ${vnd(pv.net)} ₫`, `Ghi sổ ngày ${fmtDate(pv.paidOn)}: Nợ 331 / Có 3335 / Có 1121`] });
                if (!ok) return;
                start(async () => { const r = await payout(propertyId, affiliate.id, sel, ref.trim()); setErr(r.error); setDone(!r.error); });
              }}
            >
              Chi {vnd(pv.net)} ₫
            </GuardButton>
          </>
        )}
      </div>
      {pv && (
        <p className={cn('text-xs', pv.splitWarning ? 'text-warning' : 'text-muted-foreground')}>
          {pv.count} dòng, tổng {vnd(pv.gross)} ₫ · {pv.reasonLabel}{pv.rateBp ? ` (${bpText(pv.rateBp)}%)` : ''}: khấu trừ {vnd(pv.withheld)} ₫ · ngưỡng khấu trừ {vnd(pv.thresholdVnd)} ₫/lần chi
          {pv.splitWarning && ' · Cảnh báo: cộng các lần chi trong 7 ngày đã vượt ngưỡng, có thể đang chia nhỏ để tránh khấu trừ.'}
        </p>
      )}
      {done && <p className="text-xs text-success">Đã chi và ghi sổ khấu trừ.</p>}
      {err && <p className="text-xs text-destructive">{err}</p>}
    </div>
  );
}
