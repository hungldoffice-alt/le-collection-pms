'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { ackStatutoryAlert, changeObligationDue, completeObligation, obligationNotApplicable, runStatutory, saveStatutoryProfile } from './actions';

function useRun() {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string }>, ok?: () => void) => start(async () => { const r = await fn(); setErr(r.error); if (!r.error) ok?.(); });
  return { err, busy, go };
}

type Profile = { vatPeriod: string; pitPeriod: string; fctEnabled: boolean; siEnabled: boolean; fiscalYearEndMonth: number; citRateBp?: number | null };

export function ProfileForm({ entityKey, profile }: { entityKey: string; profile: Profile }) {
  const [v, setV] = useState(profile);
  const { err, busy, go } = useRun();
  const period = (k: 'vatPeriod' | 'pitPeriod', label: string) => (
    <label className="block text-xs">{label}
      <select className={cn(ui.input, 'w-36')} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })}>
        <option value="MONTHLY">Theo tháng</option>
        <option value="QUARTERLY">Theo quý</option>
      </select>
    </label>
  );
  return (
    <div className="flex flex-wrap items-end gap-3">
      {period('vatPeriod', 'Khai thuế GTGT')}
      {period('pitPeriod', 'Khai thuế TNCN khấu trừ')}
      <label className="block text-xs">Năm tài chính kết thúc
        <select className={cn(ui.input, 'w-32')} value={v.fiscalYearEndMonth} onChange={(e) => setV({ ...v, fiscalYearEndMonth: Number(e.target.value) })}>
          {[12, 3, 6, 9].map((m) => <option key={m} value={m}>Tháng {m}</option>)}
        </select>
      </label>
      <label className="block text-xs">Thuế suất TNDN
        <select className={cn(ui.input, 'w-44')} value={v.citRateBp ?? ''} onChange={(e) => setV({ ...v, citRateBp: e.target.value === '' ? null : Number(e.target.value) })}>
          <option value="">Tự theo doanh thu năm trước</option>
          {[2000, 1700, 1500, 1000].map((bp) => <option key={bp} value={bp}>{bp / 100}%</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.fctEnabled} onChange={(e) => setV({ ...v, fctEnabled: e.target.checked })} />Có thuế nhà thầu nước ngoài</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.siEnabled} onChange={(e) => setV({ ...v, siEnabled: e.target.checked })} />Có đóng BHXH</label>
      <button className={ui.small} disabled={busy} onClick={() => go(() => saveStatutoryProfile(entityKey, { ...v, citRateBp: v.citRateBp ?? null }))}>Lưu hồ sơ kê khai</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </div>
  );
}

export function RunButton() {
  const { err, busy, go } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.ghost} disabled={busy} onClick={() => go(() => runStatutory())}>{busy ? 'Đang cập nhật…' : 'Sinh kỳ mới và nhắc hạn ngay'}</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

export function ObligationActions({ id, dueDate }: { id: string; dueDate: string }) {
  const [mode, setMode] = useState<'' | 'done' | 'na' | 'due'>('');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [due, setDue] = useState(dueDate);
  const { err, busy, go } = useRun();
  if (!mode)
    return (
      <div className="flex flex-wrap gap-1">
        <button className={ui.small} onClick={() => setMode('done')}>Đã nộp</button>
        <button className={ui.small} onClick={() => setMode('na')}>Không phát sinh</button>
        <button className={ui.small} onClick={() => setMode('due')}>Đổi hạn</button>
      </div>
    );
  const close = () => { setMode(''); setRef(''); setNote(''); };
  return (
    <div className="space-y-1 text-xs">
      {mode === 'done' && (
        <>
          <input className={cn(ui.input, 'w-56')} placeholder="Số biên nhận, mã giao dịch nộp" aria-label="Số biên nhận" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} />
          <input className={cn(ui.input, 'w-56')} placeholder="Ghi chú (tuỳ chọn)" aria-label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          <GuardButton className={ui.small} disabled={busy} missing={[ref.trim().length < 4 && 'số tham chiếu (ít nhất 4 ký tự)']} onClick={() => go(() => completeObligation(id, ref.trim(), note), close)}>Lưu hoàn tất</GuardButton>
        </>
      )}
      {mode === 'na' && (
        <>
          <input className={cn(ui.input, 'w-56')} placeholder="Lý do không phát sinh" aria-label="Lý do" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 10 && 'ghi chú (ít nhất 10 ký tự)']} onClick={() => go(() => obligationNotApplicable(id, note.trim()), close)}>Lưu</GuardButton>
        </>
      )}
      {mode === 'due' && (
        <>
          <DateInput className={cn(ui.input, 'w-36')} value={due} onChange={(e) => setDue(e.target.value)} aria-label="Hạn mới" />
          <input className={cn(ui.input, 'w-56')} placeholder="Lý do (văn bản gia hạn, nghỉ bù)" aria-label="Lý do đổi hạn" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          <GuardButton className={ui.small} disabled={busy} missing={[!due && 'hạn']} onClick={() => go(() => changeObligationDue(id, due, note.trim()), close)}>Lưu hạn mới</GuardButton>
        </>
      )}
      <button className={ui.small} onClick={close}>Bỏ</button>
      {err && <p className="text-destructive">{err}</p>}
    </div>
  );
}

export function AckAlert({ id }: { id: string }) {
  const { err, busy, go } = useRun();
  return (
    <>
      <button className={ui.small} disabled={busy} onClick={() => go(() => ackStatutoryAlert(id))}>Đã nắm</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </>
  );
}
