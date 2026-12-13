import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { MediaCategory, MediaStatus, Prisma } from '@lc/db';
import {
  addDays, CLAIM_SETTLE_KINDS, claimOutstanding, defaultLiable, fromDbDate, LIABLE_PARTIES, splitByQty, toDbDate,
  type ClaimSettleKind, type IsoDate, type LiableParty, type VarianceKind,
} from '@lc/shared';
import { can, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { LedgerService } from '../accounting/ledger.service';
import { InventoryService } from '../inventory/inventory.service';
import { MediaService } from '../media/media.service';
import { uploadInterceptor } from '../media/media.controller';
import { PrismaService } from '../prisma/prisma.service';
import { AP, BANK, big, CASH, CLAIM_AR, DATE, FREIGHT_VIEW, GIT, need, nextNo, OTHER_EXPENSE, QTY, type Db } from './common';
import { groupBy } from './shipments';

const D = Prisma.Decimal;

class UnloadLine {
  @IsUUID() lineId!: string;
  @Matches(QTY) goodQty!: string;
  @Matches(QTY) shortQty!: string;
  @Matches(QTY) damagedQty!: string;
  @IsOptional() @IsIn(LIABLE_PARTIES) shortLiable?: LiableParty;
  @IsOptional() @IsIn(LIABLE_PARTIES) damagedLiable?: LiableParty;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('all', { each: true }) photoIds?: string[];
  @IsOptional() @IsString() @MaxLength(60) lotNo?: string;
  @IsOptional() @IsDateString() expiryDate?: string;
}
class UnloadInvoice {
  @IsUUID() orderId!: string;
  @IsString() @MinLength(1) @MaxLength(20) invoiceSerial!: string;
  @Matches(/^\d{1,12}$/) invoiceNo!: string;
  @Matches(DATE) invoiceDate!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1000) vatRateBp?: number;
  @IsOptional() @Matches(/^\d{1,15}$/) vat?: string;
}
export class UnloadDto {
  @IsString() @MinLength(2) @MaxLength(40) propertyId!: string;
  @IsOptional() @Matches(DATE) docDate?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => UnloadLine) lines!: UnloadLine[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => UnloadInvoice) invoices?: UnloadInvoice[];
}
export class SettleDto {
  @IsIn(CLAIM_SETTLE_KINDS) kind!: ClaimSettleKind;
  @Matches(/^\d{1,15}$/) amount!: string;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
  @IsOptional() @Matches(DATE) date?: string;
}
export class ClaimQuery {
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string;
  @IsOptional() @IsIn(['open', 'all']) view?: 'open' | 'all';
}

type Variance = { lineId: string; kind: VarianceKind; qty: Prisma.Decimal; value: bigint; liable: LiableParty; partnerId: string; note: string; photoIds: string[] };

/** Công nợ 331 còn phải trả một nhà cung cấp (số dư Có) */
async function payableBalance(db: Db, supplierId: string): Promise<bigint> {
  const r = await db.glLine.aggregate({ where: { accountCode: { startsWith: AP }, partnerType: 'SUPPLIER', partnerId: supplierId }, _sum: { debit: true, credit: true } });
  return (r._sum.credit ?? 0n) - (r._sum.debit ?? 0n);
}

/** Số phiếu đòi tiền chưa tất toán của cơ sở (chuông việc cần làm) */
export const openClaimCount = (db: Db, propertyId: string) => db.freightClaim.count({ where: { propertyId, status: 'OPEN' } });

/**
 * Phase 175: dỡ hàng của lô ra đảo. Mỗi dòng đếm một lần: đủ + thiếu + hỏng = số xếp. Phần đủ nhập kho theo đơn giá đơn mua cộng cước
 * phân bổ (Có 151); phần thiếu / hỏng thành phiếu đòi tiền (giấy báo nợ) nhà xe hoặc nhà cung cấp: Nợ 1388 / Có 151, không vào kho.
 */
@Injectable()
export class FreightClaimService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly inv: InventoryService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
  ) {}

  async uploadPhoto(pid: string, file: { buffer: Buffer; originalname?: string } | undefined, u: AuthUser) {
    need(u, 'PC.RECEIVE', pid);
    const m = await this.media.store(pid, file, { category: 'FREIGHT', title: `Ảnh dỡ hàng ${new Date().toISOString().slice(0, 10)}`, status: MediaStatus.APPROVED }, u);
    return { photoId: m.id };
  }

  async unload(shipmentId: string, dto: UnloadDto, u: AuthUser) {
    need(u, 'PC.RECEIVE', dto.propertyId);
    const pid = dto.propertyId;
    const ids = dto.lines.map((l) => l.lineId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Mỗi dòng hàng chỉ dỡ một lần');
    const p = await this.prisma.property.findUniqueOrThrow({ where: { id: pid }, select: { businessDate: true } });
    const bd = fromDbDate(p.businessDate) as IsoDate;
    const docDate = (dto.docDate ?? bd) as IsoDate;
    if (docDate > bd) throw new BadRequestException(`Ngày dỡ hàng không sau ngày kinh doanh ${bd}`);
    // Ảnh hàng hỏng phải là ảnh dỡ hàng của chính cơ sở, chưa dùng cho dòng khác
    const photoIds = [...new Set(dto.lines.flatMap((l) => l.photoIds ?? []))];
    if (photoIds.length) {
      const ok = await this.prisma.mediaAsset.count({ where: { id: { in: photoIds }, propertyId: pid, category: MediaCategory.FREIGHT } });
      if (ok !== photoIds.length) throw new BadRequestException('Có ảnh không phải ảnh dỡ hàng của cơ sở này (chụp lại ở bước dỡ hàng)');
      const used = await this.prisma.freightClaimLine.findFirst({ where: { photoIds: { hasSome: photoIds } }, select: { id: true } });
      if (used) throw new ConflictException('Có ảnh đã dùng cho phiếu đòi tiền khác');
    }
    const result = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM freight_shipments WHERE id = ${shipmentId}::uuid FOR UPDATE`;
        const s = await tx.freightShipment.findUnique({ where: { id: shipmentId } });
        if (!s) throw new NotFoundException('Không có lô hàng');
        if (s.status !== 'DEPARTED' && s.status !== 'ARRIVED') throw new ConflictException({ statusCode: 409, code: 'FREIGHT_NOT_IN_TRANSIT', message: 'Chỉ dỡ hàng của lô đang đi đường hoặc đã cập cảng' });
        const lines = await tx.freightShipmentLine.findMany({ where: { id: { in: ids }, shipmentId }, include: { order: { include: { supplier: { select: { id: true, name: true } } } }, item: { select: { code: true, name: true } } } });
        if (lines.length !== ids.length) throw new BadRequestException('Có dòng không thuộc lô hàng này');
        const variances: Variance[] = [];
        const plan = new Map<string, { good: Prisma.Decimal; short: Prisma.Decimal; damaged: Prisma.Decimal; goodGoods: bigint; goodFreight: bigint; claimed: bigint }>();
        for (const r of dto.lines) {
          const l = lines.find((x) => x.id === r.lineId)!;
          const label = `${l.item.code} ${l.item.name}`;
          if (l.propertyId !== pid) throw new BadRequestException(`${label}: dòng hàng của cơ sở khác`);
          if (l.unloadedAt) throw new ConflictException({ statusCode: 409, code: 'FREIGHT_LINE_UNLOADED', message: `${label}: dòng đã dỡ` });
          const good = new D(r.goodQty);
          const short = new D(r.shortQty);
          const damaged = new D(r.damagedQty);
          if (!good.add(short).add(damaged).eq(l.loadedQty)) throw new BadRequestException(`${label}: đủ + thiếu + hỏng phải bằng số xếp ${l.loadedQty.toString()}`);
          const note = r.note?.trim() ?? '';
          if ((short.gt(0) || damaged.gt(0)) && note.length < 5) throw new BadRequestException(`${label}: hàng thiếu / hỏng cần ghi mô tả (ít nhất 5 ký tự)`);
          if (damaged.gt(0) && !(r.photoIds?.length)) throw new BadRequestException(`${label}: hàng hỏng, ướt cần ít nhất một ảnh`);
          // Phần đủ: đúng giá trị phiếu nhập tính (số × đơn giá, làm tròn); phần còn lại của giá trị hàng chia cho thiếu / hỏng
          const goodGoods = BigInt(good.mul(l.unitPrice.toString()).toFixed(0, D.ROUND_HALF_UP));
          const rest = l.goodsValue - goodGoods;
          if (rest < 0n) throw new ConflictException('Giá trị hàng của dòng không khớp, liên hệ kế toán');
          const [restShort, restDamaged] = short.add(damaged).gt(0) ? splitByQty(rest, [short.toString(), damaged.toString()]) : [rest, 0n];
          const [fGood, fShort, fDamaged] = splitByQty(l.freightAlloc, [good.toString(), short.toString(), damaged.toString()]);
          const partner = (who: LiableParty) => (who === 'CARRIER' ? s.carrierId! : l.order.supplierId);
          if (short.gt(0)) {
            const who = r.shortLiable ?? defaultLiable('SHORT_SHIPPED');
            variances.push({ lineId: l.id, kind: 'SHORT_SHIPPED', qty: short, value: restShort + fShort, liable: who, partnerId: partner(who), note, photoIds: r.photoIds ?? [] });
          }
          if (damaged.gt(0)) {
            const who = r.damagedLiable ?? defaultLiable('TRANSIT_DAMAGED');
            variances.push({ lineId: l.id, kind: 'TRANSIT_DAMAGED', qty: damaged, value: restDamaged + fDamaged, liable: who, partnerId: partner(who), note, photoIds: r.photoIds ?? [] });
          }
          if (short.isZero() && damaged.isZero() && rest !== 0n) throw new ConflictException('Giá trị hàng của dòng không khớp, liên hệ kế toán');
          plan.set(l.id, { good, short, damaged, goodGoods, goodFreight: fGood, claimed: restShort + restDamaged + fShort + fDamaged });
        }
        // Nhập kho theo từng đơn mua (một phiếu nhập mỗi đơn), ghi Có 151 thay vì 331
        const docs: string[] = [];
        for (const [orderId, ls] of groupBy(lines, (l) => l.orderId)) {
          const o = ls[0].order;
          const accepted = ls.filter((l) => plan.get(l.id)!.good.gt(0));
          const invoice = dto.invoices?.find((i) => i.orderId === orderId);
          if (invoice && !accepted.length) throw new BadRequestException(`Đơn ${o.orderNo}: không có hàng đủ để ghi hoá đơn`);
          let docId: string | null = null;
          if (accepted.length) {
            for (const l of accepted) await tx.$queryRaw`SELECT id FROM purchase_order_lines WHERE id = ${l.poLineId}::uuid FOR UPDATE`;
            const req = new Map(dto.lines.map((r) => [r.lineId, r]));
            docId = await this.inv.postDocTx(
              tx,
              {
                type: 'RECEIPT', warehouseId: o.warehouseId, docDate, description: `Dỡ hàng lô ${s.code} – đơn ${o.orderNo} – ${o.supplier.name}`, payMethod: 'SUPPLIER', supplierId: o.supplierId,
                invoiceSerial: invoice?.invoiceSerial, invoiceNo: invoice?.invoiceNo, invoiceDate: invoice?.invoiceDate, vatRateBp: invoice ? (invoice.vatRateBp ?? o.vatRateBp ?? undefined) : undefined, vat: invoice ? invoice.vat : undefined,
                purchaseOrderId: orderId,
                lines: accepted.map((l) => ({ itemId: l.itemId, qty: plan.get(l.id)!.good.toString(), unitPrice: l.unitPrice.toString(), poLineId: l.poLineId, lotNo: req.get(l.id)?.lotNo, expiryDate: req.get(l.id)?.expiryDate })),
              },
              u,
              { transit: { goods: accepted.reduce((a, l) => a + plan.get(l.id)!.goodGoods, 0n), freight: new Map(accepted.map((l) => [l.poLineId, plan.get(l.id)!.goodFreight])) } },
            );
            docs.push(docId);
            for (const l of accepted) await tx.purchaseOrderLine.update({ where: { id: l.poLineId }, data: { receivedQty: { increment: plan.get(l.id)!.good } } });
            await this.inv.refreshOrderStatus(tx, orderId);
          }
          // Chấm điểm nhà cung cấp: chỉ tính phần thiếu / hỏng do nhà cung cấp
          const supRejected = variances.filter((v) => v.liable === 'SUPPLIER' && ls.some((l) => l.id === v.lineId)).reduce((a, v) => a.add(v.qty), new D(0));
          const expected = o.expectedDate ? fromDbDate(o.expectedDate) : null;
          await tx.poReceiptCheck.create({
            data: {
              orderId, supplierId: o.supplierId, propertyId: o.propertyId, stockDocId: docId, receivedOn: toDbDate(docDate), expectedDate: o.expectedDate, onTime: expected ? docDate <= expected : null,
              qtyAccepted: accepted.reduce((a, l) => a.add(plan.get(l.id)!.good), new D(0)), qtyRejected: supRejected, rejectNote: supRejected.gt(0) ? `Thiếu / hỏng khi dỡ lô ${s.code}` : null, createdBy: u.username,
            },
          });
          for (const l of ls) {
            const pl = plan.get(l.id)!;
            await tx.freightShipmentLine.update({
              where: { id: l.id },
              data: { unloadedAt: new Date(), unloadedBy: u.username, goodQty: pl.good, shortQty: pl.short, damagedQty: pl.damaged, receivedValue: pl.goodGoods + pl.goodFreight, claimedValue: pl.claimed, stockDocId: docId },
            });
          }
        }
        // Phiếu đòi tiền: một phiếu cho mỗi bên phải bồi thường
        const claims: string[] = [];
        for (const [partnerId, vs] of groupBy(variances, (v) => v.partnerId)) {
          const amount = vs.reduce((a, v) => a + v.value, 0n);
          if (amount <= 0n) continue;
          const sup = await tx.supplier.findUniqueOrThrow({ where: { id: partnerId }, select: { name: true } });
          const claimNo = await nextNo(tx, 'GBN', docDate);
          const desc = `${claimNo} đòi tiền hàng thiếu / hỏng lô ${s.code} – ${sup.name}`;
          const e = await this.ledger.postTx(tx, {
            voucherType: 'TH', postingDate: docDate, propertyId: pid, description: desc, counterparty: sup.name, source: 'FREIGHT', sourceRef: `FREIGHT:CLAIM:${shipmentId}:${partnerId}:${claimNo}`, actor: u.username,
            lines: [
              { account: CLAIM_AR, debit: amount, description: desc, partnerType: 'SUPPLIER', partnerId },
              { account: GIT, credit: amount, description: desc },
            ],
          });
          const c = await tx.freightClaim.create({
            data: {
              claimNo, shipmentId, propertyId: pid, partyType: vs[0].liable, supplierId: partnerId, amount, glEntryId: e.id, createdBy: u.username,
              lines: { create: vs.map((v) => ({ shipmentLineId: v.lineId, kind: v.kind, qty: v.qty, value: v.value, note: v.note, photoIds: v.photoIds })) },
            },
          });
          claims.push(c.claimNo);
          await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'freight.claim', entity: 'freight_claim', entityId: c.id, after: { claimNo, shipment: s.code, party: vs[0].liable, amount: amount.toString() } });
        }
        const left = await tx.freightShipmentLine.count({ where: { shipmentId, unloadedAt: null } });
        if (!left) await tx.freightShipment.update({ where: { id: shipmentId }, data: { status: 'CLOSED', closedAt: new Date(), ...(s.arrivedAt ? {} : { arrivedAt: new Date() }) } });
        await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'freight.unload', entity: 'freight_shipment', entityId: shipmentId, after: { code: s.code, lines: ids.length, docs: docs.length, claims } });
        return { docs, claims };
      },
      { timeout: 60_000 },
    );
    return result;
  }

  async list(u: AuthUser, q: ClaimQuery) {
    const rows = await this.prisma.freightClaim.findMany({
      where: { ...(q.view === 'all' ? {} : { status: 'OPEN' }), ...(q.propertyId ? { propertyId: q.propertyId } : {}) },
      include: { supplier: { select: { name: true } }, shipment: { select: { code: true } }, lines: { include: { shipmentLine: { select: { item: { select: { code: true, name: true, unit: true } }, order: { select: { orderNo: true } } } } } }, settlements: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    return rows.filter((c) => can(u, FREIGHT_VIEW, c.propertyId)).map((c) => ({
      id: c.id, claimNo: c.claimNo, shipmentId: c.shipmentId, shipment: c.shipment.code, propertyId: c.propertyId, partyType: c.partyType, supplierId: c.supplierId, supplier: c.supplier.name,
      amount: big(c.amount), settled: big(c.settled), outstanding: big(c.amount - c.settled), status: c.status, createdAt: c.createdAt.toISOString(), createdBy: c.createdBy, closedAt: c.closedAt?.toISOString() ?? null,
      lines: c.lines.map((l) => ({ kind: l.kind, qty: l.qty.toString(), value: big(l.value), note: l.note, photoIds: l.photoIds, item: `${l.shipmentLine.item.code} ${l.shipmentLine.item.name}`, unit: l.shipmentLine.item.unit, orderNo: l.shipmentLine.order.orderNo })),
      settlements: c.settlements.map((x) => ({ kind: x.kind, amount: big(x.amount), reason: x.reason, createdBy: x.createdBy, createdAt: x.createdAt.toISOString() })),
    }));
  }

  /** Tất toán: trừ vào tiền phải trả (Nợ 331), thu tiền (Nợ 1111 / 1121), xoá (Nợ 811, lý do ≥ 10 ký tự). Có 1388. */
  async settle(id: string, dto: SettleDto, u: AuthUser) {
    const c0 = await this.prisma.freightClaim.findUnique({ where: { id } });
    if (!c0) throw new NotFoundException('Không có phiếu đòi tiền');
    need(u, 'PC.FREIGHT.CLAIM', c0.propertyId);
    const amount = BigInt(dto.amount);
    if (amount <= 0n) throw new BadRequestException('Số tiền phải lớn hơn 0');
    const reason = dto.reason?.trim() ?? '';
    if (dto.kind === 'WRITE_OFF' && reason.length < 10) throw new BadRequestException('Xoá phiếu đòi tiền (công ty chịu) cần ghi lý do ít nhất 10 ký tự');
    const p = await this.prisma.property.findUniqueOrThrow({ where: { id: c0.propertyId }, select: { businessDate: true } });
    const bd = fromDbDate(p.businessDate) as IsoDate;
    const date = (dto.date ?? bd) as IsoDate;
    if (date > bd) throw new BadRequestException(`Ngày tất toán không sau ngày kinh doanh ${bd}`);
    if (date < addDays(bd, -31)) throw new BadRequestException('Ngày tất toán quá cũ');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM freight_claims WHERE id = ${id}::uuid FOR UPDATE`;
      const c = await tx.freightClaim.findUniqueOrThrow({ where: { id }, include: { settlements: true, supplier: { select: { name: true } } } });
      if (c.status !== 'OPEN') throw new ConflictException({ statusCode: 409, code: 'CLAIM_LOCKED', message: 'Phiếu đòi tiền đã tất toán' });
      const out = claimOutstanding(c.amount, c.settlements);
      if (amount > out) throw new BadRequestException(`Vượt số còn phải thu (${out.toString()})`);
      if (dto.kind === 'OFFSET') {
        const owe = await payableBalance(tx, c.supplierId);
        if (owe < amount) throw new ConflictException({ statusCode: 409, code: 'CLAIM_OFFSET_EXCEEDS_PAYABLE', message: `Công ty chỉ còn nợ ${c.supplier.name} ${owe < 0n ? 0 : owe} đồng, không trừ được ${amount}` });
      }
      const desc = `${c.claimNo} ${dto.kind === 'WRITE_OFF' ? `xoá, công ty chịu: ${reason}` : `tất toán – ${c.supplier.name}`}`;
      const debit = dto.kind === 'OFFSET' ? { account: AP, partnerType: 'SUPPLIER', partnerId: c.supplierId } : dto.kind === 'CASH' ? { account: CASH } : dto.kind === 'BANK' ? { account: BANK } : { account: OTHER_EXPENSE };
      const e = await this.ledger.postTx(tx, {
        voucherType: dto.kind === 'CASH' ? 'PT' : dto.kind === 'BANK' ? 'BC' : 'TH', postingDate: date, propertyId: c.propertyId, description: desc, counterparty: c.supplier.name, source: 'FREIGHT', actor: u.username,
        lines: [
          { ...debit, debit: amount, description: desc },
          { account: CLAIM_AR, credit: amount, description: desc, partnerType: 'SUPPLIER', partnerId: c.supplierId },
        ],
      });
      await tx.freightClaimSettlement.create({ data: { claimId: id, kind: dto.kind, amount, reason: reason || null, glEntryId: e.id, createdBy: u.username } });
      const settled = c.settled + amount;
      await tx.freightClaim.update({ where: { id }, data: { settled, ...(settled === c.amount ? { status: 'CLOSED', closedAt: new Date() } : {}) } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'freight.claim_settle', entity: 'freight_claim', entityId: id, after: { claimNo: c.claimNo, kind: dto.kind, amount: amount.toString(), reason: reason || null }, sensitive: dto.kind === 'WRITE_OFF' });
    });
    return (await this.list(u, { view: 'all', propertyId: c0.propertyId })).find((c) => c.id === id);
  }
}

@Controller()
export class FreightClaimController {
  constructor(private readonly svc: FreightClaimService) {}

  @Allow(FREIGHT_VIEW, 'param:propertyId') @Perm('PC.RECEIVE') @Post('properties/:propertyId/freight/photo')
  @UseInterceptors(uploadInterceptor())
  photo(@Param('propertyId') pid: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.uploadPhoto(pid, file, u);
  }
  @Allow(FREIGHT_VIEW, 'body:propertyId') @Perm('PC.RECEIVE') @Post('freight/shipments/:id/unload')
  unload(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UnloadDto, @CurrentUser() u: AuthUser) {
    return this.svc.unload(id, dto, u);
  }
  @Allow(FREIGHT_VIEW, 'any') @Get('freight/claims')
  list(@Query() q: ClaimQuery, @CurrentUser() u: AuthUser) {
    return this.svc.list(u, q);
  }
  @Allow(FREIGHT_VIEW, 'any') @Perm('PC.FREIGHT.CLAIM') @Post('freight/claims/:id/settle')
  settle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SettleDto, @CurrentUser() u: AuthUser) {
    return this.svc.settle(id, dto, u);
  }
}
