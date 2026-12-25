'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { PREF_CATEGORIES, PREF_LABEL, PREF_SUGGESTIONS, type PrefCategory } from '@lc/shared';
import type { GuestPref } from '@/lib/api';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addGuestPref, applyGuestTier, removeGuestPref } from './actions';
import { VIP_LABEL } from './ui';

/**
 * Phase 112: sở thích, dị ứng, ăn kiêng có cấu trúc. Ghi một lần dùng chung toàn chuỗi (lễ tân, nhà hàng, spa đều thấy),
 * không sửa: ghi sai thì xoá rồi thêm lại. Dị ứng hiện đầu tiên, màu đỏ.
 */
export function PrefsPanel({ guestId, items, canEdit }: { guestId: string; items: GuestPref[]; canEdit: boolean }) {
  const [cat, setCat] = useState<PrefCategory>('ALLERGY');
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const ask = useConfirm();
  const sorted = [...items].sort((a, b) => (a.category === 'ALLERGY' ? -1 : 0) - (b.category === 'ALLERGY' ? -1 : 0));
  const add = (v = value) => start(async () => {
    const r = await addGuestPref(guestId, { category: cat, value: v.trim(), note: note.trim() || undefined });
    setMsg(r.error ?? 'Đã ghi');
    if (!r.error) { setValue(''); setNote(''); }
  });
  return (
    <div className="space-y-3">
      {sorted.length === 0 ? <p className="text-sm text-muted-foreground">Chưa ghi sở thích, dị ứng.</p> : (
        <ul className="flex flex-wrap gap-1.5">
          {sorted.map((p) => (
            <li key={p.id} className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs', p.category === 'ALLERGY' ? 'border-destructive/40 bg-destructive/10 text-destructive' : 'border-border')} title={p.note ?? undefined}>
              <span className="text-muted-foreground">{PREF_LABEL[p.category as PrefCategory] ?? p.category}:</span> {p.value}{p.note ? ` (${p.note})` : ''}
              {canEdit && (
                <button aria-label={`Xoá ${p.value}`} className="ml-0.5 rounded px-1 hover:bg-muted" disabled={pending} onClick={async () => {
                  if (!(await ask({ action: 'fo.guest_pref_remove', subject: `${PREF_LABEL[p.category as PrefCategory] ?? p.category}: ${p.value}`, details: ['Ghi chú này không còn hiện ở các cơ sở. Ghi nhầm thì thêm lại.'] }))) return;
                  start(async () => setMsg((await removeGuestPref(guestId, p.id)).error ?? 'Đã xoá'));
                }}>×</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="space-y-2 border-t pt-3 text-xs">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block"><span className="mb-1 block text-muted-foreground">Loại</span><select className={ui.input} value={cat} onChange={(e) => setCat(e.target.value as PrefCategory)}>{PREF_CATEGORIES.map((c) => <option key={c} value={c}>{PREF_LABEL[c]}</option>)}</select></label>
            <label className="block"><span className="mb-1 block text-muted-foreground">Nội dung</span><input className={ui.input} value={value} maxLength={120} onChange={(e) => setValue(e.target.value)} /></label>
            <label className="block sm:col-span-2"><span className="mb-1 block text-muted-foreground">Ghi chú thêm</span><input className={ui.input} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={cat === 'ALLERGY' ? 'Mức độ, thuốc mang theo…' : ''} /></label>
          </div>
          <GuardButton className={ui.primary} disabled={pending} missing={[!value.trim() && 'giá trị']} onClick={() => add()}>Ghi</GuardButton>
          {PREF_SUGGESTIONS[cat].length > 0 && (
            <div className="flex flex-wrap gap-1">{PREF_SUGGESTIONS[cat].map((s) => <button key={s} type="button" className={ui.small} disabled={pending} onClick={() => add(s)}>+ {s}</button>)}</div>
          )}
          {msg && <p role="status" className="text-muted-foreground">{msg}</p>}
        </div>
      )}
    </div>
  );
}

/** Áp hạng gợi ý (chỉ nâng hạng) */
export function ApplyTier({ guestId, tier, reason }: { guestId: string; tier: string; reason: string | null }) {
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      <span>Gợi ý {VIP_LABEL[tier] ?? tier}{reason ? `: ${reason}` : ''}</span>
      <button className={ui.small} disabled={pending} onClick={() => start(async () => { const r = await applyGuestTier(guestId); setMsg(r.error ?? `Đã nâng lên ${VIP_LABEL[r.data?.vip ?? tier] ?? tier}`); })}>Áp hạng</button>
      {msg && <span role="status" className="text-muted-foreground">{msg}</span>}
    </span>
  );
}
