'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { Textarea } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { explainFoodCost, reviewFoodCostWeek } from './actions';

export function ExplainForm({ id }: { id: string }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <div className="space-y-2">
      <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Nguyên nhân chênh lệch (hỏng, hao hụt, sai định mức, nhập kho sai đơn vị, món tặng...) và việc sẽ làm" aria-label="Giải trình" maxLength={1000} />
      <div className="flex items-center gap-2">
        <GuardButton className={ui.primary} disabled={busy} missing={[text.trim().length < 10 && 'nội dung (ít nhất 10 ký tự)']} onClick={() => start(async () => { const r = await explainFoodCost(id, text.trim()); setErr(r.error); })}>Lưu giải trình</GuardButton>
        <span className="text-xs text-muted-foreground">Lưu rồi không sửa được.</span>
        {err && <span className="text-xs text-destructive">{err}</span>}
      </div>
    </div>
  );
}

export function ReviewWeekButton({ propertyId, weekFrom, label }: { propertyId: string; weekFrom: string; label: string }) {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => start(async () => { const r = await reviewFoodCostWeek(propertyId, weekFrom); setErr(r.error); })}>{busy ? 'Đang rà…' : label}</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}
