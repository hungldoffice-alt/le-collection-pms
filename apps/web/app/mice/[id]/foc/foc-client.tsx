'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { addDays, fmtDate } from '@lc/shared';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { grantFoc, revokeFoc } from './actions';
import type { FocRoom } from './types';

/** Chọn phòng và đêm cho miễn phí (chỉ các đêm từ ngày kinh doanh trở đi) */
export function GrantForm({ eventId, rooms, businessDate, available }: { eventId: string; rooms: FocRoom[]; businessDate: string; available: number }) {
  const [roomId, setRoomId] = useState(rooms[0]?.id ?? '');
  const [nights, setNights] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const r = rooms.find((x) => x.id === roomId);
  const options: string[] = [];
  if (r) for (let d = r.checkIn; d < r.checkOut; d = addDays(d, 1)) if (d >= businessDate) options.push(d);
  const toggle = (d: string) => setNights((n) => (n.includes(d) ? n.filter((x) => x !== d) : [...n, d]));
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Phòng" className={cn(ui.input, 'w-auto')} value={roomId} onChange={(e) => { setRoomId(e.target.value); setNights([]); }}>
          {rooms.map((x) => <option key={x.id} value={x.id}>{x.reservation} · phòng {x.room} ({fmtDate(x.checkIn)} đến {fmtDate(x.checkOut)})</option>)}
        </select>
        {options.map((d) => (
          <label key={d} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1">
            <input type="checkbox" checked={nights.includes(d)} onChange={() => toggle(d)} />đêm {fmtDate(d)}
          </label>
        ))}
        {r && !options.length && <span className="text-muted-foreground">Phòng này không còn đêm nào chưa qua kiểm toán đêm.</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(ui.input, 'w-80')} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do (vd FOC hợp đồng 1/15 cho trưởng đoàn)" />
        <GuardButton className={ui.primary} disabled={pending || !nights.length || nights.length > available} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => start(async () => { const x = await grantFoc(eventId, roomId, nights, reason.trim()); setMsg(x.error ?? `Đã miễn phí ${nights.length} phòng-đêm`); if (!x.error) { setNights([]); setReason(''); } })}>Cho miễn phí</GuardButton>
        {nights.length > available && <span className="text-xs text-destructive">Chỉ còn {available} phòng-đêm được miễn phí</span>}
        {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

export function RevokeButton({ eventId, grantId }: { eventId: string; grantId: string }) {
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-1">
      <input className="w-40 rounded-md border border-border px-2 py-1 text-xs" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do thu hồi" aria-label="Lý do thu hồi" />
      <GuardButton className={ui.small} disabled={pending} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => start(async () => { const x = await revokeFoc(eventId, grantId, reason.trim()); setMsg(x.error ?? ''); })}>Thu hồi</GuardButton>
      {msg && <span className="text-xs text-destructive">{msg}</span>}
    </span>
  );
}
