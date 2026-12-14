import { revokeAllSessionsTx } from '../auth/session-store';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EmploymentStatus, OrgUnit, Prisma, Role, ScPeriodStatus } from '@lc/db';
import { DEFAULT_DEPT_WEIGHT_BP, fromDbDate, scPoints, splitPool, HQ_DEPARTMENTS, PROPERTY_DEPARTMENTS, deptName, standardTitle, validateOrg, verifiedMinutes, type ScBasis } from '@lc/shared';
import { can, hasChainPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { LedgerService } from '../accounting/ledger.service';
import { CreateEmployeeDto, CreatePeriodDto, UpdateEmployeeDto, UpdateEntriesDto } from './dto';

/** Trường cá nhân chỉ trả qua route hồ sơ (@Sensitive) */
export const SENSITIVE_OMIT = { birthDate: true, idNumber: true, idIssuedOn: true, address: true, email: true, taxCode: true, insuranceNo: true, bankName: true, bankAccount: true, gender: true, dependents: true } as const;
const day = (s: string) => new Date(`${s}T00:00:00Z`);
function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1));
  const to = new Date(Date.UTC(y, m, 1)); // ngày đầu tháng sau (không tính)
  return { from, to, days: Math.round((to.getTime() - from.getTime()) / 86400_000) };
}
/** Số ngày làm việc tối đa của nhân viên trong tháng (giao giữa thời gian làm việc và tháng) */
function eligibleDays(e: { startDate: Date; endDate: Date | null }, from: Date, to: Date) {
  const a = Math.max(e.startDate.getTime(), from.getTime());
  const b = Math.min(e.endDate ? e.endDate.getTime() + 86400_000 : to.getTime(), to.getTime());
  return Math.max(0, Math.round((b - a) / 86400_000));
}
const tenths = (d: Prisma.Decimal | number) => BigInt(Math.round(Number(d) * 10));

/**
 * Nhân sự tối thiểu và chia quỹ phí phục vụ 5% theo tháng:
 * quỹ = phí phục vụ trên các dòng folio của cơ sở đã qua Night Audit trong tháng (gồm cả giảm trừ, điều chỉnh),
 * trừ phần giữ lại; điểm mỗi người = hệ số bậc × ngày công × KPI; tiền = quỹ × điểm / tổng điểm, chia theo số dư lớn nhất nên tổng khớp từng đồng.
 */
@Injectable()
export class HrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly realtime: RealtimeGateway,
  ) {}

  // ------------------------------------------------------------ nhân viên

  grades() {
    return this.prisma.scGrade.findMany({ orderBy: { coefBp: 'asc' } });
  }

  /** Nhân sự văn phòng điều hành chỉ người có quyền hồ sơ nhân viên toàn chuỗi mới xem, sửa (quản lý cơ sở trả lương không thấy) */
  employees(propertyId: string, u?: AuthUser) {
    const hideHq = u ? !hasChainPerm(u, 'HR.EMPLOYEE') : false;
    return this.prisma.employee.findMany({ where: { propertyId, ...(hideHq ? { orgUnit: OrgUnit.PROPERTY } : {}) }, include: { grade: true }, omit: SENSITIVE_OMIT, orderBy: [{ status: 'asc' }, { orgLevel: 'asc' }, { department: 'asc' }, { fullName: 'asc' }] });
  }

  /** 15/12: danh sách khối văn phòng điều hành (mọi đơn vị trả lương), chỉ người có quyền hồ sơ nhân viên toàn chuỗi */
  async hqEmployees(u: AuthUser) {
    if (!hasChainPerm(u, 'HR.EMPLOYEE')) throw new ForbiddenException('Chỉ nhân sự toàn chuỗi xem được khối văn phòng điều hành');
    return this.prisma.employee.findMany({ where: { orgUnit: OrgUnit.HQ }, include: { grade: true }, omit: SENSITIVE_OMIT, orderBy: [{ status: 'asc' }, { orgLevel: 'asc' }, { department: 'asc' }, { fullName: 'asc' }] });
  }

  /**
   * 14/12: sơ đồ tổ chức. Văn phòng điều hành theo phòng ban (chỉ người có quyền hồ sơ toàn chuỗi thấy),
   * mỗi cơ sở: quản lý cơ sở, rồi từng bộ phận với người phụ trách và nhân viên. Không trả dữ liệu cá nhân.
   */
  async orgStructure(u: AuthUser) {
    const canHq = hasChainPerm(u, 'HR.EMPLOYEE');
    const props = (await this.prisma.property.findMany({ where: { status: { not: 'CLOSED' } }, select: { id: true, name: true, shortName: true }, orderBy: { id: 'asc' } }))
      .filter((p) => can(u, [Role.MANAGER, Role.ACCOUNTANT, Role.HR], p.id));
    const emps = await this.prisma.employee.findMany({
      where: { status: { not: EmploymentStatus.TERMINATED }, OR: [{ orgUnit: OrgUnit.PROPERTY, propertyId: { in: props.map((p) => p.id) } }, ...(canHq ? [{ orgUnit: OrgUnit.HQ }] : [])] },
      select: { id: true, code: true, fullName: true, position: true, department: true, orgUnit: true, orgLevel: true, status: true, propertyId: true },
      orderBy: [{ orgLevel: 'asc' }, { fullName: 'asc' }],
    });
    type E = (typeof emps)[number];
    const person = (e: E) => ({ id: e.id, code: e.code, fullName: e.fullName, position: e.position, level: e.orgLevel, status: e.status, propertyId: e.propertyId });
    const group = (list: E[], catalog: readonly { code: string; name: string }[]) => {
      const codes = [...catalog.map((d) => d.code), ...[...new Set(list.map((e) => e.department))].filter((c) => !catalog.some((d) => d.code === c)).sort()];
      return codes.map((code) => {
        const m = list.filter((e) => e.department === code);
        return { code, name: deptName(code), heads: m.filter((e) => e.orgLevel !== 'STAFF').map(person), staff: m.filter((e) => e.orgLevel === 'STAFF').map(person), total: m.length };
      });
    };
    const hqList = emps.filter((e) => e.orgUnit === OrgUnit.HQ);
    return {
      hq: canHq ? { total: hqList.length, departments: group(hqList, HQ_DEPARTMENTS) } : null,
      properties: props.map((p) => {
        const list = emps.filter((e) => e.orgUnit === OrgUnit.PROPERTY && e.propertyId === p.id);
        return {
          id: p.id, name: p.name, shortName: p.shortName, total: list.length,
          managers: list.filter((e) => e.orgLevel === 'MANAGER').map(person),
          departments: group(list.filter((e) => e.orgLevel !== 'MANAGER'), PROPERTY_DEPARTMENTS.filter((d) => d.code !== 'MGMT')),
        };
      }),
    };
  }

  async createEmployee(propertyId: string, dto: CreateEmployeeDto, u: AuthUser) {
    const unit = dto.orgUnit ?? OrgUnit.PROPERTY;
    const level = dto.orgLevel ?? 'STAFF';
    const bad = validateOrg(unit, level, dto.department);
    if (bad) throw new BadRequestException(bad);
    if (unit === OrgUnit.HQ && !hasChainPerm(u, 'HR.EMPLOYEE')) throw new ForbiddenException('Chỉ nhân sự toàn chuỗi thêm được nhân viên văn phòng điều hành');
    const grade = await this.prisma.scGrade.findUnique({ where: { code: dto.gradeCode } });
    if (!grade) throw new BadRequestException('Không có bậc ' + dto.gradeCode);
    if (await this.prisma.employee.findUnique({ where: { code: dto.code } })) throw new ConflictException('Mã nhân viên đã có');
    const position = dto.position?.trim() || standardTitle(unit, level, dto.department);
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.employee.create({
        data: { code: dto.code, fullName: dto.fullName, propertyId, department: dto.department, position, orgUnit: unit, orgLevel: level, gradeId: grade.id, phone: dto.phone, startDate: day(dto.startDate), userId: dto.userId },
        include: { grade: true },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hr.employee.create', entity: 'employee', entityId: e.id, after: { code: e.code, orgUnit: e.orgUnit, orgLevel: e.orgLevel, department: e.department, position: e.position, grade: grade.code }, sensitive: true });
      return e;
    });
  }

  async updateEmployee(id: string, dto: UpdateEmployeeDto, u: AuthUser) {
    const revoked: string[] = [];
    const out = await this.prisma.$transaction(async (tx) => {
      const before = await tx.employee.findUnique({ where: { id }, include: { grade: true } });
      if (!before) throw new NotFoundException('Không có nhân viên');
      let gradeId: string | undefined;
      if (dto.gradeCode) {
        const g = await tx.scGrade.findUnique({ where: { code: dto.gradeCode } });
        if (!g) throw new BadRequestException('Không có bậc ' + dto.gradeCode);
        gradeId = g.id;
      }
      if ((before.orgUnit === OrgUnit.HQ || dto.orgUnit === OrgUnit.HQ) && !hasChainPerm(u, 'HR.EMPLOYEE')) throw new ForbiddenException('Chỉ nhân sự toàn chuỗi sửa được nhân viên văn phòng điều hành');
      // Đổi khối, cấp hoặc bộ phận thì kiểm lại tổ hợp. Chỉ sửa trạng thái / bậc thì không bắt hồ sơ cũ (bộ phận nhập tự do) phải chuẩn hoá.
      const orgChanged = dto.orgUnit !== undefined || dto.orgLevel !== undefined || dto.department !== undefined;
      const unit = dto.orgUnit ?? before.orgUnit;
      const level = dto.orgLevel ?? before.orgLevel;
      const dept = dto.department ?? before.department;
      if (orgChanged) {
        const bad = validateOrg(unit, level, dept);
        if (bad) throw new BadRequestException(bad);
      }
      const { gradeCode: _g, endDate, ...rest } = dto;
      // đổi cấp / bộ phận mà không ghi chức danh riêng thì dùng chức danh chuẩn
      if (orgChanged && rest.position === undefined) rest.position = standardTitle(unit, level, dept);
      const e = await tx.employee.update({ where: { id }, data: { ...rest, gradeId, endDate: endDate ? day(endDate) : undefined }, include: { grade: true } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.employee.update', entity: 'employee', entityId: id, before: { grade: before.grade.code, status: before.status, orgUnit: before.orgUnit, orgLevel: before.orgLevel, department: before.department, position: before.position }, after: { grade: e.grade.code, status: e.status, orgUnit: e.orgUnit, orgLevel: e.orgLevel, department: e.department, position: e.position, endDate }, sensitive: true });
      // Quy định phân quyền: nghỉ việc thì khoá vĩnh viễn tài khoản phần mềm gắn với nhân viên.
      // Phase 66: tạm đình chỉ cũng khoá ngay (mở lại bằng "Mở khoá tài khoản" khi hết đình chỉ); mọi phiên, socket bị ngắt,
      // lịch ca từ hôm nay trở đi bị gỡ để không ai xếp ca / chấm công cho người đã nghỉ.
      const out = e.status === EmploymentStatus.TERMINATED || e.status === EmploymentStatus.SUSPENDED;
      if (out && before.status !== e.status) {
        const label = e.status === EmploymentStatus.TERMINATED ? 'Nghỉ việc' : 'Tạm đình chỉ';
        if (e.userId) {
          const acc = await tx.user.findUnique({ where: { id: e.userId } });
          if (acc?.isActive) {
            await tx.user.update({ where: { id: acc.id }, data: { isActive: false, lockReason: `${label} (${e.code})`, lockedAt: new Date(), lockedBy: u.username, tokenVersion: { increment: 1 } } });
            await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'user.lock', entity: 'user', entityId: acc.id, after: { reason: label, employee: e.code }, sensitive: true });
          } else if (acc) {
            await tx.user.update({ where: { id: acc.id }, data: { tokenVersion: { increment: 1 } } });
          }
          await revokeAllSessionsTx(tx, e.userId, u.username, `${label} (${e.code})`);
          revoked.push(e.userId);
        }
        const today = new Date(new Date().toISOString().slice(0, 10));
        const removed = await tx.rosterEntry.deleteMany({ where: { employeeId: e.id, date: { gte: today } } });
        await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.employee.offboard', entity: 'employee', entityId: e.id, after: { status: e.status, rosterRemoved: removed.count, account: e.userId ? 'locked' : 'none' }, sensitive: true });
      }
      return e;
    });
    for (const id of revoked) this.realtime.disconnectUser(id);
    return out;
  }

  // ------------------------------------------------------------ kỳ chia SC

  periods(propertyId: string) {
    return this.prisma.scPeriod.findMany({ where: { propertyId }, orderBy: { month: 'desc' } });
  }

  async createPeriod(propertyId: string, dto: CreatePeriodDto, u: AuthUser) {
    if (!(await this.prisma.property.findUnique({ where: { id: propertyId } }))) throw new NotFoundException('Không có cơ sở');
    const { from, to } = monthRange(dto.month);
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const p = await tx.scPeriod.create({ data: { propertyId, month: dto.month, retainBp: Math.round((dto.retainPct ?? 0) * 100), basis: dto.basis ?? 'DAYS', createdBy: u.username } });
        const staff = await tx.employee.findMany({
          // văn phòng điều hành không chia phí phục vụ của khách sạn trả lương
          where: { propertyId, orgUnit: OrgUnit.PROPERTY, status: { not: EmploymentStatus.TERMINATED }, startDate: { lt: to }, OR: [{ endDate: null }, { endDate: { gte: from } }] },
          include: { grade: true },
        });
        // nhân viên đã nghỉ việc nhưng còn làm trong tháng vẫn được chia
        const left = await tx.employee.findMany({ where: { propertyId, orgUnit: OrgUnit.PROPERTY, status: EmploymentStatus.TERMINATED, startDate: { lt: to }, endDate: { gte: from } }, include: { grade: true } });
        for (const e of [...staff, ...left]) {
          await tx.scEntry.create({ data: { periodId: p.id, employeeId: e.id, coefBp: e.grade.coefBp, workDays: eligibleDays(e, from, to), kpiBp: 10000 } });
        }
        await this.compute(tx, p.id);
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'sc.period.create', entity: 'sc_period', entityId: p.id, after: { month: dto.month, retainBp: p.retainBp, basis: p.basis, staff: staff.length + left.length } });
        return p.id;
      });
      return this.get(id);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException(`Đã có kỳ chia SC tháng ${dto.month}`);
      throw e;
    }
  }

  async updateEntries(id: string, dto: UpdateEntriesDto, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lockDraft(tx, id);
      for (const e of dto.entries) {
        if (Math.round(e.workDays * 2) !== e.workDays * 2) throw new BadRequestException('Ngày công theo bước 0,5');
        const r = await tx.scEntry.updateMany({ where: { periodId: id, employeeId: e.employeeId }, data: { workDays: e.workDays, kpiBp: e.kpiPct * 100, note: e.note } });
        if (!r.count) throw new BadRequestException('Nhân viên không thuộc kỳ chia này');
      }
      await this.compute(tx, id);
      await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: 'sc.entries.update', entity: 'sc_period', entityId: id, after: dto.entries });
    });
    return this.get(id);
  }

  async recompute(id: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockDraft(tx, id);
      await this.compute(tx, id);
    });
    return this.get(id);
  }

  /** Duyệt: chỉ khi mọi ngày trong tháng đã qua Night Audit, để quỹ không còn thay đổi. */
  async approve(id: string, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lockDraft(tx, id);
      const prop = await tx.property.findUniqueOrThrow({ where: { id: p.propertyId } });
      const { to } = monthRange(p.month);
      if (prop.businessDate < to) throw new ConflictException(`Tháng ${p.month} chưa chốt sổ hết (ngày kinh doanh hiện tại ${fromDbDate(prop.businessDate)}), chưa duyệt được`);
      // Phase 138: chia theo giờ công thì bảng công tháng phải khoá (giờ công đã xác nhận)
      if (p.basis === 'HOURS') {
        const ts = await tx.timesheetPeriod.findUnique({ where: { propertyId_month: { propertyId: p.propertyId, month: p.month } } });
        if (!ts?.lockedAt) throw new ConflictException({ statusCode: 409, code: 'TIMESHEET_NOT_LOCKED', message: `Bảng công tháng ${p.month.slice(5)}/${p.month.slice(0, 4)} chưa khoá: khoá bảng công trước khi duyệt chia theo giờ công` });
      }
      const c = await this.compute(tx, id);
      if ((c.pool > 0n || c.tipCollected > 0n) && c.totalPoints === 0n) throw new ConflictException(p.basis === 'HOURS' ? 'Chưa có giờ công nào để chia' : 'Chưa có ngày công nào để chia');
      await tx.scPeriod.update({ where: { id }, data: { status: ScPeriodStatus.APPROVED, approvedAt: new Date(), approvedBy: u.username } });
      // tip điện tử của tháng gắn vào kỳ này (sau đó không huỷ được)
      await tx.guestTip.updateMany({ where: { propertyId: p.propertyId, businessDate: { gte: monthRange(p.month).from, lt: to }, voidedAt: null, periodId: null }, data: { periodId: id } });
      // Ghi sổ: quỹ phí phục vụ và tip thu hộ chuyển thành khoản phải trả người lao động, ngày cuối tháng
      if (c.pool > 0n || c.tipCollected > 0n) {
        const last = new Date(to.getTime() - 86400_000).toISOString().slice(0, 10);
        const mm = `${p.month.slice(5)}/${p.month.slice(0, 4)}`;
        const lines = [
          ...(c.pool > 0n ? [{ account: '3388', debit: c.pool, description: `Quỹ phí phục vụ tháng ${mm}` }, { account: '334', credit: c.pool, description: `Quỹ phí phục vụ tháng ${mm}` }] : []),
          ...(c.tipCollected > 0n ? [{ account: '3388', debit: c.tipCollected, description: `Tip điện tử của khách tháng ${mm}` }, { account: '334', credit: c.tipCollected, description: `Tip điện tử của khách tháng ${mm}` }] : []),
        ];
        await this.ledger.postTx(tx, {
          voucherType: 'TH',
          postingDate: last,
          propertyId: p.propertyId,
          description: `Phân bổ quỹ phí phục vụ${c.tipCollected > 0n ? ' và tip' : ''} tháng ${mm} cho nhân viên`,
          source: 'SC_POOL',
          sourceRef: `SC:${id}`,
          actor: u.username,
          lines,
        });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: 'sc.period.approve', entity: 'sc_period', entityId: id, after: { pool: c.pool, collected: c.collected, basis: p.basis, tipCollected: c.tipCollected, tipPool: c.tipPool } });
    });
    return this.get(id);
  }

  async get(id: string) {
    const p = await this.prisma.scPeriod.findUnique({
      where: { id },
      include: { entries: { include: { employee: { select: { code: true, fullName: true, department: true, position: true, status: true, grade: { select: { code: true, name: true } } } } }, orderBy: [{ employee: { department: 'asc' } }, { employee: { fullName: 'asc' } }] } },
    });
    if (!p) throw new NotFoundException('Không có kỳ chia');
    return { ...p, retained: p.collected > 0n ? p.collected - p.pool : 0n, entries: p.entries.map((e) => ({ ...e, workDays: Number(e.workDays) })) };
  }

  /** File chia SC cho kế toán lương: UTF-8 có BOM để Excel đọc đúng tiếng Việt, kèm bút toán gợi ý Nợ 3388 / Có 334. */
  async exportCsv(id: string) {
    const p = await this.get(id);
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [
      ['Mã NV', 'Họ tên', 'Bộ phận', 'Chức danh', 'Bậc', 'Hệ số', p.basis === 'HOURS' ? 'Giờ công' : 'Ngày công', 'Vắng không phép', 'Trọng số bộ phận', 'KPI %', 'Điểm', 'Số tiền SC (VND)', 'Tip (VND)', 'Trong đó tip đích danh', 'Tổng chịu thuế TNCN', 'Ghi chú'],
      ...p.entries.map((e) => [e.employee.code, e.employee.fullName, e.employee.department, e.employee.position, e.employee.grade.code, (e.coefBp / 10000).toFixed(2), p.basis === 'HOURS' ? Math.round(e.workMinutes / 6) / 10 : e.workDays, e.absentDays, p.basis === 'HOURS' ? (e.deptWeightBp / 10000).toFixed(2) : '', e.kpiBp / 100, e.points, e.amount, e.tipAmount, e.tipDirect, e.amount + e.tipAmount, e.note ?? '']),
      [],
      ['Cách chia', p.basis === 'HOURS' ? 'Theo giờ công đã chấm (bảng công đã khoá)' : 'Theo ngày công'],
      ['Phí phục vụ thu trong tháng', '', '', '', '', '', '', '', '', '', '', p.collected],
      ['Giữ lại', `${p.retainBp / 100}%`, '', '', '', '', '', '', '', '', '', p.retained],
      ['Tổng chia SC', '', '', '', '', '', '', '', '', '', p.totalPoints, p.pool],
      ['Tip điện tử trong tháng', '', '', '', '', '', '', '', '', '', '', '', p.tipCollected, p.tipDirect],
      ['Bút toán gợi ý', 'Nợ 3388 / Có 334', '', '', '', '', '', '', '', '', '', p.pool + p.tipCollected],
    ];
    return {
      grid: rows as unknown[][],
      month: p.month,
      propertyId: p.propertyId,
      filename: `SC_${p.propertyId}_${p.month}${p.status === ScPeriodStatus.DRAFT ? '_NHAP' : ''}.csv`,
      body: '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n',
    };
  }

  private async compute(tx: Tx, id: string) {
    const p = await tx.scPeriod.findUniqueOrThrow({ where: { id }, include: { entries: { orderBy: { id: 'asc' }, include: { employee: { select: { department: true } } } } } });
    const { from, to } = monthRange(p.month);
    const agg = await tx.folioLine.aggregate({ where: { propertyId: p.propertyId, businessDate: { gte: from, lt: to }, nightAuditId: { not: null } }, _sum: { serviceCharge: true } });
    const collected = agg._sum.serviceCharge ?? 0n;
    const pool = collected > 0n ? collected - (collected * BigInt(p.retainBp)) / 10000n : 0n;
    const basis = p.basis as ScBasis;
    // Phase 138: giờ công đã chấm (ngày có mặt), ngày vắng không phép, trọng số bộ phận lấy lại mỗi lần tính cho tới khi duyệt
    const extra = new Map<string, { workMinutes: number; absentDays: number; deptWeightBp: number }>();
    if (basis === 'HOURS') {
      const weights = new Map((await tx.scDeptWeight.findMany({ where: { propertyId: p.propertyId } })).map((w) => [w.department, w.weightBp]));
      const att = await tx.attendance.findMany({ where: { employeeId: { in: p.entries.map((e) => e.employeeId) }, date: { gte: from, lt: to } }, select: { employeeId: true, status: true, workedMinutes: true, workDays: true } });
      for (const e of p.entries) {
        const v = verifiedMinutes(att.filter((a) => a.employeeId === e.employeeId).map((a) => ({ status: a.status, workedMinutes: a.workedMinutes, workDays: Number(a.workDays) })));
        extra.set(e.id, { workMinutes: v.minutes, absentDays: v.absentDays, deptWeightBp: weights.get(e.employee.department) ?? DEFAULT_DEPT_WEIGHT_BP });
      }
    }
    const points = p.entries.map((e) => {
      const x = extra.get(e.id);
      return scPoints({ employeeId: e.employeeId, coefBp: e.coefBp, deptWeightBp: x?.deptWeightBp ?? e.deptWeightBp, workMinutes: x?.workMinutes ?? e.workMinutes, workDaysTenths: tenths(e.workDays), kpiBp: e.kpiBp }, basis);
    });
    const tips = await tx.guestTip.findMany({ where: { propertyId: p.propertyId, businessDate: { gte: from, lt: to }, voidedAt: null }, select: { amount: true, employeeId: true } });
    const split = splitPool(p.entries.map((e, i) => ({ employeeId: e.employeeId, points: points[i] })), pool, tips);
    for (const [i, e] of p.entries.entries()) {
      const r = split.rows[i];
      await tx.scEntry.update({ where: { id: e.id }, data: { points: r.points, amount: r.amount, tipAmount: r.tipAmount, tipDirect: r.tipDirect, ...(extra.get(e.id) ?? {}) } });
    }
    await tx.scPeriod.update({ where: { id }, data: { collected, pool, totalPoints: split.totalPoints, tipCollected: split.tipCollected, tipPool: split.tipPool, tipDirect: split.tipDirect, computedAt: new Date() } });
    return { collected, pool, totalPoints: split.totalPoints, tipCollected: split.tipCollected, tipPool: split.tipPool };
  }

  private async lockDraft(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM sc_periods WHERE id = ${id}::uuid FOR UPDATE`;
    const p = await tx.scPeriod.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không có kỳ chia');
    if (p.status !== ScPeriodStatus.DRAFT) throw new ConflictException('Kỳ chia đã duyệt, không sửa được');
    return p;
  }
}
