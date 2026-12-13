import { BadRequestException, Body, Controller, Get, Injectable, Param, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import {
  addDays, certValidOn, coverageGap, DRILL_FOR_ROLE, DRILL_KINDS, DRILL_LABEL, drillState, fmtDate, fromDbDate, isHhmm, SAFETY_ROLE_LABEL, SAFETY_ROLES, shiftOverlapsWindow, toDbDate,
  type CoverageCell, type DrillKind, type IsoDate, type SafetyRole,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { coverageDays, DATE, drillMonths, HSE_VIEW, ON_ROLL, todayVN, type Db } from './common';

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export class CoverageRuleDto {
  @IsIn(SAFETY_ROLES) role!: SafetyRole;
  @Type(() => Number) @IsInt() @Min(1) @Max(20) minPerShift!: number;
  @IsOptional() @ValidateIf((o) => o.windowStart !== null) @Matches(HHMM_RE, { message: 'Giờ bắt đầu dạng HH:MM' }) windowStart?: string | null;
  @IsOptional() @ValidateIf((o) => o.windowEnd !== null) @Matches(HHMM_RE, { message: 'Giờ kết thúc dạng HH:MM' }) windowEnd?: string | null;
  @IsBoolean() isActive!: boolean;
}
export class DrillDto {
  @IsIn(DRILL_KINDS) kind!: DrillKind;
  @Matches(DATE) heldOn!: string;
  @Type(() => Number) @IsInt() @Min(5) @Max(1440) durationMin!: number;
  @IsArray() @ArrayMaxSize(300) @IsUUID('all', { each: true }) participantIds!: string[];
  @IsString() @MinLength(10) @MaxLength(1000) scenario!: string;
  @IsOptional() @IsString() @MaxLength(2000) findings?: string;
  @IsBoolean() authorityPresent!: boolean;
}
export class CoverageQuery {
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(31) days?: number;
}

/**
 * Người trực an toàn theo ca: với mỗi ngày, mỗi ca của cơ sở đã xếp ít nhất một người, mỗi quy định đang bật mà khung giờ giao với ca,
 * đếm người trong ca có chứng chỉ còn hiệu lực vào ngày đó. Ca không xếp ai thì bỏ qua (ca không chạy).
 */
export async function coverageTx(db: Db, propertyId: string, from: IsoDate, days: number) {
  const to = addDays(from, days);
  const [rules, shifts] = await Promise.all([
    db.safetyCoverageRule.findMany({ where: { propertyId, isActive: true } }),
    db.shift.findMany({ where: { propertyId, isActive: true }, select: { id: true, code: true, name: true, startTime: true, endTime: true } }),
  ]);
  if (!rules.length || !shifts.length) return { rules, cells: [] as CoverageCell[] };
  const roster = await db.rosterEntry.findMany({
    where: { shiftId: { in: shifts.map((s) => s.id) }, kind: 'SHIFT', date: { gte: toDbDate(from), lt: toDbDate(to) }, employee: { status: { in: ON_ROLL } } },
    select: { date: true, shiftId: true, employee: { select: { id: true, code: true, fullName: true } } },
  });
  const empIds = [...new Set(roster.map((r) => r.employee.id))];
  const certs = empIds.length ? await db.hseCertificate.findMany({ where: { employeeId: { in: empIds }, kind: { in: [...SAFETY_ROLES] }, revokedAt: null } }) : [];
  const cells: CoverageCell[] = [];
  for (let d = from; d < to; d = addDays(d, 1)) {
    for (const s of shifts) {
      const people = roster.filter((r) => r.shiftId === s.id && fromDbDate(r.date) === d).map((r) => r.employee);
      if (!people.length) continue;
      for (const rule of rules) {
        if (!shiftOverlapsWindow(s, { start: rule.windowStart, end: rule.windowEnd })) continue;
        const ok = people.filter((p) => certs.some((c) => c.employeeId === p.id && c.kind === rule.role && certValidOn({ ...c, issuedOn: fromDbDate(c.issuedOn), expiresOn: c.expiresOn ? fromDbDate(c.expiresOn) : null }, d)));
        cells.push({ date: d, shiftId: s.id, shiftName: `${s.name} (${s.startTime}–${s.endTime})`, role: rule.role as SafetyRole, required: rule.minPerShift, covered: ok.length, rostered: people.length, names: ok.map((p) => `${p.code} ${p.fullName}`) });
      }
    }
  }
  return { rules, cells };
}

/** Diễn tập cần cho cơ sở: PCCC luôn cần; cứu đuối / sơ cứu khi có quy định trực tương ứng đang bật */
export async function drillStatusTx(db: Db, propertyId: string, today: IsoDate, months = drillMonths()) {
  const rules = await db.safetyCoverageRule.findMany({ where: { propertyId, isActive: true }, select: { role: true } });
  const kinds = new Set<DrillKind>(['FIRE_EVACUATION']);
  for (const r of rules) kinds.add(DRILL_FOR_ROLE[r.role as SafetyRole]);
  const last = await db.safetyDrill.groupBy({ by: ['kind'], where: { propertyId }, _max: { heldOn: true } });
  return [...kinds].map((k) => {
    const l = last.find((x) => x.kind === k)?._max.heldOn ?? null;
    const lastOn = l ? fromDbDate(l) : null;
    return { kind: k, label: DRILL_LABEL[k], lastOn, ...drillState(lastOn, today, months) };
  });
}

/** Phase 170: quy định người trực an toàn mỗi ca, bảng phủ ca, người có chứng chỉ, sổ diễn tập */
@Injectable()
export class SafetyCoverageService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async board(pid: string, q: CoverageQuery, now = new Date()) {
    const today = todayVN(now);
    const from = (q.from as IsoDate | undefined) ?? today;
    const days = q.days ?? coverageDays();
    const [{ rules, cells }, drills, people, recent] = await Promise.all([
      coverageTx(this.prisma, pid, from, days),
      drillStatusTx(this.prisma, pid, today),
      this.prisma.hseCertificate.findMany({
        where: { propertyId: pid, kind: { in: [...SAFETY_ROLES] }, revokedAt: null, OR: [{ expiresOn: null }, { expiresOn: { gte: toDbDate(today) } }], employee: { status: { in: ON_ROLL } } },
        include: { employee: { select: { code: true, fullName: true, department: true } } }, orderBy: [{ kind: 'asc' }, { expiresOn: 'asc' }],
      }),
      this.prisma.safetyDrill.findMany({ where: { propertyId: pid }, orderBy: { heldOn: 'desc' }, take: 20 }),
    ]);
    const gaps = cells.filter((c) => coverageGap(c) > 0);
    return {
      today, from, days, rules, cells, gaps: gaps.length, drills,
      people: people.map((c) => ({ id: c.id, role: c.kind, code: c.employee.code, fullName: c.employee.fullName, department: c.employee.department, certificateNo: c.certificateNo, expiresOn: c.expiresOn ? fromDbDate(c.expiresOn) : null })),
      recentDrills: recent.map((d) => ({ ...d, heldOn: fromDbDate(d.heldOn), participants: d.participantIds.length })),
    };
  }

  async saveRule(pid: string, dto: CoverageRuleDto, u: AuthUser) {
    const ws = dto.windowStart || null, we = dto.windowEnd || null;
    if ((ws === null) !== (we === null)) throw new BadRequestException('Ghi đủ giờ bắt đầu và giờ kết thúc, hoặc bỏ trống cả hai (cả ngày)');
    if (ws && we && (!isHhmm(ws) || !isHhmm(we) || ws === we)) throw new BadRequestException('Khung giờ không hợp lệ');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.safetyCoverageRule.findUnique({ where: { propertyId_role: { propertyId: pid, role: dto.role } } });
      const data = { minPerShift: dto.minPerShift, windowStart: ws, windowEnd: we, isActive: dto.isActive, updatedBy: u.username };
      const r = await tx.safetyCoverageRule.upsert({ where: { propertyId_role: { propertyId: pid, role: dto.role } }, create: { propertyId: pid, role: dto.role, ...data }, update: data });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'hse.coverage_rule', entity: 'safety_coverage_rule', entityId: r.id, before: before ? { minPerShift: before.minPerShift, windowStart: before.windowStart, windowEnd: before.windowEnd, isActive: before.isActive } : undefined, after: { role: dto.role, ...data } });
      return r;
    });
  }

  async recordDrill(pid: string, dto: DrillDto, u: AuthUser, now = new Date()) {
    const today = todayVN(now);
    const held = dto.heldOn as IsoDate;
    if (held > today) throw new BadRequestException('Ngày diễn tập không được sau hôm nay');
    if (held < addDays(today, -60)) throw new BadRequestException('Chỉ ghi diễn tập trong 60 ngày qua');
    const ids = [...new Set(dto.participantIds)];
    if (ids.length < 2) throw new BadRequestException('Ghi ít nhất 2 người tham gia');
    const found = await this.prisma.employee.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw new BadRequestException('Có người tham gia không có trong danh sách nhân viên');
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.safetyDrill.create({ data: { propertyId: pid, kind: dto.kind, heldOn: toDbDate(held), durationMin: dto.durationMin, participantIds: ids, scenario: dto.scenario.trim(), findings: dto.findings?.trim() || null, authorityPresent: dto.authorityPresent, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'hse.drill', entity: 'safety_drill', entityId: d.id, after: { kind: dto.kind, heldOn: held, participants: ids.length, authorityPresent: dto.authorityPresent } });
      return { ...d, heldOn: held };
    });
  }
}

/** Cảnh báo: ca sắp tới thiếu người trực có chứng chỉ (báo quản lý cơ sở), diễn tập quá hạn / sắp đến hạn */
export async function coverageAlertsTx(db: Db, pids: string[], today: IsoDate) {
  const out: { propertyId: string; kind: string; refKey: string; title: string; detail: object }[] = [];
  for (const pid of pids) {
    const { cells } = await coverageTx(db, pid, today, coverageDays());
    for (const c of cells.filter((x) => coverageGap(x) > 0)) {
      out.push({ propertyId: pid, kind: 'SAFETY_COVERAGE_GAP', refKey: `SAFETY_COVERAGE_GAP:${pid}:${c.date}:${c.shiftId}:${c.role}`, title: `Ca ${c.shiftName} ngày ${fmtDate(c.date)}: ${SAFETY_ROLE_LABEL[c.role]} có ${c.covered}/${c.required} người có chứng chỉ`, detail: { date: c.date, shiftId: c.shiftId, role: c.role, covered: c.covered, required: c.required } });
    }
    for (const d of await drillStatusTx(db, pid, today)) {
      if (d.state === 'OK') continue;
      const what = d.state === 'NEVER' ? 'chưa có lần nào trong sổ' : d.state === 'OVERDUE' ? `quá hạn từ ${fmtDate(d.dueOn!)}` : `đến hạn ${fmtDate(d.dueOn!)}`;
      out.push({ propertyId: pid, kind: 'SAFETY_DRILL_DUE', refKey: `SAFETY_DRILL_DUE:${pid}:${d.kind}:${d.state}:${today.slice(0, 7)}`, title: `${d.label}: ${what}`, detail: { kind: d.kind, state: d.state, lastOn: d.lastOn, dueOn: d.dueOn } });
    }
  }
  return out;
}

@Controller('properties/:propertyId/hse')
export class SafetyCoverageController {
  constructor(private readonly svc: SafetyCoverageService) {}

  @Allow(HSE_VIEW, 'param:propertyId')
  @Get('coverage')
  board(@Param('propertyId') pid: string, @Query() q: CoverageQuery) {
    return this.svc.board(pid, q);
  }

  @Allow(HSE_VIEW, 'param:propertyId')
  @Perm('HSE.SAFETY')
  @Post('coverage-rules')
  saveRule(@Param('propertyId') pid: string, @Body() dto: CoverageRuleDto, @CurrentUser() u: AuthUser) {
    return this.svc.saveRule(pid, dto, u);
  }

  @Allow(HSE_VIEW, 'param:propertyId')
  @Perm('HSE.SAFETY')
  @Post('drills')
  drill(@Param('propertyId') pid: string, @Body() dto: DrillDto, @CurrentUser() u: AuthUser) {
    return this.svc.recordDrill(pid, dto, u);
  }
}
