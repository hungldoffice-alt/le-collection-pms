'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Scale, X } from 'lucide-react';
import type { HkAutoAssignPlan } from '@/lib/api';
import { useConfirm } from '@/components/pms/confirm';
import { cn } from '@/lib/utils';
import { autoAssignHk } from '../actions';
import { TASK_SHORT } from '../room-card';

/**
 * Phase 121: chia phòng cân bằng theo điểm công (phòng trả 100, ở tiếp 50, tổng vệ sinh 200, villa 150 — cơ sở tự chỉnh).
 * Xem trước ai nhận phòng nào, tổng điểm mỗi người và độ lệch so với trung bình; chỉ áp dụng khi trưởng bộ phận bấm.
 */
export function AutoBalance({ propertyId, allowed }: { propertyId: string; allowed: boolean }) {
  const router = useRouter();
  const ask = useConfirm();
  const [plan, setPlan] = useState<HkAutoAssignPlan | null>(null);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const preview = () =>
    start(async () => {
      setErr('');
      const r = await autoAssignHk(propertyId, false);
      if (r.error) setErr(r.error);
      else setPlan(r.plan ?? null);
    });
  const apply = async () => {
    if (!plan) return;
    const rooms = plan.attendants.reduce((a, x) => a + x.rooms.length, 0);
    const ok = await ask({ action: 'hk.auto_assign', subject: `${rooms} phòng cho ${plan.attendants.length} nhân viên`, details: [`Lệch lớn nhất ${plan.spreadPct}% so với trung bình ${plan.mean} điểm`, 'Phân công cũ của các phòng này được thay; phòng đang dọn giữ nguyên người đang dọn'] });
    if (!ok) return;
    start(async () => {
      const r = await autoAssignHk(propertyId, true);
      if (r.error) return setErr(r.error);
      setPlan(null);
      router.refresh();
    });
  };
  if (!allowed) return null;
  return (
    <div className="space-y-3">
      <button type="button" disabled={pending} onClick={preview} className="inline-flex h-11 items-center gap-2 rounded-md border bg-card px-4 text-sm font-medium hover:bg-muted disabled:opacity-50">
        <Scale className="size-4" />Chia cân bằng theo điểm công
      </button>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      {plan && (
        <section aria-label="Xem trước chia phòng" className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Xem trước chia phòng</h2>
              <p className="text-sm text-muted-foreground">
                Trung bình <span className="tabular-nums">{plan.mean}</span> điểm mỗi người · lệch lớn nhất{' '}
                <span className={cn('tabular-nums font-medium', plan.withinCorridor ? 'text-room-clean' : 'text-warning')}>{plan.spreadPct}%</span>
                {plan.withinCorridor ? ` (trong ngưỡng ±${plan.corridorPct}%)` : ` (vượt ngưỡng ±${plan.corridorPct}% vì có phòng điểm lớn, chỉnh tay nếu cần)`}
              </p>
              {plan.rosterMissing && <p className="text-sm text-warning">Hôm nay chưa có lịch phân ca buồng phòng nên chia cho mọi nhân viên buồng phòng. Lập lịch ở Nhân sự, Phân ca để chỉ chia cho người trong ca.</p>}
            </div>
            <button type="button" onClick={() => setPlan(null)} aria-label="Đóng xem trước" className="grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-muted"><X className="size-4" /></button>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {plan.attendants.map((a) => (
              <li key={a.id} className="rounded-lg border p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">{a.fullName}</span>
                  <span className="text-sm tabular-nums">{a.credits} điểm</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {a.rooms.length ? a.rooms.map((r) => `${r.number} (${TASK_SHORT[r.taskType]})`).join(', ') : 'Không nhận thêm phòng'}
                </p>
                {a.kept.length > 0 && <p className="text-xs text-faint">Đang dọn: {a.kept.join(', ')}</p>}
              </li>
            ))}
          </ul>
          <button type="button" disabled={pending} onClick={apply} className="inline-flex h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50">Áp dụng phân công này</button>
        </section>
      )}
    </div>
  );
}
