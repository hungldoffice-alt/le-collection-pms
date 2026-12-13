import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Prisma } from '@lc/db';
import {
  addDays, allocateFreight, ALLOCATION_METHODS, deductibilityOnCreate, delayHours, shipmentEta, FREIGHT_HUBS, FREIGHT_MODES, fromDbDate, grams, IN_TRANSIT_STATUSES, isDelayed, toDbDate,
  type IsoDate, type ShipmentStatus,
} from '@lc/shared';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { LedgerService, type PostLine } from '../accounting/ledger.service';
import { noncashThreshold } from '../accounting/payables.service';
import { PriceGuardService } from '../inventory/price-guard';
import { PrismaService } from '../prisma/prisma.service';
import { AP, big, DATE, delayGraceHours, FREIGHT_VIEW, GIT, KG, MONEY, need, nextNo, QTY, todayVN, transitLeadDays, VAT_IN, type Db } from './common';

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
const ACTIVE: ShipmentStatus[] = ['DRAFT', 'DEPARTED', 'ARRIVED'];

export class ShipmentDto {
  @IsString() @MinLength(2) @MaxLength(40) propertyId!: string;
  @IsIn(FREIGHT_HUBS) originHub!: string;
  @IsIn(FREIGHT_MODES) mode!: string;
  @IsOptional() @IsUUID() carrierId?: string | null;
  @IsOptional() @IsString() @MaxLength(80) vesselRef?: string | null;
  @IsIn(ALLOCATION_METHODS) allocationMethod!: string;
  @IsOptional() @Matches(DATE) plannedDeparture?: string | null;
  @IsOptional() @IsDateString() etaAt?: string | null;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
}
export class ShipmentUpdateDto {
  @IsOptional() @IsIn(FREIGHT_HUBS) originHub?: string;
  @IsOptional() @IsIn(FREIGHT_MODES) mode?: string;
  @IsOptional() @IsUUID() carrierId?: string | null;
  @IsOptional() @IsString() @MaxLength(80) vesselRef?: string | null;
  @IsOptional() @IsIn(ALLOCATION_METHODS) allocationMethod?: string;
  @IsOptional() @Matches(DATE) plannedDeparture?: string | null;
  @IsOptional() @IsDateString() etaAt?: string | null;
  @IsOptional() @Matches(MONEY) freightFee?: string;
  @IsOptional() @Matches(MONEY) portFee?: string;
  @IsOptional() @Matches(MONEY) otherFee?: string;
  @IsOptional() @Matches(MONEY) feeVat?: string;
  @IsOptional() @IsString() @MaxLength(20) feeInvoiceSerial?: string | null;
  @IsOptional() @Matches(/^\d{1,12}$/) feeInvoiceNo?: string | null;
  @IsOptional() @Matches(DATE) feeInvoiceDate?: string | null;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
}
class LoadLine {
  @IsUUID() poLineId!: string;
  @Matches(QTY) loadedQty!: string;
  @IsOptional() @Matches(KG) weightKg?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) packages?: number | null;
}
export class AddOrderDto {
  @IsUUID() orderId!: string;
  /** Bỏ trống: xếp hết số còn lại của mọi dòng */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => LoadLine) lines?: LoadLine[];
}
export class LineUpdateDto {
  @IsOptional() @Matches(QTY) loadedQty?: string;
  @IsOptional() @Matches(KG) weightKg?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) packages?: number | null;
}
export class DepartDto {
  @Matches(DATE) departedOn!: string;
  @IsOptional() @IsDateString() etaAt?: string | null;
}
export class EtaDto {
  @IsDateString() etaAt!: string;
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}
export class ArriveDto {
  @IsOptional() @IsDateString() arrivedAt?: string;
}
export class CancelShipmentDto {
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}
export class ShipmentQuery {
  @IsOptional() @IsIn(['active', 'all']) view?: 'active' | 'all';
}

/** Số còn có thể xếp lên lô của từng dòng đơn mua: đặt − đã nhận − đang nằm trên lô khác chưa dỡ */
export async function remainingByPoLine(db: Db, poLineIds: string[], excludeShipmentId?: string): Promise<Map<string, Dec>> {
  if (!poLineIds.length) return new Map();
  const pl = await db.purchaseOrderLine.findMany({ where: { id: { in: poLineIds } }, select: { id: true, qty: true, receivedQty: true } });
  const loaded = await db.freightShipmentLine.findMany({
    where: { poLineId: { in: poLineIds }, unloadedAt: null, shipment: { status: { in: ACTIVE } }, ...(excludeShipmentId ? { shipmentId: { not: excludeShipmentId } } : {}) },
    select: { poLineId: true, loadedQty: true },
  });
  const m = new Map<string, Dec>();
  for (const l of pl) {
    const other = loaded.filter((x) => x.poLineId === l.id).reduce((a, x) => a.add(x.loadedQty), new D(0));
    m.set(l.id, D.max(new D(0), l.qty.sub(l.receivedQty).sub(other)));
  }
  return m;
}

const LINE_INCLUDE = {
  item: { select: { code: true, name: true, unit: true } },
  order: { select: { orderNo: true, propertyId: true, supplier: { select: { id: true, name: true } } } },
  claimLines: { select: { id: true, kind: true, qty: true, value: true, claim: { select: { claimNo: true } } } },
} satisfies Prisma.FreightShipmentLineInclude;

/** Phase 173: lô hàng ghép nhiều đơn mua ra đảo, phân bổ cước + phí cảng; tàu chạy thì ghi hàng đi đường (Phase 174) */
@Injectable()
export class FreightShipmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly price: PriceGuardService,
  ) {}

  private visible(u: AuthUser, s: { propertyId: string; lines?: { propertyId: string }[] }) {
    return can(u, FREIGHT_VIEW, s.propertyId) || (s.lines ?? []).some((l) => can(u, FREIGHT_VIEW, l.propertyId));
  }

  async list(u: AuthUser, q: ShipmentQuery, now = new Date()) {
    const rows = await this.prisma.freightShipment.findMany({
      where: q.view === 'all' ? {} : { status: { in: ACTIVE } },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
      include: { carrier: { select: { name: true } }, lines: { select: { propertyId: true, orderId: true, goodsValue: true, freightAlloc: true, unloadedAt: true, loadedQty: true, unitPrice: true } } },
    });
    const lead = transitLeadDays();
    const grace = delayGraceHours();
    return rows.filter((s) => this.visible(u, s)).map((s) => {
      const eta = shipmentEta(s.etaAt, s.departedOn ? fromDbDate(s.departedOn) : null, lead);
      const inTransit = IN_TRANSIT_STATUSES.includes(s.status);
      return {
        id: s.id, code: s.code, propertyId: s.propertyId, status: s.status, originHub: s.originHub, mode: s.mode, carrier: s.carrier?.name ?? null, vesselRef: s.vesselRef,
        plannedDeparture: s.plannedDeparture ? fromDbDate(s.plannedDeparture) : null, departedOn: s.departedOn ? fromDbDate(s.departedOn) : null, eta: eta?.toISOString() ?? null,
        arrivedAt: s.arrivedAt?.toISOString() ?? null, etaRevisions: s.etaRevisions,
        orders: new Set(s.lines.map((l) => l.orderId)).size, lineCount: s.lines.length, unloaded: s.lines.filter((l) => l.unloadedAt).length,
        properties: [...new Set(s.lines.map((l) => l.propertyId))].sort(),
        goodsValue: big(s.lines.reduce((a, l) => a + l.goodsValue, 0n)), fees: big(s.freightFee + s.portFee + s.otherFee),
        delayed: inTransit && s.status === 'DEPARTED' && isDelayed(eta, s.arrivedAt, now, grace), delayHours: inTransit ? delayHours(eta, s.arrivedAt, now) : 0,
      };
    });
  }

  async detail(u: AuthUser, id: string, now = new Date()) {
    const s = await this.prisma.freightShipment.findUnique({
      where: { id },
      include: {
        carrier: { select: { id: true, name: true } },
        lines: { include: LINE_INCLUDE, orderBy: [{ orderId: 'asc' }, { id: 'asc' }] },
        claims: { include: { supplier: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!s || !this.visible(u, s)) throw new NotFoundException('Không có lô hàng');
    const eta = shipmentEta(s.etaAt, s.departedOn ? fromDbDate(s.departedOn) : null, transitLeadDays());
    const remaining = s.status === 'DRAFT' ? await remainingByPoLine(this.prisma, s.lines.map((l) => l.poLineId), s.id) : new Map<string, Dec>();
    const poLines = s.status === 'DRAFT' ? new Map((await this.prisma.purchaseOrderLine.findMany({ where: { id: { in: s.lines.map((l) => l.poLineId) } }, select: { id: true, unitPrice: true } })).map((p) => [p.id, p.unitPrice])) : new Map<string, bigint>();
    // Lô đang gom: xem trước giá trị hàng và cước phân bổ theo cách chia đang chọn
    const preview = s.status === 'DRAFT' ? this.previewAlloc(s, s.lines.map((l) => ({ id: l.id, loadedQty: l.loadedQty, weightKg: l.weightKg, unitPrice: poLines.get(l.poLineId) ?? 0n }))) : null;
    return {
      id: s.id, code: s.code, propertyId: s.propertyId, status: s.status, originHub: s.originHub, mode: s.mode, carrierId: s.carrierId, carrier: s.carrier?.name ?? null, vesselRef: s.vesselRef,
      allocationMethod: s.allocationMethod, freightFee: big(s.freightFee), portFee: big(s.portFee), otherFee: big(s.otherFee), feeVat: big(s.feeVat),
      feeInvoiceSerial: s.feeInvoiceSerial, feeInvoiceNo: s.feeInvoiceNo, feeInvoiceDate: s.feeInvoiceDate ? fromDbDate(s.feeInvoiceDate) : null,
      plannedDeparture: s.plannedDeparture ? fromDbDate(s.plannedDeparture) : null, etaAt: s.etaAt?.toISOString() ?? null, eta: eta?.toISOString() ?? null, etaRevisions: s.etaRevisions, etaNote: s.etaNote,
      departedOn: s.departedOn ? fromDbDate(s.departedOn) : null, departedBy: s.departedBy, arrivedAt: s.arrivedAt?.toISOString() ?? null, closedAt: s.closedAt?.toISOString() ?? null,
      cancelReason: s.cancelReason, note: s.note, createdBy: s.createdBy,
      delayed: s.status === 'DEPARTED' && isDelayed(eta, s.arrivedAt, now, delayGraceHours()), delayHours: IN_TRANSIT_STATUSES.includes(s.status) ? delayHours(eta, s.arrivedAt, now) : 0,
      lines: s.lines.map((l) => ({
        id: l.id, orderId: l.orderId, orderNo: l.order.orderNo, supplierId: l.order.supplier.id, supplier: l.order.supplier.name, propertyId: l.propertyId, poLineId: l.poLineId,
        itemId: l.itemId, itemCode: l.item.code, itemName: l.item.name, unit: l.item.unit, loadedQty: l.loadedQty.toString(), weightKg: l.weightKg?.toString() ?? null, packages: l.packages,
        unitPrice: big(s.status === 'DRAFT' ? (poLines.get(l.poLineId) ?? 0n) : l.unitPrice),
        goodsValue: big(preview ? preview.get(l.id)!.goods : l.goodsValue), freightAlloc: big(preview ? preview.get(l.id)!.freight : l.freightAlloc),
        remaining: remaining.get(l.poLineId)?.toString() ?? null,
        unloadedAt: l.unloadedAt?.toISOString() ?? null, unloadedBy: l.unloadedBy, goodQty: l.goodQty?.toString() ?? null, shortQty: l.shortQty?.toString() ?? null, damagedQty: l.damagedQty?.toString() ?? null,
        receivedValue: big(l.receivedValue), claimedValue: big(l.claimedValue), stockDocId: l.stockDocId,
        claims: l.claimLines.map((c) => ({ kind: c.kind, qty: c.qty.toString(), value: big(c.value), claimNo: c.claim.claimNo })),
      })),
      claims: s.claims.map((c) => ({ id: c.id, claimNo: c.claimNo, partyType: c.partyType, supplier: c.supplier.name, propertyId: c.propertyId, amount: big(c.amount), settled: big(c.settled), status: c.status })),
    };
  }

  /** Giá trị hàng = số xếp × đơn giá đơn mua (làm tròn đồng); cước + phí chia theo khối lượng (gram) hoặc giá trị hàng */
  private previewAlloc(s: { allocationMethod: string; freightFee: bigint; portFee: bigint; otherFee: bigint }, lines: { id: string; loadedQty: Dec; weightKg: Dec | null; unitPrice: bigint }[]) {
    const goods = lines.map((l) => BigInt(l.loadedQty.mul(l.unitPrice.toString()).toFixed(0, D.ROUND_HALF_UP)));
    const weights = s.allocationMethod === 'WEIGHT' ? lines.map((l) => (l.weightKg ? grams(l.weightKg.toString()) : 0n)) : goods;
    const fees = allocateFreight(s.freightFee + s.portFee + s.otherFee, weights);
    return new Map(lines.map((l, i) => [l.id, { goods: goods[i], freight: fees[i] }]));
  }

  private async draft(tx: Db, id: string, u: AuthUser) {
    const s = await tx.freightShipment.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không có lô hàng');
    need(u, 'PC.FREIGHT', s.propertyId);
    if (s.status !== 'DRAFT') throw new ConflictException({ statusCode: 409, code: 'FREIGHT_LOCKED', message: 'Lô hàng đã cho tàu chạy hoặc đã huỷ, không sửa được' });
    return s;
  }

  private async assertCarrier(tx: Db, carrierId: string | null | undefined) {
    if (!carrierId) return;
    const c = await tx.supplier.findUnique({ where: { id: carrierId }, select: { isActive: true } });
    if (!c?.isActive) throw new BadRequestException('Nhà xe / hãng tàu không có hoặc đã ngừng (khai trong danh mục nhà cung cấp)');
  }

  async create(dto: ShipmentDto, u: AuthUser) {
    need(u, 'PC.FREIGHT', dto.propertyId);
    const p = await this.prisma.property.findUnique({ where: { id: dto.propertyId }, select: { businessDate: true } });
    if (!p) throw new BadRequestException('Không có cơ sở');
    await this.assertCarrier(this.prisma, dto.carrierId);
    const id = await this.prisma.$transaction(async (tx) => {
      const code = await nextNo(tx, 'LH', fromDbDate(p.businessDate));
      const s = await tx.freightShipment.create({
        data: {
          code, propertyId: dto.propertyId, originHub: dto.originHub, mode: dto.mode, carrierId: dto.carrierId ?? null, vesselRef: dto.vesselRef?.trim() || null, allocationMethod: dto.allocationMethod,
          plannedDeparture: dto.plannedDeparture ? toDbDate(dto.plannedDeparture as IsoDate) : null, etaAt: dto.etaAt ? new Date(dto.etaAt) : null, note: dto.note?.trim() || null, createdBy: u.username,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'freight.create', entity: 'freight_shipment', entityId: s.id, after: { code } });
      return s.id;
    });
    return this.detail(u, id);
  }

  async update(id: string, dto: ShipmentUpdateDto, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM freight_shipments WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await this.draft(tx, id, u);
      await this.assertCarrier(tx, dto.carrierId);
      const vat = dto.feeVat !== undefined ? BigInt(dto.feeVat) : s.feeVat;
      const invNo = dto.feeInvoiceNo !== undefined ? dto.feeInvoiceNo : s.feeInvoiceNo;
      if (vat > 0n && !invNo) throw new BadRequestException('Có thuế GTGT trên cước thì nhập ký hiệu, số, ngày hoá đơn cước');
      await tx.freightShipment.update({
        where: { id },
        data: {
          ...(dto.originHub ? { originHub: dto.originHub } : {}), ...(dto.mode ? { mode: dto.mode } : {}), ...(dto.allocationMethod ? { allocationMethod: dto.allocationMethod } : {}),
          ...(dto.carrierId !== undefined ? { carrierId: dto.carrierId } : {}), ...(dto.vesselRef !== undefined ? { vesselRef: dto.vesselRef?.trim() || null } : {}),
          ...(dto.plannedDeparture !== undefined ? { plannedDeparture: dto.plannedDeparture ? toDbDate(dto.plannedDeparture as IsoDate) : null } : {}),
          ...(dto.etaAt !== undefined ? { etaAt: dto.etaAt ? new Date(dto.etaAt) : null } : {}),
          ...(dto.freightFee !== undefined ? { freightFee: BigInt(dto.freightFee) } : {}), ...(dto.portFee !== undefined ? { portFee: BigInt(dto.portFee) } : {}),
          ...(dto.otherFee !== undefined ? { otherFee: BigInt(dto.otherFee) } : {}), feeVat: vat,
          ...(dto.feeInvoiceSerial !== undefined ? { feeInvoiceSerial: dto.feeInvoiceSerial?.trim().toUpperCase() || null } : {}), feeInvoiceNo: invNo,
          ...(dto.feeInvoiceDate !== undefined ? { feeInvoiceDate: dto.feeInvoiceDate ? toDbDate(dto.feeInvoiceDate as IsoDate) : null } : {}),
          ...(dto.note !== undefined ? { note: dto.note?.trim() || null } : {}),
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'freight.update', entity: 'freight_shipment', entityId: id, after: dto as unknown as Prisma.InputJsonValue });
    });
    return this.detail(u, id);
  }

  /** Đơn mua còn hàng chưa xếp (đơn mở / nhận một phần) ở các cơ sở người dùng được lập lô */
  async candidates(u: AuthUser, id: string) {
    const s = await this.draft(this.prisma, id, u);
    const orders = await this.prisma.purchaseOrder.findMany({
      where: { status: { in: ['OPEN', 'PARTIAL'] } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { supplier: { select: { name: true } }, lines: { select: { id: true, qty: true, receivedQty: true, unitPrice: true, itemId: true } } },
    });
    const mine = orders.filter((o) => can(u, FREIGHT_VIEW, o.propertyId));
    const items = new Map((await this.prisma.stockItem.findMany({ where: { id: { in: [...new Set(mine.flatMap((o) => o.lines.map((l) => l.itemId)))] } }, select: { id: true, code: true, name: true, unit: true } })).map((i) => [i.id, i]));
    const rem = await remainingByPoLine(this.prisma, mine.flatMap((o) => o.lines.map((l) => l.id)), s.id);
    const onThis = new Set((await this.prisma.freightShipmentLine.findMany({ where: { shipmentId: id }, select: { poLineId: true } })).map((l) => l.poLineId));
    return mine
      .map((o) => ({
        orderId: o.id, orderNo: o.orderNo, propertyId: o.propertyId, supplier: o.supplier.name, expectedDate: o.expectedDate ? fromDbDate(o.expectedDate) : null,
        lines: o.lines.filter((l) => !onThis.has(l.id) && (rem.get(l.id) ?? new D(0)).gt(0)).map((l) => ({ poLineId: l.id, item: `${items.get(l.itemId)?.code ?? ''} ${items.get(l.itemId)?.name ?? ''}`.trim(), unit: items.get(l.itemId)?.unit ?? '', remaining: rem.get(l.id)!.toString(), unitPrice: big(l.unitPrice) })),
      }))
      .filter((o) => o.lines.length);
  }

  async addOrder(id: string, dto: AddOrderDto, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM freight_shipments WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await this.draft(tx, id, u);
      const o = await tx.purchaseOrder.findUnique({ where: { id: dto.orderId }, include: { lines: true } });
      if (!o) throw new NotFoundException('Không có đơn mua');
      need(u, 'PC.FREIGHT', o.propertyId);
      if (o.status !== 'OPEN' && o.status !== 'PARTIAL') throw new ConflictException('Đơn mua không còn mở');
      const rem = await remainingByPoLine(tx, o.lines.map((l) => l.id), id);
      const wanted = dto.lines?.length
        ? dto.lines
        : o.lines.filter((l) => (rem.get(l.id) ?? new D(0)).gt(0)).map((l) => ({ poLineId: l.id, loadedQty: rem.get(l.id)!.toString(), weightKg: null, packages: null }));
      if (!wanted.length) throw new BadRequestException('Đơn không còn hàng chưa xếp lên lô nào');
      for (const w of wanted) {
        const pl = o.lines.find((l) => l.id === w.poLineId);
        if (!pl) throw new BadRequestException('Dòng không thuộc đơn này');
        const q = new D(w.loadedQty);
        if (q.lte(0)) throw new BadRequestException('Số xếp lên lô phải lớn hơn 0');
        if (q.gt(rem.get(pl.id) ?? 0)) throw new BadRequestException(`Xếp vượt số còn lại của dòng (còn ${(rem.get(pl.id) ?? new D(0)).toString()})`);
        await tx.freightShipmentLine.upsert({
          where: { shipmentId_poLineId: { shipmentId: id, poLineId: pl.id } },
          create: { shipmentId: id, orderId: o.id, poLineId: pl.id, propertyId: o.propertyId, itemId: pl.itemId, loadedQty: q, weightKg: w.weightKg ? new D(w.weightKg) : null, packages: w.packages ?? null },
          update: { loadedQty: q, ...(w.weightKg !== undefined ? { weightKg: w.weightKg ? new D(w.weightKg) : null } : {}), ...(w.packages !== undefined ? { packages: w.packages } : {}) },
        });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'freight.add_order', entity: 'freight_shipment', entityId: id, after: { orderNo: o.orderNo, lines: wanted.length } });
    });
    return this.detail(u, id);
  }

  async updateLine(lineId: string, dto: LineUpdateDto, u: AuthUser) {
    const l0 = await this.prisma.freightShipmentLine.findUnique({ where: { id: lineId }, select: { shipmentId: true } });
    if (!l0) throw new NotFoundException('Không có dòng hàng');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM freight_shipments WHERE id = ${l0.shipmentId}::uuid FOR UPDATE`;
      await this.draft(tx, l0.shipmentId, u);
      const l = await tx.freightShipmentLine.findUniqueOrThrow({ where: { id: lineId } });
      if (dto.loadedQty !== undefined) {
        const q = new D(dto.loadedQty);
        const rem = (await remainingByPoLine(tx, [l.poLineId], l.shipmentId)).get(l.poLineId) ?? new D(0);
        if (q.lte(0)) throw new BadRequestException('Số xếp lên lô phải lớn hơn 0');
        if (q.gt(rem)) throw new BadRequestException(`Xếp vượt số còn lại của dòng (còn ${rem.toString()})`);
      }
      await tx.freightShipmentLine.update({
        where: { id: lineId },
        data: { ...(dto.loadedQty !== undefined ? { loadedQty: new D(dto.loadedQty) } : {}), ...(dto.weightKg !== undefined ? { weightKg: dto.weightKg ? new D(dto.weightKg) : null } : {}), ...(dto.packages !== undefined ? { packages: dto.packages } : {}) },
      });
    });
    return this.detail(u, l0.shipmentId);
  }

  async removeLine(lineId: string, u: AuthUser) {
    const l = await this.prisma.freightShipmentLine.findUnique({ where: { id: lineId }, select: { shipmentId: true } });
    if (!l) throw new NotFoundException('Không có dòng hàng');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM freight_shipments WHERE id = ${l.shipmentId}::uuid FOR UPDATE`;
      await this.draft(tx, l.shipmentId, u);
      await tx.freightShipmentLine.delete({ where: { id: lineId } });
    });
    return this.detail(u, l.shipmentId);
  }

  /**
   * Cho tàu chạy: chốt giá trị hàng theo đơn giá đơn mua, chia cước + phí, ghi hàng đi đường:
   * Nợ 151 (cơ sở của đơn) / Có 331 nhà cung cấp (tiền hàng); Nợ 151 + Nợ 1331 / Có 331 nhà xe (cước, phí, thuế cước).
   */
  async depart(id: string, dto: DepartDto, u: AuthUser) {
    const s0 = await this.draft(this.prisma, id, u);
    const p = await this.prisma.property.findUniqueOrThrow({ where: { id: s0.propertyId }, select: { businessDate: true } });
    const bd = fromDbDate(p.businessDate) as IsoDate;
    const day = dto.departedOn as IsoDate;
    if (day > bd) throw new BadRequestException(`Ngày tàu chạy không sau ngày kinh doanh ${bd}`);
    if (day < addDays(bd, -31)) throw new BadRequestException('Ngày tàu chạy quá cũ (hơn 31 ngày trước ngày kinh doanh)');
    // Phase 135: dòng đang giữ giá thì không ghi công nợ nhà cung cấp
    const pre = await this.prisma.freightShipmentLine.findMany({ where: { shipmentId: id }, include: { order: { include: { lines: { select: { id: true, itemId: true, unitPrice: true } } } } } });
    for (const [orderId, ls] of groupBy(pre, (l) => l.orderId)) {
      const o = ls[0].order;
      await this.price.assertReceive({ id: orderId, propertyId: o.propertyId, supplierId: o.supplierId, lines: o.lines }, ls.map((l) => ({ poLineId: l.poLineId })), bd, u.username);
    }
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM freight_shipments WHERE id = ${id}::uuid FOR UPDATE`;
        const s = await this.draft(tx, id, u);
        if (!s.carrierId) throw new BadRequestException('Chọn nhà xe / hãng tàu trước khi cho tàu chạy');
        await this.assertCarrier(tx, s.carrierId);
        const lines = await tx.freightShipmentLine.findMany({ where: { shipmentId: id }, include: { order: { include: { supplier: { select: { id: true, name: true, isActive: true } } } } }, orderBy: { id: 'asc' } });
        if (!lines.length) throw new BadRequestException('Lô chưa có dòng hàng nào');
        if (s.allocationMethod === 'WEIGHT' && lines.some((l) => !l.weightKg || l.weightKg.lte(0))) throw new BadRequestException('Chia cước theo khối lượng: khai khối lượng (kg) cho mọi dòng');
        if (s.feeVat > 0n && (!s.feeInvoiceNo || !s.feeInvoiceSerial || !s.feeInvoiceDate)) throw new BadRequestException('Có thuế GTGT trên cước thì nhập ký hiệu, số, ngày hoá đơn cước');
        // Khoá dòng đơn mua theo thứ tự cố định rồi kiểm lại số còn lại
        const poLineIds = [...new Set(lines.map((l) => l.poLineId))].sort();
        for (const pid of poLineIds) await tx.$queryRaw`SELECT id FROM purchase_order_lines WHERE id = ${pid}::uuid FOR UPDATE`;
        const rem = await remainingByPoLine(tx, poLineIds, id);
        const poLines = new Map((await tx.purchaseOrderLine.findMany({ where: { id: { in: poLineIds } } })).map((l) => [l.id, l]));
        for (const l of lines) {
          if (l.order.status !== 'OPEN' && l.order.status !== 'PARTIAL') throw new ConflictException(`Đơn ${l.order.orderNo} không còn mở`);
          if (!l.order.supplier.isActive) throw new ConflictException(`Nhà cung cấp của đơn ${l.order.orderNo} đã ngừng`);
          if (l.loadedQty.gt(rem.get(l.poLineId) ?? 0)) throw new ConflictException(`Đơn ${l.order.orderNo}: số xếp vượt số còn lại (còn ${(rem.get(l.poLineId) ?? new D(0)).toString()})`);
        }
        const alloc = this.previewAlloc(s, lines.map((l) => ({ id: l.id, loadedQty: l.loadedQty, weightKg: l.weightKg, unitPrice: poLines.get(l.poLineId)!.unitPrice })));
        const goodsTotal = [...alloc.values()].reduce((a, v) => a + v.goods, 0n);
        if (goodsTotal <= 0n) throw new BadRequestException('Giá trị hàng của lô bằng 0: kiểm tra đơn giá trên đơn mua');
        const gl: PostLine[] = [];
        const desc = `${s.code} hàng đi đường ra đảo`;
        for (const ls of groupBy(lines, (l) => l.orderId).values()) {
          const o = ls[0].order;
          const v = ls.reduce((a, l) => a + alloc.get(l.id)!.goods, 0n);
          gl.push({ account: GIT, debit: v, description: `${desc}: đơn ${o.orderNo}`, propertyId: o.propertyId });
          gl.push({ account: AP, credit: v, description: `${desc}: đơn ${o.orderNo} – ${o.supplier.name}`, propertyId: o.propertyId, partnerType: 'SUPPLIER', partnerId: o.supplierId });
        }
        const fees = s.freightFee + s.portFee + s.otherFee;
        if (fees + s.feeVat > 0n) {
          for (const [pid, ls] of groupBy(lines, (l) => l.propertyId)) {
            const v = ls.reduce((a, l) => a + alloc.get(l.id)!.freight, 0n);
            if (v > 0n) gl.push({ account: GIT, debit: v, description: `${desc}: cước, phí cảng phân bổ`, propertyId: pid });
          }
          if (s.feeVat > 0n) gl.push({ account: VAT_IN, debit: s.feeVat, description: `Thuế GTGT cước ${s.code}`, propertyId: s.propertyId });
          gl.push({ account: AP, credit: fees + s.feeVat, description: `${desc}: cước, phí cảng`, propertyId: s.propertyId, partnerType: 'SUPPLIER', partnerId: s.carrierId });
        }
        const carrier = await tx.supplier.findUniqueOrThrow({ where: { id: s.carrierId } });
        const e = await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: day, propertyId: s.propertyId, description: `${s.code}: tàu chạy từ ${s.originHub}, ${new Set(lines.map((l) => l.orderId)).size} đơn`, counterparty: carrier.name, source: 'FREIGHT', sourceRef: `FREIGHT:DEPART:${id}`, actor: u.username, lines: gl });
        for (const l of lines) {
          const a = alloc.get(l.id)!;
          await tx.freightShipmentLine.update({ where: { id: l.id }, data: { unitPrice: poLines.get(l.poLineId)!.unitPrice, goodsValue: a.goods, freightAlloc: a.freight } });
        }
        // Hoá đơn cước (có thuế): vào sổ hoá đơn đầu vào để kê khai, công nợ đã ghi ở chứng từ tàu chạy
        if (s.feeInvoiceNo && s.feeInvoiceSerial && s.feeInvoiceDate) {
          const dup = await tx.purchaseInvoice.findUnique({ where: { supplierId_serial_invoiceNo: { supplierId: carrier.id, serial: s.feeInvoiceSerial, invoiceNo: s.feeInvoiceNo } } });
          if (dup) throw new ConflictException(`Hoá đơn ${s.feeInvoiceSerial} số ${s.feeInvoiceNo} của ${carrier.name} đã nhập`);
          const invDate = fromDbDate(s.feeInvoiceDate) as IsoDate;
          await tx.purchaseInvoice.create({
            data: {
              supplierId: carrier.id, propertyId: s.propertyId, serial: s.feeInvoiceSerial, invoiceNo: s.feeInvoiceNo, invoiceDate: s.feeInvoiceDate, postingDate: toDbDate(day), dueDate: toDbDate(addDays(invDate, carrier.paymentTermDays)),
              description: `Cước, phí cảng lô hàng ${s.code}`, expenseAccount: GIT, net: fees, vatRateBp: fees > 0n ? Number((s.feeVat * 10000n + fees / 2n) / fees) : null, vat: s.feeVat, total: fees + s.feeVat,
              glEntryId: e.id, createdBy: u.username, taxDeductibility: deductibilityOnCreate(fees + s.feeVat, noncashThreshold()),
            },
          });
        }
        await tx.freightShipment.update({ where: { id }, data: { status: 'DEPARTED', departedOn: toDbDate(day), departedAt: new Date(), departedBy: u.username, departGlEntryId: e.id, ...(dto.etaAt ? { etaAt: new Date(dto.etaAt) } : {}) } });
        await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'freight.depart', entity: 'freight_shipment', entityId: id, after: { code: s.code, voucherNo: e.voucherNo, goods: goodsTotal.toString(), fees: fees.toString() } });
      },
      { timeout: 30_000 },
    );
    return this.detail(u, id);
  }

  /** Phase 174: dời giờ đến (biển động, tàu nghỉ, chờ cảng): ghi lý do, cảnh báo trễ tính lại từ giờ mới */
  async reviseEta(id: string, dto: EtaDto, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM freight_shipments WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await tx.freightShipment.findUnique({ where: { id } });
      if (!s) throw new NotFoundException('Không có lô hàng');
      need(u, 'PC.FREIGHT', s.propertyId);
      if (s.status !== 'DRAFT' && s.status !== 'DEPARTED') throw new ConflictException({ statusCode: 409, code: 'FREIGHT_LOCKED', message: 'Lô đã cập cảng hoặc đã đóng' });
      const at = new Date(dto.etaAt);
      if (s.departedAt && at < s.departedAt) throw new BadRequestException('Giờ đến không trước lúc tàu chạy');
      await tx.freightShipment.update({ where: { id }, data: { etaAt: at, etaRevisions: { increment: s.status === 'DEPARTED' ? 1 : 0 }, etaNote: dto.reason.trim(), delayAlertedAt: null } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'freight.eta', entity: 'freight_shipment', entityId: id, before: { etaAt: s.etaAt?.toISOString() ?? null }, after: { etaAt: at.toISOString(), reason: dto.reason.trim() } });
    });
    return this.detail(u, id);
  }

  async arrive(id: string, dto: ArriveDto, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM freight_shipments WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await tx.freightShipment.findUnique({ where: { id }, include: { lines: { select: { propertyId: true } } } });
      if (!s) throw new NotFoundException('Không có lô hàng');
      if (!can(u, FREIGHT_VIEW, s.propertyId) && !s.lines.some((l) => can(u, FREIGHT_VIEW, l.propertyId))) throw new NotFoundException('Không có lô hàng');
      const pids = [s.propertyId, ...s.lines.map((l) => l.propertyId)];
      if (!pids.some((p) => canAny(u, ['PC.FREIGHT', 'PC.RECEIVE'], p))) need(u, 'PC.RECEIVE', s.propertyId);
      if (s.status !== 'DEPARTED') throw new ConflictException({ statusCode: 409, code: 'FREIGHT_LOCKED', message: 'Chỉ báo cập cảng khi lô đang đi đường' });
      const at = dto.arrivedAt ? new Date(dto.arrivedAt) : new Date();
      if (at > new Date(Date.now() + 5 * 60_000)) throw new BadRequestException('Giờ cập cảng không ở tương lai');
      if (s.departedAt && at < s.departedAt) throw new BadRequestException('Giờ cập cảng không trước lúc tàu chạy');
      await tx.freightShipment.update({ where: { id }, data: { status: 'ARRIVED', arrivedAt: at } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'freight.arrive', entity: 'freight_shipment', entityId: id, after: { arrivedAt: at.toISOString() } });
    });
    return this.detail(u, id);
  }

  async cancel(id: string, dto: CancelShipmentDto, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM freight_shipments WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await this.draft(tx, id, u);
      await tx.freightShipment.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: dto.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'freight.cancel', entity: 'freight_shipment', entityId: id, after: { reason: dto.reason.trim() } });
    });
    return this.detail(u, id);
  }
}

export function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
  return m;
}
const canAny = (u: AuthUser, codes: string[], pid: string) => codes.some((c) => hasPerm(u, c, pid));

@Controller()
export class FreightShipmentController {
  constructor(private readonly svc: FreightShipmentService) {}

  @Allow(FREIGHT_VIEW, 'any') @Get('freight/shipments')
  list(@Query() q: ShipmentQuery, @CurrentUser() u: AuthUser) {
    return this.svc.list(u, q);
  }
  @Allow(FREIGHT_VIEW, 'any') @Get('freight/shipments/:id')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.detail(u, id);
  }
  @Allow(FREIGHT_VIEW, 'body:propertyId') @Perm('PC.FREIGHT') @Post('freight/shipments')
  create(@Body() dto: ShipmentDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(dto, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('PC.FREIGHT') @Put('freight/shipments/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ShipmentUpdateDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('PC.FREIGHT') @Get('freight/shipments/:id/candidates')
  candidates(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.candidates(u, id);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('PC.FREIGHT') @Post('freight/shipments/:id/orders')
  addOrder(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddOrderDto, @CurrentUser() u: AuthUser) {
    return this.svc.addOrder(id, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('PC.FREIGHT') @Put('freight/lines/:lineId')
  updateLine(@Param('lineId', ParseUUIDPipe) lineId: string, @Body() dto: LineUpdateDto, @CurrentUser() u: AuthUser) {
    return this.svc.updateLine(lineId, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('PC.FREIGHT') @Delete('freight/lines/:lineId')
  removeLine(@Param('lineId', ParseUUIDPipe) lineId: string, @CurrentUser() u: AuthUser) {
    return this.svc.removeLine(lineId, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('PC.FREIGHT') @Post('freight/shipments/:id/depart')
  depart(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DepartDto, @CurrentUser() u: AuthUser) {
    return this.svc.depart(id, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('PC.FREIGHT') @Post('freight/shipments/:id/eta')
  eta(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EtaDto, @CurrentUser() u: AuthUser) {
    return this.svc.reviseEta(id, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Post('freight/shipments/:id/arrive')
  arrive(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ArriveDto, @CurrentUser() u: AuthUser) {
    return this.svc.arrive(id, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('PC.FREIGHT') @Post('freight/shipments/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelShipmentDto, @CurrentUser() u: AuthUser) {
    return this.svc.cancel(id, dto, u);
  }
}
