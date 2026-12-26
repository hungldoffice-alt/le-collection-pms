'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { fmtDate } from '@lc/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { Property, PurchaseRequestRow, SoleSourceRow, Supplier } from '@/lib/api';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { propertyShort } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addQuote, budgetOverride, decideSoleSource, requestSoleSource, setBudget, withdrawQuote } from './actions';
import { DEPTS } from './labels';

const digits = (v: string) => v.replace(/\D/g, '');

function useAct() {
  const router = useRouter();
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string }>, after?: () => void) =>
    start(async () => {
      setErr('');
      const r = await fn();
      if (r.error) return setErr(r.error);
      after?.();
      router.refresh();
    });
  const note = err ? <Alert variant="destructive" className="text-sm">{err}</Alert> : null;
  return { go, pending, note };
}

/** Phase 113: đặt ngân sách tháng / quý cho một bộ phận (kỳ chọn theo tháng, quý; không gõ ngày) */
export function BudgetForm({ propertyId, on }: { propertyId: string; on: string }) {
  const year = Number(on.slice(0, 4));
  const month = Number(on.slice(5, 7));
  const [f, setF] = useState({ department: 'FB', periodKind: 'MONTH' as 'MONTH' | 'QUARTER', year: String(year), month: String(month), quarter: String(Math.ceil(month / 3)), amount: '', note: '' });
  const { go, pending, note } = useAct();
  const start = f.periodKind === 'MONTH' ? `${f.year}-${f.month.padStart(2, '0')}-01` : `${f.year}-${String((Number(f.quarter) - 1) * 3 + 1).padStart(2, '0')}-01`;
  const years = [year - 1, year, year + 1];
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-medium">Đặt ngân sách</p>
      <div className="grid gap-2 sm:grid-cols-6">
        <label className="space-y-1 sm:col-span-2"><span className="block text-xs text-muted-foreground">Bộ phận</span><select className={ui.input} value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>{DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="space-y-1"><span className="block text-xs text-muted-foreground">Kỳ</span><select className={ui.input} value={f.periodKind} onChange={(e) => setF({ ...f, periodKind: e.target.value as 'MONTH' | 'QUARTER' })}><option value="MONTH">Tháng</option><option value="QUARTER">Quý</option></select></label>
        {f.periodKind === 'MONTH' ? (
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Tháng</span><select className={ui.input} value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={String(i + 1)}>Tháng {i + 1}</option>)}</select></label>
        ) : (
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Quý</span><select className={ui.input} value={f.quarter} onChange={(e) => setF({ ...f, quarter: e.target.value })}>{[1, 2, 3, 4].map((q) => <option key={q} value={String(q)}>Quý {q}</option>)}</select></label>
        )}
        <label className="space-y-1"><span className="block text-xs text-muted-foreground">Năm</span><select className={ui.input} value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })}>{years.map((y) => <option key={y} value={String(y)}>{y}</option>)}</select></label>
        <label className="space-y-1"><span className="block text-xs text-muted-foreground">Số tiền (đồng, chưa VAT)</span><input className={ui.input} inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: digits(e.target.value) })} /></label>
        <label className="space-y-1 sm:col-span-6"><span className="block text-xs text-muted-foreground">Ghi chú</span><input className={ui.input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
      {f.amount && <p className="text-xs text-muted-foreground">{money(f.amount)} đ cho {DEPTS.find(([d]) => d === f.department)?.[1]}, {f.periodKind === 'MONTH' ? `tháng ${f.month}/${f.year}` : `quý ${f.quarter}/${f.year}`}. Đặt lại cùng kỳ là sửa số cũ (có ghi nhật ký).</p>}
      {note}
      <GuardButton className={ui.primary} disabled={pending} missing={[!f.amount && 'số tiền']} onClick={() => go(() => setBudget({ propertyId, department: f.department, periodKind: f.periodKind, periodStart: start, amount: f.amount, ...(f.note.trim() ? { note: f.note.trim() } : {}) }), () => setF({ ...f, amount: '', note: '' }))}>Lưu ngân sách</GuardButton>
    </div>
  );
}

/** Phase 113: ban giám đốc duyệt / từ chối yêu cầu vượt ngân sách (lý do từ 10 ký tự, ghi nhật ký nhạy cảm) */
export function OverrideActions({ r }: { r: PurchaseRequestRow }) {
  const ask = useConfirm();
  const { go, pending, note } = useAct();
  const over = r.budgetCheck?.positions.filter((p) => p.over) ?? [];
  const details = [
    `Giá trị ước tính ${money(r.estTotal ?? '0')} đ`,
    ...over.map((p) => `${p.periodKind === 'MONTH' ? 'Ngân sách tháng' : 'Ngân sách quý'} từ ${fmtDate(p.periodStart)}: còn ${money(p.available)} đ`),
  ];
  const run = async (decision: 'APPROVE' | 'REJECT') => {
    const ok = await ask({ action: 'pc.budget_override', subject: `${r.requestNo} · ${propertyShort(r.propertyId)}`, details, confirmLabel: decision === 'APPROVE' ? 'Duyệt vượt ngân sách' : 'Từ chối yêu cầu', danger: decision === 'REJECT' });
    if (ok?.reason) go(() => budgetOverride(r.id, decision, ok.reason!));
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button className={ui.small} disabled={pending} onClick={() => run('APPROVE')}>Duyệt vượt ngân sách</button>
      <button className={ui.small} disabled={pending} onClick={() => run('REJECT')}>Từ chối</button>
      {note}
    </span>
  );
}

/** Phase 115: báo giá của yêu cầu mua; đơn từ ngưỡng cần đủ báo giá của các nhà cung cấp khác nhau */
export function QuotePanel({ r, suppliers, canQuote, today }: { r: PurchaseRequestRow; suppliers: Supplier[]; canQuote: boolean; today: string }) {
  const ask = useConfirm();
  const [f, setF] = useState({ supplierId: '', total: '', validUntil: '', reference: '' });
  const { go, pending, note } = useAct();
  const quotes = r.quotes ?? [];
  const lowest = quotes.length ? quotes.reduce((a, q) => (BigInt(q.total) < BigInt(a.total) ? q : a)) : null;
  const open = r.status === 'SUBMITTED' || r.status === 'APPROVED' || r.status === 'BUDGET_OVERRIDE_REQUIRED';
  if (!quotes.length && !(canQuote && open)) return null;
  return (
    <div className="space-y-2 rounded-md bg-muted/40 p-2">
      <p className="text-xs font-medium">Báo giá ({quotes.length})</p>
      {quotes.length > 0 && (
        <ul className="space-y-1">
          {quotes.map((q) => {
            const expired = !!q.validUntil && q.validUntil.slice(0, 10) < today;
            return (
              <li key={q.id} className="flex flex-wrap items-center gap-2">
                <span className={cn('font-medium', expired && 'line-through text-muted-foreground')}>{q.supplier.name}</span>
                <span className="tabular-nums">{money(q.total)} đ</span>
                {lowest?.id === q.id && <span className="rounded bg-success/15 px-1.5 text-xs text-success">Thấp nhất</span>}
                {q.validUntil && <span className="text-xs text-muted-foreground">hiệu lực đến {fmtDate(q.validUntil)}{expired ? ' (hết hạn)' : ''}</span>}
                {q.reference && <span className="text-xs text-muted-foreground">{q.reference}</span>}
                {canQuote && open && (
                  <button
                    className="text-xs text-destructive underline-offset-2 hover:underline"
                    disabled={pending}
                    onClick={async () => {
                      if (await ask({ action: 'pc.quote_withdraw', subject: `${q.supplier.name} · ${money(q.total)} đ`, details: ['Báo giá không còn tính vào số báo giá của yêu cầu. Muốn sửa giá thì ghi báo giá mới.'], confirmLabel: 'Rút báo giá' })) go(() => withdrawQuote(q.id));
                    }}
                  >
                    Rút
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canQuote && open && (
        <div className="grid gap-2 sm:grid-cols-[1fr_9rem_9rem_8rem_auto] sm:items-end">
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Nhà cung cấp</span><select className={ui.input} value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })}><option value="">Chọn</option>{suppliers.filter((s) => s.isActive && !quotes.some((q) => q.supplierId === s.id)).map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Tổng giá (chưa VAT)</span><input className={ui.input} inputMode="numeric" value={f.total} onChange={(e) => setF({ ...f, total: digits(e.target.value) })} /></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Hiệu lực đến</span><DateInput className={ui.input} value={f.validUntil} onChange={(e) => setF({ ...f, validUntil: e.target.value })} /></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Số báo giá</span><input className={ui.input} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></label>
          <GuardButton className={ui.small} disabled={pending} missing={[!f.supplierId && 'nhà cung cấp', !f.total && 'tổng tiền']} onClick={() => go(() => addQuote(r.id, { supplierId: f.supplierId, total: f.total, ...(f.validUntil ? { validUntil: f.validUntil } : {}), ...(f.reference.trim() ? { reference: f.reference.trim() } : {}) }), () => setF({ supplierId: '', total: '', validUntil: '', reference: '' }))}>Ghi báo giá</GuardButton>
        </div>
      )}
      {note}
    </div>
  );
}


/** Phase 115: đề nghị mua một nguồn (không đủ 3 báo giá vì chỉ một nơi bán); quản trị hệ thống duyệt */
export function SoleSourceDialog({ props, suppliers }: { props: Property[]; suppliers: Supplier[] }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ propertyId: props[0]?.id ?? '', supplierId: '', maxAmount: '', reason: '' });
  const { go, pending, note } = useAct();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.small}>Đề nghị mua một nguồn</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Đề nghị mua một nguồn</DialogTitle><DialogDescription>Khi chỉ một nhà cung cấp bán được (độc quyền, phụ tùng chính hãng). Quản trị hệ thống duyệt; mỗi lần duyệt dùng cho một đơn, không vượt trần.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm">
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Cơ sở</span><select className={ui.input} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Nhà cung cấp</span><select className={ui.input} value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })}><option value="">Chọn</option>{suppliers.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Trần giá trị đơn (đồng, chưa VAT)</span><input className={ui.input} inputMode="numeric" value={f.maxAmount} onChange={(e) => setF({ ...f, maxAmount: digits(e.target.value) })} /></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Lý do (ít nhất 20 ký tự)</span><textarea className={cn(ui.input, 'h-24 py-2')} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending || !f.maxAmount} missing={[!f.supplierId && 'nhà cung cấp', f.reason.trim().length < 20 && 'lý do (ít nhất 20 ký tự)']} onClick={() => go(() => requestSoleSource({ ...f, reason: f.reason.trim() }), () => { setOpen(false); setF({ ...f, supplierId: '', maxAmount: '', reason: '' }); })}>Gửi đề nghị</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SoleSourceDecide({ x }: { x: SoleSourceRow }) {
  const ask = useConfirm();
  const { go, pending, note } = useAct();
  const run = async (decision: 'APPROVE' | 'REJECT') => {
    const ok = await ask({ action: 'pc.sole_source_decide', subject: `${x.supplier.name} · trần ${money(x.maxAmount)} đ`, details: [x.reason, `Người đề nghị: ${x.requestedBy}`], confirmLabel: decision === 'APPROVE' ? 'Duyệt ngoại lệ' : 'Từ chối', danger: decision === 'REJECT' });
    if (ok) go(() => decideSoleSource(x.id, decision, ok.reason));
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button className={ui.small} disabled={pending} onClick={() => run('APPROVE')}>Duyệt</button>
      <button className={ui.small} disabled={pending} onClick={() => run('REJECT')}>Từ chối</button>
      {note}
    </span>
  );
}
