'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { RECALL_CLASS_LABEL, RECALL_CLASSES, RECALL_LINE_STATUS_LABEL, RECALL_LINE_STATUSES, TREATMENT_SHIFT_LABEL, TREATMENT_SHIFTS, treatmentIssues, type RecallClass, type RecallLineStatus, type TreatmentShift } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addTreatmentLog, closeRecall, recallBatch, updateRecallLine } from './actions';
import type { RecallLine, TreatmentLimits } from './types';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok }); if (!r.error) after?.(); });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}
const digits = (s: string) => s.replace(/\D/g, '');
const decimal = (s: string) => s.replace(/[^\d.]/g, '');

/** Phase 158: nhật ký xử lý nước theo ca (RO, UV, ozone dư); chỉ số vượt ngưỡng hiện ngay khi nhập */
export function TreatmentLogForm({ pid, today, limits, operator }: { pid: string; today: string; limits: TreatmentLimits; operator: string }) {
  const { busy, go, node } = useRun();
  const [logDate, setLogDate] = useState(today);
  const [shift, setShift] = useState<TreatmentShift>('MORNING');
  const [op, setOp] = useState(operator);
  const [feed, setFeed] = useState('');
  const [perm, setPerm] = useState('');
  const [pressure, setPressure] = useState('');
  const [uvOk, setUvOk] = useState(true);
  const [lamp, setLamp] = useState('');
  const [ozone, setOzone] = useState('');
  const [note, setNote] = useState('');
  const filled = feed !== '' && perm !== '' && ozone !== '' && op.trim().length >= 2;
  const issues = filled ? treatmentIssues({ roFeedTds: Number(feed), roPermeateTds: Number(perm), uvOk, uvLampHours: lamp === '' ? null : Number(lamp), ozonePpm: Number(ozone) }, limits) : [];
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Ngày<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={logDate} max={today} onChange={(e) => setLogDate(e.target.value)} /></div></label>
        <label className="block">Ca<select className={cn(ui.input, 'mt-1 block w-28')} value={shift} onChange={(e) => setShift(e.target.value as TreatmentShift)}>{TREATMENT_SHIFTS.map((s) => <option key={s} value={s}>{TREATMENT_SHIFT_LABEL[s]}</option>)}</select></label>
        <label className="block">Người vận hành<input className={cn(ui.input, 'mt-1 block w-40')} value={op} onChange={(e) => setOp(e.target.value)} maxLength={80} /></label>
        <label className="block">TDS nước cấp (ppm)<input className={cn(ui.input, 'mt-1 block w-24')} inputMode="numeric" value={feed} onChange={(e) => setFeed(digits(e.target.value))} /></label>
        <label className="block">TDS sau RO (ppm)<input className={cn(ui.input, 'mt-1 block w-24')} inputMode="numeric" value={perm} onChange={(e) => setPerm(digits(e.target.value))} /></label>
        <label className="block">Áp RO (bar)<input className={cn(ui.input, 'mt-1 block w-20')} inputMode="decimal" value={pressure} onChange={(e) => setPressure(decimal(e.target.value))} /></label>
        <label className="block">Giờ đèn UV<input className={cn(ui.input, 'mt-1 block w-24')} inputMode="numeric" value={lamp} onChange={(e) => setLamp(digits(e.target.value))} /></label>
        <label className="block">Ozone dư (mg/L)<input className={cn(ui.input, 'mt-1 block w-20')} inputMode="decimal" value={ozone} onChange={(e) => setOzone(decimal(e.target.value))} /></label>
        <label className="flex items-center gap-1 pb-2"><input type="checkbox" checked={uvOk} onChange={(e) => setUvOk(e.target.checked)} />Đèn UV sáng bình thường</label>
      </div>
      <input className={cn(ui.input, 'w-full')} placeholder="Ghi chú (thay lõi lọc, xả rửa màng…)" aria-label="Ghi chú (thay lõi lọc, xả rửa màng…)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      {issues.length > 0 && <p className="text-xs text-destructive">Chưa đạt: {issues.join('; ')}. Ca này vẫn được ghi nhưng không dùng để kết luận lô đạt.</p>}
      <div className="flex items-center gap-3">
        <GuardButton className={ui.primary} disabled={busy} missing={[!filled]} onClick={() => go(() => addTreatmentLog(pid, { logDate, shift, operator: op.trim(), roFeedTds: Number(feed), roPermeateTds: Number(perm), roPressureBar: pressure || undefined, uvOk, uvLampHours: lamp === '' ? undefined : Number(lamp), ozonePpm: ozone, note: note.trim() || undefined }), 'Đã ghi nhật ký ca', () => { setFeed(''); setPerm(''); setPressure(''); setOzone(''); setNote(''); })}>Ghi nhật ký</GuardButton>
        <span className="text-xs text-muted-foreground">Ngưỡng: TDS sau RO ≤ {limits.roPermeateTdsMax} ppm, khử ≥ {limits.roRejectionMinPct}%, ozone {limits.ozoneMin}–{limits.ozoneMax} mg/L, đèn UV ≤ {limits.uvLampHoursMax.toLocaleString('vi-VN')} giờ</span>
      </div>
      {node}
    </div>
  );
}

/** Thu hồi một lần bấm: khoá số còn lại, lập danh sách nơi nhận, báo các cơ sở đã nhận */
export function RecallButton({ pid, batchId, batchNo, remaining, recipients }: { pid: string; batchId: string; batchNo: string; remaining: number; recipients: number }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [cls, setCls] = useState<RecallClass>('CLASS_II');
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <select className={cn(ui.input, 'w-auto')} value={cls} onChange={(e) => setCls(e.target.value as RecallClass)} aria-label="Mức thu hồi">{RECALL_CLASSES.map((c) => <option key={c} value={c}>{RECALL_CLASS_LABEL[c]}</option>)}</select>
        <button className={ui.danger} disabled={busy} onClick={async () => {
          const c = await ask({ action: 'iv.recall_execute', subject: `Lô ${batchNo}`, details: [RECALL_CLASS_LABEL[cls], `Khoá ${remaining} đơn vị còn ở xưởng, không giao thêm`, `Báo ${recipients} nơi đã nhận ngừng dùng và để riêng`], confirmLabel: 'Thu hồi lô' });
          if (!c?.reason) return;
          go(() => recallBatch(pid, batchId, { recallClass: cls, reason: c.reason! }), 'Đã thu hồi, các nơi nhận đã được báo');
        }}>Thu hồi lô này</button>
      </div>
      {node}
    </div>
  );
}

/** Ghi kết quả thu hồi từng nơi nhận (xưởng hoặc quản lý cơ sở nhận) */
export function RecallLineForm({ line }: { line: RecallLine }) {
  const { busy, go, node } = useRun();
  const [status, setStatus] = useState<RecallLineStatus>(line.status as RecallLineStatus);
  const [qty, setQty] = useState(String(line.retrievedQty || ''));
  const [note, setNote] = useState('');
  const needNote = status === 'CONSUMED' || status === 'DESTROYED';
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <select className={cn(ui.input, 'h-8 w-36 text-xs')} value={status} onChange={(e) => setStatus(e.target.value as RecallLineStatus)} aria-label="Kết quả">{RECALL_LINE_STATUSES.map((s) => <option key={s} value={s}>{RECALL_LINE_STATUS_LABEL[s]}</option>)}</select>
        <input className={cn(ui.input, 'h-8 w-20 text-xs')} inputMode="numeric" placeholder="Thu về" value={qty} onChange={(e) => setQty(digits(e.target.value))} aria-label="Số đã thu về" />
        <input className={cn(ui.input, 'h-8 w-48 text-xs')} placeholder={needNote ? 'Cách xác nhận (bắt buộc)' : 'Ghi chú'} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        <button className={ui.small} disabled={busy || (needNote && !note.trim())} onClick={() => go(() => updateRecallLine(line.id, { status, retrievedQty: qty === '' ? undefined : Number(qty), note: note.trim() || undefined }), 'Đã ghi')}>Ghi</button>
      </div>
      {node}
    </div>
  );
}

export function CloseRecall({ pid, id, recallNo }: { pid: string; id: string; recallNo: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [note, setNote] = useState('');
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(ui.input, 'w-72')} placeholder="Kết luận đợt thu hồi (nguyên nhân, xử lý)" aria-label="Kết luận đợt thu hồi (nguyên nhân, xử lý)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={async () => {
          if (!(await ask({ action: 'iv.recall_close', subject: recallNo, details: ['Sau khi đóng không sửa được kết quả từng nơi nhận'] }))) return;
          go(() => closeRecall(pid, id, note.trim()), 'Đã đóng đợt thu hồi');
        }}>Đóng đợt thu hồi</GuardButton>
      </div>
      {node}
    </div>
  );
}
