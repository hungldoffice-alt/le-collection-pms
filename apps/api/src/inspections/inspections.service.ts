import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { InspectionFrequency, InspectionResult, MediaCategory, MediaStatus, Prisma } from '@lc/db';
import {
  DEFAULT_INSPECTION_LIMITS, INSPECTION_CHECKLIST, INSPECTION_KIND_LABEL, evaluateInspectionReadings, fmtDateTime, inspectionPeriodKey, inspectionPeriodRange, previousInspectionPeriod,
  type InspectionLimits,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import type { CheckpointDto, CheckpointUpdateDto, InspectionLogDto, InspectionLogQuery } from './dto';

const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && process.env[k] !== '' && process.env[k] !== undefined ? v : d;
};
export const inspectionLimits = (): InspectionLimits => ({
  poolPhMin: envNum('INSPECTION_POOL_PH_MIN', DEFAULT_INSPECTION_LIMITS.poolPhMin),
  poolPhMax: envNum('INSPECTION_POOL_PH_MAX', DEFAULT_INSPECTION_LIMITS.poolPhMax),
  poolChlorineMin: envNum('INSPECTION_POOL_CL_MIN', DEFAULT_INSPECTION_LIMITS.poolChlorineMin),
  poolChlorineMax: envNum('INSPECTION_POOL_CL_MAX', DEFAULT_INSPECTION_LIMITS.poolChlorineMax),
  generatorFuelMinPct: envNum('INSPECTION_GEN_FUEL_MIN_PCT', DEFAULT_INSPECTION_LIMITS.generatorFuelMinPct),
});
const photoMaxAgeMs = () => envNum('INSPECTION_PHOTO_MAX_AGE_MIN', 30) * 60_000;
const newToken = () => randomBytes(18).toString('base64url');

/**
 * Phase 83: kiểm tra PCCC / thiết bị bằng QR. Nhân viên quét tem QR dán tại điểm (mã bí mật), chụp ảnh ngay lúc đó (máy chủ đóng dấu
 * thời gian, ảnh phải do chính người kiểm tải lên trong INSPECTION_PHOTO_MAX_AGE_MIN phút), ghi số đo. Số đo ngoài ngưỡng tự thành
 * BẤT THƯỜNG. Bất thường và bỏ sót kỳ kiểm tra => cảnh báo cho quản lý (màn hình + webhook), mỗi điểm mỗi kỳ một lần.
 */
@Injectable()
export class InspectionsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Inspections');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly media: MediaService,
    private readonly redis: RedisService,
    @Optional() private readonly realtime?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = envNum('INSPECTION_SCAN_INTERVAL_MS', 15 * 60_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scanMissed().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- danh mục điểm kiểm tra ----------
  async checkpoints(propertyId: string, withToken: boolean) {
    const rows = await this.prisma.inspectionCheckpoint.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { kind: 'asc' }, { code: 'asc' }] });
    return rows.map((c) => ({ ...c, qrToken: withToken ? c.qrToken : undefined, kindLabel: INSPECTION_KIND_LABEL[c.kind] }));
  }

  async createCheckpoint(propertyId: string, dto: CheckpointDto, u: AuthUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const c = await tx.inspectionCheckpoint.create({
          data: { propertyId, code: dto.code, name: dto.name.trim(), kind: dto.kind, location: dto.location?.trim() || null, frequency: dto.frequency ?? InspectionFrequency.DAILY, requiresPhoto: dto.requiresPhoto ?? true, qrToken: newToken(), createdBy: u.username },
        });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'inspection.checkpoint.create', entity: 'inspection_checkpoint', entityId: c.id, after: { code: c.code, name: c.name, kind: c.kind, frequency: c.frequency } });
        return c;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Mã điểm kiểm tra đã có ở cơ sở này');
      throw e;
    }
  }

  private async cp(propertyId: string, id: string) {
    const c = await this.prisma.inspectionCheckpoint.findFirst({ where: { id, propertyId } });
    if (!c) throw new NotFoundException('Không tìm thấy điểm kiểm tra');
    return c;
  }

  async updateCheckpoint(propertyId: string, id: string, dto: CheckpointUpdateDto, u: AuthUser) {
    const c = await this.cp(propertyId, id);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.inspectionCheckpoint.update({ where: { id }, data: { name: dto.name?.trim(), location: dto.location === undefined ? undefined : dto.location.trim() || null, frequency: dto.frequency, requiresPhoto: dto.requiresPhoto, isActive: dto.isActive } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'inspection.checkpoint.update', entity: 'inspection_checkpoint', entityId: id, before: { name: c.name, frequency: c.frequency, requiresPhoto: c.requiresPhoto, isActive: c.isActive }, after: dto });
      return r;
    });
  }

  /** Tem bị bóc / chụp lại: đổi mã, tem cũ hết tác dụng */
  async rotateQr(propertyId: string, id: string, u: AuthUser) {
    await this.cp(propertyId, id);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.inspectionCheckpoint.update({ where: { id }, data: { qrToken: newToken() } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'inspection.checkpoint.rotate_qr', entity: 'inspection_checkpoint', entityId: id });
      return r;
    });
  }

  // ---------- quét QR và ghi kết quả ----------
  private async byToken(token: string, u: AuthUser) {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw new NotFoundException('Mã QR không hợp lệ');
    const c = await this.prisma.inspectionCheckpoint.findUnique({ where: { qrToken: token } });
    if (!c || !c.isActive) throw new NotFoundException('Mã QR không hợp lệ hoặc điểm đã ngừng theo dõi');
    if (!hasPerm(u, 'HK.INSPECT', c.propertyId)) throw new ForbiddenException('Bạn không có quyền kiểm tra ở cơ sở này');
    return c;
  }

  async scan(token: string, u: AuthUser, now = new Date()) {
    const c = await this.byToken(token, u);
    const periodKey = inspectionPeriodKey(c.frequency, now);
    const done = await this.prisma.inspectionLog.findFirst({ where: { checkpointId: c.id, periodKey }, orderBy: { checkedAt: 'desc' }, select: { checkedAt: true, checkedBy: true, result: true } });
    return {
      checkpoint: { id: c.id, propertyId: c.propertyId, code: c.code, name: c.name, kind: c.kind, kindLabel: INSPECTION_KIND_LABEL[c.kind], location: c.location, frequency: c.frequency, requiresPhoto: c.requiresPhoto, lastCheckedAt: c.lastCheckedAt, lastResult: c.lastResult },
      checklist: INSPECTION_CHECKLIST[c.kind],
      limits: inspectionLimits(),
      periodKey,
      doneThisPeriod: done,
    };
  }

  async uploadPhoto(token: string, file: { buffer: Buffer } | undefined, u: AuthUser) {
    const c = await this.byToken(token, u);
    const m = await this.media.store(c.propertyId, file, { category: 'INSPECTION', title: `${c.code} ${fmtDateTime(new Date())}`, status: MediaStatus.APPROVED }, u);
    return { photoAssetId: m.id, takenAt: m.createdAt };
  }

  async record(token: string, dto: InspectionLogDto, u: AuthUser, now = new Date()) {
    const c = await this.byToken(token, u);
    if (c.requiresPhoto && !dto.photoAssetId) throw new BadRequestException('Điểm này bắt buộc chụp ảnh tại chỗ');
    if (dto.photoAssetId) {
      const p = await this.prisma.mediaAsset.findFirst({ where: { id: dto.photoAssetId, propertyId: c.propertyId, category: MediaCategory.INSPECTION } });
      if (!p) throw new BadRequestException('Ảnh kiểm tra không hợp lệ');
      if (p.uploadedBy !== u.username) throw new BadRequestException('Ảnh phải do chính người kiểm chụp');
      if (now.getTime() - p.createdAt.getTime() > photoMaxAgeMs()) throw new BadRequestException('Ảnh chụp đã quá lâu, hãy chụp lại tại điểm kiểm tra');
      const used = await this.prisma.inspectionLog.findFirst({ where: { photoAssetId: p.id }, select: { id: true } });
      if (used) throw new ConflictException('Ảnh này đã dùng cho một lần kiểm tra khác');
    }
    const ev = evaluateInspectionReadings(c.kind, dto.readings, inspectionLimits());
    if (ev.missing.length) throw new BadRequestException(`Thiếu số đo bắt buộc: ${ev.missing.join(', ')}`);
    const failed = (dto.failedItems ?? []).map((s) => s.trim()).filter(Boolean);
    const issues = [...ev.issues, ...failed.map((f) => `Không đạt: ${f}`)];
    // Số đo ngoài ngưỡng hoặc có mục không đạt thì luôn là bất thường, dù người kiểm chọn "Bình thường"
    const result = issues.length || dto.result === 'ABNORMAL' ? InspectionResult.ABNORMAL : InspectionResult.OK;
    if (result === InspectionResult.ABNORMAL && !issues.length && !dto.notes?.trim()) throw new BadRequestException('Bất thường: ghi rõ mục không đạt hoặc mô tả');
    const periodKey = inspectionPeriodKey(c.frequency, now);
    const out = await this.prisma.$transaction(async (tx) => {
      const l = await tx.inspectionLog.create({
        data: { checkpointId: c.id, propertyId: c.propertyId, periodKey, result, qrVerified: true, photoAssetId: dto.photoAssetId ?? null, readings: (dto.readings as Prisma.InputJsonValue) ?? undefined, issues, notes: dto.notes?.trim() || null, checkedBy: u.username, checkedAt: now },
      });
      await tx.inspectionCheckpoint.update({ where: { id: c.id }, data: { lastCheckedAt: now, lastResult: result } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'inspection.log', entity: 'inspection_log', entityId: l.id, after: { checkpoint: c.code, result, periodKey, issues } });
      let alert = null;
      if (result === InspectionResult.ABNORMAL) {
        const r = await tx.inspectionAlert.createManyAndReturn({ data: [{ propertyId: c.propertyId, checkpointId: c.id, kind: 'ABNORMAL', periodKey, logId: l.id, message: `${INSPECTION_KIND_LABEL[c.kind]} ${c.code} (${c.name}) bất thường: ${(issues.length ? issues : [dto.notes!.trim()]).join('; ')}` }], skipDuplicates: true });
        alert = r[0] ?? null;
      }
      return { log: l, alert };
    });
    if (out.alert) await this.notify(out.alert, c);
    return { ...out.log, alertId: out.alert?.id ?? null };
  }

  // ---------- bảng theo dõi, lịch sử, cảnh báo ----------
  async board(propertyId: string, now = new Date()) {
    const cps = await this.prisma.inspectionCheckpoint.findMany({ where: { propertyId, isActive: true }, orderBy: [{ kind: 'asc' }, { code: 'asc' }] });
    const keys = cps.map((c) => ({ id: c.id, key: inspectionPeriodKey(c.frequency, now) }));
    const logs = keys.length ? await this.prisma.inspectionLog.findMany({ where: { OR: keys.map((k) => ({ checkpointId: k.id, periodKey: k.key })) }, orderBy: { checkedAt: 'desc' }, select: { checkpointId: true, result: true, checkedAt: true, checkedBy: true } }) : [];
    const open = await this.prisma.inspectionAlert.findMany({ where: { propertyId, ackedAt: null }, orderBy: { createdAt: 'desc' }, take: 200, include: { checkpoint: { select: { code: true, name: true, kind: true } } } });
    const rows = cps.map((c) => {
      const k = keys.find((x) => x.id === c.id)!.key;
      const l = logs.find((x) => x.checkpointId === c.id);
      const range = inspectionPeriodRange(c.frequency, now);
      return { id: c.id, code: c.code, name: c.name, kind: c.kind, kindLabel: INSPECTION_KIND_LABEL[c.kind], location: c.location, frequency: c.frequency, periodKey: k, periodEnd: range.end, done: l ?? null, lastCheckedAt: c.lastCheckedAt, lastResult: c.lastResult, openAlerts: open.filter((a) => a.checkpointId === c.id).length };
    });
    return { now, rows, summary: { total: rows.length, done: rows.filter((r) => r.done).length, abnormal: rows.filter((r) => r.done?.result === 'ABNORMAL').length, openAlerts: open.length }, alerts: open };
  }

  async logs(propertyId: string, q: InspectionLogQuery) {
    const from = q.from ? new Date(`${q.from}T00:00:00+07:00`) : new Date(Date.now() - 30 * 86400_000);
    const to = q.to ? new Date(`${q.to}T23:59:59.999+07:00`) : new Date();
    return this.prisma.inspectionLog.findMany({
      where: { propertyId, checkedAt: { gte: from, lte: to }, ...(q.checkpointId ? { checkpointId: q.checkpointId } : {}), ...(q.result ? { result: q.result as InspectionResult } : {}) },
      orderBy: { checkedAt: 'desc' },
      take: 2000,
      include: { checkpoint: { select: { code: true, name: true, kind: true, location: true } } },
    });
  }

  async ack(propertyId: string, id: string, note: string, u: AuthUser) {
    const a = await this.prisma.inspectionAlert.findFirst({ where: { id, propertyId } });
    if (!a) throw new NotFoundException('Không tìm thấy cảnh báo');
    if (a.ackedAt) throw new ConflictException('Cảnh báo đã được xử lý');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.inspectionAlert.update({ where: { id }, data: { ackedBy: u.username, ackedAt: new Date(), ackNote: note.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'inspection.alert.ack', entity: 'inspection_alert', entityId: id, after: { kind: a.kind, periodKey: a.periodKey, note } });
      return r;
    });
  }

  /** Quét kỳ vừa kết thúc: điểm nào không có lần kiểm tra => cảnh báo BỎ SÓT (một lần mỗi kỳ) */
  async scanMissed(now = new Date(), propertyId?: string) {
    const unlock = await this.redis.tryLock('inspection-missed-scan', 120_000);
    if (!unlock) return { created: 0, busy: true };
    try {
      const cps = await this.prisma.inspectionCheckpoint.findMany({ where: { isActive: true, ...(propertyId ? { propertyId } : {}) } });
      let created = 0;
      for (const c of cps) {
        const prev = previousInspectionPeriod(c.frequency, now);
        if (c.createdAt > prev.start) continue; // điểm tạo giữa kỳ: chưa tính bỏ sót kỳ đó
        const has = await this.prisma.inspectionLog.findFirst({ where: { checkpointId: c.id, periodKey: prev.key }, select: { id: true } });
        if (has) continue;
        const r = await this.prisma.inspectionAlert.createManyAndReturn({ data: [{ propertyId: c.propertyId, checkpointId: c.id, kind: 'MISSED', periodKey: prev.key, message: `Bỏ sót kiểm tra ${INSPECTION_KIND_LABEL[c.kind]} ${c.code} (${c.name}) kỳ ${prev.key}` }], skipDuplicates: true });
        if (!r.length) continue;
        created++;
        await this.notify(r[0], c);
      }
      return { created };
    } finally {
      await unlock();
    }
  }

  private async notify(a: { id: string; propertyId: string; kind: string; periodKey: string; message: string }, c: { code: string; name: string; kind: string; location: string | null }) {
    const payload = { id: a.id, propertyId: a.propertyId, kind: a.kind, periodKey: a.periodKey, checkpoint: { code: c.code, name: c.name, kind: c.kind, location: c.location }, message: a.message };
    try {
      this.realtime?.emit([`property:${a.propertyId}`], 'inspection.alert', payload);
    } catch {
      /* realtime không bắt buộc */
    }
    const url = process.env.INSPECTION_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
    if (!url) return;
    try {
      const ok = await this.hooks?.enqueue('inspection.alert', url, { ...payload, severity: a.kind === 'ABNORMAL' || c.kind === 'FIRE_ALARM' ? 'HIGH' : 'MEDIUM', title: a.message });
      if (ok) await this.prisma.inspectionAlert.update({ where: { id: a.id }, data: { notifiedAt: new Date() } });
    } catch (e) {
      this.log.warn(`Không gửi được cảnh báo kiểm tra: ${(e as Error).message}`);
    }
  }
}
