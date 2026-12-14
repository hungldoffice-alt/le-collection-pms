import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AttendanceStatus, ContractStatus, EmploymentStatus, LeaveStatus, OrgUnit, Prisma, Role, RosterKind, type Shift } from '@lc/db';
import { addDays, fromDbDate, maskIdNumber, toDbDate, type IsoDate } from '@lc/shared';
import { AuthUser, can, hasChainPerm, hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { checkpointCode, clockAllowed, nightMinutesBetween, normBssid, overtimeRequested, verifyCheckpoint } from './labor';
import type { AttendanceCodeDto, AttendanceDto, ClockPolicyDto, DecideOtDto, ContractDto, CopyWeekDto, LeaveRequestDto, ProfileDto, RosterDto, ShiftDto, UpdateShiftDto } from './dto';
import { readXlsxGrids } from '../common/xlsx-grid';
import { norm } from '../payroll/import';
import { parseAttendanceSheet, type AttendanceSheet } from './attendance-import';

/** Xem nhân sự: quản lý, kế toán, nhân sự. Sửa: quản lý, nhân sự. */
export const HR_VIEW: Role[] = [Role.MANAGER, Role.ACCOUNTANT, Role.HR];
export const HR_EDIT: Role[] = [Role.MANAGER, Role.HR];
/** Giờ Việt Nam (UTC+7), không đổi giờ mùa hè */
const TZ_MS = 7 * 3600_000;
const D = Prisma.Decimal;

const iso = (d: string) => d.slice(0, 10) as IsoDate;
const hm = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Thời điểm UTC của giờ HH:MM địa phương ngày date */
const at = (date: IsoDate, time: string, plusDays = 0) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + plusDays) + hm(time) * 60_000 - TZ_MS);
/** Ngày địa phương của một thời điểm */
export const localDate = (t: Date) => new Date(t.getTime() + TZ_MS).toISOString().slice(0, 10) as IsoDate;
const localTime = (t: Date) => new Date(t.getTime() + TZ_MS).toISOString().slice(11, 16);
const daysBetween = (a: IsoDate, b: IsoDate) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);
const monthOf = (d: IsoDate) => d.slice(0, 7);
export function monthBounds(month: string) {
  const from = `${month}-01` as IsoDate;
  const [y, m] = month.split('-').map(Number);
  const to = addDays(`${m === 12 ? y + 1 : y}-${String((m % 12) + 1).padStart(2, '0')}-01` as IsoDate, -1);
  return { from, to };
}

/** Lịch ca của một ngày: giờ bắt đầu/kết thúc (UTC), số phút theo kế hoạch đã trừ nghỉ giữa ca */
export function shiftWindow(s: Pick<Shift, 'startTime' | 'endTime' | 'breakMinutes'>, date: IsoDate) {
  const overnight = hm(s.endTime) <= hm(s.startTime);
  const start = at(date, s.startTime);
  const end = at(date, s.endTime, overnight ? 1 : 0);
  return { start, end, planned: Math.round((end.getTime() - start.getTime()) / 60_000) - s.breakMinutes };
}

/**
 * Tính phút đi muộn, về sớm, phút làm và số công từ giờ vào/ra so với ca.
 * Số công: làm đủ (thiếu không quá 60 phút) = công của ca; từ một nửa trở lên = nửa công của ca; dưới một nửa = 0.
 */
export function evaluate(shift: Pick<Shift, 'startTime' | 'endTime' | 'breakMinutes' | 'workDays'> | null, date: IsoDate, checkIn: Date | null, checkOut: Date | null) {
  if (!checkIn || !checkOut) return { workedMinutes: 0, lateMinutes: shift && checkIn ? Math.max(0, Math.round((checkIn.getTime() - shiftWindow(shift, date).start.getTime()) / 60_000)) : 0, earlyMinutes: 0, workDays: new D(0) };
  const span = Math.round((checkOut.getTime() - checkIn.getTime()) / 60_000);
  if (!shift) {
    const worked = Math.max(0, span - (span > 360 ? 60 : 0));
    return { workedMinutes: worked, lateMinutes: 0, earlyMinutes: 0, workDays: new D(worked >= 420 ? 1 : worked >= 240 ? 0.5 : 0) };
  }
  const w = shiftWindow(shift, date);
  const late = Math.max(0, Math.round((checkIn.getTime() - w.start.getTime()) / 60_000));
  const early = Math.max(0, Math.round((w.end.getTime() - checkOut.getTime()) / 60_000));
  const inside = Math.round((Math.min(checkOut.getTime(), w.end.getTime()) - Math.max(checkIn.getTime(), w.start.getTime())) / 60_000);
  const worked = Math.max(0, inside - shift.breakMinutes);
  const full = new D(shift.workDays);
  const workDays = worked >= w.planned - 60 ? full : worked * 2 >= w.planned ? full.div(2) : new D(0);
  return { workedMinutes: worked, lateMinutes: late, earlyMinutes: early, workDays };
}

/**
 * Nhân sự theo Smile HR: hồ sơ, hợp đồng, ca và lịch phân ca, chấm công (tự chấm qua tài khoản hoặc nhập tay),
 * đơn nghỉ có duyệt (không tự duyệt đơn của mình), số dư phép năm, bảng công tháng và khoá kỳ công để tính lương.
 */
@Injectable()
export class WorkforceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private assert(u: AuthUser, propertyId: string, roles = HR_EDIT) {
    if (!can(u, roles, propertyId)) throw new ForbiddenException(`Bạn không có quyền nhân sự tại ${propertyId}`);
  }
  /** 14/12: hồ sơ, hợp đồng nhân sự văn phòng điều hành chỉ nhân sự toàn chuỗi xem, sửa */
  private assertHq(u: AuthUser, e: { orgUnit: string }) {
    if (e.orgUnit === 'HQ' && !hasChainPerm(u, 'HR.EMPLOYEE')) throw new ForbiddenException('Hồ sơ văn phòng điều hành chỉ nhân sự toàn chuỗi xem được');
  }
  private async employee(id: string) {
    const e = await this.prisma.employee.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Không có nhân viên');
    return e;
  }
  private async assertOpen(db: Tx | PrismaService, propertyId: string, date: IsoDate) {
    const p = await db.timesheetPeriod.findUnique({ where: { propertyId_month: { propertyId, month: monthOf(date) } } });
    if (p?.lockedAt) throw new ConflictException(`Bảng công tháng ${monthOf(date)} đã khoá`);
  }

  // ------------------------------------------------------------ hồ sơ, hợp đồng

  /**
   * Hồ sơ nhân viên. CCCD, mã số thuế, số BHXH, số tài khoản chỉ hiện đầy đủ với quyền HR.EMPLOYEE.PII (ghi nhật ký nhạy cảm
   * mỗi lần mở); người khác thấy 4 ký tự cuối, địa chỉ ẩn.
   */
  async profile(id: string, u: AuthUser) {
    const e = await this.prisma.employee.findUnique({ where: { id }, include: { grade: true, contracts: { orderBy: { startDate: 'desc' } } } });
    if (!e) throw new NotFoundException('Không có nhân viên');
    this.assertHq(u, e);
    if (hasPerm(u, 'HR.EMPLOYEE.PII', e.propertyId)) {
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.employee.pii_view', entity: 'employee', entityId: id, after: { code: e.code }, sensitive: true }));
      return { ...e, piiMasked: false };
    }
    return { ...e, idNumber: maskIdNumber(e.idNumber), taxCode: maskIdNumber(e.taxCode), insuranceNo: maskIdNumber(e.insuranceNo), bankAccount: maskIdNumber(e.bankAccount), address: null, piiMasked: true };
  }

  async updateProfile(id: string, dto: ProfileDto, u: AuthUser) {
    const e = await this.employee(id);
    this.assert(u, e.propertyId);
    this.assertHq(u, e);
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.employee.update({ where: { id }, data: { ...dto, birthDate: dto.birthDate ? toDbDate(iso(dto.birthDate)) : undefined, idIssuedOn: dto.idIssuedOn ? toDbDate(iso(dto.idIssuedOn)) : undefined } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.employee.profile', entity: 'employee', entityId: id, after: { fields: Object.keys(dto) }, sensitive: true });
      return n;
    });
  }

  async createContract(employeeId: string, dto: ContractDto, u: AuthUser) {
    const e = await this.employee(employeeId);
    this.assert(u, e.propertyId);
    this.assertHq(u, e);
    if (dto.endDate && dto.endDate < dto.startDate) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    if (dto.type !== 'INDEFINITE' && !dto.endDate) throw new BadRequestException('Hợp đồng có thời hạn cần ngày kết thúc');
    if (await this.prisma.employmentContract.findUnique({ where: { contractNo: dto.contractNo } })) throw new ConflictException(`Số hợp đồng ${dto.contractNo} đã có`);
    return this.prisma.$transaction(async (tx) => {
      const prev = await tx.employmentContract.findFirst({ where: { employeeId, status: ContractStatus.ACTIVE } });
      if (prev) {
        if (fromDbDate(prev.startDate) >= dto.startDate) throw new ConflictException(`Hợp đồng mới phải bắt đầu sau hợp đồng ${prev.contractNo}`);
        await tx.employmentContract.update({ where: { id: prev.id }, data: { status: ContractStatus.ENDED, endDate: toDbDate(addDays(iso(dto.startDate), -1)) } });
      }
      const c = await tx.employmentContract.create({
        data: { employeeId, contractNo: dto.contractNo, type: dto.type, startDate: toDbDate(iso(dto.startDate)), endDate: dto.endDate ? toDbDate(iso(dto.endDate)) : null, baseSalary: BigInt(dto.baseSalary), insuranceSalary: BigInt(dto.insuranceSalary), allowances: (dto.allowances ?? []) as object[], workDaysPerMonth: dto.workDaysPerMonth ?? 26, payBasis: dto.payBasis ?? 'MONTHLY', note: dto.note ?? null, createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.contract.create', entity: 'employment_contract', entityId: c.id, after: { contractNo: c.contractNo, type: c.type, replaced: prev?.contractNo ?? null }, sensitive: true });
      return c;
    });
  }

  async endContract(id: string, endDate: string, u: AuthUser) {
    const c = await this.prisma.employmentContract.findUnique({ where: { id }, include: { employee: true } });
    if (!c) throw new NotFoundException('Không có hợp đồng');
    this.assert(u, c.employee.propertyId);
    this.assertHq(u, c.employee);
    if (c.status !== ContractStatus.ACTIVE) throw new ConflictException('Hợp đồng đã kết thúc');
    if (endDate < fromDbDate(c.startDate)) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.employmentContract.update({ where: { id }, data: { status: ContractStatus.ENDED, endDate: toDbDate(iso(endDate)) } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.employee.propertyId, action: 'hr.contract.end', entity: 'employment_contract', entityId: id, after: { endDate }, sensitive: true });
      return n;
    });
  }

  // ------------------------------------------------------------ ca, lịch phân ca

  shifts(propertyId: string) {
    return this.prisma.shift.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { startTime: 'asc' }] });
  }

  async createShift(propertyId: string, dto: ShiftDto, u: AuthUser) {
    if (dto.startTime === dto.endTime) throw new BadRequestException('Giờ vào và giờ ra trùng nhau');
    if (await this.prisma.shift.findUnique({ where: { propertyId_code: { propertyId, code: dto.code } } })) throw new ConflictException(`Ca ${dto.code} đã có`);
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.shift.create({ data: { propertyId, code: dto.code, name: dto.name, startTime: dto.startTime, endTime: dto.endTime, breakMinutes: dto.breakMinutes ?? 0, workDays: new D(dto.workDays ?? 1) } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hr.shift.create', entity: 'shift', entityId: s.id, after: s });
      return s;
    });
  }

  async updateShift(id: string, dto: UpdateShiftDto, u: AuthUser) {
    const s = await this.prisma.shift.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không có ca');
    this.assert(u, s.propertyId);
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.shift.update({ where: { id }, data: { ...dto, workDays: dto.workDays === undefined ? undefined : new D(dto.workDays) } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'hr.shift.update', entity: 'shift', entityId: id, before: s, after: n });
      return n;
    });
  }

  async roster(propertyId: string, from: IsoDate, to: IsoDate) {
    const n = daysBetween(from, to);
    if (n < 0 || n > 41) throw new BadRequestException('Khoảng ngày tối đa 6 tuần');
    const [employees, entries, shifts] = await Promise.all([
      this.prisma.employee.findMany({ where: { propertyId, status: { not: EmploymentStatus.TERMINATED } }, select: { id: true, code: true, fullName: true, department: true, position: true }, orderBy: [{ department: 'asc' }, { fullName: 'asc' }] }),
      this.prisma.rosterEntry.findMany({ where: { employee: { propertyId }, date: { gte: toDbDate(from), lte: toDbDate(to) } } }),
      this.shifts(propertyId),
    ]);
    const leaves = await this.prisma.leaveRequest.findMany({ where: { employee: { propertyId }, status: LeaveStatus.APPROVED, fromDate: { lte: toDbDate(to) }, toDate: { gte: toDbDate(from) } }, select: { employeeId: true, typeCode: true, fromDate: true, toDate: true, halfDay: true } });
    return {
      from,
      to,
      shifts,
      employees,
      cells: entries.map((e) => ({ employeeId: e.employeeId, date: fromDbDate(e.date), kind: e.kind, shiftId: e.shiftId })),
      leaves: leaves.map((l) => ({ employeeId: l.employeeId, typeCode: l.typeCode, fromDate: fromDbDate(l.fromDate), toDate: fromDbDate(l.toDate), halfDay: l.halfDay })),
    };
  }

  async saveRoster(propertyId: string, dto: RosterDto, u: AuthUser) {
    const empIds = [...new Set(dto.cells.map((c) => c.employeeId))];
    const emps = await this.prisma.employee.findMany({ where: { id: { in: empIds } }, select: { id: true, propertyId: true, status: true, endDate: true, code: true } });
    if (emps.length !== empIds.length || emps.some((e) => e.propertyId !== propertyId)) throw new BadRequestException('Có nhân viên không thuộc cơ sở');
    const shiftIds = [...new Set(dto.cells.map((c) => c.shiftId).filter((x): x is string => !!x))];
    const shifts = await this.prisma.shift.findMany({ where: { id: { in: shiftIds }, propertyId, isActive: true } });
    if (shifts.length !== shiftIds.length) throw new BadRequestException('Có ca không thuộc cơ sở hoặc đã ngừng dùng');
    // Phase 66: nhân viên nghỉ việc / tạm đình chỉ không được xếp ca; không xếp ca sau ngày nghỉ việc
    for (const c of dto.cells) {
      if (!c.kind || c.kind !== 'SHIFT') continue;
      const e = emps.find((x) => x.id === c.employeeId)!;
      if (e.status === EmploymentStatus.TERMINATED || e.status === EmploymentStatus.SUSPENDED) throw new BadRequestException(`${e.code} đang ${e.status === EmploymentStatus.TERMINATED ? 'nghỉ việc' : 'tạm đình chỉ'}: không xếp ca được`);
      if (e.endDate && iso(c.date) > fromDbDate(e.endDate)) throw new BadRequestException(`${e.code} nghỉ việc từ ${fromDbDate(e.endDate).split('-').reverse().join('/')}: không xếp ca ngày ${iso(c.date).split('-').reverse().join('/')}`);
    }
    for (const c of dto.cells) {
      if (c.kind === 'SHIFT' && !c.shiftId) throw new BadRequestException(`Ngày ${c.date}: chọn ca`);
      if (c.kind !== 'SHIFT' && c.shiftId) throw new BadRequestException(`Ngày ${c.date}: nghỉ thì không chọn ca`);
    }
    return this.prisma.$transaction(async (tx) => {
      let saved = 0;
      let removed = 0;
      for (const c of dto.cells) {
        const key = { employeeId_date: { employeeId: c.employeeId, date: toDbDate(iso(c.date)) } };
        if (!c.kind) {
          removed += (await tx.rosterEntry.deleteMany({ where: { employeeId: c.employeeId, date: toDbDate(iso(c.date)) } })).count;
          continue;
        }
        const data = { kind: c.kind as RosterKind, shiftId: c.shiftId ?? null, updatedBy: u.username };
        await tx.rosterEntry.upsert({ where: key, create: { employeeId: c.employeeId, date: toDbDate(iso(c.date)), ...data }, update: data });
        saved++;
      }
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hr.roster.save', entity: 'roster', entityId: propertyId, after: { saved, removed } });
      return { saved, removed };
    });
  }

  /** Chép lịch một tuần sang tuần khác (ghi đè các ô đã có ở tuần đích) */
  async copyWeek(propertyId: string, dto: CopyWeekDto, u: AuthUser) {
    const from = iso(dto.fromWeekStart);
    const to = iso(dto.toWeekStart);
    if (daysBetween(from, to) % 7 !== 0 || from === to) throw new BadRequestException('Hai tuần phải cách nhau bội số 7 ngày');
    const src = await this.prisma.rosterEntry.findMany({ where: { employee: { propertyId, status: { notIn: [EmploymentStatus.TERMINATED, EmploymentStatus.SUSPENDED] } }, date: { gte: toDbDate(from), lte: toDbDate(addDays(from, 6)) } } });
    if (!src.length) throw new ConflictException('Tuần nguồn chưa có lịch');
    const shift = daysBetween(from, to);
    return this.saveRoster(propertyId, { cells: src.map((e) => ({ employeeId: e.employeeId, date: addDays(fromDbDate(e.date), shift), kind: e.kind, shiftId: e.shiftId ?? undefined })) }, u);
  }

  // ------------------------------------------------------------ chấm công

  private async shiftFor(db: Tx | PrismaService, employeeId: string, date: IsoDate) {
    const r = await db.rosterEntry.findUnique({ where: { employeeId_date: { employeeId, date: toDbDate(date) } }, include: { shift: true } });
    return r;
  }

  /** Bảng chấm công một ngày: lịch ca, giờ vào/ra, đơn nghỉ */
  async daily(propertyId: string, date: IsoDate) {
    const [emps, roster, att, leaves] = await Promise.all([
      this.prisma.employee.findMany({ where: { propertyId, status: { not: EmploymentStatus.TERMINATED } }, select: { id: true, code: true, fullName: true, department: true }, orderBy: [{ department: 'asc' }, { fullName: 'asc' }] }),
      this.prisma.rosterEntry.findMany({ where: { employee: { propertyId }, date: toDbDate(date) }, include: { shift: true } }),
      this.prisma.attendance.findMany({ where: { propertyId, date: toDbDate(date) } }),
      this.prisma.leaveRequest.findMany({ where: { employee: { propertyId }, status: LeaveStatus.APPROVED, fromDate: { lte: toDbDate(date) }, toDate: { gte: toDbDate(date) } } }),
    ]);
    const locked = !!(await this.prisma.timesheetPeriod.findUnique({ where: { propertyId_month: { propertyId, month: monthOf(date) } } }))?.lockedAt;
    return {
      date,
      locked,
      rows: emps.map((e) => {
        const r = roster.find((x) => x.employeeId === e.id);
        const a = att.find((x) => x.employeeId === e.id);
        const l = leaves.find((x) => x.employeeId === e.id);
        return {
          employee: e,
          roster: r ? { kind: r.kind, shift: r.shift ? { id: r.shift.id, code: r.shift.code, startTime: r.shift.startTime, endTime: r.shift.endTime } : null } : null,
          leave: l ? { typeCode: l.typeCode, halfDay: l.halfDay } : null,
          attendance: a ? { ...a, date, checkIn: a.checkIn ? localTime(a.checkIn) : null, checkOut: a.checkOut ? localTime(a.checkOut) : null } : null,
        };
      }),
    };
  }

  /** Nhập / sửa chấm công tay (quản lý, nhân sự) */
  async setAttendance(propertyId: string, dto: AttendanceDto, u: AuthUser) {
    const e = await this.employee(dto.employeeId);
    if (e.propertyId !== propertyId) throw new BadRequestException('Nhân viên không thuộc cơ sở');
    const worked = dto.workedPropertyId && dto.workedPropertyId !== propertyId ? dto.workedPropertyId : null;
    if (worked && !(await this.prisma.property.findUnique({ where: { id: worked }, select: { id: true } }))) throw new BadRequestException('Không có cơ sở làm việc');
    // Phase 29: tăng ca / làm đêm chỉ vào bảng lương khi quản lý duyệt; nhân sự nhập thì thành đề nghị chờ duyệt
    const manager = can(u, [Role.MANAGER], propertyId) && e.userId !== u.id;
    const date = iso(dto.date);
    await this.assertOpen(this.prisma, propertyId, date);
    const r = await this.shiftFor(this.prisma, e.id, date);
    // 15/12/2026: chấm theo ký hiệu (W, W/2, OFF, NOP…): trạng thái và số công theo danh mục, giờ vào/ra không bắt buộc
    const sym = dto.code ? await this.prisma.attendanceCode.findUnique({ where: { code: dto.code } }) : null;
    if (dto.code && (!sym || !sym.isActive)) throw new BadRequestException(`Ký hiệu chấm công ${dto.code} không có hoặc đã ngừng dùng`);
    const status = sym ? sym.status : (dto.status as AttendanceStatus);
    let checkIn: Date | null = null;
    let checkOut: Date | null = null;
    if (status === AttendanceStatus.PRESENT && (!sym || (dto.checkIn && dto.checkOut))) {
      if (!dto.checkIn || !dto.checkOut) throw new BadRequestException('Đi làm cần giờ vào và giờ ra (hoặc chọn ký hiệu chấm công)');
      checkIn = at(date, dto.checkIn);
      checkOut = at(date, dto.checkOut, hm(dto.checkOut) <= hm(dto.checkIn) ? 1 : 0);
    }
    const ev = evaluate(r?.shift ?? null, date, checkIn, checkOut);
    const workDays = dto.workDays !== undefined ? new D(dto.workDays) : sym ? new D(sym.workDays) : status === AttendanceStatus.PRESENT ? ev.workDays : new D(0);
    const data = { propertyId, status, code: sym?.code ?? null, checkIn, checkOut, workedMinutes: ev.workedMinutes, lateMinutes: ev.lateMinutes, earlyMinutes: ev.earlyMinutes, workDays, source: 'MANUAL', note: dto.note ?? null, updatedBy: u.username, workedPropertyId: worked,
      ...(manager
        ? { otMinutes: dto.otMinutes ?? 0, nightMinutes: dto.nightMinutes ?? 0, otRequestedMinutes: dto.otMinutes ?? 0, nightRequestedMinutes: dto.nightMinutes ?? 0, otDecidedAt: dto.otMinutes || dto.nightMinutes ? new Date() : null, otDecidedBy: dto.otMinutes || dto.nightMinutes ? u.username : null }
        : { otMinutes: 0, nightMinutes: 0, otRequestedMinutes: dto.otMinutes ?? 0, nightRequestedMinutes: dto.nightMinutes ?? 0, otDecidedAt: null, otDecidedBy: null }) };
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.attendance.findUnique({ where: { employeeId_date: { employeeId: e.id, date: toDbDate(date) } } });
      // nghỉ do đơn đã duyệt (không có ký hiệu) phải huỷ đơn; nghỉ chấm bằng ký hiệu (AL, UP… nhập từ bảng chấm công) sửa được
      if (before?.status === AttendanceStatus.LEAVE && !before.code) throw new ConflictException('Ngày này có đơn nghỉ đã duyệt: huỷ đơn trước');
      const a = await tx.attendance.upsert({ where: { employeeId_date: { employeeId: e.id, date: toDbDate(date) } }, create: { employeeId: e.id, date: toDbDate(date), ...data }, update: data });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hr.attendance.set', entity: 'attendance', entityId: a.id, before: before ? { status: before.status, code: before.code, workDays: before.workDays, checkIn: before.checkIn, checkOut: before.checkOut } : null, after: { status: a.status, code: a.code, workDays: a.workDays, checkIn: dto.checkIn, checkOut: dto.checkOut, otMinutes: a.otMinutes, nightMinutes: a.nightMinutes, otRequestedMinutes: a.otRequestedMinutes, workedPropertyId: a.workedPropertyId } });
      return a;
    });
  }

  /** Nhân viên tự chấm công bằng tài khoản được liên kết hồ sơ */
  async clock(u: AuthUser, action: 'IN' | 'OUT', now = new Date(), where: { ip?: string; lat?: number; lng?: number; propertyId?: string; accuracy?: number; mocked?: boolean; bssid?: string; checkpoint?: string } = {}) {
    const e = await this.prisma.employee.findUnique({ where: { userId: u.id } });
    if (!e || e.status === EmploymentStatus.TERMINATED || e.status === EmploymentStatus.SUSPENDED) throw new ForbiddenException('Tài khoản chưa gắn với hồ sơ nhân viên đang làm việc');
    const today = localDate(now);
    // Phase 29: cơ sở làm thực tế: chọn khi chấm vào, hoặc theo ca được xếp; ra ca theo bản ghi đang mở
    let site = e.propertyId;
    if (action === 'IN') {
      const r = await this.shiftFor(this.prisma, e.id, today);
      site = where.propertyId ?? r?.shift?.propertyId ?? e.propertyId;
      if (site !== e.propertyId && r?.shift?.propertyId !== site && !can(u, Object.values(Role), site)) throw new ForbiddenException('Bạn không được xếp ca hay phân quyền ở cơ sở này');
    } else {
      const open = await this.prisma.attendance.findFirst({ where: { employeeId: e.id, checkOut: null, checkIn: { not: null, gte: new Date(now.getTime() - 16 * 3600_000) } }, orderBy: { checkIn: 'desc' }, select: { workedPropertyId: true } });
      site = open?.workedPropertyId ?? e.propertyId;
    }
    const policy = await this.prisma.clockPolicy.findUnique({ where: { propertyId: site } });
    const checkpointOk = where.checkpoint ? verifyCheckpoint(site, where.checkpoint, now.getTime()) : false;
    const reject = clockAllowed(policy, { ip: where.ip ?? '', lat: where.lat, lng: where.lng, accuracy: where.accuracy, mocked: where.mocked, bssid: where.bssid, checkpointOk });
    if (reject) {
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, propertyId: site, action: 'hr.clock_rejected', entity: 'employee', entityId: e.id, after: { action, ip: where.ip ?? null, hasLocation: where.lat !== undefined, accuracy: where.accuracy ?? null, mocked: where.mocked ?? null, bssid: normBssid(where.bssid), checkpointGiven: !!where.checkpoint, checkpointOk, reason: reject } }));
      throw new ForbiddenException(`Không chấm công được: ${reject}`);
    }
    const workedPropertyId = site !== e.propertyId ? site : null;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'clock:' + e.id}))`;
      if (action === 'IN') {
        await this.assertOpen(tx, e.propertyId, today);
        const cur = await tx.attendance.findUnique({ where: { employeeId_date: { employeeId: e.id, date: toDbDate(today) } } });
        if (cur?.checkIn) throw new ConflictException(`Đã chấm vào lúc ${localTime(cur.checkIn)}`);
        if (cur?.status === AttendanceStatus.LEAVE) throw new ConflictException('Hôm nay bạn có đơn nghỉ đã duyệt');
        const r = await this.shiftFor(tx, e.id, today);
        const ev = evaluate(r?.shift ?? null, today, now, null);
        const a = await tx.attendance.upsert({ where: { employeeId_date: { employeeId: e.id, date: toDbDate(today) } }, create: { employeeId: e.id, propertyId: e.propertyId, workedPropertyId, date: toDbDate(today), status: AttendanceStatus.PRESENT, checkIn: now, lateMinutes: ev.lateMinutes, source: 'CLOCK', updatedBy: u.username }, update: { status: AttendanceStatus.PRESENT, checkIn: now, lateMinutes: ev.lateMinutes, source: 'CLOCK', updatedBy: u.username, workedPropertyId } });
        return { action, date: today, time: localTime(now), lateMinutes: a.lateMinutes, shift: r?.shift?.code ?? null, propertyId: site };
      }
      // ra ca: bản ghi còn mở hôm nay, hoặc hôm qua (ca qua đêm) trong vòng 16 giờ
      const open = await tx.attendance.findFirst({ where: { employeeId: e.id, checkOut: null, checkIn: { not: null, gte: new Date(now.getTime() - 16 * 3600_000) } }, orderBy: { checkIn: 'desc' } });
      if (!open?.checkIn) throw new ConflictException('Chưa chấm vào ca');
      const date = fromDbDate(open.date);
      await this.assertOpen(tx, e.propertyId, date);
      const r = await this.shiftFor(tx, e.id, date);
      const ev = evaluate(r?.shift ?? null, date, open.checkIn, now);
      // tăng ca và giờ làm đêm chỉ là đề nghị: quản lý duyệt mới vào bảng lương
      const otReq = overtimeRequested(r?.shift ? shiftWindow(r.shift, date).end : null, open.checkIn, now, ev.workedMinutes);
      const nightReq = nightMinutesBetween(open.checkIn, now);
      const a = await tx.attendance.update({ where: { id: open.id }, data: { checkOut: now, workedMinutes: ev.workedMinutes, lateMinutes: ev.lateMinutes, earlyMinutes: ev.earlyMinutes, workDays: ev.workDays, updatedBy: u.username, otRequestedMinutes: otReq, nightRequestedMinutes: nightReq, otMinutes: 0, nightMinutes: 0, otDecidedAt: null, otDecidedBy: null } });
      return { action, date, time: localTime(now), workedMinutes: a.workedMinutes, earlyMinutes: a.earlyMinutes, workDays: a.workDays, otRequestedMinutes: otReq, nightRequestedMinutes: nightReq };
    });
  }

  // ------------------------------------------------------------ nghỉ phép

  leaveTypes() {
    return this.prisma.leaveType.findMany({ where: { isActive: true }, orderBy: { code: 'asc' } });
  }

  /** Số ngày phép năm được hưởng trong năm: 12 ngày + 1 ngày mỗi 5 năm thâm niên, tính theo tháng làm việc nếu vào giữa năm */
  async annualBalance(employeeId: string, year: number) {
    const e = await this.employee(employeeId);
    const t = await this.prisma.leaveType.findUnique({ where: { code: 'AL' } });
    const base = Number(t?.annualQuota ?? 12);
    const start = fromDbDate(e.startDate);
    const years = Math.max(0, year - Number(start.slice(0, 4)) - (start.slice(5) > '01-01' ? 1 : 0));
    const full = base + Math.floor(years / 5);
    const months = Number(start.slice(0, 4)) < year ? 12 : Number(start.slice(0, 4)) > year ? 0 : 13 - Number(start.slice(5, 7));
    const entitled = Math.round((full * months * 2) / 12) / 2;
    const used = await this.prisma.leaveRequest.aggregate({ _sum: { days: true }, where: { employeeId, typeCode: 'AL', status: LeaveStatus.APPROVED, fromDate: { gte: toDbDate(`${year}-01-01` as IsoDate), lte: toDbDate(`${year}-12-31` as IsoDate) } } });
    const pending = await this.prisma.leaveRequest.aggregate({ _sum: { days: true }, where: { employeeId, typeCode: 'AL', status: LeaveStatus.SUBMITTED, fromDate: { gte: toDbDate(`${year}-01-01` as IsoDate), lte: toDbDate(`${year}-12-31` as IsoDate) } } });
    const u = Number(used._sum.days ?? 0);
    return { year, entitled, used: u, pending: Number(pending._sum.days ?? 0), remaining: entitled - u };
  }

  /**
   * Ngày nghỉ bù còn dùng được tại ngày asOf: tổng ngày được cộng còn hạn, trừ đơn nghỉ bù (CL) đã duyệt hoặc đang chờ
   * từ ngày được cộng sớm nhất còn hạn trở đi. Ngày cộng hết hạn mà chưa dùng thì mất.
   */
  async compBalance(employeeId: string, asOf: IsoDate) {
    const credits = await this.prisma.compLeaveCredit.findMany({ where: { employeeId, revokedAt: null, expiresOn: { gte: toDbDate(asOf) } }, orderBy: { workDate: 'asc' } });
    const earned = credits.reduce((a, c) => a + Number(c.days), 0);
    if (!credits.length) return { earned: 0, used: 0, pending: 0, remaining: 0, nextExpiry: null as string | null };
    const since = credits[0].workDate;
    const sum = async (status: LeaveStatus) => Number((await this.prisma.leaveRequest.aggregate({ _sum: { days: true }, where: { employeeId, typeCode: 'CL', status, fromDate: { gte: since } } }))._sum.days ?? 0);
    const used = await sum(LeaveStatus.APPROVED);
    const pending = await sum(LeaveStatus.SUBMITTED);
    const expiries = credits.map((c) => fromDbDate(c.expiresOn)).sort();
    return { earned, used, pending, remaining: Math.max(0, earned - used), nextExpiry: expiries[0] ?? null };
  }

  async compCredits(employeeId: string, u: AuthUser) {
    const e = await this.employee(employeeId);
    this.assert(u, e.propertyId, HR_VIEW);
    const rows = await this.prisma.compLeaveCredit.findMany({ where: { employeeId }, orderBy: { workDate: 'desc' }, take: 100 });
    return { balance: await this.compBalance(employeeId, localDate(new Date())), credits: rows.map((r) => ({ ...r, workDate: fromDbDate(r.workDate), expiresOn: fromDbDate(r.expiresOn) })) };
  }

  /** Cộng ngày nghỉ bù cho ngày đi làm ngày nghỉ / lễ. Không tự cộng cho mình; ngày đó không được tính tăng ca. */
  async grantComp(dto: { employeeId: string; workDate: string; days: number; reason: string; expiresOn?: string }, u: AuthUser) {
    const e = await this.employee(dto.employeeId);
    this.assert(u, e.propertyId);
    if (e.userId === u.id) throw new ForbiddenException('Không tự cộng nghỉ bù cho mình');
    const work = iso(dto.workDate);
    const today = localDate(new Date());
    if (work > today) throw new BadRequestException('Chỉ cộng nghỉ bù cho ngày đã đi làm');
    if (work < addDays(today, -60)) throw new BadRequestException('Ngày đi làm quá 60 ngày, không cộng nữa');
    const expires = dto.expiresOn ? iso(dto.expiresOn) : addDays(work, 90);
    if (expires <= today) throw new BadRequestException('Hạn dùng phải sau hôm nay');
    const att = await this.prisma.attendance.findUnique({ where: { employeeId_date: { employeeId: e.id, date: toDbDate(work) } } });
    if (att?.otMinutes) throw new ConflictException('Ngày này đã tính tăng ca, không cộng nghỉ bù nữa');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const c = await tx.compLeaveCredit.create({ data: { employeeId: e.id, workDate: toDbDate(work), days: new D(dto.days), expiresOn: toDbDate(expires), reason: dto.reason, createdBy: u.username } });
        await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.comp.grant', entity: 'comp_leave_credit', entityId: c.id, after: { workDate: work, days: dto.days, expires } });
        return c;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException('Ngày này đã được cộng nghỉ bù');
      throw err;
    }
  }

  /** Thu hồi ngày cộng nhầm: chỉ khi số còn lại vẫn đủ cho các đơn nghỉ bù đã duyệt / đang chờ */
  async revokeComp(id: string, u: AuthUser) {
    const c = await this.prisma.compLeaveCredit.findUnique({ where: { id }, include: { employee: true } });
    if (!c) throw new NotFoundException('Không có ngày nghỉ bù');
    this.assert(u, c.employee.propertyId);
    if (c.revokedAt) throw new ConflictException('Đã thu hồi');
    const b = await this.compBalance(c.employeeId, localDate(new Date()));
    if (b.earned - Number(c.days) < b.used + b.pending) throw new ConflictException('Ngày bù này đã được dùng hoặc đang có đơn chờ duyệt');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.compLeaveCredit.update({ where: { id }, data: { revokedAt: new Date(), revokedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.employee.propertyId, action: 'hr.comp.revoke', entity: 'comp_leave_credit', entityId: id, before: { days: c.days } });
      return n;
    });
  }

  /** Số ngày nghỉ: các ngày trong khoảng trừ ngày được xếp nghỉ tuần (OFF) */
  private async countDays(employeeId: string, from: IsoDate, to: IsoDate, halfDay: boolean) {
    if (halfDay) return 0.5;
    const off = await this.prisma.rosterEntry.count({ where: { employeeId, kind: RosterKind.OFF, date: { gte: toDbDate(from), lte: toDbDate(to) } } });
    return daysBetween(from, to) + 1 - off;
  }

  async requestLeave(dto: LeaveRequestDto, u: AuthUser, self = false) {
    const e = await this.employee(dto.employeeId);
    if (!self) this.assert(u, e.propertyId);
    const from = iso(dto.fromDate);
    const to = iso(dto.toDate);
    if (to < from) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    if (dto.halfDay && from !== to) throw new BadRequestException('Nghỉ nửa ngày chỉ chọn một ngày');
    if (daysBetween(from, to) > 180) throw new BadRequestException('Một đơn tối đa 180 ngày');
    if (monthOf(from) !== monthOf(to) && to > addDays(from, 31) && dto.typeCode === 'AL') throw new BadRequestException('Phép năm: mỗi đơn tối đa một tháng');
    const type = await this.prisma.leaveType.findUnique({ where: { code: dto.typeCode } });
    if (!type?.isActive) throw new BadRequestException(`Không có loại nghỉ ${dto.typeCode}`);
    const overlap = await this.prisma.leaveRequest.findFirst({ where: { employeeId: e.id, status: { in: [LeaveStatus.SUBMITTED, LeaveStatus.APPROVED] }, fromDate: { lte: toDbDate(to) }, toDate: { gte: toDbDate(from) } } });
    if (overlap) throw new ConflictException('Trùng với đơn nghỉ khác');
    const days = await this.countDays(e.id, from, to, !!dto.halfDay);
    if (days <= 0) throw new BadRequestException('Các ngày chọn đều là ngày nghỉ tuần');
    if (type.code === 'AL') {
      const b = await this.annualBalance(e.id, Number(from.slice(0, 4)));
      if (days > b.remaining - b.pending) throw new ConflictException(`Không đủ phép năm: còn ${b.remaining - b.pending} ngày`);
    }
    if (type.code === 'CL') {
      const b = await this.compBalance(e.id, from);
      if (days > b.remaining - b.pending) throw new ConflictException(`Không đủ ngày nghỉ bù: còn ${Math.max(0, b.remaining - b.pending)} ngày`);
    }
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.leaveRequest.create({ data: { employeeId: e.id, typeCode: type.code, fromDate: toDbDate(from), toDate: toDbDate(to), halfDay: !!dto.halfDay, days: new D(days), reason: dto.reason, requestedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.leave.request', entity: 'leave_request', entityId: r.id, after: { type: type.code, from, to, days } });
      return r;
    });
  }

  async leaveRequests(propertyId: string, status?: LeaveStatus) {
    const rows = await this.prisma.leaveRequest.findMany({ where: { employee: { propertyId }, status }, include: { employee: { select: { code: true, fullName: true, department: true } }, type: true }, orderBy: [{ status: 'asc' }, { fromDate: 'desc' }], take: 300 });
    return rows.map((r) => ({ ...r, fromDate: fromDbDate(r.fromDate), toDate: fromDbDate(r.toDate) }));
  }

  /** Duyệt / từ chối: không duyệt đơn của chính mình. Duyệt thì đánh dấu các ngày nghỉ trên bảng công. */
  async decideLeave(id: string, decision: 'APPROVE' | 'REJECT', note: string | undefined, u: AuthUser) {
    const r = await this.prisma.leaveRequest.findUnique({ where: { id }, include: { employee: true } });
    if (!r) throw new NotFoundException('Không có đơn nghỉ');
    this.assert(u, r.employee.propertyId);
    if (r.status !== LeaveStatus.SUBMITTED) throw new ConflictException('Đơn đã được xử lý');
    if (r.employee.userId === u.id) throw new ForbiddenException('Không tự duyệt đơn nghỉ của mình');
    const from = fromDbDate(r.fromDate);
    const to = fromDbDate(r.toDate);
    if (decision === 'APPROVE') {
      for (let d = from; d <= to; d = addDays(d, 31)) await this.assertOpen(this.prisma, r.employee.propertyId, d);
      await this.assertOpen(this.prisma, r.employee.propertyId, to);
      if (r.typeCode === 'AL') {
        const b = await this.annualBalance(r.employeeId, Number(from.slice(0, 4)));
        if (Number(r.days) > b.remaining) throw new ConflictException(`Không đủ phép năm: còn ${b.remaining} ngày`);
      }
      if (r.typeCode === 'CL') {
        const b = await this.compBalance(r.employeeId, from);
        if (Number(r.days) > b.remaining) throw new ConflictException(`Không đủ ngày nghỉ bù: còn ${b.remaining} ngày`);
      }
    }
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.leaveRequest.update({ where: { id }, data: { status: decision === 'APPROVE' ? LeaveStatus.APPROVED : LeaveStatus.REJECTED, decidedBy: u.username, decidedAt: new Date(), decisionNote: note ?? null } });
      if (decision === 'APPROVE' && !r.halfDay) {
        const off = new Set((await tx.rosterEntry.findMany({ where: { employeeId: r.employeeId, kind: RosterKind.OFF, date: { gte: r.fromDate, lte: r.toDate } } })).map((x) => fromDbDate(x.date)));
        for (let d = from; d <= to; d = addDays(d, 1)) {
          if (off.has(d)) continue;
          const data = { propertyId: r.employee.propertyId, status: AttendanceStatus.LEAVE, checkIn: null, checkOut: null, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, otMinutes: 0, workDays: new D(0), source: 'LEAVE', note: `Nghỉ ${r.typeCode}`, updatedBy: u.username };
          await tx.attendance.upsert({ where: { employeeId_date: { employeeId: r.employeeId, date: toDbDate(d) } }, create: { employeeId: r.employeeId, date: toDbDate(d), ...data }, update: data });
        }
      }
      await this.audit.log(tx, { actor: u.username, propertyId: r.employee.propertyId, action: `hr.leave.${decision.toLowerCase()}`, entity: 'leave_request', entityId: id, after: { status: n.status, note } });
      return n;
    });
  }

  /** Huỷ đơn: người tạo huỷ đơn chưa duyệt; nhân sự / quản lý huỷ được đơn đã duyệt nếu kỳ công chưa khoá */
  async cancelLeave(id: string, u: AuthUser) {
    const r = await this.prisma.leaveRequest.findUnique({ where: { id }, include: { employee: true } });
    if (!r) throw new NotFoundException('Không có đơn nghỉ');
    const hr = can(u, HR_EDIT, r.employee.propertyId);
    if (!hr && !(r.requestedBy === u.username && r.status === LeaveStatus.SUBMITTED)) throw new ForbiddenException('Không huỷ được đơn này');
    if (r.status !== LeaveStatus.SUBMITTED && r.status !== LeaveStatus.APPROVED) throw new ConflictException('Đơn đã kết thúc');
    if (r.status === LeaveStatus.APPROVED) {
      await this.assertOpen(this.prisma, r.employee.propertyId, fromDbDate(r.fromDate));
      await this.assertOpen(this.prisma, r.employee.propertyId, fromDbDate(r.toDate));
    }
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.leaveRequest.update({ where: { id }, data: { status: LeaveStatus.CANCELLED } });
      if (r.status === LeaveStatus.APPROVED) await tx.attendance.deleteMany({ where: { employeeId: r.employeeId, status: AttendanceStatus.LEAVE, date: { gte: r.fromDate, lte: r.toDate } } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.employee.propertyId, action: 'hr.leave.cancel', entity: 'leave_request', entityId: id, before: { status: r.status } });
      return n;
    });
  }

  // ------------------------------------------------------------ bảng công tháng

  /** Tổng hợp công tháng từng nhân viên: công đi làm, tăng ca, đi muộn, vắng, ngày nghỉ có lương / không lương */
  async timesheet(propertyId: string, month: string) {
    const { from, to } = monthBounds(month);
    const [emps, att, leaves, period] = await Promise.all([
      this.prisma.employee.findMany({ where: { propertyId, startDate: { lte: toDbDate(to) }, OR: [{ endDate: null }, { endDate: { gte: toDbDate(from) } }] }, select: { id: true, code: true, fullName: true, department: true, position: true, status: true }, orderBy: [{ department: 'asc' }, { fullName: 'asc' }] }),
      this.prisma.attendance.findMany({ where: { propertyId, date: { gte: toDbDate(from), lte: toDbDate(to) } }, include: { attendanceCode: true } }),
      this.prisma.leaveRequest.findMany({ where: { employee: { propertyId }, status: LeaveStatus.APPROVED, fromDate: { lte: toDbDate(to) }, toDate: { gte: toDbDate(from) } }, include: { type: true } }),
      this.prisma.timesheetPeriod.findUnique({ where: { propertyId_month: { propertyId, month } } }),
    ]);
    const rows = emps.map((e) => {
      const a = att.filter((x) => x.employeeId === e.id);
      const mine = leaves.filter((x) => x.employeeId === e.id);
      let paidLeave = 0;
      let unpaidLeave = 0;
      for (const l of mine) {
        // phần đơn nằm trong tháng: đếm theo ngày LEAVE trên bảng công (nửa ngày tính 0,5)
        const inMonth = l.halfDay ? (fromDbDate(l.fromDate) >= from && fromDbDate(l.fromDate) <= to ? 0.5 : 0) : a.filter((x) => x.status === AttendanceStatus.LEAVE && x.date >= l.fromDate && x.date <= l.toDate).length;
        if (l.type.paid) paidLeave += inMonth;
        else unpaidLeave += inMonth;
      }
      // 15/12/2026: ngày nghỉ chấm bằng ký hiệu (AL, PH, UP… từ bảng chấm công) không có đơn: tính theo danh mục ký hiệu
      for (const x of a) {
        const c = x.attendanceCode;
        if (!c || x.status === AttendanceStatus.PRESENT || (c.kind !== 'LEAVE' && c.kind !== 'HOLIDAY')) continue;
        if (mine.some((l) => x.date >= l.fromDate && x.date <= l.toDate)) continue;
        if (c.paid) paidLeave += 1;
        else unpaidLeave += 1;
      }
      const symbols: Record<string, number> = {};
      for (const x of a) if (x.code) symbols[x.code] = (symbols[x.code] ?? 0) + 1;
      return {
        symbols,
        /** ngày đi làm hưởng hệ số trên 100% (ngày nghỉ tuần, ngày lễ, ca đêm) theo ký hiệu */
        premiumDays: a.filter((x) => x.attendanceCode && x.attendanceCode.payRatePct > 100).reduce((s, x) => s + Number(x.workDays), 0),
        employee: e,
        workDays: a.reduce((s, x) => s + Number(x.workDays), 0),
        presentDays: a.filter((x) => x.status === AttendanceStatus.PRESENT).length,
        absentDays: a.filter((x) => x.status === AttendanceStatus.ABSENT).length,
        lateCount: a.filter((x) => x.lateMinutes > 0).length,
        lateMinutes: a.reduce((s, x) => s + x.lateMinutes, 0),
        otHours: Math.round(a.reduce((s, x) => s + x.otMinutes, 0) / 6) / 10,
        nightHours: Math.round(a.reduce((s, x) => s + x.nightMinutes, 0) / 6) / 10,
        pendingOt: a.filter((x) => (x.otRequestedMinutes > 0 || x.nightRequestedMinutes > 0) && !x.otDecidedAt).length,
        paidLeave,
        unpaidLeave,
        missingCheckout: a.filter((x) => x.checkIn && !x.checkOut).length,
      };
    });
    return { propertyId, month, from, to, locked: !!period?.lockedAt, lockedBy: period?.lockedBy ?? null, rows };
  }

  async lock(propertyId: string, month: string, u: AuthUser, lock: boolean) {
    if (!lock && !can(u, [Role.MANAGER], propertyId)) throw new ForbiddenException('Chỉ quản lý mở khoá bảng công');
    if (lock) {
      const ts = await this.timesheet(propertyId, month);
      const open = ts.rows.filter((r) => r.missingCheckout > 0);
      if (open.length) throw new ConflictException(`Còn ${open.length} nhân viên chưa chấm ra: ${open.slice(0, 5).map((r) => r.employee.code).join(', ')}`);
      const pending = await this.prisma.leaveRequest.count({ where: { employee: { propertyId }, status: LeaveStatus.SUBMITTED, fromDate: { lte: toDbDate(ts.to) }, toDate: { gte: toDbDate(ts.from) } } });
      if (pending) throw new ConflictException(`Còn ${pending} đơn nghỉ trong tháng chưa duyệt`);
      const ot = ts.rows.reduce((n, r) => n + r.pendingOt, 0);
      if (ot) throw new ConflictException(`Còn ${ot} ngày công có tăng ca / làm đêm chưa được quản lý duyệt`);
    } else {
      const run = await this.prisma.payrollRun.findFirst({ where: { propertyId, month, status: { in: ['APPROVED', 'PAID'] } } });
      if (run) throw new ConflictException('Bảng lương tháng này đã duyệt; huỷ bảng lương trước khi mở khoá bảng công');
    }
    return this.prisma.$transaction(async (tx) => {
      const data = lock ? { lockedAt: new Date(), lockedBy: u.username } : { lockedAt: null, lockedBy: null };
      const p = await tx.timesheetPeriod.upsert({ where: { propertyId_month: { propertyId, month } }, create: { propertyId, month, ...data }, update: data });
      await this.audit.log(tx, { actor: u.username, propertyId, action: lock ? 'hr.timesheet.lock' : 'hr.timesheet.unlock', entity: 'timesheet_period', entityId: p.id, after: { month } });
      return p;
    });
  }

  // ------------------------------------------------------------ Phase 29: duyệt tăng ca / làm đêm, điều kiện chấm công

  /** Ngày công có tăng ca / làm đêm chờ duyệt: của nhân viên cơ sở này, hoặc làm tại cơ sở này */
  async pendingOt(propertyId: string) {
    const rows = await this.prisma.attendance.findMany({
      where: { otDecidedAt: null, OR: [{ otRequestedMinutes: { gt: 0 } }, { nightRequestedMinutes: { gt: 0 } }], AND: [{ OR: [{ propertyId }, { workedPropertyId: propertyId }] }] },
      include: { employee: { select: { code: true, fullName: true, department: true, propertyId: true } } },
      orderBy: { date: 'asc' },
      take: 500,
    });
    return rows.map((a) => ({
      id: a.id, date: fromDbDate(a.date), employee: a.employee, homePropertyId: a.propertyId, workedPropertyId: a.workedPropertyId ?? a.propertyId,
      checkIn: a.checkIn, checkOut: a.checkOut, workedMinutes: a.workedMinutes, otRequestedMinutes: a.otRequestedMinutes, nightRequestedMinutes: a.nightRequestedMinutes,
    }));
  }

  /** Quản lý (cơ sở chính hoặc cơ sở làm thực tế) duyệt số phút tăng ca / làm đêm được tính lương. Không tự duyệt cho mình. */
  async decideOt(id: string, dto: DecideOtDto, u: AuthUser) {
    const a = await this.prisma.attendance.findUnique({ where: { id }, include: { employee: { select: { userId: true } } } });
    if (!a) throw new NotFoundException('Không có ngày công');
    const site = a.workedPropertyId ?? a.propertyId;
    if (!can(u, [Role.MANAGER], a.propertyId) && !can(u, [Role.MANAGER], site)) throw new ForbiddenException('Chỉ quản lý duyệt tăng ca');
    if (a.employee.userId && a.employee.userId === u.id) throw new ForbiddenException('Không tự duyệt tăng ca cho mình');
    if (dto.otMinutes > Math.max(a.otRequestedMinutes, 0) + 60 || dto.nightMinutes > a.nightRequestedMinutes + 60) throw new BadRequestException('Số phút duyệt vượt quá số phút đề nghị');
    await this.assertOpen(this.prisma, a.propertyId, fromDbDate(a.date));
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.attendance.update({ where: { id }, data: { otMinutes: dto.otMinutes, nightMinutes: dto.nightMinutes, otDecidedAt: new Date(), otDecidedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: site, action: 'hr.ot.decide', entity: 'attendance', entityId: id, before: { otRequestedMinutes: a.otRequestedMinutes, nightRequestedMinutes: a.nightRequestedMinutes }, after: { otMinutes: dto.otMinutes, nightMinutes: dto.nightMinutes, note: dto.note ?? null } });
      return out;
    });
  }

  async clockPolicy(propertyId: string) {
    return (await this.prisma.clockPolicy.findUnique({ where: { propertyId } })) ?? { propertyId, enforce: false, allowedCidrs: [], lat: null, lng: null, radiusM: null, allowedBssids: [], requireCheckpoint: false, maxAccuracyM: null };
  }

  /** Phase 70: mã điểm chấm công đang hiệu lực (màn hình đặt tại cơ sở, quản lý mở). Trả số giây còn lại để màn hình tự đổi. */
  clockCheckpoint(propertyId: string, now = Date.now()) {
    return { propertyId, code: checkpointCode(propertyId, now), secondsLeft: 60 - Math.floor((now % 60_000) / 1000) };
  }

  async setClockPolicy(propertyId: string, dto: ClockPolicyDto, u: AuthUser) {
    const bssids = [...new Set((dto.allowedBssids ?? []).map((b) => normBssid(b)!).filter(Boolean))];
    if (dto.enforce && !dto.allowedCidrs.length && !bssids.length && !dto.requireCheckpoint && !(dto.lat != null && dto.lng != null && dto.radiusM)) throw new BadRequestException('Bật kiểm tra cần ít nhất một dải IP, BSSID Wi-Fi, mã điểm chấm công hoặc toạ độ + bán kính');
    const data = { enforce: dto.enforce, allowedCidrs: dto.allowedCidrs, lat: dto.lat ?? null, lng: dto.lng ?? null, radiusM: dto.radiusM ?? null, allowedBssids: bssids, requireCheckpoint: dto.requireCheckpoint ?? false, maxAccuracyM: dto.maxAccuracyM ?? null, updatedBy: u.username };
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.clockPolicy.findUnique({ where: { propertyId } });
      const p = await tx.clockPolicy.upsert({ where: { propertyId }, create: { propertyId, ...data }, update: data });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hr.clock_policy', entity: 'clock_policy', entityId: propertyId, before: before ? { enforce: before.enforce, allowedCidrs: before.allowedCidrs, radiusM: before.radiusM, allowedBssids: before.allowedBssids, requireCheckpoint: before.requireCheckpoint, maxAccuracyM: before.maxAccuracyM } : null, after: { enforce: p.enforce, allowedCidrs: p.allowedCidrs, radiusM: p.radiusM, allowedBssids: p.allowedBssids, requireCheckpoint: p.requireCheckpoint, maxAccuracyM: p.maxAccuracyM }, sensitive: true });
      return p;
    });
  }

  // ------------------------------------------------------------ tự phục vụ

  async me(u: AuthUser, today = localDate(new Date())) {
    const e = await this.prisma.employee.findUnique({ where: { userId: u.id }, select: { id: true, code: true, fullName: true, propertyId: true, department: true, position: true } });
    if (!e) return { employee: null };
    const [roster, att, leaves, balance] = await Promise.all([
      this.prisma.rosterEntry.findMany({ where: { employeeId: e.id, date: { gte: toDbDate(today), lte: toDbDate(addDays(today, 13)) } }, include: { shift: true }, orderBy: { date: 'asc' } }),
      this.prisma.attendance.findMany({ where: { employeeId: e.id, date: { gte: toDbDate(addDays(today, -1)), lte: toDbDate(today) } }, orderBy: { date: 'desc' } }),
      this.prisma.leaveRequest.findMany({ where: { employeeId: e.id }, include: { type: true }, orderBy: { fromDate: 'desc' }, take: 20 }),
      this.annualBalance(e.id, Number(today.slice(0, 4))),
    ]);
    const comp = await this.compBalance(e.id, today);
    return {
      employee: e,
      today,
      roster: roster.map((r) => ({ date: fromDbDate(r.date), kind: r.kind, shift: r.shift ? { code: r.shift.code, name: r.shift.name, startTime: r.shift.startTime, endTime: r.shift.endTime } : null })),
      attendance: att.map((a) => ({ date: fromDbDate(a.date), status: a.status, checkIn: a.checkIn ? localTime(a.checkIn) : null, checkOut: a.checkOut ? localTime(a.checkOut) : null, lateMinutes: a.lateMinutes, workDays: a.workDays })),
      leaves: leaves.map((l) => ({ id: l.id, typeCode: l.typeCode, typeName: l.type.name, fromDate: fromDbDate(l.fromDate), toDate: fromDbDate(l.toDate), days: l.days, status: l.status, reason: l.reason })),
      balance,
      comp,
    };
  }

  async myEmployeeId(u: AuthUser) {
    const e = await this.prisma.employee.findUnique({ where: { userId: u.id }, select: { id: true } });
    if (!e) throw new ForbiddenException('Tài khoản chưa gắn với hồ sơ nhân viên');
    return e.id;
  }

  // ------------------------------------------------------------ 15/12/2026: ký hiệu chấm công, bảng chấm công ký hiệu, nhập từ Excel

  attendanceCodes(all = false) {
    return this.prisma.attendanceCode.findMany({ where: all ? {} : { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
  }

  /** Thêm / sửa ký hiệu chấm công: danh mục dùng chung cả chuỗi nên chỉ nhân sự toàn chuỗi sửa */
  async saveAttendanceCode(code: string, dto: AttendanceCodeDto, u: AuthUser) {
    if (!hasChainPerm(u, 'HR.EMPLOYEE')) throw new ForbiddenException('Chỉ nhân sự toàn chuỗi sửa được ký hiệu chấm công');
    if (!/^[A-Z0-9/+]{1,8}$/.test(code)) throw new BadRequestException('Ký hiệu chỉ gồm chữ in hoa, số, / và +, tối đa 8 ký tự');
    if (dto.kind !== 'WORK' && dto.workDays > 0) throw new BadRequestException('Chỉ ký hiệu đi làm mới có số công');
    if (dto.kind === 'WORK' && dto.workDays <= 0) throw new BadRequestException('Ký hiệu đi làm cần số công (1 hoặc 0,5)');
    if (dto.leaveTypeCode && !(await this.prisma.leaveType.findUnique({ where: { code: dto.leaveTypeCode } }))) throw new BadRequestException(`Không có loại nghỉ ${dto.leaveTypeCode}`);
    const status = dto.kind === 'WORK' ? AttendanceStatus.PRESENT : dto.kind === 'LEAVE' ? AttendanceStatus.LEAVE : AttendanceStatus.OFF;
    const data = { name: dto.name.trim(), nameEn: dto.nameEn?.trim() || null, kind: dto.kind, status, workDays: new D(dto.workDays), paid: dto.paid, payRatePct: dto.payRatePct, night: dto.night ?? false, leaveTypeCode: dto.leaveTypeCode || null, ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}), ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) };
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.attendanceCode.findUnique({ where: { code } });
      const c = await tx.attendanceCode.upsert({ where: { code }, create: { code, ...data }, update: data });
      await this.audit.log(tx, { actor: u.username, action: before ? 'hr.attendance_code.update' : 'hr.attendance_code.create', entity: 'attendance_code', entityId: code, before, after: c });
      return c;
    });
  }

  /**
   * Bảng chấm công theo ký hiệu: mỗi nhân viên một dòng, mỗi ngày một ô (kỳ công của công ty 27 → 26).
   * Ô lấy ký hiệu đã chấm; ngày chấm theo giờ vào/ra không có ký hiệu thì quy ra W / W/2, ngày có đơn nghỉ lấy ký hiệu của loại nghỉ.
   */
  async attendanceGrid(scope: { propertyId: string } | { hq: true }, from: IsoDate, to: IsoDate) {
    const n = daysBetween(from, to) + 1;
    if (n < 1 || n > 42) throw new BadRequestException('Khoảng ngày từ 1 đến 42 ngày');
    const days = Array.from({ length: n }, (_, i) => addDays(from, i));
    const emps = await this.prisma.employee.findMany({
      where: { ...('hq' in scope ? { orgUnit: OrgUnit.HQ } : { propertyId: scope.propertyId }), startDate: { lte: toDbDate(to) }, OR: [{ endDate: null }, { endDate: { gte: toDbDate(from) } }] },
      select: { id: true, code: true, fullName: true, department: true, position: true, orgUnit: true, propertyId: true, status: true },
      orderBy: [{ orgUnit: 'asc' }, { department: 'asc' }, { code: 'asc' }],
    });
    const ids = emps.map((e) => e.id);
    const [att, leaves, codes] = await Promise.all([
      this.prisma.attendance.findMany({ where: { employeeId: { in: ids }, date: { gte: toDbDate(from), lte: toDbDate(to) } } }),
      this.prisma.leaveRequest.findMany({ where: { employeeId: { in: ids }, status: LeaveStatus.APPROVED, fromDate: { lte: toDbDate(to) }, toDate: { gte: toDbDate(from) } } }),
      this.attendanceCodes(true),
    ]);
    const byLeave = (t: string) => codes.find((c) => c.leaveTypeCode === t)?.code ?? t;
    const rows = emps.map((e) => {
      const cells: Record<string, string> = {};
      const counts: Record<string, number> = {};
      let workDays = 0;
      for (const a of att.filter((x) => x.employeeId === e.id)) {
        const d = fromDbDate(a.date);
        const l = a.status === AttendanceStatus.LEAVE && !a.code ? leaves.find((x) => x.employeeId === e.id && a.date >= x.fromDate && a.date <= x.toDate) : undefined;
        const s = a.code ?? (l ? byLeave(l.typeCode) : a.status === AttendanceStatus.PRESENT ? (Number(a.workDays) >= 1 ? 'W' : Number(a.workDays) > 0 ? 'W/2' : '?') : a.status === AttendanceStatus.OFF ? 'OFF' : a.status === AttendanceStatus.ABSENT ? 'V' : 'P');
        cells[d] = s;
        counts[s] = (counts[s] ?? 0) + 1;
        workDays += Number(a.workDays);
      }
      return { employee: e, cells, counts, workDays };
    });
    const pids = 'hq' in scope ? [...new Set(emps.map((e) => e.propertyId))] : [scope.propertyId];
    const months = [...new Set(days.map(monthOf))];
    const periods = await this.prisma.timesheetPeriod.findMany({ where: { propertyId: { in: pids }, month: { in: months }, lockedAt: { not: null } }, select: { propertyId: true, month: true } });
    return { from, to, days, codes, rows, locked: periods };
  }

  /**
   * Nhập bảng chấm công ký hiệu từ file Excel của công ty (sheet "Chấm công …"). Xem trước rồi mới ghi.
   * Nhận nhân viên theo mã (cột MSNV) hoặc họ tên khi file chưa ghi mã; chỉ nhân viên ở cơ sở người nhập có quyền nhân sự
   * (văn phòng điều hành: nhân sự toàn chuỗi). Không ghi đè ngày đã tự chấm giờ vào/ra hoặc có đơn nghỉ đã duyệt.
   * Tháng đã khoá bảng công thì báo lỗi, không ghi.
   */
  async importAttendance(fileName: string, buf: Buffer, dryRun: boolean, u: AuthUser) {
    const sheets = await readXlsxGrids(buf, 'file chấm công');
    const order = [...sheets.filter((s) => norm(s.name).startsWith('cham cong')), ...sheets.filter((s) => !norm(s.name).startsWith('cham cong'))];
    let p: AttendanceSheet | null = null;
    for (const s of order) {
      const x = parseAttendanceSheet(s.name, s.grid);
      if (x.rows.length) {
        p = x;
        break;
      }
      p ??= x;
    }
    if (!p) throw new BadRequestException('File không có sheet nào');
    const errors = [...p.errors];
    const warnings = [...p.warnings];
    const codes = new Map((await this.attendanceCodes()).map((c) => [c.code, c]));
    const props = (await this.prisma.property.findMany({ select: { id: true } })).map((x) => x.id).filter((pid) => can(u, HR_EDIT, pid) && hasPerm(u, 'HR.ATTENDANCE', pid));
    const chain = hasChainPerm(u, 'HR.EMPLOYEE');
    const emps = await this.prisma.employee.findMany({
      where: { status: { not: EmploymentStatus.TERMINATED }, OR: [{ orgUnit: OrgUnit.PROPERTY, propertyId: { in: props } }, ...(chain ? [{ orgUnit: OrgUnit.HQ }] : [])] },
      select: { id: true, code: true, fullName: true, propertyId: true, orgUnit: true },
    });
    const exact = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
    const matched: { r: AttendanceSheet['rows'][number]; e: (typeof emps)[number] }[] = [];
    const unmatched: { row: number; code: string; fullName: string; unit: string; days: number }[] = [];
    for (const r of p.rows) {
      let hit = r.code ? emps.filter((e) => e.code === r.code) : emps.filter((e) => exact(e.fullName) === exact(r.fullName));
      if (!r.code && !hit.length) hit = emps.filter((e) => norm(e.fullName) === norm(r.fullName));
      if (hit.length > 1) errors.push(`Hàng ${r.row}: họ tên "${r.fullName}" trùng ${hit.length} nhân viên (${hit.map((e) => e.code).join(', ')}); ghi mã nhân viên vào cột MSNV`);
      else if (!hit.length) unmatched.push({ row: r.row, code: r.code, fullName: r.fullName, unit: r.unit, days: Object.keys(r.days).length });
      else if (matched.some((m) => m.e.id === hit[0].id)) errors.push(`Hàng ${r.row}: ${hit[0].code} ${hit[0].fullName} đã có ở dòng khác`);
      else matched.push({ r, e: hit[0] });
    }
    const unknown = new Map<string, string[]>();
    for (const { r } of matched) for (const [d, s] of Object.entries(r.days)) if (!codes.has(s)) unknown.set(s, [...(unknown.get(s) ?? []), `hàng ${r.row} ngày ${d}`]);
    for (const [s, where] of unknown) errors.push(`Ký hiệu "${s}" chưa có trong danh mục (${where.length} ô: ${where.slice(0, 3).join('; ')}${where.length > 3 ? '…' : ''}). Thêm ở Nhân sự > Ca làm việc > Ký hiệu chấm công hoặc sửa file`);
    const from = p.from!;
    const to = p.to!;
    const ids = matched.map((m) => m.e.id);
    const [existing, periods] = await Promise.all([
      ids.length ? this.prisma.attendance.findMany({ where: { employeeId: { in: ids }, date: { gte: toDbDate(from), lte: toDbDate(to) } }, select: { employeeId: true, date: true, source: true, status: true, code: true } }) : [],
      this.prisma.timesheetPeriod.findMany({ where: { propertyId: { in: [...new Set(matched.map((m) => m.e.propertyId))] }, lockedAt: { not: null } }, select: { propertyId: true, month: true } }),
    ]);
    const lockedHit = new Set<string>();
    const writes: { e: (typeof emps)[number]; date: IsoDate; code: string }[] = [];
    const rows = matched.map(({ r, e }) => {
      const counts: Record<string, number> = {};
      let workDays = 0;
      let kept = 0;
      let replaced = 0;
      for (const [d, s] of Object.entries(r.days) as [IsoDate, string][]) {
        const c = codes.get(s);
        if (!c) continue;
        const ex = existing.find((x) => x.employeeId === e.id && fromDbDate(x.date) === d);
        // giữ ngày nhân viên tự chấm giờ vào/ra, ngày có đơn nghỉ đã duyệt
        if (ex && (ex.source === 'CLOCK' || (ex.status === AttendanceStatus.LEAVE && !ex.code))) {
          kept++;
          continue;
        }
        if (periods.some((x) => x.propertyId === e.propertyId && x.month === monthOf(d))) lockedHit.add(`${e.propertyId} tháng ${monthOf(d)}`);
        if (ex) replaced++;
        counts[s] = (counts[s] ?? 0) + 1;
        workDays += Number(c.workDays);
        writes.push({ e, date: d, code: s });
      }
      return { row: r.row, employeeId: e.id, code: e.code, fullName: e.fullName, propertyId: e.propertyId, orgUnit: e.orgUnit, days: Object.values(counts).reduce((a, b) => a + b, 0), workDays, counts, kept, replaced };
    });
    for (const l of lockedHit) errors.push(`Bảng công ${l} đã khoá: quản lý mở khoá ở Nhân sự > Bảng công rồi nhập lại`);
    const result = {
      sheet: p.sheet,
      fileName,
      from,
      to,
      rows,
      unmatched,
      errors,
      warnings,
      totals: { employees: rows.length, cells: writes.length, workDays: rows.reduce((s, r) => s + r.workDays, 0) },
      imported: false,
    };
    if (dryRun) return result;
    if (errors.length) throw new BadRequestException(errors.slice(0, 10).join('; '));
    if (!writes.length) throw new BadRequestException('Không có ô chấm công nào để ghi');
    await this.prisma.$transaction(
      async (tx) => {
        for (const w of writes) {
          const c = codes.get(w.code)!;
          const where = { employeeId_date: { employeeId: w.e.id, date: toDbDate(w.date) } };
          const set = { status: c.status, workDays: new D(c.workDays), code: c.code, source: 'IMPORT', note: `Nhập từ ${fileName}`.slice(0, 200), updatedBy: u.username };
          await tx.attendance.upsert({ where, create: { employeeId: w.e.id, date: toDbDate(w.date), propertyId: w.e.propertyId, ...set }, update: set });
        }
        for (const r of rows) {
          await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'hr.attendance.import', entity: 'employee', entityId: r.employeeId, after: { file: fileName, from, to, days: r.days, workDays: r.workDays, counts: r.counts, replaced: r.replaced, kept: r.kept } });
        }
      },
      { timeout: 120_000 },
    );
    return { ...result, imported: true };
  }
}
