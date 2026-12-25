'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { ANNOUNCE_DEPARTMENTS, ANNOUNCE_DEPT_LABEL, SPEAKER_AREA_LABEL, type AnnounceDepartment, type SpeakerArea } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { pairSpeaker, revokeSpeaker, testSpeaker, updateSpeaker } from '../actions';
import type { SpeakerRow } from '../types';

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

function DeptPicker({ value, onChange }: { value: AnnounceDepartment[]; onChange: (v: AnnounceDepartment[]) => void }) {
  const toggle = (d: AnnounceDepartment) => {
    if (d === 'ALL') return onChange(value.includes('ALL') ? [] : ['ALL']);
    const rest = value.filter((x) => x !== 'ALL');
    onChange(rest.includes(d) ? rest.filter((x) => x !== d) : [...rest, d]);
  };
  return (
    <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
      <legend className="mb-1">Đọc thông báo của</legend>
      {ANNOUNCE_DEPARTMENTS.map((d) => (
        <label key={d} className="flex items-center gap-2">
          <input type="checkbox" className="size-5" checked={value.includes(d)} onChange={() => toggle(d)} />
          {d === 'ALL' ? 'Mọi bộ phận' : ANNOUNCE_DEPT_LABEL[d]}
        </label>
      ))}
    </fieldset>
  );
}

function AreaPicker({ value, onChange, name }: { value: SpeakerArea; onChange: (v: SpeakerArea) => void; name: string }) {
  return (
    <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
      <legend className="mb-1">Đặt ở</legend>
      {(['STAFF', 'GUEST'] as const).map((a) => (
        <label key={a} className="flex items-center gap-2">
          <input type="radio" name={name} className="size-5" checked={value === a} onChange={() => onChange(a)} />
          {SPEAKER_AREA_LABEL[a]}
        </label>
      ))}
    </fieldset>
  );
}

export function PairForm({ pid }: { pid: string }) {
  const { busy, go, node } = useRun();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [area, setArea] = useState<SpeakerArea>('STAFF');
  const [depts, setDepts] = useState<AnnounceDepartment[]>([]);
  const digits = code.replace(/\D/g, '');
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <label>Mã trên màn hình loa
          <input className={cn(ui.input, 'mt-1 font-mono tracking-widest')} inputMode="numeric" autoComplete="off" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} placeholder="482 913" />
        </label>
        <label>Tên loa
          <input className={cn(ui.input, 'mt-1')} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Loa bếp nhà hàng" />
        </label>
      </div>
      <AreaPicker value={area} onChange={setArea} name="new-area" />
      {area === 'GUEST' && <p className="text-xs text-muted-foreground">Loa khu khách chỉ đọc thông báo người gửi chọn “Phát cả loa khu khách”; không đọc việc tự động, tên khách hay số tiền.</p>}
      <DeptPicker value={depts} onChange={setDepts} />
      <GuardButton
        className={ui.primary}
        disabled={busy} missing={[!name.trim() && 'tên']} blocked={(digits.length !== 6 && 'Nhập đủ mã 6 số.') || (!depts.length && 'Chưa chọn mục nào.')}
        onClick={() => go(() => pairSpeaker(pid, { code: digits, name, area, departments: depts }), (r: { data?: { name: string } }) => `Đã ghép ${r.data?.name ?? 'loa'}. Trên máy loa bấm “Bắt đầu phát” một lần.`, () => { setCode(''); setName(''); setDepts([]); })}
      >
        Thêm loa
      </GuardButton>
      {node}
    </div>
  );
}

export function SpeakerEditor({ pid, s }: { pid: string; s: SpeakerRow }) {
  const { busy, go, node } = useRun();
  const confirm = useConfirm();
  const [name, setName] = useState(s.name);
  const [area, setArea] = useState<SpeakerArea>(s.area);
  const [depts, setDepts] = useState<AnnounceDepartment[]>(s.departments as AnnounceDepartment[]);
  const dirty = name.trim() !== s.name || area !== s.area || depts.slice().sort().join() !== s.departments.slice().sort().join();
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-primary">Sửa, phát thử, thu hồi</summary>
      <div className="mt-3 space-y-3">
        <label className="block">Tên loa<input className={cn(ui.input, 'mt-1')} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <AreaPicker value={area} onChange={setArea} name={`area-${s.id}`} />
        <DeptPicker value={depts} onChange={setDepts} />
        <div className="flex flex-wrap gap-2">
          <GuardButton className={ui.primary} disabled={busy} missing={[!name.trim() && 'tên']} blocked={(!dirty && 'Chưa có thay đổi nào để lưu.') || (!depts.length && 'Chưa chọn mục nào.')} onClick={() => go(() => updateSpeaker(pid, s.id, { name, area, departments: depts }), 'Đã lưu; máy loa nhận cấu hình mới ngay')}>Lưu</GuardButton>
          <button className={ui.ghost} disabled={busy} onClick={() => go(() => testSpeaker(pid, s.id), (r: { data?: { online: boolean } }) => (r.data?.online ? 'Đã gửi câu thử tới loa' : 'Đã gửi, nhưng loa đang mất kết nối: kiểm tra máy loa'))}>Phát thử</button>
          <button
            className={ui.danger}
            disabled={busy}
            onClick={async () => {
              const ok = await confirm({ action: 'sys.speaker_revoke', subject: s.name, details: ['Máy loa ngừng nhận thông báo ngay và quay về màn hình ghép mã.', 'Muốn dùng lại thì ghép mã mới.'], confirmLabel: 'Thu hồi' });
              if (ok) go(() => revokeSpeaker(pid, s.id), 'Đã thu hồi');
            }}
          >
            Thu hồi
          </button>
        </div>
        {node}
      </div>
    </details>
  );
}
