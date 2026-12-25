'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { cancelMaintenance, endMaintenance, extendMaintenance, scheduleMaintenance } from './actions';
import { TimeInput } from '@/components/pms/time-input';

function useRun() {
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, done: string, after?: () => void) =>
    start(async () => {
      setErr('');
      setOk('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setOk(done);
        after?.();
      }
    });
  const note = (err || ok) && <p role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || ok}</p>;
  return { busy, go, note };
}

const DURATIONS = [15, 30, 60, 90, 120, 180, 240, 360, 480, 720];
const durLabel = (m: number) => (m < 60 ? `${m} phút` : m % 60 ? `${Math.floor(m / 60)} giờ ${m % 60} phút` : `${m / 60} giờ`);

/** Lên lịch: ngày giờ bắt đầu (giờ Việt Nam), thời lượng, nội dung báo cho mọi người; khẩn cấp thì bắt đầu ngay và ghi lý do */
export function ScheduleForm({ today, defaultTime, noticeMinutes }: { today: string; defaultTime: string; noticeMinutes: number }) {
  const empty = { date: today, time: defaultTime, duration: 60, message: '', urgent: false, urgentReason: '' };
  const [f, setF] = useState(empty);
  const ask = useConfirm();
  const { busy, go, note } = useRun();
  const valid = f.message.trim().length >= 10 && (f.urgent ? f.urgentReason.trim().length >= 10 : !!f.date && /^\d{2}:\d{2}$/.test(f.time));
  const submit = async () => {
    const startsAt = f.urgent ? new Date().toISOString() : new Date(`${f.date}T${f.time}:00+07:00`).toISOString();
    const when = f.urgent ? 'ngay bây giờ' : `${f.time} ngày ${f.date.split('-').reverse().join('/')}`;
    const r = await ask({ action: 'sys.maintenance_schedule', subject: `Bảo trì ${when}, ${durLabel(f.duration)}`, details: ['Mọi người thấy băng đếm ngược từ 30 phút trước.', 'Trong giờ bảo trì chỉ xem được: nhận phòng, thu tiền, ghi folio đều phải chờ.'] });
    if (!r) return;
    go(() => scheduleMaintenance({ startsAt, durationMinutes: f.duration, message: f.message.trim(), ...(f.urgent ? { urgent: true, urgentReason: f.urgentReason.trim() } : {}) }), 'Đã lên lịch bảo trì', () => setF(empty));
  };
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Lên lịch bảo trì</div>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} />
        Khẩn cấp: bắt đầu ngay, không báo trước {noticeMinutes} phút
      </label>
      {!f.urgent && (
        <div className="flex flex-wrap gap-2">
          <label className="block text-xs">Ngày<div className="w-36"><DateInput aria-label="Ngày bảo trì" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={ui.input} /></div></label>
          <label className="block text-xs">Giờ bắt đầu<TimeInput aria-label="Giờ bắt đầu" className={cn(ui.input, 'block w-32')} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></label>
        </div>
      )}
      <label className="block text-xs">Thời lượng
        <select className={cn(ui.input, 'block')} value={f.duration} onChange={(e) => setF({ ...f, duration: Number(e.target.value) })}>{DURATIONS.map((d) => <option key={d} value={d}>{durLabel(d)}</option>)}</select>
      </label>
      <label className="block text-xs">Nội dung báo cho mọi người
        <textarea className={cn(ui.input, 'block min-h-16')} maxLength={300} placeholder="Làm gì, ảnh hưởng gì. VD: Nâng cấp máy chủ, khoảng 1 giờ; lễ tân ghi tay phiếu nhận phòng" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
      </label>
      {f.urgent && (
        <label className="block text-xs">Lý do khẩn cấp
          <input className={cn(ui.input, 'block')} maxLength={300} placeholder="VD: khôi phục dữ liệu sau sự cố ổ đĩa" value={f.urgentReason} onChange={(e) => setF({ ...f, urgentReason: e.target.value })} />
        </label>
      )}
      <GuardButton className={cn(f.urgent ? ui.danger : ui.primary, 'w-full')} disabled={busy} missing={[!valid]} onClick={submit}>{f.urgent ? 'Bắt đầu bảo trì ngay' : 'Lên lịch'}</GuardButton>
      <p className="text-2xs text-muted-foreground">Phải báo trước ít nhất {noticeMinutes} phút, tối đa 12 giờ một lần. Đăng nhập, xem sơ đồ phòng, danh sách khách đang ở vẫn dùng được.</p>
      {note}
    </div>
  );
}

/** Nút cho một lịch: kết thúc sớm (đang bảo trì), gia hạn (sắp / đang), huỷ (chưa bắt đầu) */
export function WindowActions({ id, phase, label }: { id: string; phase: string; label: string }) {
  const ask = useConfirm();
  const { busy, go, note } = useRun();
  const [ext, setExt] = useState(30);
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <span className="flex flex-wrap items-center justify-end gap-2">
        {(phase === 'ACTIVE' || phase === 'COUNTDOWN') && (
          <span className="flex items-center gap-1">
            <select aria-label="Gia hạn thêm" className={cn(ui.input, ui.small, 'w-28')} value={ext} onChange={(e) => setExt(Number(e.target.value))}>{[15, 30, 60, 120].map((m) => <option key={m} value={m}>+{durLabel(m)}</option>)}</select>
            <button className={cn(ui.ghost, ui.small)} disabled={busy} onClick={() => go(() => extendMaintenance(id, ext), `Đã gia hạn ${durLabel(ext)}`)}>Gia hạn</button>
          </span>
        )}
        {phase === 'ACTIVE' && (
          <button className={cn(ui.primary, ui.small)} disabled={busy} onClick={async () => { if (await ask({ action: 'sys.maintenance_end', subject: label })) go(() => endMaintenance(id), 'Đã kết thúc bảo trì, mở lại thao tác ghi'); }}>Kết thúc bảo trì</button>
        )}
        {(phase === 'SCHEDULED' || phase === 'COUNTDOWN') && (
          <button className="text-xs text-destructive underline disabled:opacity-50" disabled={busy} onClick={async () => { const r = await ask({ action: 'sys.maintenance_cancel', subject: label }); if (r?.reason) go(() => cancelMaintenance(id, r.reason!), 'Đã huỷ lịch'); }}>Huỷ lịch</button>
        )}
      </span>
      {note}
    </span>
  );
}
