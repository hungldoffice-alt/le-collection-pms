import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { can, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService, isUniqueViolation } from '../prisma/prisma.service';
import type { AssignOrganizationDto, OrganizationDto } from './dto';

/**
 * Phase 56: khung pháp nhân riêng theo cơ sở. Mặc định mọi cơ sở thuộc công ty chính (company_profile);
 * chỉ quản trị toàn chuỗi thêm pháp nhân và gắn cơ sở. Đổi pháp nhân của cơ sở chỉ khi chưa có hoá đơn điện tử, kỳ kế toán chưa phát sinh
 * (tránh lẫn MST trên chứng từ đã lập): ở đây kiểm tra hoá đơn đã xuất.
 */
@Injectable()
export class OrganizationsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private admin(u: AuthUser) {
    if (!can(u, [], null)) throw new ForbiddenException('Chỉ quản trị toàn chuỗi quản lý pháp nhân');
  }

  async list() {
    const [orgs, props, company] = await Promise.all([
      this.prisma.organization.findMany({ orderBy: { code: 'asc' }, include: { properties: { select: { id: true, name: true } } } }),
      this.prisma.property.findMany({ where: { organizationId: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.companyProfile.findUnique({ where: { id: 'company' }, select: { name: true, taxCode: true } }),
    ]);
    return { company: { name: company?.name ?? 'Le Collection', taxCode: company?.taxCode ?? '', properties: props }, organizations: orgs };
  }

  async create(dto: OrganizationDto, u: AuthUser) {
    this.admin(u);
    const company = await this.prisma.companyProfile.findUnique({ where: { id: 'company' }, select: { taxCode: true } });
    if (company?.taxCode === dto.taxCode) throw new BadRequestException('MST trùng công ty chính: cơ sở của công ty chính không cần pháp nhân riêng');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const o = await tx.organization.create({ data: { ...dto, updatedBy: u.username } });
        await this.audit.log(tx, { actor: u.username, action: 'organization.create', entity: 'organization', entityId: o.id, after: { code: o.code, name: o.name, taxCode: o.taxCode, kind: o.kind, bank: !!o.bankAccountNo }, sensitive: true });
        return o;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Mã hoặc MST pháp nhân đã có');
      throw e;
    }
  }

  async update(id: string, dto: Partial<OrganizationDto>, u: AuthUser) {
    this.admin(u);
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.organization.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Không có pháp nhân');
      if (dto.taxCode && dto.taxCode !== before.taxCode && (await tx.eInvoice.count({ where: { propertyId: { in: (await tx.property.findMany({ where: { organizationId: id }, select: { id: true } })).map((p) => p.id) } } })) > 0)
        throw new ConflictException('Pháp nhân đã có hoá đơn điện tử: không đổi MST, tạo pháp nhân mới');
      const o = await tx.organization.update({ where: { id }, data: { ...dto, code: undefined, updatedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'organization.update', entity: 'organization', entityId: id, before: { name: before.name, taxCode: before.taxCode, bankAccountNo: before.bankAccountNo, einvoiceReady: before.einvoiceReady, isActive: before.isActive }, after: { name: o.name, taxCode: o.taxCode, bankAccountNo: o.bankAccountNo, einvoiceReady: o.einvoiceReady, isActive: o.isActive }, sensitive: true });
      return o;
    });
  }

  async assign(propertyId: string, dto: AssignOrganizationDto, u: AuthUser) {
    this.admin(u);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.property.findUnique({ where: { id: propertyId }, select: { id: true, organizationId: true } });
      if (!p) throw new NotFoundException('Không có cơ sở');
      const to = dto.organizationId ?? null;
      if (to === p.organizationId) return { propertyId, organizationId: to };
      if (to && !(await tx.organization.findFirst({ where: { id: to, isActive: true } }))) throw new BadRequestException('Pháp nhân không có hoặc đã ngừng');
      const open = await tx.eInvoice.count({ where: { propertyId, status: { in: ['PENDING', 'FAILED'] } } });
      if (open) throw new ConflictException(`Cơ sở còn ${open} hoá đơn chưa phát hành: xử lý xong rồi mới đổi pháp nhân`);
      await tx.property.update({ where: { id: propertyId }, data: { organizationId: to } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'property.organization', entity: 'property', entityId: propertyId, before: { organizationId: p.organizationId }, after: { organizationId: to, reason: dto.reason }, sensitive: true });
      return { propertyId, organizationId: to };
    });
  }
}
