import { AddSheet } from '@/components/pms/add-sheet';
import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { addDays, fmtDate } from '@lc/shared';
import type { Me, Property, StockItem, Warehouse } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { DEFAULT_WATER_QC, TARIFF_LABEL } from '@lc/shared';
import Link from 'next/link';
import { BatchForm, ContainerMoveForm, NewContainerAccount, WaterQcForm } from './production-client';
import { ui } from '@/lib/ui';

type Batch = { id: string; batchNo: string; plant: 'LAUNDRY' | 'WATER'; product: string; runDate: string; unit: string; outputQty: string; scrapQty: string; yieldBp: number; targetYieldBp: number; belowTarget: boolean; stockDocId: string | null; createdBy: string; qcStatus: 'QC_PENDING' | 'QC_PASSED' | 'QC_REJECTED' | null; qcPh: number | null; qcTdsPpm: number | null; qcIssues: string[]; qcBy: string | null; dispatchedQty: number; tariffWindow: 'OFF_PEAK' | 'STANDARD' | 'PEAK' | null; peakMinutes: number | null; peakOverrideReason: string | null };
type YieldRow = { plant: string; product: string; unit: string; batches: number; output: string; scrap: string; below: number; yieldBp: number; targetYieldBp: number };
type Acc = { id: string; containerType: string; counterpartyPropertyId: string | null; customerName: string | null; depositPerUnit: string; isActive: boolean; delivered: number; returned: number; lost: number; outstanding: number; depositHeld: string; forfeited: string };
const pct = (bp: number) => `${(bp / 100).toFixed(2)}%`;
const vnd = (s: string) => Number(s).toLocaleString('vi-VN');
const PLANT: Record<string, string> = { WATER: 'Nước đóng chai', LAUNDRY: 'Giặt là' };

/** Phase 69: xưởng giặt / nước đóng chai: mẻ sản xuất, hiệu suất, sổ vỏ bình 20L ký quỹ */
export default async function ProductionPage(props0: { searchParams: Promise<{ p?: string; property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'IV.PRODUCTION', p.id) || hasPermAt(me, 'IV.CONTAINER', p.id) || hasPermAt(me, 'IV.DOC', p.id));
  if (!mine.length) return <EmptyState title="Chỉ kho, buồng phòng, quản lý, kế toán dùng được trang xưởng" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const from = `${today.slice(0, 7)}-01`;
  const canProd = hasPermAt(me, 'IV.PRODUCTION', pid);
  const canCont = hasPermAt(me, 'IV.CONTAINER', pid);
  const canQc = hasPermAt(me, 'IV.WATER.QC', pid);
  const env = (k: string, d: number) => { const v = Number(process.env[k]); return process.env[k] && Number.isFinite(v) ? v : d; };
  const limits = { phMin: env('WATER_QC_PH_MIN', DEFAULT_WATER_QC.phMin), phMax: env('WATER_QC_PH_MAX', DEFAULT_WATER_QC.phMax), tdsMaxPpm: env('WATER_QC_TDS_MAX', DEFAULT_WATER_QC.tdsMaxPpm) };
  const [batches, yieldRep, accounts, warehouses, items] = await Promise.all([
    api<Batch[]>(`/properties/${pid}/production-batches?from=${addDays(from, -60)}&to=${today}`),
    api<{ rows: YieldRow[] }>(`/properties/${pid}/production-yield?from=${from}&to=${today}`),
    api<Acc[]>(`/properties/${pid}/container-accounts`).catch(() => [] as Acc[]),
    canProd ? api<Warehouse[]>(`/warehouses?propertyId=${pid}`).catch(() => [] as Warehouse[]) : Promise.resolve([] as Warehouse[]),
    canProd ? api<StockItem[]>('/stock-items').catch(() => [] as StockItem[]) : Promise.resolve([] as StockItem[]),
  ]);
  const pname = new Map(props.map((p) => [p.id, p.name]));
  const lots = batches.filter((b) => b.qcStatus === 'QC_PASSED' && Math.floor(Number(b.outputQty)) > b.dispatchedQty).map((b) => ({ id: b.id, batchNo: b.batchNo, left: Math.floor(Number(b.outputQty)) - b.dispatchedQty }));
  const QC: Record<string, string> = { QC_PENDING: 'Chờ kiểm tra', QC_PASSED: 'Đạt', QC_REJECTED: 'Không đạt' };
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Sản xuất: mẻ, vỏ bình" description="Ghi từng mẻ: thành phẩm và phế phẩm để theo dõi hiệu suất so với mục tiêu (mẻ dưới mục tiêu được đánh dấu và báo về kênh cảnh báo). Nguyên liệu lấy từ kho được xuất kho cùng lúc. Lô nước phải đạt kiểm tra pH, TDS và tiệt trùng mới được giao. Sổ vỏ bình 20L theo dõi số vỏ đang nằm ở từng nơi nhận và tiền ký quỹ phải hoàn." actions={<div className="flex gap-2"><Link href={`/production/trace?property=${pid}`} className="rounded-md border border-border px-3 py-1.5 text-sm">Truy xuất, thu hồi lô nước</Link><Link href="/production/energy" className="rounded-md border border-border px-3 py-1.5 text-sm">Điện theo khung giờ</Link></div>} add={canProd && <AddSheet variant="primary" label="Ghi mẻ sản xuất"><BatchForm pid={pid} today={today} warehouses={warehouses.filter((w) => w.isActive).map((w) => ({ id: w.id, name: w.name }))} items={items.filter((i) => i.isActive).map((i) => ({ id: i.id, code: i.code, name: i.name, unit: i.unit }))} /></AddSheet>} />
      <FilterForm className="flex items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
      </FilterForm>
      <section className="space-y-2">
        <h2 className="font-medium">Hiệu suất tháng này</h2>
        {yieldRep.rows.length === 0 ? <p className={ui.empty}>Chưa có mẻ nào trong tháng.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Xưởng</th><th>Sản phẩm</th><th className="text-right">Số mẻ</th><th className="text-right">Thành phẩm</th><th className="text-right">Phế phẩm</th><th className="text-right">Hiệu suất</th><th className="text-right">Mục tiêu</th><th className="text-right">Mẻ dưới mục tiêu</th></tr></thead>
            <tbody>
              {yieldRep.rows.map((r) => (
                <tr key={`${r.plant}${r.product}${r.unit}`} className="border-t border-border">
                  <td className="py-1">{PLANT[r.plant] ?? r.plant}</td><td>{r.product}</td>
                  <td className="text-right tabular-nums">{r.batches}</td>
                  <td className="text-right tabular-nums">{Number(r.output).toLocaleString('vi-VN')} {r.unit}</td>
                  <td className="text-right tabular-nums">{Number(r.scrap).toLocaleString('vi-VN')}</td>
                  <td className={cn('text-right tabular-nums', r.yieldBp < r.targetYieldBp && 'text-destructive')}>{pct(r.yieldBp)}</td>
                  <td className="text-right tabular-nums">{pct(r.targetYieldBp)}</td>
                  <td className="text-right tabular-nums">{r.below}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Mẻ gần đây</h2>
        {batches.length === 0 ? <p className={ui.empty}>Chưa có mẻ nào.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Số mẻ</th><th>Ngày</th><th>Sản phẩm</th><th className="text-right">Thành phẩm</th><th className="text-right">Phế phẩm</th><th className="text-right">Hiệu suất</th><th>Phiếu xuất kho</th><th>Người ghi</th><th>Kiểm tra nước</th></tr></thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id} className="border-t border-border">
                  <td className="py-1 font-mono text-xs">{b.batchNo}</td><td>{fmtDate(b.runDate)}{b.tariffWindow && <div className={cn('text-xs', b.tariffWindow === 'PEAK' && !b.peakOverrideReason && 'text-destructive')} title={b.peakOverrideReason ?? ''}>{TARIFF_LABEL[b.tariffWindow]}{b.tariffWindow === 'PEAK' ? ` ${b.peakMinutes} phút${b.peakOverrideReason ? ' (khẩn)' : ''}` : ''}</div>}</td><td>{b.product}</td>
                  <td className="text-right tabular-nums">{Number(b.outputQty).toLocaleString('vi-VN')} {b.unit}</td>
                  <td className="text-right tabular-nums">{Number(b.scrapQty).toLocaleString('vi-VN')}</td>
                  <td className={cn('text-right tabular-nums', b.belowTarget && 'text-destructive')}>{pct(b.yieldBp)}</td>
                  <td>{b.stockDocId ? <a className="underline" href={`/inventory/docs/${b.stockDocId}`}>Xem</a> : ''}</td>
                  <td className="text-xs">{b.createdBy}</td>
                  <td className="text-xs">
                    {b.qcStatus === 'QC_PENDING' && canQc ? <WaterQcForm pid={pid} id={b.id} batchNo={b.batchNo} limits={limits} />
                      : b.qcStatus ? <span className={cn(b.qcStatus === 'QC_REJECTED' && 'text-destructive', b.qcStatus === 'QC_PASSED' && 'text-success')} title={b.qcIssues.join('; ')}>{QC[b.qcStatus]}{b.qcPh != null ? ` · pH ${b.qcPh}, TDS ${b.qcTdsPpm}` : ''}{b.qcStatus === 'QC_PASSED' ? ` · đã giao ${b.dispatchedQty}` : ''}</span> : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Sổ vỏ bình ký quỹ</h2>
        {canCont && <NewContainerAccount pid={pid} props={props.map((p) => ({ id: p.id, name: p.name }))} />}
        {accounts.length === 0 ? <p className={ui.empty}>Chưa mở sổ vỏ bình nào.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Nơi nhận</th><th>Loại</th><th className="text-right">Đã giao</th><th className="text-right">Đã nhận</th><th className="text-right">Mất</th><th className="text-right">Đang giữ</th><th className="text-right">Ký quỹ phải hoàn</th><th className="text-right">Ký quỹ giữ lại</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id} className={cn('border-t border-border align-top', !a.isActive && 'text-muted-foreground')}>
                  <td className="py-1">{a.customerName ?? pname.get(a.counterpartyPropertyId ?? '') ?? a.counterpartyPropertyId}<span className="block text-xs text-muted-foreground">{vnd(a.depositPerUnit)} ₫ / vỏ{a.isActive ? '' : ' · ngừng giao'}</span></td>
                  <td>{a.containerType}</td>
                  <td className="text-right tabular-nums">{a.delivered}</td><td className="text-right tabular-nums">{a.returned}</td><td className="text-right tabular-nums">{a.lost}</td>
                  <td className="text-right font-medium tabular-nums">{a.outstanding}</td>
                  <td className="text-right tabular-nums">{vnd(a.depositHeld)}</td><td className="text-right tabular-nums">{vnd(a.forfeited)}</td>
                  <td>{canCont && <ContainerMoveForm pid={pid} id={a.id} outstanding={a.outstanding} active={a.isActive} lots={lots} />}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <p className="text-xs text-muted-foreground">Ký quỹ vỏ chỉ theo dõi ở đây, không tự ghi sổ cái: kế toán hạch toán nhận / hoàn ký quỹ theo chứng từ thu chi.</p>
      </section>
    </div>
  );
}
