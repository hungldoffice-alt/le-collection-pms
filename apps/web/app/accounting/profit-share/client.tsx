'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import { BASE_FEE_ON, BASE_FEE_ON_LABEL, PARTNER_ROLE_LABEL, PARTNER_ROLES, PROFIT_SHARE_KIND_LABEL, PROFIT_SHARE_KINDS, validateShares } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { createContract, issueStatement, updateContract, voidStatement } from './actions';
import type { Org } from './types';

type Res = { error?: string; data?: unknown };
function useRun() {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => {
    const r = await fn();
    setMsg(r.error ? { err: r.error } : { ok });
    if (!r.error) {
      after?.();
      router.refresh();
    }
  });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}
/** "3" -> 300 bp; "2,5" -> 250 bp */
const bp = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);
const pctOk = (v: string, max: number) => v !== '' && Number.isFinite(bp(v)) && bp(v) >= 0 && bp(v) <= max;

type P = { name: string; role: string; organizationId: string; share: string };

/** Lập hợp đồng chia lợi nhuận: điều khoản phí, quỹ FF&E, bù lỗ và tỉ lệ các bên (cộng đúng 100%) */
export function NewContract({ properties, orgs }: { properties: { id: string; name: string }[]; orgs: Org[] }) {
  const ask = useConfirm();
  const { busy, go, node } = useRun();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ code: '', propertyId: properties[0]?.id ?? '', kind: 'BCC', name: '', startDate: '', endDate: '', baseFee: '3', baseFeeOn: 'REVENUE', incentive: '10', hurdle: '20', ffe: '3', alloc: false, carry: true, note: '' });
  const [parts, setParts] = useState<P[]>([{ name: 'Le Collection', role: 'OPERATOR', organizationId: '', share: '30' }, { name: '', role: 'INVESTOR', organizationId: '', share: '70' }]);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const shares = parts.map((p) => ({ key: p.name.trim(), shareBp: bp(p.share || '0') }));
  const shareErr = validateShares(shares);
  const valid = /^[A-Z0-9_.-]{3,30}$/.test(f.code) && f.propertyId && f.name.trim().length >= 3 && f.startDate && (!f.endDate || f.endDate >= f.startDate)
    && pctOk(f.baseFee, 5000) && pctOk(f.incentive, 5000) && pctOk(f.hurdle, 10000) && pctOk(f.ffe, 2000) && parts.every((p) => p.name.trim().length >= 2) && !shareErr;
  const save = async () => {
    const ok = await ask({
      action: 'fin.profit_share_contract',
      subject: `${f.code} · ${properties.find((p) => p.id === f.propertyId)?.name ?? f.propertyId}`,
      details: [`Phí quản lý cơ bản ${f.baseFee}% ${BASE_FEE_ON_LABEL[f.baseFeeOn as 'REVENUE' | 'GOP']}, khuyến khích ${f.incentive}% khi GOP từ ${f.hurdle}% doanh thu, quỹ FF&E ${f.ffe}%`, `Các bên: ${parts.map((p) => `${p.name.trim()} ${p.share}%`).join(', ')}`, 'Chốt bảng chia đầu tiên rồi thì không sửa điều khoản, các bên.'],
    });
    if (!ok) return;
    go(() => createContract({
      code: f.code, propertyId: f.propertyId, kind: f.kind, name: f.name.trim(), startDate: f.startDate, endDate: f.endDate || undefined,
      baseFeeBp: bp(f.baseFee), baseFeeOn: f.baseFeeOn, incentiveFeeBp: bp(f.incentive), incentiveHurdleBp: bp(f.hurdle), ffeReserveBp: bp(f.ffe),
      includeCorporateAlloc: f.alloc, lossCarryForward: f.carry, note: f.note.trim() || undefined,
      partners: parts.map((p) => ({ name: p.name.trim(), role: p.role, organizationId: p.organizationId || undefined, shareBp: bp(p.share) })),
    }), 'Đã lập hợp đồng', () => setOpen(false));
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={cn(ui.primary, 'inline-flex items-center gap-1.5')}><Plus className="size-4" aria-hidden />Lập hợp đồng</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Hợp đồng chia lợi nhuận</DialogTitle>
          <DialogDescription>Hợp tác kinh doanh (BCC), liên doanh hoặc hợp đồng quản lý của một cơ sở. Mỗi cơ sở một hợp đồng hiệu lực tại một thời điểm.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1"><span className="block">Mã hợp đồng</span><input className={cn(ui.input, 'font-mono')} value={f.code} maxLength={30} onChange={(e) => set('code', e.target.value.toUpperCase().replace(/[^A-Z0-9_.-]/g, ''))} placeholder="BCC-GARDEN-2027" /></label>
            <label className="block space-y-1"><span className="block">Cơ sở</span>
              <select className={ui.input} value={f.propertyId} onChange={(e) => set('propertyId', e.target.value)}>{properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            </label>
            <label className="block space-y-1"><span className="block">Loại</span>
              <select className={ui.input} value={f.kind} onChange={(e) => set('kind', e.target.value)}>{PROFIT_SHARE_KINDS.map((k) => <option key={k} value={k}>{PROFIT_SHARE_KIND_LABEL[k]}</option>)}</select>
            </label>
            <label className="block space-y-1"><span className="block">Tên hợp đồng</span><input className={ui.input} value={f.name} maxLength={200} onChange={(e) => set('name', e.target.value)} /></label>
            <label className="block space-y-1"><span className="block">Từ ngày</span><div className="mt-1 w-36"><DateInput className={ui.input} value={f.startDate} onChange={(e) => set('startDate', e.target.value)} /></div></label>
            <label className="block space-y-1"><span className="block">Đến ngày (bỏ trống nếu chưa định)</span><div className="mt-1 w-36"><DateInput className={ui.input} value={f.endDate} onChange={(e) => set('endDate', e.target.value)} /></div></label>
          </fieldset>
          <fieldset className="grid items-end gap-3 sm:grid-cols-3">
            <legend className="mb-1 font-medium">Thác chia</legend>
            <label className="block space-y-1"><span className="block">Phí quản lý cơ bản (%)</span><input inputMode="decimal" className={ui.input} value={f.baseFee} onChange={(e) => set('baseFee', e.target.value)} /></label>
            <label className="block space-y-1"><span className="block">Tính trên</span>
              <select className={ui.input} value={f.baseFeeOn} onChange={(e) => set('baseFeeOn', e.target.value)}>{BASE_FEE_ON.map((k) => <option key={k} value={k}>{k === 'GOP' ? 'GOP' : 'Doanh thu thuần'}</option>)}</select>
            </label>
            <label className="block space-y-1"><span className="block">Quỹ thay thế FF&E (% doanh thu)</span><input inputMode="decimal" className={ui.input} value={f.ffe} onChange={(e) => set('ffe', e.target.value)} /></label>
            <label className="block space-y-1"><span className="block">Phí khuyến khích (% GOP sau phí cơ bản)</span><input inputMode="decimal" className={ui.input} value={f.incentive} onChange={(e) => set('incentive', e.target.value)} /></label>
            <label className="block space-y-1"><span className="block">Chỉ tính khi GOP đạt (% doanh thu)</span><input inputMode="decimal" className={ui.input} value={f.hurdle} onChange={(e) => set('hurdle', e.target.value)} /></label>
            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={f.carry} onChange={(e) => set('carry', e.target.checked)} />Lỗ mang sang bù kỳ sau</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={f.alloc} onChange={(e) => set('alloc', e.target.checked)} />Trừ chi phí chung công ty đã phân bổ</label>
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-1 font-medium">Các bên và tỉ lệ chia</legend>
            {parts.map((p, i) => (
              <div key={i} className="grid grid-cols-[1fr_5rem_auto] items-end gap-2 sm:grid-cols-[1fr_10rem_5rem_auto]">
                <label className="col-span-3 block space-y-1 text-xs sm:col-span-1"><span className="block">Tên bên</span><input className={ui.input} value={p.name} maxLength={150} onChange={(e) => setParts((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} /></label>
                <label className="block space-y-1 text-xs"><span className="block">Vai trò</span>
                  <select className={ui.input} value={p.role} onChange={(e) => setParts((x) => x.map((y, j) => (j === i ? { ...y, role: e.target.value } : y)))}>{PARTNER_ROLES.map((r) => <option key={r} value={r}>{PARTNER_ROLE_LABEL[r]}</option>)}</select>
                </label>
                <label className="block space-y-1 text-xs"><span className="block">Tỉ lệ %</span><input inputMode="decimal" className={ui.input} value={p.share} onChange={(e) => setParts((x) => x.map((y, j) => (j === i ? { ...y, share: e.target.value } : y)))} /></label>
                <button type="button" aria-label="Bỏ bên này" className={cn(ui.small, 'h-input')} disabled={parts.length <= 2} onClick={() => setParts((x) => x.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                {orgs.length > 0 && (
                  <label className="col-span-3 block space-y-1 text-xs sm:col-span-4"><span className="block">Pháp nhân (nếu có)</span>
                    <select className={ui.input} value={p.organizationId} onChange={(e) => setParts((x) => x.map((y, j) => (j === i ? { ...y, organizationId: e.target.value } : y)))}>
                      <option value="">Không gắn pháp nhân</option>
                      {orgs.map((o) => <option key={o.id} value={o.id}>{o.code} · {o.name}</option>)}
                    </select>
                  </label>
                )}
              </div>
            ))}
            <button type="button" className={ui.small} disabled={parts.length >= 10} onClick={() => setParts((x) => [...x, { name: '', role: 'INVESTOR', organizationId: '', share: '' }])}>+ Thêm bên</button>
            {shareErr && <p className="text-xs text-destructive">{shareErr}</p>}
          </fieldset>
          <label className="block space-y-1"><span className="block">Ghi chú</span><input className={ui.input} value={f.note} maxLength={1000} onChange={(e) => set('note', e.target.value)} /></label>
          {node}
          <GuardButton className={ui.primary} disabled={busy} missing={[!valid]} onClick={save}>Lập hợp đồng</GuardButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Chọn kỳ (tháng / năm) để xem thác chia tạm tính */
export function PeriodPicker({ contractId, period }: { contractId: string; period: string }) {
  const router = useRouter();
  const [y, m] = period.split('-');
  const year = Number(y);
  const go = (yy: string, mm: string) => router.push(`/accounting/profit-share?c=${contractId}&period=${yy}-${mm}`);
  return (
    <div className="flex items-center gap-2 text-sm">
      <span>Kỳ</span>
      <select aria-label="Tháng" className={cn(ui.input, 'w-32')} value={m} onChange={(e) => go(y, e.target.value)}>
        {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((x) => <option key={x} value={x}>Tháng {Number(x)}</option>)}
      </select>
      <select aria-label="Năm" className={cn(ui.input, 'w-24')} value={y} onChange={(e) => go(e.target.value, m)}>
        {Array.from({ length: 8 }, (_, i) => String(year - 4 + i)).map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
    </div>
  );
}

/** Chốt bảng chia của kỳ (kỳ kế toán đã khoá sổ, chốt theo thứ tự tháng) */
export function IssueButton({ contractId, period, label, disabled, details }: { contractId: string; period: string; label: string; disabled: boolean; details: string[] }) {
  const ask = useConfirm();
  const { busy, go, node } = useRun();
  return (
    <div className="space-y-1">
      <button className={ui.primary} disabled={busy || disabled} onClick={async () => {
        if (!(await ask({ action: 'fin.profit_share_issue', subject: label, details: [...details, 'Đã chốt thì không sửa số liệu; sai thì huỷ có lý do rồi chốt lại.'] }))) return;
        go(() => issueStatement(contractId, period), 'Đã chốt bảng chia');
      }}>Chốt bảng chia kỳ này</button>
      {node}
    </div>
  );
}

export function VoidButton({ id, label }: { id: string; label: string }) {
  const ask = useConfirm();
  const { busy, go, node } = useRun();
  return (
    <span className="inline-flex flex-col items-end">
      <button className={ui.small} disabled={busy} onClick={async () => {
        const r = await ask({ action: 'fin.profit_share_void', subject: label, details: ['Chỉ huỷ được bảng chia của kỳ mới nhất.', 'Lỗ mang sang của kỳ sau tính lại khi chốt lại.'] });
        if (!r?.reason) return;
        go(() => voidStatement(id, r.reason!), 'Đã huỷ');
      }}>Huỷ</button>
      {node}
    </span>
  );
}

/** Kết thúc hợp đồng (ghi ngày kết thúc) để lập phụ lục / hợp đồng mới từ kỳ sau */
export function EndContract({ id, code, endDate }: { id: string; code: string; endDate: string | null }) {
  const ask = useConfirm();
  const { busy, go, node } = useRun();
  const [d, setD] = useState(endDate ?? '');
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label className="block space-y-1"><span className="block text-xs text-muted-foreground">Ngày kết thúc</span><div className="mt-1 w-36"><DateInput className={ui.input} value={d} onChange={(e) => setD(e.target.value)} /></div></label>
      <button className={ui.small} disabled={busy || !d || d === endDate} onClick={async () => {
        if (!(await ask({ action: 'fin.profit_share_end', subject: code, details: ['Sau ngày này không chốt thêm kỳ nào cho hợp đồng.', 'Lập hợp đồng mới (phụ lục) cho điều khoản mới.'] }))) return;
        go(() => updateContract(id, { endDate: d }), 'Đã ghi ngày kết thúc');
      }}>Ghi ngày kết thúc</button>
      {node}
    </div>
  );
}
