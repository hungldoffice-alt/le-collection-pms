'use client';
import { useState, useTransition } from 'react';
import type { SpaResource, SpaServiceItem } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { setTherapistSkills, updateSpaResource } from './actions';

/** Phase 125: chọn dịch vụ kỹ thuật viên được làm. Không chọn gì = làm được mọi dịch vụ (như trước). */
export function SkillsEditor({ therapistId, name, services, selected }: { therapistId: string; name: string; services: SpaServiceItem[]; selected: string[] }) {
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<Set<string>>(new Set(selected));
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const [busy, start] = useTransition();
  const toggle = (id: string) => setIds((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const summary = selected.length === 0 ? 'Mọi dịch vụ' : `${selected.length}/${services.length} dịch vụ`;
  return (
    <div className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{name}</span>
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          {summary}
          <button className={ui.small} onClick={() => { setOpen((v) => !v); setOk(false); }}>{open ? 'Đóng' : 'Sửa kỹ năng'}</button>
        </span>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="grid gap-1 sm:grid-cols-2">
            {services.map((s) => (
              <label key={s.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={ids.has(s.id)} onChange={() => toggle(s.id)} />
                <span>{s.name}{(s.pax ?? 1) > 1 ? ' (đôi)' : ''}{s.vipOnly ? ' · VIP' : ''}{!s.isActive ? ' · ngừng bán' : ''}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className={ui.primary} disabled={busy} onClick={() => start(async () => { setOk(false); const r = await setTherapistSkills(therapistId, [...ids]); setErr(r.error); setOk(!r.error); })}>Lưu kỹ năng</button>
            <button className={ui.ghost} disabled={busy} onClick={() => setIds(new Set())}>Bỏ chọn hết (làm mọi dịch vụ)</button>
            {ok && <span className="text-xs text-success">Đã lưu</span>}
            {err && <span className="text-xs text-destructive">{err}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

const KIND: Record<string, string> = { ROOM: 'Phòng trị liệu', FOOT: 'Khu chân', HAIR: 'Giường gội' };

/** Phase 125: phòng đôi (2 giường) cho liệu trình đôi, phòng VIP cho dịch vụ VIP */
export function ResourceRow({ r }: { r: SpaResource }) {
  const [cap, setCap] = useState(r.capacity ?? 1);
  const [vip, setVip] = useState(!!r.isVip);
  const [active, setActive] = useState(r.isActive);
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const [busy, start] = useTransition();
  return (
    <tr className="border-t border-border">
      <td className="py-1">{r.name}</td>
      <td className="text-muted-foreground">{KIND[r.kind ?? 'ROOM'] ?? r.kind}</td>
      <td>
        <select className={cn(ui.input, 'w-24')} value={cap} onChange={(e) => setCap(+e.target.value)} aria-label="Số giường">
          {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </td>
      <td><label className="inline-flex size-11 cursor-pointer items-center"><input type="checkbox" checked={vip} onChange={(e) => setVip(e.target.checked)} aria-label="Phòng VIP" /></label></td>
      <td><label className="inline-flex size-11 cursor-pointer items-center"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} aria-label="Đang dùng" /></label></td>
      <td className="space-x-2">
        <button className={ui.small} disabled={busy} onClick={() => start(async () => { setOk(false); const x = await updateSpaResource(r.id, { capacity: cap, isVip: vip, isActive: active }); setErr(x.error); setOk(!x.error); })}>Lưu</button>
        {ok && <span className="text-xs text-success">Đã lưu</span>}
        {err && <span className="text-xs text-destructive">{err}</span>}
      </td>
    </tr>
  );
}
