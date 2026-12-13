import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, Role } from '@lc/db';
import { fromDbDate, leaseRentOn, toDbDate, type IsoDate } from '@lc/shared';
import { LedgerService } from '../accounting/ledger.service';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { InterCompanyDto, LeaseDto, UtilityReadingDto } from './dto';
import { checkUtilityTx, utilityCfg } from './utility-anomaly';
import { assertLeaseTerms, leaseTerms, nextLeaseStep } from './lease-accrual.service';

/** Số tháng tròn giữa hai ngày (theo ngày trong tháng) */
export function monthsBetween(a: IsoDate, b: IsoDate) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am) - (bd < ad ? 1 : 0);
}
export function addMonths(d: IsoDate, n: number): IsoDate {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10) as IsoDate;
}
/** Tiền thuê áp dụng tại ngày asOf: tăng escalationBp sau mỗi escalationEveryMonths tháng (làm tròn đồng từng bước) */
export function rentAt(l: { startDate: IsoDate; monthlyRent: bigint; escalationBp: number; escalationEveryMonths: number }, asOf: IsoDate) {
  const steps = l.escalationBp > 0 && asOf >= l.startDate ? Math.floor(monthsBetween(l.startDate, asOf) / l.escalationEveryMonths) : 0;
  let r = l.monthlyRent;
  for (let i = 0; i < steps; i++) r = (r * BigInt(10000 + l.escalationBp) + 5000n) / 10000n;
  const next = l.escalationBp > 0 ? addMonths(l.startDate, (steps + 1) * l.escalationEveryMonths) : null;
  return { rent: r, steps, nextEscalation: next };
}

/**
 * Phase 26: hợp đồng thuê mặt bằng (tiền thuê, mốc tăng giá, tiền cọc), chỉ số điện nước theo cơ sở,
 * và phân bổ chi phí nội bộ (xưởng giặt, nước đóng chai... của cơ sở này cung cấp cho cơ sở chị em).
 * Chứng từ nội bộ ghi source INTERCOMPANY để báo cáo P&L chuỗi loại trừ khi cộng toàn chuỗi.
 */
const METER_VI: Record<string, string> = { ELECTRIC: 'Điện', WATER: 'Nước', GAS: 'Gas', FUEL: 'Dầu' };

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  async leases(propertyId: string, asOf: IsoDate) {
    const rows = await this.prisma.propertyLease.findMany({ where: { propertyId }, orderBy: { startDate: 'desc' }, include: { accruals: { orderBy: { month: 'desc' }, take: 1, select: { month: true, total: true, revenueShare: true } } } });
    return rows.map(({ accruals, ...l }) => {
      const s = fromDbDate(l.startDate);
      const e = fromDbDate(l.endDate);
      // Phase 127: bậc tăng giá nhiều năm, miễn tiền thuê, % doanh thu
      const t = leaseTerms(l);
      const r = rentAt({ startDate: s, monthlyRent: l.monthlyRent, escalationBp: l.escalationBp, escalationEveryMonths: l.escalationEveryMonths }, asOf);
      const rentFree = !!t.rentFreeUntil && asOf <= t.rentFreeUntil;
      return {
        ...l, startDate: s, endDate: e, depositPaidOn: l.depositPaidOn ? fromDbDate(l.depositPaidOn) : null, depositRefundedOn: l.depositRefundedOn ? fromDbDate(l.depositRefundedOn) : null, rentFreeUntil: t.rentFreeUntil,
        currentRent: leaseRentOn(t, asOf < s ? s : asOf > e ? e : asOf), rentFreeNow: rentFree, escalations: t.stepSchedule?.length ? t.stepSchedule.filter((x) => asOf >= s && monthsBetween(s, asOf) >= x.afterMonths).length : r.steps, nextEscalation: nextLeaseStep(t, asOf),
        depositHeld: l.depositRefundedOn ? 0n : l.depositAmount,
        lastAccrual: accruals[0] ?? null,
        monthsLeft: Math.max(0, monthsBetween(asOf, e)), expiringSoon: l.isActive && e >= asOf && monthsBetween(asOf, e) < 6,
      };
    });
  }

  /** Phase 127: người sửa hợp đồng phải có quyền GL.LEASE tại cơ sở của hợp đồng */
  async assertLeasePerm(id: string, u: AuthUser) {
    const l = await this.prisma.propertyLease.findUnique({ where: { id }, select: { propertyId: true } });
    if (!l) throw new NotFoundException('Không có hợp đồng thuê');
    if (!hasPerm(u, 'GL.LEASE', l.propertyId)) throw new ForbiddenException('Cần quyền GL.LEASE tại cơ sở này');
  }

  async addLease(propertyId: string, dto: LeaseDto, u: AuthUser) {
    if (dto.endDate <= dto.startDate) throw new BadRequestException('Ngày hết hạn phải sau ngày bắt đầu');
    const steps = (dto.stepSchedule ?? []).map((x) => ({ afterMonths: x.afterMonths, increaseBp: x.increaseBp }));
    assertLeaseTerms({ startDate: dto.startDate as IsoDate, endDate: dto.endDate as IsoDate, monthlyRent: BigInt(dto.monthlyRent), escalationBp: dto.escalationBp ?? 0, escalationEveryMonths: dto.escalationEveryMonths ?? 12, rentFreeUntil: (dto.rentFreeUntil as IsoDate) ?? null, stepSchedule: steps });
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.propertyLease.create({
        data: {
          propertyId, lessor: dto.lessor.trim(), contractNo: dto.contractNo?.trim() || null, startDate: toDbDate(dto.startDate as IsoDate), endDate: toDbDate(dto.endDate as IsoDate),
          monthlyRent: BigInt(dto.monthlyRent), escalationBp: dto.escalationBp ?? 0, escalationEveryMonths: dto.escalationEveryMonths ?? 12,
          depositAmount: BigInt(dto.depositAmount ?? '0'), depositPaidOn: dto.depositPaidOn ? toDbDate(dto.depositPaidOn as IsoDate) : null, note: dto.note?.trim() || null, createdBy: u.username,
          rentFreeUntil: dto.rentFreeUntil ? toDbDate(dto.rentFreeUntil as IsoDate) : null, stepSchedule: steps, revenueShareBp: dto.revenueShareBp ?? 0, revenueShareThreshold: BigInt(dto.revenueShareThreshold ?? '0'),
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'lease.create', entity: 'property_lease', entityId: l.id, after: l });
      return l;
    });
  }

  async readings(propertyId: string, meter?: string) {
    return this.prisma.utilityReading.findMany({ where: { propertyId, ...(meter ? { meter } : {}) }, orderBy: [{ meter: 'asc' }, { meterCode: 'asc' }, { readingDate: 'desc' }], take: 500 });
  }

  async addReading(propertyId: string, dto: UtilityReadingDto, u: AuthUser) {
    if (dto.tariffWindow && dto.meter !== 'ELECTRIC') throw new BadRequestException('Chỉ công tơ điện có biểu giá theo giờ');
    const meterCode = dto.tariffWindow ? `${dto.meterCode ?? 'MAIN'}:${dto.tariffWindow}` : (dto.meterCode ?? 'MAIN');
    const out = await this.prisma.serializable(async (tx) => {
      const date = toDbDate(dto.readingDate as IsoDate);
      const prev = await tx.utilityReading.findFirst({ where: { propertyId, meter: dto.meter, meterCode, readingDate: { lt: date } }, orderBy: { readingDate: 'desc' } });
      const later = await tx.utilityReading.findFirst({ where: { propertyId, meter: dto.meter, meterCode, readingDate: { gt: date } } });
      if (later) throw new BadRequestException('Đã có chỉ số ghi sau ngày này: nhập theo thứ tự thời gian');
      const reading = new Prisma.Decimal(dto.reading);
      let usage: Prisma.Decimal | null = null;
      if (prev && !dto.meterReset) {
        if (reading.lt(prev.reading)) throw new BadRequestException(`Chỉ số nhỏ hơn kỳ trước (${prev.reading.toString()}). Nếu thay đồng hồ, đánh dấu "đồng hồ mới"`);
        usage = reading.minus(prev.reading);
      }
      const unitCost = dto.unitCost ? BigInt(dto.unitCost) : (prev?.unitCost ?? null);
      const amount = usage !== null && unitCost !== null ? BigInt(usage.mul(unitCost.toString()).toDecimalPlaces(0).toFixed(0)) : null;
      const r = await tx.utilityReading.create({ data: { propertyId, meter: dto.meter, meterCode, readingDate: date, reading, usage, unitCost, amount, tariffWindow: dto.tariffWindow ?? null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'utility.reading', entity: 'utility_reading', entityId: r.id, after: { meter: dto.meter, meterCode, date: dto.readingDate, reading: dto.reading, usage: usage?.toString() ?? null, amount, reset: !!dto.meterReset } });
      const alert = await checkUtilityTx(tx, r);
      return { ...r, alert };
    });
    if (out.alert) void this.notifyUtility(out.alert);
    return out;
  }

  private readonly log = new Logger('Utility');
  private async notifyUtility(a: { propertyId: string; meter: string; meterCode: string; periodFrom: string; periodTo: string; increasePct: Prisma.Decimal; basis: string }) {
    const url = utilityCfg().webhook;
    if (!url) return;
    const title = `${METER_VI[a.meter] ?? a.meter} ${a.meterCode}: tiêu thụ tăng ${a.increasePct.toFixed(0)}% so với trung bình (${a.basis === 'ORN' ? 'mỗi đêm phòng có khách' : 'mỗi ngày'})`;
    // Phase 68: qua hàng đợi webhook (thử lại, hàng chết, gửi lại tay)
    await this.hooks?.enqueue('utility.spike', url, { kind: 'utility.spike', severity: 'MEDIUM', title, ...a, increasePct: a.increasePct.toString() }).catch((e) => this.log.warn(`Không xếp được cảnh báo điện nước: ${(e as Error).message}`));
  }

  /** Phase 54: cảnh báo tiêu thụ bất thường (mặc định chỉ các cảnh báo chưa xử lý) */
  async utilityAlerts(propertyId: string, all = false) {
    const rows = await this.prisma.utilityAlert.findMany({ where: { propertyId, ...(all ? {} : { ackAt: null }) }, orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((a) => ({ ...a, periodFrom: fromDbDate(a.periodFrom), periodTo: fromDbDate(a.periodTo) }));
  }

  async ackUtilityAlert(id: string, note: string, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      const a = await tx.utilityAlert.findUnique({ where: { id } });
      if (!a) throw new NotFoundException('Không có cảnh báo');
      if (!can(u, [Role.ACCOUNTANT, Role.MANAGER, Role.HOUSEKEEPING], a.propertyId)) throw new ForbiddenException('Không có quyền ở cơ sở này');
      if (a.ackAt) throw new BadRequestException('Cảnh báo đã được xử lý');
      const n = await tx.utilityAlert.update({ where: { id }, data: { ackAt: new Date(), ackBy: u.username, ackNote: note } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'utility.alert_ack', entity: 'utility_alert', entityId: id, after: { note } });
      return n;
    });
  }

  /** Cơ sở cung cấp dịch vụ nội bộ cho cơ sở chị em: Nợ 632 (cơ sở nhận) / Có 5113 (cơ sở cung cấp), source INTERCOMPANY */
  async interCompany(dto: InterCompanyDto, u: AuthUser) {
    for (const pid of [dto.fromPropertyId, dto.toPropertyId]) if (!can(u, [Role.ACCOUNTANT, Role.MANAGER], pid)) throw new ForbiddenException('Không có quyền kế toán ở cả hai cơ sở');
    if (dto.fromPropertyId === dto.toPropertyId) throw new BadRequestException('Cơ sở cung cấp và cơ sở nhận phải khác nhau');
    const props = await this.prisma.property.findMany({ where: { id: { in: [dto.fromPropertyId, dto.toPropertyId] } }, select: { id: true, name: true } });
    if (props.length !== 2) throw new BadRequestException('Không có cơ sở');
    const name = (id: string) => props.find((p) => p.id === id)!.name;
    const amount = BigInt(dto.amount);
    return this.prisma.serializable(async (tx) => {
      const e = await this.ledger.postTx(tx, {
        voucherType: 'TH', postingDate: dto.postingDate as IsoDate, propertyId: null, source: 'INTERCOMPANY', actor: u.username,
        description: `Nội bộ: ${name(dto.fromPropertyId)} → ${name(dto.toPropertyId)}: ${dto.description}`,
        lines: [
          { account: '632', debit: amount, propertyId: dto.toPropertyId, usaliDept: dto.usaliDept ?? null, description: `Chi phí nhận từ ${name(dto.fromPropertyId)}` },
          { account: '5113', credit: amount, propertyId: dto.fromPropertyId, usaliDept: dto.usaliDept ?? null, description: `Doanh thu nội bộ cho ${name(dto.toPropertyId)}` },
        ],
      });
      await this.audit.log(tx, { actor: u.username, action: 'gl.intercompany', entity: 'gl_entry', entityId: e.id, after: { from: dto.fromPropertyId, to: dto.toPropertyId, amount, description: dto.description } });
      return e;
    });
  }
}
