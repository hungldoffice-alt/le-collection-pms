import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { heldInclude, holdsAdmin } from '../auth/account-guard';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { graceHours, newApiKey } from './api-key';

/**
 * Phase 68: khoá API cho hệ thống đối tác (hoá đơn điện tử, kế toán, khoá cửa…). Khoá gắn một tài khoản dịch vụ (không phải
 * quản trị chuỗi) nên quyền đi theo tài khoản đó. Xoay khoá không gián đoạn: khoá mới dùng ngay, khoá cũ còn hiệu lực trong
 * thời gian ân hạn để đối tác kịp đổi cấu hình.
 */
@Injectable()
export class ApiKeyService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list() {
    const rows = await this.prisma.apiKey.findMany({ orderBy: { createdAt: 'desc' }, include: { user: { select: { username: true, fullName: true } } } });
    const now = new Date();
    return rows.map((k) => ({
      id: k.id, name: k.name, prefix: k.prefix, username: k.user.username, fullName: k.user.fullName, createdBy: k.createdBy, createdAt: k.createdAt, rotatedAt: k.rotatedAt, lastUsedAt: k.lastUsedAt, revokedAt: k.revokedAt,
      secondaryActive: !!(k.secondaryExpiresAt && k.secondaryExpiresAt > now), secondaryExpiresAt: k.secondaryExpiresAt,
    }));
  }

  async create(dto: { name: string; username: string }, u: AuthUser) {
    const svc = await this.prisma.user.findUnique({ where: { username: dto.username }, include: heldInclude() });
    if (!svc || !svc.isActive) throw new NotFoundException('Không có tài khoản dịch vụ đang hoạt động');
    if (holdsAdmin(svc)) throw new BadRequestException('Không gắn khoá API vào tài khoản quản trị: tạo tài khoản dịch vụ riêng với quyền vừa đủ');
    const k = newApiKey();
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.apiKey.create({ data: { name: dto.name.trim(), userId: svc.id, prefix: k.prefix, primaryHash: k.hash, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'api_key.create', entity: 'api_key', entityId: row.id, after: { name: row.name, prefix: row.prefix, user: svc.username }, sensitive: true });
      return { id: row.id, prefix: row.prefix, key: k.key, note: 'Chỉ hiện một lần: chép vào cấu hình đối tác ngay' };
    });
  }

  async rotate(id: string, hours: number | undefined, u: AuthUser) {
    const cur = await this.prisma.apiKey.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không có khoá');
    if (cur.revokedAt) throw new ConflictException('Khoá đã thu hồi');
    const g = graceHours(hours);
    const k = newApiKey(cur.prefix);
    return this.prisma.$transaction(async (tx) => {
      const expires = g > 0 ? new Date(Date.now() + g * 3600_000) : null;
      await tx.apiKey.update({ where: { id }, data: { primaryHash: k.hash, secondaryHash: expires ? cur.primaryHash : null, secondaryExpiresAt: expires, rotatedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, action: 'api_key.rotate', entity: 'api_key', entityId: id, after: { prefix: cur.prefix, graceHours: g, oldValidUntil: expires?.toISOString() ?? 'ngay' }, sensitive: true });
      return { id, key: k.key, oldKeyValidUntil: expires, note: 'Chỉ hiện một lần. Khoá cũ còn dùng được đến hết thời gian ân hạn' };
    });
  }

  /** Kết thúc ân hạn sớm khi đối tác đã đổi xong */
  async expireSecondary(id: string, u: AuthUser) {
    const cur = await this.prisma.apiKey.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không có khoá');
    return this.prisma.$transaction(async (tx) => {
      await tx.apiKey.update({ where: { id }, data: { secondaryHash: null, secondaryExpiresAt: null } });
      await this.audit.log(tx, { actor: u.username, action: 'api_key.expire_old', entity: 'api_key', entityId: id, after: { prefix: cur.prefix }, sensitive: true });
      return { id };
    });
  }

  async revoke(id: string, reason: string, u: AuthUser) {
    const cur = await this.prisma.apiKey.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không có khoá');
    if (cur.revokedAt) return { id, revokedAt: cur.revokedAt };
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.apiKey.update({ where: { id }, data: { revokedAt: new Date(), revokedBy: u.username, secondaryHash: null, secondaryExpiresAt: null } });
      await this.audit.log(tx, { actor: u.username, action: 'api_key.revoke', entity: 'api_key', entityId: id, after: { prefix: cur.prefix, reason }, sensitive: true });
      return { id, revokedAt: r.revokedAt };
    });
  }
}
