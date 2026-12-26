import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDate, fmtDateTime } from '@lc/shared';
import { Money, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import type { Me } from '@/lib/api';
import { api, apiOr404 } from '@/lib/server-api';
import { ReviewNowButton, TermsForm } from './client';
import type { AttritionView } from './types';

/** Phase 153: điều khoản hụt phòng / ăn uống của đoàn, mốc soát T-30 / T-14 / T-7, phí phạt ghi vào folio tổng */
export default async function AttritionPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const [me, v] = await Promise.all([api<Me>('/auth/me'), apiOr404<AttritionView>(`/events/${params.id}/attrition`)]);
  const pid = v.event.propertyId;
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const has = (roles: string[], perm: string) => isAdmin || (me.roles.some((r) => roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid)) && !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes(perm)));
  const canEdit = has(['SALES', 'MANAGER'], 'SM.ATTRITION');
  const canReview = has(['MANAGER'], 'SM.ATTRITION');
  const t = v.terms;
  const p = v.projection;
  const started = v.event.startDate <= v.businessDate;
  return (
    <div className="space-y-4">
      <Link href={`/mice/${v.event.id}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />{v.event.name}</Link>
      <PageHeader
        title="Hụt phòng / ăn uống của đoàn"
        description={`${v.event.code} · đến ${fmtDate(v.event.startDate)}${v.event.blockCutoff ? ` · hạn nhả khối phòng ${fmtDate(v.event.blockCutoff)}` : ''} · ngày kinh doanh ${fmtDate(v.businessDate)}`}
        actions={t && canReview && v.event.status === 'DEFINITE' ? <ReviewNowButton v={v} /> : undefined}
      />
      {!v.event.hasFolio && <p className="rounded-md border border-border bg-muted/40 p-3 text-sm">Sự kiện chưa có folio tổng (chưa chốt): phí phạt chỉ ghi được sau khi chốt sự kiện.</p>}
      {/* 6 ô một hàng chỉ đủ chỗ từ 1536px: hẹp hơn thì số tiền 7 chữ số bị ngắt giữa số (đo ở 1280px: "7.310.0 / 00") */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">
        <Stat label="Khối phòng (phòng-đêm)" value={v.current.blockNights} />
        <Stat label="Cam kết" value={t ? t.contractedRoomNights : '-'} sub={t ? `được hụt ${t.allowableBp / 100}%` : 'chưa có điều khoản'} />
        <Stat label="Bảo đảm tối thiểu" value={p ? p.guaranteedRoomNights : '-'} />
        <Stat label="Đã đặt" value={v.current.picked} sub={v.current.outstanding ? `còn ${v.current.outstanding} phòng-đêm chưa đặt trong khối` : undefined} />
        <Stat label="Hụt hiện tại" value={p ? p.shortfallRoomNights : '-'} sub={p ? <Money value={p.roomPenaltyTotal} /> : undefined} />
        <Stat label="Đã ghi vào folio" value={<Money value={(BigInt(v.charged.room) + BigInt(v.charged.catering)).toString()} />} sub={`phòng ${Number(v.charged.room).toLocaleString('vi-VN')} ₫, ăn uống ${Number(v.charged.catering).toLocaleString('vi-VN')} ₫`} />
      </div>
      {t && Number(t.minCatering) > 0 && p && (
        <p className="text-sm text-muted-foreground">Ăn uống: cam kết <Money value={t.minCatering} />, bảo đảm <Money value={p.cateringGuaranteed} />, theo BEO hiện tại <Money value={v.current.cateringActual} />{Number(p.cateringShortfall) > 0 ? <>, thiếu <Money value={p.cateringShortfall} /></> : null}.</p>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">Mốc soát</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-1">
            <thead className="text-left text-xs text-muted-foreground"><tr><th>Mốc</th><th>Kết quả</th><th className="text-right">Hụt</th><th className="text-right">Ghi phạt phòng</th><th className="text-right">Ghi bù ăn uống</th><th>Người soát</th></tr></thead>
            <tbody>
              {v.schedule.map((m) => (
                <tr key={m.code} className="border-t border-border align-top">
                  {/* Tên mốc đã kèm ngày: "T-30 (06/12/2026)" */}
                  <td className="whitespace-nowrap">{m.label}</td>
                  <td>{m.review ? <Badge variant={Number(m.review.roomCharged) + Number(m.review.cateringCharged) > 0 ? 'warning' : 'success'}>{m.review.releasesBlock ? 'Đã soát, nhả khối phòng' : 'Đã soát'}</Badge> : m.due ? <Badge variant="destructive">Đến hạn, chưa soát</Badge> : <Badge variant="outline">Chưa đến</Badge>}
                    {m.review?.note && <div className="mt-1 max-w-[18rem] whitespace-normal text-xs text-muted-foreground">{m.review.note}</div>}</td>
                  <td className="text-right tabular-nums">{m.review ? `${m.review.shortfallRoomNights} / ${m.review.guaranteedRoomNights}` : ''}</td>
                  <td className="text-right">{m.review ? <Money value={m.review.roomCharged} /> : ''}</td>
                  <td className="text-right">{m.review ? <Money value={m.review.cateringCharged} /> : ''}</td>
                  <td className="text-xs text-muted-foreground">{m.review ? `${m.review.actor}, ${fmtDateTime(m.review.createdAt)}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Kiểm toán đêm tự soát khi tới mốc: tính hụt theo phòng-đêm đã đặt (không tính đặt phòng huỷ / không đến), ghi phần phạt còn thiếu vào folio tổng của đoàn (không VAT, không phí phục vụ); mốc trùng hạn nhả khối phòng thì nhả phần chưa đặt sau khi soát. Phí đã ghi không tự hoàn khi đoàn đặt thêm: điều chỉnh trên folio nếu thoả thuận.</p>
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Điều khoản</h2>
        {v.locked ? (
          <p className="text-sm text-muted-foreground">Đã có mốc soát: điều khoản bị khoá{t?.contractRef ? ` (hợp đồng ${t.contractRef})` : ''}. Thay đổi bằng phụ lục hợp đồng và điều chỉnh trên folio.</p>
        ) : started ? (
          <p className="text-sm text-muted-foreground">Sự kiện đã bắt đầu, không đặt điều khoản hụt phòng.</p>
        ) : canEdit ? (
          <TermsForm v={v} />
        ) : (
          <p className="text-sm text-muted-foreground">{t ? `Phạt ${Number(t.penaltyRate).toLocaleString('vi-VN')} ₫ mỗi phòng-đêm hụt; mốc ${t.milestoneDays.map((d) => `T-${d}`).join(', ')}` : 'Chưa có điều khoản. Người được cấp quyền đặt điều khoản hụt phòng mới đặt được.'}</p>
        )}
      </section>
    </div>
  );
}
