import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { FolioLineType, FolioStatus } from '@lc/db';
import { DEPARTMENTS, DepartmentCode, DepartmentDef, isDepartment, splitInclusive } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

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
    const dep: DepartmentDef = DEPARTMENTS[input.department as DepartmentCode];
    const gross = BigInt(input.gross);
    if (gross <= 0n) throw new BadRequestException('Số tiền phải lớn hơn 0');
    return this.prisma.$transaction(async (tx) => {
      const folio = await tx.folio.findUnique({ where: { id: folioId }, include: { property: true } });
      if (!folio) throw new NotFoundException('Không có folio');
      if (folio.status === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const scBp = dep.serviceCharge === false ? 0 : folio.property.serviceChargeBp;
      const vatBp = dep.vatBp ?? folio.property.defaultVatBp;
      const s = splitInclusive(gross, { serviceChargeBp: scBp, vatBp });
      const line = await tx.folioLine.create({
        data: {
          folioId,
          propertyId: folio.propertyId,
          businessDate: folio.property.businessDate,
          type: FolioLineType.CHARGE,
          department: input.department,
          usaliDept: dep.usali,
          revenueAccount: dep.revenueAccount,
          description: input.description,
          quantity: input.quantity ?? 1,
          net: s.net,
          serviceCharge: s.serviceCharge,
          vat: s.vat,
          gross: s.gross,
          serviceChargeBp: scBp,
          vatBp,
          createdBy: actor,
        },
      });
      await this.audit.log(tx, { actor, propertyId: folio.propertyId, action: 'folio.charge', entity: 'folio_line', entityId: line.id, after: line });
      return line;
    });
  }

  async rebate(lineId: string, reason: string, amount?: string, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const orig = await tx.folioLine.findUnique({ where: { id: lineId }, include: { folio: { include: { property: true } } } });
      if (!orig) throw new NotFoundException('Không có dòng folio');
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
          businessDate: orig.folio.property.businessDate,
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

  async get(folioId: string) {
    const f = await this.prisma.folio.findUnique({ where: { id: folioId }, include: { lines: { orderBy: { createdAt: 'asc' } }, payments: { orderBy: { createdAt: 'asc' } } } });
    if (!f) throw new NotFoundException('Không có folio');
    const sum = (k: 'net' | 'serviceCharge' | 'vat' | 'gross') => f.lines.reduce((a, l) => a + l[k], 0n);
    const paid = f.payments.reduce((a, p) => a + p.amount, 0n);
    return { ...f, totals: { net: sum('net'), serviceCharge: sum('serviceCharge'), vat: sum('vat'), gross: sum('gross'), paid, balance: sum('gross') - paid } };
  }
}
