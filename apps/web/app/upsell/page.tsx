import { fmtDate, fmtDateTime, hasRooms } from '@lc/shared';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import type { Me, Property } from '@/lib/api';
import { money } from '@/lib/format';
import { api } from '@/lib/server-api';
import { GenerateButton, OfferActions } from './upsell-client';

type Offer = { id: string; status: 'OFFERED' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'CANCELLED'; token: string | null; code: string; guest: string; checkIn: string; checkOut: string; from: string; to: string; nights: number; pricePerNight: string; total: string; expiresAt: string; acceptedAt: string | null; acceptedBy: string | null; room: string | null };
const STATUS: Record<Offer['status'], string> = { OFFERED: 'Đang mời', ACCEPTED: 'Đã nhận', DECLINED: 'Khách từ chối', EXPIRED: 'Hết hạn', CANCELLED: 'Đã huỷ' };

/** Phase 55: lời mời nâng hạng phòng trước khi đến */
export default async function UpsellPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id && ['MANAGER', 'FRONT_OFFICE', 'SALES'].includes(r.role))));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <EmptyState title="Phần này dành cho lễ tân, kinh doanh và quản lý" />;
  const offers = await api<Offer[]>(`/properties/${prop.id}/upgrade-offers`);
  return (
    <div className="space-y-4">
      <PageHeader title="Mời nâng hạng phòng" description="Khách đến trong 1–2 ngày tới được mời lên hạng phòng kế tiếp khi hạng đó còn trống nhiều hơn số phòng giữ lại. Phụ thu bằng một phần chênh lệch giá công bố. Khách bấm nhận trên link: hệ thống đổi phòng và ghi phụ thu vào folio." />
      <PropertyChips items={allowed} active={prop.id} href={(id) => `/upsell?property=${id}`} />
      <GenerateButton pid={prop.id} />
      {offers.length === 0 ? <EmptyState title="Chưa có lời mời" description="Bấm Tạo lời mời: chỉ đặt phòng đã xác nhận, chưa đến, không phải Nội bộ, đoàn sự kiện hay bán vượt." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm max-md:[&_td]:pr-3 max-md:[&_th]:pr-3">
            <thead className="text-left text-muted-foreground"><tr><th className="max-md:min-w-[9rem]">Đặt phòng</th><th className="max-md:min-w-[7rem]">Kỳ ở</th><th className="max-md:min-w-[9rem]">Từ → lên</th><th className="text-right">Phụ thu / đêm</th><th className="text-right">Tổng</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {offers.map((o) => (
                <tr key={o.id} className="border-t border-border align-top">
                  <td className="py-2">{o.code}<div className="text-muted-foreground">{o.guest}</div></td>
                  <td>{fmtDate(o.checkIn)} – {fmtDate(o.checkOut)}</td>
                  <td>{o.from} → {o.to}{o.room && <div className="text-muted-foreground">phòng {o.room}</div>}</td>
                  <td className="text-right">{money(o.pricePerNight)}</td>
                  <td className="text-right">{money(o.total)}</td>
                  <td>{STATUS[o.status]}<div className="text-xs text-muted-foreground">{o.status === 'OFFERED' ? `hạn ${fmtDateTime(o.expiresAt)}` : o.acceptedAt ? `${fmtDateTime(o.acceptedAt)} (${o.acceptedBy === 'GUEST' ? 'khách' : o.acceptedBy})` : ''}</div></td>
                  <td>{o.status === 'OFFERED' && <OfferActions id={o.id} token={o.token} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
