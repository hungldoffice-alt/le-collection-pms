import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ShiftLogCategory, ShiftLogPriority } from '@lc/db';
import { SHIFT_LOG_CATEGORY_LABEL, SHIFT_LOG_PRIORITY_LABEL } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { ShiftLogEntryDto } from './dto';
import { ACK_PRIORITIES, pendingHandover } from './handover';

/**
 * Phase 87: sổ giao ca điện tử. Ca trước ghi việc dở (khách VIP sắp đến, folio chưa xong, kỹ thuật, sự cố với khách);
 * việc HIGH / URGENT bắt buộc ca sau xác nhận khi mở ca (xem handover.ts). Không xoá việc, chỉ đóng kèm cách xử lý.
 */
@Injectable()
export class ShiftLogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly realtime?: RealtimeGateway,
  ) {}

  private view<T extends { category: ShiftLogCategory; priority: ShiftLogPriority }>(e: T) {
    return { ...e, categoryLabel: SHIFT_LOG_CATEGORY_LABEL[e.category], priorityLabel: SHIFT_LOG_PRIORITY_LABEL[e.priority], needsAck: ACK_PRIORITIES.includes(e.priority) };
  }

  async list(propertyId: string, q: { status?: string; category?: string }) {
    const open = q.status !== 'resolved' && q.status !== 'all';
    const rows = await this.prisma.shiftLogEntry.findMany({
      where: {
        propertyId,
        ...(q.status === 'resolved' ? { resolvedAt: { not: null } } : open ? { resolvedAt: null } : {}),
        ...(q.category && q.category in SHIFT_LOG_CATEGORY_LABEL ? { category: q.category as ShiftLogCategory } : {}),
      },
      include: { acks: { orderBy: { ackedAt: 'asc' } } },
      orderBy: open ? [{ priority: 'desc' }, { createdAt: 'asc' }] : [{ createdAt: 'desc' }],
      take: 300,
    });
    return rows.map((r) => this.view(r));
  }

  async pendingAck(propertyId: string) {
    const rows = await pendingHandover(this.prisma as never, propertyId);
    return rows.map((r) => this.view(r));
  }

  async create(propertyId: string, dto: ShiftLogEntryDto, u: AuthUser) {
    if (dto.reservationId && !(await this.prisma.reservation.findFirst({ where: { id: dto.reservationId, propertyId }, select: { id: true } }))) throw new NotFoundException('Đặt phòng không thuộc cơ sở');
    const e = await this.prisma.$transaction(async (tx) => {
      const r = await tx.shiftLogEntry.create({
        data: { propertyId, category: dto.category, priority: dto.priority ?? ShiftLogPriority.NORMAL, title: dto.title.trim(), body: dto.body?.trim() || null, roomNumber: dto.roomNumber?.trim() || null, reservationId: dto.reservationId ?? null, createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'shift_log.create', entity: 'shift_log_entry', entityId: r.id, after: { category: r.category, priority: r.priority, title: r.title } });
      return r;
    });
    try {
      this.realtime?.emit([`property:${propertyId}`], 'shift_log.entry', { id: e.id, propertyId, priority: e.priority, category: e.category, title: e.title });
    } catch {
      /* không bắt buộc */
    }
    return this.view(e);
  }

  async resolve(propertyId: string, id: string, resolution: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM shift_log_entries WHERE id = ${id}::uuid FOR UPDATE`;
      const e = await tx.shiftLogEntry.findFirst({ where: { id, propertyId } });
      if (!e) throw new NotFoundException('Không tìm thấy việc bàn giao');
      if (e.resolvedAt) throw new ConflictException('Việc này đã đóng');
      const r = await tx.shiftLogEntry.update({ where: { id }, data: { resolvedAt: new Date(), resolvedBy: u.username, resolution: resolution.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'shift_log.resolve', entity: 'shift_log_entry', entityId: id, after: { resolution: r.resolution } });
      return this.view(r);
    });
  }
}
