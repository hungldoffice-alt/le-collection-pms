import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { HkTaskType, HousekeepingStatus, Role, RosterKind } from '@lc/db';
import { balanceAssign, fromDbDate, HK_TASK_LABEL, HK_TASK_TYPES, type HkTaskTypeCode } from '@lc/shared';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, Max, Min, ValidateNested } from 'class-validator';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { toAuthUser } from '../auth/auth.guard';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { HousekeepingService } from './housekeeping.service';

class CreditItemDto {
  @IsIn(HK_TASK_TYPES) taskType!: HkTaskTypeCode;
  @IsInt() @Min(10) @Max(1000) credits!: number;
}
export class CreditWeightsDto {
  @IsArray() @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => CreditItemDto) items!: CreditItemDto[];
}
export class AutoAssignDto {
  /** false = chỉ xem trước */
  @IsBoolean() apply!: boolean;
}
export class DeepCleanDto {
  @IsBoolean() due!: boolean;
}

/** Khoảng lệch cho phép so với trung bình (%), mặc định ±10% */
export const hkCorridorPct = () => {
  const v = Number(process.env.HK_BALANCE_CORRIDOR_PCT);
  return Number.isFinite(v) && v > 0 && v <= 50 ? v : 10;
};

/**
 * Phase 121: điểm công dọn phòng theo loại việc, chia phòng cân bằng cho nhân viên buồng phòng đang trong ca
 * (lịch phân ca ngày kinh doanh), lệch trung bình không quá ±10% khi chia được. Phòng đang dọn giữ nguyên người.
 */
@Injectable()
export class HkCreditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hk: HousekeepingService,
    private readonly audit: AuditService,
    private readonly rt: RealtimeGateway,
  ) {}

  async weights(propertyId: string) {
    const w = await this.hk.creditWeights(propertyId);
    return HK_TASK_TYPES.map((t) => ({ taskType: t, label: HK_TASK_LABEL[t], credits: w[t] }));
  }

  async setWeights(propertyId: string, dto: CreditWeightsDto, u: AuthUser) {
    if (!hasPerm(u, 'HK.CREDIT', propertyId)) throw new ForbiddenException('Cần quyền HK.CREDIT');
    if (new Set(dto.items.map((i) => i.taskType)).size !== dto.items.length) throw new BadRequestException('Mỗi loại việc một dòng');
    const before = await this.hk.creditWeights(propertyId);
    await this.prisma.$transaction(async (tx) => {
      for (const i of dto.items) {
        await tx.hkCreditWeight.upsert({
          where: { propertyId_taskType: { propertyId, taskType: i.taskType as HkTaskType } },
          create: { propertyId, taskType: i.taskType as HkTaskType, credits: i.credits, updatedBy: u.username },
          update: { credits: i.credits, updatedBy: u.username },
        });
      }
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hk.credit_weights', entity: 'hk_credit_weight', before, after: Object.fromEntries(dto.items.map((i) => [i.taskType, i.credits])) });
    });
    return this.weights(propertyId);
  }

  /** Nhân viên buồng phòng đang trong ca hôm nay (lịch phân ca). Không có lịch phân ca buồng phòng ngày đó thì lấy mọi nhân viên buồng phòng. */
  async onDuty(propertyId: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const users = await this.prisma.user.findMany({ where: { isActive: true }, include: { roles: true, positions: { include: { position: true } } }, orderBy: { fullName: 'asc' } });
    const hk = users.filter((u) => toAuthUser(u).roles.some((r) => r.role === Role.HOUSEKEEPING && (r.propertyId === propertyId || r.propertyId === null)));
    const emps = await this.prisma.employee.findMany({ where: { userId: { in: hk.map((u) => u.id) } }, select: { id: true, userId: true } });
    const roster = await this.prisma.rosterEntry.findMany({ where: { employeeId: { in: emps.map((e) => e.id) }, date: prop.businessDate }, select: { employeeId: true, kind: true } });
    const onShift = new Set(roster.filter((r) => r.kind === RosterKind.SHIFT).map((r) => emps.find((e) => e.id === r.employeeId)?.userId));
    const rosterMissing = roster.length === 0;
    const list = hk.filter((u) => rosterMissing || onShift.has(u.id)).map((u) => ({ id: u.id, fullName: u.fullName }));
    return { businessDate: fromDbDate(prop.businessDate), rosterMissing, attendants: list };
  }

  /** Xem trước / áp dụng chia phòng cân bằng theo điểm công */
  async autoAssign(propertyId: string, dto: AutoAssignDto, u: AuthUser) {
    const [board, duty] = await Promise.all([this.hk.board(propertyId, u), this.onDuty(propertyId)]);
    if (!duty.attendants.length) throw new BadRequestException('Không có nhân viên buồng phòng nào trong ca hôm nay');
    const ids = new Set(duty.attendants.map((a) => a.id));
    // phòng đang dọn của người trong ca: giữ nguyên, tính vào khối lượng của người đó
    const kept = board.rooms.filter((r) => r.taskType && r.hkStatus === 'CLEANING' && r.assignedTo && ids.has(r.assignedTo.id));
    const base = new Map<string, number>();
    for (const r of kept) base.set(r.assignedTo!.id, (base.get(r.assignedTo!.id) ?? 0) + r.credits);
    const todo = board.rooms.filter((r) => r.taskType && !kept.includes(r));
    const corridor = hkCorridorPct();
    const plan = balanceAssign(todo.map((r) => ({ id: r.id, credits: r.credits, priority: r.priority })), duty.attendants.map((a) => ({ id: a.id, base: base.get(a.id) ?? 0 })), corridor);
    const result = {
      businessDate: board.businessDate,
      rosterMissing: duty.rosterMissing,
      corridorPct: corridor,
      mean: plan.mean,
      spreadPct: plan.spreadPct,
      withinCorridor: plan.withinCorridor,
      attendants: duty.attendants.map((a) => ({
        id: a.id,
        fullName: a.fullName,
        credits: plan.loads[a.id] ?? 0,
        kept: kept.filter((r) => r.assignedTo!.id === a.id).map((r) => r.number),
        rooms: todo.filter((r) => plan.assignments[r.id] === a.id).map((r) => ({ id: r.id, number: r.number, taskType: r.taskType, credits: r.credits })),
      })),
      applied: false,
    };
    if (!dto.apply) return result;
    if (!hasPerm(u, 'HK.ASSIGN', propertyId)) throw new ForbiddenException('Cần quyền HK.ASSIGN');
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } });
    await this.prisma.$transaction(async (tx) => {
      const roomIds = todo.map((r) => r.id);
      await tx.hkAssignment.deleteMany({ where: { roomId: { in: roomIds }, businessDate: prop.businessDate } });
      await tx.hkAssignment.createMany({
        data: todo.map((r) => ({ propertyId, businessDate: prop.businessDate, roomId: r.id, userId: plan.assignments[r.id], assignedBy: u.username, taskType: r.taskType as HkTaskType, credits: r.credits, autoAssigned: true })),
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hk.auto_assign', entity: 'hk_assignment', after: { businessDate: board.businessDate, rooms: todo.length, kept: kept.length, attendants: duty.attendants.length, spreadPct: plan.spreadPct, withinCorridor: plan.withinCorridor, rosterMissing: duty.rosterMissing } });
    });
    this.rt.emit([`property:${propertyId}`], 'hk.assigned', { roomIds: todo.map((r) => r.id), auto: true });
    return { ...result, applied: true };
  }

  /** Yêu cầu / bỏ yêu cầu tổng vệ sinh một phòng (tính điểm DEEP_CLEAN cho tới khi phòng sạch) */
  async deepClean(roomId: string, dto: DeepCleanDto, u: AuthUser) {
    const room = await this.prisma.room.findUnique({ where: { id: roomId }, select: { id: true, number: true, propertyId: true, deepCleanDueAt: true, hkStatus: true } });
    if (!room) throw new NotFoundException('Không có phòng');
    if (!hasPerm(u, 'HK.ASSIGN', room.propertyId)) throw new ForbiddenException('Cần quyền HK.ASSIGN');
    const out = await this.prisma.$transaction(async (tx) => {
      // phòng đang sạch mà cần tổng vệ sinh: chuyển Bẩn để lễ tân không xếp khách vào giữa lúc dọn
      const toDirty = dto.due && !room.deepCleanDueAt && (room.hkStatus === HousekeepingStatus.CLEAN || room.hkStatus === HousekeepingStatus.INSPECTED);
      const r = await tx.room.update({ where: { id: roomId }, data: { deepCleanDueAt: dto.due ? (room.deepCleanDueAt ?? new Date()) : null, ...(toDirty ? { hkStatus: HousekeepingStatus.DIRTY } : {}) } });
      await this.audit.log(tx, { actor: u.username, propertyId: room.propertyId, action: 'hk.deep_clean', entity: 'room', entityId: roomId, before: { due: !!room.deepCleanDueAt, hkStatus: room.hkStatus }, after: { due: dto.due, room: room.number, hkStatus: r.hkStatus } });
      return r;
    });
    this.rt.emit([`property:${room.propertyId}`], 'hk.queue', { roomId });
    return { roomId, number: room.number, deepCleanDue: !!out.deepCleanDueAt };
  }
}

const HKR = [Role.MANAGER, Role.FRONT_OFFICE, Role.HOUSEKEEPING];

@Controller()
export class HkCreditController {
  constructor(private readonly svc: HkCreditService) {}

  @Allow(HKR, 'param:propertyId') @Get('properties/:propertyId/housekeeping/credits')
  weights(@Param('propertyId') pid: string) {
    return this.svc.weights(pid);
  }

  @Allow([Role.MANAGER, Role.HOUSEKEEPING], 'param:propertyId') @Perm('HK.CREDIT') @Put('properties/:propertyId/housekeeping/credits')
  setWeights(@Param('propertyId') pid: string, @Body() dto: CreditWeightsDto, @CurrentUser() u: AuthUser) {
    return this.svc.setWeights(pid, dto, u);
  }

  @Allow(HKR, 'param:propertyId') @Get('properties/:propertyId/housekeeping/on-duty')
  onDuty(@Param('propertyId') pid: string) {
    return this.svc.onDuty(pid);
  }

  /** apply=false: xem trước; apply=true: ghi phân công (HK.ASSIGN) */
  @Allow(HKR, 'param:propertyId') @Post('properties/:propertyId/housekeeping/auto-assign')
  autoAssign(@Param('propertyId') pid: string, @Body() dto: AutoAssignDto, @CurrentUser() u: AuthUser) {
    return this.svc.autoAssign(pid, dto, u);
  }

  @Allow(HKR, 'room') @Perm('HK.ASSIGN') @Post('rooms/:id/deep-clean')
  deepClean(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DeepCleanDto, @CurrentUser() u: AuthUser) {
    return this.svc.deepClean(id, dto, u);
  }
}

