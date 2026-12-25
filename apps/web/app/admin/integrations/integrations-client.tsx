'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { createKey, expireOld, replayDead, replayOne, revokeKey, rotateKey } from './actions';

type Res = { error?: string; data?: unknown };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: (d: unknown) => string) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok: ok(r.data) }); });
  return { msg, busy, go };
}
const Msg = ({ m }: { m: { ok?: string; err?: string } }) => (m.err ? <span className="text-xs text-destructive">{m.err}</span> : m.ok ? <span className="text-xs text-success">{m.ok}</span> : null);

/** Khoá vừa tạo / xoay chỉ hiện một lần */
function ShowKey({ k }: { k: string }) {
  return (
    <div className="space-y-1 rounded-md border border-warning p-2 text-xs">
      <p>Chép khoá này vào cấu hình đối tác ngay. Trang sẽ không hiện lại.</p>
      <code className="block break-all rounded bg-muted p-1">{k}</code>
      <button className={ui.small} onClick={() => void navigator.clipboard.writeText(k)}>Chép</button>
    </div>
  );
}

export function ReplayOne({ id }: { id: string }) {
  const { msg, busy, go } = useRun();
  return <span className="inline-flex items-center gap-2"><button className={ui.small} disabled={busy} onClick={() => go(() => replayOne(id), () => 'Đã đưa vào hàng gửi')}>Gửi lại</button><Msg m={msg} /></span>;
}

export function ReplayAll({ topics }: { topics: string[] }) {
  const [t, setT] = useState('');
  const { msg, busy, go } = useRun();
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm">
      <select aria-label="Loại sự kiện" className={cn(ui.input, 'w-48')} value={t} onChange={(e) => setT(e.target.value)}><option value="">Mọi loại</option>{topics.map((x) => <option key={x} value={x}>{x}</option>)}</select>
      <button className={ui.small} disabled={busy} onClick={() => go(() => replayDead(t || undefined), (d) => `Đã đưa ${(d as { replayed: number }).replayed} bản tin vào hàng gửi`)}>Gửi lại hàng chết</button>
      <Msg m={msg} />
    </span>
  );
}

export function NewKey() {
  const [v, setV] = useState({ name: '', username: '' });
  const [key, setKey] = useState('');
  const { msg, busy, go } = useRun();
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs">Tên đối tác / mục đích<input className={cn(ui.input, 'w-56')} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
        <label className="text-xs">Tài khoản dịch vụ (không dùng tài khoản quản trị)<input className={cn(ui.input, 'w-48')} value={v.username} onChange={(e) => setV({ ...v, username: e.target.value.trim() })} /></label>
        <GuardButton className={ui.primary} disabled={busy} missing={[v.name.length < 3 && 'tên (ít nhất 3 ký tự)', v.username.length < 3 && 'tên đăng nhập (ít nhất 3 ký tự)']} onClick={() => go(async () => { const r = await createKey(v.name, v.username); if (r.data) setKey(r.data.key); return r; }, () => 'Đã tạo khoá')}>Tạo khoá</GuardButton>
        <Msg m={msg} />
      </div>
      {key && <ShowKey k={key} />}
    </div>
  );
}

export function KeyActions({ id, prefix, secondaryActive, revoked }: { id: string; prefix: string; secondaryActive: boolean; revoked: boolean }) {
  const [hours, setHours] = useState('24');
  const [key, setKey] = useState('');
  const { msg, busy, go } = useRun();
  const ask = useConfirm();
  if (revoked) return <span className="text-xs text-muted-foreground">Đã thu hồi</span>;
  return (
    <div className="space-y-1">
      <span className="inline-flex flex-wrap items-center gap-2">
        <input className={cn(ui.input, 'w-16')} inputMode="numeric" title="Giờ ân hạn cho khoá cũ" value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, ''))} />
        <button className={ui.small} disabled={busy} onClick={() => go(async () => { const r = await rotateKey(id, Number(hours || 24)); if (r.data) setKey(r.data.key); return r; }, () => `Đã xoay; khoá cũ còn dùng ${hours || 24} giờ`)}>Xoay khoá</button>
        {secondaryActive && <button className={ui.small} disabled={busy} onClick={() => go(() => expireOld(id), () => 'Khoá cũ đã hết hiệu lực')}>Tắt khoá cũ ngay</button>}
        <button className={cn(ui.small, 'text-destructive')} disabled={busy} onClick={async () => {
          const ok = await ask({ action: 'sys.api_key_revoke', subject: `Khoá lck_${prefix}_…`, details: ['Đối tác dùng khoá này bị từ chối ngay'] });
          if (ok?.reason) go(() => revokeKey(id, ok.reason!), () => 'Đã thu hồi');
        }}>Thu hồi</button>
        <Msg m={msg} />
      </span>
      {key && <ShowKey k={key} />}
    </div>
  );
}
