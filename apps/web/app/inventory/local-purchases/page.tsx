import { AddSheet } from '@/components/pms/add-sheet';
import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDate } from '@lc/shared';
import type { Me, Property, StockItem, Warehouse } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { propertyShort } from '@/components/pms/property';
import { ExportButtons } from '@/components/pms/export-buttons';
import { Alert } from '@/components/ui/alert';
import { hasPermAt } from '@/lib/perm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { LocalPurchaseForm, VoidLocalPurchase } from './lp-client';
import { MONTH, qtyVn, vnd, type LocalPurchaseList, type TndnEntity, type TndnReport } from './types';
import { PrintPreviewButton } from '@/components/pms/print-preview';

/**
 * Phase 122: mua hải sản, rau quả của người sản xuất / đánh bắt không có hoá đơn. Ghi đủ người bán, chứng từ trả tiền, ảnh nhận hàng
 * thì mới nhập kho. Kế toán lập Bảng kê 02/TNDN theo tháng, theo pháp nhân (đủ số căn cước, có ghi nhật ký).
 */
export default async function LocalPurchasesPage(
  props0: { searchParams: Promise<{ property?: string; month?: string; org?: string }> }
) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'IV.LOCAL_PURCHASE', p.id) || hasPermAt(me, 'TAX.LOCAL_PURCHASE', p.id));
  if (!mine.length) return <EmptyState title="Chỉ thủ kho, kế toán, quản lý dùng được trang này" />;
  const pid = mine.find((p) => p.id === sp.property)?.id ?? mine[0].id;
  const bd = (mine.find((p) => p.id === pid)?.businessDate ?? '').slice(0, 10);
  const canRecord = hasPermAt(me, 'IV.LOCAL_PURCHASE', pid);
  const canTax = mine.some((p) => hasPermAt(me, 'TAX.LOCAL_PURCHASE', p.id));
  const canVoid = hasPermAt(me, 'TAX.LOCAL_PURCHASE', pid);
  const [list, warehouses, items] = await Promise.all([
    api<LocalPurchaseList>(`/properties/${pid}/local-purchases`),
    canRecord ? api<Warehouse[]>(`/warehouses?propertyId=${pid}`).catch(() => [] as Warehouse[]) : Promise.resolve([] as Warehouse[]),
    canRecord ? api<StockItem[]>('/stock-items').catch(() => [] as StockItem[]) : Promise.resolve([] as StockItem[]),
  ]);
  const month = sp.month && MONTH.test(sp.month) ? sp.month : bd.slice(0, 7);
  const entities = canTax ? await api<TndnEntity[]>('/local-purchases/entities').catch(() => [] as TndnEntity[]) : [];
  const org = entities.find((e) => e.org === sp.org)?.org ?? entities[0]?.org;
  let tndn: TndnReport | null = null;
  let tndnErr = '';
  if (canTax && org) {
    try {
      tndn = await api<TndnReport>(`/local-purchases/tndn?month=${month}&org=${org}`);
    } catch (e) {
      tndnErr = e instanceof ApiError ? e.message : 'Không tải được bảng kê';
    }
  }
  return (
    <div className="max-w-6xl space-y-6">
      <Link href={`/inventory?property=${pid}`} className="inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Kho và mua hàng</Link>
      <PageHeader title="Mua không hoá đơn" description={`Hải sản, rau quả mua trực tiếp của người sản xuất, đánh bắt. Đủ người bán, chứng từ trả tiền và ảnh nhận hàng thì mới nhập kho. Mua của cùng người bán trong ngày từ ${vnd(list.threshold)} đ phải chuyển khoản mới được trừ khi tính thuế.`} />
      {mine.length > 1 && (
        <FilterForm className="flex items-center gap-2 text-sm">
          <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className={cn(ui.input, 'w-56')}>{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        </FilterForm>
      )}
      {canRecord && <AddSheet variant="primary" label="Ghi lần mua mới"><LocalPurchaseForm key={pid} pid={pid} warehouses={warehouses.filter((w) => w.isActive)} items={items.filter((i) => i.isActive)} businessDate={bd} threshold={list.threshold} /></AddSheet>}

      <section className="space-y-2">
        <h2 className="font-medium">Các lần mua {fmtDate(list.from)} – {fmtDate(list.to)}</h2>
        {list.rows.length === 0 ? <p className={ui.empty}>Chưa có lần mua nào.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1 pr-3">Số phiếu</th><th className="pr-3">Người bán</th><th className="pr-3">Hàng</th><th className="pr-3 text-right">Tiền (đ)</th><th className="pr-3">Chứng từ trả tiền</th><th className="pr-3">Ảnh</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {list.rows.map((r) => (
                  <tr key={r.id} className={cn('border-t border-border align-top', r.status === 'VOIDED' && 'text-muted-foreground line-through')}>
                    <td className="py-1 pr-3 tabular-nums">{r.purchaseNo}<span className="block text-xs text-muted-foreground">{fmtDate(r.purchaseDate)} · {r.docNo ?? ''}</span></td>
                    <td className="pr-3">{r.sellerName}<span className="block text-xs text-muted-foreground">CCCD {r.sellerIdNumber} · {r.purchasePlace}</span></td>
                    <td className="pr-3 text-xs">{r.lines.map((l) => `${l.itemName} ${qtyVn(l.qty)} ${l.unit}`).join(', ')}</td>
                    <td className="pr-3 text-right tabular-nums">{vnd(r.total)}{!r.deductible && <span className="block text-xs text-warning">Không được trừ thuế</span>}</td>
                    <td className="pr-3 text-xs">{r.payMethod === 'CASH' ? 'Phiếu chi' : 'Chuyển khoản'} {r.paymentRef}</td>
                    <td className="pr-3"><a className="text-sm underline underline-offset-4" href={`/media/file/${pid}/${r.photoId}`} target="_blank" rel="noreferrer">Xem</a></td>
                    <td>{r.status === 'VOIDED' ? <span className="text-xs no-underline">Đã huỷ: {r.voidReason}</span> : canVoid && <VoidLocalPurchase id={r.id} purchaseNo={r.purchaseNo} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canTax && (
        <section className="space-y-3">
          <h2 className="font-medium">Bảng kê 02/TNDN</h2>
          <p className="text-sm text-muted-foreground">Bảng kê thu mua hàng hoá, dịch vụ mua vào không có hoá đơn theo mẫu 02/TNDN (Thông tư 20/2026/TT-BTC), lập theo tháng cho từng pháp nhân. Xem bảng kê có đủ số căn cước người bán nên được ghi nhật ký.</p>
          <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
            <input type="hidden" name="property" value={pid} />
            <select name="org" aria-label="Đơn vị" defaultValue={org} className={cn(ui.input, 'w-64')}>{entities.map((e) => <option key={e.org} value={e.org}>{e.name}</option>)}</select>
            <input name="month" defaultValue={month} pattern="\d{4}-\d{2}" aria-label="Tháng (YYYY-MM)" className={cn(ui.input, 'w-28')} />
          </FilterForm>
          {tndnErr && <Alert variant="destructive" title="Không tải được">{tndnErr}</Alert>}
          {tndn && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <ExportButtons href={`/inventory/local-purchases/export?month=${month}&org=${tndn.org}`} csv />
                <PrintPreviewButton className={ui.ghost} doc={{ title: 'Bảng kê mua hàng không hoá đơn', href: `/inventory/local-purchases/print?month=${month}&org=${tndn.org}` }}>In bảng kê</PrintPreviewButton>
              </div>
              {tndn.partial && <p className="text-sm text-warning">Bảng kê chỉ gồm các cơ sở anh/chị có quyền: {tndn.properties.map((id) => propertyShort(id)).join(', ')}.</p>}
              <p className="text-sm">Tổng <span className="font-semibold tabular-nums">{vnd(tndn.total)} đ</span> · được trừ <span className="tabular-nums">{vnd(tndn.deductible)} đ</span>{tndn.nonDeductible !== '0' && <> · không được trừ <span className="tabular-nums text-warning">{vnd(tndn.nonDeductible)} đ</span></>} · {tndn.lines.length} dòng</p>
            </>
          )}
        </section>
      )}
    </div>
  );
}
