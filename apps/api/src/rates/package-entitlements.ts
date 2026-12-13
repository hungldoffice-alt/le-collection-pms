import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, ConflictException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Prisma, Role } from '@lc/db';
import { ENTITLEMENT_STATUS_LABEL, ENTITLEMENT_STATUSES, entitlementValidUntil, fromDbDate, isEntitlementExpired, splitEntitlementNet, toDbDate, type IsoDate } from '@lc/shared';
import { LedgerService } from '../accounting/ledger.service';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';

/** Số ngày được dùng thêm sau ngày trả phòng (mặc định 0: dùng trong kỳ ở, tính cả ngày trả phòng) */
export const entitlementGraceDays = () => {
  const v = Number(process.env.PACKAGE_ENTITLEMENT_GRACE_DAYS);
  return process.env.PACKAGE_ENTITLEMENT_GRACE_DAYS && Number.isFinite(v) && v >= 0 ? Math.min(90, Math.floor(v)) : 0;
};

/**
 * Phase 143: Night Audit gọi khi vừa ghi dòng gói ở cơ sở bán. Thành phần do cơ sở anh em cung cấp sinh `qty` lượt quyền
 * dùng, chia đều phần net (chưa phí phục vụ, VAT) của dòng; lượt cuối nhận phần lẻ. Chạy lại không sinh trùng (unique dòng + số thứ tự).
 */
export async function createEntitlementsTx(
  tx: Tx,
  a: { line: { id: string; net: bigint; department: string; usaliDept: string; revenueAccount: string }; pkg: { id: string; name: string; deliveryPropertyId: string | null; entitlementQty: number }; reservationId: string; checkOut: IsoDate; sellingPropertyId: string },
) {
  if (!a.pkg.deliveryPropertyId || a.pkg.deliveryPropertyId === a.sellingPropertyId || a.line.net <= 0n) return 0;
  const parts = splitEntitlementNet(a.line.net, a.pkg.entitlementQty || 1);
  const validUntil = toDbDate(entitlementValidUntil(a.checkOut, entitlementGraceDays()));
  const r = await tx.packageEntitlement.createMany({
    data: parts.map((netAmount, i) => ({
      reservationId: a.reservationId,
      folioLineId: a.line.id,
      seq: i + 1,
      packageId: a.pkg.id,
      sellingPropertyId: a.sellingPropertyId,
      deliveryPropertyId: a.pkg.deliveryPropertyId!,
      department: a.line.department,
      usaliDept: a.line.usaliDept,
      revenueAccount: a.line.revenueAccount,
      name: a.pkg.name,
      netAmount,
      validUntil,
    })),
    skipDuplicates: true,
  });
  return r.count;
}

/** Night Audit cơ sở bán: lượt chưa dùng đã quá hạn thì hết hạn, doanh thu ở lại cơ sở bán */
export async function expireEntitlementsTx(tx: Tx, sellingPropertyId: string, businessDate: IsoDate) {
  const r = await tx.packageEntitlement.updateMany({ where: { sellingPropertyId, status: 'OPEN', validUntil: { lt: toDbDate(businessDate) } }, data: { status: 'EXPIRED' } });
  return r.count;
}

export class EntitlementQuery {
  /** DELIVERY: lượt cơ sở này phải phục vụ (mặc định); SELLING: lượt cơ sở này đã bán cho cơ sở khác phục vụ */
  @IsOptional() @IsIn(['DELIVERY', 'SELLING']) side?: 'DELIVERY' | 'SELLING';
  @IsOptional() @IsIn(ENTITLEMENT_STATUSES as unknown as string[]) status?: string;
  /** mã đặt phòng hoặc tên khách */
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) days?: number;
}
export class RedeemDto {
  /** số phiếu spa / bill nhà hàng / chuyến xe đã phục vụ */
  @IsString() @MinLength(2) @MaxLength(80) reference!: string;
}
export class VoidEntitlementDto {
  @IsString() @MinLength(10) @MaxLength(500) reason!: string;
}
const MONTH = /^\d{4}-\d{2}$/;
export class EntitlementReportQuery {
  @IsOptional() @Matches(MONTH) month?: string;
}

const REDEEM_ROLES: Role[] = [Role.SPA, Role.FNB, Role.FRONT_OFFICE, Role.MANAGER];
const VIEW_ROLES: Role[] = [...REDEEM_ROLES, Role.ACCOUNTANT];

@Injectable()
export class PackageEntitlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  private async bd(propertyId: string): Promise<IsoDate> {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    return fromDbDate(p.businessDate);
  }

  private view(e: Prisma.PackageEntitlementGetPayload<{ include: { reservation: { select: { code: true; checkIn: true; checkOut: true; status: true; guest: { select: { fullName: true } } } } } }>, names: Map<string, string>, bd: IsoDate) {
    const validUntil = fromDbDate(e.validUntil);
    return {
      id: e.id,
      seq: e.seq,
      name: e.name,
      department: e.department,
      netAmount: e.netAmount,
      status: e.status,
      statusLabel: ENTITLEMENT_STATUS_LABEL[e.status as keyof typeof ENTITLEMENT_STATUS_LABEL] ?? e.status,
      validUntil,
      expiredNow: e.status === 'OPEN' && isEntitlementExpired(validUntil, bd),
      sellingPropertyId: e.sellingPropertyId,
      sellingPropertyName: names.get(e.sellingPropertyId) ?? e.sellingPropertyId,
      deliveryPropertyId: e.deliveryPropertyId,
      deliveryPropertyName: names.get(e.deliveryPropertyId) ?? e.deliveryPropertyId,
      reservationCode: e.reservation.code,
      guestName: e.reservation.guest?.fullName ?? null,
      checkIn: fromDbDate(e.reservation.checkIn),
      checkOut: fromDbDate(e.reservation.checkOut),
      redeemedAt: e.redeemedAt,
      redeemedBy: e.redeemedBy,
      reference: e.reference,
      voidedAt: e.voidedAt,
      voidReason: e.voidReason,
      createdAt: e.createdAt,
    };
  }

  async list(propertyId: string, q: EntitlementQuery) {
    const side = q.side ?? 'DELIVERY';
    const bd = await this.bd(propertyId);
    const since = new Date(Date.now() - (q.days ?? 60) * 86400_000);
    const text = q.q?.trim();
    const rows = await this.prisma.packageEntitlement.findMany({
      where: {
        ...(side === 'DELIVERY' ? { deliveryPropertyId: propertyId } : { sellingPropertyId: propertyId }),
        ...(q.status ? { status: q.status } : { OR: [{ status: 'OPEN' }, { createdAt: { gte: since } }] }),
        ...(text ? { reservation: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { guest: { fullName: { contains: text, mode: 'insensitive' } } }] } } : {}),
      },
      include: { reservation: { select: { code: true, checkIn: true, checkOut: true, status: true, guest: { select: { fullName: true } } } } },
      orderBy: [{ status: 'asc' }, { validUntil: 'asc' }, { createdAt: 'asc' }],
      take: 500,
    });
    const names = new Map((await this.prisma.property.findMany({ select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const items = rows.map((e) => this.view(e, names, bd));
    const sum = (s: string) => items.filter((i) => i.status === s).reduce((a, i) => a + i.netAmount, 0n);
    return { propertyId, side, businessDate: bd, items, totals: { open: sum('OPEN'), redeemed: sum('REDEEMED'), expired: sum('EXPIRED'), void: sum('VOID'), openCount: items.filter((i) => i.status === 'OPEN').length } };
  }

  /**
   * Cơ sở cung cấp ghi đã phục vụ: chuyển doanh thu phần net sang cơ sở cung cấp trên sổ quản trị
   * (Nợ TK doanh thu / cơ sở bán, Có cùng TK / cơ sở cung cấp, cùng bộ phận USALI). Tổng công ty không đổi.
   */
  async redeem(id: string, dto: RedeemDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM package_entitlements WHERE id = ${id}::uuid FOR UPDATE`;
      if (!rows.length) throw new NotFoundException('Không có lượt dùng gói');
      const e = await tx.packageEntitlement.findUniqueOrThrow({ where: { id }, include: { reservation: { select: { code: true, status: true } } } });
      if (!hasPerm(u, 'POS.PACKAGE.REDEEM', e.deliveryPropertyId)) throw new ForbiddenException('Chỉ nhân viên cơ sở cung cấp dịch vụ được ghi đã phục vụ');
      if (e.status !== 'OPEN') throw new ConflictException({ code: 'PACKAGE_ENTITLEMENT_STATE', message: `Lượt này đang ở trạng thái ${ENTITLEMENT_STATUS_LABEL[e.status as keyof typeof ENTITLEMENT_STATUS_LABEL] ?? e.status}` });
      if (e.reservation.status === 'CANCELLED' || e.reservation.status === 'NO_SHOW') throw new ConflictException({ code: 'PACKAGE_ENTITLEMENT_STATE', message: 'Đặt phòng đã huỷ hoặc không đến' });
      const prop = await tx.property.findUniqueOrThrow({ where: { id: e.deliveryPropertyId }, select: { businessDate: true, name: true } });
      const bd = fromDbDate(prop.businessDate);
      const validUntil = fromDbDate(e.validUntil);
      if (isEntitlementExpired(validUntil, bd)) throw new ConflictException({ code: 'PACKAGE_EXPIRED', message: `Đã quá hạn dùng (${validUntil.slice(8, 10)}/${validUntil.slice(5, 7)}/${validUntil.slice(0, 4)})` });
      const d = `Gói ${e.reservation.code}: ${e.name} (lượt ${e.seq}) do ${prop.name} phục vụ, ${dto.reference.trim()}`;
      const gl = await this.ledger.postTx(tx, {
        voucherType: 'TH',
        postingDate: bd,
        propertyId: e.deliveryPropertyId,
        description: d.slice(0, 250),
        source: 'PACKAGE_XFER',
        sourceRef: `PKGX:${e.id}`,
        actor: u.username,
        lines: [
          { account: e.revenueAccount, debit: e.netAmount, description: d.slice(0, 250), propertyId: e.sellingPropertyId, usaliDept: e.usaliDept },
          { account: e.revenueAccount, credit: e.netAmount, description: d.slice(0, 250), propertyId: e.deliveryPropertyId, usaliDept: e.usaliDept },
        ],
      });
      const out = await tx.packageEntitlement.update({ where: { id }, data: { status: 'REDEEMED', redeemedAt: new Date(), redeemedBy: u.username, reference: dto.reference.trim(), transferEntryId: gl.id } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.deliveryPropertyId, action: 'package.redeem', entity: 'package_entitlement', entityId: id, before: { status: 'OPEN' }, after: { status: 'REDEEMED', reference: out.reference, amount: e.netAmount.toString(), glEntryId: gl.id, sellingPropertyId: e.sellingPropertyId } });
      return { ...out, voucherNo: gl.voucherNo };
    });
  }

  /** Huỷ lượt chưa dùng (dòng gói đã giảm trừ, khách đổi gói…): quản lý cơ sở bán hoặc cơ sở cung cấp, có lý do */
  async void(id: string, dto: VoidEntitlementDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM package_entitlements WHERE id = ${id}::uuid FOR UPDATE`;
      if (!rows.length) throw new NotFoundException('Không có lượt dùng gói');
      const e = await tx.packageEntitlement.findUniqueOrThrow({ where: { id } });
      const isMgr = (pid: string) => u.roles.some((r) => (r.role === Role.ADMIN) || (r.role === Role.MANAGER && (r.propertyId === null || r.propertyId === pid)));
      if (!isMgr(e.sellingPropertyId) && !isMgr(e.deliveryPropertyId)) throw new ForbiddenException('Chỉ quản lý cơ sở bán hoặc cơ sở cung cấp được huỷ lượt dùng gói');
      if (e.status !== 'OPEN') throw new ConflictException({ code: 'PACKAGE_ENTITLEMENT_STATE', message: 'Chỉ huỷ được lượt chưa dùng' });
      const out = await tx.packageEntitlement.update({ where: { id }, data: { status: 'VOID', voidedAt: new Date(), voidedBy: u.username, voidReason: dto.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.sellingPropertyId, action: 'package.void', entity: 'package_entitlement', entityId: id, before: { status: 'OPEN' }, after: { status: 'VOID', reason: out.voidReason } });
      return out;
    });
  }

  /** Doanh thu chuyển giữa các cơ sở trong tháng (cơ sở bán → cơ sở cung cấp), theo bộ phận */
  async report(month: string, u: AuthUser) {
    if (!MONTH.test(month)) throw new BadRequestException('Tháng dạng YYYY-MM');
    const from = new Date(`${month}-01T00:00:00Z`);
    const to = new Date(from);
    to.setUTCMonth(to.getUTCMonth() + 1);
    const rows = await this.prisma.packageEntitlement.findMany({ where: { status: 'REDEEMED', redeemedAt: { gte: from, lt: to } }, select: { sellingPropertyId: true, deliveryPropertyId: true, department: true, netAmount: true } });
    const visible = rows.filter((r) => hasPerm(u, 'POS.PACKAGE.REDEEM', r.deliveryPropertyId) || hasPerm(u, 'POS.PACKAGE.REDEEM', r.sellingPropertyId) || u.roles.some((x) => x.role === Role.ACCOUNTANT && (x.propertyId === null || x.propertyId === r.sellingPropertyId || x.propertyId === r.deliveryPropertyId)));
    const map = new Map<string, { sellingPropertyId: string; deliveryPropertyId: string; department: string; count: number; amount: bigint }>();
    for (const r of visible) {
      const k = `${r.sellingPropertyId}|${r.deliveryPropertyId}|${r.department}`;
      const m = map.get(k) ?? { sellingPropertyId: r.sellingPropertyId, deliveryPropertyId: r.deliveryPropertyId, department: r.department, count: 0, amount: 0n };
      m.count++;
      m.amount += r.netAmount;
      map.set(k, m);
    }
    return { month, flows: [...map.values()].sort((a, b) => (a.amount > b.amount ? -1 : 1)), total: visible.reduce((a, r) => a + r.netAmount, 0n) };
  }
}

/** Phase 143: lượt dùng gói liên cơ sở */
@Controller()
export class PackageEntitlementsController {
  constructor(private readonly svc: PackageEntitlementsService) {}

  @Allow(VIEW_ROLES, 'param:propertyId') @Get('properties/:propertyId/package-entitlements')
  list(@Param('propertyId') pid: string, @Query() q: EntitlementQuery) {
    return this.svc.list(pid, q);
  }

  @Allow(REDEEM_ROLES, 'any') @Perm('POS.PACKAGE.REDEEM') @Post('package-entitlements/:id/redeem') @HttpCode(200)
  redeem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RedeemDto, @CurrentUser() u: AuthUser) {
    return this.svc.redeem(id, dto, u);
  }

  @Allow([Role.MANAGER], 'any') @Post('package-entitlements/:id/void') @HttpCode(200)
  void(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidEntitlementDto, @CurrentUser() u: AuthUser) {
    return this.svc.void(id, dto, u);
  }

  @Allow([...REDEEM_ROLES, Role.ACCOUNTANT], 'any') @Get('package-entitlements/flows')
  report(@Query() q: EntitlementReportQuery, @CurrentUser() u: AuthUser) {
    return this.svc.report(q.month ?? new Date().toISOString().slice(0, 7), u);
  }
}
