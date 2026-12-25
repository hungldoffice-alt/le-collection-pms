'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { isDigitalAsset } from '@lc/shared';
import { ackAlert, addDoc, renewDoc } from './actions';
import { KIND, OWNER_ROLE } from './kinds';

function useRun() {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string }>, after?: () => void) => start(async () => { const r = await fn(); setErr(r.error); if (!r.error) after?.(); });
  return { err, busy, go };
}

export function AddDocForm({ props }: { props: { id: string; name: string }[] }) {
  const init = { propertyId: props[0]?.id ?? '', kind: 'FIRE_SAFETY', name: '', docNumber: '', issuer: '', issueDate: '', expiryDate: '', renewalLeadDays: '60', note: '', renewalCost: '', ownerRole: '', autoRenew: false };
  const [v, setV] = useState(init);
  const { err, busy, go } = useRun();
  const bind = (k: Exclude<keyof typeof v, 'autoRenew'>) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });
  const digital = isDigitalAsset(v.kind);
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs">Cơ sở<select className={ui.input} {...bind('propertyId')}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="text-xs">Loại<select className={ui.input} value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value, renewalLeadDays: isDigitalAsset(e.target.value) ? '45' : '60' })}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="text-xs">Tên giấy tờ / hợp đồng<input className={ui.input} placeholder="Giấy chứng nhận thẩm duyệt PCCC" {...bind('name')} /></label>
        <label className="text-xs">Số<input className={ui.input} {...bind('docNumber')} /></label>
        <label className="text-xs">Nơi cấp / công ty bảo hiểm / nhà thầu<input className={ui.input} {...bind('issuer')} /></label>
        <label className="text-xs">Báo trước (ngày)<input className={ui.input} inputMode="numeric" {...bind('renewalLeadDays')} /></label>
        <label className="text-xs">Ngày cấp<DateInput className={ui.input} {...bind('issueDate')} /></label>
        <label className="text-xs">Ngày hết hạn<DateInput className={ui.input} {...bind('expiryDate')} /></label>
        <label className="text-xs">Ghi chú<input className={ui.input} {...bind('note')} /></label>
        {digital && (
          <>
            <label className="text-xs">Chi phí gia hạn (VND)<input className={ui.input} inputMode="numeric" placeholder="1500000" {...bind('renewalCost')} /></label>
            <label className="text-xs">Người phụ trách gia hạn<select className={ui.input} {...bind('ownerRole')}><option value="">Chưa giao</option>{Object.entries(OWNER_ROLE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="flex items-center gap-2 self-end text-xs"><input type="checkbox" checked={v.autoRenew} onChange={(e) => setV({ ...v, autoRenew: e.target.checked })} /> Nhà cung cấp tự gia hạn</label>
            <p className="text-xs text-muted-foreground sm:col-span-3">Không ghi mật khẩu, mã PIN chữ ký số hay khoá bí mật vào đây. Hệ thống báo trước 45 và 15 ngày.</p>
          </>
        )}
      </div>
      <div className="flex items-center gap-2">
        <GuardButton className={ui.primary} disabled={busy} missing={[!v.name && 'tên', !v.expiryDate && 'ngày hết hạn']} onClick={() => go(() => addDoc(v.propertyId, {
          kind: v.kind, name: v.name, expiryDate: v.expiryDate, renewalLeadDays: Number(v.renewalLeadDays || 60),
          ...(v.docNumber ? { docNumber: v.docNumber } : {}), ...(v.issuer ? { issuer: v.issuer } : {}), ...(v.issueDate ? { issueDate: v.issueDate } : {}), ...(v.note ? { note: v.note } : {}),
          ...(digital ? { autoRenew: v.autoRenew, ...(v.renewalCost ? { renewalCost: v.renewalCost.replace(/\D/g, '') } : {}), ...(v.ownerRole ? { ownerRole: v.ownerRole } : {}) } : {}),
        }), () => setV(init))}>Thêm</GuardButton>
        {err && <span className="text-destructive">{err}</span>}
      </div>
    </div>
  );
}

export function RenewForm({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ docNumber: '', issueDate: '', expiryDate: '' });
  const { err, busy, go } = useRun();
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Gia hạn</button>;
  return (
    <div className="flex flex-wrap items-end gap-2 text-xs">
      <input className={cn(ui.input, 'w-32')} placeholder="Số mới" aria-label="Số mới" value={v.docNumber} onChange={(e) => setV({ ...v, docNumber: e.target.value })} />
      <label>Ngày cấp<DateInput className={ui.input} value={v.issueDate} onChange={(e) => setV({ ...v, issueDate: e.target.value })} /></label>
      <label>Hạn mới<DateInput className={ui.input} value={v.expiryDate} onChange={(e) => setV({ ...v, expiryDate: e.target.value })} /></label>
      <GuardButton className={ui.small} disabled={busy} missing={[!v.expiryDate && 'ngày hết hạn']} onClick={() => go(() => renewDoc(id, { expiryDate: v.expiryDate, ...(v.docNumber ? { docNumber: v.docNumber } : {}), ...(v.issueDate ? { issueDate: v.issueDate } : {}) }), () => setOpen(false))}>Lưu gia hạn</GuardButton>
      {err && <span className="text-destructive">{err}</span>}
    </div>
  );
}

export function AckButton({ id }: { id: string }) {
  const { err, busy, go } = useRun();
  return (
    <>
      <button className={ui.small} disabled={busy} onClick={() => go(() => ackAlert(id))}>Đã nắm</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </>
  );
}
