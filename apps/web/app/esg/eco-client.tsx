'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addOptIn } from './actions';
import { GuardButton } from '@/components/pms/guard-button';

type InHouse = { id: string; code: string; rooms: string[]; guest: string };

/** Phase 75: ghi khách chọn dùng lại khăn / bỏ dọn phòng cho đêm nay */
export function EcoOptInForm({ pid, inHouse }: { pid: string; inHouse: InHouse[] }) {
  const [res, setRes] = useState('');
  const [kind, setKind] = useState<'LINEN_REUSE' | 'SKIP_SERVICE'>('LINEN_REUSE');
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label>Phòng đang ở<select className={cn(ui.input, 'mt-1 w-64')} value={res} onChange={(e) => setRes(e.target.value)}><option value="">Chọn phòng</option>{inHouse.map((r) => <option key={r.id} value={r.id}>{r.rooms.join(', ')} · {r.guest}</option>)}</select></label>
      <label>Lựa chọn<select className={cn(ui.input, 'mt-1')} value={kind} onChange={(e) => setKind(e.target.value as 'LINEN_REUSE' | 'SKIP_SERVICE')}><option value="LINEN_REUSE">Dùng lại khăn, ga</option><option value="SKIP_SERVICE">Không dọn phòng hôm nay</option></select></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!res && 'đặt phòng']} onClick={() => start(async () => { const r = await addOptIn(pid, { reservationId: res, kind }); setMsg(r.error ? { err: r.error } : { ok: 'Đã ghi' }); })}>Ghi</GuardButton>
      {msg.err && <p role="alert" className="w-full text-destructive">{msg.err}</p>}
      {msg.ok && <p className="w-full text-success">{msg.ok}</p>}
    </div>
  );
}
