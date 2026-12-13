import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { FolioStatus, PropertyStatus, Role, VoucherType } from '@lc/db';
import { earnVelocityReason, fmtDate, fromDbDate, LOYALTY_DEPTS, LOYALTY_EXCLUDED_METHODS, LOYALTY_LIABILITY_ACCOUNT, loyaltyClearingAccounts, loyaltyConfig, loyaltyEarn, loyaltyExpiry, phoneE164, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { LedgerService } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import { folioMemberTx } from './wallet';
import { earnedTodayTx, loyaltyVelocityCaps } from './velocity';

const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const maskPhone = (p: string | null) => (p ? p.replace(/^(.*)(\d{3})$/, (_, a: string, b: string) => a.replace(/\d/g, '•') + b) : null);

/**
 * Phase 131: ví điểm thưởng toàn chuỗi.
 * Quét folio đã đóng (bật bằng LOYALTY_ENABLED=on): tích điểm theo tỷ lệ bộ phận của cơ sở, ghi Nợ TK doanh thu / Có 3387 ở cơ sở tích.
 * Khách trả bằng điểm (phương thức LOYALTY) ở bất kỳ cơ sở nào; điểm tích ở cơ sở khác sinh bút toán bù trừ hai phía.
 * Điểm hết hạn chưa dùng: chỉ báo cáo, kế toán quyết định ghi thu nhập (không tự động).
 */
@Injectable()
export class LoyaltyService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Loyalty');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly redis: RedisService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.LOYALTY_SCAN_INTERVAL_MS ?? 15 * 60_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scan().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  config() {
    return loyaltyConfig(process.env);
  }

  /** Tỷ lệ tích theo bộ phận của cơ sở; chưa khai báo = tỷ lệ mặc định cho phòng, ăn uống, spa */
  async rates(propertyId: string): Promise<Record<string, number>> {
    const rows = await this.prisma.loyaltyEarnRate.findMany({ where: { propertyId } });
    const def = this.config().defaultRateBp;
    const out: Record<string, number> = {};
    for (const d of LOYALTY_DEPTS) out[d] = def;
    for (const r of rows) out[r.usaliDept] = r.rateBp;
    return out;
  }

  async setRates(propertyId: string, rates: { usaliDept: string; rateBp: number }[], u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.loyaltyEarnRate.findMany({ where: { propertyId } });
      for (const r of rates) await tx.loyaltyEarnRate.upsert({ where: { propertyId_usaliDept: { propertyId, usaliDept: r.usaliDept } }, create: { propertyId, usaliDept: r.usaliDept, rateBp: r.rateBp, updatedBy: u.username }, update: { rateBp: r.rateBp, updatedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'loyalty.rates', entity: 'loyalty_earn_rate', entityId: propertyId, before, after: rates });
    });
    return this.rates(propertyId);
  }

  /** Quét folio đóng trong LOYALTY_SCAN_DAYS ngày gần đây chưa tích điểm, rồi ghi sổ các bút toán bù trừ còn chờ */
  async scan(now = new Date()) {
    if (!this.config().enabled) return { earned: 0, cleared: 0, disabled: true };
    const unlock = await this.redis.tryLock('loyalty-scan', 300_000);
    if (!unlock) return { earned: 0, cleared: 0, busy: true };
    try {
      const days = Math.min(Math.max(Number(process.env.LOYALTY_SCAN_DAYS ?? 7) || 7, 1), 90);
      const folios = await this.prisma.folio.findMany({ where: { status: FolioStatus.CLOSED, closedAt: { gte: new Date(now.getTime() - days * 86_400_000) }, loyaltyLot: null, OR: [{ guestId: { not: null } }, { reservationId: { not: null } }] }, select: { id: true }, orderBy: { closedAt: 'asc' }, take: 300 });
      let earned = 0;
      for (const f of folios) {
        try {
          if (await this.earnFolio(f.id)) earned++;
        } catch (e) {
          this.log.warn(`Tích điểm folio ${f.id}: ${(e as Error).message}`);
        }
      }
      const cleared = await this.postClearings();
      return { earned, cleared };
    } finally {
      await unlock();
    }
  }

  /**
   * Tích điểm cho một folio đã đóng (một lần mỗi folio). Phase 157: vượt trần tích điểm trong ngày của ví thì điểm bị giữ
   * (loyalty_velocity_holds) chờ quản lý duyệt; duyệt (release) gọi lại hàm này với holdId để tạo lô điểm.
   */
  async earnFolio(folioId: string, release?: { holdId: string; actor: string; note: string }) {
    const cfg = this.config();
    return this.prisma.$transaction(async (tx) => {
      const f = await tx.folio.findUnique({ where: { id: folioId }, include: { lines: { select: { usaliDept: true, revenueAccount: true, net: true } }, payments: { select: { method: true, amount: true } }, property: { select: { businessDate: true } } } });
      if (!f || f.status !== FolioStatus.CLOSED) return null;
      if (await tx.loyaltyLot.findUnique({ where: { folioId } })) return null;
      const held = await tx.loyaltyVelocityHold.findUnique({ where: { folioId } });
      if (held && (!release || held.id !== release.holdId || held.status !== 'HELD')) return null;
      const guestId = held?.guestId ?? (await folioMemberTx(tx, folioId));
      if (!guestId) return null;
      const guest = await tx.guest.findUnique({ where: { id: guestId }, select: { anonymizedAt: true, blacklisted: true } });
      if (!guest || guest.anonymizedAt || guest.blacklisted) {
        if (release) throw new ConflictException('Khách đã ẩn danh hoặc bị chặn: từ chối điểm bị giữ thay vì duyệt');
        return null;
      }
      const rates = await this.rates(f.propertyId);
      const total = f.payments.reduce((a, p) => a + p.amount, 0n);
      const excluded = f.payments.filter((p) => LOYALTY_EXCLUDED_METHODS.includes(p.method)).reduce((a, p) => a + p.amount, 0n);
      const r = loyaltyEarn(f.lines, rates, { total, excluded }, cfg.pointValue);
      if (r.points <= 0n) {
        if (release) throw new ConflictException('Folio không còn điểm để tích (tỷ lệ tích đã đổi): từ chối điểm bị giữ');
        return null;
      }
      const wallet = await tx.loyaltyWallet.upsert({ where: { guestId }, create: { guestId }, update: {} });
      if (!release) {
        await tx.$queryRaw`SELECT id FROM loyalty_wallets WHERE id = ${wallet.id}::uuid FOR UPDATE`;
        const why = earnVelocityReason(await earnedTodayTx(tx, wallet.id), r.points, loyaltyVelocityCaps());
        if (why) {
          const h = await tx.loyaltyVelocityHold.create({ data: { walletId: wallet.id, guestId, folioId, propertyId: f.propertyId, points: r.points, value: r.value, baseAmount: r.base, reason: why } });
          await this.audit.log(tx, { actor: 'system', propertyId: f.propertyId, action: 'loyalty.velocity_hold', entity: 'loyalty_velocity_hold', entityId: h.id, after: { folioId, points: r.points.toString(), value: r.value.toString(), reason: why }, sensitive: true });
          this.rt?.emit([`property:${f.propertyId}`], 'loyalty.velocity_hold', { folioId, points: r.points.toString() });
          return null;
        }
      }
      const earnedOn = fromDbDate(f.property.businessDate);
      const lot = await tx.loyaltyLot.create({ data: { walletId: wallet.id, earnPropertyId: f.propertyId, folioId, points: r.points, pointValue: cfg.pointValue, remainingPoints: r.points, baseAmount: r.base, earnedOn: toDbDate(earnedOn), expiresOn: (() => { const e = loyaltyExpiry(earnedOn, cfg.expiryMonths); return e ? toDbDate(e) : null; })() } });
      const desc = `Tích ${r.points.toString()} điểm thưởng (folio ${f.label})`;
      const e = await this.ledger.postTx(tx, {
        voucherType: VoucherType.TH, postingDate: earnedOn, propertyId: f.propertyId, description: desc, source: 'LOYALTY', sourceRef: `LOYALTY_EARN:${lot.id}`, actor: 'system',
        lines: [...r.byAccount.map((b) => ({ account: b.account, debit: b.value, propertyId: f.propertyId, description: `${desc}: ghi giảm doanh thu` })), { account: LOYALTY_LIABILITY_ACCOUNT, credit: r.value, propertyId: f.propertyId, description: `${desc}: nợ phải trả điểm thưởng` }],
      });
      await tx.loyaltyLot.update({ where: { id: lot.id }, data: { glEntryId: e.id } });
      await this.audit.log(tx, { actor: release?.actor ?? 'system', propertyId: f.propertyId, action: 'loyalty.earn', entity: 'loyalty_lot', entityId: lot.id, after: { folioId, points: r.points.toString(), value: r.value.toString(), base: r.base.toString(), ...(release ? { releasedHoldId: release.holdId } : {}) } });
      if (release && held) {
        await tx.loyaltyVelocityHold.update({ where: { id: held.id }, data: { status: 'RELEASED', decidedBy: release.actor, decidedAt: new Date(), decideNote: release.note, lotId: lot.id } });
        await this.audit.log(tx, { actor: release.actor, propertyId: f.propertyId, action: 'loyalty.velocity_release', entity: 'loyalty_velocity_hold', entityId: held.id, before: { points: held.points.toString(), reason: held.reason }, after: { points: r.points.toString(), lotId: lot.id, note: release.note }, sensitive: true });
      }
      this.rt?.emit([`property:${f.propertyId}`], 'loyalty.earned', { folioId, points: r.points.toString() });
      return lot;
    });
  }

  /** Phase 157: điểm bị giữ vì vượt trần tích điểm trong ngày (quản lý có LOY.VELOCITY ở cơ sở tích) */
  async velocityHolds(u: AuthUser, q: { propertyId?: string; status?: string }) {
    const props = await this.prisma.property.findMany({ select: { id: true } });
    const pids = (q.propertyId ? [q.propertyId] : props.map((p) => p.id)).filter((pid) => can(u, [Role.MANAGER], pid) && hasPerm(u, 'LOY.VELOCITY', pid));
    if (q.propertyId && !pids.length) throw new ForbiddenException('Không có quyền duyệt trần điểm thưởng ở cơ sở này');
    const rows = await this.prisma.loyaltyVelocityHold.findMany({ where: { propertyId: { in: pids }, ...(q.status === 'ALL' ? {} : { status: q.status && ['HELD', 'RELEASED', 'REJECTED'].includes(q.status) ? q.status : 'HELD' }) }, orderBy: { createdAt: 'desc' }, take: 300 });
    const [guests, folios] = await Promise.all([
      this.prisma.guest.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.guestId))] } }, select: { id: true, fullName: true, phoneE164: true } }),
      this.prisma.folio.findMany({ where: { id: { in: rows.map((r) => r.folioId) } }, select: { id: true, label: true, closedAt: true } }),
    ]);
    const g = new Map(guests.map((x) => [x.id, x]));
    const fo = new Map(folios.map((x) => [x.id, x]));
    return rows.map((r) => ({ ...r, guestName: g.get(r.guestId)?.fullName ?? '', phone: maskPhone(g.get(r.guestId)?.phoneE164 ?? null), folioLabel: fo.get(r.folioId)?.label ?? '' }));
  }

  private async holdFor(u: AuthUser, id: string) {
    const h = await this.prisma.loyaltyVelocityHold.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Không có điểm bị giữ');
    if (!(can(u, [Role.MANAGER], h.propertyId) && hasPerm(u, 'LOY.VELOCITY', h.propertyId))) throw new ForbiddenException('Không có quyền duyệt trần điểm thưởng ở cơ sở này');
    if (h.status !== 'HELD') throw new ConflictException('Điểm bị giữ đã được quyết định');
    return h;
  }

  async releaseHold(u: AuthUser, id: string, note: string) {
    const h = await this.holdFor(u, id);
    const lot = await this.earnFolio(h.folioId, { holdId: h.id, actor: u.username, note: note.trim() });
    if (!lot) throw new ConflictException('Không tạo được lô điểm cho folio này');
    return { id, status: 'RELEASED', lotId: lot.id, points: lot.points };
  }

  async rejectHold(u: AuthUser, id: string, note: string) {
    const h = await this.holdFor(u, id);
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.loyaltyVelocityHold.update({ where: { id: h.id }, data: { status: 'REJECTED', decidedBy: u.username, decidedAt: new Date(), decideNote: note.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: h.propertyId, action: 'loyalty.velocity_reject', entity: 'loyalty_velocity_hold', entityId: h.id, before: { points: h.points.toString(), value: h.value.toString(), reason: h.reason }, after: { note: note.trim() }, sensitive: true });
      return x;
    });
  }

  /** Ghi sổ bút toán bù trừ chờ: cơ sở tích Nợ 3387 / Có 336 (3388), cơ sở dùng Nợ 136 (1388) / Có 3387; số âm (huỷ thu) đảo chiều */
  async postClearings(limit = 200) {
    const rows = await this.prisma.loyaltyClearing.findMany({ where: { postedAt: null }, orderBy: { createdAt: 'asc' }, take: limit, include: { redemption: { select: { createdAt: true } } } });
    let n = 0;
    for (const c of rows) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const cur = await tx.loyaltyClearing.findUniqueOrThrow({ where: { id: c.id } });
          if (cur.postedAt) return;
          const acc = loyaltyClearingAccounts(c.crossEntity);
          const amt = c.amount < 0n ? -c.amount : c.amount;
          const flip = c.amount < 0n;
          const [from, to] = await Promise.all([tx.property.findUniqueOrThrow({ where: { id: c.fromPropertyId }, select: { businessDate: true, shortName: true, name: true } }), tx.property.findUniqueOrThrow({ where: { id: c.toPropertyId }, select: { businessDate: true, shortName: true, name: true } })]);
          const date = fromDbDate(to.businessDate);
          const desc = `${flip ? 'Huỷ bù trừ' : 'Bù trừ'} điểm thưởng tích ở ${from.shortName ?? from.name}, dùng ở ${to.shortName ?? to.name}`;
          const side = (pid: string, d: string, cr: string, ref: string) =>
            this.ledger.postTx(tx, { voucherType: VoucherType.TH, postingDate: date, propertyId: pid, description: desc, source: 'LOYALTY', sourceRef: `LOYALTY_CLEAR:${c.id}:${ref}`, actor: 'system', lines: [{ account: flip ? cr : d, debit: amt, propertyId: pid, description: desc }, { account: flip ? d : cr, credit: amt, propertyId: pid, description: desc }] });
          const e1 = await side(c.fromPropertyId, acc.earnSide.debit, acc.earnSide.credit, 'EARN');
          const e2 = await side(c.toPropertyId, acc.redeemSide.debit, acc.redeemSide.credit, 'REDEEM');
          await tx.loyaltyClearing.update({ where: { id: c.id }, data: { postedAt: new Date(), earnGlEntryId: e1.id, redeemGlEntryId: e2.id } });
        });
        n++;
      } catch (e) {
        this.log.warn(`Bù trừ điểm ${c.id}: ${(e as Error).message}`);
      }
    }
    return n;
  }

  private walletView(w: { id: string; guestId: string; lots: { remainingPoints: bigint; pointValue: bigint; expiresOn: Date | null; earnPropertyId: string; points: bigint; earnedOn: Date; id: string }[] }, today = todayVN()) {
    const live = w.lots.filter((l) => l.remainingPoints > 0n && (!l.expiresOn || fromDbDate(l.expiresOn) >= today));
    const points = live.reduce((a, l) => a + l.remainingPoints, 0n);
    const value = live.reduce((a, l) => a + l.remainingPoints * l.pointValue, 0n);
    const next = live.filter((l) => l.expiresOn).sort((a, b) => +a.expiresOn! - +b.expiresOn!)[0];
    return { walletId: w.id, points, value, nextExpiry: next ? { date: fromDbDate(next.expiresOn!), points: next.remainingPoints } : null };
  }

  /** Ví của khách thành viên gắn với folio (để thu bằng điểm) */
  async folioWallet(folioId: string) {
    const f = await this.prisma.folio.findUnique({ where: { id: folioId }, select: { id: true, propertyId: true, status: true, reservationId: true, guestId: true } });
    if (!f) throw new NotFoundException('Không có folio');
    const guestId = await folioMemberTx(this.prisma, folioId);
    const cfg = this.config();
    if (!guestId) return { folioId, propertyId: f.propertyId, member: null, enabled: cfg.enabled, pointValue: cfg.pointValue, canAttach: !f.reservationId && f.status === FolioStatus.OPEN };
    const g = await this.prisma.guest.findUnique({ where: { id: guestId }, select: { id: true, fullName: true, phoneE164: true } });
    const w = await this.prisma.loyaltyWallet.findUnique({ where: { guestId }, include: { lots: true } });
    return { folioId, propertyId: f.propertyId, enabled: cfg.enabled, pointValue: cfg.pointValue, canAttach: !f.reservationId && f.status === FolioStatus.OPEN, member: { guestId, fullName: g?.fullName ?? '', phone: maskPhone(g?.phoneE164 ?? null), ...(w ? this.walletView(w) : { walletId: null, points: 0n, value: 0n, nextExpiry: null }) } };
  }

  /** Gắn khách thành viên (theo số điện thoại) vào bill lẻ đang mở (ăn uống, spa không gắn đặt phòng) */
  async attachMember(folioId: string, phone: string, u: AuthUser) {
    const f = await this.prisma.folio.findUnique({ where: { id: folioId }, select: { id: true, propertyId: true, status: true, reservationId: true } });
    if (!f) throw new NotFoundException('Không có folio');
    if (!can(u, [Role.FRONT_OFFICE, Role.FNB, Role.SPA, Role.MANAGER], f.propertyId)) throw new ForbiddenException('Không có quyền ở cơ sở này');
    if (f.reservationId) throw new ConflictException('Folio của đặt phòng tích điểm cho khách đứng tên đặt phòng');
    if (f.status !== FolioStatus.OPEN) throw new ConflictException('Folio đã đóng');
    const p = phoneE164(phone);
    if (!p) throw new BadRequestException('Số điện thoại không hợp lệ');
    const guests = await this.prisma.guest.findMany({ where: { phoneE164: p, mergedIntoId: null, anonymizedAt: null }, select: { id: true, fullName: true }, take: 3 });
    if (!guests.length) throw new NotFoundException('Không có khách với số điện thoại này');
    if (guests.length > 1) throw new ConflictException('Có nhiều hồ sơ khách cùng số điện thoại: gộp hồ sơ trước khi gắn');
    await this.prisma.$transaction(async (tx) => {
      await tx.folio.update({ where: { id: folioId }, data: { guestId: guests[0].id } });
      await this.audit.log(tx, { actor: u.username, propertyId: f.propertyId, action: 'loyalty.attach_member', entity: 'folio', entityId: folioId, after: { guestId: guests[0].id } });
    });
    return this.folioWallet(folioId);
  }

  /** Tra ví theo số điện thoại (quầy lễ tân, thu ngân): tên, điểm, giá trị; số điện thoại che bớt */
  async lookup(phone: string) {
    const p = phoneE164(phone);
    if (!p) throw new BadRequestException('Số điện thoại không hợp lệ');
    const guests = await this.prisma.guest.findMany({ where: { phoneE164: p, mergedIntoId: null, anonymizedAt: null }, select: { id: true, fullName: true, phoneE164: true, loyaltyWallet: { include: { lots: true } } }, take: 5 });
    return guests.map((g) => ({ guestId: g.id, fullName: g.fullName, phone: maskPhone(g.phoneE164), ...(g.loyaltyWallet ? this.walletView(g.loyaltyWallet) : { walletId: null, points: 0n, value: 0n, nextExpiry: null }) }));
  }

  /** Lịch sử ví: các lô tích, lượt dùng */
  async walletHistory(guestId: string) {
    const w = await this.prisma.loyaltyWallet.findUnique({ where: { guestId }, include: { lots: { orderBy: { createdAt: 'desc' }, include: { redemptions: { orderBy: { createdAt: 'desc' } } } } } });
    if (!w) return { guestId, points: 0n, value: 0n, lots: [] };
    return { guestId, ...this.walletView(w), lots: w.lots.map((l) => ({ id: l.id, earnPropertyId: l.earnPropertyId, points: l.points, remainingPoints: l.remainingPoints, pointValue: l.pointValue, baseAmount: l.baseAmount, earnedOn: fromDbDate(l.earnedOn), expiresOn: l.expiresOn ? fromDbDate(l.expiresOn) : null, redemptions: l.redemptions.map((r) => ({ id: r.id, redeemPropertyId: r.redeemPropertyId, points: r.points, value: r.value, createdAt: r.createdAt })) })) };
  }

  /**
   * Nợ phải trả điểm thưởng theo cơ sở tích: điểm còn hạn chưa dùng (giá trị), điểm đã hết hạn chưa dùng (kế toán xem xét ghi thu nhập),
   * bù trừ giữa các cơ sở trong kỳ (cơ sở tích → cơ sở dùng, cùng / khác pháp nhân, đã ghi sổ chưa).
   */
  async liability(u: AuthUser, from: IsoDate, to: IsoDate) {
    if (from > to) throw new BadRequestException('Từ ngày phải trước đến ngày');
    const props = await this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED } }, select: { id: true, shortName: true, name: true }, orderBy: { id: 'asc' } });
    const ids = props.filter((p) => can(u, [Role.ACCOUNTANT, Role.MANAGER], p.id) && hasPerm(u, 'FIN.LOYALTY', p.id)).map((p) => p.id);
    if (!ids.length) throw new ForbiddenException('Cần quyền FIN.LOYALTY');
    const today = todayVN();
    const lots = await this.prisma.loyaltyLot.findMany({ where: { earnPropertyId: { in: ids } }, select: { earnPropertyId: true, remainingPoints: true, pointValue: true, expiresOn: true, earnedOn: true, points: true } });
    const start = new Date(from + 'T00:00:00+07:00');
    const end = new Date(to + 'T23:59:59.999+07:00');
    const reds = await this.prisma.loyaltyRedemption.findMany({ where: { createdAt: { gte: start, lte: end }, OR: [{ redeemPropertyId: { in: ids } }, { lot: { earnPropertyId: { in: ids } } }] }, select: { redeemPropertyId: true, value: true, lot: { select: { earnPropertyId: true } } } });
    const byProp = ids.map((pid) => {
      const mine = lots.filter((l) => l.earnPropertyId === pid);
      const live = mine.filter((l) => !l.expiresOn || fromDbDate(l.expiresOn) >= today);
      const expired = mine.filter((l) => l.expiresOn && fromDbDate(l.expiresOn) < today);
      const inRange = mine.filter((l) => fromDbDate(l.earnedOn) >= from && fromDbDate(l.earnedOn) <= to);
      const p = props.find((x) => x.id === pid)!;
      return {
        propertyId: pid, property: p.shortName ?? p.name,
        outstanding: live.reduce((a, l) => a + l.remainingPoints * l.pointValue, 0n),
        outstandingPoints: live.reduce((a, l) => a + l.remainingPoints, 0n),
        expiredUnused: expired.reduce((a, l) => a + l.remainingPoints * l.pointValue, 0n),
        earnedInPeriod: inRange.reduce((a, l) => a + l.points * l.pointValue, 0n),
        redeemedHere: reds.filter((r) => r.redeemPropertyId === pid).reduce((a, r) => a + r.value, 0n),
        redeemedElsewhere: reds.filter((r) => r.lot.earnPropertyId === pid && r.redeemPropertyId !== pid).reduce((a, r) => a + r.value, 0n),
      };
    });
    const clearings = await this.prisma.loyaltyClearing.findMany({ where: { createdAt: { gte: start, lte: end }, OR: [{ fromPropertyId: { in: ids } }, { toPropertyId: { in: ids } }] }, orderBy: { createdAt: 'desc' }, take: 500 });
    const matrix = new Map<string, { from: string; to: string; crossEntity: boolean; amount: bigint; count: number; unposted: number }>();
    for (const c of clearings) {
      const k = `${c.fromPropertyId}>${c.toPropertyId}`;
      const m = matrix.get(k) ?? { from: c.fromPropertyId, to: c.toPropertyId, crossEntity: c.crossEntity, amount: 0n, count: 0, unposted: 0 };
      m.amount += c.amount;
      m.count++;
      if (!c.postedAt) m.unposted++;
      matrix.set(k, m);
    }
    const cfg = this.config();
    return { from, to, subtitle: `${fmtDate(from)} – ${fmtDate(to)}`, config: { enabled: cfg.enabled, defaultRateBp: cfg.defaultRateBp, pointValue: cfg.pointValue, expiryMonths: cfg.expiryMonths }, properties: byProp, clearings: [...matrix.values()].map((m) => ({ ...m, fromName: props.find((p) => p.id === m.from)?.shortName ?? m.from, toName: props.find((p) => p.id === m.to)?.shortName ?? m.to })) };
  }
}
