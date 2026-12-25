import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@lc/db';
import { fromDbDate, tierRank, toDbDate } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AddPreferenceDto, GuestListQuery, MergeGuestsDto, UpdateGuestDto } from './dto';
import { goldenProfile, type GoldenProfile } from './identity';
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

  /** Khách có lần nhận phòng gần đây nhất lên đầu; khách chưa ở lần nào xếp sau, hồ sơ mới tạo trước. */
  private async recentFirst(where: Prisma.GuestWhereInput, page: number, size: number) {
    const all = (await this.prisma.guest.findMany({ where, select: { id: true }, orderBy: { createdAt: 'desc' } })).map((g) => g.id);
    if (!all.length) return [0, []] as const;
    const stayed = (await this.prisma.$queryRaw<{ guest_id: string }[]>`
      SELECT r.guest_id FROM reservations r
       WHERE r.guest_id = ANY(${all}::uuid[]) AND r.status IN ('CHECKED_IN', 'CHECKED_OUT')
       GROUP BY r.guest_id ORDER BY max(r.check_in) DESC, r.guest_id`).map((r) => r.guest_id);
    const seen = new Set(stayed);
    const ids = [...stayed, ...all.filter((id) => !seen.has(id))].slice((page - 1) * size, page * size);
    const rows = await this.prisma.guest.findMany({ where: { id: { in: ids } } });
    const at = new Map(ids.map((id, i) => [id, i]));
    return [all.length, rows.sort((a, b) => at.get(a.id)! - at.get(b.id)!)] as const;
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
    const size = q.size ?? 50;
    const [total, guests] = q.sort === 'recent' ? await this.recentFirst(where, page, size) : await Promise.all([
      this.prisma.guest.count({ where }),
      this.prisma.guest.findMany({ where, orderBy: { createdAt: 'desc' }, take: size, skip: (page - 1) * size }),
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
      golden: g.anonymizedAt ? null : serializeGolden(await goldenProfile(this.prisma, id)),
      canEditPrefs: hasPerm(u, 'FO.GUEST.PREF', null),
    };
  }

  /** Phase 112: hồ sơ hợp nhất (giá trị trọn đời, hạng gợi ý, sở thích) */
  async golden(id: string, u: AuthUser) {
    await this.visible(id, u);
    return serializeGolden(await goldenProfile(this.prisma, id));
  }

  /**
   * Phase 112: nhân viên nhà hàng, spa cũng ghi được dị ứng / ăn kiêng cho khách đang phục vụ: khách có đặt phòng hoặc lịch spa ở cơ sở của mình.
   * Lễ tân, quản lý, kinh doanh theo phạm vi hồ sơ khách như cũ.
   */
  private async prefVisible(id: string, u: AuthUser) {
    const props = this.scope(u);
    if (!props) return this.visible(id, u);
    const mine = u.roles.filter((r) => r.propertyId).map((r) => r.propertyId as string);
    const any = u.roles.some((r) => r.propertyId === null && (r.role === Role.FNB || r.role === Role.SPA));
    const g = await this.prisma.guest.findUnique({ where: { id }, select: { id: true, mergedIntoId: true, anonymizedAt: true } });
    if (!g) throw new NotFoundException('Không có khách');
    if (any) return g;
    const hit = await this.prisma.guest.count({
      where: { id, OR: [{ reservations: { some: { propertyId: { in: mine } } } }, { spaAppointments: { some: { propertyId: { in: mine } } } }] },
    });
    if (!hit) throw new NotFoundException('Không có khách');
    return g;
  }

  async preferences(id: string, u: AuthUser) {
    await this.prefVisible(id, u);
    return this.prisma.guestPreference.findMany({ where: { guestId: id, removedAt: null }, orderBy: [{ category: 'asc' }, { createdAt: 'asc' }] });
  }

  async addPreference(id: string, dto: AddPreferenceDto, u: AuthUser) {
    const g = await this.prefVisible(id, u);
    if (g.mergedIntoId) throw new ConflictException('Hồ sơ đã gộp vào hồ sơ khác, ghi sở thích ở hồ sơ giữ lại');
    if (g.anonymizedAt) throw new ConflictException('Hồ sơ đã ẩn danh');
    const value = dto.value.trim().replace(/\s+/g, ' ');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM guests WHERE id = ${id}::uuid FOR UPDATE`;
      const dup = await tx.guestPreference.findFirst({ where: { guestId: id, category: dto.category, removedAt: null, value: { equals: value, mode: 'insensitive' } } });
      if (dup) throw new ConflictException('Khách đã có ghi chú này');
      const p = await tx.guestPreference.create({ data: { guestId: id, category: dto.category, value, note: dto.note?.trim() || null, createdBy: u.username } });
      // Dị ứng là dữ liệu sức khoẻ: ghi nhật ký nhạy cảm
      await this.audit.log(tx, { actor: u.username, action: 'guest.pref_add', entity: 'guest', entityId: id, after: { id: p.id, category: p.category, value: p.value }, sensitive: p.category === 'ALLERGY' });
      return p;
    });
  }

  async removePreference(id: string, prefId: string, reason: string | undefined, u: AuthUser) {
    await this.prefVisible(id, u);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.guestPreference.findFirst({ where: { id: prefId, guestId: id } });
      if (!p) throw new NotFoundException('Không có ghi chú này');
      if (p.removedAt) throw new ConflictException('Ghi chú đã xoá');
      const out = await tx.guestPreference.update({ where: { id: prefId }, data: { removedAt: new Date(), removedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'guest.pref_remove', entity: 'guest', entityId: id, before: { id: p.id, category: p.category, value: p.value }, after: { reason: reason?.trim() || undefined }, sensitive: p.category === 'ALLERGY' });
      return out;
    });
  }

  /** Phase 112: áp hạng gợi ý (chỉ nâng hạng; hạ hạng sửa tay ở hồ sơ). Ghi nhật ký kèm số đêm, giá trị trọn đời làm căn cứ. */
  async applyTier(id: string, u: AuthUser) {
    await this.visible(id, u);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM guests WHERE id = ${id}::uuid FOR UPDATE`;
      const gp = await goldenProfile(tx, id);
      if (!gp.suggestedTier) throw new ConflictException('Khách chưa đủ điều kiện hạng nào');
      if (tierRank(gp.suggestedTier) <= tierRank(gp.vip)) throw new ConflictException(`Khách đã ở hạng ${gp.vip}, không cần nâng`);
      const g = await tx.guest.update({ where: { id }, data: { vip: gp.suggestedTier } });
      await this.audit.log(tx, { actor: u.username, action: 'guest.tier_apply', entity: 'guest', entityId: id, before: { vip: gp.vip }, after: { vip: gp.suggestedTier, reason: gp.tierReason, nights: gp.nights, ltvNet: gp.ltv.net.toString() } });
      return { id: g.id, vip: g.vip };
    });
  }

  /** Phase 62: xem đầy đủ số giấy tờ (và liên hệ) của một khách: quyền FO.GUEST.PII, lý do, nhật ký nhạy cảm guest.pii_access */
  async revealPii(id: string, reason: string, u: AuthUser) {
    await this.visible(id, u);
    if (!hasPerm(u, 'FO.GUEST.PII', null)) throw new ForbiddenException('Cần quyền xem giấy tờ đầy đủ (FO.GUEST.PII)');
    const g = await this.prisma.guest.findUniqueOrThrow({ where: { id }, select: { idType: true, idNumber: true, phone: true, email: true } });
    await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, action: 'guest.pii_access', entity: 'guest', entityId: id, after: { fields: ['idNumber', 'phone', 'email'], reason }, sensitive: true }));
    return g;
  }

  /** Hồ sơ có thể trùng với một khách: cùng số điện thoại, email, số giấy tờ, hoặc cùng họ tên (không dấu, bỏ thứ tự) và ngày sinh. */
  private async candidates(g: { id: string; phoneE164: string | null; emailNorm: string | null; idNumberNorm: string | null; nameKey: string | null; dateOfBirth: Date | null }) {
    const or: Prisma.GuestWhereInput[] = [];
    if (g.phoneE164) or.push({ phoneE164: g.phoneE164 });
    if (g.emailNorm) or.push({ emailNorm: g.emailNorm });
    if (g.idNumberNorm) or.push({ idNumberNorm: g.idNumberNorm });
    if (g.nameKey) or.push({ nameKey: g.nameKey });
    if (!or.length) return [];
    const list = await this.prisma.guest.findMany({ where: { id: { not: g.id }, mergedIntoId: null, anonymizedAt: null, OR: or }, take: 20, include: { reservations: { select: { code: true }, orderBy: { checkIn: 'desc' }, take: 3 } } });
    return list.map((x) => {
      const why: DuplicateReason[] = [];
      if (g.phoneE164 && x.phoneE164 === g.phoneE164) why.push('PHONE');
      if (g.emailNorm && x.emailNorm === g.emailNorm) why.push('EMAIL');
      if (g.idNumberNorm && x.idNumberNorm === g.idNumberNorm) why.push('ID');
      const sameName = !!g.nameKey && x.nameKey === g.nameKey;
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
        -- Phase 112: khoá chuẩn hoá do CSDL tính (điện thoại E.164, email thường, số giấy tờ bỏ dấu cách/gạch, họ tên không dấu, bỏ thứ tự)
        SELECT g.id, g.name_key, g.date_of_birth, g.phone_e164 AS ph, g.email_norm AS em, g.id_number_norm AS idn
          FROM guests g
         WHERE g.merged_into_id IS NULL AND g.anonymized_at IS NULL ${inScope}
      )
      SELECT 'PHONE' AS reason, ph AS key, array_agg(id::text ORDER BY id) AS ids FROM g WHERE ph IS NOT NULL GROUP BY ph HAVING count(*) > 1
      UNION ALL
      SELECT 'EMAIL', em, array_agg(id::text ORDER BY id) FROM g WHERE em IS NOT NULL GROUP BY em HAVING count(*) > 1
      UNION ALL
      SELECT 'ID', idn, array_agg(id::text ORDER BY id) FROM g WHERE idn IS NOT NULL GROUP BY idn HAVING count(*) > 1
      UNION ALL
      SELECT 'NAME_DOB', name_key || ' ' || date_of_birth::text, array_agg(id::text ORDER BY id) FROM g WHERE date_of_birth IS NOT NULL AND name_key IS NOT NULL GROUP BY name_key, date_of_birth HAVING count(*) > 1
      UNION ALL
      SELECT 'NAME', name_key, array_agg(id::text ORDER BY id) FROM g WHERE name_key IS NOT NULL GROUP BY name_key HAVING count(*) > 1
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
      // Phase 112: lịch spa và sở thích / dị ứng đi theo hồ sơ giữ lại (sở thích trùng giá trị thì giữ một)
      await tx.spaAppointment.updateMany({ where: { guestId: { in: fromIds } }, data: { guestId: id } });
      const keep = new Set((await tx.guestPreference.findMany({ where: { guestId: id, removedAt: null }, select: { category: true, value: true } })).map((p) => `${p.category}|${p.value.toLowerCase()}`));
      for (const p of await tx.guestPreference.findMany({ where: { guestId: { in: fromIds } }, orderBy: { createdAt: 'asc' } })) {
        const k = `${p.category}|${p.value.toLowerCase()}`;
        if (p.removedAt == null && keep.has(k)) await tx.guestPreference.update({ where: { id: p.id }, data: { guestId: id, removedAt: new Date(), removedBy: `merge:${u.username}` } });
        else {
          await tx.guestPreference.update({ where: { id: p.id }, data: { guestId: id } });
          if (p.removedAt == null) keep.add(k);
        }
      }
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

/** BigInt → chuỗi cho JSON */
export function serializeGolden(gp: GoldenProfile) {
  const l = gp.ltv;
  return {
    ...gp,
    ltv: { room: l.room.toString(), fnb: l.fnb.toString(), spa: l.spa.toString(), other: l.other.toString(), net: l.net.toString(), gross: l.gross.toString() },
    adr: gp.adr?.toString() ?? null,
  };
}
