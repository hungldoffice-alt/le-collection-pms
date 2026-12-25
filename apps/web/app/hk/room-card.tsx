'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { LOCK_FAULT_LABEL, type LockFaultKind } from '@lc/shared';
import { useEffect, useState, useTransition } from 'react';
import type { HkRoom, HkTaskType } from '@/lib/api';
import { playChime } from '@/components/pms/chime';
import { useRealtime } from '@/lib/realtime';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { Camera, History, Wrench } from 'lucide-react';
import { reportFoundUsed, reportLost, setGuestRequest, setHkStatus, socketTicket } from './actions';
import { DefectSheet, RoomCheckSheet, RoomHistorySheet } from './room-media';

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

export function RoomCard({ r, canInspect, propertyId, canLost, canCheck = false, precleanMode = 'OFF' }: { r: HkRoom; canInspect: boolean; propertyId: string; canLost: boolean; canCheck?: boolean; precleanMode?: 'OFF' | 'OPTIONAL' | 'REQUIRED' }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  // 13/12/2026: kiểm tra phòng trước khi dọn (ảnh, video), báo lỗi phòng, xem ảnh phòng
  const [sheet, setSheet] = useState<null | { kind: 'check'; then?: { to: string; label: string } } | { kind: 'defect' } | { kind: 'history' }>(null);
  const toStatus = (to: string) =>
    start(async () => {
      setErr(null);
      const res = await setHkStatus(r.id, to, r.number, r.hkStatus);
      if (res.code === 'PRECLEAN_CHECK_REQUIRED' && canCheck) setSheet({ kind: 'check', then: { to, label: ACTIONS[r.hkStatus]?.find((a) => a.to === to)?.label ?? 'Bắt đầu dọn' } });
      else if (res.error) setErr(res.error);
      else router.refresh();
    });
  // câu báo đã lưu hiện qua thông báo chung (server action trả notice)
  const saved = () => {
    const then = sheet?.kind === 'check' ? sheet.then : undefined;
    setSheet(null);
    if (then) toStatus(then.to);
    else router.refresh();
  };
  const [lost, setLost] = useState<{ open: boolean; desc: string; at: string }>({ open: false, desc: '', at: '' });
  const [used, setUsed] = useState<{ open: boolean; note: string; sent: boolean }>({ open: false, note: '', sent: false });
  const act = (fn: () => Promise<{ error?: string }>, after?: () => void) =>
    start(async () => {
      setErr(null);
      const res = await fn();
      if (res.error) setErr(res.error);
      else { after?.(); router.refresh(); }
    });
  const acts = (ACTIONS[r.hkStatus] ?? []).filter((a) => canInspect || a.to !== 'INSPECTED');
  return (
    <li className={cn('rounded-xl border border-l-4 bg-card p-4 shadow-sm', HK[r.hkStatus].edge, r.priority === 1 && 'ring-1 ring-gold/50')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-display text-3xl font-semibold tabular-nums leading-none">{r.number}</span>
            {r.priority === 1 && <span className="whitespace-nowrap rounded-full bg-gold/15 px-2 py-0.5 text-2xs font-semibold text-gold">Ưu tiên</span>}
            {r.rush && <span className="whitespace-nowrap rounded-full bg-destructive/10 px-2 py-0.5 text-2xs font-semibold text-destructive">Lễ tân báo gấp</span>}
            {r.turnover && <span className="whitespace-nowrap rounded-full bg-destructive/10 px-2 py-0.5 text-2xs font-semibold text-destructive">Vừa trả phòng, dọn gấp</span>}
            {r.houseUse && <span className="rounded-full border px-2 py-0.5 text-2xs">Nội bộ</span>}
            {r.lockFault && (
              <span className="whitespace-nowrap rounded-full bg-destructive/10 px-2 py-0.5 text-2xs font-semibold text-destructive">
                Khoá cửa: {LOCK_FAULT_LABEL[r.lockFault.kind as LockFaultKind] ?? r.lockFault.kind}{r.lockFault.batteryPct !== null ? ` ${r.lockFault.batteryPct}%` : ''}
              </span>
            )}
            {r.precleanRequired && <span className="whitespace-nowrap rounded-full bg-destructive/10 px-2 py-0.5 text-2xs font-semibold text-destructive">Chụp kiểm tra trước khi dọn</span>}
            {r.turnover && r.precleanDone && <span className="whitespace-nowrap rounded-full bg-room-clean/10 px-2 py-0.5 text-2xs font-semibold text-room-clean">Đã chụp kiểm tra</span>}
            {!!r.openDefects && <span className="whitespace-nowrap rounded-full bg-warning/15 px-2 py-0.5 text-2xs font-semibold text-warning">{r.openDefects} lỗi đang sửa</span>}
          </div>
          <div className="text-xs text-muted-foreground">{r.roomType}</div>
          <div className="mt-1"><QueueBadges r={r} /></div>
        </div>
        <div className="max-w-[45%] shrink-0 text-right">
          <span className={cn('inline-block whitespace-nowrap rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset', HK[r.hkStatus].cls)}>{HK[r.hkStatus].label}</span>
          <div className="mt-1 text-xs text-muted-foreground">{FRONT[r.frontStatus]}{r.guest ? ` · ${r.guest}` : ''}</div>
        </div>
      </div>
      {acts.length > 0 && (
        <div className="mt-3 flex gap-2">
          {acts.map((a) => (
            <button
              key={a.to}
              disabled={pending}
              onClick={() => (r.precleanRequired && canCheck && (a.to === 'CLEANING' || a.to === 'CLEAN') ? setSheet({ kind: 'check', then: a }) : toStatus(a.to))}
              className={cn(buttonVariants({ variant: a.to === 'DIRTY' ? 'outline' : 'default', size: 'touch' }), 'flex-1', pending && 'opacity-60')}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      {canCheck && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {precleanMode !== 'OFF' && (
            <button type="button" className="inline-flex min-h-11 items-center gap-1.5 text-muted-foreground underline underline-offset-4" onClick={() => setSheet({ kind: 'check' })}>
              <Camera className="size-4" aria-hidden />
              Kiểm tra phòng
            </button>
          )}
          <button type="button" className="inline-flex min-h-11 items-center gap-1.5 text-muted-foreground underline underline-offset-4" onClick={() => setSheet({ kind: 'defect' })}>
            <Wrench className="size-4" aria-hidden />
            Báo lỗi phòng
          </button>
          <button type="button" className="inline-flex min-h-11 items-center gap-1.5 text-muted-foreground underline underline-offset-4" onClick={() => setSheet({ kind: 'history' })}>
            <History className="size-4" aria-hidden />
            Ảnh phòng
          </button>
        </div>
      )}
      {sheet?.kind === 'check' && <RoomCheckSheet room={r} propertyId={propertyId} thenLabel={sheet.then?.label} onClose={() => setSheet(null)} onSaved={saved} />}
      {sheet?.kind === 'defect' && <DefectSheet room={r} propertyId={propertyId} onClose={() => setSheet(null)} onSaved={saved} />}
      {sheet?.kind === 'history' && <RoomHistorySheet room={r} propertyId={propertyId} onClose={() => setSheet(null)} />}
      {!!r.requests?.length && (
        <ul className="mt-3 space-y-2 border-t pt-3">
          {r.requests.map((q) => (
            <li key={q.id} className="flex items-center gap-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{q.kind === 'MAINTENANCE' ? 'Kỹ thuật: ' : 'Khách cần: '}{q.text}</div>
                <div className="text-xs text-muted-foreground">{[q.note, q.preferredTime ? `lúc ${q.preferredTime}` : null, q.status === 'ACKNOWLEDGED' ? 'đã nhận' : 'mới'].filter(Boolean).join(' · ')}</div>
              </div>
              <button
                disabled={pending}
                onClick={() => act(() => setGuestRequest(q.id, q.status === 'NEW' ? 'ACKNOWLEDGED' : 'DONE', r.number, q.text))}
                className={cn(buttonVariants({ variant: q.status === 'NEW' ? 'default' : 'outline', size: 'touch' }), 'shrink-0')}
              >
                {q.status === 'NEW' ? 'Nhận' : 'Xong'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {canLost && (
        lost.open ? (
          <div className="mt-3 space-y-2 border-t pt-3">
            <label className="block space-y-1 text-sm">Đồ tìm thấy<input className={ui.input} value={lost.desc} onChange={(e) => setLost((l) => ({ ...l, desc: e.target.value }))} placeholder="Ví dụ: sạc điện thoại trắng ở đầu giường" maxLength={500} /></label>
            <label className="block space-y-1 text-sm">Cất ở đâu<input className={ui.input} value={lost.at} onChange={(e) => setLost((l) => ({ ...l, at: e.target.value }))} placeholder="Tủ đồ thất lạc buồng phòng" maxLength={100} /></label>
            <div className="flex gap-2">
              <button className={cn(buttonVariants({ variant: 'outline', size: 'touch' }), 'flex-1')} onClick={() => setLost({ open: false, desc: '', at: '' })}>Bỏ</button>
              <GuardButton className={cn(buttonVariants({ size: 'touch' }), 'flex-1')} disabled={pending} missing={[lost.desc.trim().length < 3 && 'mô tả (ít nhất 3 ký tự)']} onClick={() => act(() => reportLost(propertyId, r.number, lost.desc.trim(), lost.at.trim() || undefined), () => setLost({ open: false, desc: '', at: '' }))}>Ghi sổ</GuardButton>
            </div>
          </div>
        ) : (
          <button className="mt-2 text-sm text-muted-foreground underline underline-offset-4" onClick={() => setLost((l) => ({ ...l, open: true }))}>Ghi đồ thất lạc</button>
        )
      )}
      {/* Phase 123: phòng trống trên PMS mà thấy đã có người ở */}
      {(r.frontStatus === 'VACANT' || r.frontStatus === 'ARRIVAL') && (
        used.sent ? <p className="mt-2 text-sm text-muted-foreground">Đã báo quản lý phòng có dấu hiệu đã có người ở.</p> : used.open ? (
          <div className="mt-3 space-y-2 border-t pt-3">
            <label className="block space-y-1 text-sm">Dấu hiệu thấy trong phòng<input className={ui.input} value={used.note} onChange={(e) => setUsed((u) => ({ ...u, note: e.target.value }))} placeholder="Ví dụ: giường đã nằm, 2 khăn tắm ướt, có rác" maxLength={500} /></label>
            <div className="flex gap-2">
              <button className={cn(buttonVariants({ variant: 'outline', size: 'touch' }), 'flex-1')} onClick={() => setUsed({ open: false, note: '', sent: false })}>Bỏ</button>
              <GuardButton className={cn(buttonVariants({ size: 'touch' }), 'flex-1')} disabled={pending} missing={[used.note.trim().length < 10 && 'ghi chú (ít nhất 10 ký tự)']} onClick={() => act(() => reportFoundUsed(r.id, used.note.trim()), () => setUsed({ open: false, note: '', sent: true }))}>Báo quản lý</GuardButton>
            </div>
          </div>
        ) : (
          <button className="mt-2 block text-sm text-muted-foreground underline underline-offset-4" onClick={() => setUsed((u) => ({ ...u, open: true }))}>Phòng trống mà có người đã ở</button>
        )
      )}
      {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
    </li>
  );
}

/**
 * Tự làm mới mỗi 20 giây để thấy phân công và trạng thái mới. Phase 121: thêm WebSocket (lễ tân báo dọn gấp thì có chuông), lễ tân đổi giờ đến / nhận sớm
 * hoặc trưởng bộ phận chia lại phòng thì hàng đợi xếp lại ngay, không chờ 20 giây.
 */
export function AutoRefresh({ propertyId }: { propertyId?: string }) {
  const router = useRouter();
  useRealtime({
    rooms: propertyId ? [`property:${propertyId}`] : [],
    enabled: !!propertyId,
    ticket: socketTicket,
    onReconnect: () => router.refresh(),
    handlers: { 'hk.queue': () => router.refresh(), RUSH_CLEAN_REQUEST: () => { playChime(); router.refresh(); }, 'hk.assigned': () => router.refresh() },
  });
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 20_000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}

/** Phase 121: loại việc, điểm công và khách sắp đến (VIP, xin nhận sớm, giờ đến) trên thẻ phòng */
export const TASK_SHORT: Record<HkTaskType, string> = { CHECKOUT_DIRTY: 'Phòng trả', STAY_OVER: 'Khách ở tiếp', DEEP_CLEAN: 'Tổng vệ sinh', VILLA_TURNOVER: 'Villa trả' };
export function QueueBadges({ r }: { r: HkRoom }) {
  if (!r.taskType && !r.arrival) return null;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {r.taskType && <span className="whitespace-nowrap rounded-full border px-2 py-0.5 text-2xs">{TASK_SHORT[r.taskType]}</span>}
      {r.taskType && <span className="whitespace-nowrap rounded-full border px-2 py-0.5 text-2xs"><span className="tabular-nums">{r.credits}</span> điểm</span>}
      {r.arrival?.vip && <span className="whitespace-nowrap rounded-full bg-gold/15 px-2 py-0.5 text-2xs font-semibold text-gold">Khách VIP đến</span>}
      {r.arrival?.earlyCheckIn && <span className="whitespace-nowrap rounded-full bg-brand-secondary/10 px-2 py-0.5 text-2xs font-semibold text-brand-secondary">Xin nhận sớm</span>}
      {r.arrival?.eta && <span className="whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-2xs">Đến <span className="tabular-nums">{r.arrival.eta}</span></span>}
    </span>
  );
}
