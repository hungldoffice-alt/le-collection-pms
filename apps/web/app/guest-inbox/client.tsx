'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { addDays, formatVnd } from '@lc/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { DateInput } from '@/components/pms/date-input';
import { MoneyInput } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { assignConvo, convoAvailability, createHold, linkConvo, noteConvo, optOutConvo, releaseHold, replyConvo, setAiMode, setConvoStatus, unlinkConvo } from './actions';
import type { AiModeState, Avail, ConvoView } from './types';

/** Tải lại danh sách mỗi 20 giây khi tab đang mở (tin mới từ Zalo / WhatsApp / chat web) */
export function AutoRefresh({ seconds = 20 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

/** Đồng hồ đếm ngược (giữ phòng 15 phút, khung giờ kênh cho phép nhắn) */
export function Countdown({ until, expired = 'Hết giờ' }: { until: string; expired?: string }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(Math.floor((Date.parse(until) - Date.now()) / 1000));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [until]);
  if (left === null) return <span className="tabular-nums text-muted-foreground">…</span>;
  if (left <= 0) return <span className="text-destructive">{expired}</span>;
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  return <span className={cn('tabular-nums', left <= 180 ? 'text-destructive' : left <= 600 ? 'text-warning' : 'text-foreground')}>{h ? `${h} giờ ${m} phút` : `${m}:${String(s).padStart(2, '0')}`}</span>;
}

/** Lễ tân AI: AI đang trả lời hay nhân viên; đổi tay. Nhân viên gửi tin thì máy chủ tự chuyển sang nhân viên. */
export function AiModeToggle({ id, state }: { id: string; state: AiModeState }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  const ai = state.mode === 'AI';
  const go = (mode: 'AI' | 'HUMAN') => start(async () => setMsg((await setAiMode(id, mode)).error ?? ''));
  if (!state.available && !ai) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs', ai ? 'border-info/40 bg-info/10' : 'border-border')}>
      <span className="font-medium">{ai ? 'Lễ tân AI đang trả lời cuộc này' : 'Nhân viên đang trả lời cuộc này'}</span>
      {!ai && state.by && state.by !== 'ai-handoff' && <span className="text-muted-foreground">(chuyển bởi {state.by})</span>}
      {ai
        ? <button className={ui.small} disabled={pending} onClick={() => go('HUMAN')}>Để nhân viên trả lời</button>
        : <button className={ui.small} disabled={pending || !state.available} onClick={() => go('AI')}>Để AI trả lời</button>}
      {msg && <span className="text-destructive">{msg}</span>}
    </div>
  );
}

/** Ô trả lời khách và ghi chú nội bộ */
export function Composer({ id, windowOpen, channel, aiActive = false }: { id: string; windowOpen: boolean; channel: string; aiActive?: boolean }) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'reply' | 'note'>(windowOpen || channel === 'WEBCHAT' ? 'reply' : 'note');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const closed = mode === 'reply' && !windowOpen && channel !== 'WEBCHAT';
  const submit = () => start(async () => {
    const r = mode === 'reply' ? await replyConvo(id, text.trim()) : await noteConvo(id, text.trim());
    setMsg(r.error ?? '');
    if (!r.error) setText('');
  });
  return (
    <div className="space-y-2 rounded-lg border border-border p-2">
      <div className="flex gap-1 text-xs">
        <button className={cn('rounded-full px-2.5 py-1', mode === 'reply' ? 'bg-primary text-primary-foreground' : 'bg-secondary')} onClick={() => setMode('reply')}>Trả lời khách</button>
        <button className={cn('rounded-full px-2.5 py-1', mode === 'note' ? 'bg-warning/20 text-foreground' : 'bg-secondary')} onClick={() => setMode('note')}>Ghi chú nội bộ</button>
      </div>
      <textarea
        className={cn(ui.input, 'min-h-[72px] w-full', mode === 'note' && 'bg-warning/5')}
        value={text}
        maxLength={2000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim() && !closed) submit(); }}
        placeholder={mode === 'reply' ? 'Nhập tin trả lời (Ctrl + Enter để gửi)' : 'Ghi chú chỉ nhân viên thấy'}
      />
      <div className="flex flex-wrap items-center gap-2">
        <GuardButton className={mode === 'reply' ? ui.primary : ui.ghost} disabled={pending || closed} missing={[!text.trim() && 'nội dung']} onClick={submit}>{mode === 'reply' ? 'Gửi' : 'Lưu ghi chú'}</GuardButton>
        {aiActive && mode === 'reply' && <span className="text-xs text-muted-foreground">Bạn gửi tin thì lễ tân AI dừng, cuộc trò chuyện chuyển sang nhân viên.</span>}
        {closed && <span className="text-xs text-warning">Đã quá {channel === 'ZALO' ? '48' : '24'} giờ từ tin cuối của khách: kênh không cho nhắn tự do. Gọi điện hoặc chờ khách nhắn lại.</span>}
        {msg && <span className="text-xs text-destructive">{msg}</span>}
      </div>
    </div>
  );
}

/** Nút trạng thái, nhận về mình, chuyển cơ sở */
export function ConvoActions({ id, status, assignedTo, me, propertyId, properties }: { id: string; status: string; assignedTo: string | null; me: string; propertyId: string | null; properties: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  const go = (fn: () => Promise<{ error?: string }>) => start(async () => setMsg((await fn()).error ?? ''));
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {status !== 'CLOSED'
        ? <button className={ui.small} disabled={pending} onClick={() => go(() => setConvoStatus(id, 'CLOSED'))}>Đánh dấu xong</button>
        : <button className={ui.small} disabled={pending} onClick={() => go(() => setConvoStatus(id, 'OPEN'))}>Mở lại</button>}
      {assignedTo !== me
        ? <button className={ui.small} disabled={pending} onClick={() => go(() => assignConvo(id, { toMe: true }))}>Nhận về mình</button>
        : <button className={ui.small} disabled={pending} onClick={() => go(() => assignConvo(id, { toMe: false }))}>Bỏ nhận</button>}
      <select className={cn(ui.input, 'h-8 w-48 text-xs')} value={propertyId ?? ''} disabled={pending} onChange={(e) => go(() => assignConvo(id, { propertyId: e.target.value || null }))} aria-label="Cơ sở phụ trách">
        <option value="">Chưa phân cơ sở</option>
        {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {msg && <span className="text-xs text-destructive">{msg}</span>}
    </div>
  );
}

/** Gắn / gỡ hồ sơ khách, đánh dấu ngừng nhận tin quảng bá */
export function GuestLink({ id, guestId, candidates, optOut }: { id: string; guestId: string | null; candidates: ConvoView['candidates']; optOut: boolean }) {
  const ask = useConfirm();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  if (guestId) {
    return (
      <div className="flex flex-wrap gap-2">
        <button className={ui.small} disabled={pending} onClick={async () => { if (!(await ask({ action: 'fo.inbox_unlink', subject: 'Cuộc trò chuyện sẽ không còn gắn với hồ sơ khách này' }))) return; start(async () => setMsg((await unlinkConvo(id)).error ?? '')); }}>Gỡ hồ sơ</button>
        {!optOut && <button className={ui.small} disabled={pending} onClick={async () => { if (!(await ask({ action: 'fo.inbox_optout', subject: 'Khách sẽ không nhận mã mời quay lại và tin quảng bá nữa' }))) return; start(async () => setMsg((await optOutConvo(id)).error ?? '')); }}>Khách ngừng nhận tin</button>}
        {msg && <span className="text-xs text-destructive">{msg}</span>}
      </div>
    );
  }
  if (!candidates.length) return <p className="text-xs text-muted-foreground">Chưa khớp hồ sơ nào theo số điện thoại, email hay tên. Khi khách đặt phòng, hồ sơ mới sẽ được tạo.</p>;
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">Hồ sơ có thể là khách này:</p>
      {candidates.map((g) => (
        <div key={g.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-2 py-1 text-xs">
          <span>{g.fullName}{g.vip && <span className="ml-1 text-gold">VIP</span>} · {g.phone ?? g.email ?? 'không có liên hệ'} · {g.reservations} lần đặt</span>
          <button className={ui.small} disabled={pending} onClick={() => start(async () => setMsg((await linkConvo(id, g.id)).error ?? ''))}>Gắn</button>
        </div>
      ))}
      {msg && <span className="text-xs text-destructive">{msg}</span>}
    </div>
  );
}

/** Xem phòng trống cho ngày khách hỏi, rồi giữ phòng 15 phút và gửi mã VietQR đặt cọc ngay trong cuộc trò chuyện */
export function HoldPanel({ id, propertyId, today, guestName, canHold, minutes }: { id: string; propertyId: string; today: string; guestName: string; canHold: boolean; minutes: number }) {
  const ask = useConfirm();
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState(addDays(today, 1));
  const [adults, setAdults] = useState(2);
  const [rows, setRows] = useState<Avail[] | null>(null);
  const [pick, setPick] = useState('');
  const [deposit, setDeposit] = useState('');
  const [name, setName] = useState(guestName);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState<{ code: string; payUrl: string; sent: boolean | null; sendError: string | null } | null>(null);
  const [pending, start] = useTransition();
  const look = () => start(async () => {
    setDone(null);
    const r = await convoAvailability(id, { propertyId, checkIn, checkOut });
    setMsg(r.error ?? '');
    setRows(r.data ?? null);
    setPick(r.data?.find((t) => t.available > 0)?.roomTypeId ?? '');
  });
  const chosen = rows?.find((t) => t.roomTypeId === pick);
  return (
    <div className="space-y-2 text-sm">
      <div className="grid grid-cols-2 items-end gap-2">
        <label className="block space-y-1"><span className="block text-xs text-muted-foreground">Đến</span><DateInput className={cn(ui.input, 'w-full')} value={checkIn} onChange={(e) => { setCheckIn(e.target.value); if (e.target.value >= checkOut) setCheckOut(addDays(e.target.value, 1)); }} min={today} /></label>
        <label className="block space-y-1"><span className="block text-xs text-muted-foreground">Đi</span><DateInput className={cn(ui.input, 'w-full')} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} min={addDays(checkIn, 1)} /></label>
        <label className="block space-y-1"><span className="block text-xs text-muted-foreground">Người lớn</span><input className={cn(ui.input, 'block w-full')} type="number" min={1} max={10} value={adults} onChange={(e) => setAdults(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} /></label>
        <button className={cn(ui.ghost, 'w-full')} disabled={pending || !checkIn || checkOut <= checkIn} onClick={look}>Xem phòng trống</button>
      </div>
      {rows && (rows.length ? (
        <table className="w-full text-xs [&_td]:px-1.5 [&_th]:px-1.5">
          <thead className="text-left text-muted-foreground"><tr><th className="w-6 py-1"><span className="sr-only">Chọn</span></th><th>Hạng phòng</th><th className="text-right">Còn</th><th className="whitespace-nowrap text-right">{rows[0]?.nights} đêm</th></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.roomTypeId} className={cn('border-t border-border align-top', t.available <= 0 && 'opacity-50')}>
                <td className="py-1.5"><input type="radio" name={`rt-${id}`} disabled={t.available <= 0 || !canHold} checked={pick === t.roomTypeId} onChange={() => setPick(t.roomTypeId)} aria-label={t.name} /></td>
                <td className="py-1.5">
                  <span className="block">{t.name}</span>
                  <span className="block whitespace-nowrap text-muted-foreground">{formatVnd(BigInt(t.ratePerNight))} / đêm</span>
                  {adults > t.maxAdults && <span className="block text-warning">Tối đa {t.maxAdults} người lớn</span>}
                </td>
                <td className="py-1.5 text-right tabular-nums">{t.available}</td>
                <td className="whitespace-nowrap py-1.5 text-right tabular-nums">{formatVnd(BigInt(t.total))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="text-xs text-muted-foreground">Không có hạng phòng mở bán cho ngày này.</p>)}
      {rows && canHold && chosen && (
        <div className="grid gap-2 rounded-md bg-secondary/50 p-2">
          <label className="block space-y-1"><span className="block text-xs text-muted-foreground">Tên khách</span><input className={cn(ui.input, 'block w-full')} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
          <label className="block space-y-1"><span className="block text-xs text-muted-foreground">Tiền cọc (trống = đêm đầu)</span><MoneyInput className="block w-full" value={deposit} onValueChange={setDeposit} /></label>
          <GuardButton className={ui.primary} disabled={pending} missing={[name.trim().length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={async () => {
            if (!(await ask({ action: 'fo.softhold_create', subject: `${chosen.name}, giữ ${minutes} phút, gửi mã cọc VietQR vào cuộc trò chuyện` }))) return;
            start(async () => {
              const r = await createHold({ propertyId, roomTypeId: chosen.roomTypeId, checkIn, checkOut, adults, conversationId: id, guestName: name.trim(), deposit: deposit || undefined });
              setMsg(r.error ?? '');
              if (r.data) { setDone({ code: r.data.reservationCode, payUrl: r.data.payUrl, sent: r.data.sent, sendError: r.data.sendError }); setRows(null); }
            });
          }}>Giữ {minutes} phút và gửi mã cọc</GuardButton>
        </div>
      )}
      {done && (
        <p className="rounded-md border border-success/40 bg-success/10 p-2 text-xs">
          Đã giữ phòng, mã đặt phòng {done.code}. {done.sent ? 'Đã gửi tin kèm liên kết cọc cho khách.' : done.sent === false ? `Chưa gửi được tin (${done.sendError ?? 'lỗi kênh'}): gửi tay liên kết này cho khách.` : ''}{' '}
          <a className="underline" href={done.payUrl} target="_blank" rel="noreferrer">Mở mã VietQR</a>
        </p>
      )}
      {msg && <p className="text-xs text-destructive">{msg}</p>}
    </div>
  );
}

/** Nhả phòng đang giữ trước hạn (khách đổi ý, gửi nhầm) */
export function ReleaseHold({ id, label }: { id: string; label: string }) {
  const ask = useConfirm();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={pending} onClick={async () => {
        const ok = await ask({ action: 'fo.softhold_release', subject: label });
        if (!ok?.reason) return;
        start(async () => setMsg((await releaseHold(id, ok.reason!)).error ?? ''));
      }}>Nhả phòng</button>
      {msg && <span className="text-xs text-destructive">{msg}</span>}
    </span>
  );
}
