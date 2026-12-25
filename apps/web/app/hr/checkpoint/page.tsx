import { PropertyGate } from '@/components/pms/filter-form';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { CheckpointDisplay } from './checkpoint-client';

/** Phase 70: màn hình mã điểm chấm công (đặt tại cơ sở). Nhân viên nhập mã này khi chấm công bằng điện thoại. */
export default async function CheckpointPage(props0: { searchParams: Promise<{ pid?: string; property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'HR.ATTENDANCE', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý, nhân sự mở được màn hình mã chấm công" />;
  const pid = mine.find((p) => p.id === (searchParams.pid ?? searchParams.property))?.id ?? mine[0].id;
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <PageHeader title="Màn hình chấm công" meta={mine.find((p) => p.id === pid)?.name ?? pid} description="Để màn hình này mở tại quầy hoặc phòng nhân viên. Mã đổi mỗi phút và chỉ dùng được ở cơ sở này; chụp gửi người ở nhà thì sau hai phút mã đã hết hạn." />
      <form className="flex items-center gap-2 text-sm">
        <PropertyGate name="pid"><select name="pid" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <button className="rounded-md border border-border px-2 py-1">Đổi cơ sở</button>
      </form>
      <CheckpointDisplay pid={pid} />
    </div>
  );
}
