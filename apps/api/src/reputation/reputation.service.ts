import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, ReviewResponseStatus as RS } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { currentActorType } from '../common/request-context';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateReviewDto, ReviewListQuery } from './dto';
import { findReservationTx, radarFields, ReputationHubService } from './hub';
import { toRating10, triageReview } from './triage';

/**
 * Phase 43: đánh giá trực tuyến (Google, OTA, khảo sát) theo cơ sở. Trả lời do nhân viên hoặc trợ lý AI soạn;
 * hệ thống KHÔNG tự đăng lên kênh nào. Đánh giá < 4,0/5 hoặc có vấn đề an toàn, vệ sinh: phải quản lý duyệt trước khi đăng.
 */
@Injectable()
export class ReputationService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, @Optional() private readonly hub?: ReputationHubService) {}

  async list(propertyId: string, q: ReviewListQuery) {
    const where: Prisma.GuestReviewWhereInput = { propertyId, ...(q.status ? { responseStatus: q.status as RS } : {}), ...(q.source ? { source: q.source } : {}) };
    const [rows, stats] = await Promise.all([
      this.prisma.guestReview.findMany({ where, orderBy: [{ reviewedAt: 'desc' }], take: 300 }),
      this.prisma.guestReview.groupBy({ by: ['source'], where: { propertyId }, _avg: { rating10: true }, _count: { _all: true } }),
    ]);
    const pending = await this.prisma.guestReview.count({ where: { propertyId, responseStatus: RS.PENDING_MANAGER_APPROVAL } });
    return { rows: rows.map((r) => ({ ...r, rating: r.rating10 / 10 })), pending, bySource: stats.map((s) => ({ source: s.source, count: s._count._all, avg: s._avg.rating10 ? Math.round(s._avg.rating10) / 10 : null })) };
  }

  /**
   * Ghi một đánh giá. Phase 142: lưu điểm gốc, chủ đề, đặt phòng liên quan; điểm thấp mở việc khôi phục 30 phút và báo quản lý ngay.
   */
  async create(propertyId: string, dto: CreateReviewDto, u: AuthUser) {
    const out = await this.createOne(propertyId, dto, u);
    return out.recoveryStatus ? this.alertOf(out) : out;
  }

  private async alertOf(r: { id: string; propertyId: string; source: string; ratingRaw: Prisma.Decimal | null; ratingScale: number | null; topics: string[]; recoveryDueAt: Date | null; reservationId: string | null }) {
    const res = r.reservationId ? await this.prisma.reservation.findUnique({ where: { id: r.reservationId }, select: { code: true } }) : null;
    await this.hub?.alert({ ...r, reservationCode: res?.code ?? null });
    return this.prisma.guestReview.update({ where: { id: r.id }, data: { recoveryAlertedAt: new Date() } });
  }

  private async createOne(propertyId: string, dto: CreateReviewDto, u: AuthUser) {
    const rating10 = toRating10(dto.rating, dto.scale);
    const t = triageReview(rating10, dto.title, dto.body);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const res = await findReservationTx(tx, propertyId, dto.reservationRef);
        if (dto.reservationRef?.trim() && !res) throw new BadRequestException(`Không thấy đặt phòng ${dto.reservationRef} tại cơ sở này`);
        const radar = radarFields(dto.rating, dto.scale, dto.title, dto.body, dto.topics, new Date());
        const r = await tx.guestReview.create({
          data: {
            propertyId, source: dto.source, externalId: dto.externalId?.trim() || null, rating10, language: dto.language ?? 'vi', title: dto.title?.trim() || null, body: dto.body.trim(),
            reviewerName: dto.reviewerName?.trim() || null, reviewedAt: new Date(dto.reviewedAt), sentiment: t.sentiment, tags: t.tags, needsApproval: t.needsApproval, createdBy: u.username,
            reservationId: res?.id ?? null, ...radar,
          },
        });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'review.create', entity: 'guest_review', entityId: r.id, after: { source: r.source, rating10, tags: t.tags, topics: r.topics, needsApproval: t.needsApproval, recovery: r.recoveryStatus } });
        return { ...r, reasons: t.reasons };
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Đánh giá này đã được ghi nhận (trùng mã trên kênh)');
      throw e;
    }
  }

  /** Phase 142: nhập nhiều đánh giá (CSV tải từ Google / OTA): trùng mã trên kênh thì bỏ qua, dòng lỗi báo lại số dòng */
  async importMany(propertyId: string, rows: CreateReviewDto[], u: AuthUser) {
    const out = { created: 0, duplicates: 0, recovery: 0, errors: [] as { row: number; message: string }[] };
    for (const [i, dto] of rows.entries()) {
      try {
        const r = await this.createOne(propertyId, dto, u);
        out.created++;
        if (r.recoveryStatus) {
          out.recovery++;
          await this.alertOf(r);
        }
      } catch (e) {
        if (e instanceof ConflictException) out.duplicates++;
        else out.errors.push({ row: i + 1, message: (e as Error).message });
      }
    }
    return out;
  }

  private async load(id: string, u: AuthUser, perm: string) {
    const r = await this.prisma.guestReview.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không có đánh giá');
    if (!hasPerm(u, perm, r.propertyId)) throw new ForbiddenException(`Cần quyền ${perm} tại cơ sở này`);
    return r;
  }

  /** Soạn / sửa trả lời. Đánh giá cần duyệt → vào hàng chờ quản lý; sửa sau khi duyệt thì phải duyệt lại. */
  async respond(id: string, draft: string, u: AuthUser) {
    const r = await this.load(id, u, 'SM.REVIEW');
    if (r.responseStatus === RS.PUBLISHED) throw new ConflictException('Trả lời đã đăng; sửa trực tiếp trên kênh rồi ghi chú lại');
    const byType = currentActorType();
    const status = r.needsApproval ? RS.PENDING_MANAGER_APPROVAL : RS.DRAFT;
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.guestReview.update({ where: { id }, data: { responseDraft: draft.trim(), responseBy: u.username, responseByType: byType, responseStatus: status, approvedBy: null, approvedAt: null } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'review.respond', entity: 'guest_review', entityId: id, before: { status: r.responseStatus }, after: { status, byType } });
      return out;
    });
  }

  /** Quản lý duyệt trả lời. Không tự duyệt trả lời do chính mình soạn; trợ lý AI không duyệt được. */
  async approve(id: string, u: AuthUser) {
    const r = await this.load(id, u, 'SM.REVIEW.APPROVE');
    if (currentActorType() === 'AI_AGENT') throw new ForbiddenException('Trợ lý AI không được duyệt trả lời đánh giá');
    if (r.responseStatus !== RS.PENDING_MANAGER_APPROVAL) throw new ConflictException('Trả lời không ở hàng chờ duyệt');
    if (r.responseBy === u.username) throw new ForbiddenException('Người soạn không tự duyệt trả lời của mình: nhờ quản lý khác duyệt');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.guestReview.update({ where: { id }, data: { responseStatus: RS.APPROVED, approvedBy: u.username, approvedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'review.approve', entity: 'guest_review', entityId: id, after: { drafter: r.responseBy, drafterType: r.responseByType } });
      return out;
    });
  }

  async reject(id: string, reason: string, u: AuthUser) {
    const r = await this.load(id, u, 'SM.REVIEW.APPROVE');
    if (r.responseStatus !== RS.PENDING_MANAGER_APPROVAL) throw new ConflictException('Trả lời không ở hàng chờ duyệt');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.guestReview.update({ where: { id }, data: { responseStatus: RS.REJECTED } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'review.reject', entity: 'guest_review', entityId: id, after: { reason } });
      return out;
    });
  }

  /** Ghi nhận đã đăng trả lời lên kênh (nhân viên tự đăng bằng tay). Cần duyệt mà chưa duyệt → chặn. */
  async markPublished(id: string, u: AuthUser) {
    const r = await this.load(id, u, 'SM.REVIEW');
    if (currentActorType() === 'AI_AGENT') throw new ForbiddenException('Trợ lý AI không đăng trả lời đánh giá');
    if (!r.responseDraft) throw new BadRequestException('Chưa có nội dung trả lời');
    const ok = r.responseStatus === RS.APPROVED || (r.responseStatus === RS.DRAFT && !r.needsApproval);
    if (!ok) throw new ConflictException(r.needsApproval ? 'Đánh giá điểm thấp / có vấn đề an toàn, vệ sinh: cần quản lý duyệt trước khi đăng' : 'Trả lời chưa sẵn sàng để đăng');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.guestReview.update({ where: { id }, data: { responseStatus: RS.PUBLISHED, publishedAt: new Date(), publishedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'review.publish', entity: 'guest_review', entityId: id, after: { approvedBy: r.approvedBy } });
      return out;
    });
  }
}
