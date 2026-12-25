'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useCan } from '@/components/pms/access';
import type { WalkPlan } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { saveWalkPlan } from '../reservations/actions';

/** Phase 118: cụm địa lý và thứ tự cơ sở chị em nhận khách khi bán vượt phải chuyển khách (quản lý cơ sở) */
export function WalkPlanForm({ propertyId, plan }: { propertyId: string; plan: WalkPlan }) {
  const can = useCan();
  const router = useRouter();
  const [cluster, setCluster] = useState(plan.cluster ?? '');
  const [list, setList] = useState(plan.sisters.map((s) => ({ propertyId: s.propertyId, name: s.name, note: s.note ?? '' })));
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const editable = can('RM.WALK.PLAN', propertyId);
  const left = plan.candidates.filter((c) => !list.some((x) => x.propertyId === c.propertyId));
  const move = (i: number, d: -1 | 1) => setList((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const save = () => start(async () => {
    const r = await saveWalkPlan(propertyId, { cluster: cluster.trim().toUpperCase(), sisters: list.map((x) => ({ propertyId: x.propertyId, note: x.note.trim() || undefined })) });
    setMsg(r.error ?? 'Đã lưu');
    if (!r.error) router.refresh();
  });
  return (
    <div className="space-y-2">
      <label className="block text-xs text-muted-foreground">Cụm (cơ sở cùng khu vực, chuyển khách được cho nhau)
        <input className={cn(ui.input, 'w-48')} value={cluster} disabled={!editable} onChange={(e) => setCluster(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))} placeholder="PHU_QUOC" />
      </label>
      {list.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có cơ sở nhận khách: chưa mở bán vượt được.</p> : (
        <ol className="space-y-1 text-sm">
          {list.map((x, i) => (
            <li key={x.propertyId} className="flex flex-wrap items-center gap-2">
              <span className="w-6 text-right tabular-nums">{i + 1}.</span>
              <span className="min-w-32 font-medium">{x.name}</span>
              {editable ? (
                <>
                  <input aria-label={`Ghi chú ${x.name}`} className={cn(ui.input, 'w-56')} value={x.note} onChange={(e) => setList((l) => l.map((y) => (y.propertyId === x.propertyId ? { ...y, note: e.target.value } : y)))} placeholder="Ghi chú (khoảng cách, hạng tương đương…)" />
                  <button className={ui.small} onClick={() => move(i, -1)} disabled={i === 0} aria-label="Lên">↑</button>
                  <button className={ui.small} onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label="Xuống">↓</button>
                  <button className={ui.small} onClick={() => setList((l) => l.filter((y) => y.propertyId !== x.propertyId))}>Bỏ</button>
                </>
              ) : x.note && <span className="text-xs text-muted-foreground">{x.note}</span>}
            </li>
          ))}
        </ol>
      )}
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          {left.length > 0 && (
            <select aria-label="Thêm cơ sở" className={cn(ui.input, 'w-56')} value="" onChange={(e) => { const c = left.find((x) => x.propertyId === e.target.value); if (c) setList((l) => [...l, { propertyId: c.propertyId, name: c.name, note: '' }]); }}>
              <option value="">+ Thêm cơ sở chị em…</option>
              {left.map((c) => <option key={c.propertyId} value={c.propertyId}>{c.name}{c.cluster ? '' : ' (chưa thuộc cụm)'}</option>)}
            </select>
          )}
          <GuardButton className={ui.primary} disabled={pending} missing={[!/^[A-Z0-9_]{2,30}$/.test(cluster) && 'mã cụm hợp lệ']} onClick={save}>Lưu kế hoạch</GuardButton>
          {msg && <span className="text-xs text-muted-foreground" role="status">{msg}</span>}
        </div>
      )}
    </div>
  );
}
