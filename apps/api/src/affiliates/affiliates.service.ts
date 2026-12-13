import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AffiliateCommissionStatus, FolioStatus, Prisma, VoucherType } from '@lc/db';
import {
  addDays, AFFILIATE_COMMISSION_STATUS_LABEL, AFFILIATE_KIND_LABEL, affiliateCommissionAmount, COMMISSION_GATE_LABEL, commissionGate, fromDbDate, maskTaxCode,
  normalizeReferralCode, PIT_REASON_LABEL, pitConfig, pitWithholding, splitPaymentRisk, toDbDate, type AffiliateCommissionStatus as Status, type AffiliateKind, type PitReason,
} from '@lc/shared';
import { LedgerService } from '../accounting/ledger.service';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { PrismaService } from '../prisma/prisma.service';
import type { AffiliateDto, AffiliatePayoutDto, AffiliateUpdateDto } from './dto';

/** Đối tượng công nợ của cộng tác viên trên sổ cái (TK 331) */
export const AFFILIATE_PARTNER = 'AFFILIATE';

const code409 = (code: string, message: string) => new ConflictException({ statusCode: 409, code, message });

/**
 * Phase 134: cộng tác viên giới thiệu khách.
 * Đặt phòng có mã giới thiệu → hoa hồng PENDING_ACCRUAL (common/affiliate-attach.ts). Đối chiếu (mỗi giờ hoặc bấm tay):
 * khách đã trả phòng, mọi folio đóng, phần công nợ đã thu đủ → ELIGIBLE_FOR_PAYOUT, chốt số theo doanh thu phòng net,
 * ghi Nợ 6417 / Có 331 (đối tượng AFFILIATE); đặt phòng huỷ / không đến → VOID.
 * Chi: Nợ 331 / Có 3335 (thuế TNCN khấu trừ) / Có 1121; mỗi lần chi một dòng sổ khấu trừ (pit_withholdings).
 */
@Injectable()
export class AffiliatesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Affiliates');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.AFFILIATE_EVALUATE_INTERVAL_MS ?? 60 * 60_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.evaluateAll().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private view(a: { id: string; code: string; name: string; kind: string; propertyId: string | null; commissionBp: number; taxCode: string | null; isResident: boolean; isEmployee: boolean; contact: string | null; isActive: boolean; createdAt: Date }) {
    return { ...a, taxCode: maskTaxCode(a.taxCode), hasTaxCode: !!a.taxCode, kindLabel: AFFILIATE_KIND_LABEL[a.kind as AffiliateKind] ?? a.kind };
  }

  private assertManage(u: AuthUser, propertyId: string | null) {
    if (!hasPerm(u, 'SM.AFFILIATE', propertyId)) throw new ForbiddenException('Cần quyền SM.AFFILIATE (cộng tác viên giới thiệu)');
  }

  /** Cộng tác viên dùng được ở cơ sở (riêng cơ sở đó hoặc toàn chuỗi), kèm số hoa hồng theo trạng thái */
  async list(u: AuthUser, propertyId?: string) {
    if (!hasPerm(u, 'SM.AFFILIATE', propertyId ?? null) && !hasPerm(u, 'SM.COMMISSION', propertyId ?? null)) throw new ForbiddenException('Cần quyền SM.AFFILIATE hoặc SM.COMMISSION');
    const rows = await this.prisma.affiliate.findMany({ where: propertyId ? { OR: [{ propertyId: null }, { propertyId }] } : undefined, orderBy: [{ isActive: 'desc' }, { code: 'asc' }], take: 500 });
    const sums = await this.prisma.affiliateCommission.groupBy({ by: ['affiliateId', 'status'], where: { affiliateId: { in: rows.map((r) => r.id) }, ...(propertyId ? { propertyId } : {}) }, _count: true, _sum: { amount: true, estimate: true } });
    return rows.map((a) => {
      const mine = sums.filter((s) => s.affiliateId === a.id);
      const by = (st: Status) => mine.find((s) => s.status === st);
      return {
        ...this.view(a),
        pending: { count: by('PENDING_ACCRUAL')?._count ?? 0, estimate: by('PENDING_ACCRUAL')?._sum.estimate ?? 0n },
        eligible: { count: by('ELIGIBLE_FOR_PAYOUT')?._count ?? 0, amount: by('ELIGIBLE_FOR_PAYOUT')?._sum.amount ?? 0n },
        paid: { count: by('PAID')?._count ?? 0, amount: by('PAID')?._sum.amount ?? 0n },
      };
    });
  }

  async create(dto: AffiliateDto, u: AuthUser) {
    const pid = dto.propertyId?.trim() || null;
    this.assertManage(u, pid);
    const code = normalizeReferralCode(dto.code);
    if (!code) throw new BadRequestException('Mã giới thiệu 3–30 ký tự: chữ, số, gạch');
    if (pid && !(await this.prisma.property.findUnique({ where: { id: pid }, select: { id: true } }))) throw new BadRequestException('Không có cơ sở này');
    if (await this.prisma.affiliate.findUnique({ where: { code } })) throw new ConflictException(`Mã giới thiệu ${code} đã dùng`);
    const a = await this.prisma.$transaction(async (tx) => {
      const row = await tx.affiliate.create({
        data: { code, name: dto.name.trim(), kind: dto.kind, propertyId: pid, commissionBp: dto.commissionBp, taxCode: dto.taxCode?.trim() || null, isResident: dto.isResident ?? true, isEmployee: dto.isEmployee ?? false, contact: dto.contact?.trim() || null, isActive: dto.isActive ?? true, createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: pid ?? undefined, action: 'affiliate.create', entity: 'affiliate', entityId: row.id, after: { code, kind: row.kind, bp: row.commissionBp, resident: row.isResident, employee: row.isEmployee } });
      return row;
    });
    return this.view(a);
  }

  async update(id: string, dto: AffiliateUpdateDto, u: AuthUser) {
    const a = await this.prisma.affiliate.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không có cộng tác viên');
    this.assertManage(u, a.propertyId);
    const out = await this.prisma.$transaction(async (tx) => {
      const row = await tx.affiliate.update({
        where: { id },
        data: {
          name: dto.name?.trim(), commissionBp: dto.commissionBp, taxCode: dto.taxCode === undefined ? undefined : dto.taxCode?.trim() || null, isResident: dto.isResident, isEmployee: dto.isEmployee,
          contact: dto.contact === undefined ? undefined : dto.contact?.trim() || null, isActive: dto.isActive,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId ?? undefined, action: 'affiliate.update', entity: 'affiliate', entityId: id, before: { bp: a.commissionBp, resident: a.isResident, employee: a.isEmployee, active: a.isActive, taxCode: !!a.taxCode }, after: { bp: row.commissionBp, resident: row.isResident, employee: row.isEmployee, active: row.isActive, taxCode: !!row.taxCode } });
      return row;
    });
    return this.view(out);
  }

  /** Hoa hồng của cơ sở; dòng đang chờ kèm lý do chờ (chưa trả phòng, còn folio mở, công nợ chưa thu đủ) */
  async commissions(propertyId: string, q: { status?: Status; affiliateId?: string }) {
    const rows = await this.prisma.affiliateCommission.findMany({
      where: { propertyId, status: q.status, affiliateId: q.affiliateId },
      include: { affiliate: { select: { code: true, name: true, kind: true } }, payout: { select: { paidRef: true, paidOn: true } } },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const res = await this.prisma.reservation.findMany({ where: { id: { in: rows.map((r) => r.reservationId) } }, select: { id: true, code: true, status: true, checkIn: true, checkOut: true, folios: { select: { status: true } } } });
    const byId = new Map(res.map((r) => [r.id, r]));
    const out = [];
    for (const c of rows) {
      const r = byId.get(c.reservationId);
      let gate: string | null = null;
      if (c.status === 'PENDING_ACCRUAL' && r) gate = COMMISSION_GATE_LABEL[commissionGate({ reservationStatus: r.status, openFolios: r.folios.filter((f) => f.status === FolioStatus.OPEN).length, arOutstanding: await this.arOutstanding(c.reservationId) })];
      out.push({
        id: c.id, status: c.status, statusLabel: AFFILIATE_COMMISSION_STATUS_LABEL[c.status], affiliate: c.affiliate, bp: c.bp, estimate: c.estimate, base: c.base, amount: c.amount, eligibleAt: c.eligibleAt,
        voidReason: c.voidReason, paidRef: c.payout?.paidRef ?? null, paidOn: c.payout ? fromDbDate(c.payout.paidOn) : null, gate,
        reservation: r ? { id: r.id, code: r.code, status: r.status, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut) } : null,
      });
    }
    return out;
  }

  private async arOutstanding(reservationId: string, db: Prisma.TransactionClient = this.prisma) {
    const ar = await db.arInvoice.findMany({ where: { reservationId, status: { not: 'VOID' } }, select: { amount: true, allocations: { where: { unappliedAt: null }, select: { amount: true } } } });
    return ar.reduce((s, i) => s + (i.amount - i.allocations.reduce((a, x) => a + x.amount, 0n)), 0n);
  }

  async evaluateAll() {
    const pids = await this.prisma.affiliateCommission.findMany({ where: { status: 'PENDING_ACCRUAL' }, distinct: ['propertyId'], select: { propertyId: true } });
    for (const p of pids) await this.evaluate(p.propertyId, 'system');
  }

  /** Đối chiếu hoa hồng chờ: đủ điều kiện thì chốt số và ghi sổ; huỷ / không đến thì huỷ hoa hồng */
  async evaluate(propertyId: string, actor: string) {
    const pending = await this.prisma.affiliateCommission.findMany({ where: { propertyId, status: 'PENDING_ACCRUAL' }, include: { affiliate: { select: { code: true } } }, take: 1000 });
    const out = { eligible: 0, voided: 0, waiting: 0, items: [] as { reservation: string; result: string; amount?: string }[] };
    for (const c of pending) {
      const r = await this.prisma.reservation.findUnique({ where: { id: c.reservationId }, select: { code: true, status: true, folios: { select: { id: true, status: true } } } });
      if (!r) continue;
      const gate = commissionGate({ reservationStatus: r.status, openFolios: r.folios.filter((f) => f.status === FolioStatus.OPEN).length, arOutstanding: await this.arOutstanding(c.reservationId) });
      if (gate === 'VOID') {
        const n = await this.prisma.$transaction(async (tx) => {
          const u = await tx.affiliateCommission.updateMany({ where: { id: c.id, status: 'PENDING_ACCRUAL' }, data: { status: 'VOID', voidedAt: new Date(), voidReason: r.status === 'NO_SHOW' ? 'Khách không đến' : 'Đặt phòng đã huỷ' } });
          if (u.count) await this.audit.log(tx, { actor, propertyId, action: 'affiliate.commission_void', entity: 'affiliate_commission', entityId: c.id, after: { reservation: r.code, reason: r.status } });
          return u.count;
        });
        if (n) {
          out.voided++;
          out.items.push({ reservation: r.code, result: 'VOID' });
        }
        continue;
      }
      if (gate !== 'ELIGIBLE') {
        out.waiting++;
        continue;
      }
      const agg = await this.prisma.folioLine.aggregate({ where: { folioId: { in: r.folios.map((f) => f.id) }, department: 'ROOM' }, _sum: { net: true } });
      const base = agg._sum.net && agg._sum.net > 0n ? agg._sum.net : 0n;
      const amount = affiliateCommissionAmount(base, c.bp);
      const done = await this.prisma.$transaction(async (tx) => {
        const lock = await tx.affiliateCommission.updateMany({ where: { id: c.id, status: 'PENDING_ACCRUAL' }, data: { status: 'ELIGIBLE_FOR_PAYOUT', base, amount, eligibleAt: new Date() } });
        if (!lock.count) return false;
        if (amount > 0n) {
          const prop = await tx.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } });
          const e = await this.ledger.postTx(tx, {
            voucherType: 'TH', postingDate: fromDbDate(prop.businessDate), propertyId, description: `Hoa hồng cộng tác viên ${c.affiliate.code}, đặt phòng ${r.code}`, source: 'AFFILIATE', sourceRef: `AFF:${c.id}`, actor,
            lines: [{ account: '6417', debit: amount, usaliDept: 'ROOMS' }, { account: '331', credit: amount, partnerType: AFFILIATE_PARTNER, partnerId: c.affiliateId }],
          });
          await tx.affiliateCommission.update({ where: { id: c.id }, data: { glEntryId: e.id } });
        }
        await this.audit.log(tx, { actor, propertyId, action: 'affiliate.commission_eligible', entity: 'affiliate_commission', entityId: c.id, after: { reservation: r.code, base: base.toString(), bp: c.bp, amount: amount.toString() } });
        return true;
      });
      if (done) {
        out.eligible++;
        out.items.push({ reservation: r.code, result: 'ELIGIBLE_FOR_PAYOUT', amount: amount.toString() });
      }
    }
    return out;
  }

  async voidCommission(id: string, reason: string, u: AuthUser) {
    const c = await this.prisma.affiliateCommission.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không có dòng hoa hồng');
    if (!hasPerm(u, 'SM.COMMISSION', c.propertyId)) throw new ForbiddenException('Cần quyền SM.COMMISSION');
    if (c.status === 'PAID' || c.status === 'VOID') throw new ConflictException('Hoa hồng đã chi hoặc đã huỷ');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.affiliateCommission.updateMany({ where: { id, status: c.status }, data: { status: 'VOID', voidedAt: new Date(), voidReason: reason.trim() } });
      if (!n.count) throw new ConflictException('Hoa hồng vừa đổi trạng thái, tải lại');
      // đã ghi sổ (đủ điều kiện) thì đảo bút toán ghi nhận
      if (c.glEntryId) {
        const prop = await tx.property.findUniqueOrThrow({ where: { id: c.propertyId }, select: { businessDate: true } });
        await this.ledger.reverseTx(tx, c.glEntryId, fromDbDate(prop.businessDate), `huỷ hoa hồng cộng tác viên: ${reason.trim()}`, u.username, 'AFFILIATE');
      }
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'affiliate.commission_void', entity: 'affiliate_commission', entityId: id, before: { status: c.status }, after: { reason: reason.trim() }, sensitive: true });
    });
    return { id, status: 'VOID' };
  }

  /** Xem trước số khấu trừ trước khi chi */
  async payoutPreview(affiliateId: string, propertyId: string, ids: string[]) {
    const { a, list, gross, paidOn, cfg, pit, split } = await this.payoutBasis(this.prisma, affiliateId, propertyId, ids);
    return { affiliate: this.view(a), count: list.length, gross, ...pit, reasonLabel: PIT_REASON_LABEL[pit.reason], thresholdVnd: cfg.thresholdVnd, paidOn, splitWarning: split };
  }

  private async payoutBasis(db: Prisma.TransactionClient, affiliateId: string, propertyId: string, ids: string[]) {
    const a = await db.affiliate.findUnique({ where: { id: affiliateId } });
    if (!a) throw new NotFoundException('Không có cộng tác viên');
    if (a.isEmployee) throw code409('AFFILIATE_IS_EMPLOYEE', `${a.name} đang có hợp đồng lao động: hoa hồng chi qua bảng lương (thuế TNCN luỹ tiến), không chi ở đây`);
    if (a.kind === 'INDIVIDUAL' && !a.taxCode) throw code409('TAX_CODE_REQUIRED', `Ghi mã số thuế cá nhân (số định danh) của ${a.name} trước khi chi: cần cho chứng từ khấu trừ thuế`);
    const list = await db.affiliateCommission.findMany({ where: { id: { in: ids } } });
    if (list.length !== new Set(ids).size || list.some((c) => c.affiliateId !== affiliateId || c.propertyId !== propertyId)) throw new BadRequestException('Có dòng hoa hồng không thuộc cộng tác viên / cơ sở này');
    if (list.some((c) => c.status !== 'ELIGIBLE_FOR_PAYOUT')) throw code409('COMMISSION_NOT_ELIGIBLE', 'Chỉ chi hoa hồng đủ điều kiện (khách đã trả phòng, thanh toán đủ)');
    const gross = list.reduce((s, c) => s + (c.amount ?? 0n), 0n);
    if (gross <= 0n) throw new BadRequestException('Tổng hoa hồng bằng 0');
    const prop = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } });
    const paidOn = fromDbDate(prop.businessDate);
    const cfg = pitConfig(process.env, paidOn);
    const pit = pitWithholding({ gross, kind: a.kind, resident: a.isResident }, cfg);
    const prior = await db.affiliatePayout.findMany({ where: { affiliateId, paidOn: { gte: toDbDate(addDays(paidOn, -6)), lte: toDbDate(paidOn) } }, select: { gross: true } });
    const split = a.kind === 'INDIVIDUAL' && a.isResident && splitPaymentRisk(prior.map((p) => p.gross), gross, cfg.thresholdVnd);
    return { a, list, gross, paidOn, cfg, pit, split };
  }

  async payout(affiliateId: string, propertyId: string, dto: AffiliatePayoutDto, u: AuthUser) {
    if (!hasPerm(u, 'SM.COMMISSION', propertyId)) throw new ForbiddenException('Cần quyền SM.COMMISSION (chi hoa hồng)');
    return this.prisma.serializable(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'affiliate-payout:' + affiliateId}))`;
      const { a, list, gross, paidOn, cfg, pit, split } = await this.payoutBasis(tx, affiliateId, propertyId, dto.commissionIds);
      const ref = dto.paidRef.trim();
      const poId = randomUUID();
      const e = await this.ledger.postTx(tx, {
        voucherType: VoucherType.BN, postingDate: paidOn, propertyId, description: `Chi hoa hồng cộng tác viên ${a.code}, chứng từ ${ref}${pit.withheld > 0n ? `, khấu trừ TNCN ${pit.rateBp / 100}%` : ''}`, source: 'AFFILIATE', sourceRef: `AFFPAY:${poId}`, actor: u.username,
        lines: [
          { account: '331', debit: gross, partnerType: AFFILIATE_PARTNER, partnerId: affiliateId },
          ...(pit.withheld > 0n ? [{ account: '3335', credit: pit.withheld, partnerType: AFFILIATE_PARTNER, partnerId: affiliateId, description: `Thuế TNCN khấu trừ ${a.code}` }] : []),
          { account: '1121', credit: pit.net },
        ],
      });
      const po = await tx.affiliatePayout.create({ data: { id: poId, affiliateId, propertyId, gross, pitWithheld: pit.withheld, net: pit.net, paidRef: ref, paidOn: toDbDate(paidOn), glEntryId: e.id, paidBy: u.username } });
      const n = await tx.affiliateCommission.updateMany({ where: { id: { in: list.map((c) => c.id) }, status: AffiliateCommissionStatus.ELIGIBLE_FOR_PAYOUT }, data: { status: AffiliateCommissionStatus.PAID, payoutId: po.id } });
      if (n.count !== list.length) throw new ConflictException('Có dòng hoa hồng vừa đổi trạng thái, tải lại');
      await tx.pitWithholding.create({
        data: { payoutId: po.id, propertyId, payeeId: affiliateId, payeeName: a.name, taxCode: a.taxCode, resident: a.isResident, periodMonth: paidOn.slice(0, 7), paidOn: toDbDate(paidOn), gross, rateBp: pit.rateBp, thresholdVnd: cfg.thresholdVnd, withheld: pit.withheld, reason: pit.reason, splitWarning: split, createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'affiliate.payout', entity: 'affiliate_payout', entityId: po.id, after: { affiliate: a.code, commissions: list.length, gross: gross.toString(), withheld: pit.withheld.toString(), rateBp: pit.rateBp, reason: pit.reason, splitWarning: split, paidRef: ref }, sensitive: true });
      return { id: po.id, gross, withheld: pit.withheld, net: pit.net, rateBp: pit.rateBp, reason: pit.reason, reasonLabel: PIT_REASON_LABEL[pit.reason], splitWarning: split, glEntryId: e.id };
    });
  }

  /** Sổ khấu trừ TNCN theo tháng (cơ sở có quyền SM.COMMISSION) */
  async withholdings(u: AuthUser, month: string, propertyId?: string) {
    if (!hasPerm(u, 'SM.COMMISSION', propertyId ?? null)) throw new ForbiddenException('Cần quyền SM.COMMISSION');
    const props = await this.prisma.property.findMany({ select: { id: true } });
    const allowed = props.map((p) => p.id).filter((id) => (!propertyId || id === propertyId) && hasPerm(u, 'SM.COMMISSION', id));
    const rows = await this.prisma.pitWithholding.findMany({ where: { periodMonth: month, propertyId: { in: allowed } }, include: { payout: { select: { paidRef: true } } }, orderBy: [{ paidOn: 'asc' }, { createdAt: 'asc' }] });
    const list = rows.map((r) => ({
      id: r.id, propertyId: r.propertyId, paidOn: fromDbDate(r.paidOn), payeeName: r.payeeName, taxCode: maskTaxCode(r.taxCode), resident: r.resident, gross: r.gross, rateBp: r.rateBp, withheld: r.withheld,
      reason: r.reason, reasonLabel: PIT_REASON_LABEL[r.reason as PitReason] ?? r.reason, splitWarning: r.splitWarning, paidRef: r.payout.paidRef, thresholdVnd: r.thresholdVnd,
    }));
    const sum = (f: (x: (typeof list)[number]) => bigint) => list.reduce((s, x) => s + f(x), 0n);
    return {
      month, rows: list,
      totals: { payees: new Set(rows.map((r) => r.payeeId)).size, gross: sum((x) => x.gross), withheld: sum((x) => x.withheld), grossWithheld: sum((x) => (x.withheld > 0n ? x.gross : 0n)), nonResidentWithheld: sum((x) => (x.resident ? 0n : x.withheld)) },
    };
  }

  /** Bảng xuất sổ khấu trừ (mã số thuế đầy đủ: dùng lập tờ khai 05/KK-TNCN) */
  async withholdingGrid(u: AuthUser, month: string, propertyId?: string) {
    const w = await this.withholdings(u, month, propertyId);
    const full = new Map((await this.prisma.pitWithholding.findMany({ where: { id: { in: w.rows.map((r) => r.id) } }, select: { id: true, taxCode: true } })).map((r) => [r.id, r.taxCode]));
    const grid: unknown[][] = [
      ['Ngày chi', 'Cơ sở', 'Người nhận', 'Mã số thuế', 'Cư trú', 'Thu nhập trả', 'Thuế suất %', 'Thuế đã khấu trừ', 'Căn cứ', 'Chứng từ chi', 'Cảnh báo chia nhỏ'],
      ...w.rows.map((r) => [r.paidOn, r.propertyId, r.payeeName, full.get(r.id) ?? '', r.resident ? 'Có' : 'Không', r.gross, r.rateBp / 100, r.withheld, r.reasonLabel, r.paidRef, r.splitWarning ? 'Có' : '']),
      ['Cộng', '', `${w.totals.payees} người`, '', '', w.totals.gross, '', w.totals.withheld, '', '', ''],
    ];
    return { grid, totals: w.totals };
  }
}
