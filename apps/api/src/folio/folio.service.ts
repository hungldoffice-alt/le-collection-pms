import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { FolioLineType, FolioStatus, PaymentMethod, Property } from '@lc/db';
import { DEPARTMENTS, DepartmentCode, DepartmentDef, isDepartment, splitInclusive } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { PrismaService, Tx } from '../prisma/prisma.service';

/**
 * Folio: mọi dòng phát sinh lưu tách net / phí phục vụ / VAT và mang ngày kinh doanh của cơ sở.
 * Dòng đã ghi không sửa, không xoá. Muốn giảm trừ thì tạo dòng REBATE (trước Night Audit) hoặc
 * ADJUSTMENT (sau Night Audit) mang số âm ở ngày kinh doanh hiện tại.
 */
@Injectable()
export class FolioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async postCharge(folioId: string, input: { department: string; gross: string; description: string; quantity?: number }, actor?: string) {
    if (!isDepartment(input.department)) throw new BadRequestException('Bộ phận không hợp lệ');
    const gross = BigInt(input.gross);
    if (gross <= 0n) throw new BadRequestException('Số tiền phải lớn hơn 0');
    return this.prisma.$transaction(async (tx) => {
      const folio = await tx.folio.findUnique({ where: { id: folioId } });
      if (!folio) throw new NotFoundException('Không có folio');
      const property = await lockPropertyShared(tx, folio.propertyId);
      if (folio.status === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const line = await this.chargeTx(tx, { folioId, property, department: input.department as DepartmentCode, gross, description: input.description, quantity: input.quantity, actor });
      await this.audit.log(tx, { actor, propertyId: folio.propertyId, action: 'folio.charge', entity: 'folio_line', entityId: line.id, after: line });
      return line;
    });
  }

  /**
   * Ghi một dòng phát sinh trong transaction có sẵn (dùng chung cho lễ tân và Night Audit).
   * Người gọi phải đã khoá cơ sở. sourceKey chống ghi trùng khi chạy lại.
   */
  async chargeTx(tx: Tx, a: { folioId: string; property: Property; department: DepartmentCode; gross: bigint; description: string; quantity?: number; sourceKey?: string; actor?: string }) {
    const dep: DepartmentDef = DEPARTMENTS[a.department];
    const scBp = dep.serviceCharge === false ? 0 : a.property.serviceChargeBp;
    const vatBp = dep.vatBp ?? a.property.defaultVatBp;
    const s = splitInclusive(a.gross, { serviceChargeBp: scBp, vatBp });
    return tx.folioLine.create({
      data: {
        folioId: a.folioId,
        propertyId: a.property.id,
        businessDate: a.property.businessDate,
        type: FolioLineType.CHARGE,
        department: a.department,
        usaliDept: dep.usali,
        revenueAccount: dep.revenueAccount,
        description: a.description,
        quantity: a.quantity ?? 1,
        net: s.net,
        serviceCharge: s.serviceCharge,
        vat: s.vat,
        gross: s.gross,
        serviceChargeBp: scBp,
        vatBp,
        sourceKey: a.sourceKey,
        createdBy: a.actor,
      },
    });
  }

  /** Thu tiền (số dương) hoặc hoàn tiền (số âm) vào folio, ghi theo ngày kinh doanh hiện tại. */
  async pay(folioId: string, input: { method: PaymentMethod; amount: string; reference?: string; agentId?: string }, actor?: string) {
    const amount = BigInt(input.amount);
    if (amount === 0n) throw new BadRequestException('Số tiền phải khác 0');
    return this.prisma.$transaction((tx) => this.payTx(tx, { folioId, method: input.method, amount, reference: input.reference, agentId: input.agentId, actor }));
  }

  /** Ghi thanh toán trong transaction có sẵn: tự khoá chia sẻ cơ sở, chặn folio đã đóng. */
  async payTx(tx: Tx, a: { folioId: string; method: PaymentMethod; amount: bigint; reference?: string; agentId?: string; actor?: string }) {
    const folio = await tx.folio.findUnique({ where: { id: a.folioId }, include: { reservation: { select: { agentId: true } } } });
    if (!folio) throw new NotFoundException('Không có folio');
    const property = await lockPropertyShared(tx, folio.propertyId);
    if (folio.status === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
    // Chuyển công nợ (city ledger): số tiền chuyển từ công nợ khách sang công nợ đối tác (TK 131 chi tiết theo đối tác)
    let agentId: string | null = null;
    if (a.method === PaymentMethod.CITY_LEDGER) {
      agentId = a.agentId ?? folio.reservation?.agentId ?? null;
      if (!agentId) throw new BadRequestException('Chuyển công nợ cần chọn đối tác');
      const agent = await tx.salesAgent.findUnique({ where: { id: agentId } });
      if (!agent?.isActive) throw new BadRequestException('Đối tác không tồn tại hoặc đã ngừng');
    } else if (a.agentId) throw new BadRequestException('Chỉ chọn đối tác khi chuyển công nợ');
    const p = await tx.payment.create({ data: { folioId: a.folioId, propertyId: property.id, businessDate: property.businessDate, method: a.method, amount: a.amount, reference: a.reference, agentId, createdBy: a.actor } });
    await this.audit.log(tx, { actor: a.actor, propertyId: property.id, action: a.amount > 0n ? 'folio.payment' : 'folio.refund', entity: 'payment', entityId: p.id, after: p, sensitive: a.amount < 0n });
    return p;
  }

  /** Số dư còn phải thu của folio (tổng phát sinh trừ đã thu). */
  async balanceTx(tx: Tx, folioId: string) {
    const [l, p] = await Promise.all([
      tx.folioLine.aggregate({ where: { folioId }, _sum: { gross: true } }),
      tx.payment.aggregate({ where: { folioId }, _sum: { amount: true } }),
    ]);
    return (l._sum.gross ?? 0n) - (p._sum.amount ?? 0n);
  }

  async rebate(lineId: string, reason: string, amount?: string, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const orig = await tx.folioLine.findUnique({ where: { id: lineId }, include: { folio: true } });
      if (!orig) throw new NotFoundException('Không có dòng folio');
      const property = await lockPropertyShared(tx, orig.propertyId);
      if (orig.type !== FolioLineType.CHARGE) throw new BadRequestException('Chỉ giảm trừ được dòng phát sinh gốc');
      if (orig.folio.status === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const already = await tx.folioLine.aggregate({ where: { reversalOfId: orig.id }, _sum: { gross: true } });
      const remaining = orig.gross + (already._sum.gross ?? 0n); // các dòng giảm trừ mang số âm
      const want = amount !== undefined ? BigInt(amount) : remaining;
      if (want <= 0n || want > remaining) throw new BadRequestException(`Số tiền giảm trừ phải trong khoảng 1–${remaining}`);
      const s = splitInclusive(-want, { serviceChargeBp: orig.serviceChargeBp, vatBp: orig.vatBp });
      const audited = orig.nightAuditId !== null;
      const line = await tx.folioLine.create({
        data: {
          folioId: orig.folioId,
          propertyId: orig.propertyId,
          businessDate: property.businessDate,
          type: audited ? FolioLineType.ADJUSTMENT : FolioLineType.REBATE,
          department: orig.department,
          usaliDept: orig.usaliDept,
          revenueAccount: orig.revenueAccount,
          description: `${audited ? 'Điều chỉnh' : 'Giảm trừ'}: ${orig.description} · ${reason}`,
          quantity: 1,
          net: s.net,
          serviceCharge: s.serviceCharge,
          vat: s.vat,
          gross: s.gross,
          serviceChargeBp: orig.serviceChargeBp,
          vatBp: orig.vatBp,
          reversalOfId: orig.id,
          createdBy: actor,
        },
      });
      await this.audit.log(tx, { actor, propertyId: orig.propertyId, action: audited ? 'folio.adjustment' : 'folio.rebate', entity: 'folio_line', entityId: line.id, before: { lineId: orig.id, gross: orig.gross }, after: { gross: line.gross, reason }, sensitive: true });
      return line;
    });
  }

  /** Đóng folio vãng lai (spa, nhà hàng) khi đã thu đủ. Folio của đặt phòng đóng lúc trả phòng. */
  async close(folioId: string, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const f = await tx.folio.findUnique({ where: { id: folioId } });
      if (!f) throw new NotFoundException('Không có folio');
      await lockPropertyShared(tx, f.propertyId);
      if (f.reservationId) throw new ConflictException('Folio của đặt phòng đóng khi trả phòng');
      if (f.status === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const bal = await this.balanceTx(tx, folioId);
      if (bal !== 0n) throw new ConflictException(`Folio còn số dư ${bal} VND`);
      const c = await tx.folio.update({ where: { id: folioId }, data: { status: FolioStatus.CLOSED, closedAt: new Date() } });
      await this.audit.log(tx, { actor, propertyId: f.propertyId, action: 'folio.close', entity: 'folio', entityId: folioId });
      return c;
    });
  }

  async get(folioId: string) {
    const f = await this.prisma.folio.findUnique({ where: { id: folioId }, include: { lines: { orderBy: { createdAt: 'asc' } }, payments: { orderBy: { createdAt: 'asc' } } } });
    if (!f) throw new NotFoundException('Không có folio');
    const sum = (k: 'net' | 'serviceCharge' | 'vat' | 'gross') => f.lines.reduce((a, l) => a + l[k], 0n);
    const paid = f.payments.reduce((a, p) => a + p.amount, 0n);
    return { ...f, totals: { net: sum('net'), serviceCharge: sum('serviceCharge'), vat: sum('vat'), gross: sum('gross'), paid, balance: sum('gross') - paid } };
  }
}
