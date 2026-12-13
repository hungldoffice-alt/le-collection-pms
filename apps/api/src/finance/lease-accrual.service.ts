import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, VoucherType, type PropertyLease } from '@lc/db';
import { fromDbDate, LEASE_ACCRUED_ACCOUNT, LEASE_EXPENSE_ACCOUNT, leaseMonthAccrual, leaseMonths, leaseMonthsBetween, leaseRentOn, leaseStepsError, NON_REVENUE_DEPARTMENTS, toDbDate, type IsoDate, type LeaseStep, type LeaseTerms } from '@lc/shared';
import { LedgerService } from '../accounting/ledger.service';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import type { DepositRefundDto, LeaseTermsDto } from './dto';

function addMonths(d: IsoDate, n: number): IsoDate {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  t.setUTCDate(Math.min(day, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()));
  return t.toISOString().slice(0, 10) as IsoDate;
}
const thisMonthVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
const lastDay = (month: string) => `${month}-${String(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}` as IsoDate;

/** Điều khoản tính tiền của một hợp đồng thuê lưu trong CSDL */
export function leaseTerms(l: Pick<PropertyLease, 'startDate' | 'endDate' | 'monthlyRent' | 'escalationBp' | 'escalationEveryMonths' | 'rentFreeUntil' | 'stepSchedule' | 'revenueShareBp' | 'revenueShareThreshold'>): LeaseTerms {
  return {
    startDate: fromDbDate(l.startDate), endDate: fromDbDate(l.endDate), monthlyRent: l.monthlyRent, escalationBp: l.escalationBp, escalationEveryMonths: l.escalationEveryMonths,
    rentFreeUntil: l.rentFreeUntil ? fromDbDate(l.rentFreeUntil) : null, stepSchedule: (Array.isArray(l.stepSchedule) ? l.stepSchedule : []) as unknown as LeaseStep[],
    revenueShareBp: l.revenueShareBp, revenueShareThreshold: l.revenueShareThreshold,
  };
}

/** Kiểm điều khoản: bậc tăng giá hợp lệ, ngày miễn tiền thuê trong thời hạn hợp đồng */
export function assertLeaseTerms(t: LeaseTerms) {
  const err = leaseStepsError(t.stepSchedule);
  if (err) throw new BadRequestException(err);
  if (t.rentFreeUntil && (t.rentFreeUntil < t.startDate || t.rentFreeUntil > t.endDate)) throw new BadRequestException('Ngày hết miễn tiền thuê phải trong thời hạn hợp đồng');
}

/** Mốc tăng giá kế tiếp sau asOf (bậc tăng hoặc tăng đều) */
export function nextLeaseStep(t: LeaseTerms, asOf: IsoDate): IsoDate | null {
  const m = asOf >= t.startDate ? leaseMonthsBetween(t.startDate, asOf) : -1;
  let next: IsoDate | null = null;
  if (t.stepSchedule?.length) {
    const s = t.stepSchedule.find((x) => x.afterMonths > m);
    next = s ? addMonths(t.startDate, s.afterMonths) : null;
  } else if (t.escalationBp > 0) next = addMonths(t.startDate, (Math.floor(Math.max(0, m) / t.escalationEveryMonths) + 1) * t.escalationEveryMonths);
  return next && next <= t.endDate ? next : null;
}

/**
 * Phase 127: trích trước tiền thuê mặt bằng hằng tháng theo hợp đồng: tiền cố định chia theo ngày (trừ thời gian miễn tiền thuê,
 * theo bậc tăng giá) cộng % doanh thu thuần của cơ sở vượt ngưỡng. Mỗi hợp đồng một lần mỗi tháng, sau khi tháng kết thúc.
 * Bút toán Nợ 6427 (gắn cơ sở, vào chi phí cố định trên P&L cơ sở) / Có 335; hoá đơn của chủ nhà ghi Nợ 335 / Có 331.
 */
@Injectable()
export class LeaseAccrualService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
  ) {}

  /** Doanh thu thuần của cơ sở trong tháng (folio, trước phí phục vụ và VAT, không gồm phiếu quà tặng / chênh lệch tỷ giá) */
  async monthRevenue(db: PrismaService | Tx, propertyId: string, month: string): Promise<bigint> {
    const r = await db.folioLine.aggregate({ where: { propertyId, businessDate: { gte: toDbDate(`${month}-01` as IsoDate), lte: toDbDate(lastDay(month)) }, department: { notIn: [...NON_REVENUE_DEPARTMENTS] } }, _sum: { net: true } });
    return r._sum.net ?? 0n;
  }

  /** Xem trước số trích của tháng cho mọi hợp đồng của cơ sở (chưa ghi) */
  async preview(propertyId: string, month: string) {
    const leases = await this.prisma.propertyLease.findMany({ where: { propertyId, isActive: true }, orderBy: { startDate: 'asc' } });
    const revenue = await this.monthRevenue(this.prisma, propertyId, month);
    const done = new Map((await this.prisma.leaseAccrual.findMany({ where: { propertyId, month }, select: { leaseId: true, total: true, createdAt: true } })).map((a) => [a.leaseId, a]));
    return {
      propertyId, month, revenue, monthEnded: month < thisMonthVN(),
      leases: leases.filter((l) => leaseMonths(leaseTerms(l), month, month).length).map((l) => {
        const a = leaseMonthAccrual(leaseTerms(l), month, l.revenueShareBp > 0 ? revenue : null);
        return { leaseId: l.id, lessor: l.lessor, contractNo: l.contractNo, ...a, accrued: done.get(l.id) ?? null };
      }),
    };
  }

  /** Trích tháng cho mọi hợp đồng đang hiệu lực của cơ sở chưa trích tháng đó */
  async accrue(propertyId: string, month: string, u: AuthUser) {
    if (month >= thisMonthVN()) throw new ConflictException({ statusCode: 409, code: 'LEASE_MONTH_OPEN', message: 'Chỉ trích tiền thuê khi tháng đã kết thúc (cần đủ doanh thu tháng)' });
    const leases = await this.prisma.propertyLease.findMany({ where: { propertyId, isActive: true } });
    const out: { leaseId: string; lessor: string; total: bigint; glEntryId: string | null; skipped?: string }[] = [];
    for (const l of leases) {
      const t = leaseTerms(l);
      if (!leaseMonths(t, month, month).length) continue;
      const r = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'lease:' + l.id}))`;
        if (await tx.leaseAccrual.findUnique({ where: { leaseId_month: { leaseId: l.id, month } } })) return { leaseId: l.id, lessor: l.lessor, total: 0n, glEntryId: null, skipped: 'Đã trích tháng này' };
        const revenue = l.revenueShareBp > 0 ? await this.monthRevenue(tx, propertyId, month) : null;
        const a = leaseMonthAccrual(t, month, revenue);
        let glEntryId: string | null = null;
        if (a.total > 0n) {
          const desc = `Trích trước tiền thuê ${month.slice(5)}/${month.slice(0, 4)}: ${l.lessor}${l.contractNo ? ` (HĐ ${l.contractNo})` : ''}`;
          const e = await this.ledger.postTx(tx, {
            voucherType: VoucherType.TH, postingDate: lastDay(month), propertyId, description: desc, counterparty: l.lessor, source: 'LEASE_ACCRUAL', sourceRef: `LEASE:${l.id}:${month}`, actor: u.username,
            lines: [
              { account: LEASE_EXPENSE_ACCOUNT, debit: a.total, propertyId, description: `${desc}${a.revenueShare > 0n ? ` (cố định ${a.baseRent}, % doanh thu ${a.revenueShare})` : ''}` },
              { account: LEASE_ACCRUED_ACCOUNT, credit: a.total, propertyId, description: desc },
            ],
          });
          glEntryId = e.id;
        }
        const detail = { daysInMonth: a.daysInMonth, leasedDays: a.leasedDays, threshold: a.threshold.toString(), segments: a.segments.map((s) => ({ ...s, monthlyRent: s.monthlyRent.toString() })) };
        const row = await tx.leaseAccrual.create({ data: { leaseId: l.id, propertyId, month, baseRent: a.baseRent, rentFreeDays: a.rentFreeDays, revenueBasis: a.revenue, revenueShare: a.revenueShare, total: a.total, detail, glEntryId, createdBy: u.username } });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'lease.accrue', entity: 'lease_accrual', entityId: row.id, after: { leaseId: l.id, month, baseRent: a.baseRent.toString(), revenueShare: a.revenueShare.toString(), total: a.total.toString(), glEntryId } });
        return { leaseId: l.id, lessor: l.lessor, total: a.total, glEntryId };
      });
      out.push(r);
    }
    return { propertyId, month, accrued: out.filter((x) => !x.skipped).length, results: out };
  }

  async list(propertyId: string, from?: string, to?: string) {
    return this.prisma.leaseAccrual.findMany({ where: { propertyId, ...(from || to ? { month: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) }, include: { lease: { select: { lessor: true, contractNo: true } } }, orderBy: [{ month: 'desc' }, { createdAt: 'asc' }], take: 240 });
  }

  /** Sửa điều khoản tính tiền (phụ lục hợp đồng); tháng đã trích giữ nguyên */
  async updateTerms(id: string, dto: LeaseTermsDto, u: AuthUser) {
    const before = await this.prisma.propertyLease.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có hợp đồng thuê');
    const data: Prisma.PropertyLeaseUpdateInput = {};
    if (dto.rentFreeUntil !== undefined) data.rentFreeUntil = dto.rentFreeUntil ? toDbDate(dto.rentFreeUntil as IsoDate) : null;
    if (dto.stepSchedule !== undefined) data.stepSchedule = dto.stepSchedule.map((s) => ({ afterMonths: s.afterMonths, increaseBp: s.increaseBp }));
    if (dto.revenueShareBp !== undefined) data.revenueShareBp = dto.revenueShareBp;
    if (dto.revenueShareThreshold !== undefined) data.revenueShareThreshold = BigInt(dto.revenueShareThreshold);
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    const next = { ...before, ...data } as PropertyLease;
    assertLeaseTerms(leaseTerms(next));
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.propertyLease.update({ where: { id }, data });
      await this.audit.log(tx, { actor: u.username, propertyId: l.propertyId, action: 'lease.terms', entity: 'property_lease', entityId: id, before, after: { ...l, reason: dto.reason }, sensitive: true });
      return l;
    });
  }

  async refundDeposit(id: string, dto: DepositRefundDto, u: AuthUser) {
    const l = await this.prisma.propertyLease.findUnique({ where: { id } });
    if (!l) throw new NotFoundException('Không có hợp đồng thuê');
    if (l.depositRefundedOn) throw new ConflictException('Đã ghi hoàn cọc');
    const amount = BigInt(dto.amount);
    if (amount > l.depositAmount) throw new BadRequestException('Số hoàn lớn hơn tiền cọc');
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.propertyLease.update({ where: { id }, data: { depositRefundedOn: toDbDate(dto.refundedOn as IsoDate), depositRefundAmount: amount } });
      await this.audit.log(tx, { actor: u.username, propertyId: l.propertyId, action: 'lease.deposit_refund', entity: 'property_lease', entityId: id, after: { refundedOn: dto.refundedOn, amount: amount.toString(), withheld: (l.depositAmount - amount).toString() } });
      return x;
    });
  }

  /** Tiền thuê cố định tháng tại ngày d (0 trong thời gian miễn tiền thuê) để dự báo dòng tiền */
  static cashRentOn(t: LeaseTerms, d: IsoDate) {
    if (t.rentFreeUntil && d <= t.rentFreeUntil) return 0n;
    return leaseRentOn(t, d);
  }
}
