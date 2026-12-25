'use client';
import { useState, useTransition } from 'react';
import { Volume2 } from 'lucide-react';
import { ANNOUNCE_DEPARTMENTS, ANNOUNCE_DEPT_LABEL, ANNOUNCE_MAX_CHARS, containsAmount, speakerTarget, type AnnounceDepartment } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { cancelAnnouncement, sendAnnouncement, setVoiceRule } from './actions';
import type { SpeakerRow } from './types';
import { TimeInput } from '@/components/pms/time-input';
import { GuardButton } from '@/components/pms/guard-button';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = <T extends Res>(fn: () => Promise<T>, ok: string | ((r: T) => string), after?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(r.error ? { err: r.error } : { ok: typeof ok === 'string' ? ok : ok(r) });
      if (!r.error) after?.();
    });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}

/** Đọc thử câu trên chính máy đang soạn (giọng tiếng Việt của máy này) */
function previewSpeak(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  const synth = window.speechSynthesis;
  const vi = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith('vi') && v.localService);
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'vi-VN';
  if (vi) u.voice = vi;
  synth.cancel();
  synth.speak(u);
}

const vnIso = (date: string, time: string) => `${date}T${time}:00+07:00`;

export function ComposeForm({ pid, speakers, today }: { pid: string; speakers: SpeakerRow[]; today: string }) {
  const { busy, go, node } = useRun();
  const [department, setDepartment] = useState<AnnounceDepartment>('ALL');
  const [text, setText] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [guest, setGuest] = useState(false);
  const [repeat, setRepeat] = useState(1);
  const [later, setLater] = useState(false);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('');

  const targets = speakers.filter((s) => speakerTarget(s, { department, publicText: guest ? 'x' : null }));
  const online = targets.filter((s) => s.online);
  const money = guest && containsAmount(text);
  const canSend = text.trim().length > 0 && !money && (!later || (date && /^\d{2}:\d{2}$/.test(time)));

  return (
    <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="block">Phát tới
          <select className={cn(ui.input, 'mt-1')} value={department} onChange={(e) => setDepartment(e.target.value as AnnounceDepartment)}>
            {ANNOUNCE_DEPARTMENTS.map((d) => <option key={d} value={d}>{ANNOUNCE_DEPT_LABEL[d]}</option>)}
          </select>
        </label>
        <label className="block">Đọc
          <select className={cn(ui.input, 'mt-1 block sm:w-36')} value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>
            <option value={1}>1 lần</option><option value={2}>2 lần</option><option value={3}>3 lần</option>
          </select>
        </label>
      </div>
      <label className="block">Nội dung đọc ra loa
        <textarea className={cn(ui.input, 'mt-1 min-h-24 py-2')} maxLength={ANNOUNCE_MAX_CHARS} value={text} onChange={(e) => setText(e.target.value)} placeholder="Mời chị Lan buồng phòng xuống quầy lễ tân" />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{text.length}/{ANNOUNCE_MAX_CHARS} ký tự. Viết số phòng, giờ bằng số; ngày nên viết “ngày 15 tháng 12”.</span>
        <button type="button" className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline" onClick={() => previewSpeak(text)}><Volume2 className="size-4" aria-hidden /> Nghe thử trên máy này</button>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Khẩn (chuông khác, màn hình đỏ)</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={guest} onChange={(e) => setGuest(e.target.checked)} /> Phát cả loa khu khách (sảnh, nhà hàng)</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={later} onChange={(e) => setLater(e.target.checked)} /> Hẹn giờ</label>
      </div>
      {guest && <p className={cn('text-xs', money ? 'text-destructive' : 'text-muted-foreground')}>{money ? 'Câu có số tiền: loa khu khách không đọc số tiền. Bỏ số tiền hoặc bỏ chọn khu khách.' : 'Khách nghe được câu này: không ghi tên khách, số tiền, việc nội bộ.'}</p>}
      {later && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">Ngày<DateInput className={cn(ui.input, 'mt-1 block w-40')} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="block">Giờ<TimeInput className={cn(ui.input, 'mt-1 block w-32')} value={time} onChange={(e) => setTime(e.target.value)} /></label>
          <span className="pb-3 text-xs text-muted-foreground">Giờ Việt Nam, trong 7 ngày tới</span>
        </div>
      )}
      <p className={cn('text-xs', targets.length ? 'text-muted-foreground' : 'text-warning')}>
        {targets.length
          ? `Sẽ phát ở ${targets.length} loa (${online.length} đang nối): ${targets.map((s) => s.name).join(', ')}.`
          : 'Chưa có loa nào nhận thông báo của bộ phận này. Thêm loa ở mục Máy loa.'}
      </p>
      <GuardButton
        className={urgent ? ui.danger : ui.primary}
        disabled={busy}
        missing={[!text.trim() && 'nội dung thông báo', later && !(date && /^\d{2}:\d{2}$/.test(time)) && 'ngày và giờ phát']}
        blocked={money ? 'Nội dung có số tiền: không phát số tiền ra loa. Sửa lại nội dung rồi phát.' : false}
        onClick={() =>
          go(
            () => sendAnnouncement(pid, { department, text, urgent, toGuestArea: guest, repeatCount: repeat, ...(later ? { scheduledAt: vnIso(date, time) } : {}) }),
            (r: { data?: { status: string; targets: number } }) => (r.data?.status === 'SCHEDULED' ? 'Đã hẹn giờ phát' : `Đã phát tới ${r.data?.targets ?? 0} loa`),
            () => { setText(''); setUrgent(false); setRepeat(1); setLater(false); setTime(''); },
          )
        }
      >
        {later ? 'Hẹn giờ phát' : urgent ? 'Phát khẩn ngay' : 'Phát ngay'}
      </GuardButton>
      {node}
    </div>
  );
}

export function CancelButton({ pid, id }: { pid: string; id: string }) {
  const { busy, go, node } = useRun();
  const confirm = useConfirm();
  return (
    <span className="inline-flex flex-col">
      <button
        className={ui.small}
        disabled={busy}
        onClick={async () => {
          const r = await confirm({ action: 'sys.announce_cancel', details: ['Thông báo sẽ không được phát. Nhật ký vẫn giữ lại.'], confirmLabel: 'Huỷ thông báo', danger: true });
          if (r) go(() => cancelAnnouncement(pid, id), 'Đã huỷ');
        }}
      >
        Huỷ hẹn
      </button>
      {node}
    </span>
  );
}

export function RuleToggle({ pid, type, enabled, canEdit }: { pid: string; type: string; enabled: boolean; canEdit: boolean }) {
  const { busy, go, node } = useRun();
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        disabled={!canEdit || busy}
        onClick={() => go(() => setVoiceRule(pid, type, !enabled), enabled ? 'Đã tắt' : 'Đã bật')}
        className={cn('inline-flex h-9 min-w-20 items-center justify-center rounded-full border px-3 text-sm font-medium disabled:opacity-60', enabled ? 'border-primary/40 bg-primary/10 text-primary' : 'text-muted-foreground')}
      >
        {enabled ? 'Đang bật' : 'Đang tắt'}
      </button>
      {node}
    </span>
  );
}
