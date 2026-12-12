import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { computeBrandFees } from '../accounting/brand-fees';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { BrandFeeRuleDto } from './dto';

/** Phase 78: quy tắc phí thương hiệu / quản lý theo cơ sở, xem trước tháng đang mở, bảng kê đã lập khi khoá sổ */
@Injectable()
export class BrandFeeService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  rules() {
    return this.prisma.brandFeeRule.findMany({ orderBy: { propertyId: 'asc' } });
  }

  async setRule(propertyId: string, dto: BrandFeeRuleDto, u: AuthUser) {
    if (!(await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true } }))) throw new NotFoundException('Không có cơ sở');
    const data = {
      royaltyBp: dto.royaltyBp, marketingBp: dto.marketingBp, marketingPerKey: BigInt(dto.marketingPerKey ?? '0'), techPerKey: BigInt(dto.techPerKey ?? '0'),
      mgmtBp: dto.mgmtBp ?? 0, effectiveFrom: new Date(`${dto.effectiveFrom}T00:00:00Z`), isActive: dto.isActive ?? true, note: dto.note?.trim() || null, updatedBy: u.username,
    };
    const before = await this.prisma.brandFeeRule.findUnique({ where: { propertyId } });
    if (before && before.effectiveFrom > data.effectiveFrom) {
      const closed = await this.prisma.brandFeeStatement.count({ where: { propertyId, month: { gte: dto.effectiveFrom.slice(0, 7) } } });
      if (closed) throw new BadRequestException('Không lùi ngày hiệu lực về các tháng đã lập bảng kê');
    }
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.brandFeeRule.upsert({ where: { propertyId }, create: { propertyId, ...data }, update: data });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'brand_fee.rule', entity: 'brand_fee_rule', entityId: r.id, before: before ?? undefined, after: r });
      return r;
    });
  }

  /** Xem trước (tháng chưa khoá sổ: số liệu tới thời điểm hiện tại) */
  preview(month: string) {
    return this.prisma.$transaction((tx) => computeBrandFees(tx, month));
  }

  statements(month: string) {
    return this.prisma.brandFeeStatement.findMany({ where: { month }, orderBy: { propertyId: 'asc' } });
  }
}
