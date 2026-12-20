import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { DateInput } from '@/components/pms/date-input';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { LinkTabs } from '@/components/ui/link-tabs';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { TaskList } from '../[id]/event-client';
import { type EventTask, type TaskDept, TASK_DEPT_LABEL } from '../types';

const addDays = (s: string, n: number) => new Date(Date.parse(s.slice(0, 10) + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Phase 50: bảng việc BEO theo bộ phận (bếp / F&B, kỹ thuật, dựng / dọn) của các sự kiện đang giữ chỗ hoặc đã chốt. */
export default async function EventTasksPage(
  props0: { searchParams: Promise<{ property?: string; dept?: string; from?: string; to?: string; status?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id && ['MANAGER', 'SALES', 'FRONT_OFFICE', 'ACCOUNTANT', 'FNB', 'HOUSEKEEPING'].includes(r.role))));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <EmptyState title="Phần này dành cho kinh doanh và các bộ phận vận hành sự kiện" />;
  const bd = prop.businessDate.slice(0, 10);
  const from = searchParams.from ?? bd;
  const to = searchParams.to ?? addDays(bd, 2);
  const dept = (Object.keys(TASK_DEPT_LABEL) as TaskDept[]).includes(searchParams.dept as TaskDept) ? (searchParams.dept as TaskDept) : undefined;
  const status = searchParams.status === 'ALL' ? 'ALL' : 'OPEN';
  const qs = new URLSearchParams({ from, to, status, ...(dept ? { department: dept } : {}) });
  const tasks = await api<EventTask[]>(`/properties/${prop.id}/event-tasks?${qs}`);
  const canDo = me.roles.some((r) => r.role === 'ADMIN' || (['SALES', 'MANAGER', 'FNB', 'HOUSEKEEPING'].includes(r.role) && (r.propertyId === null || r.propertyId === prop.id)));
  const href = (o: Record<string, string | undefined>) => `/mice/tasks?${new URLSearchParams(Object.entries({ property: prop.id, from, to, status, dept, ...o }).filter(([, v]) => v) as [string, string][])}`;
  return (
    <div className="space-y-4">
      <Link href={`/mice?property=${prop.id}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Sự kiện</Link>
      <PageHeader title="Việc sự kiện" description="Sinh từ BEO đã phát hành: dựng trước giờ bắt đầu, phần việc của bếp và kỹ thuật, dọn sau giờ kết thúc. Phát hành BEO mới thì việc chưa xong được thay." />
      <PropertyChips items={allowed} active={prop.id} href={(id) => `/mice/tasks?property=${id}`} />
      <LinkTabs active={dept ?? 'ALL'} items={[{ key: 'ALL', label: 'Tất cả', href: href({ dept: undefined }) }, ...(Object.keys(TASK_DEPT_LABEL) as TaskDept[]).map((d) => ({ key: d, label: TASK_DEPT_LABEL[d], href: href({ dept: d }) }))]} />
      <form className="flex flex-wrap items-end gap-3" action="/mice/tasks">
        <input type="hidden" name="property" value={prop.id} />
        {dept && <input type="hidden" name="dept" value={dept} />}
        <Field label="Từ ngày" htmlFor="tk-from"><DateInput id="tk-from" name="from" defaultValue={from} /></Field>
        <Field label="Đến ngày" htmlFor="tk-to"><DateInput id="tk-to" name="to" defaultValue={to} /></Field>
        <Field label="Trạng thái" htmlFor="tk-status"><NativeSelect id="tk-status" name="status" defaultValue={status}><option value="OPEN">Chưa xong</option><option value="ALL">Tất cả</option></NativeSelect></Field>
        <Button type="submit" variant="outline">Xem</Button>
      </form>
      {tasks.length ? <TaskList tasks={tasks} canDo={canDo} /> : <EmptyState title="Không có việc trong khoảng ngày này" description="Việc xuất hiện sau khi kinh doanh phát hành BEO cho sự kiện giữ chỗ hoặc đã chốt." />}
    </div>
  );
}
