import { Prisma, idBlindIndex, type Guest } from '@lc/db';
import { fromDbDate, matchScore, parseTierRules, suggestTier, type MatchReason } from '@lc/shared';
import type { PrismaService, Tx } from '../prisma/prisma.service';
import type { AuditService } from '../common/audit.service';

type Db = Tx | PrismaService;

export interface IdentityInput {
  fullName: string;
  phone?: string | null;
  email?: string | null;
  idNumber?: string | null;
  dateOfBirth?: string | null;
}
export interface GuestMatch {
  guest: Guest;
  score: number;
  reasons: MatchReason[];
  auto: boolean;
}

/**
 * Phase 112: tìm hồ sơ khách sẵn có cho một lượt nhập (lễ tân, web, OTA, spa). Lấy ứng viên theo khoá chuẩn hoá do CSDL tính
 * (số giấy tờ, email, điện thoại E.164, khoá họ tên không dấu), rồi chấm điểm (matchScore). Chỉ hồ sơ đang dùng (chưa gộp, chưa ẩn danh).
 * Trả hồ sơ điểm cao nhất (bằng điểm thì hồ sơ cũ nhất); auto = đủ chắc để dùng lại mà không cần người xác nhận.
 */
export async function findGuestMatchTx(db: Db, input: IdentityInput, opts: { excludeId?: string } = {}): Promise<GuestMatch | null> {
  const name = input.fullName?.trim();
  if (!name) return null;
  const ex = opts.excludeId ? Prisma.sql`AND g.id <> ${opts.excludeId}::uuid` : Prisma.empty;
  // số giấy tờ mã hoá trong CSDL: so theo chỉ mục mù do ứng dụng tính (packages/db/src/pii.ts)
  const idIdx = idBlindIndex(input.idNumber);
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT g.id::text AS id FROM guests g
     WHERE g.merged_into_id IS NULL AND g.anonymized_at IS NULL ${ex}
       AND (g.id_number_norm = ${idIdx}::text
         OR g.email_norm = lc_email_norm(${input.email ?? null}::text)
         OR g.phone_e164 = lc_phone_e164(${input.phone ?? null}::text)
         OR g.name_key = lc_name_key(${name}::text))
     ORDER BY (g.id_number_norm = ${idIdx}::text
            OR g.email_norm = lc_email_norm(${input.email ?? null}::text)
            OR g.phone_e164 = lc_phone_e164(${input.phone ?? null}::text)) IS TRUE DESC, g.created_at ASC
     LIMIT 50`;
  if (!rows.length) return null;
  const cands = await db.guest.findMany({ where: { id: { in: rows.map((r) => r.id) } }, orderBy: { createdAt: 'asc' } });
  let best: GuestMatch | null = null;
  for (const g of cands) {
    const m = matchScore(input, { fullName: g.fullName, phone: g.phone, email: g.email, idNumber: g.idNumber, dateOfBirth: g.dateOfBirth ? fromDbDate(g.dateOfBirth) : null });
    if (!best || m.score > best.score) best = { guest: g, ...m };
  }
  return best;
}

/** Chỉ điền ô còn trống của hồ sơ cũ, không ghi đè thông tin đã có */
export function fillEmptyGuest(found: Guest, data: Partial<Pick<Guest, 'phone' | 'email' | 'nationality'>>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) if (v != null && v !== '' && (found as Record<string, unknown>)[k] == null) out[k] = v;
  return out;
}

/**
 * Dùng lại hồ sơ khi khớp chắc chắn, không thì tạo mới (đặt phòng nhanh, bán vượt, tạo đoàn). Ghi nhật ký guest.auto_match khi dùng lại.
 */
export async function resolveGuestTx(tx: Tx, g: { fullName: string; phone?: string | null; email?: string | null; nationality?: string | null }, actor: string | undefined, audit: Pick<AuditService, 'log'>) {
  const m = await findGuestMatchTx(tx, g);
  if (m?.auto) {
    const upd = await tx.guest.update({ where: { id: m.guest.id }, data: fillEmptyGuest(m.guest, { phone: g.phone ?? null, email: g.email ?? null, nationality: g.nationality ?? null }) });
    await audit.log(tx, { actor, action: 'guest.auto_match', entity: 'guest', entityId: m.guest.id, after: { reasons: m.reasons, score: m.score } });
    return upd;
  }
  return tx.guest.create({ data: { fullName: g.fullName, phone: g.phone, email: g.email, nationality: g.nationality } });
}

export interface GoldenProfile {
  stays: number;
  nights: number;
  properties: { id: string; name: string; stays: number; nights: number }[];
  firstStay: string | null;
  lastStay: { checkOut: string; property: string } | null;
  nextStay: string | null;
  ltv: { room: bigint; fnb: bigint; spa: bigint; other: bigint; net: bigint; gross: bigint };
  adr: bigint | null;
  vip: string | null;
  suggestedTier: string | null;
  tierReason: string | null;
  allergies: { id: string; value: string; note: string | null }[];
  preferences: { id: string; category: string; value: string; note: string | null; createdAt: Date; createdBy: string }[];
}

/**
 * Phase 112: hồ sơ khách hợp nhất toàn chuỗi. Giá trị trọn đời (LTV) = doanh thu thuần (511x, chưa phí phục vụ, VAT, TTĐB) của:
 * mọi folio của các lần ở (đã nhận / đã trả phòng; gồm spa, nhà hàng ghi vào phòng), lịch spa trả tại spa có gắn hồ sơ,
 * và order nhà hàng trả ngay của khách đang ở. Số đêm theo lần ở đã nhận / đã trả phòng.
 */
export async function goldenProfile(db: Db, guestId: string, opts: { excludeReservationId?: string } = {}): Promise<GoldenProfile> {
  const g = await db.guest.findUniqueOrThrow({ where: { id: guestId }, select: { vip: true } });
  const stays = await db.reservation.findMany({
    where: { guestId, status: { in: ['CHECKED_IN', 'CHECKED_OUT'] }, ...(opts.excludeReservationId ? { id: { not: opts.excludeReservationId } } : {}) },
    select: { id: true, status: true, checkIn: true, checkOut: true, propertyId: true, property: { select: { name: true, shortName: true } }, _count: { select: { rooms: true } } },
    orderBy: { checkOut: 'desc' },
  });
  const next = await db.reservation.findFirst({ where: { guestId, status: { in: ['CONFIRMED', 'TENTATIVE'] } }, orderBy: { checkIn: 'asc' }, select: { checkIn: true } });
  const nightsOf = (s: { checkIn: Date; checkOut: Date }) => Math.round((s.checkOut.getTime() - s.checkIn.getTime()) / 86_400_000);
  const byProp = new Map<string, { id: string; name: string; stays: number; nights: number }>();
  for (const s of stays) {
    const p = byProp.get(s.propertyId) ?? byProp.set(s.propertyId, { id: s.propertyId, name: s.property.shortName ?? s.property.name, stays: 0, nights: 0 }).get(s.propertyId)!;
    p.stays++;
    p.nights += nightsOf(s);
  }
  const nights = stays.reduce((a, s) => a + nightsOf(s), 0);
  const rows = await db.$queryRaw<{ usali_dept: string; net: bigint | null; gross: bigint | null }[]>`
      WITH f AS (
        SELECT f.id FROM folios f WHERE f.reservation_id IN (SELECT r.id FROM reservations r WHERE r.guest_id = ${guestId}::uuid AND r.status IN ('CHECKED_IN', 'CHECKED_OUT'))
        UNION SELECT a.folio_id FROM spa_appointments a WHERE a.guest_id = ${guestId}::uuid AND a.settlement = 'SPA' AND a.folio_id IS NOT NULL
        UNION SELECT c.folio_id FROM fnb_checks c JOIN reservations r ON r.id = c.reservation_id WHERE r.guest_id = ${guestId}::uuid AND c.settlement = 'DIRECT' AND c.folio_id IS NOT NULL
      )
      SELECT fl.usali_dept, sum(fl.net) FILTER (WHERE fl.revenue_account LIKE '511%')::bigint AS net, sum(fl.gross)::bigint AS gross
        FROM folio_lines fl WHERE fl.folio_id IN (SELECT id FROM f) GROUP BY fl.usali_dept`;
  const pick = (d: string[]) => rows.filter((r) => d.includes(r.usali_dept)).reduce((a, r) => a + (r.net ?? 0n), 0n);
  const net = rows.reduce((a, r) => a + (r.net ?? 0n), 0n);
  const room = pick(['ROOMS']);
  const fnb = pick(['FB', 'MINIBAR']);
  const spa = pick(['SPA']);
  const roomNights = stays.reduce((a, s) => a + nightsOf(s) * Math.max(1, s._count.rooms), 0);
  const prefs = await db.guestPreference.findMany({ where: { guestId, removedAt: null }, orderBy: [{ category: 'asc' }, { createdAt: 'asc' }] });
  const tier = suggestTier({ nights, ltvNet: net }, parseTierRules(process.env.GUEST_TIER_RULES));
  const last = stays.find((s) => s.status === 'CHECKED_OUT');
  return {
    stays: stays.length,
    nights,
    properties: [...byProp.values()],
    firstStay: stays.length ? fromDbDate(stays[stays.length - 1].checkIn) : null,
    lastStay: last ? { checkOut: fromDbDate(last.checkOut), property: last.property.shortName ?? last.property.name } : null,
    nextStay: next ? fromDbDate(next.checkIn) : null,
    ltv: { room, fnb, spa, other: net - room - fnb - spa, net, gross: rows.reduce((a, r) => a + (r.gross ?? 0n), 0n) },
    adr: roomNights ? room / BigInt(roomNights) : null,
    vip: g.vip,
    suggestedTier: tier.tier,
    tierReason: tier.reason,
    allergies: prefs.filter((p) => p.category === 'ALLERGY').map((p) => ({ id: p.id, value: p.value, note: p.note })),
    preferences: prefs.map((p) => ({ id: p.id, category: p.category, value: p.value, note: p.note, createdAt: p.createdAt, createdBy: p.createdBy })),
  };
}
