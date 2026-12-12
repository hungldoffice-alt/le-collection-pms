'use client';
import { fmtDate } from '@lc/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { ClockPolicy, PendingOt } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { decideOt, saveClockPolicy } from './actions';

const hm = (s: string | null) => (s ? new Date(s).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }) : '–');
const min = (v: string) => (/^\d+$/.test(v) ? Number(v) : 0);

/** Một ngày công có tăng ca / làm đêm chờ duyệt: quản lý chỉnh số phút được tính lương rồi duyệt */
export function OtRow({ r, names, canDecide }: { r: PendingOt; names: Record<string, string>; canDecide: boolean }) {
  const router = useRouter();
  const [ot, setOt] = useState(String(r.otRequestedMinutes));
  const [night, setNight] = useState(String(r.nightRequestedMinutes));
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const go = (o: number, n: number) => start(async () => { const x = await decideOt(r.id, o, n, note.trim() || undefined); setErr(x.error); if (!x.error) router.refresh(); });
  return (
    <li className="space-y-2 p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{r.employee.fullName} <span className="text-muted-foreground">({r.employee.code}, {r.employee.department})</span></span>
        <span>{fmtDate(r.date)} · {hm(r.checkIn)}–{hm(r.checkOut)}</span>
      </div>
      {r.workedPropertyId !== r.homePropertyId && <p className="text-xs text-muted-foreground">Điều động: làm tại {names[r.workedPropertyId] ?? r.workedPropertyId}, cơ sở chính {names[r.homePropertyId] ?? r.homePropertyId}</p>}
      <p>Đề nghị: quá ca {r.otRequestedMinutes} phút, làm đêm (22:00–06:00) {r.nightRequestedMinutes} phút.</p>
      {canDecide ? (
        <div className="grid gap-2 sm:grid-cols-[8rem_8rem_1fr_auto_auto]">
          <label className="text-xs">Tăng ca (phút)<input className={cn(ui.input, 'mt-1')} inputMode="numeric" value={ot} onChange={(e) => setOt(e.target.value.replace(/\D/g, ''))} /></label>
          <label className="text-xs">Làm đêm (phút)<input className={cn(ui.input, 'mt-1')} inputMode="numeric" value={night} onChange={(e) => setNight(e.target.value.replace(/\D/g, ''))} /></label>
          <label className="text-xs">Ghi chú<input className={cn(ui.input, 'mt-1')} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <button className={cn(ui.small, 'self-end')} disabled={busy} onClick={() => go(min(ot), min(night))}>Duyệt</button>
          <button className={cn(ui.small, 'self-end')} disabled={busy} onClick={() => go(0, 0)}>Không tính</button>
        </div>
      ) : <p className="text-xs text-muted-foreground">Chờ quản lý duyệt.</p>}
      {err && <p className="text-destructive">{err}</p>}
    </li>
  );
}

/** Điều kiện chấm công: mạng nội bộ (dải IP) và / hoặc vùng quanh cơ sở */
export function ClockPolicyForm({ pid, p, canEdit }: { pid: string; p: ClockPolicy; canEdit: boolean }) {
  const router = useRouter();
  const [enforce, setEnforce] = useState(p.enforce);
  const [cidrs, setCidrs] = useState(p.allowedCidrs.join('\n'));
  const [lat, setLat] = useState(p.lat ?? '');
  const [lng, setLng] = useState(p.lng ?? '');
  const [radius, setRadius] = useState(p.radiusM ? String(p.radiusM) : '');
  const [bssids, setBssids] = useState((p.allowedBssids ?? []).join('\n'));
  const [requireCp, setRequireCp] = useState(!!p.requireCheckpoint);
  const [acc, setAcc] = useState(p.maxAccuracyM ? String(p.maxAccuracyM) : '');
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const [busy, start] = useTransition();
  const n = (v: string) => (v.trim() === '' ? null : Number(v));
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm" aria-labelledby="clock-policy-h">
      <h2 id="clock-policy-h" className="font-medium">Điều kiện chấm công tại cơ sở</h2>
      <p className="text-muted-foreground">Bật lên thì nhân viên chỉ chấm vào / ra được khi dùng mạng của cơ sở (dải IP), hoặc khi điện thoại báo vị trí trong bán kính quanh cơ sở. Lần bị từ chối được ghi nhật ký.</p>
      <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit} checked={enforce} onChange={(e) => setEnforce(e.target.checked)} />Bật kiểm tra khi chấm công</label>
      <label className="block">Dải IP của cơ sở (mỗi dòng một dải, ví dụ 113.161.20.0/24)<textarea disabled={!canEdit} className={cn(ui.input, 'mt-1 min-h-16 font-mono')} value={cidrs} onChange={(e) => setCidrs(e.target.value)} /></label>
      <div className="grid gap-2 sm:grid-cols-3">
        <label>Vĩ độ<input disabled={!canEdit} className={cn(ui.input, 'mt-1')} value={lat} onChange={(e) => setLat(e.target.value)} placeholder="10.2899" /></label>
        <label>Kinh độ<input disabled={!canEdit} className={cn(ui.input, 'mt-1')} value={lng} onChange={(e) => setLng(e.target.value)} placeholder="103.9840" /></label>
        <label>Bán kính (mét)<input disabled={!canEdit} className={cn(ui.input, 'mt-1')} inputMode="numeric" value={radius} onChange={(e) => setRadius(e.target.value.replace(/\D/g, ''))} placeholder="200" /></label>
      </div>
      <label className="block">Sai số định vị tối đa (mét, bỏ trống = không giới hạn)<input disabled={!canEdit} className={cn(ui.input, 'mt-1 w-32')} inputMode="numeric" value={acc} onChange={(e) => setAcc(e.target.value.replace(/\D/g, ''))} placeholder="100" /></label>
      <label className="block">BSSID Wi-Fi của cơ sở (ứng dụng điện thoại gửi lên; mỗi dòng một BSSID dạng aa:bb:cc:dd:ee:ff)<textarea disabled={!canEdit} className={cn(ui.input, 'mt-1 min-h-12 font-mono')} value={bssids} onChange={(e) => setBssids(e.target.value)} /></label>
      <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit} checked={requireCp} onChange={(e) => setRequireCp(e.target.checked)} />Bắt buộc mã điểm chấm công (mã 6 số đổi mỗi phút hiện trên màn hình đặt tại cơ sở)</label>
      <p className="text-xs text-muted-foreground">Trình duyệt trên điện thoại không đọc được BSSID Wi-Fi; nhân viên dùng trình duyệt chấm bằng mạng cơ sở, vị trí, hoặc mã điểm chấm công. Vị trí giả lập (ứng dụng báo) luôn bị từ chối. <a className="underline" href={`/hr/checkpoint?pid=${pid}`}>Mở màn hình mã điểm chấm công</a></p>
      {canEdit && (
        <button className={ui.primary} disabled={busy} onClick={() => start(async () => {
          const r = await saveClockPolicy(pid, { enforce, allowedCidrs: cidrs.split(/\s+/).map((x) => x.trim()).filter(Boolean), lat: n(lat), lng: n(lng), radiusM: n(radius), allowedBssids: bssids.split(/\s+/).map((x) => x.trim()).filter(Boolean), requireCheckpoint: requireCp, maxAccuracyM: n(acc) });
          setErr(r.error); setOk(!r.error); if (!r.error) router.refresh();
        })}>Lưu điều kiện chấm công</button>
      )}
      {ok && <p className="text-success">Đã lưu.</p>}
      {err && <p className="text-destructive">{err}</p>}
    </section>
  );
}
