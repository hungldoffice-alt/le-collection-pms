'use client';
import { useCallback, useEffect, useState } from 'react';
import { fmtDateTime, secondsUntil } from '@lc/shared';
import { maintenanceStatusAction, type MaintenanceBannerState } from '@/app/shell-actions';
import { cn } from '@/lib/utils';

/** "11 phút 58 giây" thay cho "11:58" (dễ nhầm với giờ trong ngày). */
function leftWords(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} giờ ${m} phút`;
  if (m > 0) return `${m} phút ${s % 60} giây`;
  return `${s} giây`;
}

/**
 * Phase 145: băng bảo trì dưới thanh trên. Từ 30 phút trước: đếm ngược để mọi người lưu việc đang làm.
 * Trong giờ bảo trì: hệ thống chỉ cho xem (máy chủ trả lỗi khi lưu). Hỏi lại trạng thái mỗi phút và khi hết giờ đếm.
 */
export function MaintenanceBanner({ initial }: { initial: MaintenanceBannerState }) {
  const [state, setState] = useState<MaintenanceBannerState>(initial);
  // giờ máy khách chỉ có sau khi gắn vào trang (tránh lệch nội dung giữa máy chủ và trình duyệt)
  const [now, setNow] = useState<number | null>(null);
  const load = useCallback(() => {
    if (document.visibilityState === 'hidden') return;
    maintenanceStatusAction().then(setState, () => undefined);
  }, []);
  useEffect(() => {
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, [load]);
  // đồng hồ đếm từng giây chỉ chạy khi có băng
  useEffect(() => {
    if (!state) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [state]);
  const target = state ? new Date(state.phase === 'COUNTDOWN' ? state.startsAt : state.endsAt) : null;
  const left = target && now !== null ? secondsUntil(target, new Date(now)) : null;
  // hết giờ đếm: hỏi lại máy chủ (bắt đầu bảo trì / đã kết thúc)
  useEffect(() => {
    if (state && left === 0) {
      const t = window.setTimeout(load, 1500);
      return () => window.clearTimeout(t);
    }
  }, [state, left, load]);
  if (!state || !target) return null;
  const active = state.phase === 'ACTIVE';
  return (
    <div role="status" aria-live="polite" className={cn('border-t px-4 py-1.5 text-sm', active ? 'border-destructive/40 bg-destructive/10 text-destructive' : 'border-warning/30 bg-warning/10 text-foreground')}>
      <span className="font-medium">
        {active ? `Đang bảo trì đến ${fmtDateTime(state.endsAt)}: chỉ xem được, chưa lưu thay đổi được.` : `Bảo trì lúc ${fmtDateTime(state.startsAt)}${left !== null ? `, còn ${leftWords(left)}` : ''}: lưu lại việc đang làm.`}
      </span>{' '}
      <span>{state.message}</span>
      {active && left !== null && <span className="ml-2 tabular-nums opacity-80">(còn {leftWords(left)})</span>}
    </div>
  );
}
