import { AddSheet } from '@/components/pms/add-sheet';
import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate, fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { EquipmentForm, OpenWorkOrderForm, ScanButton, WorkOrderActions } from './maintenance-client';
import { WO_KIND_LABEL, WO_STATUS_LABEL, type HealthRow, type WorkOrderRow } from './types';
import { ui } from '@/lib/ui';

type AssetLite = { id: string; code: string; name: string; status: string; isCritical?: boolean };

/** Phase 98: điểm sức khoẻ thiết bị trọng yếu và phiếu công việc kỹ thuật */
export default async function MaintenancePage(props0: { searchParams: Promise<{ p?: string; property?: string; all?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'HK.MAINT', p.id));
  if (!mine.length) return <EmptyState title="Chỉ kỹ thuật, buồng phòng và quản lý dùng trang bảo trì thiết bị" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const canAsset = hasPermAt(me, 'FA.ASSET', pid);
  const isManager = me.roles.some((r) => r.role === 'ADMIN' || (r.role === 'MANAGER' && (r.propertyId === null || r.propertyId === pid)));
  const [health, orders, assets] = await Promise.all([
    api<HealthRow[]>(`/properties/${pid}/equipment-health`),
    api<WorkOrderRow[]>(`/properties/${pid}/work-orders${searchParams.all ? '' : '?status=ACTIVE'}`),
    canAsset ? api<AssetLite[]>(`/assets?propertyId=${pid}`).catch(() => [] as AssetLite[]) : Promise.resolve([] as AssetLite[]),
  ]);
  const liveAssets = assets.filter((a) => a.status !== 'DISPOSED');
  const pickAssets = health.length ? health.map((h) => ({ id: h.assetId, code: h.code, name: h.name })) : liveAssets;
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Bảo trì thiết bị" description="Điểm sức khoẻ 0-100 của chiller, máy phát, máy giặt công nghiệp, lọc RO… tính từ tuổi thiết bị, hạn bảo dưỡng và số lần hỏng 90 ngày. Dưới 60 điểm hệ thống tự mở phiếu kiểm tra phòng ngừa." />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <label className="flex items-center gap-1"><input type="checkbox" name="all" value="1" defaultChecked={!!searchParams.all} /> Cả phiếu đã đóng</label>
        {isManager && <ScanButton pid={pid} />}
        <a href={`/maintenance/spares?property=${pid}`} className={ui.link}>Phụ tùng thiết yếu, bảo hành</a>
        <a href={`/maintenance/environment?property=${pid}`} className={ui.link}>Nước thải, chất thải nguy hại</a>
        <a href={`/maintenance/locks?property=${pid}`} className={ui.link}>Khoá cửa thông minh</a>
      </FilterForm>
      <section className="space-y-2">
        <h2 className="font-medium">Sức khoẻ thiết bị trọng yếu</h2>
        {health.length ? (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Thiết bị</th><th className="px-3 py-2 text-right">Điểm</th><th className="px-3 py-2">Trừ điểm</th><th className="px-3 py-2">Bảo dưỡng</th><th className="px-3 py-2">Phiếu đang mở</th></tr></thead>
              <tbody>
                {health.map((h) => (
                  <tr key={h.assetId} className={cn('border-t border-border align-top', h.belowThreshold && 'bg-destructive/5')}>
                    <td className="px-3 py-2"><div className="font-medium">{h.code} {h.name}</div><div className="text-xs text-muted-foreground">{[h.equipmentLabel, h.location].filter(Boolean).join(', ')}</div></td>
                    <td className={cn('px-3 py-2 text-right text-lg font-semibold tabular-nums', h.belowThreshold && 'text-destructive')}>{h.score}</td>
                    <td className="px-3 py-2 text-xs">tuổi −{h.parts.age}, bảo dưỡng −{h.parts.service}, hỏng −{h.parts.faults} ({h.faults90} lần / 90 ngày)</td>
                    <td className={cn('px-3 py-2 text-xs', h.serviceOverdue && 'font-medium text-destructive')}>gần nhất {h.lastServicedAt ? fmtDate(h.lastServicedAt) : 'chưa ghi'}<br />đến hạn {fmtDate(h.nextServiceDue)}{h.serviceOverdue ? ' (quá hạn)' : ''}</td>
                    <td className="px-3 py-2 text-xs">{h.openWorkOrders.map((o) => o.title).join('; ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={ui.empty}>Chưa có thiết bị nào được theo dõi. {canAsset ? 'Bấm Thêm thiết bị theo dõi để chọn tài sản.' : 'Nhờ kế toán tài sản đánh dấu thiết bị trọng yếu.'}</p>
        )}
        {canAsset && liveAssets.length > 0 && <AddSheet label="Thêm thiết bị theo dõi"><EquipmentForm assets={liveAssets.filter((a) => !a.isCritical)} /></AddSheet>}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Phiếu công việc</h2>
        <AddSheet label="Mở phiếu công việc"><OpenWorkOrderForm pid={pid} assets={pickAssets} /></AddSheet>
        {orders.length ? (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Việc</th><th className="px-3 py-2">Loại</th><th className="px-3 py-2">Mở</th><th className="px-3 py-2">Trạng thái</th><th className="px-3 py-2">Xử lý</th></tr></thead>
              <tbody>
                {[...orders].sort((a, b) => (a.priority === 'HIGH' ? 0 : 1) - (b.priority === 'HIGH' ? 0 : 1)).map((w) => (
                  <tr key={w.id} className="border-t border-border align-top">
                    <td className="px-3 py-2"><div className="font-medium">{w.priority === 'HIGH' && <span className="mr-1.5 rounded bg-destructive/10 px-1.5 py-0.5 text-2xs font-semibold text-destructive">Ưu tiên cao</span>}{w.title}</div>{w.asset && <div className="text-xs text-muted-foreground">{w.asset.code} {w.asset.name}</div>}{w.description && <div className="text-xs text-muted-foreground">{w.description}</div>}</td>
                    <td className="px-3 py-2 text-xs">{WO_KIND_LABEL[w.kind]}</td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">{fmtDateTime(w.openedAt)}<br />{w.openedBy}{w.warrantyRespondBy && <div className={cn(['OPEN', 'IN_PROGRESS'].includes(w.status) && new Date(w.warrantyRespondBy).getTime() < Date.now() ? 'text-destructive' : 'text-info')}>Hãng phản hồi trước {fmtDateTime(w.warrantyRespondBy)}</div>}</td>
                    <td className="px-3 py-2 text-xs">{WO_STATUS_LABEL[w.status]}{w.doneAt && <div className="text-muted-foreground">{w.doneBy}, {fmtDateTime(w.doneAt)}{w.resultNote ? `: ${w.resultNote}` : ''}</div>}</td>
                    <td className="px-3 py-2"><WorkOrderActions pid={pid} w={w} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={ui.empty}>Không có phiếu đang mở.</p>
        )}
      </section>
    </div>
  );
}
