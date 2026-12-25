import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDate, fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { DecideProposal, ProposeButton } from './client';

type Donor = { propertyId: string; propertyName: string; warehouseId: string; warehouseName: string; excess: number; nearExpiry: number; earliestExpiry: string | null; onHand: number; reorderPoint: number };
type Suggestion = {
  cluster: string | null; sisters: { id: string; name: string }[]; config: { factor: number; nearExpiryDays: number; guard: boolean }; warehouses: { id: string; name: string }[];
  items: { item: { id: string; code: string; name: string; unit: string }; onHand: number; reorderPoint: number; suggestedQty: number; pendingTransfer: number; need: number; proposals: { fromPropertyId: string; fromWarehouseId: string; qty: number; reason: string; reasonLabel: string; earliestExpiry: string | null; donor?: Donor }[] }[];
};
type Proposal = {
  id: string; code: string; item: { code: string; name: string; unit: string } | null; qty: number; reasonLabel: string; earliestExpiry: string | null; status: 'PROPOSED' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED'; statusLabel: string;
  fromPropertyId: string; fromProperty: string; fromWarehouse: string; toPropertyId: string; toProperty: string; toWarehouse: string; direction: 'IN' | 'OUT'; requestedBy: string; createdAt: string; decidedBy: string | null; decidedAt: string | null; declineReason: string | null; docNo: string | null;
};
const STATUS_VARIANT = { PROPOSED: 'warning', ACCEPTED: 'success', DECLINED: 'destructive', CANCELLED: 'secondary' } as const;
const num = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 3 });

/**
 * Phase 139: trước khi mua ngoài, xem hàng dư hoặc lô sắp hết hạn ở cơ sở cùng cụm. Cơ sở thiếu đề xuất nhận, cơ sở cho xác nhận thì
 * phiếu chuyển kho lập ngay. Lập yêu cầu mua mà cụm còn hàng chuyển được thì phải ghi lý do mua ngoài.
 */
export default async function RebalancePage(props0: { searchParams: Promise<{ property?: string; status?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'IV.REBALANCE', p.id) || hasPermAt(me, 'IV.REORDER', p.id) || hasPermAt(me, 'PC.REQUEST', p.id));
  if (!mine.length) return <EmptyState title="Chỉ kho, kế toán kho, quản lý xem được điều chuyển hàng" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const canAct = hasPermAt(me, 'IV.REBALANCE', pid) && me.roles.some((r) => (r.propertyId === null || r.propertyId === pid) && ['STOREKEEPER', 'ACCOUNTANT', 'MANAGER', 'ADMIN'].includes(r.role));
  const status = ['ALL', 'ACCEPTED', 'DECLINED', 'CANCELLED'].includes(searchParams.status ?? '') ? searchParams.status! : 'PROPOSED';
  let sug: Suggestion;
  let list: Proposal[];
  try {
    [sug, list] = await Promise.all([api<Suggestion>(`/properties/${pid}/stock/rebalance`), api<Proposal[]>(`/properties/${pid}/stock-transfer-proposals?status=${status}`)]);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được số liệu điều chuyển.'}</Alert>;
  }
  const withOffer = sug.items.filter((i) => i.proposals.length);
  const tab = (s: string, label: string) => (
    <Link key={s} href={`/inventory/rebalance?property=${pid}&status=${s}`} className={cn('rounded-md px-2.5 py-1', status === s ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>{label}</Link>
  );

  return (
    <div className="max-w-6xl space-y-6">
      <Link href={`/inventory/reorder?property=${pid}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Điểm đặt hàng động</Link>
      <PageHeader title="Điều chuyển trong cụm" description={`Mặt hàng dưới điểm đặt hàng được so với hàng dư (trên ${String(sug.config.factor).replace('.', ',')} lần điểm đặt hàng) và lô còn dưới ${sug.config.nearExpiryDays} ngày hạn dùng mà cơ sở cùng cụm không dùng kịp. Lô sắp hết hạn được ưu tiên. Cơ sở cho đồng ý thì phiếu chuyển kho lập ngay.`} />
      {mine.length > 1 && (
        <FilterForm className="flex items-center gap-2 text-sm">
          <PropertyGate name="property"><select name="property" defaultValue={pid} className={cn(ui.input, 'w-56')} aria-label="Cơ sở">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        </FilterForm>
      )}

      {!sug.cluster ? (
        <Alert>Cơ sở chưa khai cụm nên chưa so hàng với cơ sở khác. Cụm (ví dụ PHU_QUOC) khai ở trang <Link className="underline underline-offset-4" href={`/overbook?property=${pid}`}>Bán vượt</Link>, phần kế hoạch chuyển khách sang cơ sở cùng cụm; dùng chung cho điều chuyển hàng.</Alert>
      ) : (
        <p className="text-sm">Cụm <b>{sug.cluster}</b>: {sug.sisters.length ? sug.sisters.map((s) => s.name).join(', ') : 'chưa có cơ sở nào khác'}.{sug.config.guard ? ' Lập yêu cầu mua mà cụm còn hàng chuyển được thì phải ghi lý do.' : ''}</p>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Hàng thiếu có thể lấy từ cơ sở cùng cụm</h2>
        {withOffer.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Không có mặt hàng thiếu nào mà cơ sở cùng cụm cho được.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mặt hàng</th><th className="text-right">Tồn</th><th className="text-right">Điểm đặt</th><th className="text-right">Cần</th><th className="pl-4">Lấy từ</th><th>Lý do</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {withOffer.flatMap((i) =>
                  i.proposals.map((p, k) => (
                    <tr key={`${i.item.id}-${p.fromWarehouseId}-${p.reason}`} className={cn('align-top', k === 0 && 'border-t border-border')}>
                      <td className="py-1.5">{k === 0 && <><span className="font-mono text-xs text-muted-foreground">{i.item.code}</span> {i.item.name}{i.pendingTransfer > 0 && <span className="block text-xs text-muted-foreground">Đang chờ chuyển {num(i.pendingTransfer)}</span>}</>}</td>
                      <td className="text-right tabular-nums">{k === 0 && `${num(i.onHand)} ${i.item.unit}`}</td>
                      <td className="text-right tabular-nums">{k === 0 && num(i.reorderPoint)}</td>
                      <td className="text-right tabular-nums">{k === 0 && num(i.need)}</td>
                      <td className="pl-4">{p.donor?.propertyName ?? p.fromPropertyId}<span className="block text-xs text-muted-foreground">{p.donor?.warehouseName}, tồn {num(p.donor?.onHand ?? 0)}</span></td>
                      <td className="text-xs">{p.reasonLabel}{p.earliestExpiry && <span className="block text-muted-foreground">Hạn sớm nhất {fmtDate(p.earliestExpiry)}</span>}</td>
                      <td>{canAct && <ProposeButton toPropertyId={pid} warehouses={sug.warehouses} fromWarehouseId={p.fromWarehouseId} fromName={p.donor?.propertyName ?? p.fromPropertyId} itemId={i.item.id} unit={i.item.unit} qty={p.qty} max={p.reason === 'NEAR_EXPIRY' ? (p.donor?.nearExpiry ?? p.qty) : Math.max(p.donor?.excess ?? 0, p.donor?.nearExpiry ?? 0, p.qty)} reason={p.reason} />}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Đề xuất chuyển hàng</h2>
          <nav className="flex gap-1 text-sm" aria-label="Lọc trạng thái">{[tab('PROPOSED', 'Chờ xác nhận'), tab('ACCEPTED', 'Đã chuyển'), tab('DECLINED', 'Bị từ chối'), tab('CANCELLED', 'Đã huỷ'), tab('ALL', 'Tất cả')]}</nav>
        </div>
        {list.length === 0 ? <p className="text-sm text-muted-foreground">Không có đề xuất nào.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mã</th><th>Mặt hàng</th><th className="text-right">Số lượng</th><th className="pl-4">Chiều</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    <td className="py-1.5 font-medium">{r.code}<span className="block text-xs font-normal text-muted-foreground">{r.requestedBy}, {fmtDateTime(r.createdAt)}</span></td>
                    <td>{r.item ? `${r.item.code} ${r.item.name}` : ''}<span className="block text-xs text-muted-foreground">{r.reasonLabel}{r.earliestExpiry ? `, hạn ${fmtDate(r.earliestExpiry)}` : ''}</span></td>
                    <td className="text-right tabular-nums">{num(r.qty)} {r.item?.unit}</td>
                    <td className="pl-4 text-xs">{r.direction === 'IN' ? `Nhận từ ${r.fromProperty} (${r.fromWarehouse})` : `Chuyển cho ${r.toProperty} (${r.toWarehouse})`}</td>
                    <td><Badge variant={STATUS_VARIANT[r.status]}>{r.statusLabel}</Badge>{r.docNo && <span className="block text-xs text-muted-foreground">Phiếu {r.docNo}</span>}{r.declineReason && <span className="block text-xs text-muted-foreground">{r.declineReason}</span>}{r.decidedBy && <span className="block text-xs text-muted-foreground">{r.decidedBy}</span>}</td>
                    <td>{r.status === 'PROPOSED' && canAct && <DecideProposal id={r.id} side={r.direction} subject={`${r.code}: ${num(r.qty)} ${r.item?.unit ?? ''} ${r.item?.name ?? ''} cho ${r.toProperty}`} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
