import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsDateString, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { PriceHoldStatus, Prisma, Role } from '@lc/db';
import { addDays, fromDbDate, PRICE_HOLD_REASON_LABEL, PRICE_HOLD_STAGE_LABEL, PRICE_HOLD_STATUS_LABEL, priceGuardConfig, priceHoldCovers, priceVariance, toDbDate, weightedAverageCost, type IsoDate, type PriceHoldReason } from '@lc/shared';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

type Db = Prisma.TransactionClient;
const MONEY = /^\d{1,15}$/;
const VIEW_ROLES: Role[] = [Role.ACCOUNTANT, Role.MANAGER, Role.STOREKEEPER];

export class PriceCeilingDto {
  @IsUUID() supplierId!: string;
  @IsUUID() itemId!: string;
  @IsString() @Matches(MONEY) maxUnitPrice!: string;
  @IsDateString() validFrom!: string;
  @IsOptional() @IsDateString() validTo?: string;
  @IsString() @MinLength(2) @MaxLength(120) contractRef!: string;
}
export class PriceHoldDecisionDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsString() @MinLength(10) @MaxLength(1000) note!: string;
}
export class PriceCheckQuery {
  @IsString() @MaxLength(40) propertyId!: string;
  @IsUUID() supplierId!: string;
  @IsUUID() itemId!: string;
  @IsString() @Matches(MONEY) unitPrice!: string;
}
export class PriceHoldQuery {
  @IsOptional() @IsIn(['PENDING', 'APPROVED', 'REJECTED']) status?: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface PriceEval {
  ceiling: { id: string; maxUnitPrice: bigint; contractRef: string } | null;
  avg: bigint | null;
  avgScope: 'PROPERTY' | 'CHAIN' | null;
  avgLines: number;
  reasons: PriceHoldReason[];
  varianceBp: number | null;
  held: boolean;
}

const holdError = (holds: { id: string; item: string; unitPrice: bigint; reasons: string[]; status: string }[]) =>
  new ConflictException({
    statusCode: 409,
    code: 'PRICE_VARIANCE_HOLD',
    message: `Giá mua đang bị giữ chờ duyệt (quản trị hệ thống hoặc kế toán trưởng): ${holds.map((h) => `${h.item} ${h.unitPrice.toString()} đ (${h.reasons.map((r) => PRICE_HOLD_REASON_LABEL[r as PriceHoldReason] ?? r).join(', ')}${h.status === 'REJECTED' ? ', đã bị từ chối: huỷ đơn hoặc lập lại với giá khác' : ''})`).join('; ')}`,
    holds: holds.map((h) => ({ ...h, unitPrice: h.unitPrice.toString() })),
  });

/**
 * Phase 135: chặn giá mua bất thường. Mỗi dòng đơn mua / nhận hàng / phiếu nhập trực tiếp có nhà cung cấp được so với
 * giá trần hợp đồng còn hiệu lực và giá bình quân gia quyền các lần nhập 90 ngày (cơ sở trước, chưa có thì cả chuỗi).
 * Vượt trần hoặc cao hơn bình quân quá PRICE_SPIKE_PCT (8%) → dòng giữ giá; chỉ PC.PRICE.OVERRIDE (quản trị, kế toán trưởng) duyệt.
 * Đơn mua vẫn lập được (để gửi xin duyệt) nhưng không nhận hàng được khi còn dòng chờ duyệt / bị từ chối.
 */
@Injectable()
export class PriceGuardService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  config() {
    return priceGuardConfig(process.env);
  }

  async evaluate(db: Db, p: { propertyId: string; supplierId: string; itemId: string; unitPrice: bigint; asOf: IsoDate }): Promise<PriceEval> {
    const cfg = this.config();
    const ceil = await db.supplierPriceCeiling.findFirst({
      where: { supplierId: p.supplierId, itemId: p.itemId, voidedAt: null, validFrom: { lte: toDbDate(p.asOf) }, OR: [{ validTo: null }, { validTo: { gte: toDbDate(p.asOf) } }] },
      orderBy: { maxUnitPrice: 'asc' },
      select: { id: true, maxUnitPrice: true, contractRef: true },
    });
    const window = { gte: toDbDate(addDays(p.asOf, -cfg.windowDays)), lte: toDbDate(p.asOf) };
    const base = { itemId: p.itemId, qty: { gt: 0 }, doc: { type: 'RECEIPT' as const, status: 'POSTED' as const, docDate: window } };
    let rows = await db.stockDocLine.findMany({ where: { ...base, doc: { ...base.doc, propertyId: p.propertyId } }, select: { qty: true, unitCost: true }, take: 2000 });
    let scope: PriceEval['avgScope'] = rows.length ? 'PROPERTY' : null;
    if (!rows.length) {
      rows = await db.stockDocLine.findMany({ where: base, select: { qty: true, unitCost: true }, take: 5000 });
      scope = rows.length ? 'CHAIN' : null;
    }
    const avg = weightedAverageCost(rows.map((r) => ({ qty: r.qty.toString(), unitCost: r.unitCost })));
    const v = priceVariance({ unitPrice: p.unitPrice, ceiling: ceil?.maxUnitPrice ?? null, avg }, cfg.spikeBp);
    return { ceiling: ceil, avg, avgScope: scope, avgLines: rows.length, ...v };
  }

  /** Sau khi lập đơn: dòng nào bất thường thì sinh dòng giữ giá (PO) */
  async orderHoldsTx(tx: Db, po: { id: string; propertyId: string; supplierId: string; lines: { id: string; itemId: string; unitPrice: bigint }[] }, asOf: IsoDate, actor: string) {
    if (!this.config().enabled) return [];
    const out = [];
    for (const l of po.lines) {
      const e = await this.evaluate(tx, { propertyId: po.propertyId, supplierId: po.supplierId, itemId: l.itemId, unitPrice: l.unitPrice, asOf });
      if (!e.held) continue;
      const h = await tx.priceVarianceHold.create({
        data: { propertyId: po.propertyId, stage: 'PO', orderId: po.id, poLineId: l.id, supplierId: po.supplierId, itemId: l.itemId, unitPrice: l.unitPrice, ceiling: e.ceiling?.maxUnitPrice ?? null, avgCost: e.avg, varianceBp: e.varianceBp, reasons: e.reasons, requestedBy: actor },
      });
      await this.audit.log(tx, { actor, propertyId: po.propertyId, action: 'price_hold.create', entity: 'price_variance_hold', entityId: h.id, after: { stage: 'PO', orderId: po.id, unitPrice: l.unitPrice.toString(), ceiling: e.ceiling?.maxUnitPrice?.toString() ?? null, avg: e.avg?.toString() ?? null, reasons: e.reasons } });
      out.push(h);
    }
    return out;
  }

  private async itemNames(ids: string[]) {
    const rows = await this.prisma.stockItem.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true } });
    return new Map(rows.map((r) => [r.id, `${r.code} ${r.name}`]));
  }

  /**
   * Trước khi nhận hàng theo đơn: dòng còn giữ giá (chờ duyệt / từ chối) thì chặn; giá nhận cao hơn giá đơn mà bất thường
   * thì cần lần duyệt đã có che được giá đó, không thì sinh dòng giữ giá (GRN) và chặn.
   */
  async assertReceive(po: { id: string; propertyId: string; supplierId: string; lines: { id: string; itemId: string; unitPrice: bigint }[] }, recv: { poLineId: string; unitPrice?: string }[], asOf: IsoDate, actor: string) {
    if (!this.config().enabled || !recv.length) return;
    const byLine = new Map(po.lines.map((l) => [l.id, l]));
    const holds = await this.prisma.priceVarianceHold.findMany({ where: { poLineId: { in: recv.map((r) => r.poLineId) } }, orderBy: { requestedAt: 'asc' } });
    const blocking: { id: string; itemId: string; unitPrice: bigint; reasons: string[]; status: string }[] = [];
    for (const r of recv) {
      const line = byLine.get(r.poLineId);
      if (!line) continue;
      const mine = holds.filter((h) => h.poLineId === r.poLineId);
      const price = r.unitPrice !== undefined ? BigInt(r.unitPrice) : line.unitPrice;
      const covered = mine.some((h) => priceHoldCovers(h, price));
      // dòng giữ giá lúc lập đơn chưa được duyệt (chờ / từ chối) và chưa có lần duyệt nào che được giá
      const open = mine.filter((h) => h.stage === 'PO' && h.status !== PriceHoldStatus.APPROVED);
      if (open.length && !covered) {
        blocking.push(...open.map((h) => ({ id: h.id, itemId: h.itemId, unitPrice: h.unitPrice, reasons: h.reasons, status: h.status })));
        continue;
      }
      if (price <= line.unitPrice || covered) continue;
      const e = await this.evaluate(this.prisma, { propertyId: po.propertyId, supplierId: po.supplierId, itemId: line.itemId, unitPrice: price, asOf });
      if (!e.held) continue;
      const rejected = mine.find((h) => h.stage === 'GRN' && h.status === PriceHoldStatus.REJECTED && h.unitPrice === price);
      if (rejected) {
        blocking.push({ id: rejected.id, itemId: line.itemId, unitPrice: price, reasons: rejected.reasons, status: rejected.status });
        continue;
      }
      const h = await this.upsertPending({ propertyId: po.propertyId, stage: 'GRN', orderId: po.id, poLineId: line.id, supplierId: po.supplierId, itemId: line.itemId, unitPrice: price, e, actor });
      blocking.push({ id: h.id, itemId: line.itemId, unitPrice: price, reasons: h.reasons, status: h.status });
    }
    if (blocking.length) {
      const names = await this.itemNames(blocking.map((b) => b.itemId));
      throw holdError(blocking.map((b) => ({ ...b, item: names.get(b.itemId) ?? b.itemId })));
    }
  }

  /** Phiếu nhập trực tiếp có nhà cung cấp (không theo đơn): trả các lần duyệt sẽ dùng; thiếu thì sinh dòng giữ giá và chặn */
  async assertDirectReceipt(p: { propertyId: string; supplierId: string; lines: { itemId: string; unitPrice: bigint }[]; asOf: IsoDate; actor: string }): Promise<string[]> {
    if (!this.config().enabled) return [];
    const use: string[] = [];
    const blocking: { id: string; itemId: string; unitPrice: bigint; reasons: string[]; status: string }[] = [];
    for (const l of p.lines) {
      const e = await this.evaluate(this.prisma, { propertyId: p.propertyId, supplierId: p.supplierId, itemId: l.itemId, unitPrice: l.unitPrice, asOf: p.asOf });
      if (!e.held) continue;
      const ok = await this.prisma.priceVarianceHold.findFirst({
        where: { propertyId: p.propertyId, stage: 'GRN', poLineId: null, supplierId: p.supplierId, itemId: l.itemId, status: PriceHoldStatus.APPROVED, stockDocId: null, unitPrice: { gte: l.unitPrice }, id: { notIn: use } },
        orderBy: { unitPrice: 'asc' },
      });
      if (ok) {
        use.push(ok.id);
        continue;
      }
      const h = await this.upsertPending({ propertyId: p.propertyId, stage: 'GRN', orderId: null, poLineId: null, supplierId: p.supplierId, itemId: l.itemId, unitPrice: l.unitPrice, e, actor: p.actor });
      blocking.push({ id: h.id, itemId: l.itemId, unitPrice: l.unitPrice, reasons: h.reasons, status: h.status });
    }
    if (blocking.length) {
      const names = await this.itemNames(blocking.map((b) => b.itemId));
      throw holdError(blocking.map((b) => ({ ...b, item: names.get(b.itemId) ?? b.itemId })));
    }
    return use;
  }

  /** Ghi phiếu nhập đã dùng lần duyệt (mỗi lần duyệt nhập trực tiếp dùng một lần) */
  async consumeTx(tx: Db, holdIds: string[], stockDocId: string) {
    if (!holdIds.length) return;
    const n = await tx.priceVarianceHold.updateMany({ where: { id: { in: holdIds }, status: PriceHoldStatus.APPROVED, stockDocId: null }, data: { stockDocId } });
    if (n.count !== holdIds.length) throw new ConflictException('Lần duyệt giá vừa được dùng cho phiếu khác, lập lại phiếu');
  }

  private async upsertPending(p: { propertyId: string; stage: 'PO' | 'GRN'; orderId: string | null; poLineId: string | null; supplierId: string; itemId: string; unitPrice: bigint; e: PriceEval; actor: string }) {
    const same = await this.prisma.priceVarianceHold.findFirst({ where: { propertyId: p.propertyId, stage: p.stage, poLineId: p.poLineId, supplierId: p.supplierId, itemId: p.itemId, unitPrice: p.unitPrice, status: PriceHoldStatus.PENDING } });
    if (same) return same;
    return this.prisma.$transaction(async (tx) => {
      const h = await tx.priceVarianceHold.create({
        data: { propertyId: p.propertyId, stage: p.stage, orderId: p.orderId, poLineId: p.poLineId, supplierId: p.supplierId, itemId: p.itemId, unitPrice: p.unitPrice, ceiling: p.e.ceiling?.maxUnitPrice ?? null, avgCost: p.e.avg, varianceBp: p.e.varianceBp, reasons: p.e.reasons, requestedBy: p.actor },
      });
      await this.audit.log(tx, { actor: p.actor, propertyId: p.propertyId, action: 'price_hold.create', entity: 'price_variance_hold', entityId: h.id, after: { stage: p.stage, orderId: p.orderId, unitPrice: p.unitPrice.toString(), reasons: p.e.reasons } });
      return h;
    });
  }

  async holds(propertyId: string, status?: PriceHoldStatus) {
    const rows = await this.prisma.priceVarianceHold.findMany({ where: { propertyId, status }, orderBy: [{ status: 'asc' }, { requestedAt: 'desc' }], take: 300 });
    const [items, sups, orders] = await Promise.all([
      this.prisma.stockItem.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.itemId))] } }, select: { id: true, code: true, name: true, unit: true } }),
      this.prisma.supplier.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.supplierId))] } }, select: { id: true, code: true, name: true } }),
      this.prisma.purchaseOrder.findMany({ where: { id: { in: rows.map((r) => r.orderId).filter((x): x is string => !!x) } }, select: { id: true, orderNo: true, status: true } }),
    ]);
    const it = new Map(items.map((i) => [i.id, i]));
    const su = new Map(sups.map((s) => [s.id, s]));
    const od = new Map(orders.map((o) => [o.id, o]));
    return rows.map((h) => ({
      ...h, statusLabel: PRICE_HOLD_STATUS_LABEL[h.status], stageLabel: PRICE_HOLD_STAGE_LABEL[h.stage] ?? h.stage, reasonLabels: h.reasons.map((r) => PRICE_HOLD_REASON_LABEL[r as PriceHoldReason] ?? r),
      item: it.get(h.itemId) ?? null, supplier: su.get(h.supplierId) ?? null, order: h.orderId ? (od.get(h.orderId) ?? null) : null,
    }));
  }

  async decide(id: string, dto: PriceHoldDecisionDto, u: AuthUser) {
    const h = await this.prisma.priceVarianceHold.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Không có dòng giữ giá');
    if (!hasPerm(u, 'PC.PRICE.OVERRIDE', h.propertyId)) throw new ForbiddenException('Chỉ quản trị hệ thống hoặc kế toán trưởng duyệt giá (PC.PRICE.OVERRIDE)');
    if (h.status !== PriceHoldStatus.PENDING) throw new ConflictException('Dòng này đã được quyết');
    const status = dto.decision === 'APPROVE' ? PriceHoldStatus.APPROVED : PriceHoldStatus.REJECTED;
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.priceVarianceHold.updateMany({ where: { id, status: PriceHoldStatus.PENDING }, data: { status, decidedBy: u.username, decidedAt: new Date(), decisionNote: dto.note.trim() } });
      if (!n.count) throw new ConflictException('Dòng này vừa được quyết');
      await this.audit.log(tx, { actor: u.username, propertyId: h.propertyId, action: dto.decision === 'APPROVE' ? 'price_hold.approve' : 'price_hold.reject', entity: 'price_variance_hold', entityId: id, after: { stage: h.stage, orderId: h.orderId, unitPrice: h.unitPrice.toString(), reasons: h.reasons, note: dto.note.trim(), requestedBy: h.requestedBy }, sensitive: true });
    });
    return (await this.holds(h.propertyId)).find((x) => x.id === id);
  }

  /** Giá trần áp cho cả chuỗi (theo nhà cung cấp, mặt hàng): cần quyền PC.PRICE.CEILING ở cấp toàn chuỗi */
  private assertCeilingEditor(u: AuthUser) {
    const chain = u.roles.some((r) => r.propertyId === null && (r.role === Role.ADMIN || r.role === Role.ACCOUNTANT || r.role === Role.MANAGER));
    if (!chain || !hasPerm(u, 'PC.PRICE.CEILING', null)) throw new ForbiddenException('Giá trần áp cho cả chuỗi: cần quyền PC.PRICE.CEILING ở cấp toàn chuỗi (kế toán, quản lý toàn chuỗi)');
  }

  async ceilings(supplierId?: string, itemId?: string) {
    const rows = await this.prisma.supplierPriceCeiling.findMany({ where: { supplierId, itemId }, orderBy: [{ voidedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }], take: 500 });
    const [items, sups] = await Promise.all([
      this.prisma.stockItem.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.itemId))] } }, select: { id: true, code: true, name: true, unit: true } }),
      this.prisma.supplier.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.supplierId))] } }, select: { id: true, code: true, name: true } }),
    ]);
    const it = new Map(items.map((i) => [i.id, i]));
    const su = new Map(sups.map((s) => [s.id, s]));
    return rows.map((c) => ({ ...c, validFrom: fromDbDate(c.validFrom), validTo: c.validTo ? fromDbDate(c.validTo) : null, item: it.get(c.itemId) ?? null, supplier: su.get(c.supplierId) ?? null }));
  }

  async addCeiling(dto: PriceCeilingDto, u: AuthUser) {
    this.assertCeilingEditor(u);
    if (dto.validTo && dto.validTo < dto.validFrom) throw new BadRequestException('Ngày hết hiệu lực trước ngày bắt đầu');
    const [s, i] = await Promise.all([this.prisma.supplier.findUnique({ where: { id: dto.supplierId } }), this.prisma.stockItem.findUnique({ where: { id: dto.itemId } })]);
    if (!s || !i) throw new BadRequestException('Nhà cung cấp hoặc mặt hàng không có');
    const max = BigInt(dto.maxUnitPrice);
    if (max <= 0n) throw new BadRequestException('Giá trần phải lớn hơn 0');
    const row = await this.prisma.$transaction(async (tx) => {
      const dup = await tx.supplierPriceCeiling.findFirst({ where: { supplierId: s.id, itemId: i.id, validFrom: toDbDate(dto.validFrom.slice(0, 10)), voidedAt: null } });
      if (dup) throw new ConflictException('Đã có giá trần cùng ngày bắt đầu: ngừng dòng cũ trước');
      const c = await tx.supplierPriceCeiling.create({ data: { supplierId: s.id, itemId: i.id, maxUnitPrice: max, validFrom: toDbDate(dto.validFrom.slice(0, 10)), validTo: dto.validTo ? toDbDate(dto.validTo.slice(0, 10)) : null, contractRef: dto.contractRef.trim(), createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'price_ceiling.create', entity: 'supplier_price_ceiling', entityId: c.id, after: { supplier: s.code, item: i.code, max: max.toString(), from: dto.validFrom, to: dto.validTo ?? null, contract: c.contractRef } });
      return c;
    });
    return (await this.ceilings(row.supplierId, row.itemId)).find((x) => x.id === row.id);
  }

  async voidCeiling(id: string, u: AuthUser) {
    this.assertCeilingEditor(u);
    const c = await this.prisma.supplierPriceCeiling.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không có giá trần');
    if (c.voidedAt) throw new ConflictException('Giá trần đã ngừng');
    await this.prisma.$transaction(async (tx) => {
      await tx.supplierPriceCeiling.update({ where: { id }, data: { voidedAt: new Date(), voidedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'price_ceiling.void', entity: 'supplier_price_ceiling', entityId: id, before: { max: c.maxUnitPrice.toString() } });
    });
    return { id, voided: true };
  }

  /** Thử giá trước khi lập đơn */
  async check(q: PriceCheckQuery) {
    const p = await this.prisma.property.findUnique({ where: { id: q.propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    const e = await this.evaluate(this.prisma, { propertyId: q.propertyId, supplierId: q.supplierId, itemId: q.itemId, unitPrice: BigInt(q.unitPrice), asOf: fromDbDate(p.businessDate) });
    return { ...e, reasonLabels: e.reasons.map((r) => PRICE_HOLD_REASON_LABEL[r]), config: this.config() };
  }
}

@Controller()
export class PriceGuardController {
  constructor(private readonly svc: PriceGuardService) {}

  @Allow(VIEW_ROLES, 'param:propertyId') @Get('properties/:propertyId/price-holds')
  holds(@Param('propertyId') pid: string, @Query() q: PriceHoldQuery) {
    return this.svc.holds(pid, q.status as PriceHoldStatus | undefined);
  }

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any') @Perm('PC.PRICE.OVERRIDE') @Post('price-holds/:id/decide') @HttpCode(200)
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PriceHoldDecisionDto, @CurrentUser() u: AuthUser) {
    return this.svc.decide(id, dto, u);
  }

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any') @Get('price-ceilings')
  ceilings(@Query('supplierId') supplierId?: string, @Query('itemId') itemId?: string) {
    const uuid = (x?: string) => (x && /^[0-9a-f-]{36}$/i.test(x) ? x : undefined);
    return this.svc.ceilings(uuid(supplierId), uuid(itemId));
  }

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any') @Post('price-ceilings')
  addCeiling(@Body() dto: PriceCeilingDto, @CurrentUser() u: AuthUser) {
    return this.svc.addCeiling(dto, u);
  }

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any') @Post('price-ceilings/:id/void') @HttpCode(200)
  voidCeiling(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.voidCeiling(id, u);
  }

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any') @Get('price-check')
  check(@Query() q: PriceCheckQuery, @CurrentUser() u: AuthUser) {
    if (!can(u, [Role.ACCOUNTANT, Role.MANAGER], q.propertyId)) throw new ForbiddenException(`Bạn không xem được giá mua tại ${q.propertyId}`);
    return this.svc.check(q);
  }
}
