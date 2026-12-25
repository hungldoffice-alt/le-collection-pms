'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { MoneyInput } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { reviewAttritionNow, saveAttritionTerms } from './actions';
import type { AttritionView } from './types';

/** Điều khoản hụt phòng / ăn uống: bỏ trống số đêm cam kết, giá phạt thì lấy theo khối phòng */
export function TermsForm({ v }: { v: AttritionView }) {
  const t = v.terms;
  const [contracted, setContracted] = useState(String(t?.contractedRoomNights ?? ''));
  const [allowPct, setAllowPct] = useState(String((t?.allowableBp ?? v.defaults.allowableBp) / 100));
  const [penalty, setPenalty] = useState(t?.penaltyRate ?? '');
  const [minCatering, setMinCatering] = useState(t && t.minCatering !== '0' ? t.minCatering : '');
  const [catPct, setCatPct] = useState(String((t?.cateringAllowableBp ?? 0) / 100));
  const [days, setDays] = useState((t?.milestoneDays ?? v.defaults.milestoneDays).join(', '));
  const [ref, setRef] = useState(t?.contractRef ?? '');
  const [note, setNote] = useState(t?.note ?? '');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const pct = (s: string) => Math.round(Number(s.replace(',', '.')) * 100);
  const dayList = days.split(/[,;\s]+/).filter(Boolean).map(Number);
  const bad = !Number.isFinite(pct(allowPct)) || pct(allowPct) < 0 || pct(allowPct) > 5000 || !Number.isFinite(pct(catPct)) || pct(catPct) < 0 || pct(catPct) > 5000 || dayList.some((d) => !Number.isInteger(d) || d < 1 || d > 365) || (contracted !== '' && !/^\d+$/.test(contracted));
  const save = () => start(async () => {
    const r = await saveAttritionTerms(v.event.id, {
      contractedRoomNights: contracted ? Number(contracted) : undefined, allowableBp: pct(allowPct), penaltyRate: penalty || undefined,
      minCatering: minCatering || undefined, cateringAllowableBp: pct(catPct), milestoneDays: dayList, contractRef: ref.trim() || undefined, note: note.trim() || undefined,
    });
    setMsg(r.error ?? 'Đã lưu điều khoản');
  });
  return (
    <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
      <label className="space-y-1"><span className="text-xs text-muted-foreground">Phòng-đêm cam kết (bỏ trống = khối phòng {v.defaults.contractedRoomNights})</span>
        <input className={ui.input} inputMode="numeric" value={contracted} onChange={(e) => setContracted(e.target.value.replace(/\D/g, ''))} placeholder={String(v.defaults.contractedRoomNights)} /></label>
      <label className="space-y-1"><span className="text-xs text-muted-foreground">Được hụt phòng (%)</span>
        <input className={ui.input} inputMode="decimal" value={allowPct} onChange={(e) => setAllowPct(e.target.value)} /></label>
      <label className="space-y-1"><span className="text-xs text-muted-foreground">Phạt mỗi phòng-đêm hụt (bỏ trống = giá đoàn bình quân {Number(v.defaults.penaltyRate).toLocaleString('vi-VN')} ₫)</span>
        <MoneyInput value={penalty} onValueChange={setPenalty} placeholder={Number(v.defaults.penaltyRate).toLocaleString('vi-VN')} /></label>
      <label className="space-y-1"><span className="text-xs text-muted-foreground">Mốc soát (số ngày trước khi đến)</span>
        <input className={ui.input} value={days} onChange={(e) => setDays(e.target.value)} placeholder="30, 14, 7" /></label>
      <label className="space-y-1"><span className="text-xs text-muted-foreground">Doanh thu ăn uống tối thiểu (bỏ trống = không cam kết)</span>
        <MoneyInput value={minCatering} onValueChange={setMinCatering} /></label>
      <label className="space-y-1"><span className="text-xs text-muted-foreground">Được hụt ăn uống (%)</span>
        <input className={ui.input} inputMode="decimal" value={catPct} onChange={(e) => setCatPct(e.target.value)} /></label>
      <label className="space-y-1"><span className="text-xs text-muted-foreground">Số hợp đồng / phụ lục</span>
        <input className={ui.input} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={80} /></label>
      <label className="space-y-1"><span className="text-xs text-muted-foreground">Ghi chú</span>
        <input className={ui.input} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
      <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
        <GuardButton className={ui.primary} disabled={pending} missing={[!!bad]} onClick={save}>{t ? 'Lưu thay đổi' : 'Lưu điều khoản'}</GuardButton>
        {bad && <span className="text-xs text-destructive">Phần trăm từ 0 đến 50, mốc soát từ 1 đến 365 ngày</span>}
        {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

export function ReviewNowButton({ v }: { v: AttritionView }) {
  const ask = useConfirm();
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const due = v.schedule.filter((m) => m.due && !m.review);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        className={cn(ui.ghost, 'border border-border')}
        disabled={pending || !due.length}
        onClick={async () => {
          const ok = await ask({ action: 'sm.attrition_review', subject: `${v.event.code} · ${v.event.name}`, details: [`Mốc đến hạn chưa soát: ${due.map((m) => m.label).join(', ')}`, v.projection ? `Phạt hụt phòng thêm dự kiến ${Number(v.projection.roomDelta).toLocaleString('vi-VN')} ₫, ăn uống ${Number(v.projection.cateringDelta).toLocaleString('vi-VN')} ₫` : ''] });
          if (!ok) return;
          start(async () => { const r = await reviewAttritionNow(v.event.id); setMsg(r.error ?? r.message ?? ''); });
        }}
      >Soát ngay</button>
      {!due.length && <span className="text-xs text-muted-foreground">Chưa có mốc đến hạn (Kiểm toán đêm tự soát khi tới mốc)</span>}
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}
