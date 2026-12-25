'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { SHIFT_LOG_CATEGORY_LABEL, SHIFT_LOG_PRIORITY_LABEL } from '@lc/shared';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addEntry, resolveEntry } from './actions';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok }); if (!r.error) after?.(); });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}

export function NewEntry({ pid }: { pid: string }) {
  const { busy, go, node } = useRun();
  const [category, setCategory] = useState<keyof typeof SHIFT_LOG_CATEGORY_LABEL>('GUEST_GLITCH');
  const [priority, setPriority] = useState<keyof typeof SHIFT_LOG_PRIORITY_LABEL>('NORMAL');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [room, setRoom] = useState('');
  return (
    <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="grid gap-2 sm:grid-cols-4">
        <label>Loại việc<select className={cn(ui.input, 'mt-1')} value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>{Object.entries(SHIFT_LOG_CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Mức ưu tiên<select className={cn(ui.input, 'mt-1')} value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>{Object.entries(SHIFT_LOG_PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Phòng<input className={cn(ui.input, 'mt-1')} value={room} onChange={(e) => setRoom(e.target.value)} placeholder="không bắt buộc" /></label>
      </div>
      <label className="block">Việc cần bàn giao<input className={cn(ui.input, 'mt-1')} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Đoàn VIP đến 23:30, chuẩn bị hoa quả phòng 301" /></label>
      <label className="block">Chi tiết<textarea className={cn(ui.input, 'mt-1 min-h-16')} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      {(priority === 'HIGH' || priority === 'URGENT') && <p className="text-xs text-warning">Mức {SHIFT_LOG_PRIORITY_LABEL[priority]}: người nhận ca lễ tân phải xác nhận đã đọc mới mở ca được.</p>}
      <GuardButton className={ui.primary} disabled={busy} missing={[title.trim().length < 3 && 'tiêu đề (ít nhất 3 ký tự)']} onClick={() => go(() => addEntry(pid, { category, priority, title, body: body || undefined, roomNumber: room || undefined }), 'Đã ghi vào sổ giao ca', () => { setTitle(''); setBody(''); setRoom(''); })}>Ghi sổ</GuardButton>
      {node}
    </div>
  );
}

export function ResolveForm({ pid, id }: { pid: string; id: string }) {
  const { busy, go, node } = useRun();
  const [text, setText] = useState('');
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <input className={cn(ui.input, 'w-56')} placeholder="Đã xử lý thế nào" value={text} onChange={(e) => setText(e.target.value)} aria-label="Cách xử lý" />
        <GuardButton className={ui.small} disabled={busy} missing={[text.trim().length < 3 && 'nội dung (ít nhất 3 ký tự)']} onClick={() => go(() => resolveEntry(pid, id, text), 'Đã đóng việc')}>Đóng việc</GuardButton>
      </div>
      {node}
    </div>
  );
}
