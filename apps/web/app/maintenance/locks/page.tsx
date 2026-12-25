import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDateTime, LOCK_HEALTH_LABEL } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { ClearFault, ImportReadings, LockDevice, ReadingForm, ScanNow } from './client';

type Row = {
  roomId: string; number: string;
  lock: { id: string; deviceId: string; vendor: string | null; batteryPct: number | null; lastHeartbeatAt: string | null; lastSource: string | null; isActive: boolean; health: string } | null;
  faults: { id: string; kind: string; label: string; priority: string; openedAt: string; escalatedAt: string | null; workOrderId: string | null; batteryPct: number | null }[];
  blocked: boolean;
  nextArrival: { reservationId: string; code: string; at: string; soon: boolean } | null;
};
type Overview = { config: { lowBatteryPct: number; offlineMinutes: number; arrivalWindowHours: number; checkInTime: string }; rooms: Row[] };
const VARIANT: Record<string, 'success' | 'warning' | 'destructive' | 'secondary'> = { ONLINE: 'success', LOW_BATTERY: 'warning', OFFLINE: 'destructive', UNKNOWN: 'secondary' };

/** Phase 151: pin và kết nối khoá cửa thông minh theo phòng, lỗi đang mở, phòng tạm không tự xếp cho khách */
export default async function LocksPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => me.roles.some((r) => (r.propertyId === null || r.propertyId === p.id) && ['ADMIN', 'MANAGER', 'HOUSEKEEPING', 'FRONT_OFFICE'].includes(r.role)));
  if (!mine.length) return <EmptyState title="Chỉ kỹ thuật, buồng phòng, lễ tân và quản lý xem khoá cửa" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const canEdit = hasPermAt(me, 'HK.LOCK', pid);
  const isManager = me.roles.some((r) => (r.propertyId === null || r.propertyId === pid) && (r.role === 'MANAGER' || r.role === 'ADMIN'));
  const d = await api<Overview>(`/properties/${pid}/locks`);
  const withLock = d.rooms.filter((r) => r.lock);
  const blocked = d.rooms.filter((r) => r.blocked);
  const open = d.rooms.reduce((n, r) => n + r.faults.length, 0);
  return (
    <div className="max-w-6xl space-y-5">
      <Link href={`/maintenance?property=${pid}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Bảo trì thiết bị</Link>
      <PageHeader
        title="Khoá cửa thông minh"
        description={`Pin dưới ${d.config.lowBatteryPct}% hoặc mất tín hiệu quá ${d.config.offlineMinutes} phút thì hệ thống mở phiếu kỹ thuật; ưu tiên cao khi khách đến phòng đó trong ${d.config.arrivalWindowHours} giờ (giờ nhận phòng mặc định ${d.config.checkInTime}). Phòng có khoá mất kết nối không được tự xếp cho khách (đặt online, danh sách chờ, nâng hạng, sao chép đặt phòng) cho đến khi kỹ thuật xử lý xong.`}
      />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        {isManager && canEdit && <ScanNow pid={pid} />}
      </FilterForm>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border p-3 text-sm"><div className="text-2xl font-semibold tabular-nums">{withLock.length}/{d.rooms.length}</div>phòng đã khai khoá</div>
        <div className={cn('rounded-lg border p-3 text-sm', open > 0 && 'border-warning')}><div className="text-2xl font-semibold tabular-nums">{open}</div>lỗi khoá đang mở</div>
        <div className={cn('rounded-lg border p-3 text-sm', blocked.length > 0 && 'border-destructive')}><div className="text-2xl font-semibold tabular-nums">{blocked.length}</div>phòng tạm không tự xếp{blocked.length > 0 && `: ${blocked.map((r) => r.number).join(', ')}`}</div>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr><th className="px-3 py-2">Phòng</th><th className="px-3 py-2">Khoá</th><th className="px-3 py-2">Tình trạng</th><th className="px-3 py-2 text-right">Pin</th><th className="px-3 py-2">Tín hiệu cuối</th><th className="px-3 py-2">Khách sắp đến</th><th className="px-3 py-2">Lỗi đang mở</th></tr>
          </thead>
          <tbody className="divide-y">
            {d.rooms.map((r) => (
              <tr key={r.roomId} className={cn(r.blocked && 'bg-destructive/5')}>
                <td className="px-3 py-2 font-medium">{r.number}</td>
                <td className="px-3 py-2 text-xs">{r.lock ? <>{r.lock.deviceId}{r.lock.vendor && ` · ${r.lock.vendor}`}{!r.lock.isActive && ' · tắt theo dõi'}</> : <span className="text-muted-foreground">Chưa khai</span>}{canEdit && <LockDevice pid={pid} roomId={r.roomId} current={r.lock ? { deviceId: r.lock.deviceId, vendor: r.lock.vendor, isActive: r.lock.isActive } : null} />}</td>
                <td className="px-3 py-2">{r.lock && <Badge variant={VARIANT[r.lock.health] ?? 'secondary'}>{LOCK_HEALTH_LABEL[r.lock.health] ?? r.lock.health}</Badge>}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.lock?.batteryPct ?? '–'}{r.lock?.batteryPct !== null && r.lock?.batteryPct !== undefined && '%'}</td>
                <td className="px-3 py-2 text-xs">{r.lock?.lastHeartbeatAt ? fmtDateTime(r.lock.lastHeartbeatAt) : '–'}</td>
                <td className="px-3 py-2 text-xs">{r.nextArrival ? <><Link className="underline" href={`/reservations/${r.nextArrival.reservationId}`}>{r.nextArrival.code}</Link> · {fmtDateTime(r.nextArrival.at)}{r.nextArrival.soon && <span className="ml-1 font-semibold text-destructive">sắp đến</span>}</> : '–'}</td>
                <td className="space-y-1 px-3 py-2 text-xs">
                  {r.faults.map((f) => (
                    <div key={f.id} className="space-y-0.5">
                      <div><span className={cn('font-medium', f.priority === 'HIGH' && 'text-destructive')}>{f.label}</span>{f.priority === 'HIGH' && ' · ưu tiên cao'} · từ {fmtDateTime(f.openedAt)}{f.workOrderId && <> · <Link className="underline" href={`/maintenance?property=${pid}`}>phiếu kỹ thuật</Link></>}</div>
                      {canEdit && <ClearFault id={f.id} label={`Phòng ${r.number}: ${f.label}`} />}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <div className="grid gap-4 md:grid-cols-2">
          <ReadingForm pid={pid} rooms={withLock.map((r) => r.number)} />
          <ImportReadings pid={pid} />
        </div>
      )}
    </div>
  );
}
