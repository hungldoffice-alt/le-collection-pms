import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDateTime, SHIFT_LOG_CATEGORY_LABEL } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { NewEntry, ResolveForm } from './shift-log-client';
import { ui } from '@/lib/ui';

type Entry = { id: string; category: string; categoryLabel: string; priority: string; priorityLabel: string; needsAck: boolean; title: string; body: string | null; roomNumber: string | null; createdBy: string; createdAt: string; resolvedBy: string | null; resolvedAt: string | null; resolution: string | null; acks: { shiftId: string; username: string; ackedAt: string }[] };
const ROLES = ['FRONT_OFFICE', 'HOUSEKEEPING', 'FNB', 'ACCOUNTANT', 'MANAGER'];

/** Phase 87: sổ giao ca điện tử */
export default async function ShiftLogPage(
  props0: { searchParams: Promise<{ p?: string; property?: string; status?: string; category?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'HK.SHIFTLOG', p.id) || me.roles.some((r) => ROLES.includes(r.role) && (r.propertyId === p.id || r.propertyId === null)));
  if (!mine.length) return <EmptyState title="Chỉ lễ tân, buồng phòng, nhà hàng, kế toán, quản lý dùng sổ giao ca" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const status = searchParams.status === 'resolved' || searchParams.status === 'all' ? searchParams.status : 'open';
  const canWrite = hasPermAt(me, 'HK.SHIFTLOG', pid);
  const qs = new URLSearchParams({ status, ...(searchParams.category ? { category: searchParams.category } : {}) });
  const rows = await api<Entry[]>(`/properties/${pid}/shift-log?${qs}`).catch(() => [] as Entry[]);
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Sổ giao ca" description="Ghi việc dở cho ca sau: khách VIP sắp đến, folio chưa xử lý xong, sự cố kỹ thuật, sự cố với khách. Việc mức Cao / Khẩn phải được người nhận ca lễ tân xác nhận đã đọc khi mở ca. Không xoá việc, chỉ đóng kèm cách đã xử lý." />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <select name="status" aria-label="Trạng thái" defaultValue={status} className="rounded-md border border-border bg-background px-2 py-1"><option value="open">Đang mở</option><option value="resolved">Đã đóng</option><option value="all">Tất cả</option></select>
        <select name="category" aria-label="Phân loại" defaultValue={searchParams.category ?? ''} className="rounded-md border border-border bg-background px-2 py-1"><option value="">Mọi loại</option>{Object.entries(SHIFT_LOG_CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </FilterForm>
      {canWrite && <NewEntry pid={pid} />}
      {rows.length === 0 ? <p className={ui.empty}>Không có việc nào.</p> : (
        <ul className="space-y-2">
          {rows.map((e) => (
            <li key={e.id} className={cn('rounded-lg border bg-card p-3 text-sm', e.priority === 'URGENT' && !e.resolvedAt && 'border-destructive/60', e.priority === 'HIGH' && !e.resolvedAt && 'border-warning/60')}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">{e.title}</span>
                <span className="text-xs text-muted-foreground"><span className={cn(e.priority === 'URGENT' && 'text-destructive', e.priority === 'HIGH' && 'text-warning')}>{e.priorityLabel}</span> · {e.categoryLabel}{e.roomNumber ? ` · phòng ${e.roomNumber}` : ''} · {e.createdBy} {fmtDateTime(e.createdAt)}</span>
              </div>
              {e.body && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{e.body}</p>}
              {e.acks.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Đã đọc khi nhận ca: {e.acks.map((a) => `${a.username} ${fmtDateTime(a.ackedAt)}`).join(', ')}</p>}
              {e.resolvedAt ? <p className="mt-1 text-xs text-success">Đã xử lý: {e.resolution} ({e.resolvedBy} {fmtDateTime(e.resolvedAt)})</p> : canWrite && <div className="mt-2"><ResolveForm pid={pid} id={e.id} /></div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
