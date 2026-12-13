import { ConflictException } from '@nestjs/common';
import { focEligible } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 106: tình trạng phòng miễn phí (FOC) của một đoàn (sự kiện có khối phòng).
 * total = phòng-đêm của các đặt phòng còn hiệu lực trong đoàn có giá gốc > 0 (kể cả đêm đã cho miễn phí),
 * paid = total − đã cho; được hưởng = floor(paid / N) theo hợp đồng, không quá mức tối đa mỗi đoàn.
 * Dùng chung cho màn hình kinh doanh và chốt trả phòng (không phụ thuộc module kinh doanh để tránh vòng import).
 */
export async function groupFocStatusTx(tx: Tx, eventId: string) {
  const [c] = await tx.$queryRaw<{ contract_id: string | null }[]>`
    select contract_id from reservations
    where event_id = ${eventId}::uuid and contract_id is not null and status::text not in ('CANCELLED', 'NO_SHOW')
    group by contract_id order by count(*) desc limit 1`;
  const contract = c?.contract_id ? await tx.salesContract.findUnique({ where: { id: c.contract_id }, select: { id: true, code: true, focPerPaid: true, focMaxPerGroup: true } }) : null;
  const [n] = await tx.$queryRaw<{ total: bigint }[]>`
    select count(*) filter (where coalesce(g.original_rate, nr.rate, rr.rate_per_night) > 0)::bigint as total
    from reservations r
    join reservation_rooms rr on rr.reservation_id = r.id
    cross join lateral generate_series(r.check_in, r.check_out - 1, interval '1 day') as gs(d)
    left join reservation_night_rates nr on nr.reservation_room_id = rr.id and nr.night = gs.d::date
    left join group_foc_grants g on g.reservation_room_id = rr.id and g.night = gs.d::date
    where r.event_id = ${eventId}::uuid and r.status::text not in ('CANCELLED', 'NO_SHOW') and not r.house_use`;
  // Đêm miễn phí của đặt phòng đã huỷ / no-show không còn tính
  const [g] = await tx.$queryRaw<{ granted: bigint }[]>`
    select count(*)::bigint as granted from group_foc_grants g
    join reservation_rooms rr on rr.id = g.reservation_room_id join reservations r on r.id = rr.reservation_id
    where g.event_id = ${eventId}::uuid and r.status::text not in ('CANCELLED', 'NO_SHOW')`;
  const total = Number(n?.total ?? 0n);
  const granted = Number(g?.granted ?? 0n);
  const eligible = focEligible(total - granted, contract?.focPerPaid, contract?.focMaxPerGroup);
  return { contract, total, granted, paid: total - granted, eligible, available: Math.max(0, eligible - granted), over: granted > eligible };
}

/** Chốt khi trả phòng: đoàn đã giảm phòng thì phải thu hồi bớt đêm miễn phí trước (409 FOC_OVER_LIMIT) */
export async function assertGroupFocTx(tx: Tx, eventId: string | null | undefined) {
  if (!eventId) return;
  const hasGrant = await tx.groupFocGrant.findFirst({ where: { eventId }, select: { id: true } });
  if (!hasGrant) return;
  const s = await groupFocStatusTx(tx, eventId);
  if (s.over)
    throw new ConflictException({
      statusCode: 409,
      code: 'FOC_OVER_LIMIT',
      message: `Đoàn đang được miễn phí ${s.granted} phòng-đêm nhưng chỉ đủ điều kiện ${s.eligible} (${s.paid} phòng-đêm trả tiền, hợp đồng ${s.contract?.focPerPaid ? `1/${s.contract.focPerPaid}` : 'không có FOC'}). Thu hồi bớt đêm miễn phí trên trang đoàn trước khi trả phòng.`,
      focStatus: s,
    });
}
