import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { fmtDate, fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ClearSignal, LockImport, ScanNow } from './integrity-client';
import type { SignalList } from './types';

const SEV: Record<string, string> = { CRITICAL: 'bg-destructive/10 text-destructive ring-destructive/30', HIGH: 'bg-warning/10 text-warning ring-warning/30', MEDIUM: 'bg-muted text-muted-foreground ring-border' };
const SEV_LABEL: Record<string, string> = { CRITICAL: 'Nghiêm trọng', HIGH: 'Cao', MEDIUM: 'Cần giải trình' };

/**
 * Phase 123: đối chiếu hoạt động thực tế của phòng (mở khoá, buồng phòng, điện nước, thẻ chưa thu hồi) với trạng thái trên PMS.
 * Dấu hiệu nghiêm trọng đã báo ngay cho quản lý (cảnh báo bảo mật); ở đây xem lại và giải trình từng dấu hiệu.
 */
export default async function IntegrityPage(props0: { searchParams: Promise<{ property?: string; open?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'SEC.INTEGRITY', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý dùng được trang này" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const onlyOpen = searchParams.open !== '0';
  const data = await api<SignalList>(`/properties/${pid}/occupancy-integrity?open=${onlyOpen ? '1' : '0'}`);
  const canImport = hasPermAt(me, 'SEC.LOCK.IMPORT', pid);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Đối soát phòng thực tế" description="Phòng trống, đặt phòng đã huỷ, không đến hoặc đã trả mà vẫn có người mở cửa, buồng phòng thấy đã có người ở, điện nước của phòng tăng hay thẻ phòng chưa thu hồi. Dấu hiệu nghiêm trọng báo ngay cho quản lý; mỗi dấu hiệu cần giải trình." />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {mine.length > 1 && (
          <FilterForm className="flex items-center gap-2">
            <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className={cn(ui.input, 'w-56')}>{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
          </FilterForm>
        )}
        <Link className={ui.ghost} href={`/integrity?property=${pid}&open=${onlyOpen ? '0' : '1'}`}>{onlyOpen ? 'Xem cả dấu hiệu đã giải trình' : 'Chỉ dấu hiệu chưa giải trình'}</Link>
        <ScanNow pid={pid} />
      </div>
      <p className="text-sm text-muted-foreground">Từ {fmtDate(data.from)} đến {fmtDate(data.to)} · {data.lockEvents} lượt mở khoá đã nhập{data.lockEvents === 0 ? ' (chưa nối hệ thống khoá: nhập tệp CSV từ phần mềm khoá để đối chiếu)' : ''}</p>
      {data.rows.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Không có dấu hiệu nào{onlyOpen ? ' chưa giải trình' : ''}.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Phòng</th><th>Dấu hiệu</th><th>Trên PMS</th><th>Lúc</th><th>Mức</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id} className="border-t border-border align-top">
                  <td className="py-1 font-medium tabular-nums">{r.room}</td>
                  <td>{r.label}{typeof r.detail.note === 'string' && <span className="block text-xs text-muted-foreground">{r.detail.note}</span>}</td>
                  <td className="text-xs">{r.pmsLabel}{r.reservationCode && r.reservationId && <Link className="block underline underline-offset-4" href={`/reservations/${r.reservationId}`}>{r.reservationCode}</Link>}</td>
                  <td className="text-xs tabular-nums">{fmtDateTime(r.occurredAt)}<span className="block">Ngày KD {fmtDate(r.businessDate)}</span></td>
                  <td><span className={cn('rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', SEV[r.severity])}>{SEV_LABEL[r.severity]}</span>{r.alerted && <span className="block text-xs text-destructive">Đã báo quản lý</span>}</td>
                  <td>{r.status === 'OPEN' ? <ClearSignal id={r.id} room={r.room} label={r.label} /> : <span className="text-xs text-muted-foreground">{r.clearedBy}: {r.clearNote}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canImport && <LockImport pid={pid} />}
    </div>
  );
}
