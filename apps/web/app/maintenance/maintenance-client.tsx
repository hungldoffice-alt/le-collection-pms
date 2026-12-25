'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { EQUIPMENT_LABEL, EQUIPMENT_TYPES, fmtDate, fmtDateTime, type EquipmentType } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { NumInput } from '@/components/ui/num-input';
import { ui } from '@/lib/ui';
import { assetCoverage, cancelWorkOrder, completeWorkOrder, openWorkOrder, scanHealth, setEquipment, startWorkOrder } from './actions';
import type { Coverage, WorkOrderRow } from './types';

export function OpenWorkOrderForm({ pid, assets }: { pid: string; assets: { id: string; code: string; name: string }[] }) {
  const [assetId, setAssetId] = useState('');
  const [kind, setKind] = useState('CORRECTIVE');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [msg, setMsg] = useState('');
  const [cov, setCov] = useState<Coverage | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <select aria-label="Thiết bị" value={assetId} onChange={(e) => { const id = e.target.value; setAssetId(id); setCov(null); if (id) start(async () => { const r = await assetCoverage(pid, id); if (r.data) setCov(r.data); }); }} className="rounded-md border border-border bg-background px-2 py-1.5">
        <option value="">Không gắn thiết bị</option>
        {assets.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
      </select>
      <select aria-label="Loại công việc" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-md border border-border bg-background px-2 py-1.5">
        <option value="CORRECTIVE">Sửa chữa (hỏng)</option>
        <option value="SCHEDULED_SERVICE">Bảo dưỡng định kỳ</option>
      </select>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Việc cần làm, vd: chiller kêu to, không mát" aria-label="Việc cần làm" className="min-w-64 flex-1 rounded-md border border-border px-2 py-1.5" />
      <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Mô tả thêm" aria-label="Mô tả thêm" className="min-w-48 flex-1 rounded-md border border-border px-2 py-1.5" />
      <GuardButton className={ui.primary} disabled={pending} missing={[title.trim().length < 3 && 'tiêu đề (ít nhất 3 ký tự)']} onClick={() => start(async () => {
        const r = await openWorkOrder(pid, { assetId: assetId || undefined, kind, title: title.trim(), description: description.trim() || undefined });
        setMsg(r.error ?? 'Đã mở phiếu');
        if (!r.error) { setTitle(''); setDescription(''); }
      })}>Mở phiếu</GuardButton>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
    {cov && <CoverageNote c={cov} corrective={kind === 'CORRECTIVE'} />}
    </div>
  );
}

/** Phase 107: thiết bị còn bảo hành thì gọi hãng trước khi tự sửa; phụ tùng sẵn có trong kho */
function CoverageNote({ c, corrective }: { c: Coverage; corrective: boolean }) {
  const w = c.warranty;
  return (
    <div className="rounded-md border border-border bg-muted/40 p-2 text-xs">
      {w.active ? (
        <div className="text-info">
          Còn bảo hành đến {w.expiresAt ? fmtDate(w.expiresAt) : '—'}{w.supplier ? `: ${w.supplier.name}` : ''}{w.supplier?.phone ? `, ${w.supplier.phone}` : ''}{w.contact ? ` (${w.contact})` : ''}.
          {corrective && w.slaHours ? ` Mở phiếu bây giờ thì hãng phải phản hồi trước ${w.respondBy ? fmtDateTime(w.respondBy) : ''} (${w.slaHours} giờ).` : ''} Gọi hãng trước khi tự tháo sửa để không mất bảo hành.
        </div>
      ) : (
        <div className="text-muted-foreground">{w.expiresAt ? `Hết bảo hành từ ${fmtDate(w.expiresAt)}.` : 'Chưa khai báo bảo hành.'}</div>
      )}
      {c.spares.length > 0 && (
        <div className="mt-1">Phụ tùng: {c.spares.map((p) => `${p.item.name} còn ${p.onHand} ${p.item.unit}${p.shortfall ? ` (thiếu ${p.shortfall})` : ''}`).join('; ')}</div>
      )}
    </div>
  );
}

export function WorkOrderActions({ pid, w }: { pid: string; w: WorkOrderRow }) {
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  if (w.status === 'DONE' || w.status === 'CANCELLED') return null;
  const run = (fn: () => Promise<{ error?: string }>, ok: string) => start(async () => { const r = await fn(); setMsg(r.error ?? ok); });
  return (
    <div className="flex flex-wrap items-center gap-1">
      {w.status === 'OPEN' && <button className={ui.small} disabled={pending} onClick={() => run(() => startWorkOrder(pid, w.id), 'Đã nhận việc')}>Nhận việc</button>}
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Kết quả / lý do huỷ" aria-label="Kết quả / lý do huỷ" className="w-44 rounded-md border border-border px-2 py-1 text-xs" />
      <GuardButton className={ui.small} disabled={pending} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => run(() => completeWorkOrder(pid, w.id, note.trim()), 'Đã hoàn tất')}>Hoàn tất</GuardButton>
      <GuardButton className={ui.small} disabled={pending} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => run(() => cancelWorkOrder(pid, w.id, note.trim()), 'Đã huỷ')}>Huỷ</GuardButton>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}

export function ScanButton({ pid }: { pid: string }) {
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <span className="flex items-center gap-2">
      <button className={ui.ghost} disabled={pending} onClick={() => start(async () => { const r = await scanHealth(pid); setMsg(r.error ?? 'Đã quét, phiếu kiểm tra (nếu có) hiện trong danh sách'); })}>Quét ngay</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

/** Đánh dấu tài sản là thiết bị trọng yếu (cần quyền tài sản cố định) */
export function EquipmentForm({ assets }: { assets: { id: string; code: string; name: string }[] }) {
  const [assetId, setAssetId] = useState('');
  const [type, setType] = useState<EquipmentType>('HVAC_CHILLER');
  const [intervalDays, setIntervalDays] = useState(90);
  const [last, setLast] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <select aria-label="Tài sản" value={assetId} onChange={(e) => setAssetId(e.target.value)} className="rounded-md border border-border bg-background px-2 py-1.5">
        <option value="">Chọn tài sản</option>
        {assets.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
      </select>
      <select aria-label="Loại thiết bị" value={type} onChange={(e) => setType(e.target.value as EquipmentType)} className="rounded-md border border-border bg-background px-2 py-1.5">
        {EQUIPMENT_TYPES.map((t) => <option key={t} value={t}>{EQUIPMENT_LABEL[t]}</option>)}
      </select>
      <label className="flex items-center gap-1">Bảo dưỡng mỗi <NumInput type="number" min={1} max={3650} value={intervalDays} onChange={(e) => setIntervalDays(+e.target.value || 90)} className="w-20 rounded-md border border-border px-2 py-1" /> ngày</label>
      <label className="flex items-center gap-1">Bảo dưỡng gần nhất <DateInput value={last} onChange={(e) => setLast(e.target.value)} className="w-32 rounded-md border border-border px-2 py-1" /></label>
      <button className={ui.ghost} disabled={pending || !assetId} onClick={() => start(async () => {
        const r = await setEquipment(assetId, { isCritical: true, equipmentType: type, serviceIntervalDays: intervalDays, lastServicedAt: last || undefined });
        setMsg(r.error ?? 'Đã thêm vào danh sách theo dõi');
      })}>Theo dõi thiết bị này</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}
