'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { MoneyInput } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addCost, runTier, snapshotMonth, voidCost } from './actions';
import { CATEGORY_LABEL } from './labels';


function useRun() {
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, done: (d: unknown) => string, after?: () => void) =>
    start(async () => {
      setErr('');
      setOk('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setOk(done(r.data));
        after?.();
      }
    });
  const note = (err || ok) && <p role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || ok}</p>;
  return { busy, go, note };
}

/** Nhập hoá đơn hạ tầng của tháng (máy chủ, lưu trữ, sao lưu…) */
export function CostForm({ month }: { month: string }) {
  const empty = { category: 'STORAGE', vendor: '', amount: '', note: '' };
  const [f, setF] = useState(empty);
  const { busy, go, note } = useRun();
  return (
    <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Nhập chi phí tháng {month.slice(5)}/{month.slice(0, 4)}</div>
      <select className={ui.input} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} aria-label="Loại chi phí">{Object.entries(CATEGORY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <input className={ui.input} placeholder="Nhà cung cấp (VD: Bizfly Cloud)" value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} aria-label="Nhà cung cấp" />
      <div className="w-full"><MoneyInput className={ui.input} placeholder="Số tiền" value={f.amount} onValueChange={(v) => setF({ ...f, amount: v })} aria-label="Số tiền" /></div>
      <input className={ui.input} placeholder="Ghi chú, số hoá đơn (tuỳ chọn)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Ghi chú" />
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={busy || f.amount === '0'} missing={[f.vendor.trim().length < 2 && 'nhà cung cấp (ít nhất 2 ký tự)', !f.amount && 'số tiền']} onClick={() => go(() => addCost({ month, category: f.category, vendor: f.vendor.trim(), amount: f.amount, note: f.note.trim() || undefined }), () => 'Đã ghi chi phí', () => setF(empty))}>Ghi chi phí</GuardButton>
      <p className="text-2xs text-muted-foreground">Lưu trữ và sao lưu chia cho cơ sở theo dung lượng tệp; máy chủ, cơ sở dữ liệu, mạng chia theo số phòng. Không sửa được; nhập nhầm thì huỷ có lý do.</p>
      {note}
    </div>
  );
}

export function VoidCost({ id, label }: { id: string; label: string }) {
  const ask = useConfirm();
  const { busy, go, note } = useRun();
  return (
    <span className="inline-flex flex-col items-end">
      <button className="text-xs text-destructive underline disabled:opacity-50" disabled={busy} onClick={async () => { const r = await ask({ action: 'sys.finops_cost_void', subject: label }); if (r?.reason) go(() => voidCost(id, r.reason!), () => 'Đã huỷ'); }}>Huỷ</button>
      {note}
    </span>
  );
}

export function SnapshotButton({ month, total }: { month: string; total: string }) {
  const { busy, go, note } = useRun();
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <GuardButton className={ui.ghost} disabled={busy} missing={[total === '0' && 'tổng tiền hợp lệ']} onClick={() => go(() => snapshotMonth(month), () => `Đã chốt số tháng ${month.slice(5)}/${month.slice(0, 4)}`)}>Chốt số tháng này</GuardButton>
      {note}
    </span>
  );
}

/** Chạy ngay một lượt nén ảnh cũ / chuyển kho lạnh */
export function RunTierButton({ pending }: { pending: string }) {
  const ask = useConfirm();
  const { busy, go, note } = useRun();
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        className={ui.primary}
        disabled={busy}
        onClick={async () => {
          const r = await ask({ action: 'sys.storage_tier_run', subject: pending, details: ['Ảnh vận hành cũ được thu nhỏ (giữ mã băm gốc); chứng từ cũ chuyển sang kho lạnh sau khi kiểm SHA-256.'] });
          if (r?.reason) go(() => runTier(), (d) => { const x = d as { compressed: number; savedBytes: string; movedCold: number; errors: number; note: string | null }; return `Đã nén ${x.compressed} ảnh (bớt ${(Number(x.savedBytes) / 1048576).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB), chuyển kho lạnh ${x.movedCold} tệp${x.errors ? `, lỗi ${x.errors}` : ''}${x.note ? `. ${x.note}` : ''}`; });
        }}
      >Chạy ngay</button>
      {note}
    </span>
  );
}
