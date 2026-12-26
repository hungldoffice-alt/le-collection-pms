import { ChipsGate } from '@/components/pms/chips-gate';
import { FilterForm } from '@/components/pms/filter-form';
import { DateInput } from '@/components/pms/date-input';
import Link from 'next/link';
import type { BudgetBoard, BudgetView, Me, Property, PurchaseOrderRow, PurchaseRequestRow, SoleSourceRow, StockBalanceRow, StockDocRow, StockItem, Supplier, VendorScorecard, Warehouse } from '@/lib/api';
import { hasPermAt } from '@/lib/perm';
import { api } from '@/lib/server-api';
import { ActionBar, EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { StatusBadge } from '@/components/pms/status';
import { propertyShort } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';
import { DEPTS, DOC_VI, GROUP_VI } from './labels';
import { CancelOrderButton, DocDialog, ItemDialog, OrderDialog, ReceiveDialog, RequestActions, RequestDialog, WarehouseDialog } from './inventory-client';
import { BudgetForm, OverrideActions, QuotePanel, SoleSourceDecide, SoleSourceDialog } from './procurement-client';
import { soleSourceLabel } from './sole-source';

const TABS = [
  ['stock', 'Tồn kho'],
  ['docs', 'Phiếu kho'],
  ['requests', 'Yêu cầu mua'],
  ['orders', 'Đơn mua'],
  ['budget', 'Ngân sách'],
  ['vendors', 'Nhà cung cấp'],
  ['items', 'Danh mục'],
] as const;
type Tab = (typeof TABS)[number][0];
type SP = { tab?: string; property?: string; warehouse?: string; from?: string; to?: string; type?: string };
const qty = (s: string) => Number(s).toLocaleString('vi-VN', { maximumFractionDigits: 4 });
const deptVi = (d: string | null) => DEPTS.find(([k]) => k === d)?.[1] ?? d ?? '';

/** Kho và mua hàng (theo Smile BO): tồn kho theo kho, phiếu nhập/xuất/chuyển/kiểm kê, yêu cầu mua, đơn mua, danh mục */
export default async function InventoryPage(props0: { searchParams: Promise<SP> }) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const has = (roles: string[], pid?: string | null) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || pid === undefined || r.propertyId === pid)));
  const canStore = has(['STOREKEEPER', 'ACCOUNTANT', 'MANAGER']);
  const canBuy = has(['ACCOUNTANT', 'MANAGER']);
  const tab: Tab = (TABS.some(([k]) => k === sp.tab) ? sp.tab : 'stock') as Tab;
  const pid = props.some((p) => p.id === sp.property) ? sp.property! : '';
  const pq = pid ? `propertyId=${pid}` : '';
  const bd = (props.find((p) => p.id === pid) ?? props[0])?.businessDate.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  const from = sp.from ?? `${bd.slice(0, 7)}-01`;
  const to = sp.to ?? bd;

  const [warehouses, items, balances, suppliers] = await Promise.all([
    api<Warehouse[]>(`/warehouses?${pq}`).catch(() => [] as Warehouse[]),
    api<StockItem[]>(`/stock-items${tab === 'items' ? '?all=1' : ''}`).catch(() => [] as StockItem[]),
    api<StockBalanceRow[]>(`/stock/balances?${pq}`).catch(() => [] as StockBalanceRow[]),
    api<Supplier[]>('/accounting/suppliers').catch(() => [] as Supplier[]),
  ]);
  const activeItems = items.filter((i) => i.isActive);
  const itemName = (id: string) => items.find((i) => i.id === id);
  const whName = (id: string) => warehouses.find((w) => w.id === id);
  const href = (patch: Partial<SP>) => `/inventory?${new URLSearchParams(Object.entries({ tab, property: pid, ...patch }).filter(([, v]) => v) as [string, string][])}`;
  const scopeProps = props.filter((p) => !pid || p.id === pid);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Kho và mua hàng"
        description="Giá xuất bình quân gia quyền. Mỗi phiếu ghi tồn kho và sổ cái cùng lúc; ghi rồi không sửa, sai thì huỷ phiếu."
        actionsFrom="sm"
        actions={
          canStore && warehouses.length > 0 && tab !== 'requests' && tab !== 'orders' ? (
            <div className="flex flex-wrap gap-2">
              {(['RECEIPT', 'ISSUE', 'TRANSFER', 'COUNT'] as const).map((t) => <DocDialog key={t} type={t} warehouses={warehouses} items={activeItems} suppliers={suppliers} balances={balances} defaultWarehouse={sp.warehouse} />)}
            </div>
          ) : undefined
        }
      />
      <ChipsGate sample="?property=x"><div className="flex flex-wrap items-center gap-2 text-sm">
        <Link href={href({ property: '', warehouse: '' })} className={cn('rounded-full border px-3 py-1', !pid && 'border-primary bg-primary text-primary-foreground')}>Tất cả cơ sở</Link>
        {props.map((p) => <Link key={p.id} href={href({ property: p.id, warehouse: '' })} className={cn('rounded-full border px-3 py-1', pid === p.id && 'border-primary bg-primary text-primary-foreground')}>{p.name}</Link>)}
      </div></ChipsGate>
      <LinkTabs active={tab} items={TABS.map(([k, label]) => ({ key: k, label, href: `/inventory?${new URLSearchParams({ tab: k, ...(pid ? { property: pid } : {}) })}` }))} />
      {/* Điện thoại: Xuất dùng và Nhập kho nằm ở thanh nút dưới đáy màn hình; hai loại phiếu ít dùng hơn đặt ở đây để không mất */}
      {canStore && warehouses.length > 0 && (tab === 'stock' || tab === 'docs') && (
        <div className="flex flex-wrap gap-2 sm:hidden">
          {(['TRANSFER', 'COUNT'] as const).map((t) => <DocDialog key={t} type={t} warehouses={warehouses} items={activeItems} suppliers={suppliers} balances={balances} defaultWarehouse={sp.warehouse} />)}
        </div>
      )}

      {tab === 'stock' && <StockTab balances={balances.filter((b) => !sp.warehouse || b.warehouseId === sp.warehouse)} warehouses={warehouses} active={sp.warehouse} href={href} />}
      {tab === 'docs' && <DocsTab q={`from=${from}&to=${to}${pq ? `&${pq}` : ''}${sp.type ? `&type=${sp.type}` : ''}`} from={from} to={to} type={sp.type} pid={pid} whName={whName} />}
      {tab === 'requests' && <RequestsTab pq={pq} me={me} has={has} canBuy={canBuy} props={scopeProps} items={activeItems} itemName={itemName} warehouses={warehouses} suppliers={suppliers} lowItems={balances.filter((b) => b.low).map((b) => b.item.id)} today={bd} />}
      {tab === 'orders' && <OrdersTab pq={pq} me={me} canBuy={canBuy} canStore={canStore} items={items} itemName={itemName} warehouses={warehouses} suppliers={suppliers} whName={whName} props={scopeProps} />}
      {tab === 'budget' && <BudgetTab pid={pid} me={me} href={href} />}
      {tab === 'vendors' && <VendorsTab pid={pid} me={me} props={scopeProps} suppliers={suppliers} />}
      {canStore && warehouses.length > 0 && (tab === 'stock' || tab === 'docs') && (
        <>
          <div className="h-16 sm:hidden" aria-hidden />
          <ActionBar className="sm:hidden">
            <DocDialog type="ISSUE" warehouses={warehouses} items={activeItems} suppliers={suppliers} balances={balances} defaultWarehouse={sp.warehouse} />
            <DocDialog type="RECEIPT" warehouses={warehouses} items={activeItems} suppliers={suppliers} balances={balances} defaultWarehouse={sp.warehouse} />
          </ActionBar>
        </>
      )}
      {tab === 'items' && (
        <div className="space-y-6">
          <section className="space-y-2">
            <div className="flex items-center justify-between"><h2 className="font-semibold">Mặt hàng</h2>{canStore && <ItemDialog />}</div>
            <Table>
              <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead className="max-lg:min-w-[11rem]">Tên</TableHead><TableHead className="max-lg:min-w-[7rem]">Nhóm</TableHead><TableHead>ĐVT</TableHead><TableHead>TK kho</TableHead><TableHead>TK chi phí</TableHead><TableHead className="text-right">Tồn tối thiểu</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
              <TableBody>
                {items.map((i) => (
                  <TableRow key={i.id} className={cn(!i.isActive && 'text-muted-foreground')}>
                    <TableCell className="font-mono text-xs">{i.code}</TableCell>
                    <TableCell>{i.name}{!i.isActive && <Badge className="ml-2">Ngừng dùng</Badge>}</TableCell>
                    <TableCell>{GROUP_VI[i.group]}</TableCell>
                    <TableCell>{i.unit}</TableCell>
                    <TableCell>{i.inventoryAccount}</TableCell>
                    <TableCell>{i.expenseAccount}</TableCell>
                    <TableCell className="text-right tabular-nums">{i.reorderLevel ? qty(i.reorderLevel) : ''}</TableCell>
                    <TableCell className="text-right">{canStore && <ItemDialog item={i} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
          <section className="space-y-2">
            <div className="flex items-center justify-between"><h2 className="font-semibold">Kho</h2>{canBuy && <WarehouseDialog props={scopeProps.filter((p) => has(['ACCOUNTANT', 'MANAGER'], p.id))} />}</div>
            <Table>
              <TableHeader><TableRow><TableHead>Mã kho</TableHead><TableHead className="max-lg:min-w-[9rem]">Tên</TableHead><TableHead>Cơ sở</TableHead><TableHead className="max-lg:min-w-[8rem]">Bộ phận</TableHead></TableRow></TableHeader>
              <TableBody>{warehouses.map((w) => <TableRow key={w.id}><TableCell className="font-mono text-xs">{w.code}</TableCell><TableCell>{w.name}</TableCell><TableCell className="whitespace-nowrap">{propertyShort(w.propertyId, props)}</TableCell><TableCell>{deptVi(w.usaliDept)}</TableCell></TableRow>)}</TableBody>
            </Table>
          </section>
        </div>
      )}
    </div>
  );
}

function StockTab({ balances, warehouses, active, href }: { balances: StockBalanceRow[]; warehouses: Warehouse[]; active?: string; href: (p: Partial<SP>) => string }) {
  const total = balances.reduce((a, b) => a + BigInt(b.value), 0n);
  const low = balances.filter((b) => b.low);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Giá trị tồn" value={<Money value={total} />} />
        <Stat label="Mặt hàng còn tồn" value={balances.filter((b) => Number(b.qty) > 0).length} />
        <Stat label="Dưới mức tối thiểu" value={low.length} sub={low.length ? 'Nên lập yêu cầu mua' : 'Đủ hàng'} tone={low.length ? 'down' : undefined} />
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <Link href={href({ warehouse: '' })} className={cn('rounded-md border px-2.5 py-1', !active && 'border-primary text-primary')}>Mọi kho</Link>
        {warehouses.map((w) => <Link key={w.id} href={href({ warehouse: w.id })} className={cn('rounded-md border px-2.5 py-1', active === w.id && 'border-primary text-primary')}>{w.code}</Link>)}
      </div>
      {balances.length === 0 ? (
        <EmptyState title="Chưa có hàng trong kho" description="Lập phiếu nhập kho hoặc nhận hàng theo đơn mua để bắt đầu." />
      ) : (
        <Table>
          <TableHeader><TableRow><TableHead>Kho</TableHead><TableHead>Mặt hàng</TableHead><TableHead className="text-right">Tồn</TableHead><TableHead className="text-right">Giá bình quân</TableHead><TableHead className="text-right">Giá trị</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {balances.map((b) => (
              <TableRow key={`${b.warehouseId}:${b.item.id}`}>
                <TableCell className="font-mono text-xs">{b.warehouse.code}</TableCell>
                <TableCell>
                  {b.item.name} <span className="text-xs text-muted-foreground">{b.item.code}</span>
                  {b.low && <Badge variant="warning" className="ml-2">Dưới mức tối thiểu {qty(b.item.reorderLevel!)}</Badge>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{qty(b.qty)} {b.item.unit}</TableCell>
                <TableCell className="text-right"><Money value={b.avgCost} /></TableCell>
                <TableCell className="text-right"><Money value={b.value} /></TableCell>
                <TableCell className="text-right"><Link className="text-sm text-primary underline-offset-4 hover:underline" href={`/inventory/card?warehouse=${b.warehouseId}&item=${b.item.id}`}>Thẻ kho</Link></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

async function DocsTab({ q, from, to, type, pid, whName }: { q: string; from: string; to: string; type?: string; pid: string; whName: (id: string) => Warehouse | undefined }) {
  const docs = await api<StockDocRow[]>(`/stock-docs?${q}`).catch(() => [] as StockDocRow[]);
  return (
    <div className="space-y-3">
      <FilterForm className="flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="tab" value="docs" />
        {pid && <input type="hidden" name="property" value={pid} />}
        <label className="space-y-1">Loại<select name="type" defaultValue={type ?? ''} className="block h-11 rounded-md border px-2"><option value="">Mọi loại</option>{Object.entries(DOC_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="space-y-1">Từ ngày<DateInput name="from" defaultValue={from} className="block h-11 rounded-md border px-2" /></label>
        <label className="space-y-1">Đến ngày<DateInput name="to" defaultValue={to} className="block h-11 rounded-md border px-2" /></label>
      </FilterForm>
      {docs.length === 0 ? (
        <EmptyState title="Không có phiếu kho trong khoảng ngày này" />
      ) : (
        <Table>
          <TableHeader><TableRow><TableHead>Số phiếu</TableHead><TableHead>Ngày</TableHead><TableHead>Loại</TableHead><TableHead>Kho</TableHead><TableHead className="max-lg:min-w-[13rem]">Diễn giải</TableHead><TableHead className="text-right">Giá trị</TableHead><TableHead>Trạng thái</TableHead></TableRow></TableHeader>
          <TableBody>
            {docs.map((d) => (
              <TableRow key={d.id}>
                <TableCell><Link href={`/inventory/docs/${d.id}`} className="font-mono text-xs text-primary hover:underline">{d.docNo}</Link></TableCell>
                <TableCell>{dmy(d.docDate)}</TableCell>
                <TableCell>{DOC_VI[d.type]}</TableCell>
                <TableCell className="text-xs">{whName(d.warehouseId)?.code ?? d.propertyId}{d.toWarehouseId ? ` → ${whName(d.toWarehouseId)?.code ?? '…'}` : ''}</TableCell>
                <TableCell>{d.description}{d.supplier && <span className="block text-xs text-muted-foreground">{d.supplier.name}</span>}</TableCell>
                <TableCell className="text-right"><Money value={BigInt(d.net) + BigInt(d.vat)} accounting /></TableCell>
                <TableCell><StatusBadge status={d.status} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

/** Ngoại lệ một nguồn đã duyệt của các cơ sở người dùng lên đơn được (để chọn khi lập đơn) */
async function approvedSoleSources(me: Me, props: Property[]) {
  const mine = props.filter((p) => hasPermAt(me, 'PC.ORDER', p.id) || hasPermAt(me, 'PC.SOLE_SOURCE', p.id));
  const lists = await Promise.all(mine.map((p) => api<SoleSourceRow[]>(`/sole-source-exceptions?propertyId=${p.id}&status=APPROVED`).catch(() => [] as SoleSourceRow[])));
  return lists.flat();
}
const rfqThresholdOf = async () => (await api<VendorScorecard>('/suppliers/scorecard?days=1').catch(() => null))?.rfq.threshold;

async function RequestsTab({ pq, me, has, canBuy, props, items, itemName, warehouses, suppliers, lowItems, today }: { pq: string; me: Me; has: (r: string[], pid?: string | null) => boolean; canBuy: boolean; props: Property[]; items: StockItem[]; itemName: (id: string) => StockItem | undefined; warehouses: Warehouse[]; suppliers: Supplier[]; lowItems: string[]; today: string }) {
  const [reqs, soleSources, rfqThreshold] = await Promise.all([
    api<PurchaseRequestRow[]>(`/purchase-requests?${pq}`).catch(() => [] as PurchaseRequestRow[]),
    canBuy ? approvedSoleSources(me, props) : Promise.resolve([] as SoleSourceRow[]),
    canBuy ? rfqThresholdOf() : Promise.resolve(undefined),
  ]);
  const admin = me.roles.some((x) => x.role === 'ADMIN');
  const mayRequest = props.filter((p) => has(['FNB', 'HOUSEKEEPING', 'SPA', 'FRONT_OFFICE', 'SALES', 'STOREKEEPER', 'ACCOUNTANT', 'MANAGER'], p.id));
  // Phase 147: dự án cải tạo đang làm của các cơ sở (yêu cầu mua cho dự án thì đối chiếu quy chuẩn thương hiệu)
  const capex = (await Promise.all(mayRequest.map((p) => api<{ projects: { id: string; code: string; name: string; status: string }[] }>(`/properties/${p.id}/capex`).then((r) => r.projects.filter((x) => x.status === 'PLANNED' || x.status === 'ACTIVE').map((x) => ({ id: x.id, code: x.code, name: x.name, propertyId: p.id })), () => [])))).flat();
  const capexName = new Map(capex.map((c) => [c.id, `${c.code} ${c.name}`]));
  return (
    <div className="space-y-3">
      <div className="flex justify-end">{mayRequest.length > 0 && <RequestDialog props={mayRequest} items={items} lowItems={[...new Set(lowItems)]} capex={capex} />}</div>
      {reqs.length === 0 ? (
        <EmptyState title="Chưa có yêu cầu mua" description="Bộ phận lập yêu cầu, quản lý cơ sở duyệt, kế toán lên đơn mua." />
      ) : (
        <div className="space-y-2">
          {reqs.map((r) => (
            <div key={r.id} className="space-y-2 rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{r.requestNo}</span>
                <StatusBadge status={r.status} />
                <span className="text-muted-foreground">{propertyShort(r.propertyId, props)} · {deptVi(r.department)} · {r.requestedBy} · {dmy(r.createdAt)}{r.neededBy ? ` · cần trước ${dmy(r.neededBy)}` : ''}</span>
                {r.estTotal && r.estTotal !== '0' && <span className="tabular-nums">ước tính <Money value={r.estTotal} /> đ</span>}
                {r.orders.map((o) => <Badge key={o.id} variant="outline">{o.orderNo}</Badge>)}
                {r.capexProjectId && <Badge variant="info">Dự án {capexName.get(r.capexProjectId) ?? 'cải tạo'}</Badge>}
                {!!r.offSpecLines && <Badge variant={r.capexProjectId && !r.offSpecWaivedBy ? 'warning' : 'outline'}>Lệch quy chuẩn: {r.offSpecLines} mặt hàng</Badge>}
              </div>
              {!!r.offSpecLines && r.capexProjectId && (
                <p className="text-muted-foreground">
                  Lý do mua lệch quy chuẩn: {r.offSpecReason}.{' '}
                  {r.offSpecWaivedBy ? `Đã duyệt lệch (${r.offSpecWaivedBy}).` : 'Chờ người có quyền duyệt lệch quy chuẩn (PC.SPEC.WAIVE).'}
                </p>
              )}
              {r.status === 'BUDGET_OVERRIDE_REQUIRED' && r.budgetCheck && (
                <p className="rounded-md bg-destructive/10 px-2 py-1 text-destructive">
                  Vượt ngân sách {deptVi(r.department)}:{' '}
                  {r.budgetCheck.positions.filter((p) => p.over).map((p) => `${p.periodKind === 'MONTH' ? 'tháng' : 'quý'} từ ${dmy(p.periodStart)} còn ${Number(p.available).toLocaleString('vi-VN')} đ`).join('; ')}, cần {Number(r.budgetCheck.needed).toLocaleString('vi-VN')} đ. Chờ ban giám đốc duyệt vượt.
                </p>
              )}
              {r.budgetOverrideBy && <p className="text-muted-foreground">Duyệt vượt ngân sách ({r.budgetOverrideBy}): {r.budgetOverrideReason}</p>}
              <ul className="grid gap-x-6 sm:grid-cols-2">
                {r.lines.map((l) => <li key={l.id}>{itemName(l.itemId)?.name ?? l.itemId}: <b className="tabular-nums">{qty(l.qty)}</b> {itemName(l.itemId)?.unit}{l.estPrice ? <span className="text-muted-foreground"> · dự kiến <Money value={l.estPrice} /></span> : null}{l.specStatus === 'OFF_SPEC' && <span className="text-warning"> · lệch quy chuẩn</span>}</li>)}
              </ul>
              {r.note && <p className="text-muted-foreground">{r.note}</p>}
              {r.decisionNote && <p className="text-muted-foreground">Ý kiến duyệt ({r.decidedBy}): {r.decisionNote}</p>}
              <div className="flex flex-wrap gap-2">
                <RequestActions r={r} canDecide={has(['MANAGER'], r.propertyId) && (r.requestedBy !== me.username || admin)} canCancel={r.requestedBy === me.username || has(['MANAGER'], r.propertyId)} canWaive={hasPermAt(me, 'PC.SPEC.WAIVE', r.propertyId)} />
                {r.status === 'BUDGET_OVERRIDE_REQUIRED' && hasPermAt(me, 'FIN.BUDGET.OVERRIDE', r.propertyId) && (r.requestedBy !== me.username || admin) && <OverrideActions r={r} />}
                {canBuy && r.status === 'APPROVED' && has(['ACCOUNTANT', 'MANAGER'], r.propertyId) && <OrderDialog warehouses={warehouses} suppliers={suppliers} items={items} request={r} label="Lên đơn mua" soleSources={soleSources} canOverride={hasPermAt(me, 'FIN.BUDGET.OVERRIDE', r.propertyId)} rfqThreshold={rfqThreshold} />}
              </div>
              <QuotePanel r={r} suppliers={suppliers} canQuote={hasPermAt(me, 'PC.QUOTE', r.propertyId)} today={today} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

async function OrdersTab({ pq, me, canBuy, canStore, items, itemName, warehouses, suppliers, whName, props }: { pq: string; me: Me; canBuy: boolean; canStore: boolean; items: StockItem[]; itemName: (id: string) => StockItem | undefined; warehouses: Warehouse[]; suppliers: Supplier[]; whName: (id: string) => Warehouse | undefined; props: Property[] }) {
  const [orders, soleSources, rfqThreshold] = await Promise.all([
    api<PurchaseOrderRow[]>(`/purchase-orders?${pq}`).catch(() => [] as PurchaseOrderRow[]),
    canBuy ? approvedSoleSources(me, props) : Promise.resolve([] as SoleSourceRow[]),
    canBuy ? rfqThresholdOf() : Promise.resolve(undefined),
  ]);
  return (
    <div className="space-y-3">
      <div className="flex justify-end">{canBuy && warehouses.length > 0 && <OrderDialog warehouses={warehouses} suppliers={suppliers} items={items.filter((i) => i.isActive)} soleSources={soleSources} canOverride={props.some((p) => hasPermAt(me, 'FIN.BUDGET.OVERRIDE', p.id))} rfqThreshold={rfqThreshold} />}</div>
      {orders.length === 0 ? (
        <EmptyState title="Chưa có đơn mua" />
      ) : (
        <div className="space-y-2">
          {orders.map((o) => {
            const total = o.lines.reduce((a, l) => a + Number(l.qty) * Number(l.unitPrice), 0);
            return (
              <div key={o.id} className="space-y-2 rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs">{o.orderNo}</span>
                  <StatusBadge status={o.status} />
                  <span className="font-medium">{o.supplier.name}</span>
                  <span className="text-muted-foreground">→ {whName(o.warehouseId)?.code ?? o.propertyId}{o.expectedDate ? ` · giao ${dmy(o.expectedDate)}` : ''}{o.request ? ` · từ ${o.request.requestNo}` : ''}</span>
                  <span className="ml-auto tabular-nums"><Money value={Math.round(total)} /> đ{o.vatRateBp ? ` + VAT ${o.vatRateBp / 100}%` : ''}</span>
                </div>
                {(o.rfqQuoteCount || o.soleSourceExceptionId || o.budgetOverrideReason) && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    {o.rfqQuoteCount ? <Badge variant="outline">{o.rfqQuoteCount} báo giá{o.rfqJustification ? `, không chọn giá thấp nhất: ${o.rfqJustification}` : ''}</Badge> : null}
                    {o.soleSourceExceptionId && <Badge variant="outline">Mua một nguồn (đã duyệt)</Badge>}
                    {o.budgetOverrideReason && <Badge variant="warning">Vượt ngân sách: {o.budgetOverrideReason}</Badge>}
                  </div>
                )}
                <ul className="grid gap-x-6 sm:grid-cols-2">
                  {o.lines.map((l) => (
                    <li key={l.id}>
                      {itemName(l.itemId)?.name ?? l.itemId}: <span className="tabular-nums">{qty(l.receivedQty)}/{qty(l.qty)}</span> {itemName(l.itemId)?.unit} × <Money value={l.unitPrice} />
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  {canStore && (o.status === 'OPEN' || o.status === 'PARTIAL') && <ReceiveDialog order={o} items={items} />}
                  {canBuy && o.status === 'OPEN' && <CancelOrderButton id={o.id} />}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const pct = (v: number | null) => (v === null ? '–' : `${v}%`);
function BudgetCells({ v }: { v: BudgetView | null }) {
  if (!v) return <TableCell colSpan={4} className="text-muted-foreground">Chưa đặt</TableCell>;
  const neg = BigInt(v.available) < 0n;
  return (
    <>
      <TableCell className="text-right"><Money value={v.amount} /></TableCell>
      <TableCell className="text-right"><Money value={v.actual} /><span className="block text-xs text-muted-foreground">cam kết <Money value={v.committed} /></span></TableCell>
      <TableCell className={cn('text-right font-medium', neg && 'text-destructive')}><Money value={v.available} accounting /></TableCell>
      <TableCell className="w-28">
        <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden><div className={cn('h-full rounded-full', (v.usedPct ?? 0) > 100 ? 'bg-destructive' : (v.usedPct ?? 0) >= 85 ? 'bg-warning' : 'bg-primary')} style={{ width: `${Math.min(v.usedPct ?? 0, 100)}%` }} /></div>
        <span className="text-xs tabular-nums text-muted-foreground">{pct(v.usedPct)}</span>
      </TableCell>
    </>
  );
}

/** Phase 113: ngân sách mua hàng theo bộ phận: đã ghi sổ (phiếu nhập, hoá đơn không qua kho), cam kết (đơn mở, yêu cầu đã duyệt), còn lại */
async function BudgetTab({ pid, me, href }: { pid: string; me: Me; href: (p: Partial<SP>) => string }) {
  if (!pid) return <EmptyState title="Chọn một cơ sở" description="Ngân sách đặt theo từng cơ sở và bộ phận. Chọn cơ sở ở hàng trên để xem." />;
  const canView = ['FIN.BUDGET', 'PC.APPROVE', 'FIN.BUDGET.OVERRIDE'].some((c) => hasPermAt(me, c, pid));
  if (!canView) return <EmptyState title="Bạn không xem được ngân sách của cơ sở này" description="Kế toán, quản lý cơ sở và ban giám đốc xem được." />;
  const board = await api<BudgetBoard>(`/budgets?propertyId=${pid}`).catch(() => null);
  if (!board) return <EmptyState title="Không tải được ngân sách" />;
  const rows = board.rows.filter((r) => r.month || r.quarter);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Tháng {dmy(board.month.start).slice(3)}, quý từ {dmy(board.quarter.start)}. Yêu cầu mua và đơn mua vượt phần còn lại phải được ban giám đốc duyệt vượt, có lý do.
        {board.heldRequests > 0 && <> <Link className="text-primary underline-offset-4 hover:underline" href={href({ tab: 'requests' })}>{board.heldRequests} yêu cầu đang chờ duyệt vượt</Link>.</>}
      </p>
      {rows.length === 0 ? (
        <EmptyState title="Chưa đặt ngân sách cho bộ phận nào" description="Bộ phận chưa có ngân sách thì không bị chặn khi mua." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow><TableHead rowSpan={2}>Bộ phận</TableHead><TableHead colSpan={4} className="text-center">Tháng</TableHead><TableHead colSpan={4} className="text-center">Quý</TableHead></TableRow>
            <TableRow><TableHead className="text-right">Ngân sách</TableHead><TableHead className="text-right">Đã ghi sổ</TableHead><TableHead className="text-right">Còn lại</TableHead><TableHead>Đã dùng</TableHead><TableHead className="text-right">Ngân sách</TableHead><TableHead className="text-right">Đã ghi sổ</TableHead><TableHead className="text-right">Còn lại</TableHead><TableHead>Đã dùng</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.department}><TableCell>{r.label}</TableCell><BudgetCells v={r.month} /><BudgetCells v={r.quarter} /></TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {hasPermAt(me, 'FIN.BUDGET', pid) && <BudgetForm propertyId={pid} on={board.on} />}
    </div>
  );
}

/** Phase 115: điểm nhà cung cấp (đúng hẹn, chất lượng, giá khớp đơn), ngoại lệ mua một nguồn */
async function VendorsTab({ pid, me, props, suppliers }: { pid: string; me: Me; props: Property[]; suppliers: Supplier[] }) {
  const card = await api<VendorScorecard>(`/suppliers/scorecard${pid ? `?propertyId=${pid}` : ''}`).catch(() => null);
  const ssProps = props.filter((p) => ['PC.SOLE_SOURCE', 'PC.SOLE_SOURCE.APPROVE', 'PC.ORDER'].some((c) => hasPermAt(me, c, p.id)));
  const sole = (await Promise.all(ssProps.map((p) => api<SoleSourceRow[]>(`/sole-source-exceptions?propertyId=${p.id}`).catch(() => [] as SoleSourceRow[])))).flat();
  const canDecide = me.roles.some((r) => r.role === 'ADMIN');
  const canAsk = ssProps.filter((p) => hasPermAt(me, 'PC.SOLE_SOURCE', p.id));
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="font-semibold">Điểm nhà cung cấp</h2>
        {!card ? (
          <EmptyState title="Bạn không xem được điểm nhà cung cấp" description="Kế toán và quản lý xem được." />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {card.days} ngày gần nhất{pid ? ` tại ${propertyShort(pid, props)}` : ', toàn chuỗi'}. Điểm = đúng hẹn {card.weights.onTime}%, không trả hàng lỗi {card.weights.quality}%, hoá đơn khớp đơn mua {card.weights.price}%; cần ít nhất {card.minReceipts} lần nhận hàng. Dưới {card.threshold} điểm là cần xem lại.
              {' '}Đơn từ {Number(card.rfq.threshold).toLocaleString('vi-VN')} đ cần {card.rfq.minQuotes} báo giá (cộng các đơn cùng nhà cung cấp trong {card.rfq.splitWindowDays} ngày).
            </p>
            {card.rows.length === 0 ? (
              <EmptyState title="Chưa có lần nhận hàng nào trong kỳ" />
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Nhà cung cấp</TableHead><TableHead className="text-right">Điểm</TableHead><TableHead className="text-right">Đúng hẹn</TableHead><TableHead className="text-right">Không lỗi</TableHead><TableHead className="text-right">Giá khớp</TableHead><TableHead className="text-right">Lần nhận</TableHead><TableHead className="text-right">Trả lại</TableHead></TableRow></TableHeader>
                <TableBody>
                  {card.rows.map((r) => (
                    <TableRow key={r.supplierId}>
                      <TableCell>{r.name} <span className="text-xs text-muted-foreground">{r.code}</span>{r.underperforming && <Badge variant="destructive" className="ml-2">Dưới {card.threshold}</Badge>}{!r.enoughData && <Badge variant="outline" className="ml-2">Chưa đủ dữ liệu</Badge>}</TableCell>
                      <TableCell className={cn('text-right font-semibold tabular-nums', r.underperforming && 'text-destructive')}>{r.score ?? '–'}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(r.onTimePct)}<span className="block text-xs text-muted-foreground">{r.onTime}/{r.deliveries}</span></TableCell>
                      <TableCell className="text-right tabular-nums">{pct(r.qualityPct)}<span className="block text-xs text-muted-foreground">{r.qualityPass}/{r.receipts}</span></TableCell>
                      <TableCell className="text-right tabular-nums">{pct(r.priceStabilityPct)}<span className="block text-xs text-muted-foreground">{r.priceMatched}/{r.invoices}</span></TableCell>
                      <TableCell className="text-right tabular-nums">{r.receipts}</TableCell>
                      <TableCell className="text-right tabular-nums">{qty(r.rejectedQty)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </>
        )}
      </section>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Ngoại lệ mua một nguồn</h2>{canAsk.length > 0 && <SoleSourceDialog props={canAsk} suppliers={suppliers} />}</div>
        {sole.length === 0 ? (
          <EmptyState title="Chưa có đề nghị mua một nguồn" description="Dùng khi chỉ một nhà cung cấp bán được, nên không đủ báo giá. Quản trị hệ thống duyệt." />
        ) : (
          <ul className="space-y-2">
            {sole.map((x) => (
              <li key={x.id} className="space-y-1 rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{x.supplier.name}</span>
                  <Badge variant={x.status === 'APPROVED' ? 'success' : x.status === 'REJECTED' ? 'destructive' : x.status === 'PENDING' ? 'warning' : 'outline'}>{soleSourceLabel(x.status)}</Badge>
                  <span className="text-muted-foreground">{propertyShort(x.propertyId, props)} · trần <Money value={x.maxAmount} /> đ · {x.requestedBy} · {dmy(x.requestedAt)}</span>
                  {x.orders.map((o) => <Badge key={o.id} variant="outline">{o.orderNo}</Badge>)}
                </div>
                <p>{x.reason}</p>
                {x.decidedBy && <p className="text-xs text-muted-foreground">Quyết định: {x.decidedBy}{x.decisionNote ? `, ${x.decisionNote}` : ''}</p>}
                {canDecide && x.status === 'PENDING' && x.requestedBy !== me.username && <SoleSourceDecide x={x} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
