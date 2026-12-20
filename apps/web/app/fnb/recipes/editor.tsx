'use client';
import { useState, useTransition } from 'react';
import type { StockItem } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { saveRecipe } from './actions';

type Line = { itemId: string; qty: string };

/** Định mức nguyên liệu cho một món: mỗi dòng là lượng hàng kho (theo đơn vị tính của kho) cho 1 phần */
export function RecipeEditor({ menuItemId, initial, items, canEdit }: { menuItemId: string; initial: Line[]; items: StockItem[]; canEdit: boolean }) {
  const [rows, setRows] = useState<Line[]>(initial.length ? initial : [{ itemId: '', qty: '' }]);
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const [busy, start] = useTransition();
  const used = new Set(rows.map((r) => r.itemId));
  const set = (i: number, p: Partial<Line>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const filled = rows.filter((r) => r.itemId && r.qty);
  return (
    <div className="space-y-2 text-sm">
      {rows.map((r, i) => {
        const it = items.find((x) => x.id === r.itemId);
        return (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select className={cn(ui.input, 'min-w-64 flex-1')} disabled={!canEdit} value={r.itemId} onChange={(e) => set(i, { itemId: e.target.value })} aria-label="Nguyên liệu">
              <option value="">Chọn nguyên liệu</option>
              {items.filter((x) => x.id === r.itemId || !used.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name} ({x.unit})</option>)}
            </select>
            <input className={cn(ui.input, 'w-28')} disabled={!canEdit} inputMode="decimal" placeholder="Định lượng" aria-label="Định lượng" value={r.qty} onChange={(e) => set(i, { qty: e.target.value.replace(',', '.').replace(/[^\d.]/g, '') })} />
            <span className="w-14 text-muted-foreground">{it?.unit ?? ''}</span>
            {canEdit && <button type="button" className={ui.small} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Bỏ</button>}
          </div>
        );
      })}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={ui.small} onClick={() => setRows([...rows, { itemId: '', qty: '' }])}>Thêm nguyên liệu</button>
          <button className={ui.primary} disabled={busy} onClick={() => start(async () => { setOk(false); const r = await saveRecipe(menuItemId, filled); setErr(r.error); setOk(!r.error); })}>Lưu định mức</button>
          {ok && <span className="text-success">Đã lưu</span>}
          {err && <span className="text-destructive">{err}</span>}
        </div>
      )}
    </div>
  );
}
