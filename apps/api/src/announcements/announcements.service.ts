import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional, UnauthorizedException } from '@nestjs/common';
import { randomInt } from 'crypto';
import { AnnouncementKind, AnnouncementStatus, type Announcement, type AnnouncementDepartment } from '@lc/db';
import {
  ANNOUNCE_DEPT_LABEL,
  ANNOUNCE_MAX_SCHEDULE_DAYS,
  ANNOUNCE_TTL_MINUTES,
  PAIR_CODE_TTL_MINUTES,
  VOICE_AUTO_META,
  VOICE_AUTO_TYPES,
  containsAmount,
  speakable,
  speakerOnline,
  speakerTarget,
  type VoiceAutoType,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { hashSpeakerSecret, newSpeakerSecret, sameHash, verifySpeakerKey, type SpeakerIdentity } from '../realtime/speaker-auth';
import { RedisService } from '../redis/redis.service';
import type { AnnouncementDto, HeartbeatDto, SpeakerPairDto, SpeakerUpdateDto } from './dto';

const TTL_MS = ANNOUNCE_TTL_MINUTES * 60_000;
/** Hẹn giờ mà máy chủ tắt quá 30 phút sau giờ hẹn thì không phát nữa (thông báo đã lỗi thời) */
const STALE_MS = 30 * 60_000;

/** Nội dung gửi xuống từng máy loa: loa khu khách chỉ nhận câu dành cho khách */
export type AnnouncePayload = { id: string; propertyId: string; department: string; departmentLabel: string; text: string; urgent: boolean; repeatCount: number; kind: string; autoType: string | null; sentAt: string; test?: boolean };

/**
 * Phát thông báo ra loa: gõ tay (phát ngay hoặc hẹn giờ, đọc lặp 1-3 lần, khẩn), đọc tự động việc mới (VoiceAnnouncer),
 * máy loa ghép bằng mã 6 số. Mỗi thông báo ghi nhật ký loa nào phải phát, loa nào đã nhận / đã đọc.
 */
@Injectable()
export class AnnouncementsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Announcements');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const ms = Math.max(5_000, Number(process.env.ANNOUNCE_SCHEDULER_MS ?? 15_000) || 15_000);
    this.timer = setInterval(() => void this.dispatchDue().catch((e) => this.log.error(e)), ms);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ------------------------------------------------------------ gửi

  /** Gửi tới mọi loa phù hợp (bộ phận, khu vực) của cơ sở; trả số loa phải phát */
  async dispatch(a: Announcement): Promise<number> {
    const speakers = await this.prisma.announcementSpeaker.findMany({ where: { propertyId: a.propertyId, isActive: true, secretHash: { not: null } }, select: { id: true, area: true, departments: true, isActive: true } });
    const targets = speakers.map((s) => [s, speakerTarget(s, a)] as const).filter(([, f]) => f !== null);
    if (!targets.length) return 0;
    await this.prisma.announcementDelivery.createMany({ data: targets.map(([s]) => ({ announcementId: a.id, speakerId: s.id })), skipDuplicates: true });
    for (const [s, field] of targets) this.rt?.emit([`speaker:${s.id}`], 'announce', payloadOf(a, field === 'publicText' ? a.publicText! : a.text));
    return targets.length;
  }

  /** Số loa đang bật sẽ nhận thông báo của bộ phận này (để báo người gửi trước khi gửi) */
  async targetsFor(propertyId: string, department: AnnouncementDepartment, guestArea: boolean) {
    const speakers = await this.prisma.announcementSpeaker.findMany({ where: { propertyId, isActive: true, secretHash: { not: null } }, select: { area: true, departments: true, isActive: true } });
    return speakers.filter((s) => speakerTarget(s, { department, publicText: guestArea ? 'x' : null })).length;
  }

  async create(propertyId: string, dto: AnnouncementDto, u: AuthUser, now = new Date()) {
    const text = speakable(dto.text);
    if (!text) throw new BadRequestException('Nhập nội dung thông báo');
    if (dto.toGuestArea && containsAmount(text)) throw new BadRequestException('Loa khu khách không đọc số tiền. Bỏ số tiền khỏi câu, hoặc bỏ chọn phát ở khu khách.');
    let scheduledAt: Date | null = null;
    if (dto.scheduledAt) {
      const at = new Date(dto.scheduledAt);
      if (Number.isNaN(at.getTime())) throw new BadRequestException('Giờ hẹn không hợp lệ');
      if (at.getTime() > now.getTime() + ANNOUNCE_MAX_SCHEDULE_DAYS * 86_400_000) throw new BadRequestException(`Chỉ hẹn giờ trong ${ANNOUNCE_MAX_SCHEDULE_DAYS} ngày tới`);
      if (at.getTime() > now.getTime() + 30_000) scheduledAt = at; // giờ hẹn đã qua hoặc trong 30 giây tới: phát ngay
    }
    if (!(await this.redis.rateLimit(`announce:${propertyId}`, Number(process.env.ANNOUNCE_RATE_PER_MIN ?? 20) || 20, 60))) {
      throw new ConflictException('Cơ sở vừa phát quá nhiều thông báo trong một phút, đợi một chút rồi gửi lại');
    }
    const a = await this.prisma.$transaction(async (tx) => {
      const row = await tx.announcement.create({
        data: {
          propertyId, kind: AnnouncementKind.MANUAL, department: dto.department, text, publicText: dto.toGuestArea ? text : null,
          urgent: dto.urgent ?? false, repeatCount: dto.repeatCount ?? 1, createdBy: u.username,
          ...(scheduledAt ? { status: AnnouncementStatus.SCHEDULED, scheduledAt } : { status: AnnouncementStatus.SENT, sentAt: now, expiresAt: new Date(now.getTime() + TTL_MS) }),
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: scheduledAt ? 'announcement.schedule' : 'announcement.send', entity: 'announcement', entityId: row.id, after: { department: row.department, text, toGuestArea: !!dto.toGuestArea, urgent: row.urgent, repeatCount: row.repeatCount, scheduledAt } });
      return row;
    });
    const targets = scheduledAt ? await this.targetsFor(propertyId, a.department, !!a.publicText) : await this.dispatch(a);
    return { ...view(a), targets };
  }

  async cancel(propertyId: string, id: string, u: AuthUser) {
    const a = await this.prisma.announcement.findFirst({ where: { id, propertyId } });
    if (!a) throw new NotFoundException('Không có thông báo này');
    if (a.status !== AnnouncementStatus.SCHEDULED) throw new ConflictException('Chỉ huỷ được thông báo đang hẹn giờ chưa phát');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.announcement.updateMany({ where: { id, status: AnnouncementStatus.SCHEDULED }, data: { status: AnnouncementStatus.CANCELLED, cancelledAt: new Date(), cancelledBy: u.username } });
      if (!n.count) throw new ConflictException('Thông báo vừa được phát');
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'announcement.cancel', entity: 'announcement', entityId: id });
      return view(await tx.announcement.findUniqueOrThrow({ where: { id } }));
    });
  }

  /** Phát các thông báo hẹn giờ đã tới giờ (chạy 15 giây một lần, khoá Redis để nhiều bản sao API không phát trùng) */
  async dispatchDue(now = new Date()) {
    const unlock = await this.redis.tryLock('announce-scheduler', 60_000);
    if (!unlock) return { sent: 0, skipped: 0, busy: true };
    try {
      const due = await this.prisma.announcement.findMany({ where: { status: AnnouncementStatus.SCHEDULED, scheduledAt: { lte: now } }, orderBy: { scheduledAt: 'asc' }, take: 50 });
      let sent = 0;
      let skipped = 0;
      for (const a of due) {
        if (now.getTime() - a.scheduledAt!.getTime() > STALE_MS) {
          const n = await this.prisma.announcement.updateMany({ where: { id: a.id, status: AnnouncementStatus.SCHEDULED }, data: { status: AnnouncementStatus.CANCELLED, cancelledAt: now, cancelledBy: 'system:quá giờ hẹn' } });
          skipped += n.count;
          continue;
        }
        const n = await this.prisma.announcement.updateMany({ where: { id: a.id, status: AnnouncementStatus.SCHEDULED }, data: { status: AnnouncementStatus.SENT, sentAt: now, expiresAt: new Date(now.getTime() + TTL_MS) } });
        if (!n.count) continue;
        await this.dispatch(await this.prisma.announcement.findUniqueOrThrow({ where: { id: a.id } }));
        sent++;
      }
      return { sent, skipped, busy: false };
    } finally {
      await unlock();
    }
  }

  // ------------------------------------------------------------ nhật ký

  async list(propertyId: string, q: { kind?: string; limit?: number } = {}) {
    const take = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
    const kind = q.kind === 'MANUAL' || q.kind === 'AUTO' ? (q.kind as AnnouncementKind) : undefined;
    const rows = await this.prisma.announcement.findMany({
      where: { propertyId, ...(kind ? { kind } : {}) },
      orderBy: { createdAt: 'desc' },
      take,
      include: { deliveries: { include: { speaker: { select: { name: true } } }, orderBy: { createdAt: 'asc' } } },
    });
    const speakers = await this.speakers(propertyId);
    return {
      items: rows.map((a) => ({
        ...view(a),
        deliveries: a.deliveries.map((d) => ({ speakerId: d.speakerId, speaker: d.speaker.name, receivedAt: d.receivedAt, playedAt: d.playedAt })),
        delivered: a.deliveries.filter((d) => d.receivedAt).length,
        played: a.deliveries.filter((d) => d.playedAt).length,
        expected: a.status === AnnouncementStatus.SCHEDULED ? speakers.filter((s) => s.isActive && speakerTarget(s, a)).length : a.deliveries.length,
      })),
      speakers,
    };
  }

  // ------------------------------------------------------------ máy loa (phía quản lý)

  async speakers(propertyId: string, now = new Date()) {
    const rows = await this.prisma.announcementSpeaker.findMany({ where: { propertyId, revokedAt: null }, orderBy: { name: 'asc' } });
    return rows.map((s) => ({
      id: s.id, name: s.name, area: s.area, departments: s.departments, departmentLabels: s.departments.map((d) => ANNOUNCE_DEPT_LABEL[d]), isActive: s.isActive,
      online: speakerOnline(s.lastSeenAt, now), lastSeenAt: s.lastSeenAt, voiceName: s.voiceName, voiceOk: s.voiceOk, pairedBy: s.pairedBy, pairedAt: s.pairedAt,
    }));
  }

  /** Quản lý nhập mã 6 số đang hiện trên máy loa để nhận máy về cơ sở */
  async pair(propertyId: string, dto: SpeakerPairDto, u: AuthUser, now = new Date()) {
    const departments = normDepts(dto.departments);
    const out = await this.prisma.serializable(async (tx) => {
      const req = await tx.speakerPairRequest.findFirst({ where: { code: dto.code, claimedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: 'desc' } });
      if (!req) throw new NotFoundException('Mã ghép không đúng hoặc đã hết hạn. Xem mã đang hiện trên màn hình máy loa (mã đổi sau 15 phút).');
      const s = await tx.announcementSpeaker.create({ data: { propertyId, name: dto.name.trim(), area: dto.area, departments, secretHash: req.secretHash, pairedBy: u.username, userAgent: req.userAgent } });
      await tx.speakerPairRequest.update({ where: { id: req.id }, data: { claimedAt: now, speakerId: s.id } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'speaker.pair', entity: 'announcement_speaker', entityId: s.id, after: { name: s.name, area: s.area, departments } });
      return s;
    });
    return (await this.speakers(propertyId)).find((s) => s.id === out.id)!;
  }

  async updateSpeaker(propertyId: string, id: string, dto: SpeakerUpdateDto, u: AuthUser) {
    const s = await this.prisma.announcementSpeaker.findFirst({ where: { id, propertyId, revokedAt: null } });
    if (!s) throw new NotFoundException('Không có máy loa này');
    const data = { ...(dto.name !== undefined ? { name: dto.name.trim() } : {}), ...(dto.area ? { area: dto.area } : {}), ...(dto.departments ? { departments: normDepts(dto.departments) } : {}) };
    await this.prisma.$transaction(async (tx) => {
      await tx.announcementSpeaker.update({ where: { id }, data });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'speaker.update', entity: 'announcement_speaker', entityId: id, before: { name: s.name, area: s.area, departments: s.departments }, after: data });
    });
    // máy loa đọc lại cấu hình (bộ phận, khu vực) ngay
    this.rt?.emit([`speaker:${id}`], 'speaker.config', { id });
    return (await this.speakers(propertyId)).find((x) => x.id === id)!;
  }

  /** Thu hồi: xoá khoá máy, ngắt kết nối ngay; muốn dùng lại phải ghép mã mới */
  async revokeSpeaker(propertyId: string, id: string, u: AuthUser) {
    const s = await this.prisma.announcementSpeaker.findFirst({ where: { id, propertyId, revokedAt: null } });
    if (!s) throw new NotFoundException('Không có máy loa này');
    await this.prisma.$transaction(async (tx) => {
      await tx.announcementSpeaker.update({ where: { id }, data: { secretHash: null, isActive: false, revokedAt: new Date(), revokedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'speaker.revoke', entity: 'announcement_speaker', entityId: id, after: { name: s.name } });
    });
    this.rt?.emit([`speaker:${id}`], 'speaker.revoked', { id });
    this.rt?.disconnectSpeaker(id);
    return { revoked: true };
  }

  /** Phát thử một câu ra đúng một máy loa (không ghi vào nhật ký thông báo) */
  async testSpeaker(propertyId: string, id: string, u: AuthUser) {
    const s = await this.prisma.announcementSpeaker.findFirst({ where: { id, propertyId, revokedAt: null, isActive: true } });
    if (!s) throw new NotFoundException('Không có máy loa này');
    const text = `Thử loa ${s.name}. Nếu nghe rõ câu này, loa đã sẵn sàng.`;
    this.rt?.emit([`speaker:${id}`], 'announce', { id: `test-${Date.now()}`, propertyId, department: 'ALL', departmentLabel: ANNOUNCE_DEPT_LABEL.ALL, text, urgent: false, repeatCount: 1, kind: 'MANUAL', autoType: null, sentAt: new Date().toISOString(), test: true } satisfies AnnouncePayload);
    await this.prisma.auditLog.create({ data: { actor: u.username, propertyId, action: 'speaker.test', entity: 'announcement_speaker', entityId: id } });
    return { sent: true, online: speakerOnline(s.lastSeenAt) };
  }

  // ------------------------------------------------------------ đọc tự động

  async rules(propertyId: string) {
    const rows = await this.prisma.voiceAutoRule.findMany({ where: { propertyId } });
    return VOICE_AUTO_TYPES.map((type) => {
      const r = rows.find((x) => x.type === type);
      const m = VOICE_AUTO_META[type];
      return { type, label: m.label, department: m.department, example: m.example, enabled: r?.enabled ?? false, updatedBy: r?.updatedBy ?? null, updatedAt: r?.updatedAt ?? null };
    });
  }

  async setRule(propertyId: string, type: VoiceAutoType, enabled: boolean, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.voiceAutoRule.upsert({ where: { propertyId_type: { propertyId, type } }, create: { propertyId, type, enabled, updatedBy: u.username }, update: { enabled, updatedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'voice.auto_rule', entity: 'voice_auto_rule', entityId: `${propertyId}:${type}`, after: { type, enabled } });
    });
    return this.rules(propertyId);
  }

  // ------------------------------------------------------------ máy loa (công khai, xác thực bằng khoá máy)

  /** Máy mới mở trang Loa thông báo: xin mã ghép 6 số và bí mật của máy (chỉ máy giữ bí mật) */
  async pairRequest(userAgent: string | undefined, now = new Date()) {
    if (!(await this.redis.rateLimit('speaker-pair', Number(process.env.SPEAKER_PAIR_RATE_PER_MIN ?? 30) || 30, 60))) throw new ConflictException('Quá nhiều máy đang xin mã ghép, thử lại sau một phút');
    await this.prisma.speakerPairRequest.deleteMany({ where: { claimedAt: null, expiresAt: { lt: new Date(now.getTime() - 86_400_000) } } });
    const open = await this.prisma.speakerPairRequest.count({ where: { claimedAt: null, expiresAt: { gt: now } } });
    if (open >= 200) throw new ConflictException('Quá nhiều mã ghép đang chờ, thử lại sau ít phút');
    const secret = newSpeakerSecret();
    for (let i = 0; i < 10; i++) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const clash = await this.prisma.speakerPairRequest.findFirst({ where: { code, claimedAt: null, expiresAt: { gt: now } }, select: { id: true } });
      if (clash) continue;
      const r = await this.prisma.speakerPairRequest.create({ data: { code, secretHash: hashSpeakerSecret(secret), expiresAt: new Date(now.getTime() + PAIR_CODE_TTL_MINUTES * 60_000), userAgent: userAgent?.slice(0, 300) || null } });
      return { requestId: r.id, code, secret, expiresAt: r.expiresAt };
    }
    throw new ConflictException('Không tạo được mã ghép, thử lại');
  }

  /** Máy loa hỏi mã ghép đã được quản lý nhận chưa (phải đưa đúng bí mật của máy) */
  async pairStatus(requestId: string, secret: string, now = new Date()) {
    const r = await this.prisma.speakerPairRequest.findUnique({ where: { id: requestId }, include: { speaker: true } });
    if (!r || !sameHash(r.secretHash, hashSpeakerSecret(secret))) throw new UnauthorizedException('Mã ghép không hợp lệ');
    if (r.speaker && r.speaker.isActive && r.speaker.secretHash) return { status: 'PAIRED' as const, speakerId: r.speaker.id };
    if (r.claimedAt) return { status: 'REVOKED' as const };
    if (r.expiresAt <= now) return { status: 'EXPIRED' as const };
    return { status: 'PENDING' as const, expiresAt: r.expiresAt };
  }

  async speakerAuth(key: unknown): Promise<SpeakerIdentity> {
    const s = await verifySpeakerKey(this.prisma, key);
    if (!s) throw new UnauthorizedException('SPEAKER_KEY_INVALID: máy loa chưa ghép hoặc đã bị thu hồi');
    return s;
  }

  async me(key: unknown) {
    const s = await this.speakerAuth(key);
    const p = await this.prisma.property.findUnique({ where: { id: s.propertyId }, select: { name: true } });
    return { id: s.id, name: s.name, propertyId: s.propertyId, propertyName: p?.name ?? s.propertyId, area: s.area, departments: s.departments, departmentLabels: s.departments.map((d) => ANNOUNCE_DEPT_LABEL[d as AnnouncementDepartment] ?? d) };
  }

  async heartbeat(key: unknown, dto: HeartbeatDto) {
    const s = await this.speakerAuth(key);
    await this.prisma.announcementSpeaker.update({ where: { id: s.id }, data: { lastSeenAt: new Date(), ...(dto.voiceName !== undefined ? { voiceName: dto.voiceName || null } : {}), ...(dto.voiceOk !== undefined ? { voiceOk: dto.voiceOk } : {}), ...(dto.userAgent ? { userAgent: dto.userAgent } : {}) } });
    return { ok: true, serverTime: new Date().toISOString() };
  }

  /** Thông báo máy này chưa nhận mà còn hạn (máy vừa nối lại mạng phát bù) */
  async pending(key: unknown, now = new Date()) {
    const s = await this.speakerAuth(key);
    const rows = await this.prisma.announcementDelivery.findMany({
      where: { speakerId: s.id, receivedAt: null, announcement: { status: AnnouncementStatus.SENT, expiresAt: { gt: now } } },
      include: { announcement: true },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });
    return rows.map((d) => payloadOf(d.announcement, s.area === 'GUEST' ? d.announcement.publicText ?? '' : d.announcement.text)).filter((p) => p.text);
  }

  async ack(key: unknown, announcementId: string, played: boolean) {
    const s = await this.speakerAuth(key);
    const now = new Date();
    const d = await this.prisma.announcementDelivery.findUnique({ where: { announcementId_speakerId: { announcementId, speakerId: s.id } } });
    if (!d) throw new ForbiddenException('Thông báo này không gửi tới máy loa này');
    await this.prisma.announcementDelivery.update({ where: { id: d.id }, data: { receivedAt: d.receivedAt ?? now, ...(played && !d.playedAt ? { playedAt: now } : {}) } });
    await this.prisma.announcementSpeaker.update({ where: { id: s.id }, data: { lastSeenAt: now } });
    return { ok: true };
  }
}

function normDepts(ds: string[]): AnnouncementDepartment[] {
  const set = [...new Set(ds)] as AnnouncementDepartment[];
  return set.includes('ALL') ? ['ALL'] : set;
}

function payloadOf(a: Announcement, text: string): AnnouncePayload {
  return { id: a.id, propertyId: a.propertyId, department: a.department, departmentLabel: ANNOUNCE_DEPT_LABEL[a.department], text, urgent: a.urgent, repeatCount: a.repeatCount, kind: a.kind, autoType: a.autoType, sentAt: (a.sentAt ?? a.createdAt).toISOString() };
}

function view(a: Announcement) {
  return {
    id: a.id, kind: a.kind, autoType: a.autoType, autoLabel: a.autoType ? (VOICE_AUTO_META[a.autoType as VoiceAutoType]?.label ?? a.autoType) : null,
    department: a.department, departmentLabel: ANNOUNCE_DEPT_LABEL[a.department], text: a.text, toGuestArea: a.publicText !== null, urgent: a.urgent, repeatCount: a.repeatCount,
    status: a.status, scheduledAt: a.scheduledAt, sentAt: a.sentAt, createdBy: a.createdBy, createdAt: a.createdAt, cancelledBy: a.cancelledBy, cancelledAt: a.cancelledAt,
  };
}
