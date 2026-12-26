'use client';
import { useState, useTransition } from 'react';
import { GuardButton } from '@/components/pms/guard-button';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { accrueRebate, saveTerms } from './actions';
import type { Tier } from './types';

/** Điều khoản FOC đoàn và bậc thưởng sản lượng (tỷ lệ nhập theo %) */
export function TermsForm({ id, focPerPaid, focMaxPerGroup, tiers }: { id: string; focPerPaid: number | null; focMaxPerGroup: number | null; tiers: Tier[] }) {
  const [per, setPer] = useState(focPerPaid?.toString() ?? '');
  const [max, setMax] = useState(focMaxPerGroup?.toString() ?? '');
  const [rows, setRows] = useState(tiers.map((t) => ({ min: String(t.minRoomNights), pct: String(t.rebateBp / 100) })));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, k: 'min' | 'pct', v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const save = () =>
    start(async () => {
      const t = rows.filter((r) => r.min && r.pct !== '').map((r) => ({ minRoomNights: Number(r.min), rebateBp: Math.round(Number(r.pct.replace(',', '.')) * 100) }));
      const x = await saveTerms(id, { focPerPaid: per ? Number(per) : null, focMaxPerGroup: max ? Number(max) : null, tiers: t });
      setMsg(x.error ? { ok: false, text: x.error } : { ok: true, text: 'Đã lưu điều khoản hợp đồng' });
    });
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span>1 phòng-đêm miễn phí cho mỗi</span>
        <input className={cn(ui.input, 'w-20')} inputMode="numeric" value={per} onChange={(e) => setPer(e.target.value.replace(/\D/g, ''))} placeholder="15" aria-label="Số phòng-đêm trả tiền để được 1 phòng-đêm miễn phí" />
        <span>phòng-đêm trả tiền, tối đa</span>
        <input className={cn(ui.input, 'w-20')} inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ''))} placeholder="không giới hạn" aria-label="Số phòng-đêm miễn phí tối đa mỗi đoàn" />
        <span>mỗi đoàn (để trống = không có FOC)</span>
      </div>
      <div className="space-y-1">
        <div className="text-xs text-muted-foreground">Bậc thưởng sản lượng năm: đạt từ số phòng-đêm thì thưởng % trên toàn bộ doanh thu phòng thuần của năm</div>
        {rows.map((r, i) => (
          // Điện thoại: một bậc không vừa một hàng thì xuống dòng trong khung, không đẩy nút Bỏ ra ngoài khung
          <div key={i} className="flex flex-wrap items-center gap-2">
            <span>Từ</span>
            <input className={cn(ui.input, 'w-24')} inputMode="numeric" value={r.min} onChange={(e) => set(i, 'min', e.target.value.replace(/\D/g, ''))} aria-label={`Bậc ${i + 1}: đạt từ số phòng-đêm`} />
            <span>phòng-đêm, thưởng</span>
            <input className={cn(ui.input, 'w-20')} inputMode="decimal" value={r.pct} onChange={(e) => set(i, 'pct', e.target.value)} aria-label={`Bậc ${i + 1}: thưởng (%)`} />
            <span>%</span>
            <button className={ui.small} onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label={`Bỏ bậc ${i + 1}`}>Bỏ</button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <GuardButton className={ui.small} blocked={rows.length >= 10 && 'Tối đa 10 bậc thưởng.'} onClick={() => setRows((x) => [...x, { min: '', pct: '' }])}>Thêm bậc</GuardButton>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className={ui.primary} disabled={pending} onClick={save}>Lưu điều khoản</button>
        {msg && <span role={msg.ok ? 'status' : 'alert'} className={cn('text-sm', msg.ok ? 'text-success' : 'font-medium text-destructive')}>{msg.text}</span>}
      </div>
    </div>
  );
}

export function AccrueButton({ id, period, label }: { id: string; period: string; label: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button className={ui.ghost} disabled={pending} onClick={() => start(async () => { const x = await accrueRebate(id, period); setMsg(x.error ? { ok: false, text: x.error } : { ok: true, text: 'Đã trích và ghi sổ' }); })}>{label}</button>
      {msg && <span role={msg.ok ? 'status' : 'alert'} className={cn('text-sm', msg.ok ? 'text-success' : 'font-medium text-destructive')}>{msg.text}</span>}
    </span>
  );
}
