import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@lc/db';
import { fromDbDate, toDbDate } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { GuestListQuery, MergeGuestsDto, UpdateGuestDto } from './dto';
import { guestIdsByName, likeSafe } from '../common/name-search';

const CRM_ROLES: Role[] = [Role.FRONT_OFFICE, Role.MANAGER, Role.SALES];
const mask = (p?: string | null) => (p ? p.replace(/\d(?=\d{3})/g, '•') : null);
const maskEmail = (e?: string | null) => (e ? e.replace(/^(.).*?(@.*)$/, '$1•••$2') : null);
const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '');
/** Che số giấy tờ, chỉ giữ 4 ký tự cuối */
export const maskIdNumber = (v: string | null) => (v ? '•'.repeat(Math.max(0, v.length - 4)) + v.slice(-4) : null);
const MASK = '•';

const FILL = ['phone', 'email', 'nationality', 'idType', 'idNumber', 'dateOfBirth', 'gender', 'address', 'consentAt', 'vip', 'preferences'] as const;
const VIP_RANK: Record<string, number> = { VIP1: 1, VIP2: 2, VIP3: 3 };

/** NAME: chỉ trùng họ tên (dữ liệu nhập từ hệ thống cũ thường thiếu liên hệ), cần lễ tân kiểm tra trước khi gộp */
export type DuplicateReason = 'PHONE' | 'EMAIL' | 'ID' | 'NAME_DOB' | 'NAME';

/**
 * Hồ sơ khách (CRM) theo Smile PMS: tra cứu khách toàn chuỗi, lịch sử lưu trú và chi tiêu, hạng VIP, sở thích,
 * blacklist; tìm và gộp hồ sơ trùng (mọi đặt phòng chuyển sang hồ sơ giữ lại, hồ sơ trùng đánh dấu đã gộp).
 */
@Injectable()
export class GuestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** null = toàn chuỗi; còn lại: các cơ sở người dùng có vai trò CRM */
  private scope(u: AuthUser): string[] | null {
    if (u.roles.some((r) => r.role === Role.ADMIN || (CRM_ROLES.includes(r.role) && r.propertyId === null))) return null;
    return u.roles.filter((r) => CRM_ROLES.includes(r.role) && r.propertyId).map((r) => r.propertyId as string);
  }

  private async visible(id: string, u: AuthUser) {
    const props = this.scope(u);
    const g = await this.prisma.guest.findUnique({ where: { id }, include: { reservations: { select: { propertyId: true } } } });
    if (!g) throw new NotFoundException('Không có khách');
    if (props && !g.reservations.some((r) => props.includes(r.propertyId))) throw new NotFoundException('Không có khách');
    return g;
  }

  private async stats(ids: string[]) {
    if (!ids.length) return new Map<string, { stays: number; nights: number; revenue: bigint; lastStay: string | null; next: string | null }>();
    const rows = await this.prisma.$queryRaw<{ guest_id: string; stays: number; nights: number; revenue: bigint | null; last_stay: Date | null; next_stay: Date | null }[]>`
      SELECT r.guest_id,
             count(*) FILTER (WHERE r.status IN ('CHECKED_IN', 'CHECKED_OUT'))::int AS stays,
             coalesce(sum(r.check_out - r.check_in) FILTER (WHERE r.status IN ('CHECKED_IN', 'CHECKED_OUT')), 0)::int AS nights,
             (SELECT coalesce(sum(fl.gross), 0) FROM folio_lines fl JOIN folios f ON f.id = fl.folio_id JOIN reservations r2 ON r2.id = f.reservation_id WHERE r2.guest_id = r.guest_id)::bigint AS revenue,
             max(r.check_in) FILTER (WHERE r.status IN ('CHECKED_IN', 'CHECKED_OUT')) AS last_stay,
             min(r.check_in) FILTER (WHERE r.status IN ('CONFIRMED', 'TENTATIVE', 'WAITLIST')) AS next_stay
        FROM reservations r
       WHERE r.guest_id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))})
       GROUP BY r.guest_id`;
    return new Map(rows.map((r) => [r.guest_id, { stays: r.stays, nights: r.nights, revenue: r.revenue ?? 0n, lastStay: r.last_stay ? fromDbDate(r.last_stay) : null, next: r.next_stay ? fromDbDate(r.next_stay) : null }]));
  }

  async list(q: GuestListQuery, u: AuthUser) {
    const props = this.scope(u);
    const term = q.q?.trim() ?? '';
    const d = digits(term);
    const folded = term ? await guestIdsByName(this.prisma, term) : [];
    const where: Prisma.GuestWhereInput = {
      mergedIntoId: null,
      anonymizedAt: null,
      ...(props ? { reservations: { some: { propertyId: { in: props } } } } : {}),
      ...(q.vip === 'VIP' ? { vip: { not: null } } : q.vip ? { vip: q.vip } : {}),
      ...(q.blacklisted !== undefined ? { blacklisted: q.blacklisted } : {}),
      ...(term
        ? {
            OR: [
              { fullName: { contains: likeSafe(term), mode: 'insensitive' } },
              ...(folded.length ? [{ id: { in: folded } }] : []),
              { email: { contains: likeSafe(term), mode: 'insensitive' } },
              { idNumber: term.toUpperCase() },
              { tags: { has: term } },
              { reservations: { some: { code: term.toUpperCase() } } },
              ...(d.length >= 4 ? [{ phone: { contains: d } }] : []),
            ],
          }
        : {}),
    };
    const page = q.page ?? 1;
    const [total, guests] = await Promise.all([
      this.prisma.guest.count({ where }),
      this.prisma.guest.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50, skip: (page - 1) * 50 }),
    ]);
    const st = await this.stats(guests.map((g) => g.id));
    return {
      total,
      page,
      rows: guests.map((g) => {
        const s = st.get(g.id);
        return { id: g.id, fullName: g.fullName, phone: mask(g.phone), email: maskEmail(g.email), nationality: g.nationality, vip: g.vip, tags: g.tags, blacklisted: g.blacklisted, stays: s?.stays ?? 0, nights: s?.nights ?? 0, revenue: String(s?.revenue ?? 0n), lastStay: s?.lastStay ?? null, nextStay: s?.next ?? null };
      }),
    };
  }

  async get(id: string, u: AuthUser) {
    await this.visible(id, u);
    const g = await this.prisma.guest.findUniqueOrThrow({
      where: { id },
      include: { reservations: { select: { id: true, code: true, propertyId: true, status: true, checkIn: true, checkOut: true, adults: true, children: true, channel: true, rooms: { select: { room: { select: { number: true } } } } }, orderBy: { checkIn: 'desc' } } },
    });
    const merged = await this.prisma.guest.findMany({ where: { mergedIntoId: id }, select: { id: true, fullName: true, mergedAt: true } });
    const target = g.mergedIntoId ? await this.prisma.guest.findUnique({ where: { id: g.mergedIntoId }, select: { id: true, fullName: true } }) : null;
    const s = (await this.stats([id])).get(id);
    const { reservations, ...rest } = g;
    // Phase 62: số giấy tờ luôn che khi mở hồ sơ; xem đầy đủ phải bấm riêng (POST guests/:id/pii), có lý do và ghi nhật ký
    return {
      ...rest,
      idNumber: maskIdNumber(g.idNumber),
      idMasked: !!g.idNumber,
      canRevealPii: hasPerm(u, 'FO.GUEST.PII', null),
      dateOfBirth: g.dateOfBirth ? fromDbDate(g.dateOfBirth) : null,
      stats: { stays: s?.stays ?? 0, nights: s?.nights ?? 0, revenue: String(s?.revenue ?? 0n), lastStay: s?.lastStay ?? null, nextStay: s?.next ?? null },
      reservations: reservations.map((r) => ({ ...r, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), rooms: r.rooms.map((x) => x.room.number) })),
      mergedFrom: merged,
      mergedInto: target,
      duplicates: g.mergedIntoId || g.anonymizedAt ? [] : await this.candidates(g),
    };
  }

  /** Phase 62: xem đầy đủ số giấy tờ (và liên hệ) của một khách: quyền FO.GUEST.PII, lý do, nhật ký nhạy cảm guest.pii_access */
  async revealPii(id: string, reason: string, u: AuthUser) {
    await this.visible(id, u);
    if (!hasPerm(u, 'FO.GUEST.PII', null)) throw new ForbiddenException('Cần quyền xem giấy tờ đầy đủ (FO.GUEST.PII)');
    const g = await this.prisma.guest.findUniqueOrThrow({ where: { id }, select: { idType: true, idNumber: true, phone: true, email: true } });
    await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, action: 'guest.pii_access', entity: 'guest', entityId: id, after: { fields: ['idNumber', 'phone', 'email'], reason }, sensitive: true }));
    return g;
  }

  /** Hồ sơ có thể trùng với một khách: cùng số điện thoại, email, số giấy tờ, hoặc cùng họ tên và ngày sinh. */
  private async candidates(g: { id: string; fullName: string; phone: string | null; email: string | null; idNumber: string | null; dateOfBirth: Date | null }) {
    const ph = digits(g.phone);
    const or: Prisma.GuestWhereInput[] = [];
    if (ph.length >= 8) or.push({ phone: { contains: ph.slice(-9) } });
    if (g.email) or.push({ email: { equals: g.email, mode: 'insensitive' } });
    if (g.idNumber) or.push({ idNumber: { equals: g.idNumber, mode: 'insensitive' } });
    or.push({ fullName: { equals: g.fullName.trim(), mode: 'insensitive' } });
    const list = await this.prisma.guest.findMany({ where: { id: { not: g.id }, mergedIntoId: null, anonymizedAt: null, OR: or }, take: 20, include: { reservations: { select: { code: true }, orderBy: { checkIn: 'desc' }, take: 3 } } });
    return list.map((x) => {
      const why: DuplicateReason[] = [];
      if (ph.length >= 8 && digits(x.phone).endsWith(ph.slice(-9))) why.push('PHONE');
      if (g.email && x.email?.toLowerCase() === g.email.toLowerCase()) why.push('EMAIL');
      if (g.idNumber && x.idNumber?.toUpperCase() === g.idNumber.toUpperCase()) why.push('ID');
      const sameName = x.fullName.trim().toLowerCase() === g.fullName.trim().toLowerCase();
      if (sameName && g.dateOfBirth && x.dateOfBirth?.getTime() === g.dateOfBirth.getTime()) why.push('NAME_DOB');
      else if (sameName) why.push('NAME');
      return { id: x.id, fullName: x.fullName, phone: mask(x.phone), email: maskEmail(x.email), reasons: why, reservations: x.reservations.map((r) => r.code) };
    });
  }

  /** Danh sách nhóm hồ sơ nghi trùng trên toàn chuỗi (hoặc các cơ sở của người dùng), để rà soát và gộp. */
  async duplicates(u: AuthUser) {
    const props = this.scope(u);
    const inScope = props ? Prisma.sql`AND EXISTS (SELECT 1 FROM reservations r WHERE r.guest_id = g.id AND r.property_id IN (${Prisma.join(props)}))` : Prisma.empty;
    const groups = await this.prisma.$queryRaw<{ reason: DuplicateReason; key: string; ids: string[] }[]>`
      WITH g AS (
        SELECT g.id, g.full_name, g.date_of_birth,
               right(regexp_replace(coalesce(g.phone, ''), '\\D', '', 'g'), 9) AS ph,
               lower(g.email) AS em, upper(g.id_number) AS idn
          FROM guests g
         WHERE g.merged_into_id IS NULL AND g.anonymized_at IS NULL ${inScope}
      )
      SELECT 'PHONE' AS reason, ph AS key, array_agg(id::text ORDER BY id) AS ids FROM g WHERE length(ph) >= 8 GROUP BY ph HAVING count(*) > 1
      UNION ALL
      SELECT 'EMAIL', em, array_agg(id::text ORDER BY id) FROM g WHERE em IS NOT NULL AND em <> '' GROUP BY em HAVING count(*) > 1
      UNION ALL
      SELECT 'ID', idn, array_agg(id::text ORDER BY id) FROM g WHERE idn IS NOT NULL AND idn <> '' GROUP BY idn HAVING count(*) > 1
      UNION ALL
      SELECT 'NAME_DOB', lower(full_name) || ' ' || date_of_birth::text, array_agg(id::text ORDER BY id) FROM g WHERE date_of_birth IS NOT NULL GROUP BY lower(full_name), date_of_birth HAVING count(*) > 1
      UNION ALL
      SELECT 'NAME', lower(btrim(full_name)), array_agg(id::text ORDER BY id) FROM g GROUP BY lower(btrim(full_name)) HAVING count(*) > 1
      LIMIT 300`;
    // gom các nhóm có chung hồ sơ thành một cụm
    const clusters: { ids: Set<string>; reasons: Set<DuplicateReason> }[] = [];
    for (const gr of groups) {
      const hit = clusters.filter((c) => gr.ids.some((i) => c.ids.has(i)));
      const c = hit[0] ?? { ids: new Set<string>(), reasons: new Set<DuplicateReason>() };
      if (!hit.length) clusters.push(c);
      for (const other of hit.slice(1)) {
        other.ids.forEach((i) => c.ids.add(i));
        other.reasons.forEach((r) => c.reasons.add(r));
        clusters.splice(clusters.indexOf(other), 1);
      }
      gr.ids.forEach((i) => c.ids.add(i));
      c.reasons.add(gr.reason);
    }
    const ids = clusters.flatMap((c) => [...c.ids]);
    const [guests, st] = await Promise.all([this.prisma.guest.findMany({ where: { id: { in: ids } } }), this.stats(ids)]);
    return clusters.slice(0, 50).map((c) => ({
      reasons: [...c.reasons],
      guests: [...c.ids]
        .map((id) => guests.find((g) => g.id === id)!)
        .filter(Boolean)
        .map((g) => ({ id: g.id, fullName: g.fullName, phone: mask(g.phone), email: maskEmail(g.email), nationality: g.nationality, createdAt: g.createdAt, stays: st.get(g.id)?.stays ?? 0, lastStay: st.get(g.id)?.lastStay ?? null }))
        .sort((a, b) => b.stays - a.stays || a.createdAt.getTime() - b.createdAt.getTime()),
    }));
  }

  async update(id: string, dto: UpdateGuestDto, u: AuthUser) {
    const g = await this.visible(id, u);
    if (g.anonymizedAt) throw new ConflictException('Khách đã được ẩn danh');
    if (g.mergedIntoId) throw new ConflictException('Hồ sơ đã gộp vào hồ sơ khác');
    if (dto.blacklisted && !(dto.blacklistReason ?? g.blacklistReason)?.trim()) throw new BadRequestException('Cần lý do khi đưa khách vào danh sách không nhận');
    const { dateOfBirth, vip, tags, nationality, idNumber, ...rest } = dto;
    if (idNumber?.includes(MASK)) throw new BadRequestException('Số giấy tờ đang bị che: nhập lại đầy đủ số mới, hoặc để nguyên ô này');
    const data: Prisma.GuestUpdateInput = {
      ...rest,
      ...(dateOfBirth !== undefined ? { dateOfBirth: toDbDate(dateOfBirth) } : {}),
      ...(vip !== undefined ? { vip: vip || null } : {}),
      ...(tags !== undefined ? { tags: [...new Set(tags.map((t) => t.trim()).filter(Boolean))] } : {}),
      ...(nationality !== undefined ? { nationality: nationality.toUpperCase() } : {}),
      ...(idNumber !== undefined ? { idNumber: idNumber.toUpperCase(), ...(idNumber ? { idVerifiedBy: u.username } : {}) } : {}),
      ...(dto.blacklisted === false ? { blacklistReason: null } : {}),
    };
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.guest.update({ where: { id }, data });
      const changed = Object.keys(data);
      await this.audit.log(tx, {
        actor: u.username,
        propertyId: g.reservations[0]?.propertyId,
        action: 'guest.update',
        entity: 'guest',
        entityId: id,
        before: Object.fromEntries(changed.map((k) => [k, (g as Record<string, unknown>)[k] ?? null])),
        after: Object.fromEntries(changed.map((k) => [k, (out as Record<string, unknown>)[k] ?? null])),
        sensitive: true,
      });
      return { id: out.id };
    });
  }

  /**
   * Gộp hồ sơ trùng vào hồ sơ `id`: chuyển mọi đặt phòng, điền các trường còn trống từ hồ sơ trùng, gộp nhãn và ghi chú,
   * giữ hạng VIP cao hơn và blacklist nếu có. Hồ sơ trùng không xoá, đánh dấu đã gộp để tra cứu.
   */
  async merge(id: string, dto: MergeGuestsDto, u: AuthUser) {
    const fromIds = [...new Set(dto.fromIds)];
    if (fromIds.includes(id)) throw new BadRequestException('Không gộp hồ sơ vào chính nó');
    await this.visible(id, u);
    for (const f of fromIds) await this.visible(f, u);
    return this.prisma.serializable(async (tx) => {
      await tx.$queryRaw`SELECT id FROM guests WHERE id IN (${Prisma.join([id, ...fromIds].map((i) => Prisma.sql`${i}::uuid`))}) ORDER BY id FOR UPDATE`;
      const target = await tx.guest.findUniqueOrThrow({ where: { id } });
      const sources = await tx.guest.findMany({ where: { id: { in: fromIds } }, orderBy: { createdAt: 'asc' } });
      if (target.mergedIntoId || target.anonymizedAt) throw new ConflictException('Hồ sơ giữ lại đã gộp hoặc đã ẩn danh');
      const bad = sources.find((s) => s.mergedIntoId || s.anonymizedAt);
      if (bad) throw new ConflictException(`Hồ sơ "${bad.fullName}" đã gộp hoặc đã ẩn danh`);
      const data: Record<string, unknown> = {};
      for (const k of FILL) {
        if (target[k] !== null && target[k] !== undefined) continue;
        const v = sources.find((s) => s[k] !== null && s[k] !== undefined)?.[k];
        if (v !== undefined) data[k] = v;
      }
      const vip = [target.vip, ...sources.map((s) => s.vip)].filter(Boolean).sort((a, b) => (VIP_RANK[b!] ?? 0) - (VIP_RANK[a!] ?? 0))[0] ?? null;
      if (vip !== target.vip) data.vip = vip;
      data.tags = [...new Set([...target.tags, ...sources.flatMap((s) => s.tags)])];
      const notes = [target.notes, ...sources.map((s) => s.notes)].filter(Boolean);
      if (notes.length > 1) data.notes = notes.join('\n');
      const black = [target, ...sources].find((s) => s.blacklisted);
      if (black && !target.blacklisted) Object.assign(data, { blacklisted: true, blacklistReason: black.blacklistReason });
      const moved = await tx.reservation.updateMany({ where: { guestId: { in: fromIds } }, data: { guestId: id } });
      await tx.guest.update({ where: { id }, data });
      const now = new Date();
      await tx.guest.updateMany({ where: { id: { in: fromIds } }, data: { mergedIntoId: id, mergedAt: now } });
      // hồ sơ đã gộp trước đó vào các hồ sơ trùng: trỏ thẳng về hồ sơ giữ lại
      await tx.guest.updateMany({ where: { mergedIntoId: { in: fromIds } }, data: { mergedIntoId: id } });
      await this.audit.log(tx, { actor: u.username, action: 'guest.merge', entity: 'guest', entityId: id, after: { from: fromIds, reservationsMoved: moved.count, filled: Object.keys(data), reason: dto.reason?.trim() || undefined }, sensitive: true });
      return { id, merged: fromIds.length, reservationsMoved: moved.count };
    });
  }

  /** Tìm nhanh khách cũ khi tạo đặt phòng (lễ tân): trả về tối đa 8 hồ sơ, điện thoại che bớt. */
  async lookup(q: string, u: AuthUser) {
    const term = q.trim();
    if (term.length < 2) return [];
    const r = await this.list({ q: term }, u);
    return r.rows.slice(0, 8);
  }
}
