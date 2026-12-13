import { BadRequestException, Body, Controller, Delete, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { EmploymentStatus, Role } from '@lc/db';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { addDays, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
export const hiringAlertDays = () => {
  const v = Number(process.env.PREOPENING_HIRING_ALERT_DAYS ?? 14);
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 14;
};

export class HiringPlanDto {
  @Matches(/^[A-Z][A-Z0-9_]{1,19}$/, { message: 'Mã bộ phận viết hoa (FO, HK, FB, KITCHEN, SPA, ENG…)' }) department!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) needBy!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(500) targetHeadcount!: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export type HiringFlag = 'OK' | 'AT_RISK' | 'LATE' | 'UPCOMING';
/** OK đủ người; LATE quá mốc vẫn thiếu; AT_RISK thiếu và còn ≤ N ngày; UPCOMING thiếu nhưng còn xa */
export function hiringFlag(needBy: string, today: string, gap: number, alertDays: number): HiringFlag {
  if (gap <= 0) return 'OK';
  if (needBy < today) return 'LATE';
  return needBy <= addDays(today as IsoDate, alertDays) ? 'AT_RISK' : 'UPCOMING';
}

/** Phase 164: kế hoạch tuyển dụng trước khai trương theo bộ phận và mốc, so với nhân viên đã nhận việc */
@Injectable()
export class PreopeningHiringService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async status(pid: string, now = new Date()) {
    const today = todayVN(now);
    const plans = await this.prisma.preopeningHiringPlan.findMany({ where: { propertyId: pid }, orderBy: [{ needBy: 'asc' }, { department: 'asc' }] });
    if (!plans.length) return { today, alertDays: hiringAlertDays(), rows: [] };
    const emps = await this.prisma.employee.findMany({ where: { propertyId: pid, status: { in: [EmploymentStatus.ACTIVE, EmploymentStatus.ON_LEAVE] } }, select: { department: true, startDate: true } });
    const rows = plans.map((p) => {
      const needBy = fromDbDate(p.needBy);
      const hired = emps.filter((e) => e.department.toUpperCase() === p.department && fromDbDate(e.startDate) <= needBy).length;
      const gap = p.targetHeadcount - hired;
      return { ...p, needBy, hired, gap: Math.max(0, gap), flag: hiringFlag(needBy, today, gap, hiringAlertDays()) };
    });
    return { today, alertDays: hiringAlertDays(), rows };
  }

  async upsert(pid: string, dto: HiringPlanDto, u: AuthUser) {
    const department = dto.department.trim().toUpperCase();
    return this.prisma.$transaction(async (tx) => {
      const key = { propertyId_department_needBy: { propertyId: pid, department, needBy: toDbDate(dto.needBy as IsoDate) } };
      const before = await tx.preopeningHiringPlan.findUnique({ where: key });
      const r = await tx.preopeningHiringPlan.upsert({ where: key, create: { propertyId: pid, department, needBy: toDbDate(dto.needBy as IsoDate), targetHeadcount: dto.targetHeadcount, note: dto.note?.trim() || null, createdBy: u.username }, update: { targetHeadcount: dto.targetHeadcount, note: dto.note?.trim() || null } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'hr.preopening_plan', entity: 'preopening_hiring_plan', entityId: r.id, before: before ? { targetHeadcount: before.targetHeadcount } : undefined, after: { department, needBy: dto.needBy, targetHeadcount: dto.targetHeadcount } });
      return r;
    });
  }

  async remove(pid: string, id: string, u: AuthUser) {
    const p = await this.prisma.preopeningHiringPlan.findFirst({ where: { id, propertyId: pid } });
    if (!p) throw new NotFoundException('Không có dòng kế hoạch');
    if (fromDbDate(p.needBy) < todayVN()) throw new BadRequestException('Mốc đã qua: giữ lại để đối chiếu');
    return this.prisma.$transaction(async (tx) => {
      await tx.preopeningHiringPlan.delete({ where: { id } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'hr.preopening_plan_remove', entity: 'preopening_hiring_plan', entityId: id, before: { department: p.department, needBy: fromDbDate(p.needBy), targetHeadcount: p.targetHeadcount } });
      return { ok: true };
    });
  }
}

@Controller('properties/:propertyId/preopening-hiring')
export class PreopeningHiringController {
  constructor(private readonly svc: PreopeningHiringService) {}

  @Allow([Role.MANAGER, Role.HR], 'param:propertyId')
  @Get()
  list(@Param('propertyId') pid: string) {
    return this.svc.status(pid);
  }

  @Allow([Role.MANAGER, Role.HR], 'param:propertyId')
  @Perm('HR.PREOPENING')
  @Post()
  upsert(@Param('propertyId') pid: string, @Body() dto: HiringPlanDto, @CurrentUser() u: AuthUser) {
    return this.svc.upsert(pid, dto, u);
  }

  @Allow([Role.MANAGER, Role.HR], 'param:propertyId')
  @Perm('HR.PREOPENING')
  @Delete(':id')
  remove(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.remove(pid, id, u);
  }
}
