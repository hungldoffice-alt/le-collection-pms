import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Property } from '@lc/db';
import { fromDbDate, nightsBetween, type IsoDate } from '@lc/shared';
import { AuthUser, hasPerm } from '../auth/auth.types';
import type { FolioService } from '../folio/folio.service';
import type { Tx } from '../prisma/prisma.service';
import { ForceMajeureAction } from '@lc/db';
import { activeEventTx, assertFmActor, fmReason, logFmActionTx } from './force-majeure';

export type FeeKind = 'CANCEL' | 'NO_SHOW';
export interface FeeQuote {
  kind: FeeKind;
  /** Số tiền theo chính sách (đã gồm phí phục vụ, VAT của giá phòng) */
  amount: bigint;
  nights: number;
  free: boolean;
  policy: string;
}

const dmy = (d: string) => d.split('-').reverse().join('/');
const DAY = 864e5;

/**
 * Phí huỷ / không đến theo chính sách mã giá (như Opera/Smile): giá không hoàn huỷ thu cả kỳ; còn lại huỷ trước ngày đến
 * từ cancelFreeDays ngày thì miễn phí, muộn hơn thu cancelFeeNights đêm đầu; không đến thu noShowFeeNights đêm đầu.
 * Đặt phòng không có mã giá dùng mặc định 1 ngày / 1 đêm / 1 đêm. Tiền đêm theo giá từng đêm (nếu có) của mọi phòng.
 */
export async function quoteFee(tx: Tx, reservationId: string, kind: FeeKind, businessDate: IsoDate): Promise<FeeQuote> {
  const res = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, include: { ratePlan: true, rooms: { include: { nightRates: true } } } });
  const plan = res.ratePlan;
  const ci = fromDbDate(res.checkIn);
  const stay = nightsBetween(ci, fromDbDate(res.checkOut));
  const cfg = { free: plan?.cancelFreeDays ?? 1, cancel: plan?.cancelFeeNights ?? 1, noShow: plan?.noShowFeeNights ?? 1 };
  const nonRef = plan ? !plan.refundable : false;
  const daysBefore = Math.round((Date.parse(ci) - Date.parse(businessDate)) / DAY);
  let nights: number;
  let policy: string;
  if (nonRef) {
    nights = stay.length;
    policy = `Mã giá ${plan!.code} không hoàn huỷ: thu toàn bộ ${stay.length} đêm`;
  } else if (kind === 'NO_SHOW') {
    nights = Math.min(cfg.noShow, stay.length);
    policy = `Không đến: thu ${nights} đêm đầu`;
  } else if (daysBefore >= cfg.free) {
    nights = 0;
    policy = `Huỷ miễn phí trước ngày đến từ ${cfg.free} ngày (hạn ${dmy(new Date(Date.parse(ci) - cfg.free * DAY).toISOString().slice(0, 10))})`;
  } else {
    nights = Math.min(cfg.cancel, stay.length);
    policy = `Huỷ muộn (còn ${Math.max(daysBefore, 0)} ngày, cần trước ${cfg.free} ngày): thu ${nights} đêm đầu`;
  }
  const charged = stay.slice(0, nights);
  let amount = 0n;
  for (const rr of res.rooms) for (const n of charged) amount += rr.nightRates.find((x) => fromDbDate(x.night) === n)?.rate ?? rr.ratePerNight;
  return { kind, amount, nights, free: nights === 0, policy: plan && !nonRef ? `${plan.code}: ${policy}` : policy };
}

/**
 * Ghi phí huỷ / không đến vào folio đầu của đặt phòng. Thu thấp hơn chính sách (kể cả miễn) cần quyền FO.FEE.WAIVE.
 * Chính sách chủ dự án duyệt 26/12/2026 (QĐ-04): thiếu feeAmount KHÔNG còn nghĩa là miễn phí. Chính sách có phí mà yêu cầu
 * không gửi số phí thì từ chối, kèm số phí theo chính sách; chỉ khi chính sách không phát sinh phí (huỷ trong hạn miễn phí)
 * thì thiếu feeAmount mới đi qua và không ghi gì. Trước đó, bỏ trống trường này là cách huỷ muộn không mất phí mà không cần quyền.
 * Kiểm toán đêm đánh "không đến" hàng loạt tự quyết có gọi hàm này hay không, quy tắc của nó không đổi.
 */
export async function chargeFee(
  tx: Tx,
  folio: FolioService,
  a: { reservationId: string; code: string; property: Property; kind: FeeKind; feeAmount?: string; user?: AuthUser; actor?: string; forceMajeureEventId?: string; reason?: string },
) {
  if (a.feeAmount === undefined && a.forceMajeureEventId) throw new BadRequestException('Miễn phí theo bất khả kháng: nhập số phí thu (0 = miễn toàn bộ)');
  const bd = fromDbDate(a.property.businessDate);
  const q = await quoteFee(tx, a.reservationId, a.kind, bd);
  if (a.feeAmount === undefined) {
    if (q.amount === 0n) return null;
    throw new BadRequestException(missingFeeMessage(q));
  }
  const fee = BigInt(a.feeAmount);
  // Phase 65: trong sự kiện bất khả kháng đang hiệu lực (theo ngày kinh doanh hoặc ngày đến), lễ tân có FO.FM.ACTION được
  // miễn / giảm phí mà không cần FO.FEE.WAIVE; phần miễn ghi force_majeure_actions để báo cáo tách khỏi giảm giá thường.
  if (a.forceMajeureEventId) {
    assertFmActor(a.user, a.property.id);
    const res = await tx.reservation.findUniqueOrThrow({ where: { id: a.reservationId }, select: { checkIn: true } });
    const ev = await activeEventTx(tx, { eventId: a.forceMajeureEventId, propertyId: a.property.id, dates: [bd, fromDbDate(res.checkIn)] });
    const reason = fmReason(a.reason);
    if (fee > q.amount) throw new BadRequestException('Phí thu không vượt chính sách');
    if (fee < q.amount) await logFmActionTx(tx, { eventId: ev.id, propertyId: a.property.id, reservationId: a.reservationId, action: ForceMajeureAction.WAIVE_FEE, amount: q.amount - fee, reason, actor: a.user.username, detail: { kind: a.kind, policy: q.policy, policyFee: q.amount.toString(), charged: fee.toString(), event: ev.title } });
  } else if (fee < q.amount && a.user && !hasPerm(a.user, 'FO.FEE.WAIVE', a.property.id)) {
    throw new ForbiddenException(`Chính sách thu ${q.amount.toLocaleString('vi-VN')} ₫ (${q.policy}). Miễn hoặc giảm phí cần quản lý duyệt`);
  }
  if (fee === 0n) return { ...q, charged: 0n };
  const f = await tx.folio.findFirst({ where: { reservationId: a.reservationId }, orderBy: { createdAt: 'asc' } });
  if (!f) return { ...q, charged: 0n };
  await folio.chargeTx(tx, {
    folioId: f.id,
    property: a.property,
    department: 'CANCEL_FEE',
    gross: fee,
    description: `${a.kind === 'CANCEL' ? 'Phí huỷ' : 'Phí không đến'} đặt phòng ${a.code}${fee !== q.amount ? ' (đã điều chỉnh)' : ''}`,
    actor: a.actor,
  });
  return { ...q, charged: fee };
}

/** Câu báo khi yêu cầu huỷ / không đến thiếu số phí mà chính sách có phí: nêu số phí, lý do và việc cần làm. */
export function missingFeeMessage(q: FeeQuote) {
  const what = q.kind === 'CANCEL' ? 'Chưa huỷ được' : 'Chưa đánh dấu không đến được';
  return `${what}: chính sách thu ${q.amount.toLocaleString('vi-VN')} ₫ (${q.policy}) nhưng yêu cầu chưa ghi số phí thu. Nhập số phí thu rồi làm lại; thu thấp hơn chính sách cần người có quyền miễn giảm.`;
}
