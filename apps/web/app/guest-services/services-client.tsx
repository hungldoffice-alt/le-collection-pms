'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { cancelService, closeLost, completeService, createLost } from './actions';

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

export function TaskButtons({ id, resId, checkedIn }: { id: string; resId: string; checkedIn: boolean }) {
  const { act, pending, note } = useAct();
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <button className={cn(ui.primary, 'flex-1')} disabled={pending || !checkedIn} onClick={() => act(() => completeService(id, resId), 'Đã xong')}>Đã chuẩn bị xong</button>
        <button className={ui.ghost} disabled={pending} onClick={() => act(() => cancelService(id, resId), 'Đã huỷ')}>Huỷ</button>
      </div>
      {!checkedIn && <p className="text-2xs text-muted-foreground">Khách chưa nhận phòng: chỉ đánh dấu xong sau khi khách đã vào.</p>}
      {note}
    </div>
  );
}

export function LostForm({ propertyId }: { propertyId: string }) {
  const empty = { location: '', roomNumber: '', description: '', storedAt: '', guestName: '' };
  const [f, setF] = useState(empty);
  const { act, pending, note } = useAct();
  const t = (v: string) => v.trim() || undefined;
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Ghi đồ nhặt được</div>
      <input className={ui.input} placeholder="Mô tả đồ vật (màu, hiệu, đặc điểm)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Mô tả" />
      <div className="grid grid-cols-2 gap-2">
        <input className={ui.input} placeholder="Nơi nhặt (VD: Phòng, hồ bơi)" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} aria-label="Nơi nhặt" />
        <input className={ui.input} placeholder="Số phòng" value={f.roomNumber} onChange={(e) => setF({ ...f, roomNumber: e.target.value })} aria-label="Số phòng" />
      </div>
      <input className={ui.input} placeholder="Cất ở đâu (VD: Tủ lễ tân ngăn 2)" value={f.storedAt} onChange={(e) => setF({ ...f, storedAt: e.target.value })} aria-label="Nơi cất" />
      <input className={ui.input} placeholder="Khách có thể là chủ (nếu biết)" value={f.guestName} onChange={(e) => setF({ ...f, guestName: e.target.value })} aria-label="Khách có thể là chủ" />
      <button className={cn(ui.primary, 'w-full')} disabled={pending || f.description.trim().length < 3 || f.location.trim().length < 2} onClick={() => act(() => createLost({ propertyId, location: f.location.trim(), description: f.description.trim(), roomNumber: t(f.roomNumber), storedAt: t(f.storedAt), guestName: t(f.guestName) }), 'Đã ghi sổ', () => setF(empty))}>Ghi sổ</button>
      {note}
    </div>
  );
}

export function LostCloseForm({ id, canDispose }: { id: string; canDispose: boolean }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ status: 'RETURNED' as 'RETURNED' | 'DISPOSED', returnedTo: '', note: '' });
  const { act, pending, note } = useAct();
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Trả khách / thanh lý</button>;
  return (
    <div className="space-y-2 border-t pt-2">
      <select className={ui.input} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as 'RETURNED' | 'DISPOSED' })} aria-label="Kết quả">
        <option value="RETURNED">Trả cho khách</option>
        {canDispose && <option value="DISPOSED">Thanh lý (quá hạn giữ)</option>}
      </select>
      {f.status === 'RETURNED' && <input className={ui.input} placeholder="Người nhận" value={f.returnedTo} onChange={(e) => setF({ ...f, returnedTo: e.target.value })} aria-label="Người nhận" />}
      <input className={ui.input} placeholder="Ghi chú (giấy tờ đối chiếu, cách gửi…)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Ghi chú" />
      <div className="flex gap-2">
        <button className={ui.ghost} onClick={() => setOpen(false)}>Đóng</button>
        <button className={cn(ui.primary, 'flex-1')} disabled={pending || f.note.trim().length < 3 || (f.status === 'RETURNED' && f.returnedTo.trim().length < 2)} onClick={() => act(() => closeLost(id, { status: f.status, returnedTo: f.status === 'RETURNED' ? f.returnedTo.trim() : undefined, note: f.note.trim() }), 'Đã lưu')}>Lưu</button>
      </div>
      {!canDispose && <p className="text-2xs text-muted-foreground">Thanh lý do quản lý thực hiện.</p>}
      {note}
    </div>
  );
}
