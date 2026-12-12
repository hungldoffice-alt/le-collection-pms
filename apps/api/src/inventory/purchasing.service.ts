import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PurchaseOrderStatus, PurchaseRequestStatus, Role } from '@lc/db';
import { fromDbDate, toDbDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { DecideDto, PurchaseOrderDto, PurchaseRequestDto, ReceiveDto } from './dto';
import { InventoryService } from './inventory.service';

const D = Prisma.Decimal;

/** Bộ phận nào cũng được lập yêu cầu mua */
export const REQUEST_ROLES: Role[] = [Role.FNB, Role.HOUSEKEEPING, Role.SPA, Role.FRONT_OFFICE, Role.SALES, Role.STOREKEEPER, Role.ACCOUNTANT, Role.MANAGER];
/** Lập đơn mua gửi nhà cung cấp */
export const BUY_ROLES: Role[] = [Role.ACCOUNTANT, Role.MANAGER];

/**
 * Mua hàng theo Smile BO: bộ phận lập yêu cầu (PR) → quản lý duyệt → kế toán/mua hàng lập đơn (PO) gửi nhà cung cấp
 * → thủ kho nhận hàng (một hoặc nhiều lần) tạo phiếu nhập kho, ghi công nợ 331 và hoá đơn đầu vào nếu có.
 */
@Injectable()
export class PurchasingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inv: InventoryService,
    private readonly audit: AuditService,
  ) {}

  private assert(u: AuthUser, propertyId: string, roles: Role[], what: string) {
    if (!can(u, roles, propertyId)) throw new ForbiddenException(`Bạn không có quyền ${what} tại ${propertyId}`);
  }
  private visible(u: AuthUser): string[] | null {
    const roles = [...REQUEST_ROLES, Role.VIEWER];
    if (u.roles.some((r) => r.propertyId === null && (r.role === Role.ADMIN || roles.includes(r.role)))) return null;
    return [...new Set(u.roles.filter((r) => r.propertyId && roles.includes(r.role)).map((r) => r.propertyId as string))];
  }
  private where(u: AuthUser, propertyId?: string) {
    const v = this.visible(u);
    if (propertyId) {
      if (v && !v.includes(propertyId)) throw new ForbiddenException(`Bạn không xem được mua hàng tại ${propertyId}`);
      return propertyId;
    }
    return v ? { in: v } : undefined;
  }

  // ------------------------------------------------------------ yêu cầu mua (PR)

  requests(u: AuthUser, propertyId?: string, status?: PurchaseRequestStatus) {
    return this.prisma.purchaseRequest.findMany({
      where: { propertyId: this.where(u, propertyId), status },
      include: { lines: true, orders: { select: { id: true, orderNo: true, status: true } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  async request(u: AuthUser, id: string) {
    const r = await this.prisma.purchaseRequest.findUnique({ where: { id }, include: { lines: true, orders: { select: { id: true, orderNo: true, status: true } } } });
    if (!r) throw new NotFoundException('Không có yêu cầu mua');
    this.where(u, r.propertyId);
    return r;
  }

  async createRequest(dto: PurchaseRequestDto, u: AuthUser) {
    this.assert(u, dto.propertyId, REQUEST_ROLES, 'lập yêu cầu mua');
    const items = await this.prisma.stockItem.findMany({ where: { id: { in: dto.lines.map((l) => l.itemId) }, isActive: true } });
    if (items.length !== new Set(dto.lines.map((l) => l.itemId)).size || items.length !== dto.lines.length) throw new BadRequestException('Mặt hàng không hợp lệ hoặc bị lặp');
    if (dto.lines.some((l) => new D(l.qty).lte(0))) throw new BadRequestException('Số lượng phải lớn hơn 0');
    const p = await this.prisma.property.findUnique({ where: { id: dto.propertyId } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    const id = await this.prisma.$transaction(async (tx) => {
      const requestNo = await this.inv.nextNo(tx, 'YC', fromDbDate(p.businessDate));
      const r = await tx.purchaseRequest.create({
        data: { requestNo, propertyId: dto.propertyId, department: dto.department, neededBy: dto.neededBy ? toDbDate(dto.neededBy) : null, note: dto.note ?? null, requestedBy: u.username, lines: { create: dto.lines.map((l) => ({ itemId: l.itemId, qty: new D(l.qty), estPrice: l.estPrice ? BigInt(l.estPrice) : null, note: l.note ?? null })) } },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'purchase_request.create', entity: 'purchase_request', entityId: r.id, after: { requestNo, lines: dto.lines.length } });
      return r.id;
    });
    return this.request(u, id);
  }

  /** Quản lý duyệt hoặc từ chối; người lập không tự duyệt yêu cầu của mình (trừ ADMIN). */
  async decide(id: string, dto: DecideDto, u: AuthUser) {
    const r = await this.request(u, id);
    this.assert(u, r.propertyId, [Role.MANAGER], 'duyệt yêu cầu mua');
    if (r.requestedBy === u.username && !u.roles.some((x) => x.role === Role.ADMIN)) throw new ForbiddenException('Không tự duyệt yêu cầu do mình lập');
    if (dto.decision === 'REJECT' && !dto.note?.trim()) throw new BadRequestException('Từ chối cần ghi lý do');
    const status = dto.decision === 'APPROVE' ? PurchaseRequestStatus.APPROVED : PurchaseRequestStatus.REJECTED;
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.purchaseRequest.updateMany({ where: { id, status: PurchaseRequestStatus.SUBMITTED }, data: { status, decidedBy: u.username, decidedAt: new Date(), decisionNote: dto.note ?? null } });
      if (n.count !== 1) throw new ConflictException('Yêu cầu không còn ở trạng thái chờ duyệt');
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: `purchase_request.${dto.decision.toLowerCase()}`, entity: 'purchase_request', entityId: id, after: { note: dto.note } });
    });
    return this.request(u, id);
  }

  async cancelRequest(id: string, u: AuthUser) {
    const r = await this.request(u, id);
    if (r.requestedBy !== u.username) this.assert(u, r.propertyId, [Role.MANAGER], 'huỷ yêu cầu mua');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.purchaseRequest.updateMany({ where: { id, status: { in: [PurchaseRequestStatus.SUBMITTED, PurchaseRequestStatus.APPROVED] } }, data: { status: PurchaseRequestStatus.CANCELLED } });
      if (n.count !== 1) throw new ConflictException('Chỉ huỷ được yêu cầu chờ duyệt hoặc đã duyệt chưa lên đơn');
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'purchase_request.cancel', entity: 'purchase_request', entityId: id });
    });
    return this.request(u, id);
  }

  // ------------------------------------------------------------ đơn mua (PO)

  orders(u: AuthUser, propertyId?: string, status?: PurchaseOrderStatus) {
    return this.prisma.purchaseOrder.findMany({
      where: { propertyId: this.where(u, propertyId), status },
      include: { supplier: { select: { code: true, name: true } }, lines: true, request: { select: { requestNo: true } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  async order(u: AuthUser, id: string) {
    const o = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: { supplier: { select: { code: true, name: true, taxCode: true } }, lines: true, request: { select: { id: true, requestNo: true } }, receipts: { select: { id: true, docNo: true, docDate: true, net: true, vat: true, status: true } } },
    });
    if (!o) throw new NotFoundException('Không có đơn mua');
    this.where(u, o.propertyId);
    const total = o.lines.reduce((a, l) => a + BigInt(l.qty.mul(l.unitPrice.toString()).toFixed(0, D.ROUND_HALF_UP)), 0n);
    return { ...o, total, receipts: o.receipts.map((r) => ({ ...r, docDate: fromDbDate(r.docDate) })) };
  }

  async createOrder(dto: PurchaseOrderDto, u: AuthUser) {
    const wh = await this.prisma.warehouse.findUnique({ where: { id: dto.warehouseId } });
    if (!wh?.isActive) throw new BadRequestException('Kho nhận không có hoặc đã ngừng');
    this.assert(u, wh.propertyId, BUY_ROLES, 'lập đơn mua');
    const sup = await this.prisma.supplier.findUnique({ where: { id: dto.supplierId } });
    if (!sup?.isActive) throw new BadRequestException('Nhà cung cấp không có hoặc đã ngừng');
    const items = await this.prisma.stockItem.findMany({ where: { id: { in: dto.lines.map((l) => l.itemId) }, isActive: true } });
    if (items.length !== dto.lines.length) throw new BadRequestException('Mặt hàng không hợp lệ hoặc bị lặp');
    if (dto.lines.some((l) => new D(l.qty).lte(0))) throw new BadRequestException('Số lượng phải lớn hơn 0');
    if (dto.requestId) {
      const r = await this.prisma.purchaseRequest.findUnique({ where: { id: dto.requestId } });
      if (!r || r.propertyId !== wh.propertyId) throw new BadRequestException('Yêu cầu mua không thuộc cơ sở của kho nhận');
      if (r.status !== PurchaseRequestStatus.APPROVED && r.status !== PurchaseRequestStatus.ORDERED) throw new ConflictException('Yêu cầu mua chưa được duyệt');
    }
    const p = await this.prisma.property.findUniqueOrThrow({ where: { id: wh.propertyId } });
    const id = await this.prisma.$transaction(async (tx) => {
      const orderNo = await this.inv.nextNo(tx, 'DH', fromDbDate(p.businessDate));
      const o = await tx.purchaseOrder.create({
        data: { orderNo, propertyId: wh.propertyId, supplierId: sup.id, warehouseId: wh.id, requestId: dto.requestId ?? null, expectedDate: dto.expectedDate ? toDbDate(dto.expectedDate) : null, vatRateBp: dto.vatRateBp ?? null, note: dto.note ?? null, createdBy: u.username, lines: { create: dto.lines.map((l) => ({ itemId: l.itemId, qty: new D(l.qty), unitPrice: BigInt(l.unitPrice) })) } },
      });
      if (dto.requestId) await tx.purchaseRequest.update({ where: { id: dto.requestId }, data: { status: PurchaseRequestStatus.ORDERED } });
      await this.audit.log(tx, { actor: u.username, propertyId: wh.propertyId, action: 'purchase_order.create', entity: 'purchase_order', entityId: o.id, after: { orderNo, supplier: sup.code, lines: dto.lines.length } });
      return o.id;
    });
    return this.order(u, id);
  }

  async cancelOrder(id: string, u: AuthUser) {
    const o = await this.order(u, id);
    this.assert(u, o.propertyId, BUY_ROLES, 'huỷ đơn mua');
    if (o.receipts.some((r) => r.status === 'POSTED')) throw new ConflictException('Đơn đã nhận hàng: huỷ các phiếu nhập trước');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.purchaseOrder.updateMany({ where: { id, status: { in: [PurchaseOrderStatus.OPEN, PurchaseOrderStatus.PARTIAL] } }, data: { status: PurchaseOrderStatus.CANCELLED } });
      if (n.count !== 1) throw new ConflictException('Đơn không còn mở');
      // Yêu cầu gốc quay lại "đã duyệt" nếu không còn đơn nào khác đang mở
      if (o.requestId) {
        const other = await tx.purchaseOrder.count({ where: { requestId: o.requestId, id: { not: id }, status: { not: PurchaseOrderStatus.CANCELLED } } });
        if (!other) await tx.purchaseRequest.update({ where: { id: o.requestId }, data: { status: PurchaseRequestStatus.APPROVED } });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: o.propertyId, action: 'purchase_order.cancel', entity: 'purchase_order', entityId: id });
    });
    return this.order(u, id);
  }

  /** Nhận hàng theo đơn: tạo phiếu nhập kho (ghi 331 cho nhà cung cấp của đơn), cộng số đã nhận, cập nhật trạng thái đơn. */
  async receive(id: string, dto: ReceiveDto, u: AuthUser) {
    const o = await this.order(u, id);
    if (o.status !== PurchaseOrderStatus.OPEN && o.status !== PurchaseOrderStatus.PARTIAL) throw new ConflictException('Đơn không còn mở để nhận hàng');
    const byLine = new Map(o.lines.map((l) => [l.id, l]));
    const docId = await this.prisma.$transaction(
      async (tx) => {
        // Khoá đơn để hai lần nhận đồng thời không vượt số lượng đặt
        await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
        const fresh = new Map((await tx.purchaseOrderLine.findMany({ where: { orderId: id } })).map((l) => [l.id, l]));
        for (const r of dto.lines) {
          const l = fresh.get(r.poLineId);
          if (!l) throw new BadRequestException('Dòng không thuộc đơn này');
          const left = l.qty.sub(l.receivedQty);
          if (new D(r.qty).lte(0)) throw new BadRequestException('Số lượng nhận phải lớn hơn 0');
          if (new D(r.qty).gt(left)) throw new BadRequestException(`Nhận vượt số còn lại của đơn (còn ${left.toString()})`);
        }
        const docId = await this.inv.postDocTx(
          tx,
          {
            type: 'RECEIPT',
            warehouseId: o.warehouseId,
            docDate: dto.docDate,
            description: dto.description?.trim() || `Nhận hàng theo đơn ${o.orderNo} – ${o.supplier.name}`,
            payMethod: 'SUPPLIER',
            supplierId: o.supplierId,
            invoiceSerial: dto.invoiceSerial,
            invoiceNo: dto.invoiceNo,
            invoiceDate: dto.invoiceDate,
            vatRateBp: dto.invoiceNo ? (o.vatRateBp ?? undefined) : undefined,
            vat: dto.invoiceNo ? dto.vat : undefined,
            purchaseOrderId: id,
            lines: dto.lines.map((r) => ({ itemId: byLine.get(r.poLineId)!.itemId, qty: r.qty, unitPrice: r.unitPrice ?? String(byLine.get(r.poLineId)!.unitPrice), poLineId: r.poLineId, lotNo: r.lotNo, expiryDate: r.expiryDate })),
          },
          u,
        );
        for (const r of dto.lines) await tx.purchaseOrderLine.update({ where: { id: r.poLineId }, data: { receivedQty: { increment: new D(r.qty) } } });
        await this.inv.refreshOrderStatus(tx, id);
        return docId;
      },
      { timeout: 20_000 },
    );
    return { order: await this.order(u, id), doc: await this.inv.doc(u, docId) };
  }
}

