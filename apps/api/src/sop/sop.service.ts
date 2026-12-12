import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { SOP_CODES, type SopCode } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { sopEnforced } from './sop-cert';

/** Phase 51: cấp / thu hồi chứng chỉ SOP cho nhân viên. Người cấp là quản lý (HR.SOP.CERTIFY), không tự cấp cho mình. */
@Injectable()
export class SopService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  catalog() {
    return Object.entries(SOP_CODES).map(([code, label]) => ({ code, label, enforced: sopEnforced(code) }));
  }

  async list(propertyId: string) {
    const now = new Date();
    const rows = await this.prisma.sopCertification.findMany({
      where: { employee: { propertyId } },
      include: { employee: { select: { id: true, code: true, fullName: true, status: true } } },
      orderBy: [{ revokedAt: { sort: 'asc', nulls: 'first' } }, { sopCode: 'asc' }, { certifiedAt: 'desc' }],
      take: 1000,
    });
    return rows.map((r) => ({ ...r, valid: !r.revokedAt && r.certifiedAt <= now && (!r.expiresAt || r.expiresAt > now) }));
  }

  async certify(employeeId: string, dto: { sopCode: string; certifiedAt?: string; expiresAt?: string; note?: string }, u: AuthUser) {
    if (!(dto.sopCode in SOP_CODES)) throw new BadRequestException('Mã SOP không có trong danh mục');
    const emp = await this.prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, code: true, propertyId: true, userId: true, status: true } });
    if (!emp) throw new NotFoundException('Không có nhân viên');
    if (!hasPerm(u, 'HR.SOP.CERTIFY', emp.propertyId)) throw new ForbiddenException('Cần quyền cấp chứng chỉ SOP tại cơ sở của nhân viên');
    if (emp.userId === u.id) throw new ConflictException('Không tự cấp chứng chỉ cho chính mình');
    if (emp.status !== 'ACTIVE') throw new ConflictException('Nhân viên không còn làm việc');
    const certifiedAt = dto.certifiedAt ? new Date(`${dto.certifiedAt}T00:00:00+07:00`) : new Date();
    const expiresAt = dto.expiresAt ? new Date(`${dto.expiresAt}T23:59:59+07:00`) : null;
    if (expiresAt && expiresAt <= certifiedAt) throw new BadRequestException('Ngày hết hạn phải sau ngày cấp');
    return this.prisma.$transaction(async (tx) => {
      // Cấp lại: thu hồi chứng chỉ còn hiệu lực cũ (mỗi SOP chỉ một chứng chỉ đang dùng)
      await tx.sopCertification.updateMany({ where: { employeeId, sopCode: dto.sopCode, revokedAt: null }, data: { revokedAt: new Date(), revokedBy: u.username, revokeReason: 'Cấp lại chứng chỉ mới' } });
      const c = await tx.sopCertification.create({ data: { employeeId, sopCode: dto.sopCode as SopCode, certifiedAt, expiresAt, certifiedByUserId: u.id, certifiedBy: u.username, note: dto.note?.trim() || null } });
      await this.audit.log(tx, { actor: u.username, propertyId: emp.propertyId, action: 'hr.sop.certify', entity: 'sop_certification', entityId: c.id, after: { employee: emp.code, sopCode: c.sopCode, expiresAt: c.expiresAt }, sensitive: true });
      return c;
    });
  }

  async revoke(id: string, reason: string, u: AuthUser) {
    const c = await this.prisma.sopCertification.findUnique({ where: { id }, include: { employee: { select: { code: true, propertyId: true } } } });
    if (!c) throw new NotFoundException('Không có chứng chỉ');
    if (!hasPerm(u, 'HR.SOP.CERTIFY', c.employee.propertyId)) throw new ForbiddenException('Cần quyền cấp chứng chỉ SOP tại cơ sở của nhân viên');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.sopCertification.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date(), revokedBy: u.username, revokeReason: reason.trim() } });
      if (n.count !== 1) throw new ConflictException('Chứng chỉ đã thu hồi');
      await this.audit.log(tx, { actor: u.username, propertyId: c.employee.propertyId, action: 'hr.sop.revoke', entity: 'sop_certification', entityId: id, after: { employee: c.employee.code, sopCode: c.sopCode, reason }, sensitive: true });
      return tx.sopCertification.findUniqueOrThrow({ where: { id } });
    });
  }
}
