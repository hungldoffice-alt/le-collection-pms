import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Role, ScPeriodStatus } from '@lc/db';
import { DEFAULT_DEPT_WEIGHT_BP, DEPT_WEIGHT_MAX_BP, DEPT_WEIGHT_MIN_BP, fmtDate, fromDbDate, TIP_CASH_ACCOUNT, TIP_LIABILITY_ACCOUNT, TIP_MAX_VND, TIP_METHOD_LABEL, TIP_METHODS, TIP_SOURCE_LABEL, TIP_SOURCES, toDbDate, type IsoDate, type TipMethod, type TipSource } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { LedgerService } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';

export class GuestTipDto {
  @IsIn(TIP_SOURCES) source!: TipSource;
  @IsIn(TIP_METHODS) method!: TipMethod;
  @IsString() @Matches(/^[1-9]\d{0,10}$/, { message: 'Số tiền tip là số nguyên dương (đồng)' }) amount!: string;
  @IsOptional() @IsString() @MaxLength(120) ref?: string | null;
  /** Khách ghi tip cho đúng một người: trả thẳng người đó; bỏ trống = vào quỹ tip chung */
  @IsOptional() @IsUUID() employeeId?: string | null;
}
export class TipVoidDto {
  @IsString() @MinLength(10) @MaxLength(300) reason!: string;
}
export class TipQuery {
  @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month?: string;
}
export class DeptWeightDto {
  @IsString() @MinLength(1) @MaxLength(40) department!: string;
  @IsInt() @Min(DEPT_WEIGHT_MIN_BP) @Max(DEPT_WEIGHT_MAX_BP) weightBp!: number;
}
export class DeptWeightsDto {
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => DeptWeightDto) weights!: DeptWeightDto[];
}

const monthOf = (d: IsoDate) => d.slice(0, 7);
const monthBounds = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return { from: `${m}-01` as IsoDate, to: (mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`) as IsoDate };
};

/**
 * Phase 138: tip điện tử của khách (thẻ, VietQR, chuyển khoản) thu hộ người lao động và trọng số bộ phận khi chia theo giờ công.
 * Ghi tip: Nợ 1121 / Có 3388 (ngày kinh doanh). Huỷ khi kỳ SC tháng chưa duyệt: bút toán đảo. Duyệt kỳ SC: Nợ 3388 / Có 334.
 */
@Injectable()
export class TipService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
  ) {}

  private async lockMonth(tx: Tx, propertyId: string, month: string) {
    // khoá kỳ SC tháng (nếu có) để không chen vào lúc đang duyệt
    await tx.$queryRaw`SELECT id FROM sc_periods WHERE property_id = ${propertyId} AND month = ${month} FOR UPDATE`;
    const p = await tx.scPeriod.findUnique({ where: { propertyId_month: { propertyId, month } } });
    if (p?.status === ScPeriodStatus.APPROVED) throw new ConflictException({ statusCode: 409, code: 'SC_PERIOD_APPROVED', message: `Kỳ chia phí phục vụ tháng ${month.slice(5)}/${month.slice(0, 4)} đã duyệt, không ghi / huỷ tip của tháng này được` });
  }

  async list(propertyId: string, month?: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const m = month ?? monthOf(fromDbDate(prop.businessDate));
    const { from, to } = monthBounds(m);
    const [rows, period, emps] = await Promise.all([
      this.prisma.guestTip.findMany({ where: { propertyId, businessDate: { gte: toDbDate(from), lt: toDbDate(to) } }, orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }] }),
      this.prisma.scPeriod.findUnique({ where: { propertyId_month: { propertyId, month: m } }, select: { id: true, status: true, basis: true } }),
      this.prisma.employee.findMany({ where: { propertyId }, select: { id: true, code: true, fullName: true, department: true, status: true, orgUnit: true }, orderBy: { fullName: 'asc' } }),
    ]);
    const name = new Map(emps.map((e) => [e.id, `${e.code} ${e.fullName}`]));
    const live = rows.filter((r) => !r.voidedAt);
    return {
      month: m,
      businessDate: fromDbDate(prop.businessDate),
      period,
      total: live.reduce((a, r) => a + r.amount, 0n),
      direct: live.filter((r) => r.employeeId).reduce((a, r) => a + r.amount, 0n),
      rows: rows.map((r) => ({ id: r.id, businessDate: fromDbDate(r.businessDate), source: r.source, sourceLabel: TIP_SOURCE_LABEL[r.source as TipSource] ?? r.source, method: r.method, methodLabel: TIP_METHOD_LABEL[r.method as TipMethod] ?? r.method, amount: r.amount, ref: r.ref, employeeId: r.employeeId, employee: r.employeeId ? name.get(r.employeeId) ?? null : null, periodId: r.periodId, recordedBy: r.recordedBy, voidedAt: r.voidedAt, voidedBy: r.voidedBy, voidReason: r.voidReason })),
      // văn phòng điều hành không nhận tip của khách sạn
      employees: emps.filter((e) => e.status !== 'TERMINATED' && e.orgUnit !== 'HQ').map((e) => ({ id: e.id, label: `${e.code} ${e.fullName}`, department: e.department })),
    };
  }

  async record(propertyId: string, dto: GuestTipDto, u: AuthUser) {
    const amount = BigInt(dto.amount);
    if (amount > TIP_MAX_VND) throw new BadRequestException('Tiền tip quá lớn, kiểm tra lại số');
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const bd = fromDbDate(prop.businessDate);
    if (dto.employeeId) {
      const e = await this.prisma.employee.findUnique({ where: { id: dto.employeeId }, select: { propertyId: true, status: true } });
      if (!e || e.propertyId !== propertyId) throw new BadRequestException('Người nhận tip không thuộc cơ sở này');
      if (e.status === 'TERMINATED') throw new BadRequestException('Người nhận tip đã nghỉ việc');
    }
    return this.prisma.$transaction(async (tx) => {
      await this.lockMonth(tx, propertyId, monthOf(bd));
      const t = await tx.guestTip.create({ data: { propertyId, businessDate: toDbDate(bd), source: dto.source, method: dto.method, amount, ref: dto.ref?.trim() || null, employeeId: dto.employeeId ?? null, recordedBy: u.username } });
      const d = `Tip ${TIP_METHOD_LABEL[dto.method].toLowerCase()} của khách (${TIP_SOURCE_LABEL[dto.source]})${t.ref ? ` ${t.ref}` : ''} ngày ${fmtDate(bd)}, thu hộ nhân viên`;
      await this.ledger.postTx(tx, { voucherType: 'BC', postingDate: bd, propertyId, description: d, source: 'TIP', sourceRef: `TIP:${t.id}`, actor: u.username, lines: [{ account: TIP_CASH_ACCOUNT, debit: amount, description: d }, { account: TIP_LIABILITY_ACCOUNT, credit: amount, description: d }] });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'tip.record', entity: 'guest_tip', entityId: t.id, after: { amount: amount.toString(), method: dto.method, source: dto.source, employeeId: dto.employeeId ?? null, ref: t.ref } });
      return { id: t.id, amount: t.amount, businessDate: bd };
    });
  }

  async void(id: string, reason: string, u: AuthUser) {
    const t = await this.prisma.guestTip.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không có dòng tip');
    if (!hasPerm(u, 'HR.TIP', t.propertyId)) throw new ForbiddenException('Cần quyền ghi tip ở cơ sở này');
    if (t.voidedAt) throw new ConflictException('Dòng tip đã huỷ');
    if (t.periodId) throw new ConflictException('Dòng tip đã chia trong kỳ phí phục vụ đã duyệt');
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: t.propertyId }, select: { businessDate: true } });
    const bd = fromDbDate(prop.businessDate);
    return this.prisma.$transaction(async (tx) => {
      await this.lockMonth(tx, t.propertyId, monthOf(fromDbDate(t.businessDate)));
      const r = await tx.guestTip.updateMany({ where: { id, voidedAt: null, periodId: null }, data: { voidedAt: new Date(), voidedBy: u.username, voidReason: reason.trim() } });
      if (!r.count) throw new ConflictException('Dòng tip đã huỷ hoặc đã chia');
      const d = `Huỷ tip ngày ${fmtDate(fromDbDate(t.businessDate))}: ${reason.trim()}`.slice(0, 250);
      await this.ledger.postTx(tx, { voucherType: 'BN', postingDate: bd, propertyId: t.propertyId, description: d, source: 'TIP', sourceRef: `TIPV:${t.id}`, actor: u.username, lines: [{ account: TIP_LIABILITY_ACCOUNT, debit: t.amount, description: d }, { account: TIP_CASH_ACCOUNT, credit: t.amount, description: d }] });
      await this.audit.log(tx, { actor: u.username, propertyId: t.propertyId, action: 'tip.void', entity: 'guest_tip', entityId: id, before: { amount: t.amount.toString() }, after: { reason: reason.trim() }, sensitive: true });
      return { id, voided: true };
    });
  }

  async weights(propertyId: string) {
    const [rows, depts] = await Promise.all([
      this.prisma.scDeptWeight.findMany({ where: { propertyId }, orderBy: { department: 'asc' } }),
      this.prisma.employee.findMany({ where: { propertyId, status: { not: 'TERMINATED' } }, select: { department: true }, distinct: ['department'], orderBy: { department: 'asc' } }),
    ]);
    const set = new Map(rows.map((r) => [r.department, r]));
    const all = [...new Set([...depts.map((d) => d.department), ...rows.map((r) => r.department)])].sort();
    return all.map((d) => ({ department: d, weightBp: set.get(d)?.weightBp ?? DEFAULT_DEPT_WEIGHT_BP, configured: set.has(d), updatedBy: set.get(d)?.updatedBy ?? null, updatedAt: set.get(d)?.updatedAt ?? null }));
  }

  async setWeights(propertyId: string, dto: DeptWeightsDto, u: AuthUser) {
    if (new Set(dto.weights.map((w) => w.department.trim())).size !== dto.weights.length) throw new BadRequestException('Mỗi bộ phận một dòng');
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.scDeptWeight.findMany({ where: { propertyId } });
      for (const w of dto.weights) {
        const department = w.department.trim();
        await tx.scDeptWeight.upsert({ where: { propertyId_department: { propertyId, department } }, create: { propertyId, department, weightBp: w.weightBp, updatedBy: u.username }, update: { weightBp: w.weightBp, updatedBy: u.username } });
      }
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'sc.dept_weights', entity: 'property', entityId: propertyId, before: before.map((b) => ({ department: b.department, weightBp: b.weightBp })), after: dto.weights });
    });
    return this.weights(propertyId);
  }
}

const TIP_ROLES: Role[] = [Role.MANAGER, Role.ACCOUNTANT, Role.HR];

@Controller()
export class TipController {
  constructor(private readonly svc: TipService) {}

  @Allow(TIP_ROLES, 'param:propertyId') @Perm('HR.TIP|HR.SC') @Get('properties/:propertyId/guest-tips')
  list(@Param('propertyId') pid: string, @Query() q: TipQuery) {
    return this.svc.list(pid, q.month);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId') @Perm('HR.TIP') @Post('properties/:propertyId/guest-tips')
  record(@Param('propertyId') pid: string, @Body() dto: GuestTipDto, @CurrentUser() u: AuthUser) {
    return this.svc.record(pid, dto, u);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any') @Perm('HR.TIP') @Post('guest-tips/:id/void') @HttpCode(200)
  void(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TipVoidDto, @CurrentUser() u: AuthUser) {
    return this.svc.void(id, dto.reason, u);
  }

  @Allow(TIP_ROLES, 'param:propertyId') @Perm('HR.SC|HR.TIP') @Get('properties/:propertyId/sc-dept-weights')
  weights(@Param('propertyId') pid: string) {
    return this.svc.weights(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId') @Perm('HR.SC') @Put('properties/:propertyId/sc-dept-weights')
  setWeights(@Param('propertyId') pid: string, @Body() dto: DeptWeightsDto, @CurrentUser() u: AuthUser) {
    return this.svc.setWeights(pid, dto, u);
  }
}
