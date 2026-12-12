import { BadRequestException, Body, Controller, Delete, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Role } from '@lc/db';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, R } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class YieldRuleDto {
  @IsOptional() @IsUUID() roomTypeId?: string | null;
  @IsString() @Length(2, 80) name!: string;
  @IsInt() @Min(0) @Max(100) minOccPct!: number;
  @IsOptional() @IsInt() @Min(1) @Max(101) maxOccPct?: number;
  @IsInt() @Min(-5000) @Max(10000) adjustBp!: number;
  @IsOptional() @IsInt() @Min(0) @Max(60) withinDays?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class ToggleYieldDto {
  @IsBoolean() isActive!: boolean;
}
export class RateLockDto {
  @IsOptional() @IsUUID() roomTypeId?: string | null;
  @Matches(DATE) fromDate!: string;
  @Matches(DATE) toDate!: string;
  @IsString() @Length(5, 200) reason!: string;
}

/** Phase 57: quy tắc giá theo công suất, khoá giá ngày sự kiện */
@Injectable()
export class YieldService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(propertyId: string) {
    const [rules, locks] = await Promise.all([
      this.prisma.yieldRule.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { minOccPct: 'asc' }], include: { roomType: { select: { code: true, name: true } } } }),
      this.prisma.rateLock.findMany({ where: { propertyId, toDate: { gte: toDbDate(new Date().toISOString().slice(0, 10) as IsoDate) } }, orderBy: { fromDate: 'asc' }, include: { roomType: { select: { code: true, name: true } } } }),
    ]);
    return { rules, locks: locks.map((l) => ({ ...l, fromDate: fromDbDate(l.fromDate), toDate: fromDbDate(l.toDate) })) };
  }

  private async assertType(propertyId: string, roomTypeId?: string | null) {
    if (!roomTypeId) return;
    const t = await this.prisma.roomType.findFirst({ where: { id: roomTypeId, propertyId } });
    if (!t) throw new BadRequestException('Hạng phòng không thuộc cơ sở này');
  }

  async create(propertyId: string, dto: YieldRuleDto, u: AuthUser) {
    await this.assertType(propertyId, dto.roomTypeId);
    if (dto.adjustBp === 0) throw new BadRequestException('Mức điều chỉnh phải khác 0');
    if ((dto.maxOccPct ?? 101) <= dto.minOccPct) throw new BadRequestException('Ngưỡng trên phải lớn hơn ngưỡng dưới');
    if (dto.adjustBp < 0 && dto.roomTypeId) {
      const t = await this.prisma.roomType.findUniqueOrThrow({ where: { id: dto.roomTypeId }, select: { minRate: true } });
      if (!t.minRate) throw new BadRequestException('Hạng phòng chưa có giá sàn: đặt giá sàn trước khi tạo quy tắc giảm giá');
    }
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.yieldRule.create({ data: { propertyId, roomTypeId: dto.roomTypeId ?? null, name: dto.name.trim(), minOccPct: dto.minOccPct, maxOccPct: dto.maxOccPct ?? 101, adjustBp: dto.adjustBp, withinDays: dto.withinDays ?? null, isActive: dto.isActive ?? true, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'rates.yield_rule.create', entity: 'yield_rule', entityId: r.id, after: r, sensitive: true });
      return r;
    });
  }

  async toggle(id: string, isActive: boolean, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.yieldRule.findUnique({ where: { id } });
      if (!r) throw new NotFoundException('Không có quy tắc');
      const n = await tx.yieldRule.update({ where: { id }, data: { isActive } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'rates.yield_rule.toggle', entity: 'yield_rule', entityId: id, before: { isActive: r.isActive }, after: { isActive }, sensitive: true });
      return n;
    });
  }

  async lock(propertyId: string, dto: RateLockDto, u: AuthUser) {
    await this.assertType(propertyId, dto.roomTypeId);
    if (dto.toDate < dto.fromDate) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.rateLock.create({ data: { propertyId, roomTypeId: dto.roomTypeId ?? null, fromDate: toDbDate(dto.fromDate as IsoDate), toDate: toDbDate(dto.toDate as IsoDate), reason: dto.reason.trim(), createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'rates.lock.create', entity: 'rate_lock', entityId: l.id, after: dto });
      return l;
    });
  }

  async unlock(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.rateLock.findUnique({ where: { id } });
      if (!l) throw new NotFoundException('Không có khoá giá');
      await tx.rateLock.delete({ where: { id } });
      await this.audit.log(tx, { actor: u.username, propertyId: l.propertyId, action: 'rates.lock.delete', entity: 'rate_lock', entityId: id, before: { fromDate: fromDbDate(l.fromDate), toDate: fromDbDate(l.toDate), reason: l.reason } });
      return { id };
    });
  }
}

const ROLES = [Role.MANAGER, Role.SALES, ...R.FRONT];

@Controller()
export class YieldController {
  constructor(private readonly y: YieldService) {}

  @Get('properties/:propertyId/yield-rules')
  @Allow(ROLES, 'param:propertyId')
  list(@Param('propertyId') pid: string) {
    return this.y.list(pid);
  }
  @Post('properties/:propertyId/yield-rules')
  @Allow(ROLES, 'param:propertyId')
  @Perm('RM.YIELD')
  create(@Param('propertyId') pid: string, @Body() dto: YieldRuleDto, @CurrentUser() u: AuthUser) {
    return this.y.create(pid, dto, u);
  }
  @Patch('yield-rules/:id')
  @Allow(ROLES, 'yieldRule')
  @Perm('RM.YIELD')
  toggle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ToggleYieldDto, @CurrentUser() u: AuthUser) {
    return this.y.toggle(id, dto.isActive, u);
  }
  @Post('properties/:propertyId/rate-locks')
  @Allow(ROLES, 'param:propertyId')
  @Perm('RM.YIELD|SM.RATE')
  lock(@Param('propertyId') pid: string, @Body() dto: RateLockDto, @CurrentUser() u: AuthUser) {
    return this.y.lock(pid, dto, u);
  }
  @Delete('rate-locks/:id')
  @Allow(ROLES, 'rateLock')
  @Perm('RM.YIELD')
  unlock(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.y.unlock(id, u);
  }
}
