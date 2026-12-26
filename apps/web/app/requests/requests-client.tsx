'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { slaCountdown } from '@lc/shared';
import { Bell, Printer, RefreshCw, Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/pms/status';
import { propertyShort } from '@/components/pms/property';
import { useRealtime } from '@/lib/realtime';
import { cn } from '@/lib/utils';
import { handleFeedback, rotateQr, setRequestStatus, socketTicket } from './actions';
import { KIND_LABEL, type FeedbackRow, type StaffRequest } from './types';

/** Nghe yêu cầu mới, đánh giá thấp qua WebSocket rồi tải lại dữ liệu; có tiếng "ting" nhẹ khi có yêu cầu mới. */
export function LiveRefresh({ propertyId }: { propertyId: string }) {
  const router = useRouter();
  const [flash, setFlash] = useState<string | null>(null);
  const ping = (msg: string) => {
    setFlash(msg);
    router.refresh();
  };
  useRealtime({
    rooms: [`property:${propertyId}`],
    ticket: socketTicket,
    // kết nối lại sau khi rớt mạng: tải lại để không sót yêu cầu phát sinh lúc mất kết nối
    onReconnect: () => router.refresh(),
    handlers: {
      'guest.request': (e: { room: string; label: string }) => ping(`Phòng ${e.room}: ${e.label}`),
      'guest.request.updated': () => router.refresh(),
      // Phase 116: quá hạn tiếp nhận, máy chủ đã báo quản lý trực
      'guest.request.escalated': (e: { room: string; label: string; minutesOpen: number }) => ping(`Phòng ${e.room}: ${e.label} chờ ${e.minutesOpen} phút chưa ai nhận, đã báo quản lý trực`),
      'payment.mismatch': (e: { kind: string; difference: string }) => ping(`Chuyển khoản ${e.kind === 'UNDERPAID' ? 'thiếu' : 'thừa'} ${Math.abs(Number(e.difference)).toLocaleString('vi-VN')}đ: xem Số dư gộp`),
      'guest.alert': (e: { kind?: string; room?: string; rating: number; reservationCode?: string }) =>
        ping(e.kind === 'survey' ? `Khảo sát sau lưu trú ${e.reservationCode}: ${e.rating} sao` : `Phòng ${e.room} chấm ${e.rating} sao`),
    },
  });
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 60_000); // dự phòng khi mất kết nối
    return () => clearInterval(t);
  }, [router]);
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 6000);
    return () => clearTimeout(id);
  }, [flash]);
  return (
    <div aria-live="assertive" className="pointer-events-none fixed inset-x-0 top-[calc(4.5rem+env(safe-area-inset-top))] z-50 flex justify-center px-4">
      {flash && (
        <p className="flex items-center gap-2 rounded-xl bg-warning px-4 py-3 text-sm font-medium text-warning-foreground shadow-lg">
          <Bell className="size-4" aria-hidden /> {flash}
        </p>
      )}
    </div>
  );
}

/** Rà giao diện 13/12: đồng hồ đếm ngược hạn tiếp nhận 15 phút, cập nhật mỗi giây (chỉ chạy ở trình duyệt) */
function SlaClock({ dueAt }: { dueAt: string }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (!now) return null;
  const c = slaCountdown(dueAt, now);
  return (
    <span role="timer" aria-live="off" className={cn('rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums', c.overdue ? 'bg-destructive text-destructive-foreground' : c.seconds <= 300 ? 'bg-warning/15 text-warning' : 'bg-muted text-foreground')}>
      {c.text}
    </span>
  );
}

const age = (m: number | null) => (m === null ? '' : m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`);

export function RequestCard({ r, showProperty }: { r: StaffRequest; showProperty?: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const late = r.sla ? r.sla === 'OVERDUE' : r.status === 'NEW' && (r.minutesOpen ?? 0) >= 15;
  const act = (s: 'ACKNOWLEDGED' | 'DONE' | 'CANCELLED') =>
    start(async () => {
      const res = await setRequestStatus(r.id, s, note, `Phòng ${r.room}, yêu cầu "${r.label ?? r.message ?? KIND_LABEL[r.kind] ?? r.kind}"`);
      setError(res.error ?? null);
      if (!res.error) setNote('');
    });
  return (
    <li className={cn('space-y-3 rounded-xl border bg-card p-4', late && 'border-destructive/60')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-2xl font-semibold leading-none tabular-nums">{r.room}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {showProperty && `${propertyShort(r.propertyId)} · `}
            {r.guest} · {r.reservationCode}
            {r.language === 'en' && ' · khách nói tiếng Anh'}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <StatusBadge status={r.status} />
          {r.status === 'NEW' && r.slaDueAt && <SlaClock dueAt={r.slaDueAt} />}
          {r.minutesOpen !== null && <span className={cn('text-xs tabular-nums', late ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{age(r.minutesOpen)}</span>}
          {r.sla === 'OVERDUE' && <Badge variant="destructive">Quá hạn nhận việc</Badge>}
          {r.sla === 'DUE_SOON' && <Badge variant="warning">Sắp quá hạn</Badge>}
          {r.escalatedAt && <span className="text-xs text-destructive">Đã báo quản lý trực</span>}
        </div>
      </div>
      <div>
        <p className="font-medium">
          <Badge variant="outline" className="mr-2 align-middle">{KIND_LABEL[r.kind] ?? r.kind}</Badge>
          {r.label}
          {r.preferredTime && <span className="text-muted-foreground"> · lúc {r.preferredTime}</span>}
        </p>
        {r.message && <p className="mt-1 break-words text-sm">“{r.message}”</p>}
        {r.staffNote && <p className="mt-1 text-sm text-primary">Ghi chú: {r.staffNote}</p>}
        {r.acknowledgedBy && r.status === 'ACKNOWLEDGED' && <p className="mt-1 text-xs text-muted-foreground">{r.acknowledgedBy} đang xử lý</p>}
      </div>
      {(r.status === 'NEW' || r.status === 'ACKNOWLEDGED') && (
        <div className="space-y-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Ghi chú gửi khách (không bắt buộc)" aria-label="Ghi chú gửi khách" className="h-11" />
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
            {r.status === 'NEW' ? (
              <Button size="touch" variant="outline" disabled={pending} onClick={() => act('ACKNOWLEDGED')}>Nhận việc</Button>
            ) : (
              <span />
            )}
            <Button size="touch" disabled={pending} onClick={() => act('DONE')}>Xong</Button>
            <Button size="touch" variant="ghost" disabled={pending} onClick={() => act('CANCELLED')}>Huỷ</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </li>
  );
}

export function FeedbackCard({ f, canHandle }: { f: FeedbackRow; canHandle: boolean }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <li className={cn('space-y-2 rounded-xl border bg-card p-4', f.needsAttention && !f.handledAt && 'border-destructive/60')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">Phòng {f.room} <span className="font-normal text-muted-foreground">· {f.guest}</span></p>
          <p className="text-xs text-muted-foreground">{f.businessDate.split('-').reverse().join('/')} · {f.reservationCode}</p>
        </div>
        <span className="flex shrink-0 items-center gap-0.5" aria-label={`${f.rating} sao`}>
          {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn('size-4', n <= f.rating ? 'fill-gold text-gold' : 'text-muted-foreground/40')} aria-hidden />)}
        </span>
      </div>
      {f.comment && <p className="break-words text-sm">“{f.comment}”</p>}
      {f.handledAt ? (
        <p className="text-sm text-success">Đã xử lý bởi {f.handledBy}: {f.handleNote}</p>
      ) : f.needsAttention && canHandle ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const res = await handleFeedback(f.id, note);
              setError(res.error ?? null);
            });
          }}
        >
          <Input value={note} onChange={(e) => setNote(e.target.value)} minLength={3} required placeholder="Đã làm gì cho khách?" aria-label="Cách xử lý" className="h-11" />
          <Button size="touch" disabled={pending}>Đã xử lý</Button>
        </form>
      ) : null}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </li>
  );
}

export function PrintButton() {
  return (
    <Button variant="outline" onClick={() => window.print()} className="print:hidden">
      <Printer /> In tờ QR
    </Button>
  );
}

export function RotateButton({ roomId, number }: { roomId: string; number: string }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  if (!ask) return <Button size="sm" variant="ghost" className="print:hidden" onClick={() => setAsk(true)}><RefreshCw /> Đổi mã</Button>;
  return (
    <span className="flex items-center gap-1 print:hidden">
      <Button size="sm" variant="destructive" disabled={pending} onClick={() => start(async () => { await rotateQr(roomId, number); setAsk(false); })}>QR cũ phòng {number} sẽ hết hiệu lực</Button>
      <Button size="sm" variant="ghost" onClick={() => setAsk(false)}>Thôi</Button>
    </span>
  );
}
