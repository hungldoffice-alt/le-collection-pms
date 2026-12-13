import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, Logger, NotFoundException, Optional, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { Prisma, PropertyStatus, Role } from '@lc/db';
import { fromDbDate, nearExpiryQty, excessQty, proposeTransfers, REBALANCE_REASON_LABEL, REBALANCE_REASONS, toDbDate, TRANSFER_PROPOSAL_STATUS_LABEL, type Donor, type IsoDate, type RebalanceReason, type TransferProposalStatus } from '@lc/shared';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { ReorderService } from '../planning/reorder.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { InventoryService } from './inventory.service';

const D = Prisma.Decimal;
const STORE_ROLES: Role[] = [Role.STOREKEEPER, Role.ACCOUNTANT, Role.MANAGER];
const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) && v >= 0 ? v : d;
};
export const rebalanceCfg = () => ({
  factor: envNum('REBALANCE_EXCESS_FACTOR', 1.5),
  nearExpiryDays: Math.floor(envNum('REBALANCE_NEAR_EXPIRY_DAYS', 45)),
  guard: (process.env.REBALANCE_GUARD ?? 'on').toLowerCase() !== 'off',
});
const dayDiff = (a: IsoDate, b: IsoDate) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);

export class TransferProposalDto {
  @IsString() toPropertyId!: string;
  @IsUUID() toWarehouseId!: string;
  @IsUUID() fromWarehouseId!: string;
  @IsUUID() itemId!: string;
  @Matches(/^\d{1,12}(\.\d{1,4})?$/) qty!: string;
  @IsIn(REBALANCE_REASONS) reason!: RebalanceReason;
}
export class TransferDeclineDto {
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}
export class RebalanceQuery {
  @IsOptional() @IsIn(['PROPOSED', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'ALL']) status?: string;
}

export interface ClusterDonor extends Donor {
  propertyName: string;
  warehouseName: string;
  onHand: number;
  reorderPoint: number;
}

/**
 * Phase 139: xem hàng các cơ sở cùng cụm trước khi mua ngoài.
 * - Gợi ý điều chuyển cho các mặt hàng dưới điểm đặt hàng; đề xuất → cơ sở cho xác nhận → phiếu chuyển kho (CK) lập ngay.
 * - Lập yêu cầu mua (PR) mà cụm còn hàng chuyển được: 409 TRANSFER_AVAILABLE, trừ khi ghi lý do mua ngoài (lưu trên PR).
 */
@Injectable()
export class RebalanceService {
  private readonly log = new Logger('Rebalance');
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly reorder: ReorderService,
    private readonly inv: InventoryService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  /** Cơ sở cùng cụm (properties.cluster), trừ chính nó và cơ sở đã đóng. Chưa khai cụm thì không có cơ sở nào. */
  async sisters(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { cluster: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    if (!p.cluster) return { cluster: null, properties: [] as { id: string; name: string; businessDate: Date }[] };
    const properties = await this.prisma.property.findMany({ where: { cluster: p.cluster, id: { not: propertyId }, status: { not: PropertyStatus.CLOSED } }, select: { id: true, name: true, businessDate: true }, orderBy: { id: 'asc' } });
    return { cluster: p.cluster, properties };
  }

  /** Phần mỗi cơ sở cùng cụm cho được với từng mặt hàng (theo kho có nhiều hàng nhất của cơ sở đó) */
  async donorsFor(propertyId: string, itemIds: string[]): Promise<Map<string, ClusterDonor[]>> {
    const cfg = rebalanceCfg();
    const out = new Map<string, ClusterDonor[]>(itemIds.map((i) => [i, []]));
    if (!itemIds.length) return out;
    const { properties } = await this.sisters(propertyId);
    for (const s of properties) {
      const bd = fromDbDate(s.businessDate);
      const rep = await this.reorder.report(s.id).catch(() => null);
      if (!rep) continue;
      const stats = new Map(rep.items.map((i) => [i.item.id, i]));
      const bals = await this.prisma.stockBalance.findMany({ where: { itemId: { in: itemIds }, qty: { gt: 0 }, warehouse: { propertyId: s.id, isActive: true } }, include: { warehouse: { select: { id: true, name: true } } }, orderBy: { qty: 'desc' } });
      for (const itemId of itemIds) {
        const st = stats.get(itemId);
        const wh = bals.find((b) => b.itemId === itemId);
        if (!st || !wh) continue;
        const whQty = Number(wh.qty);
        const lots = await this.prisma.stockLot.findMany({ where: { warehouseId: wh.warehouseId, itemId, remainingQty: { gt: 0 }, expiryDate: { not: null } }, select: { remainingQty: true, expiryDate: true }, orderBy: { expiryDate: 'asc' } });
        const lotLikes = lots.map((l) => ({ remaining: Number(l.remainingQty), daysToExpiry: dayDiff(bd, fromDbDate(l.expiryDate!)) }));
        const excess = Math.min(excessQty(st.onHand, st.reorderPoint, cfg.factor), whQty);
        const near = Math.min(nearExpiryQty(lotLikes, st.avgDailyIssue, cfg.nearExpiryDays), whQty);
        if (excess <= 0 && near <= 0) continue;
        const firstNear = lots.find((l) => { const d = dayDiff(bd, fromDbDate(l.expiryDate!)); return d > 0 && d <= cfg.nearExpiryDays; });
        out.get(itemId)!.push({ propertyId: s.id, propertyName: s.name, warehouseId: wh.warehouseId, warehouseName: wh.warehouse.name, excess, nearExpiry: near, earliestExpiry: firstNear ? fromDbDate(firstNear.expiryDate!) : null, onHand: st.onHand, reorderPoint: st.reorderPoint });
      }
    }
    return out;
  }

  /** Mặt hàng dưới điểm đặt hàng ở cơ sở và phần các cơ sở cùng cụm chuyển được */
  async suggestions(propertyId: string) {
    const cfg = rebalanceCfg();
    const { cluster, properties } = await this.sisters(propertyId);
    const rep = await this.reorder.report(propertyId, undefined, true);
    const below = rep.items.filter((i) => i.suggestedQty > 0);
    const donors = await this.donorsFor(propertyId, below.map((i) => i.item.id));
    const open = await this.prisma.stockTransferProposal.findMany({ where: { toPropertyId: propertyId, status: 'PROPOSED' }, select: { itemId: true, qty: true } });
    const pending = new Map<string, number>();
    for (const o of open) pending.set(o.itemId, (pending.get(o.itemId) ?? 0) + Number(o.qty));
    const warehouses = await this.prisma.warehouse.findMany({ where: { propertyId, isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    return {
      cluster,
      sisters: properties.map((p) => ({ id: p.id, name: p.name })),
      config: cfg,
      warehouses,
      items: below.map((i) => {
        const need = Math.max(0, i.suggestedQty - (pending.get(i.item.id) ?? 0));
        const ds = donors.get(i.item.id) ?? [];
        const props = proposeTransfers(need, ds).map((p) => ({ ...p, reasonLabel: REBALANCE_REASON_LABEL[p.reason], donor: ds.find((d) => d.warehouseId === p.fromWarehouseId) }));
        return { item: i.item, onHand: i.onHand, reorderPoint: i.reorderPoint, suggestedQty: i.suggestedQty, pendingTransfer: pending.get(i.item.id) ?? 0, need, proposals: props };
      }),
    };
  }

  /** Kiểm khi lập PR: dòng nào cụm còn hàng chuyển được (đề xuất theo số lượng PR) */
  async checkLines(propertyId: string, lines: { itemId: string; qty: Prisma.Decimal }[]) {
    if (!rebalanceCfg().guard) return [];
    const donors = await this.donorsFor(propertyId, lines.map((l) => l.itemId));
    const items = new Map((await this.prisma.stockItem.findMany({ where: { id: { in: lines.map((l) => l.itemId) } }, select: { id: true, code: true, name: true, unit: true } })).map((i) => [i.id, i]));
    const out: { itemId: string; code: string; name: string; unit: string; qty: number; transferable: number; from: { propertyId: string; propertyName: string; warehouseId: string; qty: number; reason: RebalanceReason }[] }[] = [];
    for (const l of lines) {
      const ds = donors.get(l.itemId) ?? [];
      const props = proposeTransfers(Number(l.qty), ds);
      if (!props.length) continue;
      const it = items.get(l.itemId);
      out.push({ itemId: l.itemId, code: it?.code ?? '', name: it?.name ?? '', unit: it?.unit ?? '', qty: Number(l.qty), transferable: props.reduce((a, p) => a + p.qty, 0), from: props.map((p) => ({ propertyId: p.fromPropertyId, propertyName: ds.find((d) => d.warehouseId === p.fromWarehouseId)?.propertyName ?? p.fromPropertyId, warehouseId: p.fromWarehouseId, qty: p.qty, reason: p.reason })) });
    }
    return out;
  }

  async list(propertyId: string, status?: string) {
    const where: Prisma.StockTransferProposalWhereInput = { OR: [{ toPropertyId: propertyId }, { fromPropertyId: propertyId }], ...(status && status !== 'ALL' ? { status } : {}) };
    const rows = await this.prisma.stockTransferProposal.findMany({ where, orderBy: { createdAt: 'desc' }, take: 300 });
    const [items, whs, props, docs] = await Promise.all([
      this.prisma.stockItem.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.itemId))] } }, select: { id: true, code: true, name: true, unit: true } }),
      this.prisma.warehouse.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.fromWarehouseId, r.toWarehouseId]))] } }, select: { id: true, name: true } }),
      this.prisma.property.findMany({ select: { id: true, name: true } }),
      this.prisma.stockDoc.findMany({ where: { id: { in: rows.map((r) => r.stockDocId).filter((x): x is string => !!x) } }, select: { id: true, docNo: true } }),
    ]);
    const it = new Map(items.map((i) => [i.id, i]));
    const wh = new Map(whs.map((w) => [w.id, w.name]));
    const pn = new Map(props.map((p) => [p.id, p.name]));
    const dn = new Map(docs.map((d) => [d.id, d.docNo]));
    return rows.map((r) => ({
      id: r.id, code: r.code, item: it.get(r.itemId) ?? null, qty: Number(r.qty), reason: r.reason, reasonLabel: REBALANCE_REASON_LABEL[r.reason as RebalanceReason] ?? r.reason,
      earliestExpiry: r.earliestExpiry ? fromDbDate(r.earliestExpiry) : null, status: r.status, statusLabel: TRANSFER_PROPOSAL_STATUS_LABEL[r.status as TransferProposalStatus] ?? r.status,
      fromPropertyId: r.fromPropertyId, fromProperty: pn.get(r.fromPropertyId) ?? r.fromPropertyId, fromWarehouse: wh.get(r.fromWarehouseId) ?? '', toPropertyId: r.toPropertyId, toProperty: pn.get(r.toPropertyId) ?? r.toPropertyId, toWarehouse: wh.get(r.toWarehouseId) ?? '',
      direction: r.toPropertyId === propertyId ? 'IN' : 'OUT', requestedBy: r.requestedBy, createdAt: r.createdAt, decidedBy: r.decidedBy, decidedAt: r.decidedAt, declineReason: r.declineReason, docNo: r.stockDocId ? dn.get(r.stockDocId) ?? null : null,
    }));
  }

  private assertSide(u: AuthUser, propertyId: string, what: string) {
    if (!can(u, STORE_ROLES, propertyId) || !hasPerm(u, 'IV.REBALANCE', propertyId)) throw new ForbiddenException(`Cần quyền điều chuyển hàng (IV.REBALANCE) ở cơ sở ${propertyId} để ${what}`);
  }

  private async nextCode(tx: Tx, bd: IsoDate) {
    const ym = bd.slice(2, 4) + bd.slice(5, 7);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'dc:' + ym}))`;
    const c = await tx.stockTransferProposal.count({ where: { code: { startsWith: `DC${ym}-` } } });
    return `DC${ym}-${String(c + 1).padStart(4, '0')}`;
  }

  async propose(dto: TransferProposalDto, u: AuthUser) {
    this.assertSide(u, dto.toPropertyId, 'đề xuất nhận hàng');
    const [toWh, fromWh] = await Promise.all([this.prisma.warehouse.findUnique({ where: { id: dto.toWarehouseId } }), this.prisma.warehouse.findUnique({ where: { id: dto.fromWarehouseId } })]);
    if (!toWh?.isActive || toWh.propertyId !== dto.toPropertyId) throw new BadRequestException('Kho nhận không thuộc cơ sở này hoặc đã ngừng');
    if (!fromWh?.isActive) throw new BadRequestException('Kho cho không có hoặc đã ngừng');
    if (fromWh.propertyId === dto.toPropertyId) throw new BadRequestException('Chuyển trong cùng cơ sở dùng phiếu chuyển kho thường');
    const qty = new D(dto.qty);
    if (qty.lte(0)) throw new BadRequestException('Số lượng phải lớn hơn 0');
    const donors = (await this.donorsFor(dto.toPropertyId, [dto.itemId])).get(dto.itemId) ?? [];
    const d = donors.find((x) => x.warehouseId === dto.fromWarehouseId);
    if (!d) throw new ConflictException({ statusCode: 409, code: 'NOT_IN_CLUSTER_SURPLUS', message: 'Kho này không thuộc cơ sở cùng cụm hoặc không còn hàng dư / lô sắp hết hạn để chuyển' });
    const cap = dto.reason === 'NEAR_EXPIRY' ? d.nearExpiry : Math.max(d.excess, d.nearExpiry);
    if (qty.gt(new D(String(cap)))) throw new ConflictException({ statusCode: 409, code: 'OVER_TRANSFERABLE', message: `Cơ sở ${d.propertyName} chỉ chuyển được tối đa ${cap}` });
    const bd = fromDbDate((await this.prisma.property.findUniqueOrThrow({ where: { id: dto.toPropertyId }, select: { businessDate: true } })).businessDate);
    const row = await this.prisma.$transaction(async (tx) => {
      const code = await this.nextCode(tx, bd);
      const r = await tx.stockTransferProposal.create({ data: { code, itemId: dto.itemId, fromPropertyId: fromWh.propertyId, fromWarehouseId: fromWh.id, toPropertyId: dto.toPropertyId, toWarehouseId: toWh.id, qty, reason: dto.reason, earliestExpiry: d.earliestExpiry ? toDbDate(d.earliestExpiry) : null, requestedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.toPropertyId, action: 'stock.transfer_propose', entity: 'stock_transfer_proposal', entityId: r.id, after: { code, itemId: dto.itemId, qty: dto.qty, from: fromWh.propertyId, reason: dto.reason } });
      return r;
    });
    try {
      this.rt?.emit([`property:${fromWh.propertyId}`], 'stock.transfer_proposed', { id: row.id, code: row.code, toPropertyId: dto.toPropertyId, itemId: dto.itemId, qty: dto.qty, reason: dto.reason });
    } catch {
      /* realtime không bắt buộc */
    }
    return { id: row.id, code: row.code, status: row.status };
  }

  private async load(id: string) {
    const r = await this.prisma.stockTransferProposal.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không có đề xuất');
    return r;
  }

  /** Cơ sở cho xác nhận: lập phiếu chuyển kho CK (giá bình quân, lô theo FEFO giữ nguyên hạn), sổ cái chuyển giá trị giữa hai cơ sở */
  async accept(id: string, u: AuthUser) {
    const r = await this.load(id);
    this.assertSide(u, r.fromPropertyId, 'xác nhận chuyển hàng đi');
    if (r.status !== 'PROPOSED') throw new ConflictException('Đề xuất đã xử lý');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_transfer_proposals WHERE id = ${id}::uuid FOR UPDATE`;
      const cur = await tx.stockTransferProposal.findUniqueOrThrow({ where: { id } });
      if (cur.status !== 'PROPOSED') throw new ConflictException('Đề xuất đã xử lý');
      const docId = await this.inv.postDocTx(tx, { type: 'TRANSFER', warehouseId: r.fromWarehouseId, toWarehouseId: r.toWarehouseId, description: `Điều chuyển trong cụm theo đề xuất ${r.code} (${REBALANCE_REASON_LABEL[r.reason as RebalanceReason] ?? r.reason})`, lines: [{ itemId: r.itemId, qty: r.qty.toString() }] } as never, u, { toWarehouseTrusted: true });
      await tx.stockTransferProposal.update({ where: { id }, data: { status: 'ACCEPTED', decidedBy: u.username, decidedAt: new Date(), stockDocId: docId } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.fromPropertyId, action: 'stock.transfer_accept', entity: 'stock_transfer_proposal', entityId: id, after: { code: r.code, stockDocId: docId, toPropertyId: r.toPropertyId } });
      return { id, status: 'ACCEPTED', stockDocId: docId };
    });
  }

  async decline(id: string, reason: string, u: AuthUser) {
    const r = await this.load(id);
    this.assertSide(u, r.fromPropertyId, 'từ chối chuyển hàng');
    if (r.status !== 'PROPOSED') throw new ConflictException('Đề xuất đã xử lý');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.stockTransferProposal.updateMany({ where: { id, status: 'PROPOSED' }, data: { status: 'DECLINED', decidedBy: u.username, decidedAt: new Date(), declineReason: reason.trim() } });
      if (!n.count) throw new ConflictException('Đề xuất đã xử lý');
      await this.audit.log(tx, { actor: u.username, propertyId: r.fromPropertyId, action: 'stock.transfer_decline', entity: 'stock_transfer_proposal', entityId: id, after: { code: r.code, reason: reason.trim() } });
    });
    return { id, status: 'DECLINED' };
  }

  async cancel(id: string, u: AuthUser) {
    const r = await this.load(id);
    this.assertSide(u, r.toPropertyId, 'huỷ đề xuất');
    if (r.status !== 'PROPOSED') throw new ConflictException('Đề xuất đã xử lý');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.stockTransferProposal.updateMany({ where: { id, status: 'PROPOSED' }, data: { status: 'CANCELLED', decidedBy: u.username, decidedAt: new Date() } });
      if (!n.count) throw new ConflictException('Đề xuất đã xử lý');
      await this.audit.log(tx, { actor: u.username, propertyId: r.toPropertyId, action: 'stock.transfer_cancel', entity: 'stock_transfer_proposal', entityId: id, after: { code: r.code } });
    });
    return { id, status: 'CANCELLED' };
  }
}

@Controller()
export class RebalanceController {
  constructor(private readonly svc: RebalanceService) {}

  @Allow(STORE_ROLES, 'param:propertyId') @Perm('IV.REBALANCE|IV.REORDER|PC.REQUEST') @Get('properties/:propertyId/stock/rebalance')
  suggestions(@Param('propertyId') pid: string) {
    return this.svc.suggestions(pid);
  }

  @Allow(STORE_ROLES, 'param:propertyId') @Perm('IV.REBALANCE|IV.REORDER|PC.REQUEST') @Get('properties/:propertyId/stock-transfer-proposals')
  list(@Param('propertyId') pid: string, @Query() q: RebalanceQuery) {
    return this.svc.list(pid, q.status);
  }

  @Allow(STORE_ROLES, 'any') @Perm('IV.REBALANCE') @Post('stock-transfer-proposals')
  propose(@Body() dto: TransferProposalDto, @CurrentUser() u: AuthUser) {
    return this.svc.propose(dto, u);
  }

  @Allow(STORE_ROLES, 'any') @Perm('IV.REBALANCE') @Post('stock-transfer-proposals/:id/accept') @HttpCode(200)
  accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.accept(id, u);
  }

  @Allow(STORE_ROLES, 'any') @Perm('IV.REBALANCE') @Post('stock-transfer-proposals/:id/decline') @HttpCode(200)
  decline(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferDeclineDto, @CurrentUser() u: AuthUser) {
    return this.svc.decline(id, dto.reason, u);
  }

  @Allow(STORE_ROLES, 'any') @Perm('IV.REBALANCE') @Post('stock-transfer-proposals/:id/cancel') @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.cancel(id, u);
  }
}
