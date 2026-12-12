import { DateInput } from '@/components/pms/date-input';
import Link from 'next/link';
import type { Me, Property, PurchaseOrderRow, PurchaseRequestRow, StockBalanceRow, StockDocRow, StockItem, Supplier, Warehouse } from '@/lib/api';
import { api } from '@/lib/server-api';
import { ActionBar, EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { StatusBadge } from '@/components/pms/status';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';
import { DEPTS, DOC_VI, GROUP_VI } from './labels';
import { CancelOrderButton, DocDialog, ItemDialog, OrderDialog, ReceiveDialog, RequestActions, RequestDialog, WarehouseDialog } from './inventory-client';

const TABS = [
  ['stock', 'Tồn kho'],
  ['docs', 'Phiếu kho'],
  ['requests', 'Yêu cầu mua'],
  ['orders', 'Đơn mua'],
  ['items', 'Danh mục'],
] as const;
type Tab = (typeof TABS)[number][0];
type SP = { tab?: string; property?: string; warehouse?: string; from?: string; to?: string; type?: string };
const qty = (s: string) => Number(s).toLocaleString('vi-VN', { maximumFractionDigits: 4 });
const deptVi = (d: string | null) => DEPTS.find(([k]) => k === d)?.[1] ?? d ?? '';

/** Kho và mua hàng (theo Smile BO): tồn kho theo kho, phiếu nhập/xuất/chuyển/kiểm kê, yêu cầu mua, đơn mua, danh mục */
export default async function InventoryPage({ searchParams: sp }: { searchParams: SP }) {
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
        actions={
          canStore && warehouses.length > 0 && tab !== 'requests' && tab !== 'orders' ? (
            <div className="flex flex-wrap gap-2">
              {(['RECEIPT', 'ISSUE', 'TRANSFER', 'COUNT'] as const).map((t) => <DocDialog key={t} type={t} warehouses={warehouses} items={activeItems} suppliers={suppliers} balances={balances} defaultWarehouse={sp.warehouse} />)}
            </div>
          ) : undefined
        }
      />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link href={href({ property: '', warehouse: '' })} className={cn('rounded-full border px-3 py-1', !pid && 'border-primary bg-primary text-primary-foreground')}>Tất cả cơ sở</Link>
        {props.map((p) => <Link key={p.id} href={href({ property: p.id, warehouse: '' })} className={cn('rounded-full border px-3 py-1', pid === p.id && 'border-primary bg-primary text-primary-foreground')}>{p.name}</Link>)}
      </div>
      <LinkTabs active={tab} items={TABS.map(([k, label]) => ({ key: k, label, href: `/inventory?${new URLSearchParams({ tab: k, ...(pid ? { property: pid } : {}) })}` }))} />

      {tab === 'stock' && <StockTab balances={balances.filter((b) => !sp.warehouse || b.warehouseId === sp.warehouse)} warehouses={warehouses} active={sp.warehouse} href={href} />}
      {tab === 'docs' && <DocsTab q={`from=${from}&to=${to}${pq ? `&${pq}` : ''}${sp.type ? `&type=${sp.type}` : ''}`} from={from} to={to} type={sp.type} pid={pid} whName={whName} />}
      {tab === 'requests' && <RequestsTab pq={pq} me={me} has={has} canBuy={canBuy} props={scopeProps} items={activeItems} itemName={itemName} warehouses={warehouses} suppliers={suppliers} lowItems={balances.filter((b) => b.low).map((b) => b.item.id)} />}
      {tab === 'orders' && <OrdersTab pq={pq} canBuy={canBuy} canStore={canStore} items={items} itemName={itemName} warehouses={warehouses} suppliers={suppliers} whName={whName} />}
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
              <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Tên</TableHead><TableHead>Nhóm</TableHead><TableHead>ĐVT</TableHead><TableHead>TK kho</TableHead><TableHead>TK chi phí</TableHead><TableHead className="text-right">Tồn tối thiểu</TableHead><TableHead /></TableRow></TableHeader>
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
              <TableHeader><TableRow><TableHead>Mã kho</TableHead><TableHead>Tên</TableHead><TableHead>Cơ sở</TableHead><TableHead>Bộ phận</TableHead></TableRow></TableHeader>
              <TableBody>{warehouses.map((w) => <TableRow key={w.id}><TableCell className="font-mono text-xs">{w.code}</TableCell><TableCell>{w.name}</TableCell><TableCell>{w.propertyId}</TableCell><TableCell>{deptVi(w.usaliDept)}</TableCell></TableRow>)}</TableBody>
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
          <TableHeader><TableRow><TableHead>Kho</TableHead><TableHead>Mặt hàng</TableHead><TableHead className="text-right">Tồn</TableHead><TableHead className="text-right">Giá bình quân</TableHead><TableHead className="text-right">Giá trị</TableHead><TableHead /></TableRow></TableHeader>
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
      <form className="flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="tab" value="docs" />
        {pid && <input type="hidden" name="property" value={pid} />}
        <label className="space-y-1">Loại<select name="type" defaultValue={type ?? ''} className="block h-11 rounded-md border px-2"><option value="">Mọi loại</option>{Object.entries(DOC_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="space-y-1">Từ ngày<DateInput name="from" defaultValue={from} className="block h-11 rounded-md border px-2" /></label>
        <label className="space-y-1">Đến ngày<DateInput name="to" defaultValue={to} className="block h-11 rounded-md border px-2" /></label>
        <button className="h-11 rounded-md border px-3">Xem</button>
      </form>
      {docs.length === 0 ? (
        <EmptyState title="Không có phiếu kho trong khoảng ngày này" />
      ) : (
        <Table>
          <TableHeader><TableRow><TableHead>Số phiếu</TableHead><TableHead>Ngày</TableHead><TableHead>Loại</TableHead><TableHead>Kho</TableHead><TableHead>Diễn giải</TableHead><TableHead className="text-right">Giá trị</TableHead><TableHead>Trạng thái</TableHead></TableRow></TableHeader>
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

async function RequestsTab({ pq, me, has, canBuy, props, items, itemName, warehouses, suppliers, lowItems }: { pq: string; me: Me; has: (r: string[], pid?: string | null) => boolean; canBuy: boolean; props: Property[]; items: StockItem[]; itemName: (id: string) => StockItem | undefined; warehouses: Warehouse[]; suppliers: Supplier[]; lowItems: string[] }) {
  const reqs = await api<PurchaseRequestRow[]>(`/purchase-requests?${pq}`).catch(() => [] as PurchaseRequestRow[]);
  const mayRequest = props.filter((p) => has(['FNB', 'HOUSEKEEPING', 'SPA', 'FRONT_OFFICE', 'SALES', 'STOREKEEPER', 'ACCOUNTANT', 'MANAGER'], p.id));
  return (
    <div className="space-y-3">
      <div className="flex justify-end">{mayRequest.length > 0 && <RequestDialog props={mayRequest} items={items} lowItems={[...new Set(lowItems)]} />}</div>
      {reqs.length === 0 ? (
        <EmptyState title="Chưa có yêu cầu mua" description="Bộ phận lập yêu cầu, quản lý cơ sở duyệt, kế toán lên đơn mua." />
      ) : (
        <div className="space-y-2">
          {reqs.map((r) => (
            <div key={r.id} className="space-y-2 rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{r.requestNo}</span>
                <StatusBadge status={r.status} />
                <span className="text-muted-foreground">{r.propertyId} · {deptVi(r.department)} · {r.requestedBy} · {dmy(r.createdAt)}{r.neededBy ? ` · cần trước ${dmy(r.neededBy)}` : ''}</span>
                {r.orders.map((o) => <Badge key={o.id} variant="outline">{o.orderNo}</Badge>)}
              </div>
              <ul className="grid gap-x-6 sm:grid-cols-2">
                {r.lines.map((l) => <li key={l.id}>{itemName(l.itemId)?.name ?? l.itemId}: <b className="tabular-nums">{qty(l.qty)}</b> {itemName(l.itemId)?.unit}{l.estPrice ? <span className="text-muted-foreground"> · dự kiến <Money value={l.estPrice} /></span> : null}</li>)}
              </ul>
              {r.note && <p className="text-muted-foreground">{r.note}</p>}
              {r.decisionNote && <p className="text-muted-foreground">Ý kiến duyệt ({r.decidedBy}): {r.decisionNote}</p>}
              <div className="flex flex-wrap gap-2">
                <RequestActions r={r} canDecide={has(['MANAGER'], r.propertyId) && (r.requestedBy !== me.username || me.roles.some((x) => x.role === 'ADMIN'))} canCancel={r.requestedBy === me.username || has(['MANAGER'], r.propertyId)} />
                {canBuy && r.status === 'APPROVED' && has(['ACCOUNTANT', 'MANAGER'], r.propertyId) && <OrderDialog warehouses={warehouses} suppliers={suppliers} items={items} request={r} label="Lên đơn mua" />}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

async function OrdersTab({ pq, canBuy, canStore, items, itemName, warehouses, suppliers, whName }: { pq: string; canBuy: boolean; canStore: boolean; items: StockItem[]; itemName: (id: string) => StockItem | undefined; warehouses: Warehouse[]; suppliers: Supplier[]; whName: (id: string) => Warehouse | undefined }) {
  const orders = await api<PurchaseOrderRow[]>(`/purchase-orders?${pq}`).catch(() => [] as PurchaseOrderRow[]);
  return (
    <div className="space-y-3">
      <div className="flex justify-end">{canBuy && warehouses.length > 0 && <OrderDialog warehouses={warehouses} suppliers={suppliers} items={items.filter((i) => i.isActive)} />}</div>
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
