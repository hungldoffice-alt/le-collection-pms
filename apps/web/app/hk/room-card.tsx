'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import type { HkRoom } from '@/lib/api';
import { cn } from '@/lib/utils';
import { setHkStatus } from './actions';

const HK: Record<HkRoom['hkStatus'], { label: string; cls: string }> = {
  DIRTY: { label: 'Bẩn', cls: 'bg-red-100 text-red-800' },
  CLEANING: { label: 'Đang dọn', cls: 'bg-amber-100 text-amber-800' },
  CLEAN: { label: 'Sạch', cls: 'bg-sky-100 text-sky-800' },
  INSPECTED: { label: 'Đã kiểm', cls: 'bg-emerald-100 text-emerald-800' },
  OUT_OF_ORDER: { label: 'Hỏng', cls: 'bg-slate-300 text-slate-800' },
  OUT_OF_SERVICE: { label: 'Tạm ngừng', cls: 'bg-slate-200 text-slate-700' },
};
const FRONT: Record<HkRoom['frontStatus'], string> = {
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
    <li className={cn('rounded-xl border border-border p-4', r.priority === 1 && 'border-red-300 bg-red-50/40')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-2xl font-semibold">{r.number}</div>
          <div className="text-xs text-muted-foreground">{r.roomType}</div>
        </div>
        <div className="text-right">
          <span className={cn('rounded-full px-3 py-1 text-sm font-medium', HK[r.hkStatus].cls)}>{HK[r.hkStatus].label}</span>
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
                  const res = await setHkStatus(r.id, a.to);
                  if (res.error) setErr(res.error);
                  else router.refresh();
                })
              }
              className={cn('flex-1 rounded-lg py-3 text-base font-medium', a.to === 'DIRTY' ? 'border border-border' : 'bg-brand text-brand-fg', pending && 'opacity-60')}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      {err && <p className="mt-2 text-sm text-red-700">{err}</p>}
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
