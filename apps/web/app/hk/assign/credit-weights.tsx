'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import type { HkCreditWeight } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { saveHkCredits } from '../actions';

/** Phase 121: điểm công từng loại việc của cơ sở (10–1000). Chỉ người có quyền HK.CREDIT sửa được. */
export function CreditWeights({ propertyId, items, canEdit }: { propertyId: string; items: HkCreditWeight[]; canEdit: boolean }) {
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(items.map((i) => [i.taskType, String(i.credits)])));
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setMsg('');
      const r = await saveHkCredits(propertyId, items.map((i) => ({ taskType: i.taskType, credits: Number(vals[i.taskType]) })));
      setMsg(r.error ?? 'Đã lưu điểm công');
    });
  const bad = items.some((i) => { const n = Number(vals[i.taskType]); return !Number.isInteger(n) || n < 10 || n > 1000; });
  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-medium">Điểm công theo loại việc</summary>
      <p className="mt-2 text-sm text-muted-foreground">Điểm dùng để chia phòng cân bằng: mỗi người nhận tổng điểm gần bằng nhau, không phải số phòng bằng nhau.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((i) => (
          <label key={i.taskType} className="block space-y-1 text-sm">
            <span className="block">{i.label}</span>
            <input inputMode="numeric" disabled={!canEdit} className={cn(ui.input, 'w-28')} value={vals[i.taskType]} onChange={(e) => setVals((v) => ({ ...v, [i.taskType]: e.target.value.replace(/\D/g, '') }))} />
          </label>
        ))}
      </div>
      {canEdit && (
        <div className="mt-3 flex items-center gap-3">
          <GuardButton type="button" disabled={pending} missing={[!!bad]} onClick={save} className={ui.primary}>Lưu điểm công</GuardButton>
          {bad && <span className="text-sm text-destructive">Điểm từ 10 đến 1000</span>}
          {msg && <span role="status" className="text-sm text-muted-foreground">{msg}</span>}
        </div>
      )}
    </details>
  );
}
