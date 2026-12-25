import { FolioStatus, type Prisma, type Property } from '@lc/db';
import { type DepartmentCode, fromDbDate, nightsBetween, toDbDate, vnToday } from '@lc/shared';
import type { PrismaService, Tx } from '../prisma/prisma.service';
import { createEntitlementsTx } from '../rates/package-entitlements';
import type { FolioService } from '../folio/folio.service';
import { routeFolioTx } from '../folio/routing';

/** Dữ liệu cần để ghi tiền phòng một đêm của một đặt phòng */
export const stayNightInclude = (night: Date) =>
  ({
    rooms: { include: { room: true, nightRates: { where: { night } } } },
    folios: { orderBy: { createdAt: 'asc' }, take: 1 },
    guest: { select: { fullName: true } },
    ratePlan: { include: { packages: true } },
  }) satisfies Prisma.ReservationInclude;
export type StayNightReservation = Prisma.ReservationGetPayload<{ include: ReturnType<typeof stayNightInclude> }>;

/** Khoản thu một phần khi khách trả phòng trước kiểm toán đêm */
export const dayUseKey = (reservationId: string, night: string) => `DAYUSE:${reservationId}:${night}`;

/**
 * Ghi tiền phòng, gói dịch vụ, giường phụ của MỘT đêm. Kiểm toán đêm và trả phòng trước kiểm toán đêm dùng chung,
 * nên source_key giống nhau: đêm đã ghi ở một nơi thì nơi kia bỏ qua, không bao giờ ghi hai lần.
 */
export async function postStayNightTx(tx: Tx, folios: FolioService, prop: Property, r: StayNightReservation, nightIso: string, actor: string, guestFolioId?: string) {
  let roomCharges = 0;
  let entitlements = 0;
  const folioId = guestFolioId ?? r.folios[0]?.id ?? (await tx.folio.create({ data: { propertyId: prop.id, reservationId: r.id, label: 'Khách' } })).id;
  const night = `${nightIso.slice(8, 10)}/${nightIso.slice(5, 7)}`;
  // Đã thu một phần rồi huỷ trả phòng, khách ở lại: giảm hết khoản thu một phần trước khi ghi đủ đêm
  const partial = await tx.folioLine.findUnique({ where: { sourceKey: dayUseKey(r.id, nightIso) }, include: { folio: { select: { status: true } } } });
  if (partial && partial.folio.status === FolioStatus.OPEN) {
    const back = await tx.folioLine.aggregate({ where: { reversalOfId: partial.id }, _sum: { gross: true } });
    if (partial.gross + (back._sum.gross ?? 0n) > 0n) await folios.rebateTx(tx, partial.id, 'Khách ở lại, ghi đủ tiền phòng', undefined, actor);
  }
  // Gói dịch vụ trong giá (ăn sáng, spa, đưa đón…): tách khỏi tiền phòng, ghi vào bộ phận của gói (VAT, phí phục vụ
  // theo bộ phận đó), tính theo số khách. Gói "mỗi kỳ ở" (perStay, vd đưa đón) chỉ ghi ở đêm đầu.
  const firstNight = fromDbDate(r.checkIn) === nightIso;
  const pkgs = (r.ratePlan?.packages ?? []).filter((p) => !p.perStay || firstNight).map((p) => ({ ...p, amount: p.adultAmount * BigInt(r.adults) + p.childAmount * BigInt(r.children) })).filter((p) => p.amount > 0n);
  let pkgLeft = pkgs.reduce((a, p) => a + p.amount, 0n);
  let pkgTaken = 0n;
  for (const rr of r.rooms) {
    const sourceKey = `ROOM:${rr.id}:${nightIso}`;
    if (await tx.folioLine.findUnique({ where: { sourceKey } })) continue;
    const rate = rr.nightRates[0]?.rate ?? rr.ratePerNight;
    if (rate <= 0n) continue; // phòng miễn phí (complimentary)
    // Phần gói trừ dần vào tiền phòng các phòng của đặt phòng (không vượt tiền phòng)
    const take = pkgLeft < rate ? pkgLeft : rate;
    pkgLeft -= take;
    pkgTaken += take;
    // Phòng đoàn chọn chuyển tiền phòng: ghi vào folio tổng của sự kiện
    const to = await routeFolioTx(tx, r.id, 'ROOM', folioId);
    if (rate - take > 0n) await folios.chargeTx(tx, { folioId: to.folioId, property: prop, department: 'ROOM', gross: rate - take, description: `${to.routed ? `${r.guest.fullName}: ` : ''}Tiền phòng ${rr.room.number} đêm ${night}${r.ratePlan ? ` (${r.ratePlan.code})` : ''}`, sourceKey, actor });
    roomCharges++;
  }
  // Ghi các dòng gói theo đúng số đã trừ khỏi tiền phòng (dòng cuối nhận phần lẻ)
  if (pkgTaken > 0n) {
    const total = pkgs.reduce((a, p) => a + p.amount, 0n);
    let rest = pkgTaken;
    for (const [i, p] of pkgs.entries()) {
      const amt = i === pkgs.length - 1 ? rest : (p.amount * pkgTaken) / total;
      rest -= amt;
      const sourceKey = `PKG:${r.id}:${p.id}:${nightIso}`;
      if (amt <= 0n || (await tx.folioLine.findUnique({ where: { sourceKey } }))) continue;
      const to = await routeFolioTx(tx, r.id, 'ROOM', folioId);
      const line = await folios.chargeTx(tx, { folioId: to.folioId, property: prop, department: p.department as DepartmentCode, gross: amt, description: `${to.routed ? `${r.guest.fullName}: ` : ''}${p.name} (gói ${r.ratePlan!.code}) đêm ${night}`, sourceKey, actor });
      // Phase 143: thành phần do cơ sở anh em cung cấp sinh lượt quyền dùng (doanh thu chuyển khi cơ sở đó phục vụ)
      if (p.deliveryPropertyId && p.deliveryPropertyId !== prop.id) entitlements += await createEntitlementsTx(tx, { line, pkg: p, reservationId: r.id, checkOut: fromDbDate(r.checkOut), sellingPropertyId: prop.id });
    }
  }
  // Phụ thu giường phụ mỗi đêm
  for (const rr of r.rooms) {
    if (rr.extraBeds <= 0 || rr.extraBedRate <= 0n) continue;
    const sourceKey = `XBED:${rr.id}:${nightIso}`;
    if (await tx.folioLine.findUnique({ where: { sourceKey } })) continue;
    const to = await routeFolioTx(tx, r.id, 'EXTRA_BED', folioId);
    await folios.chargeTx(tx, { folioId: to.folioId, property: prop, department: 'EXTRA_BED', gross: rr.extraBedRate * BigInt(rr.extraBeds), description: `${to.routed ? `${r.guest.fullName}: ` : ''}Giường phụ x${rr.extraBeds} phòng ${rr.room.number} đêm ${nightIso.slice(8, 10)}/${nightIso.slice(5, 7)}`, sourceKey, actor });
  }
  return { roomCharges, entitlements };
}

export interface PendingNight { date: string; amount: bigint }

/**
 * Các đêm chưa ghi tiền phòng của khách đang ở mà trả phòng lúc này sẽ mất: đêm của ngày kinh doanh hiện tại, và các
 * đêm đã qua theo lịch nếu kiểm toán đêm chạy trễ. Đêm giá 0 (miễn phí, nội bộ, thu ở hệ thống cũ) không tính.
 */
export async function pendingStayNights(db: Tx | PrismaService, reservationId: string, businessDate: string, today = vnToday()): Promise<PendingNight[]> {
  const r = await db.reservation.findUnique({
    where: { id: reservationId },
    select: { checkIn: true, checkOut: true, rooms: { select: { id: true, ratePerNight: true, extraBeds: true, extraBedRate: true, nightRates: { where: { night: { gte: toDbDate(businessDate) } }, select: { night: true, rate: true } } } } },
  });
  if (!r) return [];
  const nights = nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut)).filter((n) => n === businessDate || (n > businessDate && n < today));
  const out: PendingNight[] = [];
  for (const date of nights) {
    const amount = r.rooms.reduce((sum, x) => {
      const rate = x.nightRates.find((n) => fromDbDate(n.night) === date)?.rate ?? x.ratePerNight;
      const beds = x.extraBeds > 0 && x.extraBedRate > 0n ? x.extraBedRate * BigInt(x.extraBeds) : 0n;
      return sum + (rate > 0n ? rate : 0n) + beds;
    }, 0n);
    if (amount <= 0n) continue;
    const posted = await db.folioLine.count({
      where: { OR: [{ sourceKey: { in: [...nights.map((n) => dayUseKey(reservationId, n)), ...r.rooms.flatMap((x) => [`ROOM:${x.id}:${date}`, `XBED:${x.id}:${date}`])] } }, { sourceKey: { startsWith: `PKG:${reservationId}:`, endsWith: `:${date}` } }] },
    });
    if (!posted) out.push({ date, amount });
  }
  return out;
}

export const sumPending = (n: PendingNight[]) => n.reduce((a, x) => a + x.amount, 0n);
