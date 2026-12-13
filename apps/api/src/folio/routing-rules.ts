import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { FolioStatus, ReservationStatus, Role } from '@lc/db';
import { DEPARTMENTS, ROUTABLE_DEPARTMENTS } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ruleMatches } from './routing';

export class CreateRoutingRuleDto {
  /** folio đích có sẵn của đặt phòng; bỏ trống thì mở folio mới tên newFolioLabel */
  @IsOptional() @IsUUID() targetFolioId?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) newFolioLabel?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @IsIn(ROUTABLE_DEPARTMENTS, { each: true }) departments?: string[];
  @IsOptional() @IsBoolean() allDepartments?: boolean;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class EndRoutingRuleDto {
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

const OPEN_STATUSES: ReservationStatus[] = [ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN];
const depName = (c: string) => (DEPARTMENTS as Record<string, { name: string }>)[c]?.name ?? c;

/**
 * Quy tắc định tuyến folio của đặt phòng lẻ (bản sửa 4 sau đánh giá kiến trúc): ví dụ công ty trả tiền phòng, khách tự
 * trả minibar, F&B. Mỗi bộ phận chỉ có một quy tắc đang chạy. Đổi quy tắc = kết thúc quy tắc cũ, tạo quy tắc mới.
 * Quy tắc chỉ áp cho khoản ghi từ lúc tạo; khoản đã ghi thì dùng "Chuyển dòng".
 */
@Injectable()
export class FolioRoutingRulesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(reservationId: string) {
    const rules = await this.prisma.folioRoutingRule.findMany({
      where: { reservationId },
      orderBy: [{ endedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
      include: { targetFolio: { select: { id: true, label: true, status: true } } },
    });
    return rules.map((r) => ({ ...r, departmentNames: r.allDepartments ? ['Mọi khoản'] : r.departments.map(depName) }));
  }

  async create(reservationId: string, dto: CreateRoutingRuleDto, actor: string) {
    const all = dto.allDepartments === true;
    const deps = [...new Set(dto.departments ?? [])];
    if (!all && !deps.length) throw new BadRequestException('Chọn ít nhất một loại khoản để định tuyến');
    if (!dto.targetFolioId && !dto.newFolioLabel?.trim()) throw new BadRequestException('Chọn folio đích hoặc đặt tên folio mới');
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id: reservationId }, select: { id: true, propertyId: true, status: true, folios: { orderBy: { createdAt: 'asc' }, select: { id: true, label: true, status: true } } } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      if (!OPEN_STATUSES.includes(res.status)) throw new ConflictException('Đặt phòng đã kết thúc, không đặt quy tắc định tuyến được');
      // khoá theo đặt phòng để hai người cùng tạo quy tắc không chồng bộ phận
      await tx.$queryRaw`SELECT id FROM reservations WHERE id = ${reservationId}::uuid FOR UPDATE`;
      const guestFolioId = res.folios[0]?.id;
      let target = dto.targetFolioId ? res.folios.find((f) => f.id === dto.targetFolioId) : undefined;
      if (dto.targetFolioId) {
        if (!target) throw new BadRequestException('Folio đích không thuộc đặt phòng này');
        if (target.status !== FolioStatus.OPEN) throw new ConflictException('Folio đích đã đóng');
        if (target.id === guestFolioId) throw new BadRequestException('Folio đích trùng folio chính của khách: phát sinh vốn đã về folio này');
      } else {
        const f = await tx.folio.create({ data: { propertyId: res.propertyId, reservationId, label: dto.newFolioLabel!.trim() } });
        await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'folio.open', entity: 'folio', entityId: f.id, after: { reservationId, label: f.label, reason: 'routing_rule' } });
        target = { id: f.id, label: f.label, status: f.status };
      }
      const active = await tx.folioRoutingRule.findMany({ where: { reservationId, endedAt: null }, select: { allDepartments: true, departments: true } });
      const clash = all ? (active.length ? ['mọi khoản'] : []) : deps.filter((d) => active.some((a) => ruleMatches(a, d))).map(depName);
      if (clash.length) throw new ConflictException(`Đã có quy tắc đang chạy cho: ${clash.join(', ')}. Kết thúc quy tắc cũ trước`);
      const rule = await tx.folioRoutingRule.create({ data: { propertyId: res.propertyId, reservationId, targetFolioId: target.id, departments: all ? [] : deps, allDepartments: all, note: dto.note?.trim() || null, createdBy: actor } });
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'folio.routing_rule.create', entity: 'reservation', entityId: reservationId, after: { ruleId: rule.id, targetFolioId: target.id, targetLabel: target.label, departments: rule.departments, allDepartments: all, note: rule.note } });
      return rule;
    });
  }

  async end(reservationId: string, ruleId: string, dto: EndRoutingRuleDto, actor: string) {
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.folioRoutingRule.findUnique({ where: { id: ruleId } });
      if (!rule || rule.reservationId !== reservationId) throw new NotFoundException('Không có quy tắc định tuyến này');
      const n = await tx.folioRoutingRule.updateMany({ where: { id: ruleId, endedAt: null }, data: { endedAt: new Date(), endedBy: actor } });
      if (n.count !== 1) throw new ConflictException('Quy tắc đã kết thúc');
      await this.audit.log(tx, { actor, propertyId: rule.propertyId, action: 'folio.routing_rule.end', entity: 'reservation', entityId: reservationId, after: { ruleId, targetFolioId: rule.targetFolioId, departments: rule.departments, allDepartments: rule.allDepartments, reason: dto.reason?.trim() || null } });
      return tx.folioRoutingRule.findUniqueOrThrow({ where: { id: ruleId } });
    });
  }
}

@Controller()
export class FolioRoutingRulesController {
  constructor(private readonly rules: FolioRoutingRulesService) {}

  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'reservation')
  @Get('reservations/:id/folio-routes')
  list(@Param('id', ParseUUIDPipe) id: string) {
    return this.rules.list(id);
  }

  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'reservation')
  @Post('reservations/:id/folio-routes')
  @Perm('CH.TRANSFER')
  create(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateRoutingRuleDto, @CurrentUser() u: AuthUser) {
    return this.rules.create(id, dto, u.username);
  }

  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'reservation')
  @Post('reservations/:id/folio-routes/:ruleId/end')
  @Perm('CH.TRANSFER')
  end(@Param('id', ParseUUIDPipe) id: string, @Param('ruleId', ParseUUIDPipe) ruleId: string, @Body() dto: EndRoutingRuleDto, @CurrentUser() u: AuthUser) {
    return this.rules.end(id, ruleId, dto ?? {}, u.username);
  }
}
