'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { updateTherapist } from './actions';

export function TherapistRow({ t }: { t: { id: string; name: string; gender: string | null; commissionBp: number; isActive: boolean } }) {
  const [pctV, setPct] = useState(String(t.commissionBp / 100));
  const [active, setActive] = useState(t.isActive);
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const [busy, start] = useTransition();
  return (
    <tr className="border-t border-border">
      <td className="py-1">{t.name}{t.gender ? ` (${t.gender === 'F' ? 'nữ' : 'nam'})` : ''}</td>
      <td><input className={cn(ui.input, 'w-24')} inputMode="decimal" value={pctV} onChange={(e) => setPct(e.target.value)} aria-label="Hoa hồng %" /></td>
      <td><label className="inline-flex size-11 cursor-pointer items-center"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} aria-label="Đang làm" /></label></td>
      <td className="space-x-2">
        <button className={ui.small} disabled={busy} onClick={() => start(async () => { setOk(false); const r = await updateTherapist(t.id, { commissionBp: Math.round(Number(pctV.replace(',', '.') || 0) * 100), isActive: active }); setErr(r.error); setOk(!r.error); })}>Lưu</button>
        {ok && <span className="text-xs text-success">Đã lưu</span>}
        {err && <span className="text-xs text-destructive">{err}</span>}
      </td>
    </tr>
  );
}
