import { BadRequestException, Injectable } from '@nestjs/common';
import { ArInvoiceStatus, PayrollStatus, PropertyStatus, ReservationStatus, Role } from '@lc/db';
import { addDays, CLEARING_ACCOUNTS, fmtDate, fromDbDate, periodLabel, STATUTORY_LABEL, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { firstBreach, monthlyDates, project, weekStart, WEEKS, type FlowItem } from './cash-forecast';
import { LeaseAccrualService, leaseTerms } from './lease-accrual.service';
import { TaxProvisionService } from './tax-provision';

const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const MAIN = '__MAIN__';
const day = (v: string | undefined, d: number) => Math.min(28, Math.max(1, Number(v ?? d) || d));

@Injectable()
export class CashForecastService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly tax: TaxProvisionService) {}

  private async scope(u: AuthUser) {
    const props = await this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED } }, select: { id: true, name: true, minCashReserve: true, organizationId: true }, orderBy: { id: 'asc' } });
    return props.filter((p) => can(u, [Role.MANAGER, Role.ACCOUNTANT], p.id));
  }

  /** Mọi khoản thu / chi dự kiến trong 13 tuần của các cơ sở */
  async items(pids: string[], today: IsoDate, end: IsoDate): Promise<FlowItem[]> {
    const items: FlowItem[] = [];
    const D = (d: Date) => fromDbDate(d) as IsoDate;
    // 1. Công nợ phải thu (đại lý, OTA, công ty) còn mở, theo hạn thanh toán
    const ar = await this.prisma.arInvoice.findMany({ where: { propertyId: { in: pids }, status: ArInvoiceStatus.OPEN, dueDate: { lte: toDbDate(end) } }, include: { allocations: { where: { unappliedAt: null }, select: { amount: true } }, agent: { select: { name: true } } } });
    for (const i of ar) {
      const left = i.amount - i.allocations.reduce((a, x) => a + x.amount, 0n);
      if (left > 0n) items.push({ propertyId: i.propertyId, date: D(i.dueDate), amount: left, kind: 'AR', label: `${i.invoiceNo} ${i.agent.name}`, overdue: D(i.dueDate) < today });
    }
    // 1b. Tiền thẻ, ví điện tử khách đã trả còn chờ về ngân hàng (số dư 13881, 13882): thường về trong vài ngày
    const clearing = await this.prisma.glLine.groupBy({ by: ['propertyId', 'accountCode'], where: { propertyId: { in: pids }, accountCode: { in: Object.values(CLEARING_ACCOUNTS) }, postingDate: { lte: toDbDate(today) } }, _sum: { debit: true, credit: true } });
    for (const c of clearing) {
      const left = (c._sum.debit ?? 0n) - (c._sum.credit ?? 0n);
      if (left !== 0n && c.propertyId) items.push({ propertyId: c.propertyId, date: today, amount: left, kind: 'CLEARING', label: c.accountCode === CLEARING_ACCOUNTS.CARD ? 'Tiền thẻ chờ về (13881)' : 'Tiền ví điện tử chờ về (13882)' });
    }
    // 2. Khách đang ở / sắp ở trả khi trả phòng (trừ OTA thu hộ, Nội bộ): tiền phòng còn lại trừ số đã thu
    const stays = await this.prisma.reservation.findMany({
      where: { propertyId: { in: pids }, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN] }, otaCollect: false, houseUse: false, checkOut: { lte: toDbDate(end) } },
      select: { code: true, propertyId: true, checkOut: true, agentId: true, rooms: { select: { ratePerNight: true, nightRates: { select: { rate: true } }, nights: { select: { night: true } } } }, folios: { select: { payments: { select: { amount: true, method: true } } } } },
    });
    for (const r of stays) {
      const due = r.rooms.reduce((a, x) => a + (x.nightRates.length ? x.nightRates.reduce((s, n) => s + n.rate, 0n) : x.ratePerNight * BigInt(x.nights.length)), 0n);
      const paid = r.folios.flatMap((f) => f.payments).reduce((a, p) => a + p.amount, 0n);
      const left = due - paid;
      // đặt phòng của đại lý có công nợ: tiền về sau khi chuyển công nợ, đã nằm ở mục 1 khi lập hoá đơn; ở đây chỉ tính khách tự trả
      if (left > 0n && !r.agentId) items.push({ propertyId: r.propertyId, date: D(r.checkOut) < today ? today : D(r.checkOut), amount: left, kind: 'STAY', label: r.code });
    }
    // 3. Mốc cọc sự kiện chưa thu (lấy luỹ kế mốc trừ số đã thu trên folio tổng)
    const events = await this.prisma.event.findMany({ where: { propertyId: { in: pids }, depositMilestones: { some: {} } }, select: { name: true, propertyId: true, depositMilestones: { orderBy: { seq: 'asc' } }, folio: { select: { payments: { select: { amount: true } } } } } });
    for (const e of events) {
      let paid = (e.folio?.payments ?? []).reduce((a, p) => a + p.amount, 0n);
      for (const m of e.depositMilestones) {
        const cover = paid >= m.amount ? m.amount : paid > 0n ? paid : 0n;
        paid -= cover;
        const left = m.amount - cover;
        if (left > 0n && D(m.dueDate) <= end) items.push({ propertyId: e.propertyId, date: D(m.dueDate), amount: left, kind: 'EVENT_DEPOSIT', label: `${e.name}: ${m.label}`, overdue: D(m.dueDate) < today });
      }
    }
    // 4. Phải trả nhà cung cấp: hoá đơn đã ghi, trừ số đã trả theo thứ tự hạn (FIFO); hoá đơn lệch 3 chiều chưa duyệt không tính
    const inv = await this.prisma.purchaseInvoice.findMany({ where: { propertyId: { in: pids }, status: 'POSTED', matchStatus: { not: 'VARIANCE' } }, select: { supplierId: true, propertyId: true, dueDate: true, total: true, invoiceNo: true, supplier: { select: { name: true } } }, orderBy: { dueDate: 'asc' } });
    const paidRows = await this.prisma.glLine.groupBy({ by: ['partnerId'], where: { accountCode: { startsWith: '331' }, partnerType: 'SUPPLIER', partnerId: { in: [...new Set(inv.map((i) => i.supplierId))] } }, _sum: { debit: true } });
    const paidBy = new Map(paidRows.map((p) => [p.partnerId, p._sum.debit ?? 0n]));
    for (const i of inv) {
      const p = paidBy.get(i.supplierId) ?? 0n;
      const cover = p >= i.total ? i.total : p;
      paidBy.set(i.supplierId, p - cover);
      const left = i.total - cover;
      if (left > 0n && D(i.dueDate) <= end) items.push({ propertyId: i.propertyId, date: D(i.dueDate), amount: -left, kind: 'AP', label: `${i.supplier.name} ${i.invoiceNo}`, overdue: D(i.dueDate) < today });
    }
    // 5. Tiền thuê mặt bằng: trả hằng tháng vào ngày của ngày bắt đầu hợp đồng, theo bậc tăng giá / tăng đều, bỏ tháng còn miễn tiền thuê (Phase 127);
    //    hợp đồng có % doanh thu cộng thêm phần % doanh thu của tháng đã trích gần nhất (ước tính)
    const leases = await this.prisma.propertyLease.findMany({ where: { propertyId: { in: pids }, isActive: true, endDate: { gte: toDbDate(today) } }, include: { accruals: { orderBy: { month: 'desc' }, take: 1, select: { revenueShare: true, month: true } } } });
    for (const l of leases) {
      const t = leaseTerms(l);
      const share = l.revenueShareBp > 0 ? (l.accruals[0]?.revenueShare ?? 0n) : 0n;
      for (const d of monthlyDates(+t.startDate.slice(8), today, end)) {
        if (d < t.startDate || d > t.endDate) continue;
        const rent = LeaseAccrualService.cashRentOn(t, d) + share;
        if (rent > 0n) items.push({ propertyId: l.propertyId, date: d, amount: -rent, kind: 'LEASE', label: `Thuê ${l.lessor}${share > 0n ? ` (gồm % doanh thu ước theo tháng ${l.accruals[0]!.month.slice(5)}/${l.accruals[0]!.month.slice(0, 4)})` : ''}` });
      }
    }
    // 6. Lương: bảng lương đã duyệt chưa trả trả ngay; các tháng sau ước bằng bảng lương gần nhất (thực lĩnh + BH doanh nghiệp)
    const payDay = day(process.env.PAYROLL_PAY_DAY, 5);
    for (const pid of pids) {
      const runs = await this.prisma.payrollRun.findMany({ where: { propertyId: pid, cancelledAt: null, status: { not: PayrollStatus.DRAFT } }, orderBy: { month: 'desc' }, take: 3 });
      const unpaid = runs.filter((r) => !r.paidAt);
      for (const r of unpaid) items.push({ propertyId: pid, date: today, amount: -(r.net + r.employerCost), kind: 'PAYROLL', label: `Lương ${r.month} (đã duyệt, chưa trả)`, overdue: true });
      const last = runs[0];
      if (!last) continue;
      for (const d of monthlyDates(payDay, addDays(today, 1), end)) {
        const forMonth = d.slice(0, 7) > last.month;
        if (forMonth && !unpaid.some((r) => r.month === d.slice(0, 7))) items.push({ propertyId: pid, date: d, amount: -(last.net + last.employerCost), kind: 'PAYROLL', label: `Lương ước tính (theo ${last.month})` });
      }
    }
    // 7. Thuế GTGT và TNDN tạm nộp (Phase 152): giữ tiền theo từng kỳ chưa hoàn tất trên lịch nghĩa vụ, đúng hạn nộp của kỳ,
    //    chia cho các cơ sở của pháp nhân theo phần phát sinh; kỳ quá hạn còn mở dồn vào hôm nay
    for (const m of await this.tax.earmarks(today, end, pids)) {
      const label = `${STATUTORY_LABEL[m.kind]} kỳ ${periodLabel(m.period)} (hạn ${fmtDate(m.dueDate)}${m.estimated ? ', tạm tính đến hôm nay' : ''})`;
      for (const [pid, amt] of m.byProperty) {
        if (amt > 0n && pids.includes(pid)) items.push({ propertyId: pid, date: m.dueDate < today ? today : m.dueDate, amount: -amt, kind: 'TAX', label, overdue: m.dueDate < today });
      }
    }
    //    Thuế nhà thầu nộp thay (3338): số dư hiện tại nộp ngày TAX_PAY_DAY tháng sau
    const fct = await this.prisma.glLine.groupBy({ by: ['propertyId'], where: { propertyId: { in: pids }, accountCode: { startsWith: '3338' }, postingDate: { lte: toDbDate(today) } }, _sum: { debit: true, credit: true } });
    const taxDay = monthlyDates(day(process.env.TAX_PAY_DAY, 20), addDays(`${today.slice(0, 7)}-01` as IsoDate, 32), end)[0];
    for (const t of fct) {
      const bal = (t._sum.credit ?? 0n) - (t._sum.debit ?? 0n);
      if (bal > 0n && t.propertyId && taxDay) items.push({ propertyId: t.propertyId, date: taxDay, amount: -bal, kind: 'TAX', label: 'Thuế nhà thầu nộp thay (số dư hiện tại)' });
    }
    return items;
  }

  async forecast(u: AuthUser, startIn?: string) {
    const today = (startIn && /^\d{4}-\d{2}-\d{2}$/.test(startIn) ? startIn : todayVN()) as IsoDate;
    const props = await this.scope(u);
    if (!props.length) throw new BadRequestException('Bạn không quản lý cơ sở nào');
    const pids = props.map((p) => p.id);
    const start = weekStart(today);
    const end = addDays(start, WEEKS * 7 - 1);
    const [items, cash, orgs] = await Promise.all([
      this.items(pids, today, end),
      this.prisma.glLine.groupBy({ by: ['propertyId'], where: { propertyId: { in: pids }, OR: [{ accountCode: { startsWith: '111' } }, { accountCode: { startsWith: '112' } }], postingDate: { lte: toDbDate(today) } }, _sum: { debit: true, credit: true } }),
      this.prisma.organization.findMany({ select: { id: true, name: true, minCashReserve: true } }),
    ]);
    const open = new Map(cash.map((c) => [c.propertyId, (c._sum.debit ?? 0n) - (c._sum.credit ?? 0n)]));
    const perProperty = props.map((p) => {
      const rows = project(start, open.get(p.id) ?? 0n, items.filter((i) => i.propertyId === p.id));
      return { propertyId: p.id, name: p.name, organizationId: p.organizationId, reserve: p.minCashReserve, rows, breach: firstBreach(rows, p.minCashReserve) };
    });
    // pháp nhân: cộng các cơ sở cùng pháp nhân (chỉ khi người xem thấy hết các cơ sở của pháp nhân đó)
    const all = await this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED } }, select: { id: true, organizationId: true } });
    const mainReserve = process.env.COMPANY_MIN_CASH_RESERVE && /^\d+$/.test(process.env.COMPANY_MIN_CASH_RESERVE) ? BigInt(process.env.COMPANY_MIN_CASH_RESERVE) : null;
    const entities = [...new Set(props.map((p) => p.organizationId ?? MAIN))].flatMap((key) => {
      const members = all.filter((p) => (p.organizationId ?? MAIN) === key).map((p) => p.id);
      if (!members.every((m) => pids.includes(m))) return [];
      const org = orgs.find((o) => o.id === key);
      const rows = project(start, members.reduce((a, m) => a + (open.get(m) ?? 0n), 0n), items.filter((i) => members.includes(i.propertyId)));
      const reserve = key === MAIN ? mainReserve : org?.minCashReserve ?? null;
      return [{ organizationId: key === MAIN ? null : key, name: key === MAIN ? 'Công ty chính' : org?.name ?? key, properties: members, reserve, rows, breach: firstBreach(rows, reserve) }];
    });
    const warnings = [
      ...perProperty.filter((p) => p.breach).map((p) => ({ level: 'PROPERTY' as const, id: p.propertyId, name: p.name, ...p.breach! })),
      ...entities.filter((e) => e.breach).map((e) => ({ level: 'ENTITY' as const, id: e.organizationId ?? 'MAIN', name: e.name, ...e.breach! })),
    ];
    return { asOf: today, start, end, weeks: WEEKS, perProperty, entities, warnings, items: items.sort((a, b) => a.date.localeCompare(b.date)) };
  }

  /** Cảnh báo thanh khoản rút gọn cho bảng điều hành */
  async warnings(u: AuthUser) {
    try {
      return (await this.forecast(u)).warnings;
    } catch {
      return [];
    }
  }

  async setReserve(target: { propertyId?: string; organizationId?: string }, amount: string | null, u: AuthUser) {
    const v = amount === null ? null : BigInt(amount);
    return this.prisma.$transaction(async (tx) => {
      if (target.propertyId) {
        const before = await tx.property.findUniqueOrThrow({ where: { id: target.propertyId }, select: { minCashReserve: true } });
        await tx.property.update({ where: { id: target.propertyId }, data: { minCashReserve: v } });
        await this.audit.log(tx, { actor: u.username, propertyId: target.propertyId, action: 'finance.cash_reserve', entity: 'property', entityId: target.propertyId, before, after: { minCashReserve: v } });
      } else if (target.organizationId) {
        const before = await tx.organization.findUniqueOrThrow({ where: { id: target.organizationId }, select: { minCashReserve: true } });
        await tx.organization.update({ where: { id: target.organizationId }, data: { minCashReserve: v } });
        await this.audit.log(tx, { actor: u.username, action: 'finance.cash_reserve', entity: 'organization', entityId: target.organizationId, before, after: { minCashReserve: v } });
      } else throw new BadRequestException('Chọn cơ sở hoặc pháp nhân');
      return { ok: true };
    });
  }
}
