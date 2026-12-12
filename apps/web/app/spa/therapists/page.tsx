import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { TherapistRow } from './row';

type T = { id: string; name: string; gender: string | null; commissionBp: number; isActive: boolean };

/** Phase 46: tỷ lệ hoa hồng kỹ thuật viên spa (quản lý) */
export default async function TherapistsPage({ searchParams }: { searchParams: { property?: string } }) {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => me.roles.some((r) => ['ADMIN', 'MANAGER'].includes(r.role) && (r.propertyId === null || r.propertyId === p.id)));
  const withSpa = [];
  for (const p of mine) { const ts = await api<T[]>(`/properties/${p.id}/spa/therapists`).catch(() => null); if (ts && ts.length) withSpa.push({ p, ts }); }
  const sel = withSpa.find((x) => x.p.id === searchParams.property) ?? withSpa[0];
  if (!sel) return <EmptyState title="Chưa có kỹ thuật viên spa nào bạn quản lý" />;
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Kỹ thuật viên spa" description="Tỷ lệ hoa hồng trên giá khách trả. Hoa hồng chỉ ghi nhận khi lịch đã hoàn tất và đã thu đủ tiền hoặc đã ghi vào phòng khách đang ở; xem ở Báo cáo, mục Hoa hồng kỹ thuật viên spa." />
      {withSpa.length > 1 && <PropertyChips items={withSpa.map((x) => x.p)} active={sel.p.id} href={(id) => `/spa/therapists?property=${id}`} />}
      <table className="w-full text-sm">
        <thead className="text-left text-muted-foreground"><tr><th className="py-1">Kỹ thuật viên</th><th>Hoa hồng %</th><th>Đang làm</th><th /></tr></thead>
        <tbody>{sel.ts.map((t) => <TherapistRow key={t.id} t={t} />)}</tbody>
      </table>
    </div>
  );
}
