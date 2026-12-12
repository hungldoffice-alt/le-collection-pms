'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import type { HkRoom } from '@/lib/api';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { setHkStatus } from './actions';

/** Màu trạng thái buồng phòng lấy từ token room.* (xem docs/DESIGN.md); viền trái thẻ cùng màu để quét nhanh. */
export const HK: Record<HkRoom['hkStatus'], { label: string; cls: string; edge: string }> = {
  DIRTY: { label: 'Bẩn', cls: 'bg-room-dirty/10 text-room-dirty ring-room-dirty/30', edge: 'border-l-room-dirty' },
  CLEANING: { label: 'Đang dọn', cls: 'bg-warning/10 text-warning ring-warning/30', edge: 'border-l-warning' },
  CLEAN: { label: 'Sạch', cls: 'bg-room-clean/10 text-room-clean ring-room-clean/30', edge: 'border-l-room-clean' },
  INSPECTED: { label: 'Đã kiểm', cls: 'bg-room-inspected/10 text-room-inspected ring-room-inspected/30', edge: 'border-l-room-inspected' },
  OUT_OF_ORDER: { label: 'Hỏng', cls: 'bg-room-ooo/10 text-room-ooo ring-room-ooo/30', edge: 'border-l-room-ooo' },
  OUT_OF_SERVICE: { label: 'Tạm ngừng', cls: 'bg-room-oos/10 text-room-oos ring-room-oos/30', edge: 'border-l-room-oos' },
};
export const FRONT: Record<HkRoom['frontStatus'], string> = {
  VACANT: 'Trống',
  OCCUPIED: 'Khách ở tiếp',
  ARRIVAL: 'Khách đến hôm nay',
  DUE_OUT: 'Khách trả phòng',
  DUE_OUT_ARRIVAL: 'Trả rồi có khách đến',
  OUT_OF_ORDER: 'Đang sửa',
};
const ACTIONS: Partial<Record<HkRoom['hkStatus'], { to: string; label: string }[]>> = {
  DIRTY: [{ to: 'CLEANING', label: 'Bắt đầu dọn' }],
  CLEANING: [{ to: 'CLEAN', label: 'Dọn xong' }],
  CLEAN: [{ to: 'INSPECTED', label: 'Kiểm đạt' }, { to: 'DIRTY', label: 'Chưa đạt' }],
};

export function RoomCard({ r, canInspect }: { r: HkRoom; canInspect: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const acts = (ACTIONS[r.hkStatus] ?? []).filter((a) => canInspect || a.to !== 'INSPECTED');
  return (
    <li className={cn('rounded-xl border border-l-4 bg-card p-4 shadow-sm', HK[r.hkStatus].edge, r.priority === 1 && 'ring-1 ring-gold/50')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-display text-3xl font-semibold tabular-nums leading-none">{r.number}</span>
            {r.priority === 1 && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-2xs font-semibold text-gold">Ưu tiên</span>}
            {r.turnover && <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-2xs font-semibold text-destructive">Vừa trả phòng, dọn gấp</span>}
          </div>
          <div className="text-xs text-muted-foreground">{r.roomType}</div>
        </div>
        <div className="text-right">
          <span className={cn('rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset', HK[r.hkStatus].cls)}>{HK[r.hkStatus].label}</span>
          <div className="mt-1 text-xs text-muted-foreground">{FRONT[r.frontStatus]}{r.guest ? ` · ${r.guest}` : ''}</div>
        </div>
      </div>
      {acts.length > 0 && (
        <div className="mt-3 flex gap-2">
          {acts.map((a) => (
            <button
              key={a.to}
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setErr(null);
                  const res = await setHkStatus(r.id, a.to, r.number, r.hkStatus);
                  if (res.error) setErr(res.error);
                  else router.refresh();
                })
              }
              className={cn(buttonVariants({ variant: a.to === 'DIRTY' ? 'outline' : 'default', size: 'touch' }), 'flex-1', pending && 'opacity-60')}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
    </li>
  );
}

/** Tự làm mới mỗi 20 giây để thấy phân công và trạng thái mới. */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 20_000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}
