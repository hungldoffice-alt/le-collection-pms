import { ForbiddenException } from '@nestjs/common';
import type { Property } from '@lc/db';
import { fromDbDate, nightsBetween, type IsoDate } from '@lc/shared';
import { AuthUser, hasPerm } from '../auth/auth.types';
import type { FolioService } from '../folio/folio.service';
import type { Tx } from '../prisma/prisma.service';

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
 * feeAmount undefined = không thu (giữ cách làm cũ cho API cũ).
 */
export async function chargeFee(
  tx: Tx,
  folio: FolioService,
  a: { reservationId: string; code: string; property: Property; kind: FeeKind; feeAmount?: string; user?: AuthUser; actor?: string },
) {
  if (a.feeAmount === undefined) return null;
  const q = await quoteFee(tx, a.reservationId, a.kind, fromDbDate(a.property.businessDate));
  const fee = BigInt(a.feeAmount);
  if (fee < q.amount && a.user && !hasPerm(a.user, 'FO.FEE.WAIVE', a.property.id)) {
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
