import Link from 'next/link';
import type { OrgDeptNode, OrgPerson, OrgStructure } from '@/lib/api';
import { EmptyState } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';

/**
 * 14/12: sơ đồ tổ chức nhân sự. Khối văn phòng điều hành (tổng công ty) theo phòng ban;
 * mỗi khách sạn, cơ sở chỉ ba cấp: Quản lý cơ sở → Phụ trách bộ phận → Nhân viên.
 * Chỉ xem; đổi cấp, bộ phận ở tab Nhân viên.
 */
export function OrgChart({ org }: { org: OrgStructure }) {
  if (!org.hq && org.properties.length === 0) return <EmptyState title="Chưa có cơ sở bạn được xem nhân sự" />;
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">Cơ cấu hồ sơ nhân sự, không phải quyền phần mềm. Quyền vẫn gán theo chức danh ở Quản trị &gt; Chức danh. Đổi cấp hoặc bộ phận của một người ở tab Nhân viên, nút Đổi vị trí.</p>

      {org.hq && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
          <header className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">Khối văn phòng điều hành · Tổng công ty</h2>
            <span className="text-sm text-muted-foreground tabular-nums">{org.hq.total} người</span>
          </header>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {org.hq.departments.map((d) => <DeptCard key={d.code} d={d} headLabel={d.code === 'HQ_BOD' ? 'Ban điều hành' : 'Trưởng phòng'} />)}
          </div>
        </section>
      )}

      {org.properties.map((p) => (
        <section key={p.id} className="space-y-3 rounded-2xl border border-border bg-card p-4">
          <header className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">{p.name}</h2>
            <Link href={`/hr?tab=staff&property=${p.id}`} className={`${ui.link} -my-2 -mr-2 tabular-nums`}>{p.total} người · danh sách</Link>
          </header>
          <div className="rounded-xl bg-[#F3F1EC] p-3 dark:bg-muted">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Quản lý cơ sở</div>
            {p.managers.length ? <People list={p.managers} strong /> : <p className="text-sm text-warning">Chưa có quản lý cơ sở</p>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {p.departments.filter((d) => d.total > 0).map((d) => <DeptCard key={d.code} d={d} headLabel="Phụ trách bộ phận" />)}
          </div>
          {p.departments.every((d) => d.total === 0) && <p className={ui.empty}>Chưa có nhân viên theo bộ phận.</p>}
        </section>
      ))}
    </div>
  );
}

function DeptCard({ d, headLabel }: { d: OrgDeptNode; headLabel: string }) {
  return (
    <div className={cn('space-y-2 rounded-xl border border-border p-3', d.total === 0 && 'border-dashed text-muted-foreground')}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="font-medium">{d.name}</div>
        <span className="text-xs text-muted-foreground tabular-nums">{d.total}</span>
      </div>
      <div>
        <div className="text-xs text-muted-foreground">{headLabel}</div>
        {d.heads.length ? <People list={d.heads} strong /> : <p className={ui.empty}>Chưa có</p>}
      </div>
      {d.staff.length > 0 && (
        <div>
          <div className="text-xs text-muted-foreground">Nhân viên ({d.staff.length})</div>
          <People list={d.staff} />
        </div>
      )}
    </div>
  );
}

function People({ list, strong }: { list: OrgPerson[]; strong?: boolean }) {
  return (
    <ul className="space-y-0.5 text-sm">
      {list.map((e) => (
        <li key={e.id} className="flex flex-wrap items-baseline gap-x-2">
          <Link href={`/hr/employees/${e.id}`} className={cn('lc-row-link underline-offset-2 hover:underline', strong && 'font-medium')}>{e.fullName}</Link>
          <span className="text-xs text-muted-foreground">{e.position}</span>
          {e.status !== 'ACTIVE' && <Badge variant="outline">{e.status === 'ON_LEAVE' ? 'Nghỉ phép' : 'Tạm đình chỉ'}</Badge>}
        </li>
      ))}
    </ul>
  );
}
