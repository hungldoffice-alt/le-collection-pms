import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { can } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

/** Phase 27: nhân viên duyệt / từ chối thao tác trợ lý AI xin làm */
@Injectable()
export class AiApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(u: AuthUser, status?: string) {
    await this.prisma.aiActionRequest.updateMany({ where: { status: { in: ['PENDING', 'APPROVED'] }, expiresAt: { lt: new Date() } }, data: { status: 'EXPIRED' } });
    const rows = await this.prisma.aiActionRequest.findMany({ where: status === 'all' ? {} : { status: 'PENDING' }, orderBy: { createdAt: 'desc' }, take: 200 });
    // chỉ thấy yêu cầu thuộc cơ sở mình quản lý (yêu cầu không gắn cơ sở: chỉ quản lý toàn chuỗi)
    return rows.filter((r) => can(u, [], null) || u.roles.some((x) => x.propertyId === null || x.propertyId === r.propertyId));
  }

  async decide(id: string, approve: boolean, u: AuthUser, note: string | undefined, fromAi: boolean) {
    if (fromAi) throw new ForbiddenException('Trợ lý AI không tự duyệt được thao tác');
    if (!approve && (note ?? '').trim().length < 5) throw new BadRequestException('Từ chối cần ghi lý do (ít nhất 5 ký tự)');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.aiActionRequest.findUnique({ where: { id } });
      if (!r) throw new NotFoundException('Không có yêu cầu');
      if (r.actor === u.username) throw new ForbiddenException('Không tự duyệt yêu cầu của chính tài khoản mình');
      if (r.propertyId && !can(u, [], null) && !u.roles.some((x) => x.propertyId === null || x.propertyId === r.propertyId)) throw new ForbiddenException('Yêu cầu thuộc cơ sở khác');
      if (r.status !== 'PENDING' || r.expiresAt < new Date()) throw new ConflictException('Yêu cầu đã được xử lý hoặc đã hết hạn');
      const done = await tx.aiActionRequest.update({ where: { id }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedAt: new Date(), decidedBy: u.username, decisionNote: note?.trim() || null } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId ?? undefined, action: approve ? 'ai.approval_granted' : 'ai.approval_rejected', entity: 'ai_action_request', entityId: id, after: { method: r.method, path: r.path, aiActor: r.actor, note }, sensitive: true });
      return done;
    });
  }
}
