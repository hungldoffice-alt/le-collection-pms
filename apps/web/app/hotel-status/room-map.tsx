'use client';
import { fmtDate, ROOM_FLAG_LABEL, type RoomFlag } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { useCheckIn } from '@/components/pms/check-in';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { BedDouble, CalendarPlus, DoorOpen, Footprints, LogIn, LogOut, Wrench } from 'lucide-react';
import type { HotelStatusRoom } from '@/lib/api';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { FRONT_VI, HK_DOT, HK_VI } from './labels';
import { roomCheckOut, roomHkStatus, roomOutOfOrder, roomReturnToService } from './actions';

const clean = (r: HotelStatusRoom) => r.hkStatus === 'CLEAN' || r.hkStatus === 'INSPECTED';

/** Quyền thao tác trên sơ đồ phòng (chỉ để hiện nút; API vẫn kiểm lại) */
export interface MapAccess {
  front: boolean;
  hk: boolean;
  inspect: boolean;
  ooo: boolean;
}

/**
 * Sơ đồ phòng tương tác (room rack kiểu Smile / Opera): bấm một phòng để nhận, trả phòng, nhận khách vãng lai,
 * đổi trạng thái buồng hoặc báo hỏng mà không phải rời màn hình. Tự làm mới mỗi phút.
 */
export function RoomMap({ floors, propertyId, businessDate, access }: { floors: { name: string; rooms: HotelStatusRoom[] }[]; propertyId: string; businessDate: string; access: MapAccess }) {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    const t = window.setInterval(() => document.visibilityState === 'visible' && !openId && router.refresh(), 60_000);
    return () => window.clearInterval(t);
  }, [router, openId]);
  const room = floors.flatMap((f) => f.rooms).find((r) => r.id === openId) ?? null;
  return (
    <>
      {floors.map((fl) => (
        <section key={fl.name} className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground">{fl.name}</h2>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
            {fl.rooms.map((r) => (
              <li key={r.id}>
                <Tile r={r} onOpen={() => setOpenId(r.id)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <Dialog open={!!room} onOpenChange={(o) => !o && setOpenId(null)}>
        {room && <RoomPanel key={room.id} r={room} propertyId={propertyId} businessDate={businessDate} access={access} onDone={() => setOpenId(null)} />}
      </Dialog>
    </>
  );
}

/** Cờ trên ô phòng (rà giao diện 13/12): VIP, còn nợ, thiếu khai báo lưu trú */
const FLAG_TONE: Record<RoomFlag, string> = { VIP: 'bg-gold-soft text-[#7A5A14] dark:text-gold-deep', BALANCE: 'bg-warning/10 text-warning ring-1 ring-inset ring-warning/25', RESIDENCE: 'bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/25' };

function Tile({ r, onOpen }: { r: HotelStatusRoom; onOpen: () => void }) {
  const arriving = r.frontStatus === 'ARRIVAL' || r.frontStatus === 'DUE_OUT_ARRIVAL';
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={`Phòng ${r.number}, ${FRONT_VI[r.frontStatus]}, ${HK_VI[r.hkStatus]}${r.guest ? `, ${r.guest}` : ''}`}
      className={cn(
        'flex min-h-[7.5rem] w-full flex-col rounded-xl border bg-card p-3 text-left transition-colors hover:border-primary',
        r.inHouse && 'border-room-occupied/40 bg-room-occupied/5',
        r.frontStatus === 'OUT_OF_ORDER' && 'border-room-ooo/40 bg-room-ooo/5',
        arriving && !clean(r) && 'ring-1 ring-gold/60',
      )}
    >
      <span className="flex w-full items-start justify-between gap-1">
        <span className="font-display text-xl font-semibold leading-none tabular-nums">{r.number}</span>
        <span className="flex items-center gap-1 text-2xs text-muted-foreground">
          <span className={cn('size-2.5 rounded-full', HK_DOT[r.hkStatus])} aria-hidden />
          {HK_VI[r.hkStatus]}
        </span>
      </span>
      <span className="truncate text-2xs text-muted-foreground">{r.roomType}</span>
      {r.flags && r.flags.length > 0 && (
        <span className="mt-1 flex flex-wrap gap-1">
          {r.flags.map((f) => (
            <span key={f} className={cn('rounded px-1 text-2xs font-semibold leading-4', FLAG_TONE[f])}>{ROOM_FLAG_LABEL[f]}</span>
          ))}
        </span>
      )}
      <span className="mt-auto block space-y-0.5 pt-2 text-xs">
        {r.frontStatus !== 'VACANT' && <span className={cn('block font-medium', r.frontStatus === 'OUT_OF_ORDER' ? 'text-room-ooo' : r.inHouse ? 'text-room-occupied' : 'text-foreground')}>{FRONT_VI[r.frontStatus]}</span>}
        {r.guest && <span className="block truncate">{r.guest}</span>}
        {r.inHouse && (
          <span className="block tabular-nums text-muted-foreground">
            {r.inHouse.adults + r.inHouse.children} khách, đi {r.inHouse.checkOut.slice(8, 10)}/{r.inHouse.checkOut.slice(5, 7)}
          </span>
        )}
      </span>
    </button>
  );
}

type Hk = HotelStatusRoom['hkStatus'];
/** Chuyển trạng thái buồng hợp lệ, giống quy tắc của API */
const HK_NEXT: Record<Hk, Hk[]> = {
  DIRTY: ['CLEANING', 'CLEAN', 'OUT_OF_SERVICE'],
  CLEANING: ['CLEAN', 'DIRTY'],
  CLEAN: ['INSPECTED', 'DIRTY', 'OUT_OF_SERVICE'],
  INSPECTED: ['DIRTY', 'OUT_OF_SERVICE'],
  OUT_OF_SERVICE: ['DIRTY'],
  OUT_OF_ORDER: [],
};

function RoomPanel({ r, propertyId, businessDate, access, onDone }: { r: HotelStatusRoom; propertyId: string; businessDate: string; access: MapAccess; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const [ooo, setOoo] = useState(false);
  const [oos, setOos] = useState(false);
  const ask = useConfirm();
  const checkIn = useCheckIn();
  /** fn trả null = người dùng bỏ qua ở hộp hỏi lại */
  const run = (fn: () => Promise<{ error?: string } | null>, close = true) =>
    start(async () => {
      setErr('');
      const res = await fn();
      if (!res) return;
      if (res.error) return setErr(res.error);
      router.refresh();
      if (close) onDone();
    });

  const arriving = (r.frontStatus === 'ARRIVAL' || r.frontStatus === 'DUE_OUT_ARRIVAL') && r.reservationId;
  const dueOut = r.frontStatus === 'DUE_OUT' ? (r.reservationId ? { id: r.reservationId, code: r.reservationCode ?? '', guest: r.guest ?? '' } : null) : r.departing;
  const vacantReady = r.frontStatus === 'VACANT' && clean(r);
  const isOoo = r.frontStatus === 'OUT_OF_ORDER';
  const roomQs = `property=${propertyId}&room=${r.id}`;
  const big = 'h-11 justify-start';
  const roomsHere = [{ number: r.number, hkStatus: r.hkStatus, ready: clean(r) }];
  const ci = checkIn.state(roomsHere);

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-3">
          <span className="font-display text-2xl tabular-nums">{r.number}</span>
          <span className="text-sm font-normal text-muted-foreground">{r.roomType}</span>
        </DialogTitle>
        <DialogDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className={cn('size-2.5 rounded-full', HK_DOT[r.hkStatus])} aria-hidden />
            {HK_VI[r.hkStatus]}
          </span>
          <span>{FRONT_VI[r.frontStatus]}</span>
          {r.assignedTo && <span>Phân công: {r.assignedTo.name}</span>}
        </DialogDescription>
      </DialogHeader>

      {(r.guest || r.departing) && (
        <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
          {r.departing && (
            <div>
              <div className="text-xs text-muted-foreground">Khách trả phòng</div>
              <Link href={`/reservations/${r.departing.id}`} className="lc-row-link font-medium underline-offset-4 hover:underline">{r.departing.guest}</Link> <span className="text-muted-foreground">{r.departing.code}</span>
            </div>
          )}
          {r.guest && (
            <div>
              <div className="text-xs text-muted-foreground">{r.inHouse ? 'Khách đang ở' : r.frontStatus === 'DUE_OUT' ? 'Khách trả phòng' : 'Khách đến'}</div>
              {r.reservationId ? <Link href={`/reservations/${r.reservationId}`} className="lc-row-link font-medium underline-offset-4 hover:underline">{r.guest}</Link> : <span className="font-medium">{r.guest}</span>} <span className="text-muted-foreground">{r.reservationCode}</span>
              {r.inHouse && <div className="text-xs tabular-nums text-muted-foreground">{r.inHouse.adults} người lớn, {r.inHouse.children} trẻ em, trả phòng {r.inHouse.checkOut.split('-').reverse().join('/')}</div>}
            </div>
          )}
        </div>
      )}

      {access.front && (
        <div className="grid gap-2">
          {dueOut && (
            <Button variant="default" className={big} disabled={pending} onClick={async () => { if (await ask({ action: 'fo.checkout', subject: `Phòng ${r.number} · ${dueOut.code}` })) run(() => roomCheckOut(dueOut.id, r.number)); }}>
              <LogOut />
              Trả phòng {dueOut.code}
            </Button>
          )}
          {arriving && (
            <Button variant={dueOut ? 'outline' : 'default'} className={big} disabled={pending || !!dueOut || (!ci.ready && !ci.override)} onClick={() => run(() => checkIn.run(r.reservationId!, `Phòng ${r.number} · ${r.reservationCode}`, roomsHere))}>
              <LogIn />
              {ci.ready ? `Nhận phòng ${r.reservationCode}` : ci.override ? `Nhận phòng chưa sạch ${r.reservationCode}` : `Chờ phòng sạch ${r.reservationCode}`}
              {!ci.ready && <span className="ml-auto text-xs font-normal opacity-80">phòng chưa sạch</span>}
            </Button>
          )}
          {vacantReady && (
            <>
              <Link href={`/reservations/new?${roomQs}&checkIn=${businessDate}&walkIn=1`} className={cn(buttonVariants(), big)}>
                <Footprints />
                Nhận khách vãng lai vào phòng này
              </Link>
              <Link href={`/reservations/new?${roomQs}&checkIn=${businessDate}`} className={cn(buttonVariants({ variant: 'outline' }), big)}>
                <CalendarPlus />
                Đặt phòng này
              </Link>
            </>
          )}
          {r.reservationId && (
            <Link href={`/reservations/${r.reservationId}`} className={cn(buttonVariants({ variant: 'outline' }), big)}>
              <BedDouble />
              Mở đặt phòng, folio, đổi phòng
            </Link>
          )}
        </div>
      )}

      {access.hk && HK_NEXT[r.hkStatus].length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-muted-foreground">Trạng thái buồng</div>
          <div className="flex flex-wrap gap-2">
            {HK_NEXT[r.hkStatus].filter((to) => access.inspect || to !== 'INSPECTED').map((to) => (
              <Button key={to} variant="outline" size="sm" className="h-10 sm:h-8" disabled={pending} onClick={() => (to === 'OUT_OF_SERVICE' ? setOos(true) : run(() => roomHkStatus(r.id, to, undefined, r.number), false))}>
                <span className={cn('size-2 rounded-full', HK_DOT[to])} aria-hidden />
                {HK_VI[to]}
              </Button>
            ))}
          </div>
        </div>
      )}

      {access.ooo && isOoo && r.outOfOrderId && (
        <Button variant="outline" className={big} disabled={pending} onClick={() => run(() => roomReturnToService(r.outOfOrderId!, r.number))}>
          <DoorOpen />
          Sửa xong, đưa phòng vào phục vụ
        </Button>
      )}
      {access.ooo && r.frontStatus === 'VACANT' && !ooo && (
        <Button variant="ghost" className={cn(big, 'text-muted-foreground')} onClick={() => setOoo(true)}>
          <Wrench />
          Báo hỏng phòng
        </Button>
      )}
      {ooo && <OooForm roomId={r.id} from={businessDate} pending={pending} onSubmit={async (to, ticket) => {
        const ok = await ask({ action: 'hk.ooo', subject: `Phòng ${r.number}`, details: [`Khoá bán từ đêm ${fmtDate(businessDate)} đến ngày ${fmtDate(to)}`, 'Phòng không bán được và không nhận khách trong thời gian này.', ...(ticket ? [`Phiếu sửa chữa: ${ticket}`] : [])], confirmLabel: 'Báo hỏng phòng' });
        if (ok) run(() => roomOutOfOrder(r.id, businessDate, to, ok.reason ?? '', ticket, r.number));
      }} />}
      {oos && <OooForm roomId={r.id} from={businessDate} pending={pending} mode="oos" onSubmit={async (until) => {
        const ok = await ask({ action: 'hk.oos', subject: `Phòng ${r.number}`, details: [`Tạm ngừng, dự kiến xong ngày ${until}`, 'Phòng vẫn tính là phòng bán được nhưng không giao cho khách.'], confirmLabel: 'Tạm ngừng phòng' });
        if (ok) run(() => roomHkStatus(r.id, 'OUT_OF_SERVICE', { note: ok.reason, until }, r.number), false);
      }} />}

      {err && (
        <p role="alert" className="text-sm text-destructive">
          {err}
          {(dueOut || r.reservationId) && (
            <>
              {' '}
              <Link className="lc-row-link underline underline-offset-4" href={`/reservations/${dueOut?.id ?? r.reservationId}`}>
                Mở chi tiết
              </Link>
            </>
          )}
        </p>
      )}
    </DialogContent>
  );
}

function OooForm({ roomId, from, pending, onSubmit, mode = 'ooo' }: { roomId: string; from: string; pending: boolean; onSubmit: (to: string, ticket?: string) => void; mode?: 'ooo' | 'oos' }) {
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const [to, setTo] = useState(next.toISOString().slice(0, 10));
  const [ticket, setTicket] = useState('');
  return (
    <form
      className="grid gap-3 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(to, ticket.trim() || undefined);
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1">
          <Label htmlFor={`ooo-from-${roomId}`}>Từ đêm</Label>
          <Input id={`ooo-from-${roomId}`} type="date" value={from} disabled />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`ooo-to-${roomId}`}>{mode === 'oos' ? 'Dự kiến xong' : 'Đến ngày (trả lại)'}</Label>
          <Input id={`ooo-to-${roomId}`} type="date" min={next.toISOString().slice(0, 10)} value={to} onChange={(e) => setTo(e.target.value)} required />
        </div>
      </div>
      {mode === 'ooo' && (
        <div className="grid gap-1">
          <Label htmlFor={`ooo-ticket-${roomId}`}>Số phiếu sửa chữa (nếu có)</Label>
          <Input id={`ooo-ticket-${roomId}`} value={ticket} maxLength={60} onChange={(e) => setTicket(e.target.value)} />
        </div>
      )}
      <Button type="submit" variant="destructive" disabled={pending}>
        {mode === 'oos' ? 'Tạm ngừng phòng…' : 'Báo hỏng phòng…'}
      </Button>
    </form>
  );
}
