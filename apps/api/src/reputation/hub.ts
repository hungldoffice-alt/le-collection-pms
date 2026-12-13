import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma, ReviewSource, Role } from '@lc/db';
import { classifyTopics, needsRecovery, recoveryDueAt, REPUTATION_TOPICS, type ReputationTopic } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import { toRating10, triageReview } from './triage';

const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && v > 0 ? v : d;
};
export const recoveryMinutes = () => Math.floor(envNum('REPUTATION_RECOVERY_MINUTES', 30));
export const recoveryThresholds = () => ({ below5: envNum('REPUTATION_RECOVERY_BELOW_5', 4), below10: envNum('REPUTATION_RECOVERY_BELOW_10', 7.5) });

/**
 * Phase 142: trường "radar" của một đánh giá: điểm gốc, chủ đề, việc khôi phục 30 phút khi điểm thấp.
 * Chủ đề người ghi chọn được ưu tiên; không chọn thì máy phân theo từ khoá.
 */
export function radarFields(rating: number, scale: 5 | 10, title: string | null | undefined, body: string, topics: string[] | undefined, now: Date) {
  const t = (topics?.length ? topics.filter((x): x is ReputationTopic => (REPUTATION_TOPICS as readonly string[]).includes(x)) : classifyTopics(title, body));
  const low = needsRecovery(rating, scale, recoveryThresholds());
  return {
    ratingRaw: new Prisma.Decimal(rating.toFixed(1)),
    ratingScale: scale,
    topics: [...new Set(t)],
    ...(low ? { recoveryStatus: 'UNANSWERED', recoveryDueAt: recoveryDueAt(now, recoveryMinutes()) } : {}),
  };
}

/** Đặt phòng liên quan: mã đặt phòng PMS hoặc mã booking của kênh / đại lý, cùng cơ sở */
export async function findReservationTx(tx: Tx, propertyId: string, ref: string | null | undefined) {
  const r = ref?.trim();
  if (!r) return null;
  return tx.reservation.findFirst({ where: { propertyId, OR: [{ code: r }, { agentRef: r }] }, select: { id: true, code: true } });
}

/**
 * Khảo sát sau lưu trú khách gửi → một dòng trong trung tâm danh tiếng (nguồn SURVEY, thang 5), gắn đặt phòng.
 * Điểm thấp mở việc khôi phục (cảnh báo tới quản lý đã gửi ở luồng khảo sát nên ghi luôn lúc báo).
 */
export async function recordSurveyReviewTx(tx: Tx, s: { id: string; propertyId: string; reservationId: string; rating: number; comment: string | null; submittedAt: Date }) {
  const body = s.comment?.trim() || '(Khách không ghi nhận xét)';
  const rating10 = toRating10(s.rating, 5);
  const t = triageReview(rating10, null, body);
  const radar = radarFields(s.rating, 5, null, body, undefined, s.submittedAt);
  return tx.guestReview.create({
    data: {
      propertyId: s.propertyId, source: ReviewSource.SURVEY, externalId: `survey:${s.id}`, surveyId: s.id, reservationId: s.reservationId, rating10, language: 'vi', body,
      reviewedAt: s.submittedAt, sentiment: t.sentiment, tags: t.tags, needsApproval: false, createdBy: 'guest', ...radar,
      ...(radar.recoveryStatus ? { recoveryAlertedAt: s.submittedAt } : {}),
    },
  });
}

const SOURCE_LABEL: Record<string, string> = { GOOGLE: 'Google', BOOKING: 'Booking.com', AGODA: 'Agoda', EXPEDIA: 'Expedia', TRIPADVISOR: 'Tripadvisor', TRAVELOKA: 'Traveloka', AIRBNB: 'Airbnb', SURVEY: 'Khảo sát sau lưu trú', OTHER: 'Khác' };

/**
 * Phase 142: trung tâm danh tiếng. Gom đánh giá theo cơ sở, chủ đề vận hành; điểm thấp (thang 5 dưới 4,0, thang 10 dưới 7,5)
 * báo quản lý cơ sở ngay và chờ liên hệ khách trong 30 phút; quá hạn chưa liên hệ thì báo quản trị chuỗi một lần.
 * Không tự lấy đánh giá từ Google / OTA (nhập tay hoặc tải CSV), không tự trả lời lên kênh.
 */
@Injectable()
export class ReputationHubService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ReputationHub');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = envNum('REPUTATION_SCAN_MS', 5 * 60_000);
    this.timer = setInterval(() => void this.scan().catch((e) => this.log.error(e)), every);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Báo quản lý cơ sở: realtime tới cơ sở + webhook */
  async alert(r: { id: string; propertyId: string; source: string; ratingRaw: Prisma.Decimal | null; ratingScale: number | null; topics: string[]; recoveryDueAt: Date | null; reservationCode?: string | null }) {
    const payload = {
      kind: 'review.recovery', reviewId: r.id, propertyId: r.propertyId, severity: 'HIGH',
      title: `Đánh giá thấp ${r.ratingRaw ? `${Number(r.ratingRaw).toLocaleString('vi-VN')}/${r.ratingScale}` : ''} trên ${SOURCE_LABEL[r.source] ?? r.source} tại ${r.propertyId}: liên hệ khách trong ${recoveryMinutes()} phút`,
      topics: r.topics, reservationCode: r.reservationCode ?? null, dueAt: r.recoveryDueAt,
    };
    try {
      this.rt?.emit([`property:${r.propertyId}`], 'review.recovery', payload);
    } catch {
      /* realtime không bắt buộc */
    }
    const url = process.env.REPUTATION_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
    if (url) await this.hooks?.enqueue('review.recovery', url, payload).catch((e) => this.log.warn(`Không gửi được cảnh báo đánh giá thấp: ${(e as Error).message}`));
  }

  /** Quét việc khôi phục quá hạn chưa liên hệ: báo quản trị chuỗi (vai trò ADMIN) một lần mỗi đánh giá */
  async scan(now = new Date()) {
    const unlock = this.redis ? await this.redis.tryLock('reputation-recovery-scan', 4 * 60_000) : async () => undefined;
    if (!unlock) return { escalated: 0 };
    try {
      const late = await this.prisma.guestReview.findMany({ where: { recoveryStatus: 'UNANSWERED', recoveryDueAt: { lt: now }, recoveryEscalatedAt: null }, include: { reservation: { select: { code: true } } }, take: 200 });
      let escalated = 0;
      const admins = late.length ? await this.prisma.userRole.findMany({ where: { role: Role.ADMIN }, select: { userId: true }, distinct: ['userId'] }) : [];
      for (const r of late) {
        const n = await this.prisma.guestReview.updateMany({ where: { id: r.id, recoveryStatus: 'UNANSWERED', recoveryEscalatedAt: null }, data: { recoveryEscalatedAt: now } });
        if (!n.count) continue;
        escalated++;
        const mins = Math.round((now.getTime() - r.recoveryDueAt!.getTime()) / 60_000);
        const payload = { kind: 'review.recovery_overdue', reviewId: r.id, propertyId: r.propertyId, severity: 'HIGH', title: `Đánh giá thấp tại ${r.propertyId} quá hạn liên hệ khách ${mins} phút${r.reservation ? ` (đặt phòng ${r.reservation.code})` : ''}` };
        await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: 'system', propertyId: r.propertyId, action: 'review.recovery_overdue', entity: 'guest_review', entityId: r.id, after: { dueAt: r.recoveryDueAt, minutesLate: mins } }));
        try {
          this.rt?.emit([`property:${r.propertyId}`, ...admins.map((a) => `user:${a.userId}`)], 'review.recovery', payload);
        } catch {
          /* realtime không bắt buộc */
        }
        const url = process.env.REPUTATION_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
        if (url) await this.hooks?.enqueue('review.recovery_overdue', url, payload).catch((e) => this.log.warn(`Không gửi được báo quá hạn: ${(e as Error).message}`));
      }
      return { escalated };
    } finally {
      await unlock();
    }
  }

  private async load(id: string, u: AuthUser, perm: string) {
    const r = await this.prisma.guestReview.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không có đánh giá');
    if (!hasPerm(u, perm, r.propertyId)) throw new ForbiddenException(`Cần quyền ${perm} tại cơ sở này`);
    return r;
  }

  /** Đã liên hệ khách (gọi, nhắn, gặp, email) */
  async outreach(id: string, dto: { channel: string; note: string }, u: AuthUser) {
    const r = await this.load(id, u, 'SM.REVIEW.RECOVERY');
    if (r.recoveryStatus !== 'UNANSWERED') throw new ConflictException({ code: 'RECOVERY_STATE', message: r.recoveryStatus ? `Việc khôi phục đang ở trạng thái ${r.recoveryStatus === 'RESOLVED' ? 'đã xử lý xong' : 'đã liên hệ'}` : 'Đánh giá này không cần khôi phục' });
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.guestReview.updateMany({ where: { id, recoveryStatus: 'UNANSWERED' }, data: { recoveryStatus: 'OUTREACH_SENT', outreachAt: new Date(), outreachBy: u.username, outreachChannel: dto.channel, outreachNote: dto.note.trim() } });
      if (!n.count) throw new ConflictException({ code: 'RECOVERY_STATE', message: 'Việc khôi phục vừa được người khác cập nhật' });
      const late = r.recoveryDueAt ? Math.max(0, Math.round((Date.now() - r.recoveryDueAt.getTime()) / 60_000)) : 0;
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'review.recovery_outreach', entity: 'guest_review', entityId: id, after: { channel: dto.channel, minutesLate: late } });
      return tx.guestReview.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Đóng việc khôi phục: cần ghi cách đã xử lý (≥ 10 ký tự). Khảo sát gắn kèm cũng được đánh dấu đã xử lý. */
  async resolve(id: string, note: string, u: AuthUser) {
    const r = await this.load(id, u, 'SM.REVIEW.RECOVERY');
    if (!r.recoveryStatus || r.recoveryStatus === 'RESOLVED') throw new ConflictException({ code: 'RECOVERY_STATE', message: r.recoveryStatus ? 'Việc khôi phục đã đóng' : 'Đánh giá này không cần khôi phục' });
    if (note.trim().length < 10) throw new BadRequestException('Ghi cách đã xử lý, tối thiểu 10 ký tự');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.guestReview.updateMany({ where: { id, recoveryStatus: { in: ['UNANSWERED', 'OUTREACH_SENT'] } }, data: { recoveryStatus: 'RESOLVED', resolvedAt: new Date(), resolvedBy: u.username, resolutionNote: note.trim() } });
      if (!n.count) throw new ConflictException({ code: 'RECOVERY_STATE', message: 'Việc khôi phục vừa được người khác cập nhật' });
      if (r.surveyId) await tx.staySurvey.updateMany({ where: { id: r.surveyId, handledAt: null }, data: { handledAt: new Date(), handledBy: u.username, handleNote: note.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'review.recovery_resolve', entity: 'guest_review', entityId: id, before: { status: r.recoveryStatus }, after: { note: note.trim() } });
      return tx.guestReview.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Gắn đặt phòng (mã PMS hoặc mã booking kênh) và / hoặc sửa chủ đề */
  async tag(id: string, dto: { reservationRef?: string | null; topics?: string[] }, u: AuthUser) {
    const r = await this.load(id, u, 'SM.REVIEW');
    return this.prisma.$transaction(async (tx) => {
      const data: Prisma.GuestReviewUncheckedUpdateInput = {};
      if (dto.reservationRef !== undefined) {
        if (dto.reservationRef === null || dto.reservationRef === '') data.reservationId = null;
        else {
          const res = await findReservationTx(tx, r.propertyId, dto.reservationRef);
          if (!res) throw new NotFoundException(`Không thấy đặt phòng ${dto.reservationRef} tại cơ sở này`);
          data.reservationId = res.id;
        }
      }
      if (dto.topics) data.topics = [...new Set(dto.topics)];
      const out = await tx.guestReview.update({ where: { id }, data });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'review.tag', entity: 'guest_review', entityId: id, before: { reservationId: r.reservationId, topics: r.topics }, after: { reservationId: out.reservationId, topics: out.topics } });
      return out;
    });
  }

  /**
   * Trung tâm danh tiếng một cơ sở trong N ngày: điểm trung bình theo kênh (thang 5), theo chủ đề (số đánh giá, điểm, phần điểm thấp),
   * hàng việc khôi phục đang mở, quá hạn.
   */
  async hub(propertyId: string, days: number, now = new Date()) {
    const since = new Date(now.getTime() - days * 86_400_000);
    const rows = await this.prisma.guestReview.findMany({ where: { propertyId, reviewedAt: { gte: since } }, select: { id: true, source: true, rating10: true, topics: true, recoveryStatus: true } });
    const avg = (xs: { rating10: number }[]) => (xs.length ? Math.round(xs.reduce((a, x) => a + x.rating10, 0) / xs.length) / 10 : null);
    // điểm thấp = đã mở việc khôi phục (thang 5 dưới 4,0; thang 10 dưới 7,5)
    const low = (xs: { recoveryStatus: string | null }[]) => xs.filter((x) => x.recoveryStatus !== null).length;
    const bySource = [...new Set(rows.map((r) => r.source))].map((s) => {
      const mine = rows.filter((r) => r.source === s);
      return { source: s, label: SOURCE_LABEL[s] ?? s, count: mine.length, avg: avg(mine), low: low(mine) };
    }).sort((a, b) => b.count - a.count);
    const byTopic = REPUTATION_TOPICS.map((t) => {
      const mine = rows.filter((r) => r.topics.includes(t));
      return { topic: t, count: mine.length, avg: avg(mine), low: low(mine) };
    });
    const queue = await this.prisma.guestReview.findMany({
      where: { propertyId, OR: [{ recoveryStatus: { in: ['UNANSWERED', 'OUTREACH_SENT'] } }, { recoveryStatus: 'RESOLVED', resolvedAt: { gte: since } }] },
      include: { reservation: { select: { code: true, checkIn: true, checkOut: true, guest: { select: { fullName: true } } } } },
      orderBy: [{ recoveryDueAt: 'asc' }],
      take: 200,
    });
    return {
      days, total: rows.length, avg: avg(rows), low: low(rows), bySource, byTopic,
      queue: queue.map((q) => ({ ...q, rating: q.rating10 / 10, sourceLabel: SOURCE_LABEL[q.source] ?? q.source, overdue: q.recoveryStatus === 'UNANSWERED' && !!q.recoveryDueAt && q.recoveryDueAt < now })),
      limits: { minutes: recoveryMinutes(), ...recoveryThresholds() },
    };
  }

  /** Cả chuỗi: mỗi cơ sở người dùng được xem một dòng */
  async chain(propertyIds: string[], days: number, now = new Date()) {
    const since = new Date(now.getTime() - days * 86_400_000);
    const [g, open, late] = await Promise.all([
      this.prisma.guestReview.groupBy({ by: ['propertyId'], where: { propertyId: { in: propertyIds }, reviewedAt: { gte: since } }, _avg: { rating10: true }, _count: { _all: true } }),
      this.prisma.guestReview.groupBy({ by: ['propertyId'], where: { propertyId: { in: propertyIds }, recoveryStatus: { in: ['UNANSWERED', 'OUTREACH_SENT'] } }, _count: { _all: true } }),
      this.prisma.guestReview.groupBy({ by: ['propertyId'], where: { propertyId: { in: propertyIds }, recoveryStatus: 'UNANSWERED', recoveryDueAt: { lt: now } }, _count: { _all: true } }),
    ]);
    return propertyIds.map((p) => {
      const x = g.find((r) => r.propertyId === p);
      return { propertyId: p, count: x?._count._all ?? 0, avg: x?._avg.rating10 ? Math.round(x._avg.rating10) / 10 : null, open: open.find((r) => r.propertyId === p)?._count._all ?? 0, overdue: late.find((r) => r.propertyId === p)?._count._all ?? 0 };
    });
  }
}
