'use client';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addMilestone, certify, createProject, linkInvoice, setRooms, setStatus } from './actions';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok }); if (!r.error) after?.(); });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node, setMsg };
}
const digits = (v: string) => v.replace(/\D/g, '');

export function NewProject({ pid, today, suppliers }: { pid: string; today: string; suppliers: { id: string; name: string }[] }) {
  const { busy, go, node } = useRun();
  const [f, setF] = useState({ code: '', name: '', budget: '', supplierId: '', startDate: today, endDate: today, note: '' });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="grid gap-2 sm:grid-cols-3">
        <label>Mã dự án<input className={cn(ui.input, 'mt-1')} value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="CT-2027-01" /></label>
        <label className="sm:col-span-2">Tên dự án<input className={cn(ui.input, 'mt-1')} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Cải tạo phòng tầng 3" /></label>
        <label>Ngân sách (₫)<input className={cn(ui.input, 'mt-1')} inputMode="numeric" value={f.budget} onChange={(e) => set('budget', digits(e.target.value))} /></label>
        <label>Nhà thầu<select className={cn(ui.input, 'mt-1')} value={f.supplierId} onChange={(e) => set('supplierId', e.target.value)}><option value="">Chưa chọn</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <span />
        <label>Bắt đầu<DateInput className={cn(ui.input, 'mt-1')} value={f.startDate} onChange={(e) => set('startDate', e.target.value)} /></label>
        <label>Kết thúc<DateInput className={cn(ui.input, 'mt-1')} value={f.endDate} onChange={(e) => set('endDate', e.target.value)} /></label>
      </div>
      <button className={ui.primary} disabled={busy || !f.code || !f.name || !f.budget} onClick={() => go(() => createProject(pid, { ...f, supplierId: f.supplierId || undefined, note: f.note || undefined }), 'Đã lập dự án', () => setF({ ...f, code: '', name: '', budget: '' }))}>Lập dự án</button>
      {node}
    </div>
  );
}

export function MilestoneForm({ pid, id }: { pid: string; id: string }) {
  const { busy, go, node } = useRun();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <input className={cn(ui.input, 'w-56')} placeholder="Tên mốc (vd Phá dỡ, đi điện nước)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Tên mốc" />
      <input className={cn(ui.input, 'w-36')} inputMode="numeric" placeholder="Giá trị (₫)" value={amount} onChange={(e) => setAmount(digits(e.target.value))} aria-label="Giá trị mốc" />
      <button className={ui.small} disabled={busy || !name || !amount} onClick={() => go(() => addMilestone(pid, id, { name, amount }), 'Đã thêm mốc', () => { setName(''); setAmount(''); })}>Thêm mốc</button>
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
        <button className={ui.small} disabled={busy || !asset || !no || !signer} onClick={async () => {
          const ok = await ask({ action: 'fa.capex_certify', subject: label, details: [`Biên bản ${no}, nhà thầu ký: ${signer}`, 'Sau nghiệm thu, hoá đơn của mốc được phép thanh toán. Không đảo ngược được.'] });
          if (!ok) return;
          go(() => certify(pid, id, mid, { certificateNo: no, contractorSignedBy: signer, certificateAssetId: asset }), 'Đã nghiệm thu');
        }}>Nghiệm thu</button>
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
