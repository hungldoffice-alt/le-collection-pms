'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { fmtDate } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { setOverbookLimit } from '../reservations/actions';

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Đặt giới hạn bán vượt cho một hạng trong khoảng ngày (quản lý / doanh thu) */
export function LimitForm({ propertyId, from, roomTypes }: { propertyId: string; from: string; roomTypes: { id: string; name: string; cap: number }[] }) {
  const can = useCan();
  const ask = useConfirm();
  const router = useRouter();
  const [f, setF] = useState({ roomTypeId: roomTypes[0]?.id ?? '', from, to: addDays(from, 1), limit: 0 });
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  if (!can('RM.OVERBOOK.LIMIT', propertyId) || !roomTypes.length) return null;
  const cap = roomTypes.find((t) => t.id === f.roomTypeId)?.cap ?? 0;
  const save = async () => {
    setErr('');
    const t = roomTypes.find((x) => x.id === f.roomTypeId);
    const ok = await ask({ action: 'fo.overbook_limit', subject: t?.name ?? '', details: [`${fmtDate(f.from)} → ${fmtDate(f.to)} (không gồm ngày cuối)`, `Giới hạn ${f.limit} phòng mỗi đêm`] });
    if (!ok) return;
    start(async () => {
      const r = await setOverbookLimit(propertyId, { ...f, reason: ok.reason ?? 'Đặt giới hạn bán vượt' });
      if (r.error) return setErr(r.error);
      router.refresh();
    });
  };
  return (
    <div className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-medium">Đặt giới hạn</h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <label className="text-xs text-muted-foreground">Hạng phòng
          <select className={ui.input} value={f.roomTypeId} onChange={(e) => setF({ ...f, roomTypeId: e.target.value, limit: 0 })}>{roomTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </label>
        <label className="text-xs text-muted-foreground">Từ đêm<DateInput className={ui.input} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to > e.target.value ? f.to : addDays(e.target.value, 1) })} /></label>
        <label className="text-xs text-muted-foreground">Đến (không gồm)<DateInput className={ui.input} min={addDays(f.from, 1)} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <label className="text-xs text-muted-foreground">Số phòng mỗi đêm (tối đa {cap})
          <select className={ui.input} value={f.limit} onChange={(e) => setF({ ...f, limit: +e.target.value })}>{Array.from({ length: cap + 1 }, (_, i) => <option key={i} value={i}>{i === 0 ? '0 (tắt)' : i}</option>)}</select>
        </label>
        <div className="flex items-end"><GuardButton className={ui.primary} disabled={pending} blocked={(f.to <= f.from && 'Ngày kết thúc phải sau ngày bắt đầu.')} onClick={save}>Lưu giới hạn</GuardButton></div>
      </div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </div>
  );
}
