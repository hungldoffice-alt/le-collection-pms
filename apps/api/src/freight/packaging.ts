import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Prisma } from '@lc/db';
import { addDays, allocateFreight, fromDbDate, PACKAGING_KINDS, packagingPosition, toDbDate, type IsoDate, type PackagingMoveKind } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { LedgerService } from '../accounting/ledger.service';
import { PrismaService } from '../prisma/prisma.service';
import { AP, BANK, big, DATE, DEPOSIT, FREIGHT_VIEW, MONEY, need, nextNo, OTHER_EXPENSE, packagingReturnDays, todayVN, type Db } from './common';

export class PackagingTypeDto {
  @Matches(/^[A-Z0-9_-]{2,30}$/, { message: 'Mã vỏ: chữ in hoa, số, gạch (2–30 ký tự)' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsIn(PACKAGING_KINDS) kind!: string;
  @IsUUID() supplierId!: string;
  @Matches(MONEY) depositPerUnit!: string;
}
export class PackagingTypeUpdateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @Matches(MONEY) depositPerUnit?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class PackagingReceiveDto {
  @IsUUID() typeId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) qty!: number;
  @IsOptional() @Matches(DATE) moveDate?: string;
  @IsOptional() @IsUUID() shipmentId?: string;
  @IsOptional() @IsString() @MaxLength(80) ref?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class PackagingReturnDto {
  @IsUUID() typeId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) qty!: number;
  @IsOptional() @Matches(DATE) dispatchedOn?: string;
  @IsOptional() @IsString() @MaxLength(120) carrierName?: string;
  @IsOptional() @IsString() @MaxLength(80) waybill?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class PackagingSettleDto {
  @Type(() => Number) @IsInt() @Min(0) @Max(100000) creditedQty!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(100000) rejectedQty!: number;
  @IsIn(['OFFSET', 'BANK']) kind!: 'OFFSET' | 'BANK';
  @IsOptional() @Matches(DATE) date?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class PackagingLossDto {
  @IsUUID() typeId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) qty!: number;
  @IsString() @MinLength(10) @MaxLength(300) reason!: string;
}

type MoveRow = { kind: string; qty: number; amount: bigint; moveDate: Date };
/** Giá trị ký quỹ còn trên vỏ đang giữ: nhận − gửi trả − mất (số tiền) */
const carrying = (moves: MoveRow[]) => moves.reduce((a, m) => a + (m.kind === 'RECEIVED' ? m.amount : m.kind === 'RETURN_SENT' || m.kind === 'LOST' ? -m.amount : 0n), 0n);
/** Ký quỹ đang ở TK 244 (gồm vỏ đang trên đường trả): nhận − hoàn − không nhận lại − mất */
const deposit244 = (moves: MoveRow[]) => moves.reduce((a, m) => a + (m.kind === 'RECEIVED' ? m.amount : m.kind === 'CREDITED' || m.kind === 'REJECTED' || m.kind === 'LOST' ? -m.amount : 0n), 0n);
const lite = (moves: MoveRow[]) => moves.map((m) => ({ kind: m.kind as PackagingMoveKind, qty: m.qty, moveDate: fromDbDate(m.moveDate) }));
/** Phần ký quỹ của `qty` vỏ trong số đang giữ (bình quân), lấy hết khi trả / mất toàn bộ */
const share = (carry: bigint, onHand: number, qty: number) => (qty >= onHand ? carry : (carry * BigInt(qty) + BigInt(onHand) / 2n) / BigInt(onHand));

/** Số loại vỏ cơ sở giữ quá PACKAGING_RETURN_DAYS ngày chưa gửi trả (chuông việc cần làm) */
export async function packagingOverdueCount(db: Db, propertyId: string, today: IsoDate = todayVN()) {
  const moves = await db.packagingMove.findMany({ where: { propertyId }, select: { typeId: true, kind: true, qty: true, amount: true, moveDate: true } });
  const cutoff = addDays(today, -packagingReturnDays());
  let n = 0;
  for (const [, ms] of groupMoves(moves)) {
    const pos = packagingPosition(lite(ms));
    if (pos.onHand > 0 && pos.oldestHeld && pos.oldestHeld < cutoff) n++;
  }
  return n;
}
function groupMoves<T extends { typeId: string }>(rows: T[]) {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(r.typeId, [...(m.get(r.typeId) ?? []), r]);
  return m;
}

/**
 * Phase 176: vỏ bao bì ký quỹ của nhà cung cấp đất liền (pallet, phuy hoá chất, két bia / nước ngọt, bình gas). Nhận kèm hàng:
 * Nợ 244 / Có 331; gửi trả về đất liền; nhà cung cấp hoàn ký quỹ (Nợ 331 hoặc 1121 / Có 244); vỏ không được nhận lại hoặc mất tại
 * cơ sở: Nợ 811 / Có 244. Khác sổ vỏ bình 20L (Phase 74/86): đó là vỏ của xưởng nước cho mượn ra ngoài.
 */
@Injectable()
export class PackagingService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: LedgerService, private readonly audit: AuditService) {}

  async types() {
    const rows = await this.prisma.packagingType.findMany({ orderBy: [{ isActive: 'desc' }, { code: 'asc' }], include: { supplier: { select: { name: true } } } });
    return rows.map((t) => ({ id: t.id, code: t.code, name: t.name, kind: t.kind, supplierId: t.supplierId, supplier: t.supplier.name, depositPerUnit: big(t.depositPerUnit), isActive: t.isActive }));
  }

  async createType(dto: PackagingTypeDto, u: AuthUser) {
    const sup = await this.prisma.supplier.findUnique({ where: { id: dto.supplierId }, select: { isActive: true } });
    if (!sup?.isActive) throw new BadRequestException('Nhà cung cấp không có hoặc đã ngừng');
    if (await this.prisma.packagingType.findUnique({ where: { code: dto.code } })) throw new ConflictException(`Mã vỏ ${dto.code} đã có`);
    const t = await this.prisma.$transaction(async (tx) => {
      const t = await tx.packagingType.create({ data: { code: dto.code, name: dto.name.trim(), kind: dto.kind, supplierId: dto.supplierId, depositPerUnit: BigInt(dto.depositPerUnit), createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'packaging.type_create', entity: 'packaging_type', entityId: t.id, after: { code: t.code, deposit: dto.depositPerUnit } });
      return t;
    });
    return (await this.types()).find((x) => x.id === t.id);
  }

  async updateType(id: string, dto: PackagingTypeUpdateDto, u: AuthUser) {
    const t = await this.prisma.packagingType.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không có loại vỏ');
    await this.prisma.$transaction(async (tx) => {
      await tx.packagingType.update({ where: { id }, data: { ...(dto.name ? { name: dto.name.trim() } : {}), ...(dto.depositPerUnit !== undefined ? { depositPerUnit: BigInt(dto.depositPerUnit) } : {}), ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) } });
      await this.audit.log(tx, { actor: u.username, action: 'packaging.type_update', entity: 'packaging_type', entityId: id, before: { deposit: t.depositPerUnit.toString(), isActive: t.isActive }, after: dto as unknown as Prisma.InputJsonValue });
    });
    return (await this.types()).find((x) => x.id === id);
  }

  /** Vị trí vỏ của cơ sở theo từng loại, chuyến gửi trả, các lần ghi gần đây */
  async position(propertyId: string, today: IsoDate = todayVN()) {
    const [types, moves, returns] = await Promise.all([
      this.prisma.packagingType.findMany({ include: { supplier: { select: { name: true } } }, orderBy: { code: 'asc' } }),
      this.prisma.packagingMove.findMany({ where: { propertyId }, orderBy: [{ moveDate: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.packagingReturn.findMany({ where: { propertyId }, include: { type: { select: { code: true, name: true } }, supplier: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    const cutoff = addDays(today, -packagingReturnDays());
    const byType = groupMoves(moves);
    const rows = types
      .filter((t) => t.isActive || byType.has(t.id))
      .map((t) => {
        const ms = byType.get(t.id) ?? [];
        const pos = packagingPosition(lite(ms));
        return {
          typeId: t.id, code: t.code, name: t.name, kind: t.kind, supplier: t.supplier.name, depositPerUnit: big(t.depositPerUnit), isActive: t.isActive,
          ...pos, overdue: pos.onHand > 0 && !!pos.oldestHeld && pos.oldestHeld < cutoff, carrying: big(carrying(ms)), deposit: big(deposit244(ms)),
        };
      });
    return {
      returnDays: packagingReturnDays(),
      types: rows,
      returns: returns.map((r) => ({
        id: r.id, returnNo: r.returnNo, type: `${r.type.code} ${r.type.name}`, supplier: r.supplier.name, qty: r.qty, carrierName: r.carrierName, waybill: r.waybill, dispatchedOn: fromDbDate(r.dispatchedOn),
        status: r.status, creditedQty: r.creditedQty, rejectedQty: r.rejectedQty, settleKind: r.settleKind, settledAt: r.settledAt?.toISOString() ?? null, note: r.note,
        amount: big(moves.find((m) => m.returnId === r.id && m.kind === 'RETURN_SENT')?.amount ?? 0n),
      })),
      moves: [...moves].reverse().slice(0, 50).map((m) => ({ id: m.id, typeId: m.typeId, kind: m.kind, qty: m.qty, amount: big(m.amount), moveDate: fromDbDate(m.moveDate), ref: m.ref, note: m.note, createdBy: m.createdBy })),
    };
  }

  private async dateFor(propertyId: string, d?: string) {
    const p = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } });
    const bd = fromDbDate(p.businessDate) as IsoDate;
    const date = (d ?? bd) as IsoDate;
    if (date > bd) throw new BadRequestException(`Ngày không sau ngày kinh doanh ${bd}`);
    if (date < addDays(bd, -31)) throw new BadRequestException('Ngày quá cũ (hơn 31 ngày trước ngày kinh doanh)');
    return date;
  }

  private async lockedMoves(tx: Prisma.TransactionClient, propertyId: string, typeId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'packaging:' + propertyId + ':' + typeId}))`;
    return tx.packagingMove.findMany({ where: { propertyId, typeId }, select: { kind: true, qty: true, amount: true, moveDate: true } });
  }

  async receive(propertyId: string, dto: PackagingReceiveDto, u: AuthUser) {
    need(u, 'IV.PACKAGING', propertyId);
    const t = await this.prisma.packagingType.findUnique({ where: { id: dto.typeId }, include: { supplier: { select: { name: true } } } });
    if (!t?.isActive) throw new BadRequestException('Loại vỏ không có hoặc đã ngừng');
    if (dto.shipmentId && !(await this.prisma.freightShipmentLine.findFirst({ where: { shipmentId: dto.shipmentId, propertyId }, select: { id: true } }))) throw new BadRequestException('Lô hàng không có hàng của cơ sở này');
    const date = await this.dateFor(propertyId, dto.moveDate);
    const amount = t.depositPerUnit * BigInt(dto.qty);
    await this.prisma.$transaction(async (tx) => {
      await this.lockedMoves(tx, propertyId, t.id);
      let glEntryId: string | null = null;
      if (amount > 0n) {
        const desc = `Ký quỹ ${dto.qty} ${t.name} – ${t.supplier.name}${dto.ref ? ` (${dto.ref})` : ''}`;
        const e = await this.ledger.postTx(tx, {
          voucherType: 'TH', postingDate: date, propertyId, description: desc, counterparty: t.supplier.name, source: 'PACKAGING', actor: u.username,
          lines: [{ account: DEPOSIT, debit: amount, description: desc }, { account: AP, credit: amount, description: desc, partnerType: 'SUPPLIER', partnerId: t.supplierId }],
        });
        glEntryId = e.id;
      }
      const m = await tx.packagingMove.create({ data: { typeId: t.id, propertyId, kind: 'RECEIVED', qty: dto.qty, amount, moveDate: toDbDate(date), shipmentId: dto.shipmentId ?? null, ref: dto.ref?.trim() || null, note: dto.note?.trim() || null, glEntryId, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'packaging.receive', entity: 'packaging_move', entityId: m.id, after: { type: t.code, qty: dto.qty, amount: amount.toString() } });
    });
    return this.position(propertyId);
  }

  async dispatchReturn(propertyId: string, dto: PackagingReturnDto, u: AuthUser) {
    need(u, 'IV.PACKAGING', propertyId);
    const t = await this.prisma.packagingType.findUnique({ where: { id: dto.typeId } });
    if (!t) throw new BadRequestException('Không có loại vỏ');
    const date = await this.dateFor(propertyId, dto.dispatchedOn);
    return this.prisma.$transaction(async (tx) => {
      const ms = await this.lockedMoves(tx, propertyId, t.id);
      const pos = packagingPosition(lite(ms));
      if (dto.qty > pos.onHand) throw new ConflictException({ statusCode: 409, code: 'PACKAGING_NOT_ENOUGH', message: `Cơ sở chỉ đang giữ ${pos.onHand} vỏ ${t.name}` });
      const amount = share(carrying(ms), pos.onHand, dto.qty);
      const returnNo = await nextNo(tx, 'TV', date);
      const r = await tx.packagingReturn.create({ data: { returnNo, propertyId, typeId: t.id, supplierId: t.supplierId, qty: dto.qty, carrierName: dto.carrierName?.trim() || null, waybill: dto.waybill?.trim() || null, dispatchedOn: toDbDate(date), note: dto.note?.trim() || null, createdBy: u.username } });
      await tx.packagingMove.create({ data: { typeId: t.id, propertyId, kind: 'RETURN_SENT', qty: dto.qty, amount, moveDate: toDbDate(date), returnId: r.id, ref: returnNo, note: dto.note?.trim() || null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'packaging.return', entity: 'packaging_return', entityId: r.id, after: { returnNo, type: t.code, qty: dto.qty, amount: amount.toString() } });
      return { id: r.id, returnNo, qty: dto.qty, amount: big(amount) };
    });
  }

  /** Nhà cung cấp xác nhận số vỏ nhận lại: hoàn ký quỹ (trừ công nợ hoặc chuyển khoản), vỏ không nhận lại ghi chi phí */
  async settleReturn(id: string, dto: PackagingSettleDto, u: AuthUser) {
    const r0 = await this.prisma.packagingReturn.findUnique({ where: { id } });
    if (!r0) throw new NotFoundException('Không có chuyến gửi trả');
    need(u, 'IV.PACKAGING.SETTLE', r0.propertyId);
    if (dto.creditedQty + dto.rejectedQty !== r0.qty) throw new BadRequestException(`Số được hoàn + không nhận lại phải bằng ${r0.qty} vỏ đã gửi`);
    const date = await this.dateFor(r0.propertyId, dto.date);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM packaging_returns WHERE id = ${id}::uuid FOR UPDATE`;
      const r = await tx.packagingReturn.findUniqueOrThrow({ where: { id }, include: { type: true, supplier: { select: { name: true } }, moves: true } });
      if (r.status !== 'DISPATCHED') throw new ConflictException({ statusCode: 409, code: 'PACKAGING_LOCKED', message: 'Chuyến gửi trả đã được hoàn ký quỹ' });
      await this.lockedMoves(tx, r.propertyId, r.typeId);
      const sent = r.moves.find((m) => m.kind === 'RETURN_SENT')?.amount ?? 0n;
      const [credited, rejected] = allocateFreight(sent, [BigInt(dto.creditedQty), BigInt(dto.rejectedQty)]);
      if (dto.kind === 'OFFSET' && credited > 0n) {
        const owe = await tx.glLine.aggregate({ where: { accountCode: { startsWith: AP }, partnerType: 'SUPPLIER', partnerId: r.supplierId }, _sum: { debit: true, credit: true } });
        const bal = (owe._sum.credit ?? 0n) - (owe._sum.debit ?? 0n);
        if (bal < credited) throw new ConflictException({ statusCode: 409, code: 'PACKAGING_OFFSET_EXCEEDS_PAYABLE', message: `Công ty chỉ còn nợ ${r.supplier.name} ${bal < 0n ? 0 : bal} đồng: ghi nhà cung cấp chuyển khoản hoàn ký quỹ` });
      }
      const desc = `${r.returnNo} hoàn ký quỹ ${dto.creditedQty}/${r.qty} ${r.type.name} – ${r.supplier.name}`;
      const lines = [
        ...(credited > 0n ? [dto.kind === 'OFFSET' ? { account: AP, debit: credited, description: desc, partnerType: 'SUPPLIER', partnerId: r.supplierId } : { account: BANK, debit: credited, description: desc }] : []),
        ...(rejected > 0n ? [{ account: OTHER_EXPENSE, debit: rejected, description: `${r.returnNo} ${dto.rejectedQty} vỏ nhà cung cấp không nhận lại` }] : []),
        ...(credited + rejected > 0n ? [{ account: DEPOSIT, credit: credited + rejected, description: desc }] : []),
      ];
      const e = credited + rejected > 0n ? await this.ledger.postTx(tx, { voucherType: dto.kind === 'BANK' && credited > 0n ? 'BC' : 'TH', postingDate: date, propertyId: r.propertyId, description: desc, counterparty: r.supplier.name, source: 'PACKAGING', sourceRef: `PKG:SETTLE:${id}`, actor: u.username, lines }) : null;
      if (dto.creditedQty > 0) await tx.packagingMove.create({ data: { typeId: r.typeId, propertyId: r.propertyId, kind: 'CREDITED', qty: dto.creditedQty, amount: credited, moveDate: toDbDate(date), returnId: id, ref: r.returnNo, glEntryId: e?.id ?? null, note: dto.note?.trim() || null, createdBy: u.username } });
      if (dto.rejectedQty > 0) await tx.packagingMove.create({ data: { typeId: r.typeId, propertyId: r.propertyId, kind: 'REJECTED', qty: dto.rejectedQty, amount: rejected, moveDate: toDbDate(date), returnId: id, ref: r.returnNo, glEntryId: e?.id ?? null, note: dto.note?.trim() || null, createdBy: u.username } });
      await tx.packagingReturn.update({ where: { id }, data: { status: 'SETTLED', creditedQty: dto.creditedQty, rejectedQty: dto.rejectedQty, settleKind: dto.kind, settledAt: new Date(), settledBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'packaging.settle', entity: 'packaging_return', entityId: id, after: { returnNo: r.returnNo, credited: dto.creditedQty, rejected: dto.rejectedQty, kind: dto.kind, amount: (credited + rejected).toString() } });
    });
    return this.position(r0.propertyId);
  }

  async loss(propertyId: string, dto: PackagingLossDto, u: AuthUser) {
    need(u, 'IV.PACKAGING.SETTLE', propertyId);
    const t = await this.prisma.packagingType.findUnique({ where: { id: dto.typeId }, include: { supplier: { select: { name: true } } } });
    if (!t) throw new BadRequestException('Không có loại vỏ');
    const p = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } });
    const date = fromDbDate(p.businessDate) as IsoDate;
    await this.prisma.$transaction(async (tx) => {
      const ms = await this.lockedMoves(tx, propertyId, t.id);
      const pos = packagingPosition(lite(ms));
      if (dto.qty > pos.onHand) throw new ConflictException({ statusCode: 409, code: 'PACKAGING_NOT_ENOUGH', message: `Cơ sở chỉ đang giữ ${pos.onHand} vỏ ${t.name}` });
      const amount = share(carrying(ms), pos.onHand, dto.qty);
      const desc = `Mất, hỏng ${dto.qty} ${t.name} (ký quỹ ${t.supplier.name}): ${dto.reason.trim()}`;
      const e = amount > 0n ? await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: date, propertyId, description: desc, counterparty: t.supplier.name, source: 'PACKAGING', actor: u.username, lines: [{ account: OTHER_EXPENSE, debit: amount, description: desc }, { account: DEPOSIT, credit: amount, description: desc }] }) : null;
      const m = await tx.packagingMove.create({ data: { typeId: t.id, propertyId, kind: 'LOST', qty: dto.qty, amount, moveDate: toDbDate(date), note: dto.reason.trim(), glEntryId: e?.id ?? null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'packaging.loss', entity: 'packaging_move', entityId: m.id, after: { type: t.code, qty: dto.qty, amount: amount.toString(), reason: dto.reason.trim() }, sensitive: true });
    });
    return this.position(propertyId);
  }
}

@Controller()
export class PackagingController {
  constructor(private readonly svc: PackagingService) {}

  @Allow(FREIGHT_VIEW, 'any') @Get('freight/packaging/types')
  types() {
    return this.svc.types();
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('IV.PACKAGING') @Post('freight/packaging/types')
  createType(@Body() dto: PackagingTypeDto, @CurrentUser() u: AuthUser) {
    return this.svc.createType(dto, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('IV.PACKAGING') @Put('freight/packaging/types/:id')
  updateType(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PackagingTypeUpdateDto, @CurrentUser() u: AuthUser) {
    return this.svc.updateType(id, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'param:propertyId') @Get('properties/:propertyId/packaging')
  position(@Param('propertyId') pid: string) {
    return this.svc.position(pid);
  }
  @Allow(FREIGHT_VIEW, 'param:propertyId') @Perm('IV.PACKAGING') @Post('properties/:propertyId/packaging/receive')
  receive(@Param('propertyId') pid: string, @Body() dto: PackagingReceiveDto, @CurrentUser() u: AuthUser) {
    return this.svc.receive(pid, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'param:propertyId') @Perm('IV.PACKAGING') @Post('properties/:propertyId/packaging/returns')
  dispatch(@Param('propertyId') pid: string, @Body() dto: PackagingReturnDto, @CurrentUser() u: AuthUser) {
    return this.svc.dispatchReturn(pid, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('IV.PACKAGING.SETTLE') @Post('freight/packaging/returns/:id/settle')
  settle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PackagingSettleDto, @CurrentUser() u: AuthUser) {
    return this.svc.settleReturn(id, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'param:propertyId') @Perm('IV.PACKAGING.SETTLE') @Post('properties/:propertyId/packaging/loss')
  loss(@Param('propertyId') pid: string, @Body() dto: PackagingLossDto, @CurrentUser() u: AuthUser) {
    return this.svc.loss(pid, dto, u);
  }
}
