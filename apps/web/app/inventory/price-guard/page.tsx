import { AddSheet } from '@/components/pms/add-sheet';
import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { fmtDate, fmtDateTime } from '@lc/shared';
import { vnd, type Me, type Property, type StockItem, type Supplier } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { CeilingForm, DecideHold, PriceTry, VoidCeiling } from './client';

type Hold = {
  id: string; stage: string; stageLabel: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; statusLabel: string; unitPrice: string; ceiling: string | null; avgCost: string | null; varianceBp: number | null;
  reasonLabels: string[]; requestedBy: string; requestedAt: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null; stockDocId: string | null; poLineId: string | null;
  item: { code: string; name: string; unit: string } | null; supplier: { code: string; name: string } | null; order: { id: string; orderNo: string; status: string } | null;
};
type Ceiling = { id: string; maxUnitPrice: string; validFrom: string; validTo: string | null; contractRef: string; createdBy: string; voidedAt: string | null; item: { code: string; name: string; unit: string } | null; supplier: { code: string; name: string } | null };

const ROLE_AT = (me: Me, pid: string | null, roles: string[]) => me.roles.some((r) => (pid === null ? r.propertyId === null : r.propertyId === null || r.propertyId === pid) && (roles.includes(r.role) || r.role === 'ADMIN'));
const STATUS_VARIANT = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'destructive' } as const;
const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const pct = (bp: number | null) => (bp === null ? '' : `${bp > 0 ? '+' : ''}${String(Math.round(bp) / 100).replace('.', ',')}%`);

/**
 * Phase 135: chặn giá mua bất thường. Dòng đơn mua, nhận hàng, phiếu nhập trực tiếp có giá vượt trần hợp đồng
 * hoặc cao hơn bình quân 90 ngày quá ngưỡng bị giữ; chỉ quản trị hệ thống, kế toán trưởng duyệt.
 */
export default async function PriceGuardPage(props0: { searchParams: Promise<{ property?: string; status?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => ROLE_AT(me, p.id, ['ACCOUNTANT', 'MANAGER', 'STOREKEEPER']));
  if (!mine.length) return <EmptyState title="Cần quyền kho, kế toán hoặc quản lý" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const status = ['PENDING', 'APPROVED', 'REJECTED'].includes(searchParams.status ?? '') ? searchParams.status! : searchParams.status === 'all' ? '' : 'PENDING';
  const canDecide = ROLE_AT(me, pid, ['ACCOUNTANT', 'MANAGER']) && hasPermAt(me, 'PC.PRICE.OVERRIDE', pid);
  const finance = ROLE_AT(me, pid, ['ACCOUNTANT', 'MANAGER']);
  const canCeiling = ROLE_AT(me, null, ['ACCOUNTANT', 'MANAGER']) && hasPermAt(me, 'PC.PRICE.CEILING');
  let holds: Hold[] = [];
  let ceilings: Ceiling[] = [];
  let suppliers: Supplier[] = [];
  let items: StockItem[] = [];
  try {
    [holds, ceilings, suppliers, items] = await Promise.all([
      api<Hold[]>(`/properties/${pid}/price-holds${status ? `?status=${status}` : ''}`),
      finance ? api<Ceiling[]>('/price-ceilings') : Promise.resolve([] as Ceiling[]),
      finance ? api<Supplier[]>('/accounting/suppliers').catch(() => [] as Supplier[]) : Promise.resolve([] as Supplier[]),
      finance ? api<StockItem[]>('/stock-items').catch(() => [] as StockItem[]) : Promise.resolve([] as StockItem[]),
    ]);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được dòng giữ giá.'}</Alert>;
  }
  const sOpts = suppliers.filter((s) => s.isActive).map((s) => ({ id: s.id, code: s.code, name: s.name }));
  const iOpts = items.filter((i) => i.isActive).map((i) => ({ id: i.id, code: i.code, name: i.name }));
  const tab = (s: string, label: string) => (
    <Link key={s} href={`/inventory/price-guard?property=${pid}&status=${s || 'all'}`} className={cn('rounded-md px-2.5 py-1', (status || 'all') === (s || 'all') ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>{label}</Link>
  );

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Chặn giá mua bất thường" description="Đơn mua, nhận hàng và phiếu nhập trực tiếp từ nhà cung cấp được so với giá trần theo hợp đồng và giá bình quân các lần nhập 90 ngày. Vượt trần hoặc tăng quá ngưỡng thì giữ lại; quản trị hệ thống hoặc kế toán trưởng duyệt mới nhận hàng được." />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {mine.length > 1 && (
          <FilterForm className="flex items-center gap-2">
            <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className={cn(ui.input, 'w-56')}>{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
            <input type="hidden" name="status" value={status || 'all'} />
          </FilterForm>
        )}
        <nav className="flex gap-1" aria-label="Lọc trạng thái">{[tab('PENDING', 'Chờ duyệt'), tab('APPROVED', 'Đã duyệt'), tab('REJECTED', 'Đã từ chối'), tab('', 'Tất cả')]}</nav>
      </div>

      <section className="space-y-2">
        {holds.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Không có dòng giữ giá nào{status === 'PENDING' ? ' đang chờ duyệt' : ''}.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mặt hàng, nhà cung cấp</th><th>Bước</th><th className="text-right">Giá</th><th className="text-right">Trần</th><th className="text-right">Bình quân</th><th>Lý do giữ</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {holds.map((h) => (
                  <tr key={h.id} className="border-t border-border align-top">
                    <td className="py-1.5">{h.item ? `${h.item.code} ${h.item.name}` : ''}<span className="block text-xs text-muted-foreground">{h.supplier ? `${h.supplier.code} ${h.supplier.name}` : ''}</span></td>
                    <td className="text-xs">{h.stageLabel}{h.order && <Link className="block underline underline-offset-4" href={`/inventory?tab=orders&property=${pid}`}>{h.order.orderNo}</Link>}<span className="block text-muted-foreground">{h.requestedBy}, {fmtDateTime(h.requestedAt)}</span></td>
                    <td className="text-right font-medium tabular-nums">{vnd(h.unitPrice)}</td>
                    <td className="text-right tabular-nums">{h.ceiling ? vnd(h.ceiling) : ''}</td>
                    <td className="text-right tabular-nums">{h.avgCost ? vnd(h.avgCost) : ''}<span className="block text-xs text-muted-foreground">{pct(h.varianceBp)}</span></td>
                    <td className="text-xs">{h.reasonLabels.join(', ')}</td>
                    <td><Badge variant={STATUS_VARIANT[h.status]}>{h.statusLabel}</Badge>{h.decidedBy && <span className="block text-xs text-muted-foreground">{h.decidedBy}: {h.decisionNote}</span>}{h.stockDocId && <span className="block text-xs text-muted-foreground">Đã dùng cho phiếu nhập</span>}</td>
                    <td>{h.status === 'PENDING' && canDecide ? <DecideHold id={h.id} subject={`${h.item?.code ?? ''} giá ${vnd(h.unitPrice)} ₫`} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!canDecide && holds.some((h) => h.status === 'PENDING') && <p className="text-xs text-muted-foreground">Duyệt giá do quản trị hệ thống hoặc kế toán trưởng quyết. Báo người có quyền vào trang này để quyết.</p>}
      </section>

      {finance && (
        <section className="space-y-2">
          <h2 className="font-semibold">Thử giá trước khi lập đơn</h2>
          <PriceTry propertyId={pid} suppliers={sOpts} items={iOpts} />
        </section>
      )}

      {finance && (
        <section className="space-y-3">
          <h2 className="font-semibold">Giá trần theo hợp đồng, bảng giá</h2>
          <p className="text-sm text-muted-foreground">Giá trần áp cho mọi cơ sở. Có nhiều dòng còn hiệu lực thì lấy giá thấp nhất. Không sửa giá trần: ngừng dòng cũ rồi thêm dòng mới để giữ lịch sử.</p>
          {canCeiling && <AddSheet label="Thêm giá trần"><CeilingForm suppliers={sOpts} items={iOpts} today={vnToday()} /></AddSheet>}
          {ceilings.length === 0 ? <p className={ui.empty}>Chưa khai giá trần nào.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mặt hàng</th><th>Nhà cung cấp</th><th className="text-right">Giá trần</th><th>Hiệu lực</th><th>Hợp đồng</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {ceilings.map((c) => (
                  <tr key={c.id} className={cn('border-t border-border', c.voidedAt && 'text-muted-foreground line-through')}>
                    <td className="py-1.5">{c.item ? `${c.item.code} ${c.item.name}` : ''}</td>
                    <td>{c.supplier ? `${c.supplier.code} ${c.supplier.name}` : ''}</td>
                    <td className="text-right tabular-nums">{vnd(c.maxUnitPrice)}{c.item && <span className="text-xs text-muted-foreground"> /{c.item.unit}</span>}</td>
                    <td className="text-xs tabular-nums">{fmtDate(c.validFrom)} – {c.validTo ? fmtDate(c.validTo) : 'không hạn'}</td>
                    <td className="text-xs">{c.contractRef}</td>
                    <td>{!c.voidedAt && canCeiling && <VoidCeiling id={c.id} />}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>
      )}
    </div>
  );
}
