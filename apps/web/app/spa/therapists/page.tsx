import Link from 'next/link';
import type { Me, Property, SpaResource, SpaServiceItem, SpaTherapist } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { TherapistRow } from './row';
import { ResourceRow, SkillsEditor } from './skills';

type T = { id: string; name: string; gender: string | null; commissionBp: number; isActive: boolean };

/** Phase 46: tỷ lệ hoa hồng kỹ thuật viên spa (quản lý). Phase 125: kỹ năng theo dịch vụ, phòng đôi và phòng VIP. */
export default async function TherapistsPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => me.roles.some((r) => ['ADMIN', 'MANAGER'].includes(r.role) && (r.propertyId === null || r.propertyId === p.id)));
  const withSpa = [];
  for (const p of mine) { const ts = await api<T[]>(`/properties/${p.id}/spa/therapists`).catch(() => null); if (ts && ts.length) withSpa.push({ p, ts }); }
  const sel = withSpa.find((x) => x.p.id === searchParams.property) ?? withSpa[0];
  if (!sel) return <EmptyState title="Chưa có kỹ thuật viên spa nào bạn quản lý" />;
  const cat = await api<{ services: SpaServiceItem[]; therapists: SpaTherapist[]; resources: SpaResource[] }>(`/properties/${sel.p.id}/spa/catalog`);
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Kỹ thuật viên spa" description="Tỷ lệ hoa hồng trên giá khách trả. Hoa hồng chỉ ghi nhận khi lịch đã hoàn tất và đã thu đủ tiền hoặc đã ghi vào phòng khách đang ở; xem ở Báo cáo, mục Hoa hồng kỹ thuật viên spa." />
      {withSpa.length > 1 && <PropertyChips items={withSpa.map((x) => x.p)} active={sel.p.id} href={(id) => `/spa/therapists?property=${id}`} />}
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="text-left text-muted-foreground"><tr><th className="py-1">Kỹ thuật viên</th><th>Hoa hồng %</th><th>Đang làm</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>{sel.ts.map((t) => <TherapistRow key={t.id} t={t} />)}</tbody>
      </table></div>

      <section className="space-y-2">
        <h2 className="font-semibold">Kỹ năng</h2>
        <p className="text-sm text-muted-foreground">Chọn dịch vụ mỗi người được làm. Khi đặt lịch, máy chỉ xếp người đủ kỹ năng; chọn tay người chưa có kỹ năng sẽ bị từ chối. Người chưa chọn dịch vụ nào làm được mọi dịch vụ. Thứ tự nhận khách xem ở <Link className="underline" href={`/spa/rotation?property=${sel.p.id}`}>Xoay tua</Link>.</p>
        {cat.therapists.filter((t) => t.isActive).map((t) => <SkillsEditor key={t.id} therapistId={t.id} name={t.name} services={cat.services} selected={t.serviceIds ?? []} />)}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Phòng trị liệu</h2>
        <p className="text-sm text-muted-foreground">Phòng 2 giường dùng cho liệu trình đôi (hai khách cùng giờ). Dịch vụ đánh dấu VIP chỉ xếp vào phòng VIP; dịch vụ thường xếp phòng thường trước.</p>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-muted-foreground"><tr><th className="py-1">Phòng</th><th>Loại</th><th>Số giường</th><th>VIP</th><th>Đang dùng</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>{cat.resources.map((r) => <ResourceRow key={r.id} r={r} />)}</tbody>
        </table></div>
      </section>
    </div>
  );
}
