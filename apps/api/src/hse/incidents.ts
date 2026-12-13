import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Prisma } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import {
  addDays, closeBlockers, fmtDate, fromDbDate, INCIDENT_DUTIES, INCIDENT_DUTY_LABEL, INCIDENT_KIND_LABEL, INCIDENT_KINDS, INCIDENT_STATUSES, INJURY_SEVERITIES, INJURY_SEVERITY_LABEL, isHarm, ltifr,
  requiredDuties, ROOT_CAUSE_CATEGORIES, statutoryPeriod, toDbDate, type IncidentDuty, type IsoDate,
} from '@lc/shared';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { DATE, STAFF, todayVN, type Db } from './common';

export class IncidentReportDto {
  @IsString() @MaxLength(40) propertyId!: string;
  @IsIn(INCIDENT_KINDS) kind!: string;
  @IsOptional() @IsIn(INJURY_SEVERITIES) severity?: string;
  @IsISO8601() occurredAt!: string;
  @IsString() @MinLength(2) @MaxLength(160) location!: string;
  @IsOptional() @IsString() @MaxLength(20) department?: string;
  @IsString() @MinLength(10) @MaxLength(3000) description!: string;
  @IsOptional() @IsString() @MaxLength(1000) immediateAction?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) injuredEmployeeIds?: string[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(500) injuredCount?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3650) daysLost?: number;
  @IsOptional() @IsBoolean() anonymous?: boolean;
}
export class InvestigateDto {
  @IsString() @MinLength(20) @MaxLength(3000) rootCause!: string;
  @IsIn(ROOT_CAUSE_CATEGORIES) rootCauseCategory!: string;
  @IsOptional() @IsIn(INJURY_SEVERITIES) severity?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) injuredEmployeeIds?: string[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(500) injuredCount?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3650) daysLost?: number;
}
export class ActionDto {
  @IsIn(['CORRECTIVE', 'PREVENTIVE']) kind!: 'CORRECTIVE' | 'PREVENTIVE';
  @IsString() @MinLength(10) @MaxLength(1000) description!: string;
  @IsString() @MinLength(2) @MaxLength(80) owner!: string;
  @Matches(DATE) dueDate!: string;
}
export class DoneDto {
  @IsString() @MinLength(5) @MaxLength(1000) note!: string;
}
export class DutyDto {
  @IsIn(INCIDENT_DUTIES) item!: IncidentDuty;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class CloseDto {
  @IsString() @MinLength(10) @MaxLength(1000) closeNote!: string;
  @IsOptional() @IsString() @MinLength(20) @MaxLength(1000) noActionReason?: string;
}
export class IncidentQuery {
  @IsOptional() @IsIn([...INCIDENT_STATUSES, 'open', 'all']) status?: string;
}
export class IncidentReportQuery {
  @Type(() => Number) @IsInt() @Min(2020) @Max(2100) year!: number;
  @IsIn(['H1', 'FY']) half!: 'H1' | 'FY';
}

const PERM_MSG = 'Bạn chưa được cấp quyền sổ sự cố an toàn lao động (HSE.INCIDENT)';

/** Phase 172: sổ tai nạn lao động, bệnh nghề nghiệp, sự cố suýt xảy ra; điều tra nguyên nhân gốc, hành động khắc phục, việc theo quy định */
@Injectable()
export class SafetyIncidentService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Mọi nhân viên báo được; người có HSE.INCIDENT mới ghi được tên người bị nạn và số ngày nghỉ */
  async report(u: AuthUser, dto: IncidentReportDto, now = new Date()) {
    if (!can(u, STAFF, dto.propertyId)) throw new ForbiddenException('Bạn không làm việc ở cơ sở này');
    const manager = hasPerm(u, 'HSE.INCIDENT', dto.propertyId);
    const at = new Date(dto.occurredAt);
    if (at.getTime() > now.getTime() + 5 * 60_000) throw new BadRequestException('Thời điểm xảy ra không được sau bây giờ');
    if (at.getTime() < now.getTime() - 90 * 86_400_000) throw new BadRequestException('Chỉ báo sự cố trong 90 ngày qua');
    const harm = isHarm(dto.kind);
    if (dto.kind === 'INJURY' && !dto.severity) throw new BadRequestException('Chọn mức độ tai nạn (nhẹ, nặng, chết người)');
    if (!harm && dto.severity) throw new BadRequestException('Mức độ chỉ ghi cho tai nạn / bệnh nghề nghiệp');
    if (dto.anonymous && harm) throw new BadRequestException('Tai nạn lao động không báo ẩn danh (cần người làm chứng)');
    const ids = manager ? [...new Set(dto.injuredEmployeeIds ?? [])] : [];
    if (ids.length) {
      const n = await this.prisma.employee.count({ where: { id: { in: ids } } });
      if (n !== ids.length) throw new BadRequestException('Có người bị nạn không có trong danh sách nhân viên');
    }
    const injured = harm ? Math.max(dto.injuredCount ?? 1, ids.length, 1) : 0;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('safety_incident_code'))`;
      const year = todayVN(now).slice(0, 4);
      const n = await tx.safetyIncident.count({ where: { code: { startsWith: `AT-${year}-` } } });
      const code = `AT-${year}-${String(n + 1).padStart(4, '0')}`;
      const i = await tx.safetyIncident.create({
        data: {
          code, propertyId: dto.propertyId, kind: dto.kind, severity: harm ? dto.severity ?? null : null, occurredAt: at, location: dto.location.trim(), department: dto.department?.trim().toUpperCase() || null,
          description: dto.description.trim(), immediateAction: dto.immediateAction?.trim() || null, injuredEmployeeIds: ids, injuredCount: injured, daysLost: manager ? dto.daysLost ?? 0 : 0,
          anonymous: !!dto.anonymous, reportedBy: u.username,
        },
      });
      await this.audit.log(tx, { actor: dto.anonymous ? 'anonymous' : u.username, propertyId: dto.propertyId, action: 'hse.incident.report', entity: 'safety_incident', entityId: i.id, after: { code, kind: dto.kind, severity: i.severity, injuredCount: injured } });
      if (dto.severity === 'SERIOUS' || dto.severity === 'FATAL') {
        await tx.hrAlert.create({ data: { propertyId: dto.propertyId, kind: 'SAFETY_INCIDENT_SERIOUS', refKey: `SAFETY_INCIDENT_SERIOUS:${i.id}`, title: `${code}: tai nạn lao động ${INJURY_SEVERITY_LABEL[dto.severity as 'SERIOUS']} lúc ${fmtDate(todayVN(at))}, ${injured} người: kiểm tra việc khai báo ngay`, detail: { code, severity: dto.severity, injuredCount: injured } } });
      }
      return { id: i.id, code, status: i.status };
    });
  }

  private async load(id: string) {
    const i = await this.prisma.safetyIncident.findUnique({ where: { id }, include: { actions: { orderBy: { createdAt: 'asc' } } } });
    if (!i) throw new NotFoundException('Không có sự cố này');
    return i;
  }
  private async managed(u: AuthUser, id: string) {
    const i = await this.load(id);
    if (!hasPerm(u, 'HSE.INCIDENT', i.propertyId)) throw new ForbiddenException(PERM_MSG);
    return i;
  }
  private view(i: Awaited<ReturnType<SafetyIncidentService['load']>>, full: boolean, names: Map<string, string>) {
    const base = { id: i.id, code: i.code, propertyId: i.propertyId, kind: i.kind, severity: i.severity, occurredAt: i.occurredAt, location: i.location, department: i.department, description: i.description, immediateAction: i.immediateAction, status: i.status, reportedAt: i.reportedAt, reportedBy: i.anonymous ? null : i.reportedBy, anonymous: i.anonymous };
    if (!full) return base;
    const checklist = (i.checklist ?? {}) as Record<string, { doneAt?: string; by?: string; note?: string }>;
    const duties = requiredDuties(i).map((k) => ({ item: k, label: INCIDENT_DUTY_LABEL[k], doneAt: checklist[k]?.doneAt ?? null, by: checklist[k]?.by ?? null, note: checklist[k]?.note ?? null }));
    return {
      ...base, injured: i.injuredEmployeeIds.map((x) => names.get(x) ?? x), injuredEmployeeIds: i.injuredEmployeeIds, injuredCount: i.injuredCount, daysLost: i.daysLost,
      rootCause: i.rootCause, rootCauseCategory: i.rootCauseCategory, investigatedBy: i.investigatedBy, investigatedAt: i.investigatedAt, noActionReason: i.noActionReason,
      closedBy: i.closedBy, closedAt: i.closedAt, closeNote: i.closeNote, duties,
      actions: i.actions.map((a) => ({ ...a, dueDate: fromDbDate(a.dueDate) })),
      blockers: i.status === 'CLOSED' ? [] : closeBlockers({ ...i, checklist }),
    };
  }
  private async names(ids: string[]) {
    if (!ids.length) return new Map<string, string>();
    const rows = await this.prisma.employee.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, fullName: true } });
    return new Map(rows.map((r) => [r.id, `${r.code} ${r.fullName}`]));
  }

  async list(u: AuthUser, pid: string, q: IncidentQuery) {
    const full = hasPerm(u, 'HSE.INCIDENT', pid);
    const status = q.status === 'all' ? {} : q.status && q.status !== 'open' ? { status: q.status } : { status: { not: 'CLOSED' } };
    const rows = await this.prisma.safetyIncident.findMany({ where: { propertyId: pid, ...status, ...(full ? {} : { reportedBy: u.username }) }, include: { actions: { select: { status: true, dueDate: true } } }, orderBy: { occurredAt: 'desc' }, take: 200 });
    const today = todayVN();
    return {
      canManage: full,
      rows: rows.map((i) => ({
        id: i.id, code: i.code, kind: i.kind, severity: i.severity, occurredAt: i.occurredAt, location: i.location, status: i.status, injuredCount: full ? i.injuredCount : undefined, daysLost: full ? i.daysLost : undefined,
        actions: i.actions.length, openActions: i.actions.filter((a) => a.status !== 'VERIFIED').length, overdue: i.actions.filter((a) => a.status === 'OPEN' && fromDbDate(a.dueDate) < today).length,
      })),
    };
  }

  async get(u: AuthUser, id: string) {
    const i = await this.load(id);
    const full = hasPerm(u, 'HSE.INCIDENT', i.propertyId);
    if (!full && i.reportedBy !== u.username) throw new ForbiddenException(PERM_MSG);
    return this.view(i, full, full ? await this.names(i.injuredEmployeeIds) : new Map());
  }

  async investigate(u: AuthUser, id: string, dto: InvestigateDto) {
    const i = await this.managed(u, id);
    if (i.status === 'CLOSED') throw new ConflictException({ statusCode: 409, code: 'HSE_LOCKED', message: 'Sự cố đã đóng' });
    if (i.kind === 'INJURY' && dto.severity === undefined && !i.severity) throw new BadRequestException('Chọn mức độ tai nạn');
    if (!isHarm(i.kind) && dto.severity) throw new BadRequestException('Mức độ chỉ ghi cho tai nạn / bệnh nghề nghiệp');
    const ids = dto.injuredEmployeeIds ? [...new Set(dto.injuredEmployeeIds)] : i.injuredEmployeeIds;
    if (dto.injuredEmployeeIds?.length) {
      const n = await this.prisma.employee.count({ where: { id: { in: ids } } });
      if (n !== ids.length) throw new BadRequestException('Có người bị nạn không có trong danh sách nhân viên');
    }
    const data: Prisma.SafetyIncidentUpdateInput = {
      rootCause: dto.rootCause.trim(), rootCauseCategory: dto.rootCauseCategory, investigatedBy: u.username, investigatedAt: new Date(),
      status: i.actions.length ? 'ACTIONS' : 'INVESTIGATING', injuredEmployeeIds: ids,
      ...(isHarm(i.kind) ? { severity: dto.severity ?? i.severity, injuredCount: Math.max(dto.injuredCount ?? i.injuredCount, ids.length, 1), daysLost: dto.daysLost ?? i.daysLost } : {}),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.safetyIncident.update({ where: { id }, data });
      await this.audit.log(tx, { actor: u.username, propertyId: i.propertyId, action: 'hse.incident.investigate', entity: 'safety_incident', entityId: id, before: { severity: i.severity, daysLost: i.daysLost, rootCauseCategory: i.rootCauseCategory }, after: { severity: data.severity ?? i.severity, daysLost: data.daysLost ?? i.daysLost, rootCauseCategory: dto.rootCauseCategory } });
    });
    return this.get(u, id);
  }

  async addAction(u: AuthUser, id: string, dto: ActionDto, now = new Date()) {
    const i = await this.managed(u, id);
    if (i.status === 'CLOSED') throw new ConflictException({ statusCode: 409, code: 'HSE_LOCKED', message: 'Sự cố đã đóng' });
    const due = dto.dueDate as IsoDate;
    if (due < todayVN(now)) throw new BadRequestException('Hạn hoàn thành không được trước hôm nay');
    if (due > addDays(todayVN(now), 365)) throw new BadRequestException('Hạn hoàn thành tối đa 1 năm');
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.safetyIncidentAction.create({ data: { incidentId: id, kind: dto.kind, description: dto.description.trim(), owner: dto.owner.trim(), dueDate: toDbDate(due), createdBy: u.username } });
      if (i.status !== 'ACTIONS' && i.rootCause) await tx.safetyIncident.update({ where: { id }, data: { status: 'ACTIONS' } });
      await this.audit.log(tx, { actor: u.username, propertyId: i.propertyId, action: 'hse.incident.action', entity: 'safety_incident_action', entityId: a.id, after: { incident: i.code, kind: dto.kind, owner: a.owner, dueDate: due } });
      return { ...a, dueDate: due };
    });
  }

  private async action(u: AuthUser, actionId: string) {
    const a = await this.prisma.safetyIncidentAction.findUnique({ where: { id: actionId }, include: { incident: { select: { id: true, code: true, propertyId: true, status: true } } } });
    if (!a) throw new NotFoundException('Không có hành động này');
    if (!hasPerm(u, 'HSE.INCIDENT', a.incident.propertyId)) throw new ForbiddenException(PERM_MSG);
    if (a.incident.status === 'CLOSED') throw new ConflictException({ statusCode: 409, code: 'HSE_LOCKED', message: 'Sự cố đã đóng' });
    return a;
  }

  async completeAction(u: AuthUser, actionId: string, note: string) {
    const a = await this.action(u, actionId);
    if (a.status !== 'OPEN') throw new ConflictException({ statusCode: 409, code: 'HSE_ACTION_STATE', message: 'Hành động đã ghi xong' });
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.safetyIncidentAction.update({ where: { id: actionId }, data: { status: 'DONE', doneBy: u.username, doneAt: new Date(), doneNote: note.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.incident.propertyId, action: 'hse.incident.action_done', entity: 'safety_incident_action', entityId: actionId, after: { incident: a.incident.code } });
      return r;
    });
  }

  /** Người xác nhận phải khác người ghi làm xong (kiểm tra tại hiện trường) */
  async verifyAction(u: AuthUser, actionId: string) {
    const a = await this.action(u, actionId);
    if (a.status !== 'DONE') throw new ConflictException({ statusCode: 409, code: 'HSE_ACTION_STATE', message: a.status === 'OPEN' ? 'Hành động chưa ghi làm xong' : 'Hành động đã được xác nhận' });
    if (a.doneBy === u.username) throw new ForbiddenException({ statusCode: 403, code: 'HSE_SELF_VERIFY', message: 'Người ghi làm xong không tự xác nhận: nhờ người khác kiểm tra tại chỗ' });
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.safetyIncidentAction.update({ where: { id: actionId }, data: { status: 'VERIFIED', verifiedBy: u.username, verifiedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.incident.propertyId, action: 'hse.incident.action_verify', entity: 'safety_incident_action', entityId: actionId, after: { incident: a.incident.code, doneBy: a.doneBy } });
      return r;
    });
  }

  async tickDuty(u: AuthUser, id: string, dto: DutyDto) {
    const i = await this.managed(u, id);
    if (i.status === 'CLOSED') throw new ConflictException({ statusCode: 409, code: 'HSE_LOCKED', message: 'Sự cố đã đóng' });
    if (!requiredDuties(i).includes(dto.item)) throw new BadRequestException('Việc này không áp dụng cho sự cố này');
    const checklist = { ...((i.checklist ?? {}) as Record<string, unknown>), [dto.item]: { doneAt: new Date().toISOString(), by: u.username, note: dto.note?.trim() || null } };
    await this.prisma.$transaction(async (tx) => {
      await tx.safetyIncident.update({ where: { id }, data: { checklist: checklist as Prisma.InputJsonValue } });
      await this.audit.log(tx, { actor: u.username, propertyId: i.propertyId, action: 'hse.incident.duty', entity: 'safety_incident', entityId: id, after: { code: i.code, item: dto.item } });
    });
    return this.get(u, id);
  }

  async close(u: AuthUser, id: string, dto: CloseDto) {
    const i = await this.managed(u, id);
    if (i.status === 'CLOSED') return this.get(u, id);
    const checklist = (i.checklist ?? {}) as Record<string, { doneAt?: string }>;
    const blockers = closeBlockers({ ...i, checklist, noActionReason: dto.noActionReason ?? i.noActionReason });
    if (blockers.length) throw new ConflictException({ statusCode: 409, code: 'HSE_CLOSE_BLOCKED', message: blockers.join('. ') });
    await this.prisma.$transaction(async (tx) => {
      await tx.safetyIncident.update({ where: { id }, data: { status: 'CLOSED', closedBy: u.username, closedAt: new Date(), closeNote: dto.closeNote.trim(), noActionReason: dto.noActionReason?.trim() || i.noActionReason } });
      await this.audit.log(tx, { actor: u.username, propertyId: i.propertyId, action: 'hse.incident.close', entity: 'safety_incident', entityId: id, after: { code: i.code, actions: i.actions.length } });
    });
    return this.get(u, id);
  }

  /** Thống kê theo kỳ báo cáo (6 tháng đầu năm / cả năm): số vụ, người bị nạn, ngày nghỉ, tần suất trên giờ công chấm được */
  async periodReport(pid: string, q: IncidentReportQuery) {
    const p = statutoryPeriod(q.year, q.half);
    const from = new Date(`${p.from}T00:00:00+07:00`), to = new Date(`${addDays(p.to, 1)}T00:00:00+07:00`);
    const rows = await this.prisma.safetyIncident.findMany({ where: { propertyId: pid, occurredAt: { gte: from, lt: to } }, orderBy: { occurredAt: 'asc' } });
    const [{ minutes }] = await this.prisma.$queryRaw<{ minutes: bigint | null }[]>`SELECT sum(worked_minutes)::bigint AS minutes FROM attendance WHERE coalesce(worked_property_id, property_id) = ${pid} AND date >= ${toDbDate(p.from)} AND date <= ${toDbDate(p.to)}`;
    const hours = Number(minutes ?? 0n) / 60;
    const injuries = rows.filter((r) => isHarm(r.kind));
    const lti = injuries.filter((r) => r.daysLost > 0 || r.severity === 'FATAL').length;
    const bySeverity = Object.fromEntries(INJURY_SEVERITIES.map((s) => [s, injuries.filter((r) => r.severity === s).length]));
    const byKind = Object.fromEntries(INCIDENT_KINDS.map((k) => [k, rows.filter((r) => r.kind === k).length]));
    return {
      period: p, hoursWorked: Math.round(hours), lti, ltifr: ltifr(lti, hours), byKind, bySeverity,
      injured: injuries.reduce((a, r) => a + r.injuredCount, 0), daysLost: injuries.reduce((a, r) => a + r.daysLost, 0),
      rows: injuries.map((r) => ({ code: r.code, occurredAt: r.occurredAt, kind: INCIDENT_KIND_LABEL[r.kind as 'INJURY'], severity: r.severity, injuredCount: r.injuredCount, daysLost: r.daysLost, location: r.location, rootCauseCategory: r.rootCauseCategory, status: r.status })),
    };
  }
}

/** Cảnh báo: hành động khắc phục quá hạn (một lần mỗi hành động) */
export async function incidentAlertsTx(db: Db, pids: string[], today: IsoDate) {
  const late = await db.safetyIncidentAction.findMany({ where: { status: 'OPEN', dueDate: { lt: toDbDate(today) }, incident: { propertyId: { in: pids }, status: { not: 'CLOSED' } } }, include: { incident: { select: { code: true, propertyId: true } } } });
  return late.map((a) => ({ propertyId: a.incident.propertyId, kind: 'HSE_ACTION_OVERDUE', refKey: `HSE_ACTION_OVERDUE:${a.id}`, title: `${a.incident.code}: hành động "${a.description.slice(0, 60)}" của ${a.owner} quá hạn ${fmtDate(fromDbDate(a.dueDate))}`, detail: { incident: a.incident.code, dueDate: fromDbDate(a.dueDate) } }));
}

@Controller()
export class SafetyIncidentController {
  constructor(private readonly svc: SafetyIncidentService) {}

  @Allow(STAFF, 'body:propertyId')
  @Post('hse/incidents')
  report(@CurrentUser() u: AuthUser, @Body() dto: IncidentReportDto) {
    return this.svc.report(u, dto);
  }

  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/hse/incidents')
  list(@CurrentUser() u: AuthUser, @Param('propertyId') pid: string, @Query() q: IncidentQuery) {
    return this.svc.list(u, pid, q);
  }

  @Allow(STAFF, 'param:propertyId')
  @Perm('HSE.INCIDENT')
  @Get('properties/:propertyId/hse/incident-report')
  periodReport(@Param('propertyId') pid: string, @Query() q: IncidentReportQuery) {
    return this.svc.periodReport(pid, q);
  }

  @Allow(STAFF, 'any')
  @Get('hse/incidents/:id')
  get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(u, id);
  }

  @Allow(STAFF, 'any')
  @Perm('HSE.INCIDENT')
  @Post('hse/incidents/:id/investigate')
  investigate(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: InvestigateDto) {
    return this.svc.investigate(u, id, dto);
  }

  @Allow(STAFF, 'any')
  @Perm('HSE.INCIDENT')
  @Post('hse/incidents/:id/actions')
  addAction(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ActionDto) {
    return this.svc.addAction(u, id, dto);
  }

  @Allow(STAFF, 'any')
  @Perm('HSE.INCIDENT')
  @Post('hse/incident-actions/:id/done')
  done(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DoneDto) {
    return this.svc.completeAction(u, id, dto.note);
  }

  @Allow(STAFF, 'any')
  @Perm('HSE.INCIDENT')
  @Post('hse/incident-actions/:id/verify')
  verify(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.verifyAction(u, id);
  }

  @Allow(STAFF, 'any')
  @Perm('HSE.INCIDENT')
  @Post('hse/incidents/:id/duties')
  duty(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DutyDto) {
    return this.svc.tickDuty(u, id, dto);
  }

  @Allow(STAFF, 'any')
  @Perm('HSE.INCIDENT')
  @Post('hse/incidents/:id/close')
  close(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseDto) {
    return this.svc.close(u, id, dto);
  }
}
