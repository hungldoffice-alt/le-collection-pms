import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import type { Coverage, HealthRow, SpareRow } from '../types';
import { SparesEditor, WarrantyForm } from './spares-client';
import { ui } from '@/lib/ui';

type Item = { id: string; code: string; name: string; unit: string };
type Supplier = { id: string; code: string; name: string };

/** Phase 107: phụ tùng thiết yếu theo thiết bị (tồn tối thiểu) và bảo hành, thời gian hãng phản hồi */
export default async function SparesPage(props0: { searchParams: Promise<{ p?: string; property?: string; a?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'HK.MAINT', p.id) || hasPermAt(me, 'HK.SPARES', p.id));
  if (!mine.length) return <EmptyState title="Chỉ kỹ thuật, thủ kho và quản lý xem phụ tùng thiết bị" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const canEdit = hasPermAt(me, 'HK.SPARES', pid);
  const [rows, health] = await Promise.all([api<SpareRow[]>(`/properties/${pid}/spare-parts`), api<HealthRow[]>(`/properties/${pid}/equipment-health`).catch(() => [] as HealthRow[])]);
  const assets = health.map((h) => ({ id: h.assetId, code: h.code, name: h.name }));
  for (const r of rows) if (!assets.some((a) => a.id === r.asset.id)) assets.push({ id: r.asset.id, code: r.asset.code, name: r.asset.name });
  const sel = assets.find((a) => a.id === searchParams.a);
  const [cov, items, suppliers] = sel && canEdit
    ? await Promise.all([api<Coverage>(`/properties/${pid}/assets/${sel.id}/coverage`), api<Item[]>('/stock-items').catch(() => [] as Item[]), api<Supplier[]>('/suppliers').catch(() => [] as Supplier[])])
    : [null, [] as Item[], [] as Supplier[]];
  const short = rows.filter((r) => r.shortfall > 0).length;
  return (
    <div className="max-w-6xl space-y-5">
      <Link href={`/maintenance?property=${pid}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Bảo trì thiết bị</Link>
      <PageHeader title="Phụ tùng, bảo hành" description="Mỗi thiết bị trọng yếu khai báo phụ tùng phải luôn có trong kho của cơ sở (tối thiểu 1). Thiếu thì hệ thống báo kỹ thuật và thủ kho mỗi ngày. Báo hỏng thiết bị còn bảo hành thì phiếu ghi hạn hãng phải phản hồi." />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        {canEdit && (
          <select name="a" aria-label="Thiết bị" defaultValue={sel?.id ?? ''} className="rounded-md border border-border bg-background px-2 py-1">
            <option value="">Chọn thiết bị để khai báo</option>
            {assets.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
          </select>
        )}
      </FilterForm>
      {sel && cov && (
        <section className="space-y-3 rounded-lg border border-border p-4">
          <h2 className="font-medium">{cov.asset.code} {cov.asset.name}{cov.asset.serialNo ? ` · số máy ${cov.asset.serialNo}` : ''}</h2>
          <WarrantyForm pid={pid} assetId={sel.id} suppliers={suppliers} w={cov.warranty} />
          <SparesEditor pid={pid} assetId={sel.id} items={items} current={cov.spares} />
        </section>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">Phụ tùng theo thiết bị {short > 0 && <span className="ml-2 text-sm text-destructive">{short} mã dưới mức tối thiểu</span>}</h2>
        {rows.length ? (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Thiết bị</th><th className="px-3 py-2">Phụ tùng</th><th className="px-3 py-2 text-right">Tối thiểu</th><th className="px-3 py-2 text-right">Tồn kho cơ sở</th><th className="px-3 py-2 text-right">Thiếu</th><th className="px-3 py-2">Ghi chú</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-3 py-2">{r.asset.code} {r.asset.name}</td>
                    <td className="px-3 py-2">{r.item.code} {r.item.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.minSpareQty} {r.item.unit}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.onHand}</td>
                    <td className={cn('px-3 py-2 text-right tabular-nums', r.shortfall > 0 && 'font-medium text-destructive')}>{r.shortfall || '—'}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{r.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className={ui.empty}>Chưa khai báo phụ tùng cho thiết bị nào.</p>}
      </section>
    </div>
  );
}
