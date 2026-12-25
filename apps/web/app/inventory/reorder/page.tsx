import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { BufferForm, RemoveBuffer } from './reorder-client';

type Row = { item: { id: string; code: string; name: string; unit: string }; leadDays: number; onHand: number; onOrder: number; avgDailyIssue: number; occRoomsInWindow: number; basis: 'PAR_OTB' | 'HISTORY'; reorderPoint: number; suggestedQty: number; belowPoint: boolean; peakBufferBp: number };
type Buffer = { id: string; name: string; startDate: string; endDate: string; multiplierBp: number; reason: string | null };
type Rep = { businessDate: string; horizon?: string; config: { transitDays: number; safetyDays: number; cycleDays: number }; seasons?: Buffer[]; items: Row[] };
const n = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 3 });

/** Phase 73: điểm đặt hàng động theo phòng đã đặt, ngày hàng đi đường ra đảo và mùa */
export default async function ReorderPage(props0: { searchParams: Promise<{ p?: string; property?: string; all?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'IV.ITEM', p.id) || hasPermAt(me, 'IV.DOC', p.id) || hasPermAt(me, 'IV.REORDER', p.id));
  if (!mine.length) return <EmptyState title="Chỉ kho, kế toán kho, quản lý xem được điểm đặt hàng" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const all = searchParams.all === '1';
  const rep = await api<Rep>(`/properties/${pid}/stock/dynamic-reorder${all ? '' : '?onlyBelow=1'}`);
  const canBuf = hasPermAt(me, 'IV.REORDER', pid);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Điểm đặt hàng động" description={`Nhu cầu trong ${rep.config.transitDays} ngày hàng đi đường (hoặc số ngày khai riêng cho mặt hàng) cộng ${rep.config.safetyDays} ngày an toàn, tính từ ngày kinh doanh ${fmtDate(rep.businessDate)}: mặt hàng có định mức thì lấy định mức × phòng có khách đã đặt, chưa có định mức thì lấy bình quân xuất 30 ngày; nhân hệ số mùa. Đề xuất đủ dùng thêm ${rep.config.cycleDays} ngày, đã trừ tồn và hàng đang về. Chỉ là đề xuất, không tự lập đơn mua.`} />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <label className="flex items-center gap-1"><input type="checkbox" name="all" value="1" defaultChecked={all} /> Hiện cả hàng còn đủ</label>
        <a href={`/inventory/rebalance?property=${pid}`} className="text-primary underline-offset-2 hover:underline">Hàng cơ sở cùng cụm chuyển được</a>
      </FilterForm>
      {rep.items.length === 0 ? <p className="text-sm text-muted-foreground">Không có mặt hàng nào dưới điểm đặt hàng.</p> : (
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground"><tr><th className="py-1">Mặt hàng</th><th className="text-right">Ngày đi đường</th><th>Cách tính</th><th className="text-right">Tồn</th><th className="text-right">Đang về</th><th className="text-right">Điểm đặt</th><th className="text-right">Đề xuất đặt</th></tr></thead>
          <tbody>
            {rep.items.map((r) => (
              <tr key={r.item.id} className="border-t border-border">
                <td className="py-1"><span className="font-mono text-xs text-muted-foreground">{r.item.code}</span> {r.item.name}</td>
                <td className="text-right tabular-nums">{r.leadDays}</td>
                <td className="text-xs text-muted-foreground">{r.basis === 'PAR_OTB' ? `Định mức × ${r.occRoomsInWindow} phòng-đêm đã đặt` : `Bình quân ${n(r.avgDailyIssue)} / ngày`}{r.peakBufferBp > 10000 ? `, mùa +${(r.peakBufferBp - 10000) / 100}%` : ''}</td>
                <td className="text-right tabular-nums">{n(r.onHand)} {r.item.unit}</td>
                <td className="text-right tabular-nums">{n(r.onOrder)}</td>
                <td className="text-right tabular-nums">{n(r.reorderPoint)}</td>
                <td className={cn('text-right font-medium tabular-nums', r.belowPoint && 'text-destructive')}>{r.suggestedQty ? `${n(r.suggestedQty)} ${r.item.unit}` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">Mùa đệm tồn kho</h2>
        <p className="text-sm text-muted-foreground">Mùa mưa, biển động tàu dễ hoãn chuyến: cộng thêm phần trăm nhu cầu trong các ngày thuộc mùa. Mùa chồng nhau thì lấy mức cao nhất.</p>
        {(rep.seasons ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Chưa khai mùa nào.</p> : (
          <ul className="divide-y divide-border text-sm">
            {(rep.seasons ?? []).map((b) => <li key={b.id} className="flex items-center justify-between py-1"><span>{b.name}: {fmtDate(b.startDate)} – {fmtDate(b.endDate)}, +{(b.multiplierBp - 10000) / 100}%{b.reason ? ` (${b.reason})` : ''}</span>{canBuf && <RemoveBuffer pid={pid} id={b.id} />}</li>)}
          </ul>
        )}
        {canBuf && <BufferForm pid={pid} today={rep.businessDate} />}
      </section>
    </div>
  );
}
