'use client';
import { fmtDate } from '@lc/shared';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Mail, Pause, Play, Send, Trash2 } from 'lucide-react';
import type { ReportDef, ReportFrequency, ReportPeriod, ReportSchedule } from '@/lib/api';
import { useToast } from '@/components/pms/feedback';
import { EmptyState } from '@/components/pms/layout';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { createSchedule, deleteSchedule, sendSchedule, updateSchedule } from '../actions';

const WEEKDAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const PERIODS: { v: ReportPeriod; l: string }[] = [
  { v: 'PREV_DAY', l: 'Hôm qua' },
  { v: 'LAST_7_DAYS', l: '7 ngày đến hôm qua' },
  { v: 'MONTH_TO_DATE', l: 'Đầu tháng đến hôm qua' },
  { v: 'PREV_MONTH', l: 'Cả tháng trước' },
  { v: 'NEXT_30_DAYS', l: 'Hôm nay đến 30 ngày tới' },
];
const when = (s: Pick<ReportSchedule, 'frequency' | 'weekday' | 'monthDay' | 'hour'>) =>
  s.frequency === 'WEEKLY' ? `${WEEKDAYS[(s.weekday ?? 1) - 1]} hằng tuần, ${s.hour} giờ`
  : s.frequency === 'MONTHLY' ? `${s.monthDay === 31 ? 'Ngày cuối' : `Ngày ${s.monthDay}`} hằng tháng, ${s.hour} giờ`
  : `Hằng ngày, ${s.hour} giờ`;
const dmy = (s: string | null | undefined) => fmtDate(s);

export function ScheduleList({ items, names, emptyAction }: { items: ReportSchedule[]; names: Record<string, string>; /** Nút đặt lịch đầu tiên, hiện trong khung trống */ emptyAction?: React.ReactNode }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const run = async (id: string, fn: () => Promise<{ error?: string; data?: unknown }>, ok: string) => {
    setBusy(id);
    const r = await fn();
    setBusy(null);
    const d = r.data as { ok?: boolean; error?: string } | undefined;
    if (r.error || d?.ok === false) toast.error(r.error ?? d?.error ?? 'Không thực hiện được');
    else toast.success(ok);
    router.refresh();
  };
  if (!items.length) return <EmptyState title="Chưa có lịch gửi nào" description="Đặt lịch để báo cáo tự về email mỗi ngày, mỗi tuần hoặc mỗi tháng, kèm file Excel." action={emptyAction} />;
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {items.map((s) => (
        <li key={s.id} className={cn('space-y-2 rounded-2xl border bg-card p-4', !s.isActive && 'opacity-70')}>
          <div className="flex items-start gap-3">
            <Mail className="mt-1 size-5 shrink-0 text-primary" aria-hidden />
            <div className="min-w-0 flex-1">
              <h3 className="font-medium">{s.title}</h3>
              <p className="text-sm text-muted-foreground">{s.propertyId ? names[s.propertyId] ?? s.propertyId : 'Toàn công ty'} · {s.periodLabel}</p>
              <p className="text-sm">{when(s)} → <span className="break-all">{s.email}</span></p>
              <p className="text-xs text-muted-foreground">
                {!s.isActive ? 'Đang tạm dừng' : s.lastSentOn ? `Gửi gần nhất ${dmy(s.lastSentOn)}` : 'Chưa gửi lần nào'}
              </p>
              {s.lastError && <p className="text-sm text-destructive">Lỗi lần gần nhất: {s.lastError}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ui.small} disabled={busy === s.id} onClick={() => run(s.id, () => sendSchedule(s.id), `Đã gửi thử báo cáo "${s.title}" qua email`)}><Send className="size-4" aria-hidden />Gửi thử ngay</button>
            <button type="button" className={ui.small} disabled={busy === s.id} onClick={() => run(s.id, () => updateSchedule(s.id, { isActive: !s.isActive }), `Đã ${s.isActive ? 'tạm dừng' : 'bật lại'} lịch gửi báo cáo "${s.title}"`)}>
              {s.isActive ? <><Pause className="size-4" aria-hidden />Tạm dừng</> : <><Play className="size-4" aria-hidden />Bật lại</>}
            </button>
            <button type="button" className={cn(ui.small, 'text-destructive')} disabled={busy === s.id} onClick={() => run(s.id, () => deleteSchedule(s.id), `Đã xoá lịch gửi báo cáo "${s.title}"`)}><Trash2 className="size-4" aria-hidden />Xoá</button>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ScheduleForm({ defs, props, initialKey, initialProperty }: { defs: ReportDef[]; props: { id: string; name: string }[]; initialKey?: string; initialProperty?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [key, setKey] = React.useState(initialKey && defs.some((d) => d.key === initialKey) ? initialKey : defs[0]?.key ?? '');
  const def = defs.find((d) => d.key === key);
  const [propertyId, setProperty] = React.useState(initialProperty ?? '');
  const [frequency, setFrequency] = React.useState<ReportFrequency>('DAILY');
  const [weekday, setWeekday] = React.useState(1);
  const [monthDay, setMonthDay] = React.useState(1);
  const [hour, setHour] = React.useState(7);
  const [period, setPeriod] = React.useState<ReportPeriod>(def?.key === 'forecast' ? 'NEXT_30_DAYS' : 'PREV_DAY');
  const [email, setEmail] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const pid = def?.needsProperty ? propertyId || props[0]?.id || '' : propertyId;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const r = await createSchedule({ reportKey: key, propertyId: pid || null, frequency, weekday: frequency === 'WEEKLY' ? weekday : null, monthDay: frequency === 'MONTHLY' ? monthDay : null, hour, period, email });
    setBusy(false);
    if (r.error) { setError(r.error); return; }
    toast.success(`Đã đặt lịch gửi báo cáo "${def?.title ?? key}"`);
    setEmail('');
    router.refresh();
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm text-muted-foreground">Báo cáo
          <select className={ui.input} value={key} onChange={(e) => { setKey(e.target.value); setPeriod(e.target.value === 'forecast' ? 'NEXT_30_DAYS' : 'PREV_DAY'); }}>
            {defs.map((d) => <option key={d.key} value={d.key}>{d.group} · {d.title}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-muted-foreground">Cơ sở
          <select className={ui.input} value={pid} onChange={(e) => setProperty(e.target.value)}>
            {!def?.needsProperty && <option value="">Toàn công ty</option>}
            {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-muted-foreground">Số liệu
          <select className={ui.input} value={period} onChange={(e) => setPeriod(e.target.value as ReportPeriod)}>
            {PERIODS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-muted-foreground">Giờ gửi
          <select className={cn(ui.input, 'tabular-nums')} value={hour} onChange={(e) => setHour(Number(e.target.value))}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select>
        </label>
        {/* Ngăn bên chia hai cột, mỗi cột khoảng 260px: ba lựa chọn lặp lại cần cả hai cột mới đủ một dòng */}
        <fieldset className="flex flex-col gap-1 text-sm text-muted-foreground sm:col-span-2">
          <legend className="mb-1">Lặp lại</legend>
          <div className="flex rounded-xl bg-secondary p-1" role="radiogroup">
            {(['DAILY', 'WEEKLY', 'MONTHLY'] as const).map((f) => (
              <button key={f} type="button" role="radio" aria-checked={frequency === f} onClick={() => setFrequency(f)}
                className={cn('h-11 flex-1 rounded-lg text-sm', frequency === f ? 'bg-card font-medium text-foreground shadow-sm ring-1 ring-border' : 'text-muted-foreground')}>
                {f === 'DAILY' ? 'Hằng ngày' : f === 'WEEKLY' ? 'Hằng tuần' : 'Hằng tháng'}
              </button>
            ))}
          </div>
        </fieldset>
        {frequency === 'WEEKLY' && (
          <label className="flex flex-col gap-1 text-sm text-muted-foreground">Vào
            <select className={ui.input} value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>{WEEKDAYS.map((w, i) => <option key={w} value={i + 1}>{w}</option>)}</select>
          </label>
        )}
        {frequency === 'MONTHLY' && (
          <label className="flex flex-col gap-1 text-sm text-muted-foreground">Vào ngày
            <select className={ui.input} value={monthDay} onChange={(e) => setMonthDay(Number(e.target.value))}>
              {Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>Ngày {i + 1}</option>)}
              <option value={31}>Ngày cuối tháng</option>
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm text-muted-foreground sm:col-span-2">Email nhận (tối đa 5, cách nhau dấu phẩy)
          <input name="email" type="text" inputMode="email" autoComplete="email" required className={ui.input} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="gm@lecollection.vn" />
        </label>
      </div>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <div className="flex justify-end">
        <button className={ui.primary} disabled={busy || !key}>{busy ? 'Đang lưu…' : 'Đặt lịch gửi'}</button>
      </div>
    </form>
  );
}
