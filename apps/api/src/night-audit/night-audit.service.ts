import { OccupancyIntegrityService } from '../integrity/integrity.service';
import { ExceptionScannerService } from './exception-scanner.service';
import { JobQueueService } from '../jobs/job-queue.service';
import { ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import { routeFolioTx } from '../folio/routing';
import { depositLedgerNightTx } from '../accounting/deposit-ledger';
import { HousekeepingStatus, NightAuditStatus, Prisma, ReservationStatus, RoomKind, RoomNightKind } from '@lc/db';
import { addDays, buildJournal, type DepartmentCode, fromDbDate, journalToMisaCsv, toDbDate } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { lockPropertyExclusive } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { PrismaService, Tx, isUniqueViolation } from '../prisma/prisma.service';
import { InventoryService } from '../reservations/inventory.service';
import { chargeFee, quoteFee } from '../reservations/cancel-fee';
import { postNightAuditTx } from '../accounting/accounting.service';
import { LedgerService } from '../accounting/ledger.service';
import { postEventChargesTx } from '../mice/posting';
import { attritionNightTx } from '../mice/attrition';
import { createEntitlementsTx, expireEntitlementsTx } from '../rates/package-entitlements';
import { voucherNightTx } from '../vouchers/breakage';
import { SELLABLE_ROOM, SOLD_NIGHT } from '../common/sellable';

const SHORT: Record<string, string> = { LE_BOUTIQUE: 'BTQ', LE_GARDEN: 'GDN', LE_LODGE: 'LDG', LE_JARDIN: 'JRD', LE_HARMONY: 'HMN' };
const pct = (num: bigint, den: bigint) => (den === 0n ? 0 : Number((num * 10000n) / den) / 100);
const div = (num: bigint, den: bigint) => (den === 0n ? 0n : num / den);

export interface AuditIssues {
  businessDate: string;
  pendingArrivals: { id: string; code: string; guest: string }[];
  pendingDepartures: { id: string; code: string; guest: string; checkOut: string }[];
  /** Cảnh báo không chặn chốt ngày: người chạy Night Audit xem và tự quyết */
  warnings: AuditWarning[];
}

export interface AuditWarning {
  kind: 'ZERO_RATE' | 'OPEN_FNB' | 'OPEN_SPA' | 'DUE_OUT_BALANCE' | 'OCCUPIED_BLOCKED' | 'ARRIVAL_NOT_READY' | 'TENTATIVE_ARRIVAL';
  title: string;
  items: { id: string; ref: string; text: string; href?: string }[];
}

/**
 * Night Audit 5 bước, chạy trong MỘT transaction với khoá độc quyền trên dòng cơ sở:
 *  1. Kiểm tra: khách đến chưa nhận phòng (đánh NO_SHOW nếu được phép), khách đi chưa trả phòng (chặn).
 *  2. Ghi tiền phòng đêm nay cho mọi phòng đang có khách (chống ghi trùng bằng source_key).
 *  3. Chốt sổ: gắn night_audit_id cho mọi dòng folio và thanh toán đến hết ngày; từ đây chỉ điều chỉnh bằng dòng mới.
 *  4. Lập thống kê (công suất, ADR, RevPAR, doanh thu theo USALI) và bút toán tổng hợp TT99 cho MISA.
 *  5. Chuyển ngày kinh doanh sang ngày kế tiếp.
 * Lỗi ở bất kỳ bước nào thì toàn bộ huỷ, ngày kinh doanh giữ nguyên.
 */
@Injectable()
export class NightAuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly folio: FolioService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly jobs?: JobQueueService,
    @Optional() private readonly exceptions?: ExceptionScannerService,
    @Optional() private readonly integrity?: OccupancyIntegrityService,
  ) {}
  private readonly log = new Logger('NightAudit');

  onModuleInit() {
    // Phase 52: Night Audit chạy được qua hàng đợi việc nặng (POST ... { async: true })
    this.jobs?.register('night-audit.run', (d) => this.run(d.propertyId as string, { markNoShows: d.markNoShows as boolean }, d.actor as string | undefined));
  }

  private async issues(tx: Tx | PrismaService, propertyId: string, bd: Date): Promise<AuditIssues> {
    const [arr, dep] = await Promise.all([
      tx.reservation.findMany({ where: { propertyId, status: ReservationStatus.CONFIRMED, checkIn: { lte: bd } }, include: { guest: true }, orderBy: { code: 'asc' } }),
      tx.reservation.findMany({ where: { propertyId, status: ReservationStatus.CHECKED_IN, checkOut: { lte: bd } }, include: { guest: true }, orderBy: { code: 'asc' } }),
    ]);
    return {
      businessDate: fromDbDate(bd),
      pendingArrivals: arr.map((r) => ({ id: r.id, code: r.code, guest: r.guest.fullName })),
      pendingDepartures: dep.map((r) => ({ id: r.id, code: r.code, guest: r.guest.fullName, checkOut: fromDbDate(r.checkOut) })),
      warnings: await this.warnings(tx, propertyId, bd),
    };
  }

  /** Kiểm tra trước Night Audit (theo Smile PMS): những việc nên xử lý trước khi chốt ngày nhưng không bắt buộc. */
  private async warnings(tx: Tx | PrismaService, propertyId: string, bd: Date): Promise<AuditWarning[]> {
    const end = new Date(bd.getTime() + 864e5);
    const tomorrow = toDbDate(addDays(fromDbDate(bd), 1));
    const vnd = (v: bigint) => Number(v).toLocaleString('vi-VN') + ' ₫';
    const [zero, fnb, spa, dueOut, blocked, arrivals, tentative] = await Promise.all([
      tx.reservationRoom.findMany({
        where: { ratePerNight: 0n, reservation: { propertyId, status: ReservationStatus.CHECKED_IN }, nights: { some: { night: bd } } },
        select: { room: { select: { number: true } }, reservation: { select: { id: true, code: true } } },
      }),
      tx.fnbCheck.findMany({ where: { propertyId, status: 'OPEN' }, select: { id: true, number: true, guestName: true, outlet: { select: { name: true } }, table: { select: { name: true } } }, orderBy: { number: 'asc' } }),
      tx.spaAppointment.findMany({
        where: { propertyId, startsAt: { lt: end }, status: { in: ['BOOKED', 'CHECKED_IN', 'IN_PROGRESS'] } },
        select: { id: true, guestName: true, startsAt: true, status: true, service: { select: { name: true } } },
        orderBy: { startsAt: 'asc' },
      }),
      tx.reservation.findMany({ where: { propertyId, status: ReservationStatus.CHECKED_IN, checkOut: tomorrow }, select: { id: true, code: true, guest: { select: { fullName: true } }, folios: { where: { status: 'OPEN' }, select: { id: true } } } }),
      tx.roomNight.findMany({
        where: { night: bd, room: { propertyId, hkStatus: { in: [HousekeepingStatus.OUT_OF_ORDER, HousekeepingStatus.OUT_OF_SERVICE] } }, reservationRoom: { reservation: { status: ReservationStatus.CHECKED_IN } } },
        select: { room: { select: { number: true, hkStatus: true } }, reservationRoom: { select: { reservation: { select: { id: true, code: true } } } } },
      }),
      tx.reservationRoom.findMany({
        where: { reservation: { propertyId, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.TENTATIVE] }, checkIn: tomorrow }, room: { hkStatus: { in: [HousekeepingStatus.DIRTY, HousekeepingStatus.CLEANING, HousekeepingStatus.OUT_OF_SERVICE, HousekeepingStatus.OUT_OF_ORDER] } } },
        select: { room: { select: { number: true, hkStatus: true } }, reservation: { select: { id: true, code: true } } },
      }),
      // đặt phòng chờ xác nhận đến ngày mai trở về trước, hoặc đã quá hạn giữ chỗ: nhắc lễ tân xác nhận hoặc huỷ (không tự huỷ)
      tx.reservation.findMany({ where: { propertyId, status: ReservationStatus.TENTATIVE, holdExpiresAt: null, OR: [{ checkIn: { lte: tomorrow } }, { optionUntil: { lt: new Date() } }] }, select: { id: true, code: true, checkIn: true, optionUntil: true, tentativeReason: true, guest: { select: { fullName: true } } }, orderBy: [{ checkIn: 'asc' }, { code: 'asc' }] }),
    ]);
    const balances: { id: string; ref: string; text: string; href: string }[] = [];
    for (const r of dueOut) {
      let bal = 0n;
      for (const f of r.folios) bal += await this.folio.balanceTx(tx as Tx, f.id);
      if (bal > 0n) balances.push({ id: r.id, ref: r.code, text: `${r.guest.fullName}: còn nợ ${vnd(bal)}`, href: `/reservations/${r.id}` });
    }
    const HK_VI: Record<string, string> = { DIRTY: 'bẩn', CLEANING: 'đang dọn', OUT_OF_SERVICE: 'tạm ngừng', OUT_OF_ORDER: 'hỏng' };
    const hhmm = (d: Date) => new Date(d.getTime() + 7 * 36e5).toISOString().slice(11, 16);
    const all: AuditWarning[] = [
      { kind: 'ZERO_RATE', title: 'Phòng có khách nhưng giá đêm bằng 0', items: zero.map((x) => ({ id: x.reservation.id, ref: x.reservation.code, text: `Phòng ${x.room.number}`, href: `/reservations/${x.reservation.id}` })) },
      { kind: 'OPEN_FNB', title: 'Order nhà hàng chưa thanh toán', items: fnb.map((c) => ({ id: c.id, ref: c.number, text: [c.outlet.name, c.table?.name, c.guestName].filter(Boolean).join(', '), href: '/fnb' })) },
      { kind: 'OPEN_SPA', title: 'Lịch spa trong ngày chưa hoàn tất', items: spa.map((a) => ({ id: a.id, ref: hhmm(a.startsAt), text: `${a.guestName}: ${a.service.name}`, href: '/spa' })) },
      { kind: 'DUE_OUT_BALANCE', title: 'Khách trả phòng ngày mai còn nợ', items: balances },
      { kind: 'OCCUPIED_BLOCKED', title: 'Phòng có khách đang ở nhưng báo hỏng hoặc tạm ngừng', items: blocked.map((n) => ({ id: n.reservationRoom!.reservation.id, ref: n.reservationRoom!.reservation.code, text: `Phòng ${n.room.number} (${HK_VI[n.room.hkStatus] ?? n.room.hkStatus})`, href: `/reservations/${n.reservationRoom!.reservation.id}` })) },
      {
        kind: 'TENTATIVE_ARRIVAL', title: 'Đặt phòng chờ xác nhận đến sắp tới hoặc đã quá hạn giữ chỗ: xác nhận hoặc huỷ',
        items: tentative.map((x) => {
          const overdue = !!x.optionUntil && x.optionUntil < new Date();
          const late = x.checkIn <= bd;
          const tag = late ? 'đến hôm nay, chưa nhận phòng được' : fromDbDate(x.checkIn) === fromDbDate(tomorrow) ? 'đến ngày mai' : 'quá hạn giữ chỗ';
          return { id: x.id, ref: x.code, text: `${x.guest.fullName} (${tag}${overdue && tag !== 'quá hạn giữ chỗ' ? ', quá hạn giữ chỗ' : ''})${x.tentativeReason ? `: ${x.tentativeReason}` : ''}`, href: `/reservations/${x.id}` };
        }),
      },
      { kind: 'ARRIVAL_NOT_READY', title: 'Phòng cho khách đến ngày mai chưa sạch', items: arrivals.map((x) => ({ id: x.reservation.id, ref: x.reservation.code, text: `Phòng ${x.room.number} (${HK_VI[x.room.hkStatus] ?? x.room.hkStatus})`, href: `/reservations/${x.reservation.id}` })) },
    ];
    return all.filter((w) => w.items.length > 0);
  }

  async preview(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!p) throw new NotFoundException('Không có cơ sở ' + propertyId);
    const i = await this.issues(this.prisma, propertyId, p.businessDate);
    return { ...i, ready: i.pendingArrivals.length === 0 && i.pendingDepartures.length === 0, warningCount: i.warnings.reduce((n, w) => n + w.items.length, 0) };
  }

  /**
   * Chạy Night Audit. Chống chạy trùng ba lớp:
   * 1. Khoá Redis lock:night-audit:<cơ sở>:<ngày kinh doanh>: lần bấm thứ hai trả 409 ngay, không phải chờ khoá CSDL.
   * 2. Khoá độc quyền dòng cơ sở trong transaction + night_audits UNIQUE(property_id, business_date).
   * 3. Cả quy trình là MỘT transaction: đứt giữa chừng thì không có gì được ghi, chạy lại từ đầu an toàn;
   *    tiền phòng mỗi đêm có source_key UNIQUE "ROOM:<dòng phòng>:<ngày>" nên không bao giờ ghi hai lần.
   * Redis lỗi thì bỏ qua lớp 1 (lớp 2, 3 vẫn đủ an toàn).
   */
  async run(propertyId: string, opts: { markNoShows?: boolean }, actor?: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở ' + propertyId);
    let release: (() => Promise<void>) | null = null;
    try {
      release = this.redis ? await this.redis.tryLock(`night-audit:${propertyId}:${fromDbDate(p.businessDate)}`, 180_000) : null;
      if (this.redis && !release) throw new ConflictException('Night Audit của cơ sở này đang chạy, chờ xong rồi tải lại trang');
    } catch (e) {
      if (e instanceof ConflictException) throw e;
      this.log.warn(`Không lấy được khoá Redis, chạy tiếp với khoá CSDL: ${String(e)}`);
    }
    try {
      const done = await this.prisma.$transaction((tx) => this.runTx(tx, propertyId, opts, actor), { maxWait: 20_000, timeout: 120_000 });
      // Phase 67: quét ngoại lệ kiểm soát ngay sau khi Night Audit commit; lỗi quét không làm hỏng Night Audit
      const exceptions = await this.exceptions?.scan(done.id).catch((e) => {
        this.log.error(`Quét ngoại lệ sau Night Audit lỗi: ${String(e)}`);
        return null;
      });
      // Phase 123: đối chiếu phòng trống / huỷ / không đến với thẻ chưa thu hồi, điện nước phòng, buồng phòng; lỗi không làm hỏng Night Audit
      const integrity = await this.integrity?.nightly(propertyId, fromDbDate(done.businessDate)).catch((e) => {
        this.log.error(`Đối chiếu phòng sau Night Audit lỗi: ${String(e)}`);
        return null;
      });
      return { ...done, exceptions: exceptions ?? null, integrity: integrity ?? null };
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Ngày kinh doanh này đã được Night Audit');
      throw e;
    } finally {
      await release?.().catch(() => undefined);
    }
  }

  private async runTx(tx: Tx, propertyId: string, opts: { markNoShows?: boolean }, actor?: string) {
    const prop = await lockPropertyExclusive(tx, propertyId);
    const bd = prop.businessDate;
    const bdIso = fromDbDate(bd);
    const na = await tx.nightAudit.create({ data: { propertyId, businessDate: bd, status: NightAuditStatus.RUNNING, step: 0, startedBy: actor } });

    // ---- Bước 1: kiểm tra trước khi chốt
    const iss = await this.issues(tx, propertyId, bd);
    if (iss.pendingDepartures.length) throw new ConflictException({ message: 'Còn khách đến hạn trả phòng chưa làm thủ tục', ...iss });
    if (iss.pendingArrivals.length && !opts.markNoShows) throw new ConflictException({ message: 'Còn khách đến chưa nhận phòng. Nhận phòng hoặc chạy lại với markNoShows=true', ...iss });
    const noShows: string[] = [];
    for (const a of iss.pendingArrivals) {
      const res = await tx.reservation.findUniqueOrThrow({ where: { id: a.id }, include: { rooms: true } });
      await this.inventory.lockRooms(tx, res.rooms.map((r) => r.roomId));
      await this.inventory.release(tx, res.rooms.map((r) => r.id));
      // Đặt phòng có tiền cọc (bảo đảm) thì thu phí không đến theo chính sách; không cọc thì không thu
      const guaranteed = await tx.payment.count({ where: { isDeposit: true, folio: { reservationId: a.id } } });
      const fee = guaranteed ? await chargeFee(tx, this.folio, { reservationId: a.id, code: res.code, property: prop, kind: 'NO_SHOW', feeAmount: (await quoteFee(tx, a.id, 'NO_SHOW', bdIso)).amount.toString(), actor: actor ?? 'night-audit' }) : null;
      await tx.reservation.update({ where: { id: a.id }, data: { status: ReservationStatus.NO_SHOW } });
      await this.audit.log(tx, { actor, propertyId, action: 'reservation.no_show', entity: 'reservation', entityId: a.id, before: { status: 'CONFIRMED' }, after: { status: 'NO_SHOW', nightAuditId: na.id, ...(fee ? { fee: fee.charged.toString(), policy: fee.policy } : {}) } });
      noShows.push(a.code);
    }

    // ---- Bước 2: ghi tiền phòng đêm nay
    const inHouse = await tx.reservation.findMany({
      where: { propertyId, status: ReservationStatus.CHECKED_IN, checkIn: { lte: bd }, checkOut: { gt: bd } },
      include: { rooms: { include: { room: true, nightRates: { where: { night: bd } } } }, folios: { orderBy: { createdAt: 'asc' }, take: 1 }, guest: { select: { fullName: true } }, ratePlan: { include: { packages: true } } },
      orderBy: { code: 'asc' },
    });
    let roomChargesPosted = 0;
    let entitlementsCreated = 0;
    for (const r of inHouse) {
      const folio = r.folios[0] ?? (await tx.folio.create({ data: { propertyId, reservationId: r.id, label: 'Khách' } }));
      const night = `${bdIso.slice(8, 10)}/${bdIso.slice(5, 7)}`;
      // Gói dịch vụ trong giá (ăn sáng, spa, đưa đón…): tách khỏi tiền phòng, ghi vào bộ phận của gói (VAT, phí phục vụ
      // theo bộ phận đó), tính theo số khách. Gói "mỗi kỳ ở" (perStay, vd đưa đón) chỉ ghi ở đêm đầu.
      const firstNight = fromDbDate(r.checkIn) === bdIso;
      const pkgs = (r.ratePlan?.packages ?? []).filter((p) => !p.perStay || firstNight).map((p) => ({ ...p, amount: p.adultAmount * BigInt(r.adults) + p.childAmount * BigInt(r.children) })).filter((p) => p.amount > 0n);
      let pkgLeft = pkgs.reduce((a, p) => a + p.amount, 0n);
      let pkgTaken = 0n;
      for (const rr of r.rooms) {
        const sourceKey = `ROOM:${rr.id}:${bdIso}`;
        if (await tx.folioLine.findUnique({ where: { sourceKey } })) continue;
        const rate = rr.nightRates[0]?.rate ?? rr.ratePerNight;
        if (rate <= 0n) continue; // phòng miễn phí (complimentary)
        // Phần gói trừ dần vào tiền phòng các phòng của đặt phòng (không vượt tiền phòng)
        const take = pkgLeft < rate ? pkgLeft : rate;
        pkgLeft -= take;
        pkgTaken += take;
        // Phòng đoàn chọn chuyển tiền phòng: ghi vào folio tổng của sự kiện
        const to = await routeFolioTx(tx, r.id, 'ROOM', folio.id);
        if (rate - take > 0n) await this.folio.chargeTx(tx, { folioId: to.folioId, property: prop, department: 'ROOM', gross: rate - take, description: `${to.routed ? `${r.guest.fullName}: ` : ''}Tiền phòng ${rr.room.number} đêm ${night}${r.ratePlan ? ` (${r.ratePlan.code})` : ''}`, sourceKey, actor: actor ?? 'night-audit' });
        roomChargesPosted++;
      }
      // Ghi các dòng gói theo đúng số đã trừ khỏi tiền phòng (dòng cuối nhận phần lẻ)
      if (pkgTaken > 0n) {
        const total = pkgs.reduce((a, p) => a + p.amount, 0n);
        let rest = pkgTaken;
        for (const [i, p] of pkgs.entries()) {
          const amt = i === pkgs.length - 1 ? rest : (p.amount * pkgTaken) / total;
          rest -= amt;
          const sourceKey = `PKG:${r.id}:${p.id}:${bdIso}`;
          if (amt <= 0n || (await tx.folioLine.findUnique({ where: { sourceKey } }))) continue;
          const to = await routeFolioTx(tx, r.id, 'ROOM', folio.id);
          const line = await this.folio.chargeTx(tx, { folioId: to.folioId, property: prop, department: p.department as DepartmentCode, gross: amt, description: `${to.routed ? `${r.guest.fullName}: ` : ''}${p.name} (gói ${r.ratePlan!.code}) đêm ${night}`, sourceKey, actor: actor ?? 'night-audit' });
          // Phase 143: thành phần do cơ sở anh em cung cấp sinh lượt quyền dùng (doanh thu chuyển khi cơ sở đó phục vụ)
          if (p.deliveryPropertyId && p.deliveryPropertyId !== propertyId) entitlementsCreated += await createEntitlementsTx(tx, { line, pkg: p, reservationId: r.id, checkOut: fromDbDate(r.checkOut), sellingPropertyId: propertyId });
        }
      }
      // Phụ thu giường phụ mỗi đêm
      for (const rr of r.rooms) {
        if (rr.extraBeds <= 0 || rr.extraBedRate <= 0n) continue;
        const sourceKey = `XBED:${rr.id}:${bdIso}`;
        if (await tx.folioLine.findUnique({ where: { sourceKey } })) continue;
        const to = await routeFolioTx(tx, r.id, 'EXTRA_BED', folio.id);
        await this.folio.chargeTx(tx, { folioId: to.folioId, property: prop, department: 'EXTRA_BED', gross: rr.extraBedRate * BigInt(rr.extraBeds), description: `${to.routed ? `${r.guest.fullName}: ` : ''}Giường phụ x${rr.extraBeds} phòng ${rr.room.number} đêm ${bdIso.slice(8, 10)}/${bdIso.slice(5, 7)}`, sourceKey, actor: actor ?? 'night-audit' });
      }
    }

    // Doanh thu tiệc, sự kiện (BEO) của các buổi hôm nay chưa ghi: vào folio tổng của sự kiện đã chốt
    const events = await postEventChargesTx(tx, this.folio, prop, actor ?? 'night-audit');
    // Phase 153: soát hụt phòng / ăn uống của đoàn ở các mốc đến hạn, ghi phí vào folio tổng trước khi nhả khối phòng
    const attrition = await attritionNightTx(tx, this.folio, this.audit, prop, actor ?? 'night-audit');
    // Phase 143: lượt gói liên cơ sở quá hạn chưa dùng: hết hạn, doanh thu ở lại cơ sở bán
    const entitlementsExpired = await expireEntitlementsTx(tx, propertyId, bdIso);

    // Phòng có khách qua đêm nay cần dọn vào sáng mai (kể cả phòng con của villa nguyên căn).
    const stayRooms = await tx.roomNight.findMany({ where: { propertyId, night: bd, reservationRoom: { reservation: { status: ReservationStatus.CHECKED_IN } } }, select: { roomId: true } });
    const markedDirty = (await tx.room.updateMany({ where: { id: { in: stayRooms.map((r) => r.roomId) }, hkStatus: { in: [HousekeepingStatus.CLEAN, HousekeepingStatus.INSPECTED] } }, data: { hkStatus: HousekeepingStatus.DIRTY } })).count;

    // ---- Bước 3: chốt sổ mọi phát sinh đến hết ngày
    const lockedLines = await tx.folioLine.updateMany({ where: { propertyId, businessDate: { lte: bd }, nightAuditId: null }, data: { nightAuditId: na.id } });
    const lockedPayments = await tx.payment.updateMany({ where: { propertyId, businessDate: { lte: bd }, nightAuditId: null }, data: { nightAuditId: na.id } });

    // ---- Bước 4: thống kê và bút toán tổng hợp
    const lines = await tx.folioLine.findMany({ where: { nightAuditId: na.id }, select: { usaliDept: true, revenueAccount: true, net: true, serviceCharge: true, vat: true, gross: true, excise: true, levy: true, taxRuleId: true, sourceKey: true } });
    // Phase 111: tài khoản phí phục vụ / VAT / TTĐB / phí thu hộ theo quy tắc thuế của từng dòng
    const ruleIds = [...new Set(lines.map((l) => l.taxRuleId).filter((x): x is string => !!x))];
    const ruleAccts = new Map((ruleIds.length ? await tx.chargeTaxRule.findMany({ where: { id: { in: ruleIds } }, select: { id: true, scAccount: true, vatAccount: true, exciseAccount: true, levyAccount: true } }) : []).map((r) => [r.id, { serviceCharge: r.scAccount, vat: r.vatAccount, excise: r.exciseAccount, levy: r.levyAccount }]));
    const payments = await tx.payment.findMany({ where: { nightAuditId: na.id }, select: { method: true, amount: true, agentId: true } });

    // Không tính loại phòng Nội bộ (isSellable = false) và đặt phòng Nội bộ / Khách mời vào công suất.
    const roomsAvailable = BigInt(await tx.room.count({ where: { propertyId, ...SELLABLE_ROOM } }));
    // Phòng có khách đêm nay: đêm OCCUPIED/VIRTUAL_BLOCK của đặt phòng đang ở, không đếm phòng cha nguyên căn (đã đếm qua phòng con).
    const roomsOccupied = BigInt(
      await tx.roomNight.count({ where: { propertyId, night: bd, room: SOLD_NIGHT.room, reservationRoom: { reservation: { status: ReservationStatus.CHECKED_IN, houseUse: false } } } }),
    );
    // Tách rõ các loại phòng không tạo doanh thu để ADR / RevPAR không bị kéo sai:
    //  - phòng hỏng (OOO) đêm nay: trừ khỏi phòng sẵn bán khi tính RevPAR (giống Báo cáo nhanh);
    //  - phòng Nội bộ: đặt phòng Nội bộ đang ở + phòng thuộc loại không mở bán đang có khách (không vào công suất);
    //  - phòng miễn phí (giá 0đ) trong phòng bán: vào công suất nhưng không vào mẫu số ADR.
    const outOfOrderRooms = BigInt(await tx.roomNight.count({ where: { propertyId, night: bd, kind: RoomNightKind.OUT_OF_ORDER, room: SOLD_NIGHT.room } }));
    const houseUseRooms = BigInt(
      await tx.roomNight.count({
        where: { propertyId, night: bd, room: { kind: { not: RoomKind.WHOLE_VILLA } }, reservationRoom: { reservation: { status: ReservationStatus.CHECKED_IN } }, OR: [{ reservationRoom: { reservation: { houseUse: true } } }, { room: { roomType: { isSellable: false } } }] },
      }),
    );
    const compRooms = BigInt(
      await tx.roomNight.count({ where: { propertyId, night: bd, room: SOLD_NIGHT.room, reservationRoom: { ratePerNight: 0n, reservation: { status: ReservationStatus.CHECKED_IN, houseUse: false } } } }),
    );
    const paidOccupiedRooms = roomsOccupied - compRooms;
    const sellableTonight = roomsAvailable - outOfOrderRooms;
    const byDept: Record<string, { net: bigint; serviceCharge: bigint; vat: bigint; gross: bigint }> = {};
    for (const l of lines) {
      const d = (byDept[l.usaliDept] ??= { net: 0n, serviceCharge: 0n, vat: 0n, gross: 0n });
      d.net += l.net; d.serviceCharge += l.serviceCharge; d.vat += l.vat; d.gross += l.gross;
    }
    const byMethod: Record<string, bigint> = {};
    for (const p of payments) byMethod[p.method] = (byMethod[p.method] ?? 0n) + p.amount;
    // ADR/RevPAR chỉ tính tiền phòng đêm nay do Night Audit ghi, không lẫn phụ thu hay điều chỉnh ngày cũ.
    const roomRevenue = lines.filter((l) => l.sourceKey?.startsWith('ROOM:')).reduce((a, l) => a + l.net, 0n);
    const summary = {
      businessDate: bdIso,
      noShows,
      roomChargesPosted,
      entitlementsCreated,
      entitlementsExpired,
      attrition,
      eventChargesPosted: events.lines,
      eventRevenue: events.gross,
      roomsMarkedDirty: markedDirty,
      lockedLines: lockedLines.count,
      lockedPayments: lockedPayments.count,
      roomsAvailable,
      outOfOrderRooms,
      houseUseRooms,
      roomsOccupied,
      compRooms,
      paidOccupiedRooms,
      occupancyPct: pct(roomsOccupied, sellableTonight),
      roomRevenueTonight: roomRevenue,
      // ADR = doanh thu phòng / phòng bán có thu tiền; RevPAR = doanh thu phòng / phòng sẵn bán (trừ phòng hỏng)
      adr: div(roomRevenue, paidOccupiedRooms),
      revpar: div(roomRevenue, sellableTonight),
      revenueByUsali: byDept,
      paymentsByMethod: byMethod,
      totals: {
        net: lines.reduce((a, l) => a + l.net, 0n),
        serviceCharge: lines.reduce((a, l) => a + l.serviceCharge, 0n),
        vat: lines.reduce((a, l) => a + l.vat, 0n),
        excise: lines.reduce((a, l) => a + l.excise, 0n),
        levy: lines.reduce((a, l) => a + l.levy, 0n),
        gross: lines.reduce((a, l) => a + l.gross, 0n),
        paid: payments.reduce((a, p) => a + p.amount, 0n),
      },
    };
    const voucherNo = `NA-${SHORT[propertyId] ?? propertyId}-${bdIso.replace(/-/g, '')}`;
    const journal = buildJournal(lines.map((l) => ({ ...l, accounts: l.taxRuleId ? ruleAccts.get(l.taxRuleId) : null })), payments);
    if (journal.length) {
      await tx.journalLine.createMany({
        data: journal.map((j, i) => ({ nightAuditId: na.id, propertyId, businessDate: bd, voucherNo, lineNo: i + 1, description: j.description, debitAccount: j.debitAccount, creditAccount: j.creditAccount, amount: j.amount, usaliDept: j.usaliDept })),
      });
    }
    // Ghi sổ cái pháp lý (TT99) trong cùng transaction: kỳ đã khoá thì Night Audit không chạy được
    await postNightAuditTx(this.ledger, tx, { id: na.id, propertyId, businessDate: bdIso, actor }, journal, payments);
    // Phase 150: chuyển 3387 của phiếu dùng ở cơ sở khác về cơ sở bán; phiếu hết hạn còn dư ghi nhận vào thu nhập
    const vouchers = await voucherNightTx(this.ledger, this.audit, tx, { propertyId, businessDate: bdIso, nightAuditId: na.id, actor });
    // Bản sửa 5 sau đánh giá kiến trúc: chụp sổ cọc, kết chuyển cọc còn giữ sang TK 131 đối tượng DEPOSIT
    const deposits = await depositLedgerNightTx(this.ledger, tx, { propertyId, businessDate: bdIso, nightAuditId: na.id, actor });

    // ---- Bước 5: chuyển ngày kinh doanh
    const next = addDays(bdIso, 1);
    await tx.property.update({ where: { id: propertyId }, data: { businessDate: toDbDate(next) } });
    const json = JSON.parse(JSON.stringify({ ...summary, vouchers, deposits })) as Prisma.InputJsonValue; // BigInt → chuỗi
    const done = await tx.nightAudit.update({ where: { id: na.id }, data: { status: NightAuditStatus.COMPLETED, step: 5, completedAt: new Date(), summary: json } });
    await this.audit.log(tx, { actor, propertyId, action: 'night_audit.complete', entity: 'night_audit', entityId: na.id, before: { businessDate: bdIso }, after: { businessDate: next, voucherNo, journalLines: journal.length, warnings: iss.warnings.map((w) => ({ kind: w.kind, count: w.items.length, refs: w.items.map((x) => x.ref) })) } });
    return { ...done, voucherNo, nextBusinessDate: next, journal };
  }

  async get(id: string) {
    const na = await this.prisma.nightAudit.findUnique({ where: { id }, include: { journal: { orderBy: { lineNo: 'asc' } } } });
    if (!na) throw new NotFoundException('Không có Night Audit');
    return na;
  }

  list(propertyId: string) {
    return this.prisma.nightAudit.findMany({ where: { propertyId }, orderBy: { businessDate: 'desc' }, take: 60 });
  }

  async misaCsv(id: string) {
    const na = await this.get(id);
    return {
      filename: `MISA_${na.propertyId}_${fromDbDate(na.businessDate)}.csv`,
      body: journalToMisaCsv(na.journal.map((j) => ({ ...j, businessDate: fromDbDate(j.businessDate) }))),
    };
  }
}
