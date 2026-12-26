import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDate, fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { AddSheet } from '@/components/pms/add-sheet';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { ExportButtons } from '@/components/pms/export-buttons';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { CorrectLog, HazForm, HazReturned, HazScan, HazTransfer, HazVoid, LogForm, PlantForm, ResolveExceedance, type Limits, type Plant } from './client';

type Log = {
  id: string; plantId: string; plant: { code: string; name: string }; logDate: string; dischargeM3: number | null; influentPh: number | null; effluentPh: number | null;
  bod5: number | null; cod: number | null; tss: number | null; nh4: number | null; totalN: number | null; totalP: number | null; coliform: number | null; oilGrease: number | null;
  labRef: string | null; chemicals: { name: string; qty: number; unit: string }[]; exceeded: { parameter: string; value: number; limit: string }[]; note: string | null;
  correctsId: string | null; correctionReason: string | null; superseded: boolean; recordedBy: string; createdAt: string;
};
type Exceedance = { id: string; plant: { code: string; name: string }; logDate: string; parameter: string; label: string; unit: string; value: number; limit: string; workOrderId: string | null; createdAt: string };
type Manifest = {
  id: string; code: string; category: string; categoryLabel: string; wasteCode: string; description: string; quantityKg: number; unitCount: number | null; storedFrom: string; storageLocation: string | null;
  status: 'STORED' | 'TRANSFERRED' | 'VOID'; transferDate: string | null; collectorName: string | null; collectorLicenseNo: string | null; manifestNo: string | null; returnedCopyAt: string | null; hasScan: boolean; voidReason: string | null;
  state: { code: string; label: string; daysStored: number; daysLeft: number | null } | null; createdBy: string;
};
type Overview = { businessDate: string; maxStoreDays: number; plants: (Plant & { loggedToday: boolean; loggedYesterday: boolean; openExceedances: number })[]; logs: Log[]; exceedances: Exceedance[]; manifests: Manifest[] };

const MANAGER_AT = (me: Me, pid: string) => me.roles.some((r) => (r.propertyId === null || r.propertyId === pid) && (r.role === 'MANAGER' || r.role === 'ADMIN'));
const STATE_VARIANT: Record<string, 'success' | 'warning' | 'destructive' | 'secondary' | 'info'> = { STORED_OK: 'secondary', STORED_WARN: 'warning', STORED_OVERDUE: 'destructive', COPY_PENDING: 'info', COPY_OVERDUE: 'destructive', TRANSFERRED: 'success' };
const n = (v: number | null) => (v === null ? '' : String(v).replace('.', ','));
const limitText = (l: Limits) =>
  [l.phMin !== null || l.phMax !== null ? `pH ${n(l.phMin)}–${n(l.phMax)}` : '', l.bod5 !== null ? `BOD5 ≤ ${n(l.bod5)}` : '', l.cod !== null ? `COD ≤ ${n(l.cod)}` : '', l.tss !== null ? `TSS ≤ ${n(l.tss)}` : '', l.nh4 !== null ? `Amoni ≤ ${n(l.nh4)}` : '', l.totalN !== null ? `Tổng N ≤ ${n(l.totalN)}` : '', l.totalP !== null ? `Tổng P ≤ ${n(l.totalP)}` : '', l.coliform !== null ? `Coliform ≤ ${n(l.coliform)}` : '', l.oilGrease !== null ? `Dầu mỡ ≤ ${n(l.oilGrease)}` : '']
    .filter(Boolean)
    .join('; ');

/**
 * Phase 137: tuân thủ môi trường. Trạm xử lý nước thải ghi nhật ký vận hành mỗi ngày (chỉ ghi thêm, sai thì ghi bản sửa); số đo vượt
 * QCVN 14:2025/BTNMT hoặc giới hạn giấy phép thì mở phiếu sửa chữa và báo quản lý. Chất thải nguy hại: lưu giữ tối đa 1 năm, chứng từ
 * chuyển giao cho đơn vị có giấy phép, liên chứng từ phải về trong 6 tháng.
 */
export default async function EnvironmentPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => p.kind !== 'SPA' && p.kind !== 'RESTAURANT' && hasPermAt(me, 'HK.ENV', p.id));
  if (!mine.length) return <EmptyState title="Cần quyền môi trường (HK.ENV): quản lý hoặc kỹ thuật được cấp" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const manager = MANAGER_AT(me, pid);
  let ov: Overview;
  try {
    ov = await api<Overview>(`/properties/${pid}/environment`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được số liệu môi trường.'}</Alert>;
  }
  const active = ov.plants.filter((p) => p.isActive);
  const bd = ov.businessDate;
  const month = bd.slice(0, 7);
  const live = ov.manifests.filter((m) => m.status !== 'VOID');

  return (
    <div className="max-w-6xl space-y-6">
      <Link href={`/maintenance?property=${pid}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Bảo trì thiết bị</Link>
      <PageHeader title="Nước thải, chất thải" description="Sổ vận hành trạm xử lý nước thải theo ngày và chứng từ chất thải nguy hại, để xuất trình khi cơ quan môi trường kiểm tra. Số đo vượt quy chuẩn tự mở phiếu sửa chữa và báo quản lý." />
      {mine.length > 1 && (
        <FilterForm className="flex items-center gap-2 text-sm">
          <PropertyGate name="property"><select name="property" defaultValue={pid} className={cn(ui.input, 'w-56')} aria-label="Cơ sở">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        </FilterForm>
      )}

      {ov.exceedances.length > 0 && (
        <section className="space-y-2 rounded-xl border border-destructive/40 p-4">
          <h2 className="font-semibold text-destructive">Vượt chuẩn chưa khắc phục ({ov.exceedances.length})</h2>
          <ul className="space-y-2 text-sm">
            {ov.exceedances.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                <span>
                  <b>{e.plant.code}</b> ngày {fmtDate(e.logDate)}: {e.label} {n(e.value)}{e.unit ? ` ${e.unit}` : ''} (giới hạn {e.limit})
                  {e.workOrderId && <Link href={`/maintenance?property=${pid}`} className={`${ui.rowLink} ml-2 text-xs`}>Phiếu sửa chữa</Link>}
                </span>
                <ResolveExceedance id={e.id} subject={`${e.plant.code} ${e.label} ngày ${fmtDate(e.logDate)}`} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Trạm xử lý nước thải</h2>
          <div className="flex flex-wrap items-center gap-2">
            {manager && <PlantForm propertyId={pid} />}
            {/* Form ghi nhật ký nằm trong ngăn bên (rà giao diện 26/12, C3): trang mở ra là thấy trạm nào đã ghi, trạm nào chưa */}
            {active.length > 0 && (
              <AddSheet label="Ghi nhật ký vận hành" variant="primary" description="Mỗi trạm ghi một lần mỗi ngày. Số đo vượt quy chuẩn sẽ tự mở phiếu sửa chữa và báo quản lý.">
                <LogForm plants={active} today={bd} />
              </AddSheet>
            )}
          </div>
        </div>
        {ov.plants.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Chưa khai báo trạm xử lý nào.{manager ? '' : ' Quản lý cơ sở khai báo trạm và giới hạn xả thải theo giấy phép.'}</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="min-w-28 py-1">Trạm</th><th className="min-w-56">Quy chuẩn, giới hạn</th><th className="whitespace-nowrap pl-3 text-right">Công suất</th><th className="whitespace-nowrap pl-3">Hôm qua</th><th className="whitespace-nowrap pl-3">Hôm nay</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {ov.plants.map((p) => (
                <tr key={p.id} className={cn('border-t border-border align-top', !p.isActive && 'text-muted-foreground')}>
                  <td className="py-1.5"><b>{p.code}</b> {p.name}{!p.isActive && <span className="block text-xs">Đã ngừng</span>}</td>
                  <td className="text-xs">{p.standard === 'QCVN14_2025' ? `QCVN 14:2025 cột ${p.column}` : `Giấy phép ${p.permitRef ?? ''}`}<span className="block text-muted-foreground">{limitText(p.limits)}</span></td>
                  <td className="whitespace-nowrap pl-3 text-right tabular-nums">{p.designCapacityM3 !== null ? `${n(p.designCapacityM3)} m³/ngày` : ''}</td>
                  <td className="pl-3">{p.isActive && (p.loggedYesterday ? <Badge variant="success">Đã ghi</Badge> : <Badge variant="warning">Chưa ghi</Badge>)}</td>
                  <td className="pl-3">{p.isActive && (p.loggedToday ? <Badge variant="success">Đã ghi</Badge> : <Badge variant="outline">Chưa ghi</Badge>)}</td>
                  <td>{manager && <PlantForm propertyId={pid} plant={p} />}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Nhật ký 31 ngày gần nhất</h2>
          <ExportButtons href={`/maintenance/environment/export?property=${pid}&month=${month}`} csv />
        </div>
        {ov.logs.length === 0 ? <p className={ui.empty}>Chưa có nhật ký.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Ngày</th><th>Trạm</th><th className="text-right">m³</th><th className="text-right">pH ra</th><th className="pl-4">Phòng thí nghiệm</th><th>Hoá chất</th><th>Vượt chuẩn</th><th>Người ghi</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {ov.logs.map((l) => (
                  <tr key={l.id} className={cn('border-t border-border align-top', l.superseded && 'text-muted-foreground line-through')}>
                    <td className="py-1.5 tabular-nums">{fmtDate(l.logDate)}{l.correctsId && <span className="block text-xs no-underline">Bản sửa: {l.correctionReason}</span>}</td>
                    <td>{l.plant.code}</td>
                    <td className="text-right tabular-nums">{n(l.dischargeM3)}</td>
                    <td className="text-right tabular-nums">{n(l.effluentPh)}</td>
                    <td className="pl-4 text-xs">{[l.bod5 !== null && `BOD5 ${n(l.bod5)}`, l.cod !== null && `COD ${n(l.cod)}`, l.tss !== null && `TSS ${n(l.tss)}`, l.nh4 !== null && `Amoni ${n(l.nh4)}`, l.coliform !== null && `Coliform ${n(l.coliform)}`].filter(Boolean).join(', ')}{l.labRef && <span className="block text-muted-foreground">Phiếu {l.labRef}</span>}</td>
                    <td className="text-xs">{l.chemicals.map((c) => `${c.name} ${n(c.qty)} ${c.unit}`).join(', ')}</td>
                    <td>{l.exceeded.length > 0 && <Badge variant="destructive">{l.exceeded.length} chỉ tiêu</Badge>}</td>
                    <td className="text-xs">{l.recordedBy}<span className="block text-muted-foreground">{fmtDateTime(l.createdAt)}</span></td>
                    <td>{!l.superseded && !l.correctsId && <CorrectLog log={{ id: l.id, plantId: l.plantId, logDate: l.logDate }} plants={ov.plants} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Chất thải nguy hại</h2>
          <HazForm propertyId={pid} today={bd} />
        </div>
        <p className="text-sm text-muted-foreground">Lưu giữ tối đa {ov.maxStoreDays} ngày kể từ ngày bắt đầu (báo trước 30 ngày). Chuyển giao cho đơn vị có giấy phép xử lý chất thải nguy hại; liên chứng từ phải gửi về trong 6 tháng. Bản scan chứng từ chỉ mở được ở đây và mỗi lần mở được ghi nhật ký.</p>
        {live.length === 0 && ov.manifests.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Chưa có lô chất thải nguy hại nào.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Lô</th><th>Loại, mã CTNH</th><th className="text-right">Khối lượng</th><th className="pl-4">Lưu giữ</th><th>Tình trạng</th><th>Chuyển giao</th></tr></thead>
              <tbody>
                {ov.manifests.map((m) => (
                  <tr key={m.id} className={cn('border-t border-border align-top', m.status === 'VOID' && 'text-muted-foreground line-through')}>
                    <td className="py-1.5 font-medium">{m.code}<span className="block text-xs font-normal text-muted-foreground">{m.createdBy}</span></td>
                    <td>{m.categoryLabel}<span className="block text-xs text-muted-foreground">{m.wasteCode}, {m.description}</span></td>
                    <td className="text-right tabular-nums">{n(m.quantityKg)} kg{m.unitCount ? <span className="block text-xs text-muted-foreground">{m.unitCount} cái</span> : null}</td>
                    <td className="pl-4 text-xs tabular-nums">Từ {fmtDate(m.storedFrom)}{m.storageLocation && <span className="block text-muted-foreground">{m.storageLocation}</span>}</td>
                    <td>{m.status === 'VOID' ? <span className="text-xs no-underline">Huỷ: {m.voidReason}</span> : m.state && <><Badge variant={STATE_VARIANT[m.state.code] ?? 'secondary'}>{m.state.label}</Badge>{m.state.daysLeft !== null && <span className="block text-xs text-muted-foreground">còn {m.state.daysLeft} ngày</span>}</>}</td>
                    <td className="text-xs">
                      {m.status === 'STORED' && (
                        <div className="flex flex-wrap gap-1">
                          <HazTransfer id={m.id} code={m.code} today={bd} />
                          {manager && <HazVoid id={m.id} code={m.code} />}
                        </div>
                      )}
                      {m.status === 'TRANSFERRED' && (
                        <>
                          {fmtDate(m.transferDate!)}, {m.collectorName}<span className="block text-muted-foreground">Giấy phép {m.collectorLicenseNo}, chứng từ {m.manifestNo}</span>
                          {m.returnedCopyAt ? <span className="block">Nhận lại liên chứng từ {fmtDate(m.returnedCopyAt)}</span> : <HazReturned id={m.id} today={bd} />}
                        </>
                      )}
                      {m.status !== 'VOID' && (m.hasScan ? <a className="mt-1 block underline underline-offset-4" href={`/maintenance/environment/scan?id=${m.id}`} target="_blank" rel="noreferrer">Xem bản scan</a> : <HazScan id={m.id} />)}
                    </td>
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
