'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { Availability, ReservationOverview } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { availability, cancelReservation, changeDates, checkIn, checkOut, moveRoom, noShow, setRate, updateReservation } from '../actions';

type Kind = 'edit' | 'move' | 'dates' | 'rate' | 'cancel' | 'noShow' | null;
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Thanh thao tác theo trạng thái; mỗi thao tác sửa đổi mở một hộp thoại (trên điện thoại là bảng trượt từ đáy). */
export function ReservationActions({ r, sources, segments }: { r: ReservationOverview; sources: string[]; segments: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<Kind>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string; data?: unknown }>, ok: string) =>
    start(async () => {
      setErr('');
      setMsg('');
      const x = await fn();
      if (x.error) return setErr(x.error);
      setOpen(null);
      setMsg(ok);
      router.refresh();
    });
  const a = r.actions;
  const btn = cn(ui.small, 'whitespace-nowrap');
  const any = Object.values(a).some(Boolean);
  if (!any) return null;

  return (
    <div className="space-y-2">
      <div className="fixed inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-30 flex gap-2 overflow-x-auto border-t bg-card/95 px-4 py-3 backdrop-blur sm:static sm:z-auto sm:flex-wrap sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
        {a.checkIn && <button className={cn(ui.primary, 'shrink-0')} disabled={pending} onClick={() => run(() => checkIn(r.id), 'Đã nhận phòng')}>Nhận phòng</button>}
        {a.checkOut && <button className={cn(ui.primary, 'shrink-0')} disabled={pending} onClick={() => run(() => checkOut(r.id), 'Đã trả phòng')}>Trả phòng</button>}
        {a.edit && <button className={btn} onClick={() => setOpen('edit')}>Sửa thông tin</button>}
        {a.moveRoom && <button className={btn} onClick={() => setOpen('move')}>Đổi phòng</button>}
        {a.changeDates && <button className={btn} onClick={() => setOpen('dates')}>{r.status === 'CHECKED_IN' ? 'Gia hạn / trả sớm' : 'Đổi ngày'}</button>}
        {a.edit && <button className={btn} onClick={() => setOpen('rate')}>Đổi giá</button>}
        {a.noShow && <button className={btn} onClick={() => setOpen('noShow')}>Không đến</button>}
        {a.cancel && <button className={cn(btn, 'text-destructive')} onClick={() => setOpen('cancel')}>Huỷ đặt phòng</button>}
      </div>
      {!open && err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      {msg && <p className="text-sm text-success">{msg}</p>}

      <Dialog open={open !== null} onOpenChange={(o) => { if (!o) { setOpen(null); setErr(''); } }}>
        <DialogContent className="sm:max-w-lg">
          {open === 'edit' && <EditForm r={r} sources={sources} segments={segments} pending={pending} onSave={(body) => run(() => updateReservation(r.id, body), 'Đã lưu thông tin')} />}
          {open === 'move' && <MoveForm r={r} pending={pending} onSave={(body) => run(() => moveRoom(r.id, body), 'Đã đổi phòng')} />}
          {open === 'dates' && <DatesForm r={r} pending={pending} onSave={(ci, co) => run(() => changeDates(r.id, ci, co), 'Đã đổi ngày')} />}
          {open === 'rate' && <RateForm r={r} pending={pending} onSave={(rr, rate) => run(() => setRate(r.id, rr, rate), 'Đã đổi giá')} />}
          {open === 'cancel' && <ReasonForm title="Huỷ đặt phòng" description="Phòng được nhả ngay. Thao tác không hoàn tác được." label="Lý do huỷ" min={3} cta="Huỷ đặt phòng" pending={pending} onSave={(reason) => run(() => cancelReservation(r.id, reason), 'Đã huỷ đặt phòng')} />}
          {open === 'noShow' && <ReasonForm title="Khách không đến" description="Đánh dấu không đến và nhả toàn bộ đêm phòng. Phí phạt (nếu có) ghi vào folio riêng." label="Ghi chú" min={0} cta="Xác nhận không đến" pending={pending} onSave={(reason) => run(() => noShow(r.id, reason || undefined), 'Đã đánh dấu không đến')} />}
          {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EditForm({ r, sources, segments, pending, onSave }: { r: ReservationOverview; sources: string[]; segments: string[]; pending: boolean; onSave: (b: Record<string, unknown>) => void }) {
  const [g, setG] = useState({ fullName: r.guest.fullName, phone: r.guest.phone ?? '', email: r.guest.email ?? '', nationality: r.guest.nationality ?? '' });
  const [f, setF] = useState({ adults: r.adults, children: r.children, channel: r.channel, segment: r.segment ?? '', agentRef: r.agentRef ?? '', specialRequest: r.specialRequest ?? '', note: r.note ?? '' });
  const save = () => {
    const guest: Record<string, string> = {};
    if (g.fullName.trim() !== r.guest.fullName) guest.fullName = g.fullName.trim();
    for (const k of ['phone', 'email', 'nationality'] as const) if (g[k].trim() && g[k].trim() !== (r.guest[k] ?? '')) guest[k] = g[k].trim();
    const body: Record<string, unknown> = {};
    if (Object.keys(guest).length) body.guest = guest;
    if (f.adults !== r.adults) body.adults = f.adults;
    if (f.children !== r.children) body.children = f.children;
    for (const k of ['channel', 'segment', 'agentRef', 'specialRequest', 'note'] as const) if (f[k] !== ((r as unknown as Record<string, string | null>)[k] ?? '')) body[k] = f[k];
    onSave(body);
  };
  return (
    <>
      <DialogHeader><DialogTitle>Sửa thông tin</DialogTitle><DialogDescription>Đổi phòng và đổi ngày dùng nút riêng.</DialogDescription></DialogHeader>
      <div className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-2">
        <label className="sm:col-span-2">Họ tên<input className={ui.input} value={g.fullName} onChange={(e) => setG({ ...g, fullName: e.target.value })} /></label>
        <label>Điện thoại<input className={ui.input} value={g.phone} onChange={(e) => setG({ ...g, phone: e.target.value })} /></label>
        <label>Email<input className={ui.input} type="email" value={g.email} onChange={(e) => setG({ ...g, email: e.target.value })} /></label>
        <label>Quốc tịch<input className={ui.input} value={g.nationality} onChange={(e) => setG({ ...g, nationality: e.target.value.toUpperCase() })} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label>Người lớn<input className={ui.input} type="number" min={1} max={20} value={f.adults} onChange={(e) => setF({ ...f, adults: Math.max(1, +e.target.value || 1) })} /></label>
          <label>Trẻ em<input className={ui.input} type="number" min={0} max={20} value={f.children} onChange={(e) => setF({ ...f, children: Math.max(0, +e.target.value || 0) })} /></label>
        </div>
        <label>Nguồn<select className={ui.input} value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{[...new Set([f.channel, ...sources])].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label>Phân khúc<select className={ui.input} value={f.segment} onChange={(e) => setF({ ...f, segment: e.target.value })}><option value="">Chưa chọn</option>{[...new Set([...(f.segment ? [f.segment] : []), ...segments])].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="sm:col-span-2">Mã đặt của đối tác / OTA<input className={ui.input} value={f.agentRef} onChange={(e) => setF({ ...f, agentRef: e.target.value })} /></label>
        <label className="sm:col-span-2">Yêu cầu đặc biệt<input className={ui.input} value={f.specialRequest} onChange={(e) => setF({ ...f, specialRequest: e.target.value })} /></label>
        <label className="sm:col-span-2">Ghi chú nội bộ<textarea className={cn(ui.input, 'h-20 py-2')} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <DialogFooter><button className={ui.primary} disabled={pending || g.fullName.trim().length < 2} onClick={save}>Lưu</button></DialogFooter>
    </>
  );
}

function MoveForm({ r, pending, onSave }: { r: ReservationOverview; pending: boolean; onSave: (b: { reservationRoomId: string; roomId: string; ratePerNight?: string; reason?: string }) => void }) {
  const bd = r.property.businessDate;
  const from = r.status === 'CHECKED_IN' && bd > r.checkIn ? bd : r.checkIn;
  const [rr, setRr] = useState(r.rooms[0]?.id ?? '');
  const [avail, setAvail] = useState<Availability | null>(null);
  const [roomId, setRoomId] = useState('');
  const [rate, setRate] = useState('');
  const [reason, setReason] = useState('');
  const [loading, start] = useTransition();
  const [err, setErr] = useState('');
  const load = () =>
    start(async () => {
      const x = await availability(r.property.id, from, r.checkOut);
      if (x.error) setErr(x.error);
      else setAvail(x.data ?? null);
    });
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <DialogHeader>
        <DialogTitle>Đổi phòng</DialogTitle>
        <DialogDescription>{r.status === 'CHECKED_IN' ? `Chuyển các đêm từ ${from.split('-').reverse().join('/')}; đêm đã ở giữ phòng cũ, phòng cũ chuyển sang bẩn.` : 'Chuyển toàn bộ đêm sang phòng mới.'}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3 text-xs text-muted-foreground">
        {r.rooms.length > 1 && <label>Phòng hiện tại<select className={ui.input} value={rr} onChange={(e) => setRr(e.target.value)}>{r.rooms.map((x) => <option key={x.id} value={x.id}>{x.number} · {x.type.name}</option>)}</select></label>}
        {err && <p className="text-destructive">{err}</p>}
        {loading && <p>Đang tìm phòng trống…</p>}
        {avail && (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {avail.roomTypes.filter((t) => t.rooms.length).map((t) => (
              <div key={t.id}>
                <div className="mb-1 font-medium text-foreground">{t.name}</div>
                <div className="flex flex-wrap gap-2">
                  {t.rooms.map((x) => (
                    <button key={x.id} type="button" aria-pressed={roomId === x.id} onClick={() => setRoomId(x.id)} className={cn('h-10 min-w-14 rounded-lg border px-2 text-sm tabular-nums', roomId === x.id ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-foreground hover:bg-muted')}>{x.number}</button>
                  ))}
                </div>
              </div>
            ))}
            {avail.roomTypes.every((t) => !t.rooms.length) && <p>Không còn phòng trống suốt các đêm này.</p>}
          </div>
        )}
        <label>Giá mới mỗi đêm (bỏ trống = giữ giá cũ)<input inputMode="numeric" className={ui.input} value={rate} onChange={(e) => setRate(e.target.value.replace(/\D/g, ''))} /></label>
        <label>Lý do<input className={ui.input} placeholder="Khách đổi ý, phòng hỏng điều hoà…" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      </div>
      <DialogFooter><button className={ui.primary} disabled={pending || !roomId || !rr} onClick={() => onSave({ reservationRoomId: rr, roomId, ratePerNight: rate || undefined, reason: reason || undefined })}>Đổi phòng</button></DialogFooter>
    </>
  );
}

function DatesForm({ r, pending, onSave }: { r: ReservationOverview; pending: boolean; onSave: (ci: string, co: string) => void }) {
  const inHouse = r.status === 'CHECKED_IN';
  const [ci, setCi] = useState(r.checkIn);
  const [co, setCo] = useState(r.checkOut);
  const bd = r.property.businessDate;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{inHouse ? 'Gia hạn hoặc trả sớm' : 'Đổi ngày'}</DialogTitle>
        <DialogDescription>Giữ nguyên phòng. Nếu phòng không còn trống thêm đêm, hệ thống báo lỗi và không đổi gì; khi đó đổi phòng trước.</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
        <label>Ngày đến<input type="date" className={ui.input} value={ci} min={bd} disabled={inHouse} onChange={(e) => { setCi(e.target.value); if (co <= e.target.value) setCo(addDays(e.target.value, 1)); }} /></label>
        <label>Ngày đi<input type="date" className={ui.input} value={co} min={inHouse ? (bd > ci ? bd : addDays(ci, 1)) : addDays(ci, 1)} onChange={(e) => setCo(e.target.value)} /></label>
      </div>
      <DialogFooter><button className={ui.primary} disabled={pending || co <= ci || (ci === r.checkIn && co === r.checkOut)} onClick={() => onSave(ci, co)}>Lưu ngày mới</button></DialogFooter>
    </>
  );
}

function RateForm({ r, pending, onSave }: { r: ReservationOverview; pending: boolean; onSave: (rr: string, rate: string) => void }) {
  const [rr, setRr] = useState(r.rooms[0]?.id ?? '');
  const cur = r.rooms.find((x) => x.id === rr);
  const [rate, setRate] = useState(cur?.ratePerNight ?? '');
  return (
    <>
      <DialogHeader><DialogTitle>Đổi giá mỗi đêm</DialogTitle><DialogDescription>Áp dụng cho các đêm Night Audit chưa ghi vào folio. Đêm đã ghi thì giảm trừ trên folio.</DialogDescription></DialogHeader>
      <div className="space-y-3 text-xs text-muted-foreground">
        {r.rooms.length > 1 && <label>Phòng<select className={ui.input} value={rr} onChange={(e) => { setRr(e.target.value); setRate(r.rooms.find((x) => x.id === e.target.value)?.ratePerNight ?? ''); }}>{r.rooms.map((x) => <option key={x.id} value={x.id}>{x.number}</option>)}</select></label>}
        <label>Giá mỗi đêm (VND, đã gồm phí và VAT)<input inputMode="numeric" className={ui.input} value={rate} onChange={(e) => setRate(e.target.value.replace(/\D/g, ''))} /></label>
      </div>
      <DialogFooter><button className={ui.primary} disabled={pending || !rate || rate === cur?.ratePerNight} onClick={() => onSave(rr, rate)}>Lưu giá</button></DialogFooter>
    </>
  );
}

function ReasonForm({ title, description, label, min, cta, pending, onSave }: { title: string; description: string; label: string; min: number; cta: string; pending: boolean; onSave: (reason: string) => void }) {
  const [v, setV] = useState('');
  return (
    <>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <label className="text-xs text-muted-foreground">{label}<input className={ui.input} value={v} onChange={(e) => setV(e.target.value)} /></label>
      <DialogFooter><button className={ui.danger} disabled={pending || v.trim().length < min} onClick={() => onSave(v.trim())}>{cta}</button></DialogFooter>
    </>
  );
}
