import { fmtDate, fmtDateTime, hasRooms, PREARRIVAL_STATE_LABEL, type PrearrivalState } from '@lc/shared';
import Link from 'next/link';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { CopyLink, ReviewButton } from './client';
import { NoAccess } from '@/components/pms/no-access';

type Board = {
  businessDate: string;
  summary: { arrivals: number; submitted: number; toReview: number; opened: number; notSent: number };
  items: { reservationId: string; code: string; guest: string; checkIn: string; checkOut: string; pax: number; eta: string | null; pickup: boolean; state: PrearrivalState; id: string | null; submittedAt: string | null; selfReported: number; spa: number; note: string | null }[];
};
const VARIANT: Record<PrearrivalState, 'outline' | 'secondary' | 'info' | 'warning' | 'success'> = { NOT_SENT: 'outline', SENT: 'secondary', OPENED: 'info', SUBMITTED: 'warning', REVIEWED: 'success' };

/**
 * Phase 167: khách đến trong 7 ngày tới và liên kết nhận phòng trước. Tin 48 giờ trước ngày đến tự kèm liên kết; khách tự khai người ở (điền sẵn
 * khai báo lưu trú), giờ đến, chuyến bay, xin xe đón, đặt trước spa. Lễ tân xem rồi đánh dấu, đối chiếu giấy tờ thật lúc nhận phòng.
 */
export default async function PrearrivalPage(props0: { searchParams: Promise<{ property?: string; days?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const can = (pid: string) => isAdmin || (me.roles.some((r) => ['FRONT_OFFICE', 'MANAGER'].includes(r.role) && (r.propertyId === null || r.propertyId === pid)) && !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes('FO.PREARRIVAL')));
  const mine = props.filter((p) => p.status !== 'CLOSED' && hasRooms(p.kind) && can(p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <NoAccess what="làm nhận phòng trước" who="lễ tân và quản lý" code="FO.PREARRIVAL" />;
  const days = [3, 7, 14].includes(Number(searchParams.days)) ? Number(searchParams.days) : 7;
  const b = await api<Board>(`/properties/${pid}/prearrival?days=${days}`).catch(() => null);
  return (
    <div className="max-w-6xl space-y-4">
      <PageHeader title="Nhận phòng trước" description="Khách tự khai giấy tờ, giờ đến, xe đón và spa qua liên kết riêng gửi 48 giờ trước ngày đến. Thông tin khách tự khai chỉ là bản nháp: lễ tân vẫn đối chiếu giấy tờ thật lúc nhận phòng trước khi khai báo lưu trú." />
      {mine.length > 1 && <PropertyChips items={mine.map((p) => ({ id: p.id, name: p.name }))} active={pid} href={(id) => `/prearrival?property=${id}&days=${days}`} />}
      <div className="flex gap-1 text-sm">
        {[3, 7, 14].map((d) => <Link key={d} href={`/prearrival?property=${pid}&days=${d}`} className={d === days ? 'rounded-full border border-primary bg-primary/10 px-3 py-1' : 'rounded-full border border-border px-3 py-1'}>{d} ngày tới</Link>)}
      </div>
      {!b ? <EmptyState title="Không đọc được danh sách khách đến" /> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Khách đến" value={b.summary.arrivals} />
            <Stat label="Đã tự khai" value={b.summary.submitted} />
            <Stat label="Chờ lễ tân xem" value={<span className={b.summary.toReview ? 'text-warning' : undefined}>{b.summary.toReview}</span>} />
            <Stat label="Đã mở, chưa khai" value={b.summary.opened} />
            <Stat label="Chưa có liên kết" value={b.summary.notSent} />
          </div>
          {b.items.length === 0 ? <EmptyState title="Không có khách đến đã xác nhận trong khoảng này" /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Ngày đến</th><th>Đặt phòng</th><th className="max-lg:min-w-[9rem]">Khách</th><th>Liên kết</th><th className="text-right">Đã khai</th><th className="max-lg:min-w-[10rem]">Giờ đến, xe đón, spa</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {b.items.map((i) => (
                  <tr key={i.reservationId} className="border-t border-border align-middle">
                    <td className="whitespace-nowrap py-1.5">{fmtDate(i.checkIn)}</td>
                    <td><Link className="text-primary hover:underline" href={`/reservations/${i.reservationId}`}>{i.code}</Link></td>
                    <td>{i.guest}{i.note && <div className="text-xs text-muted-foreground">Khách ghi: {i.note}</div>}</td>
                    <td><Badge variant={VARIANT[i.state]}>{PREARRIVAL_STATE_LABEL[i.state]}</Badge>{i.submittedAt && <div className="text-xs text-muted-foreground">{fmtDateTime(i.submittedAt)}</div>}</td>
                    <td className="text-right tabular-nums">{i.selfReported}/{i.pax}</td>
                    <td className="text-xs">{i.eta ? `Đến ${i.eta}` : 'Chưa rõ giờ đến'}{i.pickup && ' · xin xe đón'}{i.spa > 0 && ` · ${i.spa} lịch spa chờ xác nhận`}</td>
                    <td className="whitespace-nowrap text-right">
                      {i.state === 'SUBMITTED' && i.id && <ReviewButton id={i.id} />}{' '}
                      <CopyLink reservationId={i.reservationId} label={i.state === 'NOT_SENT' ? 'Tạo liên kết' : 'Chép liên kết'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </>
      )}
    </div>
  );
}
