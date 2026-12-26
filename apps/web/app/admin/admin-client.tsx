'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { LinkableEmployee, PermCatalog, PositionRow, Property, UserAccess, UserRow } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { useConfirm } from '@/components/pms/confirm';
import { propertyShort } from '@/components/pms/property';
import { createPosition, createUser, linkEmployee, loadTemplates, lockUser, setPositions, unlockUser, updatePosition, updateUser, userAccess } from './actions';
import { ROLE_ORDER, ROLE_VI } from './labels';

export function useAct() {
  const router = useRouter();
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const go = <T,>(fn: () => Promise<{ error?: string; data?: T }>, after?: (d: T) => void) =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await fn();
      if (r.error) return setErr(r.error);
      after?.(r.data as T);
      router.refresh();
    });
  const note = err ? <Alert variant="destructive" className="text-sm">{err}</Alert> : msg ? <Alert className="text-sm">{msg}</Alert> : null;
  return { go, pending, note, setErr, setMsg };
}

type PosInput = { positionId: string; propertyId: string | null };
/** Những gì người đang đăng nhập cấp được: chain = quản trị toàn hệ thống */
export type Grant = { chain: boolean; positions: PositionRow[]; props: Property[] };

/** Danh sách chức danh theo cơ sở; kiêm nhiệm = nhiều dòng */
function PositionRows({ rows, setRows, grant: { chain, positions, props } }: { rows: PosInput[]; setRows: (r: PosInput[]) => void; grant: Grant }) {
  const active = positions.filter((p) => p.isActive);
  const depts = [...new Set(active.map((p) => p.department))];
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_12rem_auto]">
          <select aria-label="Chức danh" className={ui.input} value={r.positionId} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, positionId: e.target.value } : x)))}>
            <option value="">Chọn chức danh</option>
            {depts.map((d) => (
              <optgroup key={d} label={d}>
                {active.filter((p) => p.department === d).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
              </optgroup>
            ))}
          </select>
          <select aria-label="Cơ sở" className={cn(ui.input, 'col-start-1 sm:col-start-auto')} value={r.propertyId ?? ''} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, propertyId: e.target.value || null } : x)))}>
            {chain && <option value="">Toàn chuỗi</option>}
            {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button type="button" aria-label="Bỏ dòng" className={cn(ui.small, 'row-start-1 col-start-2 sm:row-auto sm:col-auto')} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
        </div>
      ))}
      <button type="button" className={ui.small} onClick={() => setRows([...rows, { positionId: '', propertyId: props[0]?.id ?? null }])}><Plus className="size-4" /> Thêm chức danh (kiêm nhiệm)</button>
    </div>
  );
}

/** Cấp tài khoản mới theo chức danh (quy định: tên đăng nhập viết tắt, không trùng; mật khẩu từ 8 ký tự) */
export function NewUserDialog({ grant }: { grant: Grant }) {
  const { props } = grant;
  const [open, setOpen] = useState(false);
  const blank = { username: '', fullName: '', password: '' };
  const [f, setF] = useState(blank);
  const [rows, setRows] = useState<PosInput[]>([{ positionId: '', propertyId: props[0]?.id ?? null }]);
  const { go, pending, note, setErr } = useAct();
  const valid = rows.filter((r) => r.positionId);
  const ok = /^[a-z0-9._-]{3,32}$/i.test(f.username) && f.fullName.trim().length >= 2 && f.password.length >= 8 && valid.length > 0;
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); }}>
      <DialogTrigger className={ui.primary}>Cấp tài khoản</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Cấp tài khoản</DialogTitle>
          <DialogDescription>Quyền đi theo chức danh tại từng cơ sở. Kiêm nhiệm thì thêm dòng, tài khoản có đủ quyền của mọi chức danh. Bàn giao mật khẩu trực tiếp, người dùng đổi ngay lần đầu.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <label className="space-y-1">Tên đăng nhập<input className={ui.input} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') })} placeholder="nva" autoComplete="off" /></label>
          <label className="space-y-1">Họ tên<input className={ui.input} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} placeholder="Nguyễn Văn An" /></label>
          <label className="space-y-1">Mật khẩu ban đầu<input type="password" className={ui.input} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /><span className="text-xs text-muted-foreground">Từ 8 ký tự</span></label>
        </div>
        <div className="space-y-1 text-sm">
          <div className="font-medium">Chức danh</div>
          <PositionRows rows={rows} setRows={setRows} grant={grant} />
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={() => go(() => createUser({ ...f, fullName: f.fullName.trim(), positions: valid }), () => { setOpen(false); setF(blank); })}>Tạo tài khoản</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Sửa chức danh, họ tên, đặt lại mật khẩu, khoá / mở khoá */
export function UserDialog({ user, grant, self = false, employees = [] }: { user: UserRow; grant: Grant; self?: boolean; employees?: LinkableEmployee[] }) {
  const { props } = grant;
  const editable = !user.lockedFor;
  const [open, setOpen] = useState(false);
  const init = () => user.positions.map((p) => ({ positionId: p.position.id, propertyId: p.propertyId }));
  const [rows, setRows] = useState<PosInput[]>(init);
  const [fullName, setFullName] = useState(user.fullName);
  const [password, setPassword] = useState('');
  const [empId, setEmpId] = useState(user.employee?.id ?? '');
  const [access, setAccess] = useState<UserAccess[] | null>(null);
  const { go, pending, note, setErr, setMsg } = useAct();
  const ask = useConfirm();
  const valid = rows.filter((r) => r.positionId);
  const subject = `${user.username}: ${user.fullName}`;
  const lock = async () => {
    const ok = await ask({ action: 'sys.user_lock', subject, details: ['Người dùng bị đăng xuất và không đăng nhập được cho đến khi mở khoá.', 'Lý do được ghi nhật ký.'], confirmLabel: 'Khoá tài khoản' });
    if (ok) go(() => lockUser(user.id, ok.reason ?? ''), () => setMsg('Đã khoá tài khoản.'));
  };
  const unlock = async () => {
    if (await ask({ action: 'sys.user_unlock', subject, details: [`Đang khoá: ${user.lockReason ?? ''}`], confirmLabel: 'Mở khoá' })) go(() => unlockUser(user.id), () => setMsg('Đã mở khoá.'));
  };
  /** Chức danh hoặc họ tên đã sửa mà chưa lưu: hỏi trước khi đóng (chuyển sang người khác) */
  const dirty = JSON.stringify(rows) !== JSON.stringify(init()) || fullName !== user.fullName || password !== '' || empId !== (user.employee?.id ?? '');
  const onOpenChange = async (o: boolean) => {
    if (!o && dirty && !pending && !(await ask({ action: 'sys.discard_changes', subject, details: ['Chức danh, cơ sở, họ tên, mật khẩu hoặc nhân viên vừa chọn chưa được lưu sẽ mất.'], confirmLabel: 'Bỏ thay đổi', danger: true }))) return;
    setOpen(o); setErr('');
    if (o) { setRows(init()); setFullName(user.fullName); setPassword(''); setEmpId(user.employee?.id ?? ''); setAccess(null); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger className={ui.small}>{editable || self ? 'Sửa' : 'Xem'}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{user.username}: {user.fullName}</DialogTitle>
          <DialogDescription>{user.isActive ? 'Đang hoạt động' : `Đang khoá: ${user.lockReason ?? ''}`}{user.employee ? `. Hồ sơ nhân viên ${user.employee.code}` : ''}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto text-sm">
          {user.lockedFor && <Alert className="text-sm">{self ? 'Đây là tài khoản của bạn: ở đây chỉ sửa được họ tên. Đổi mật khẩu ở trang Tài khoản của tôi; đổi chức danh nhờ quản trị toàn hệ thống.' : user.lockedFor}</Alert>}
          {editable && <section className="space-y-1">
            <div className="font-medium">Chức danh</div>
            <PositionRows rows={rows} setRows={setRows} grant={grant} />
            {user.roles.length > 0 && <p className="text-xs text-muted-foreground">Vai trò gán trực tiếp (cách cũ): {user.roles.map((r) => `${ROLE_VI[r.role] ?? r.role}${r.propertyId ? ` tại ${propertyShort(r.propertyId, grant.props)}` : ''}`).join(', ')}</p>}
            <button className={ui.primary} disabled={pending} onClick={() => go(() => setPositions(user.id, valid), () => setMsg('Đã lưu chức danh.'))}>Lưu chức danh</button>
          </section>}
          {editable && <EmployeeLink user={user} employees={employees} props={props} empId={empId} setEmpId={setEmpId} pending={pending} save={(id, label) => go(() => linkEmployee(user.id, id, label), () => setMsg(id ? `Đã gắn với nhân viên ${label}.` : 'Đã bỏ gắn nhân viên.'))} />}
          {(editable || self) && <section className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className="space-y-1">Họ tên<input className={ui.input} value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
            <GuardButton className={ui.ghost} disabled={pending} missing={[fullName.trim().length < 2 && 'họ tên (ít nhất 2 ký tự)']} onClick={() => go(() => updateUser(user.id, { fullName: fullName.trim() }), () => setMsg('Đã đổi họ tên.'))}>Lưu họ tên</GuardButton>
            {editable && <><label className="space-y-1">Đặt lại mật khẩu<input type="password" className={ui.input} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="Từ 8 ký tự" /></label>
            <GuardButton className={ui.ghost} disabled={pending} missing={[password.length < 8 && 'mật khẩu (ít nhất 8 ký tự)']} onClick={() => go(() => updateUser(user.id, { password }), () => { setPassword(''); setMsg('Đã đặt lại mật khẩu. Bàn giao trực tiếp cho người dùng.'); })}>Đặt lại</GuardButton></>}
          </section>}
          {editable && <section className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            {user.isActive ? (
              <>
                <p className="text-muted-foreground">Khoá tạm thời khi rà soát hoặc nhân viên nghỉ phép dài. Hệ thống hỏi lý do trước khi khoá.</p>
                <button className={ui.danger} disabled={pending} onClick={lock}>Khoá tài khoản</button>
                <p className="text-muted-foreground">Nhập sai mật khẩu 5 lần trong 15 phút thì hệ thống tạm chặn đăng nhập 15 phút. Gỡ chặn khi đã xác minh đúng người.</p>
                <button className={ui.ghost} disabled={pending} onClick={() => go(() => unlockUser(user.id), () => setMsg('Đã gỡ chặn đăng nhập sai.'))}>Gỡ chặn đăng nhập sai</button>
              </>
            ) : (
              <>
                <p className="text-muted-foreground">Khoá bởi {user.lockedBy ?? 'hệ thống'}: {user.lockReason}</p>
                <button className={ui.ghost} disabled={pending} onClick={unlock}>Mở khoá</button>
              </>
            )}
          </section>}
          <section className="space-y-2">
            <button className={ui.small} disabled={pending} onClick={() => go(() => userAccess(user.id), (d) => setAccess(d))}>Xem quyền hiệu lực theo cơ sở</button>
            {access && (
              <ul className="divide-y rounded-md border">
                {access.map((a) => (
                  <li key={a.propertyId} className="px-3 py-2">
                    <div className="font-medium">{a.propertyName}</div>
                    <div className="text-xs text-muted-foreground">{a.roles.length ? a.roles.map((r) => ROLE_VI[r] ?? r).join(', ') : 'Không có quyền tại cơ sở này'}</div>
                    {a.perms.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{a.perms.map((c) => <Badge key={c} variant="outline" className="font-mono text-xs">{c}</Badge>)}</div>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        {note}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Gắn tài khoản với hồ sơ nhân viên: ô chọn chỉ có nhân viên còn làm việc chưa gắn ai (và nhân viên đang gắn).
 * Gắn xong thì nghỉ việc / đình chỉ tự khoá tài khoản; chấm công, ca, nhật ký khớp đúng người.
 */
function EmployeeLink({ user, employees, props, empId, setEmpId, pending, save }: { user: UserRow; employees: LinkableEmployee[]; props: Property[]; empId: string; setEmpId: (v: string) => void; pending: boolean; save: (employeeId: string | null, label: string) => void }) {
  const pname = new Map(props.map((p) => [p.id, p.name]));
  const free = employees.filter((e) => !e.userId || e.userId === user.id);
  const byProp = [...new Set(free.map((e) => e.propertyId))];
  const picked = free.find((e) => e.id === empId);
  const label = picked ? `${picked.code} ${picked.fullName}` : '';
  const current = user.employee?.id ?? '';
  return (
    <section className="space-y-1">
      <label htmlFor={`emp-${user.id}`} className="font-medium">Hồ sơ nhân viên</label>
      <p className="text-xs text-muted-foreground">Gắn tài khoản với đúng người trong Nhân sự. Nhân viên nghỉ việc hoặc bị đình chỉ thì tài khoản tự khoá.</p>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <select id={`emp-${user.id}`} className={ui.input} value={empId} onChange={(e) => setEmpId(e.target.value)}>
          <option value="">Chưa gắn nhân viên</option>
          {byProp.map((pid) => (
            <optgroup key={pid} label={pname.get(pid) ?? 'Cơ sở khác'}>
              {free.filter((e) => e.propertyId === pid).map((e) => <option key={e.id} value={e.id}>{e.code} · {e.fullName} · {e.position}{e.status === 'SUSPENDED' ? ' (đình chỉ)' : ''}</option>)}
            </optgroup>
          ))}
        </select>
        <button className={ui.ghost} disabled={pending || empId === current} onClick={() => save(empId || null, label)}>{empId ? 'Lưu gắn nhân viên' : 'Bỏ gắn'}</button>
      </div>
      {free.length === 0 && <p className={ui.empty}>Không còn nhân viên nào chưa gắn tài khoản. Thêm nhân viên ở mục Nhân sự trước.</p>}
    </section>
  );
}

/** Thêm / sửa chức danh: vai trò hệ thống (màn hình) và quyền chi tiết theo phân hệ */
export function PositionDialog({ cat, position, trigger }: { cat: PermCatalog; position?: PositionRow; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const init = () => ({ code: position?.code ?? '', name: position?.name ?? '', department: position?.department ?? '', roles: position?.roles ?? [], perms: position?.perms ?? [], isActive: position?.isActive ?? true, note: position?.note ?? '' });
  const [f, setF] = useState(init);
  const { go, pending, note, setErr } = useAct();
  const ask = useConfirm();
  const dirty = JSON.stringify(f) !== JSON.stringify(init());
  const onOpenChange = async (o: boolean) => {
    if (!o && dirty && !pending && !(await ask({ action: 'sys.discard_changes', subject: position ? `Chức danh ${position.code}` : 'Chức danh mới', details: ['Các vai trò và quyền vừa tick chưa được lưu sẽ mất.'], confirmLabel: 'Bỏ thay đổi', danger: true }))) return;
    setOpen(o); setErr(''); if (o) setF(init());
  };
  const depts = [...new Set(cat.templates.map((t) => t.department))];
  const toggleRole = (r: string) => setF({ ...f, roles: f.roles.includes(r) ? f.roles.filter((x) => x !== r) : [...f.roles, r] });
  const togglePerm = (c: string) => setF({ ...f, perms: f.perms.includes(c) ? f.perms.filter((x) => x !== c) : [...f.perms, c] });
  const fromRoles = () => setF({ ...f, perms: [...new Set(cat.roles.filter((r) => f.roles.includes(r.code)).flatMap((r) => r.perms))] });
  const ok = /^[A-Z0-9_-]{2,20}$/.test(f.code) && f.name.trim().length >= 2 && f.department.trim().length >= 2;
  const submit = () => {
    const body = { name: f.name.trim(), department: f.department.trim(), roles: f.roles, perms: f.perms, isActive: f.isActive, note: f.note || undefined };
    go(() => (position ? updatePosition(position.id, body) : createPosition({ ...body, code: f.code })), () => setOpen(false));
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{position ? `Chức danh ${position.code}` : 'Thêm chức danh'}</DialogTitle>
          <DialogDescription>Vai trò hệ thống mở màn hình của mảng việc; quyền chi tiết cho phép từng thao tác nhạy cảm. Sửa ở đây áp dụng ngay cho mọi tài khoản giữ chức danh{position ? ` (${position.userCount} tài khoản)` : ''}.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[62vh] space-y-4 overflow-y-auto text-sm">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1">Mã<input className={ui.input} value={f.code} disabled={!!position} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })} placeholder="FO-SUP" /></label>
            <label className="space-y-1">Tên chức danh<input className={ui.input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Giám sát lễ tân" /></label>
            <label className="space-y-1">Bộ phận<input className={ui.input} list="pos-depts" value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })} /><datalist id="pos-depts">{depts.map((d) => <option key={d} value={d} />)}</datalist></label>
          </div>
          <fieldset className="space-y-1">
            <legend className="font-medium">Vai trò hệ thống</legend>
            <div className="flex flex-wrap gap-2">
              {ROLE_ORDER.filter((r) => r !== 'ADMIN').map((r) => (
                <label key={r} className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1', f.roles.includes(r) && 'border-primary bg-accent')}>
                  <input type="checkbox" className="sr-only" checked={f.roles.includes(r)} onChange={() => toggleRole(r)} />
                  {ROLE_VI[r]}
                </label>
              ))}
            </div>
            <GuardButton type="button" className={ui.small} onClick={fromRoles} blocked={(!f.roles.length && 'Chưa chọn mục nào.')}>Lấy quyền mặc định của các vai trò đã chọn</GuardButton>
          </fieldset>
          {cat.modules.map((m) => {
            const perms = cat.permissions.filter((p) => p.module === m.key);
            const all = perms.every((p) => f.perms.includes(p.code));
            return (
              <fieldset key={m.key} className="rounded-lg border p-3">
                <legend className="flex items-center gap-2 px-1 font-medium">
                  {m.label}
                  <button type="button" className="min-h-11 rounded-md px-2 text-sm font-normal text-primary underline hover:bg-muted" onClick={() => setF({ ...f, perms: all ? f.perms.filter((c) => !perms.some((p) => p.code === c)) : [...new Set([...f.perms, ...perms.map((p) => p.code)])] })}>{all ? 'Bỏ hết' : 'Chọn hết'}</button>
                </legend>
                <div className="grid gap-1 sm:grid-cols-2">
                  {perms.map((p) => (
                    <label key={p.code} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-muted">
                      <input type="checkbox" className="mt-1" checked={f.perms.includes(p.code)} onChange={() => togglePerm(p.code)} />
                      <span>{p.label}{p.sensitive && <Badge variant="outline" className="ml-1 text-xs">nhạy cảm</Badge>}<span className="block font-mono text-xs text-muted-foreground">{p.code} · Smile: {p.smile}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          })}
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />Đang dùng (bỏ chọn: tài khoản giữ chức danh này mất quyền của nó)</label>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={submit}>{position ? 'Lưu chức danh' : 'Thêm chức danh'}</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LoadTemplatesButton() {
  const { go, pending, note, setMsg } = useAct();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button className={ui.ghost} disabled={pending} onClick={() => go(() => loadTemplates('lean'), (d) => setMsg(d.created ? `Đã thêm ${d.created} chức danh kiêm nhiệm.` : 'Đã có đủ bộ chức danh gọn.'))}>Nạp bộ gọn (10 chức danh kiêm nhiệm)</button>
        <button className={ui.ghost} disabled={pending} onClick={() => go(() => loadTemplates('smile'), (d) => setMsg(d.created ? `Đã thêm ${d.created} chức danh mẫu.` : 'Đã có đủ chức danh mẫu.'))}>Nạp bộ Smile đầy đủ (41 chức danh)</button>
      </div>
      {note}
    </div>
  );
}
