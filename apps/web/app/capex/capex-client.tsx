'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { CAPEX_BUDGET_TYPE_LABEL, CAPEX_BUDGET_TYPES, CAPEX_GATE_LABEL, CAPEX_GATES, type CapexBudgetType, type CapexGate } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addMilestone, addSnag, certify, closeSnag, createProject, linkInvoice, releaseRetention, setRooms, setStatus } from './actions';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok }); if (!r.error) after?.(); });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node, setMsg };
}
const digits = (v: string) => v.replace(/\D/g, '');

export function NewProject({ pid, today, suppliers, defaultRetentionBp }: { pid: string; today: string; suppliers: { id: string; name: string }[]; defaultRetentionBp: number }) {
  const { busy, go, node } = useRun();
  const [f, setF] = useState({ code: '', name: '', budget: '', supplierId: '', startDate: today, endDate: today, note: '', budgetType: 'RENOVATION' as CapexBudgetType, retentionBp: String(defaultRetentionBp), defectLiabilityMonths: '12' });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="grid gap-2 sm:grid-cols-3">
        <label>Mã dự án<input className={cn(ui.input, 'mt-1')} value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="CT-2027-01" /></label>
        <label className="sm:col-span-2">Tên dự án<input className={cn(ui.input, 'mt-1')} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Cải tạo phòng tầng 3" /></label>
        <label>Ngân sách (₫)<input className={cn(ui.input, 'mt-1')} inputMode="numeric" value={f.budget} onChange={(e) => set('budget', digits(e.target.value))} /></label>
        <label>Nhà thầu<select className={cn(ui.input, 'mt-1')} value={f.supplierId} onChange={(e) => set('supplierId', e.target.value)}><option value="">Chưa chọn</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="block">Loại ngân sách<select className={cn(ui.input, 'mt-1 block')} value={f.budgetType} onChange={(e) => set('budgetType', e.target.value)}>{CAPEX_BUDGET_TYPES.map((t) => <option key={t} value={t}>{CAPEX_BUDGET_TYPE_LABEL[t]}</option>)}</select></label>
        <label>Bắt đầu<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={f.startDate} onChange={(e) => set('startDate', e.target.value)} /></div></label>
        <label>Kết thúc<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={f.endDate} onChange={(e) => set('endDate', e.target.value)} /></div></label>
        <label className="block">Giữ lại bảo hành<select className={cn(ui.input, 'mt-1 block')} value={f.retentionBp} onChange={(e) => set('retentionBp', e.target.value)}><option value="0">Không giữ lại</option>{[500, 600, 700, 800, 900, 1000].map((b) => <option key={b} value={b}>{b / 100}% mỗi hoá đơn</option>)}</select></label>
        <label>Thời hạn bảo hành (tháng)<input className={cn(ui.input, 'mt-1')} inputMode="numeric" value={f.defectLiabilityMonths} onChange={(e) => set('defectLiabilityMonths', digits(e.target.value).slice(0, 2))} /></label>
      </div>
      {f.budgetType === 'PRE_OPENING' && <p className="text-xs text-muted-foreground">Dự án trước khai trương: mỗi mốc gắn một cổng nghiệm thu (bàn giao mặt bằng, hoàn thiện 50%, chạy thử cơ điện, nghiệm thu hoàn thành), nghiệm thu theo thứ tự. Hoá đơn nhà thầu phải ghi vào 241 / 242 / 211 / 213, không vào chi phí vận hành.</p>}
      <GuardButton className={ui.primary} disabled={busy} missing={[!f.code && 'mã', !f.name && 'tên', !f.budget && 'ngân sách']} onClick={() => go(() => createProject(pid, { ...f, retentionBp: Number(f.retentionBp), defectLiabilityMonths: Number(f.defectLiabilityMonths || 0), supplierId: f.supplierId || undefined, note: f.note || undefined }), 'Đã lập dự án', () => setF({ ...f, code: '', name: '', budget: '' }))}>Lập dự án</GuardButton>
      {node}
    </div>
  );
}

export function MilestoneForm({ pid, id, gated, usedGates }: { pid: string; id: string; gated: boolean; usedGates: string[] }) {
  const { busy, go, node } = useRun();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const free = CAPEX_GATES.filter((g) => !usedGates.includes(g));
  const [gate, setGate] = useState<CapexGate | ''>(gated ? (free[0] ?? '') : '');
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <select className={cn(ui.input, 'w-48')} value={gate} onChange={(e) => { const g = e.target.value as CapexGate | ''; setGate(g); if (g && !name) setName(CAPEX_GATE_LABEL[g]); }} aria-label="Cổng nghiệm thu">
        {!gated && <option value="">Không gắn cổng</option>}
        {free.map((g) => <option key={g} value={g}>{CAPEX_GATE_LABEL[g]}</option>)}
      </select>
      <input className={cn(ui.input, 'w-56')} placeholder="Tên mốc (vd Phá dỡ, đi điện nước)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Tên mốc" />
      <input className={cn(ui.input, 'w-36')} inputMode="numeric" placeholder="Giá trị (₫)" value={amount} onChange={(e) => setAmount(digits(e.target.value))} aria-label="Giá trị mốc" />
      <GuardButton className={ui.small} disabled={busy || (gated && !gate)} missing={[!name && 'tên', !amount && 'số tiền']} onClick={() => go(() => addMilestone(pid, id, { name, amount, gate: gate || undefined }), 'Đã thêm mốc', () => { setName(''); setAmount(''); setGate(''); })}>Thêm mốc</GuardButton>
      {node}
    </div>
  );
}

export function LinkInvoice({ pid, id, mid, invoices }: { pid: string; id: string; mid: string; invoices: { id: string; label: string }[] }) {
  const { busy, go, node } = useRun();
  const [inv, setInv] = useState('');
  if (!invoices.length) return <span className="text-xs text-muted-foreground">Chưa có hoá đơn của nhà thầu để gắn</span>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className={cn(ui.input, 'w-56')} value={inv} onChange={(e) => setInv(e.target.value)} aria-label="Hoá đơn nhà thầu"><option value="">Gắn hoá đơn</option>{invoices.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}</select>
      <button className={ui.small} disabled={busy || !inv} onClick={() => go(() => linkInvoice(pid, id, mid, inv), 'Đã gắn hoá đơn: chờ nghiệm thu mới trả được')}>Gắn</button>
      {node}
    </div>
  );
}

/** Nghiệm thu: tải bản scan biên bản ký hai bên rồi ghi số biên bản, người ký nhà thầu */
export function CertifyForm({ pid, id, mid, label }: { pid: string; id: string; mid: string; label: string }) {
  const { busy, go, node, setMsg } = useRun();
  const ask = useConfirm();
  const [asset, setAsset] = useState<string | null>(null);
  const [no, setNo] = useState('');
  const [signer, setSigner] = useState('');
  const [uploading, setUploading] = useState(false);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch(`/capex/certificate?p=${encodeURIComponent(pid)}&id=${id}&mid=${mid}`, { method: 'POST', body: fd });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) setMsg({ err: b.message ?? 'Tải lên không được' });
      else { setAsset(b.certificateAssetId); setMsg({ ok: 'Đã tải bản scan' }); }
    } finally {
      setUploading(false);
    }
  };
  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <label className={cn(ui.small, 'cursor-pointer')}>{asset ? 'Đổi bản scan' : uploading ? 'Đang tải…' : 'Tải biên bản (PDF / ảnh)'}<input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void upload(e.target.files?.[0])} /></label>
        <input className={cn(ui.input, 'w-36')} placeholder="Số biên bản" value={no} onChange={(e) => setNo(e.target.value)} aria-label="Số biên bản" />
        <input className={cn(ui.input, 'w-44')} placeholder="Người ký bên nhà thầu" value={signer} onChange={(e) => setSigner(e.target.value)} aria-label="Người ký bên nhà thầu" />
        <GuardButton className={ui.small} disabled={busy || !asset || !no} missing={[!signer && 'người ký']} onClick={async () => {
          const ok = await ask({ action: 'fa.capex_certify', subject: label, details: [`Biên bản ${no}, nhà thầu ký: ${signer}`, 'Sau nghiệm thu, hoá đơn của mốc được phép thanh toán. Không đảo ngược được.'] });
          if (!ok) return;
          go(() => certify(pid, id, mid, { certificateNo: no, contractorSignedBy: signer, certificateAssetId: asset }), 'Đã nghiệm thu');
        }}>Nghiệm thu</GuardButton>
      </div>
      {node}
    </div>
  );
}

type Room = { id: string; number: string };
export function RoomsForm({ pid, id, rooms, work, buffer, locked }: { pid: string; id: string; rooms: Room[]; work: string[]; buffer: string[]; locked: boolean }) {
  const { busy, go, node } = useRun();
  const [w, setW] = useState(work.join(', '));
  const [b, setB] = useState(buffer.join(', '));
  const parse = (s: string) => s.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  const byNo = new Map(rooms.map((r) => [r.number, r.id]));
  const unknown = [...parse(w), ...parse(b)].filter((n) => !byNo.has(n));
  return (
    <div className="space-y-1 text-sm">
      <div className="grid gap-2 sm:grid-cols-2">
        <label>Phòng thi công (khoá, không bán)<input className={cn(ui.input, 'mt-1')} value={w} disabled={locked} onChange={(e) => setW(e.target.value)} placeholder="301, 302" /></label>
        <label>Phòng sát công trình (không xếp khách VIP / cần yên tĩnh)<input className={cn(ui.input, 'mt-1')} value={b} disabled={locked} onChange={(e) => setB(e.target.value)} placeholder="201, 303" /></label>
      </div>
      {unknown.length > 0 && <p className="text-xs text-destructive">Không có phòng: {unknown.join(', ')}</p>}
      {!locked && <button className={ui.small} disabled={busy || unknown.length > 0} onClick={() => go(() => setRooms(pid, id, [...parse(w).map((n) => ({ roomId: byNo.get(n)!, impact: 'WORK_ZONE' })), ...parse(b).map((n) => ({ roomId: byNo.get(n)!, impact: 'NOISE_BUFFER' }))]), 'Đã lưu vùng phòng')}>Lưu vùng phòng</button>}
      {node}
    </div>
  );
}

export function StatusButtons({ pid, id, status, code }: { pid: string; id: string; status: string; code: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {status === 'PLANNED' && <button className={ui.small} disabled={busy} onClick={async () => {
        if (!(await ask({ action: 'fa.capex_activate', subject: code, details: ['Phòng thi công chuyển Tạm ngừng (OOS) đến hết dự án', 'Còn đặt phòng trong vùng thi công thì phải đổi phòng trước'] }))) return;
        go(() => setStatus(pid, id, 'ACTIVE'), 'Đã bắt đầu thi công');
      }}>Bắt đầu thi công</button>}
      {(status === 'PLANNED' || status === 'ACTIVE') && <>
        <button className={ui.small} disabled={busy} onClick={() => go(() => setStatus(pid, id, 'COMPLETED'), 'Đã hoàn tất: phòng thi công chuyển Bẩn để dọn')}>Hoàn tất</button>
        <button className={cn(ui.small, 'text-destructive')} disabled={busy} onClick={() => go(() => setStatus(pid, id, 'CANCELLED'), 'Đã huỷ dự án')}>Huỷ</button>
      </>}
      {node}
    </div>
  );
}

/** Phase 163: lỗi công trình trong thời hạn bảo hành; còn lỗi mở thì không trả tiền giữ lại */
export function SnagForm({ pid, id, rooms }: { pid: string; id: string; rooms: { id: string; number: string }[] }) {
  const { busy, go, node } = useRun();
  const [title, setTitle] = useState('');
  const [room, setRoom] = useState('');
  const [loc, setLoc] = useState('');
  const [sev, setSev] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <input className={cn(ui.input, 'w-64')} placeholder="Lỗi (vd thấm trần phòng tắm)" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} aria-label="Mô tả lỗi" />
        <select className={cn(ui.input, 'w-32')} value={room} onChange={(e) => setRoom(e.target.value)} aria-label="Phòng"><option value="">Không phải phòng</option>{rooms.map((r) => <option key={r.id} value={r.id}>Phòng {r.number}</option>)}</select>
        <input className={cn(ui.input, 'w-40')} placeholder="Vị trí khác" value={loc} maxLength={120} onChange={(e) => setLoc(e.target.value)} aria-label="Vị trí" />
        <select className={cn(ui.input, 'w-28')} value={sev} onChange={(e) => setSev(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH')} aria-label="Mức độ"><option value="LOW">Nhẹ</option><option value="MEDIUM">Vừa</option><option value="HIGH">Nặng</option></select>
        <GuardButton className={ui.small} disabled={busy} missing={[title.trim().length < 3 && 'tiêu đề (ít nhất 3 ký tự)']} onClick={() => go(() => addSnag(pid, id, { title: title.trim(), roomId: room || undefined, location: loc.trim() || undefined, severity: sev }), 'Đã ghi lỗi', () => { setTitle(''); setRoom(''); setLoc(''); })}>Ghi lỗi</GuardButton>
      </div>
      {node}
    </div>
  );
}

export function SnagClose({ pid, id, sid, title }: { pid: string; id: string; sid: string; title: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Đóng lỗi</button>;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(ui.input, 'w-56')} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú: ngày sửa, người kiểm tra" aria-label={`Ghi chú đóng lỗi ${title}`} />
        <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => go(() => closeSnag(pid, id, sid, 'FIXED', note.trim()), 'Đã ghi nhận nhà thầu sửa xong')}>Đã sửa</GuardButton>
        <GuardButton className={ui.ghost} disabled={busy} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={async () => {
          if (!(await ask({ action: 'fa.capex_snag_waive', subject: title, details: ['Miễn lỗi: không yêu cầu nhà thầu sửa nữa. Ghi nhật ký nhạy cảm.', `Lý do: ${note.trim()}`] }))) return;
          go(() => closeSnag(pid, id, sid, 'WAIVED', note.trim()), 'Đã miễn lỗi');
        }}>Miễn</GuardButton>
        <button className={ui.ghost} onClick={() => setOpen(false)}>Thôi</button>
      </div>
      {node}
    </div>
  );
}

/** Phase 163: trả tiền giữ lại bảo hành (qua hạn bảo hành, không còn lỗi mở) */
export function RetentionRelease({ pid, id, code, amount }: { pid: string; id: string; code: string; amount: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  return (
    <span className="inline-flex flex-col gap-1">
      <button className={ui.small} disabled={busy} onClick={async () => {
        const r = await ask({ action: 'fa.capex_retention_release', subject: `${code}: ${amount} ₫`, details: ['Sau khi trả, phần giữ lại được tính vào số được thanh toán cho nhà thầu.', 'Không đảo ngược được.'] });
        if (!r?.reason) return;
        go(() => releaseRetention(pid, id, r.reason!), 'Đã trả tiền giữ lại');
      }}>Trả tiền giữ lại</button>
      {node}
    </span>
  );
}
