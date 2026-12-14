import { BadRequestException, Injectable } from '@nestjs/common';
import { AttendanceStatus, EmploymentStatus, OrgUnit, Prisma, Role, RosterKind } from '@lc/db';
import { attendanceCode, guessOrg, toDbDate, validateOrg, type IsoDate } from '@lc/shared';
import { can, hasChainPerm, hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { loadWorkbookGrids } from '../common/xlsx-grid';
import { norm } from '../common/xlsx-grid';
import { PrismaService } from '../prisma/prisma.service';
import { pickAttendanceSheet, readStaffIndex } from './attendance-import';
import { HR_EDIT } from './workforce.service';

const day = (s: string) => new Date(`${s}T00:00:00Z`);

/**
 * 15/12/2026: nhập bảng chấm công của công ty (sheet "Chấm công" trong file bảng lương) vào PMS.
 * - Mỗi ô thành một ngày chấm công (ký hiệu, trạng thái, số công, giờ tăng ca), nguồn IMPORT.
 *   Không ghi đè ngày đã chấm bằng máy / điện thoại (CLOCK) và ngày nghỉ theo đơn đã duyệt; không ghi vào tháng đã khoá bảng công.
 * - Lịch ca: thêm ngày còn trống theo mã ca của ký hiệu (W, W/2, N, N/2) hoặc nghỉ tuần.
 * - Tuỳ chọn cập nhật hồ sơ: chức vụ, ngày nhận việc, số điện thoại, khối / cấp / bộ phận đoán theo chức vụ và đơn vị.
 * Nhân viên nhận theo mã (cột MSNV, hoặc mã ở sheet "Bảng lương" cùng file theo họ tên), sau đó theo họ tên trong hồ sơ.
 */
@Injectable()
export class AttendanceImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async importFile(fileName: string, buf: Buffer, dryRun: boolean, applyProfile: boolean, u: AuthUser) {
    const sheets = await loadWorkbookGrids(buf, 'file chấm công');
    const parsed = pickAttendanceSheet(sheets);
    const errors = [...parsed.errors];
    const warnings = [...parsed.warnings];
    // sheet bảng lương cùng file: mã nhân viên, đơn vị, chức vụ theo họ tên
    const payRows = sheets.map((s) => readStaffIndex(s.grid)).find((x) => x.length) ?? [];
    const emps = await this.prisma.employee.findMany({
      where: { status: { not: EmploymentStatus.TERMINATED } },
      select: { id: true, code: true, fullName: true, propertyId: true, position: true, phone: true, startDate: true, orgUnit: true, orgLevel: true, department: true },
    });
    const shifts = await this.prisma.shift.findMany({ where: { isActive: true }, select: { id: true, code: true, propertyId: true } });

    type Emp = (typeof emps)[number];
    const lines: {
      row: number;
      fullName: string;
      emp: Emp | null;
      matchedBy: 'code' | 'payroll' | 'name' | null;
      unit: string;
      position: string;
      days: (typeof parsed.rows)[number]['days'];
      workDays: number;
      fileWorkDays: number | null;
      profile: { position?: string; startDate?: string; phone?: string; orgUnit?: OrgUnit; orgLevel?: string; department?: string };
    }[] = [];
    for (const r of parsed.rows) {
      const p = payRows.find((x) => norm(x.fullName) === norm(r.fullName));
      let emp: Emp | null = null;
      let matchedBy: (typeof lines)[number]['matchedBy'] = null;
      if (r.code) {
        emp = emps.find((e) => e.code === r.code) ?? null;
        if (emp) matchedBy = 'code';
      }
      if (!emp && p) {
        emp = emps.find((e) => e.code === p.code) ?? null;
        if (emp) matchedBy = 'payroll';
      }
      if (!emp) {
        const same = emps.filter((e) => norm(e.fullName) === norm(r.fullName));
        if (same.length === 1) [emp, matchedBy] = [same[0], 'name'];
        else if (same.length > 1) warnings.push(`Hàng ${r.row} (${r.fullName}): trùng họ tên ${same.length} hồ sơ, hãy ghi MSNV trong file`);
      }
      const unit = p?.unit || r.unit;
      const position = r.position || p?.position || '';
      const profile: (typeof lines)[number]['profile'] = {};
      if (emp && applyProfile) {
        if (position && position !== emp.position) profile.position = position;
        if (r.startDate && r.startDate !== emp.startDate.toISOString().slice(0, 10)) profile.startDate = r.startDate;
        if (r.phone && r.phone !== emp.phone) profile.phone = r.phone;
        const g = guessOrg(position, unit);
        if (g && !validateOrg(g.unit, g.level, g.department) && (g.unit !== emp.orgUnit || g.level !== emp.orgLevel || g.department !== emp.department)) {
          if ((g.unit === 'HQ' || emp.orgUnit === OrgUnit.HQ) && !hasChainPerm(u, 'HR.EMPLOYEE')) warnings.push(`${emp.code}: chuyển khối văn phòng điều hành cần quyền hồ sơ toàn chuỗi, bỏ qua`);
          else Object.assign(profile, { orgUnit: g.unit as OrgUnit, orgLevel: g.level, department: g.department });
        }
      }
      lines.push({ row: r.row, fullName: r.fullName, emp, matchedBy, unit, position, days: r.days, workDays: r.workDays, fileWorkDays: r.fileWorkDays, profile });
    }
    const matched = lines.filter((l) => l.emp);
    const unmatched = lines.filter((l) => !l.emp).map((l) => ({ row: l.row, fullName: l.fullName, unit: l.unit }));
    // quyền theo cơ sở và tháng đã khoá
    const pids = [...new Set(matched.map((l) => l.emp!.propertyId))];
    const denied = pids.filter((pid) => !can(u, HR_EDIT, pid) || !hasPerm(u, 'HR.ATTENDANCE', pid));
    if (denied.length) errors.push(`Không có quyền chấm công ở cơ sở: ${denied.join(', ')}`);
    if (applyProfile && pids.some((pid) => !hasPerm(u, 'HR.EMPLOYEE', pid)) && matched.some((l) => Object.keys(l.profile).length)) errors.push('Cập nhật hồ sơ cần quyền Hồ sơ nhân viên (HR.EMPLOYEE)');
    const months = [...new Set(matched.flatMap((l) => l.days.map((d) => d.date.slice(0, 7))))];
    const locked = months.length ? await this.prisma.timesheetPeriod.findMany({ where: { propertyId: { in: pids }, month: { in: months }, lockedAt: { not: null } } }) : [];
    for (const l of locked) errors.push(`Bảng công ${l.month} của ${l.propertyId} đã khoá: mở khoá trước khi nhập`);
    // ngày đã có chấm công máy hoặc đơn nghỉ: giữ nguyên
    const existing = matched.length && parsed.from && parsed.to
      ? await this.prisma.attendance.findMany({ where: { employeeId: { in: matched.map((l) => l.emp!.id) }, date: { gte: day(parsed.from), lte: day(parsed.to) } }, select: { employeeId: true, date: true, source: true, status: true, code: true } })
      : [];
    const keep = (empId: string, date: IsoDate) => existing.find((a) => a.employeeId === empId && a.date.toISOString().slice(0, 10) === date && (a.source === 'CLOCK' || (a.status === AttendanceStatus.LEAVE && !a.code)));
    const counts: Record<string, number> = {};
    let toWrite = 0;
    let kept = 0;
    for (const l of matched)
      for (const d of l.days) {
        counts[d.code] = (counts[d.code] ?? 0) + 1;
        if (keep(l.emp!.id, d.date)) kept++;
        else toWrite++;
      }
    const preview = {
      fileName,
      sheet: parsed.sheet,
      from: parsed.from,
      to: parsed.to,
      counts,
      toWrite,
      kept,
      lines: lines.map((l) => ({
        row: l.row,
        fullName: l.fullName,
        code: l.emp?.code ?? null,
        propertyId: l.emp?.propertyId ?? null,
        matchedBy: l.matchedBy,
        unit: l.unit,
        position: l.position,
        days: l.days.length,
        workDays: l.workDays,
        fileWorkDays: l.fileWorkDays,
        profile: l.profile,
      })),
      unmatched,
      errors,
      warnings,
      committed: false,
    };
    if (dryRun || errors.length || !matched.length) return preview;

    const now = new Date();
    await this.prisma.$transaction(
      async (tx) => {
        for (const l of matched) {
          const e = l.emp!;
          const manager = can(u, [Role.MANAGER], e.propertyId);
          for (const d of l.days) {
            if (keep(e.id, d.date)) continue;
            const c = attendanceCode(d.code)!;
            const ot = Math.round(d.otHours * 60);
            const data = {
              propertyId: e.propertyId,
              status: c.status as AttendanceStatus,
              code: c.code,
              checkIn: null,
              checkOut: null,
              workedMinutes: 0,
              lateMinutes: 0,
              earlyMinutes: 0,
              workDays: new Prisma.Decimal(c.workDays),
              // giờ tăng ca ghi trên bảng công: quản lý nhập thì coi như đã duyệt, người khác nhập thì chờ duyệt (Phase 29)
              otRequestedMinutes: ot,
              otMinutes: manager ? ot : 0,
              otDecidedAt: manager && ot ? now : null,
              otDecidedBy: manager && ot ? u.username : null,
              source: 'IMPORT',
              note: `Nhập từ ${fileName}`.slice(0, 200),
              updatedBy: u.username,
            };
            await tx.attendance.upsert({ where: { employeeId_date: { employeeId: e.id, date: toDbDate(d.date) } }, create: { employeeId: e.id, date: toDbDate(d.date), ...data }, update: data });
            // lịch ca: chỉ thêm ngày còn trống
            const kind = c.status === 'OFF' ? RosterKind.OFF : c.status === 'PRESENT' ? RosterKind.SHIFT : null;
            const shiftId = c.shift ? shifts.find((s) => s.propertyId === e.propertyId && s.code === c.shift)?.id ?? null : null;
            if (kind && (kind === RosterKind.OFF || shiftId)) {
              const has = await tx.rosterEntry.findUnique({ where: { employeeId_date: { employeeId: e.id, date: toDbDate(d.date) } }, select: { id: true } });
              if (!has) await tx.rosterEntry.create({ data: { employeeId: e.id, date: toDbDate(d.date), kind, shiftId: kind === RosterKind.SHIFT ? shiftId : null, note: 'Theo bảng công', updatedBy: u.username } });
            }
          }
          if (Object.keys(l.profile).length) {
            const { startDate, orgLevel, ...rest } = l.profile;
            const after = await tx.employee.update({
              where: { id: e.id },
              data: { ...rest, ...(startDate ? { startDate: day(startDate) } : {}), ...(orgLevel ? { orgLevel: orgLevel as never } : {}) },
              select: { code: true, position: true, orgUnit: true, orgLevel: true, department: true, startDate: true },
            });
            await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.employee.update', entity: 'employee', entityId: e.id, before: { position: e.position, orgUnit: e.orgUnit, orgLevel: e.orgLevel, department: e.department, startDate: e.startDate }, after: { ...after, source: 'attendance.import' }, sensitive: true });
          }
        }
        await this.audit.log(tx, { actor: u.username, action: 'hr.attendance.import', entity: 'attendance', after: { fileName, sheet: parsed.sheet, from: parsed.from, to: parsed.to, employees: matched.length, written: toWrite, kept, counts, properties: pids } });
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    return { ...preview, committed: true };
  }
}

export function assertXlsx(file: Express.Multer.File | undefined) {
  if (!file?.buffer?.length) throw new BadRequestException('Chưa chọn file bảng công');
  if (!/\.xlsx$/i.test(file.originalname)) throw new BadRequestException('Chỉ nhận file Excel .xlsx');
}
