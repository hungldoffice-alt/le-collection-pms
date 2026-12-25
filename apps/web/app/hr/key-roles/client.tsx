'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { fmtDate, KEY_ROLE_CHAIN_OK, KEY_ROLE_LABEL, KEY_ROLES, type KeyRole } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { assignKeyRole, grantActing, revokeActing, revokeKeyRole } from './actions';
import type { ActingOptions, Candidate } from './types';
import { TimeInput } from '@/components/pms/time-input';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok }); if (!r.error) after?.(); });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}
/** Giờ Việt Nam → ISO có múi giờ */
const vnIso = (date: string, time: string) => `${date}T${time || '00:00'}:00+07:00`;

/** Phase 159: phân công người phụ trách / người dự phòng (có chứng nhận) cho vị trí then chốt */
export function AssignForm({ properties, chainEditable, candidates, today }: { properties: { id: string; name: string; roles: string[] }[]; chainEditable: boolean; candidates: Candidate[]; today: string }) {
  const { busy, go, node } = useRun();
  const [pid, setPid] = useState(properties[0]?.id ?? (chainEditable ? '*' : ''));
  const roleOptions: KeyRole[] = pid === '*' ? [...KEY_ROLE_CHAIN_OK] : ((properties.find((p) => p.id === pid)?.roles ?? []) as KeyRole[]);
  const [role, setRole] = useState<KeyRole>(roleOptions[0] ?? 'CHIEF_ACCOUNTANT');
  const [emp, setEmp] = useState('');
  const [kind, setKind] = useState<'PRIMARY' | 'BACKUP'>('BACKUP');
  const [cert, setCert] = useState('');
  const [certOn, setCertOn] = useState('');
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  const effRole = roleOptions.includes(role) ? role : roleOptions[0];
  const list = candidates.filter((c) => effRole !== 'NIGHT_AUDITOR' || c.nightAuditCertified);
  const ready = !!pid && !!effRole && !!emp && (kind === 'PRIMARY' || (cert.trim().length >= 3 && !!certOn));
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Cơ sở<select className={cn(ui.input, 'mt-1 block w-44')} value={pid} onChange={(e) => setPid(e.target.value)}>{properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}{chainEditable && <option value="*">Toàn chuỗi</option>}</select></label>
        <label className="block">Vị trí<select className={cn(ui.input, 'mt-1 block w-48')} value={effRole ?? ''} onChange={(e) => setRole(e.target.value as KeyRole)}>{roleOptions.map((r) => <option key={r} value={r}>{KEY_ROLE_LABEL[r]}</option>)}</select></label>
        <label className="block">Vai trò<select className={cn(ui.input, 'mt-1 block w-36')} value={kind} onChange={(e) => setKind(e.target.value as 'PRIMARY' | 'BACKUP')}><option value="PRIMARY">Người phụ trách</option><option value="BACKUP">Người dự phòng</option></select></label>
        <label className="block">Nhân viên<select className={cn(ui.input, 'mt-1 block w-64')} value={emp} onChange={(e) => setEmp(e.target.value)}><option value="">{list.length ? 'Chọn nhân viên' : 'Không có nhân viên đủ điều kiện'}</option>{list.map((c) => <option key={c.id} value={c.id}>{c.code} {c.fullName}{c.position ? `, ${c.position}` : ''}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Số chứng nhận / biên bản đào tạo<input className={cn(ui.input, 'mt-1 block w-56')} value={cert} onChange={(e) => setCert(e.target.value)} maxLength={120} /></label>
        <label className="block">Ngày cấp<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={certOn} max={today} onChange={(e) => setCertOn(e.target.value)} /></div></label>
        <label className="block">Hiệu lực đến<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={until} min={today} onChange={(e) => setUntil(e.target.value)} /></div></label>
        <label className="block flex-1">Ghi chú<input className={cn(ui.input, 'mt-1 block w-full')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
      </div>
      {effRole === 'NIGHT_AUDITOR' && <p className="text-xs text-muted-foreground">Kiểm toán đêm chỉ chọn được người đang có chứng chỉ kiểm toán đêm còn hiệu lực.</p>}
      {kind === 'BACKUP' && <p className="text-xs text-muted-foreground">Người dự phòng phải có số chứng nhận hoặc biên bản đào tạo và ngày cấp.</p>}
      <GuardButton className={ui.primary} disabled={busy} missing={[!ready]} onClick={() => go(() => assignKeyRole({ propertyId: pid === '*' ? null : pid, roleCode: effRole, employeeId: emp, kind, certificationRef: cert.trim() || undefined, certifiedOn: certOn || undefined, validUntil: until || undefined, note: note.trim() || undefined }), 'Đã phân công', () => { setEmp(''); setCert(''); setCertOn(''); setUntil(''); setNote(''); })}>Phân công</GuardButton>
      {node}
    </div>
  );
}

export function RevokeKeyRole({ id, who }: { id: string; who: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <button className={cn(ui.small, 'h-7 text-xs')} onClick={() => setOpen(true)}>Thu hồi</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input className={cn(ui.input, 'h-7 w-48 text-xs')} placeholder="Lý do (ít nhất 5 ký tự)" aria-label="Lý do (ít nhất 5 ký tự)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} autoFocus />
      <GuardButton className={cn(ui.small, 'h-7 text-xs')} disabled={busy} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={async () => {
        if (!(await ask({ action: 'hr.keyrole_revoke', subject: who }))) return;
        go(() => revokeKeyRole(id, reason.trim()), 'Đã thu hồi');
      }}>Xác nhận</GuardButton>
      <button className={cn(ui.ghost, 'h-7 text-xs')} onClick={() => setOpen(false)}>Bỏ</button>
      {node}
    </span>
  );
}

/** Giao quyền thay có thời hạn: chức danh tạm thời cho một tài khoản, hết hạn tự mất hiệu lực */
export function ActingForm({ properties, isAdmin, options, today }: { properties: { id: string; name: string }[]; isAdmin: boolean; options: ActingOptions; today: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [pid, setPid] = useState(properties[0]?.id ?? (isAdmin ? '*' : ''));
  const [pos, setPos] = useState('');
  const [user, setUser] = useState('');
  const [forUser, setForUser] = useState('');
  const [keyRole, setKeyRole] = useState('');
  const [d1, setD1] = useState(today);
  const [t1, setT1] = useState('08:00');
  const [d2, setD2] = useState('');
  const [t2, setT2] = useState('18:00');
  const [reason, setReason] = useState('');
  const positions = options.positions.filter((p) => isAdmin || !p.adminOnly);
  const ready = !!pid && !!pos && !!user && !!d1 && !!d2 && reason.trim().length >= 10;
  const posName = options.positions.find((p) => p.id === pos)?.name ?? '';
  const userName = options.users.find((u) => u.id === user)?.fullName ?? '';
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Cơ sở<select className={cn(ui.input, 'mt-1 block w-44')} value={pid} onChange={(e) => setPid(e.target.value)}>{properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}{isAdmin && <option value="*">Toàn chuỗi</option>}</select></label>
        <label className="block">Chức danh tạm giao<select className={cn(ui.input, 'mt-1 block w-56')} value={pos} onChange={(e) => setPos(e.target.value)}><option value="">Chọn chức danh</option>{positions.map((p) => <option key={p.id} value={p.id}>{p.name}{p.department ? ` (${p.department})` : ''}</option>)}</select></label>
        <label className="block">Người nhận quyền thay<select className={cn(ui.input, 'mt-1 block w-56')} value={user} onChange={(e) => setUser(e.target.value)}><option value="">Chọn tài khoản</option>{options.users.map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.username})</option>)}</select></label>
        <label className="block">Thay cho<select className={cn(ui.input, 'mt-1 block w-48')} value={forUser} onChange={(e) => setForUser(e.target.value)}><option value="">Không ghi</option>{options.users.map((u) => <option key={u.id} value={u.username}>{u.fullName}</option>)}</select></label>
        <label className="block">Vị trí then chốt<select className={cn(ui.input, 'mt-1 block w-44')} value={keyRole} onChange={(e) => setKeyRole(e.target.value)}><option value="">Không</option>{KEY_ROLES.map((r) => <option key={r} value={r}>{KEY_ROLE_LABEL[r]}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Từ ngày<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={d1} min={today} onChange={(e) => setD1(e.target.value)} /></div></label>
        <label className="block">Giờ<TimeInput className={cn(ui.input, 'mt-1 block w-28')} value={t1} onChange={(e) => setT1(e.target.value)} /></label>
        <label className="block">Đến ngày<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={d2} min={d1 || today} onChange={(e) => setD2(e.target.value)} /></div></label>
        <label className="block">Giờ<TimeInput className={cn(ui.input, 'mt-1 block w-28')} value={t2} onChange={(e) => setT2(e.target.value)} /></label>
        <label className="block flex-1">Lý do (ít nhất 10 ký tự)<input className={cn(ui.input, 'mt-1 block w-full')} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Kế toán trưởng nghỉ phép, kiểm toán đêm ốm…" /></label>
      </div>
      <p className="text-xs text-muted-foreground">Tối đa {options.maxDays} ngày. Chức danh có vai trò quản lý hoặc quyền giao quyền thay chỉ quản trị hệ thống giao. Người nhận dùng được quyền ngay khi tới giờ bắt đầu và mất quyền khi hết hạn.</p>
      <GuardButton className={ui.primary} disabled={busy} missing={[!ready]} onClick={async () => {
        if (!(await ask({ action: 'hr.acting_grant', subject: `${userName} thay ${posName}`, details: [`Từ ${t1} ${fmtDate(d1)} đến ${t2} ${fmtDate(d2)}`] }))) return;
        go(() => grantActing({ propertyId: pid === '*' ? null : pid, positionId: pos, delegateUserId: user, startsAt: vnIso(d1, t1), endsAt: vnIso(d2, t2), reason: reason.trim(), keyRole: keyRole || undefined, forUsername: forUser || undefined }), 'Đã giao quyền thay', () => { setPos(''); setUser(''); setForUser(''); setKeyRole(''); setD2(''); setReason(''); });
      }}>Giao quyền thay</GuardButton>
      {node}
    </div>
  );
}

export function RevokeActing({ id, who }: { id: string; who: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <button className={cn(ui.small, 'h-7 text-xs')} onClick={() => setOpen(true)}>Thu hồi</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input className={cn(ui.input, 'h-7 w-48 text-xs')} placeholder="Lý do (ít nhất 5 ký tự)" aria-label="Lý do (ít nhất 5 ký tự)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} autoFocus />
      <GuardButton className={cn(ui.small, 'h-7 text-xs')} disabled={busy} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={async () => {
        if (!(await ask({ action: 'hr.acting_revoke', subject: who }))) return;
        go(() => revokeActing(id, reason.trim()), 'Đã thu hồi');
      }}>Xác nhận</GuardButton>
      <button className={cn(ui.ghost, 'h-7 text-xs')} onClick={() => setOpen(false)}>Bỏ</button>
      {node}
    </span>
  );
}
