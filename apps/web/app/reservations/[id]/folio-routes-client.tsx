'use client';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { DEPARTMENTS, ROUTE_ROOM_GROUP } from '@lc/shared';
import { useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import { dmyHm } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addFolioRoute, endFolioRoute, folioRoutes, type FolioRoute } from '../actions';

/** Nhóm chọn trong quy tắc: "Tiền phòng" gồm đêm phòng, giường phụ, nhận sớm, trả muộn */
const ROOM_KEY = 'ROOM_GROUP';
const PICKS: { key: string; label: string; codes: string[] }[] = [
  { key: ROOM_KEY, label: 'Tiền phòng (cả giường phụ, nhận sớm, trả muộn)', codes: ROUTE_ROOM_GROUP },
  ...(['FB_FOOD', 'FB_BEVERAGE', 'FB_ALCOHOL', 'MINIBAR', 'SPA', 'LAUNDRY', 'TRANSFER', 'TOUR', 'DAMAGE', 'MISC'] as const).map((c) => ({ key: c, label: DEPARTMENTS[c].name, codes: [c] })),
];
const NEW = '__new__';

/**
 * Định tuyến folio của đặt phòng: chọn loại khoản nào tự ghi vào folio nào (công ty trả tiền phòng, khách tự trả minibar…).
 * Áp cho khoản ghi tự động từ lúc đặt: đêm phòng ở kiểm toán đêm, minibar, bồi thường, F&B ghi phòng, spa, giặt là, dịch vụ.
 */
export function FolioRoutesPanel({ resId, folios, editable }: { resId: string; folios: { id: string; label: string; status: string }[]; /** đặt phòng còn mở (chưa đến, đang ở) */ editable: boolean }) {
  const router = useRouter();
  const ask = useConfirm();
  const allow = useCan();
  const canEdit = editable && allow('CH.TRANSFER');
  const [rules, setRules] = useState<FolioRoute[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const targets = folios.slice(1).filter((f) => f.status === 'OPEN');
  const [target, setTarget] = useState(targets[0]?.id ?? NEW);
  const [label, setLabel] = useState('Công ty');
  const [picked, setPicked] = useState<Set<string>>(new Set([ROOM_KEY]));
  const [all, setAll] = useState(false);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const x = await folioRoutes(resId);
    if (x.error) setErr(x.error);
    else setRules(x.data ?? []);
  }, [resId]);
  useEffect(() => { void load(); }, [load]);

  const active = (rules ?? []).filter((r) => !r.endedAt);
  const ended = (rules ?? []).filter((r) => r.endedAt);
  if (!canEdit && rules !== null && rules.length === 0) return null;

  const toggle = (k: string) => setPicked((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const save = async () => {
    const departments = [...new Set(PICKS.filter((p) => picked.has(p.key)).flatMap((p) => p.codes))];
    const dest = target === NEW ? `folio mới "${label.trim()}"` : `folio ${targets.find((t) => t.id === target)?.label ?? ''}`;
    const what = all ? 'mọi khoản' : PICKS.filter((p) => picked.has(p.key)).map((p) => p.label.split(' (')[0].toLowerCase()).join(', ');
    if (!(await ask({ action: 'ch.route', subject: `${what} → ${dest}` }))) return;
    start(async () => {
      setErr('');
      const x = await addFolioRoute(resId, { ...(target === NEW ? { newFolioLabel: label.trim() } : { targetFolioId: target }), ...(all ? { allDepartments: true } : { departments }), note: note.trim() || undefined });
      if (x.error) return setErr(x.error);
      setAdding(false);
      setNote('');
      await load();
      router.refresh();
    });
  };
  const end = async (r: FolioRoute) => {
    if (!(await ask({ action: 'ch.route_end', subject: `${r.departmentNames.join(', ')} → folio ${r.targetFolio.label}` }))) return;
    start(async () => {
      setErr('');
      const x = await endFolioRoute(resId, r.id);
      if (x.error) return setErr(x.error);
      await load();
    });
  };

  return (
    <section className="rounded-xl border bg-card p-4" aria-labelledby="folio-routes-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="folio-routes-h" className="font-medium">Định tuyến folio</h2>
        {canEdit && !adding && <button className={ui.small} onClick={() => setAdding(true)}>Thêm quy tắc</button>}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Khoản ghi tự động (đêm phòng, minibar, ăn uống ghi phòng, spa, giặt là, dịch vụ) tự vào folio đã chọn. Đoàn có folio tổng thì theo quy tắc của đoàn trước. Khoản đã ghi thì dùng &quot;Chuyển dòng&quot;.</p>
      {rules === null && !err && <p className="mt-2 text-sm text-muted-foreground">Đang tải…</p>}
      {rules !== null && active.length === 0 && !adding && <p className="mt-2 text-sm text-muted-foreground">Chưa có quy tắc: mọi khoản về folio chính của khách.</p>}
      {active.length > 0 && (
        <ul className="mt-2 space-y-2 text-sm">
          {active.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2">
              <span>
                <b>{r.departmentNames.join(', ')}</b> → folio <b>{r.targetFolio.label}</b>
                {r.targetFolio.status !== 'OPEN' && <span className="text-destructive"> (folio đã đóng: khoản về lại folio khách)</span>}
                <span className="block text-xs text-muted-foreground">{r.createdBy}, {dmyHm(r.createdAt)}{r.note ? ` · ${r.note}` : ''}</span>
              </span>
              {canEdit && <button className={ui.small} disabled={busy} onClick={() => end(r)}>Kết thúc</button>}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <div className="mt-3 space-y-3 rounded-lg border p-3">
          <label className="block text-sm">
            Ghi vào folio
            <select className={cn(ui.input, 'mt-1')} value={target} onChange={(e) => setTarget(e.target.value)}>
              {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              <option value={NEW}>Mở folio mới…</option>
            </select>
          </label>
          {target === NEW && <input className={ui.input} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Tên folio mới, ví dụ Công ty ABC" aria-label="Tên folio mới" maxLength={60} />}
          <fieldset className="text-sm">
            <legend className="mb-1">Loại khoản</legend>
            <label className="mb-1 flex items-center gap-2"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Mọi khoản</label>
            {!all && (
              <div className="grid gap-1 sm:grid-cols-2">
                {PICKS.map((p) => <label key={p.key} className="flex items-center gap-2"><input type="checkbox" checked={picked.has(p.key)} onChange={() => toggle(p.key)} /> {p.label}</label>)}
              </div>
            )}
          </fieldset>
          <input className={ui.input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú (không bắt buộc), ví dụ theo hợp đồng công ty" aria-label="Ghi chú" maxLength={200} />
          <div className="flex flex-wrap gap-2">
            <button className={ui.primary} disabled={busy || (!all && picked.size === 0) || (target === NEW && label.trim().length < 2)} onClick={save}>Lưu quy tắc</button>
            <button className={ui.ghost} disabled={busy} onClick={() => setAdding(false)}>Huỷ</button>
          </div>
        </div>
      )}
      {ended.length > 0 && (
        <details className="mt-3 text-xs text-muted-foreground">
          <summary className="cursor-pointer">Quy tắc đã kết thúc ({ended.length})</summary>
          <ul className="mt-1 space-y-1">
            {ended.map((r) => <li key={r.id}>{r.departmentNames.join(', ')} → {r.targetFolio.label} · {r.createdBy} {dmyHm(r.createdAt)} → {r.endedBy} {dmyHm(r.endedAt!)}</li>)}
          </ul>
        </details>
      )}
      {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
    </section>
  );
}
