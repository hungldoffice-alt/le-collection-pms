import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { CapaSeverity, CapaStatus, MediaStatus, Prisma, QaAuditStatus } from '@lc/db';
import { addDays, CAPA_DUE_DAYS, capaSeverity, fromDbDate, hasRooms, isQaZone, qaScore, toDbDate, type CapaSeverityCode, type IsoDate } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { MediaService } from '../media/media.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { CapaReopenDto, CapaResolveDto, QaScoreDto, QaStartDto, QaTemplateDto } from './dto';

const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) && v >= 0 ? v : d;
};
/** Ngưỡng điểm tiêu chí: dưới ngưỡng thì tự tạo phiếu khắc phục (mặc định 85) */
export const qaThreshold = () => Math.min(100, envNum('QA_CAPA_THRESHOLD_PCT', 85));
export const capaDueDays = (): Record<CapaSeverityCode, number> => ({
  CRITICAL: envNum('QA_CAPA_DAYS_CRITICAL', CAPA_DUE_DAYS.CRITICAL),
  MAJOR: envNum('QA_CAPA_DAYS_MAJOR', CAPA_DUE_DAYS.MAJOR),
  MINOR: envNum('QA_CAPA_DAYS_MINOR', CAPA_DUE_DAYS.MINOR),
});
/** Hôm nay theo giờ Việt Nam */
export const vnToday = (now = new Date()): IsoDate => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));

/**
 * Phase 119: kiểm định chất lượng thương hiệu theo khu vực (sảnh, phòng khách, cảnh quan, spa, nhà hàng, xưởng giặt) có trọng số
 * và ảnh, dùng chung một bộ tiêu chuẩn cho mọi cơ sở. Nộp lượt kiểm thì khoá điểm và tự tạo phiếu khắc phục / phòng ngừa (CAPA)
 * cho mỗi tiêu chí dưới ngưỡng, hạn theo mức độ. Khắc phục xong phải có nguyên nhân, cách sửa, cách phòng ngừa và ảnh;
 * người khác (không phải người khắc phục) kiểm lại đạt mới đóng. Điểm kiểm và tỉ lệ khắc phục đúng hạn vào KPI quản lý cơ sở.
 */
@Injectable()
export class QaService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(QaService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly media: MediaService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground()) return;
    const every = Number(process.env.QA_CAPA_SCAN_MS ?? 3_600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scanOverdue().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ------------------------------------------------------------ bộ tiêu chuẩn

  async templates() {
    const rows = await this.prisma.qaTemplate.findMany({ include: { items: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }, _count: { select: { audits: true } } }, orderBy: [{ isActive: 'desc' }, { code: 'asc' }] });
    return rows.map((t) => ({ id: t.id, code: t.code, name: t.name, version: t.version, isActive: t.isActive, createdBy: t.createdBy, createdAt: t.createdAt, audits: t._count.audits, items: t.items.map((i) => ({ id: i.id, zone: i.zone, code: i.code, label: i.label, weight: i.weight, photoRequired: i.photoRequired })) }));
  }

  /** Tạo bộ tiêu chuẩn (hoặc bản mới thay bản cũ: bản cũ tắt, lượt kiểm cũ giữ nguyên tiêu chí lúc kiểm) */
  async createTemplate(dto: QaTemplateDto, u: AuthUser) {
    const codes = dto.items.map((i) => i.code);
    if (new Set(codes).size !== codes.length) throw new BadRequestException('Mã tiêu chí bị trùng');
    for (const i of dto.items) if (!isQaZone(i.zone)) throw new BadRequestException(`Khu vực không hợp lệ: ${i.zone}`);
    if (await this.prisma.qaTemplate.findUnique({ where: { code: dto.code } })) throw new ConflictException(`Đã có bộ tiêu chuẩn mã ${dto.code}`);
    const old = dto.replacesId ? await this.prisma.qaTemplate.findUnique({ where: { id: dto.replacesId } }) : null;
    if (dto.replacesId && !old) throw new NotFoundException('Không có bộ tiêu chuẩn cần thay');
    return this.prisma.$transaction(async (tx) => {
      const t = await tx.qaTemplate.create({ data: { code: dto.code, name: dto.name.trim(), version: old ? old.version + 1 : 1, createdBy: u.username } });
      await tx.qaTemplateItem.createMany({ data: dto.items.map((i, n) => ({ templateId: t.id, zone: i.zone, code: i.code, label: i.label.trim(), weight: i.weight, photoRequired: !!i.photoRequired, sortOrder: n + 1 })) });
      if (old) await tx.qaTemplate.update({ where: { id: old.id }, data: { isActive: false } });
      await this.audit.log(tx, { actor: u.username, action: 'qa.template', entity: 'qa_template', entityId: t.id, after: { code: t.code, version: t.version, items: dto.items.length, replaces: old?.code ?? null } });
      return { id: t.id, code: t.code, version: t.version, items: dto.items.length };
    });
  }

  // ------------------------------------------------------------ lượt kiểm

  private assertPerm(u: AuthUser, code: string, propertyId: string) {
    if (!hasPerm(u, code, propertyId)) throw new ForbiddenException(`Bạn chưa được cấp quyền ${code} tại ${propertyId}`);
  }

  async audits(propertyId: string, from?: string, to?: string) {
    const rows = await this.prisma.qaAudit.findMany({
      where: { propertyId, ...(from || to ? { auditDate: { ...(from ? { gte: toDbDate(from) } : {}), ...(to ? { lte: toDbDate(to) } : {}) } } : {}) },
      include: { template: { select: { code: true, version: true } }, _count: { select: { capas: true } } },
      orderBy: [{ auditDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    return rows.map((a) => ({ id: a.id, auditDate: fromDbDate(a.auditDate), auditor: a.auditor, status: a.status, score: num(a.score), zoneScores: a.zoneScores, template: `${a.template.code} v${a.template.version}`, capas: a._count.capas, submittedAt: a.submittedAt }));
  }

  async auditDetail(id: string, u?: AuthUser) {
    const a = await this.prisma.qaAudit.findUnique({ where: { id }, include: { template: { select: { code: true, name: true, version: true } }, items: true, capas: true } });
    if (!a) throw new NotFoundException('Không có lượt kiểm');
    if (u && !hasPerm(u, 'QA.AUDIT', a.propertyId) && !hasPerm(u, 'QA.CAPA', a.propertyId)) throw new ForbiddenException(`Bạn không xem được lượt kiểm của ${a.propertyId}`);
    const codes = new Map((await this.prisma.qaTemplateItem.findMany({ where: { id: { in: a.items.map((i) => i.templateItemId) } }, select: { id: true, code: true, sortOrder: true } })).map((x) => [x.id, x]));
    const items = a.items
      .map((i) => ({ id: i.id, code: codes.get(i.templateItemId)?.code ?? '', sort: codes.get(i.templateItemId)?.sortOrder ?? 0, zone: i.zone, label: i.label, weight: i.weight, photoRequired: i.photoRequired, score: i.score, notApplicable: i.notApplicable, note: i.note, photoId: i.photoId, capaId: a.capas.find((c) => c.auditItemId === i.id)?.id ?? null }))
      .sort((x, y) => x.sort - y.sort);
    return {
      id: a.id, propertyId: a.propertyId, auditDate: fromDbDate(a.auditDate), auditor: a.auditor, status: a.status, score: num(a.score), zoneScores: a.zoneScores, note: a.note, submittedAt: a.submittedAt,
      template: a.template, threshold: qaThreshold(), items,
      capas: a.capas.map((c) => ({ id: c.id, title: c.title, zone: c.zone, score: c.score, severity: c.severity, dueDate: fromDbDate(c.dueDate), status: c.status })),
    };
  }

  /** Bắt đầu lượt kiểm: chép tiêu chí của bộ tiêu chuẩn đang dùng (sau này đổi bộ tiêu chuẩn không ảnh hưởng lượt đã kiểm) */
  async start(propertyId: string, dto: QaStartDto, u: AuthUser) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true } });
    if (!p) throw new NotFoundException('Không có cơ sở ' + propertyId);
    const t = await this.prisma.qaTemplate.findUnique({ where: { id: dto.templateId }, include: { items: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] } } });
    if (!t || !t.isActive) throw new NotFoundException('Bộ tiêu chuẩn không còn dùng');
    const date = dto.auditDate ?? vnToday();
    if (date > vnToday()) throw new BadRequestException('Ngày kiểm không được sau hôm nay');
    if (date < addDays(vnToday(), -30)) throw new BadRequestException('Ngày kiểm quá 30 ngày trước');
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.qaAudit.create({ data: { propertyId, templateId: t.id, auditDate: toDbDate(date), auditor: u.username, note: dto.note?.trim() || null } });
      await tx.qaAuditItem.createMany({ data: t.items.map((i) => ({ auditId: a.id, templateItemId: i.id, zone: i.zone, label: i.label, weight: i.weight, photoRequired: i.photoRequired })) });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'qa.audit_start', entity: 'qa_audit', entityId: a.id, after: { template: `${t.code} v${t.version}`, auditDate: date, items: t.items.length } });
      return { id: a.id };
    });
  }

  private async draft(tx: Tx, id: string, u: AuthUser) {
    const a = await tx.qaAudit.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không có lượt kiểm');
    this.assertPerm(u, 'QA.AUDIT', a.propertyId);
    if (a.status !== QaAuditStatus.DRAFT) throw new ConflictException({ statusCode: 409, code: 'QA_AUDIT_SUBMITTED', message: 'Lượt kiểm đã nộp, không sửa được' });
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'qa:' + id}))`;
    return a;
  }

  private async assertPhoto(tx: Tx, propertyId: string, photoId: string) {
    const m = await tx.mediaAsset.findFirst({ where: { id: photoId, propertyId, category: 'QA' }, select: { id: true } });
    if (!m) throw new BadRequestException('Ảnh kiểm tra không hợp lệ (phải tải lên tại cơ sở này)');
  }

  /** Chấm điểm (0–100), không áp dụng, ghi chú, ảnh cho các tiêu chí của lượt kiểm còn nháp */
  async score(id: string, dto: QaScoreDto, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const a = await this.draft(tx, id, u);
      const items = new Map((await tx.qaAuditItem.findMany({ where: { auditId: id } })).map((i) => [i.id, i]));
      for (const x of dto.items) {
        const cur = items.get(x.id);
        if (!cur) throw new BadRequestException('Tiêu chí không thuộc lượt kiểm này');
        if (x.notApplicable && x.score !== undefined && x.score !== null) throw new BadRequestException(`"${cur.label}": không áp dụng thì không chấm điểm`);
        if (x.photoId) await this.assertPhoto(tx, a.propertyId, x.photoId);
        await tx.qaAuditItem.update({
          where: { id: x.id },
          data: {
            ...(x.notApplicable !== undefined ? { notApplicable: x.notApplicable, ...(x.notApplicable ? { score: null } : {}) } : {}),
            ...(x.score !== undefined ? { score: x.score, ...(x.score !== null ? { notApplicable: false } : {}) } : {}),
            ...(x.note !== undefined ? { note: x.note?.trim() || null } : {}),
            ...(x.photoId !== undefined ? { photoId: x.photoId } : {}),
          },
        });
      }
    });
    return this.auditDetail(id);
  }

  /** Ảnh kiểm tra / ảnh khắc phục: riêng tư, không hiện trên web đặt phòng */
  async uploadPhoto(propertyId: string, file: { buffer: Buffer; originalname?: string } | undefined, title: string | undefined, u: AuthUser) {
    const m = await this.media.store(propertyId, file, { category: 'QA', title: (title ?? 'Ảnh kiểm tra chất lượng').slice(0, 120), status: MediaStatus.APPROVED }, u);
    return { photoId: m.id };
  }

  /** Bỏ lượt kiểm nháp (chưa nộp) */
  async discard(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const a = await this.draft(tx, id, u);
      await tx.qaAuditItem.deleteMany({ where: { auditId: id } });
      await tx.qaAudit.delete({ where: { id } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'qa.audit_discard', entity: 'qa_audit', entityId: id, after: { auditDate: fromDbDate(a.auditDate) } });
      return { id, discarded: true };
    });
  }

  /**
   * Nộp lượt kiểm: mọi tiêu chí phải chấm hoặc ghi không áp dụng; tiêu chí bắt buộc ảnh phải có ảnh; tiêu chí dưới ngưỡng phải
   * ghi phát hiện và có ảnh. Khoá điểm, tính điểm có trọng số theo khu, tạo phiếu khắc phục cho từng tiêu chí dưới ngưỡng.
   */
  async submit(id: string, u: AuthUser) {
    const threshold = qaThreshold();
    const due = capaDueDays();
    const out = await this.prisma.$transaction(async (tx) => {
      const a = await this.draft(tx, id, u);
      const items = await tx.qaAuditItem.findMany({ where: { auditId: id } });
      const missing = items.filter((i) => !i.notApplicable && i.score === null);
      if (missing.length) throw new BadRequestException(`Còn ${missing.length} tiêu chí chưa chấm: ${missing.slice(0, 5).map((i) => i.label).join('; ')}`);
      const noPhoto = items.filter((i) => !i.notApplicable && !i.photoId && (i.photoRequired || (i.score as number) < threshold));
      if (noPhoto.length) throw new BadRequestException(`Cần ảnh cho: ${noPhoto.slice(0, 5).map((i) => i.label).join('; ')}`);
      const noNote = items.filter((i) => !i.notApplicable && (i.score as number) < threshold && !(i.note && i.note.trim().length >= 5));
      if (noNote.length) throw new BadRequestException(`Tiêu chí dưới ${threshold} điểm cần ghi phát hiện (ít nhất 5 ký tự): ${noNote.slice(0, 5).map((i) => i.label).join('; ')}`);
      const s = qaScore(items.map((i) => ({ zone: i.zone, weight: i.weight, score: i.score, notApplicable: i.notApplicable })));
      if (s.score === null) throw new BadRequestException('Không có tiêu chí nào được chấm');
      const today = vnToday();
      const capas: Prisma.CapaActionCreateManyInput[] = [];
      for (const i of items) {
        if (i.notApplicable) continue;
        const sev = capaSeverity(i.score as number, threshold);
        if (!sev) continue;
        capas.push({ propertyId: a.propertyId, auditId: id, auditItemId: i.id, zone: i.zone, title: i.label, finding: i.note?.trim() ?? null, score: i.score as number, severity: sev as CapaSeverity, dueDate: toDbDate(addDays(today, due[sev])) });
      }
      await tx.qaAudit.update({ where: { id }, data: { status: QaAuditStatus.SUBMITTED, score: new Prisma.Decimal(s.score), zoneScores: s.zones as unknown as Prisma.InputJsonValue, submittedAt: new Date() } });
      if (capas.length) await tx.capaAction.createMany({ data: capas });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'qa.audit_submit', entity: 'qa_audit', entityId: id, after: { score: s.score, zones: s.zones, capas: capas.length, threshold } });
      return { propertyId: a.propertyId, score: s.score, capas: capas.length };
    });
    if (out.capas) this.rt?.emit([`property:${out.propertyId}`], 'qa.capa', { propertyId: out.propertyId, auditId: id, created: out.capas });
    return { id, score: out.score, capasCreated: out.capas };
  }

  // ------------------------------------------------------------ phiếu khắc phục (CAPA)

  async capas(propertyId: string, status?: string) {
    const today = vnToday();
    const rows = await this.prisma.capaAction.findMany({
      where: { propertyId, ...(status && (Object.values(CapaStatus) as string[]).includes(status) ? { status: status as CapaStatus } : {}) },
      include: { audit: { select: { auditDate: true } } },
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
      take: 300,
    });
    const view = rows.map((c) => ({
      id: c.id, auditId: c.auditId, auditDate: fromDbDate(c.audit.auditDate), zone: c.zone, title: c.title, finding: c.finding, score: c.score, severity: c.severity, dueDate: fromDbDate(c.dueDate), status: c.status,
      overdue: c.status === CapaStatus.OPEN && fromDbDate(c.dueDate) < today,
      rootCause: c.rootCause, correctiveAction: c.correctiveAction, preventiveAction: c.preventiveAction, evidencePhotoId: c.evidencePhotoId,
      resolvedBy: c.resolvedBy, resolvedAt: c.resolvedAt, verifiedBy: c.verifiedBy, verifiedAt: c.verifiedAt, reopenCount: c.reopenCount, reopenNote: c.reopenNote,
    }));
    return { propertyId, today, summary: { open: view.filter((c) => c.status === CapaStatus.OPEN).length, overdue: view.filter((c) => c.overdue).length, awaitingVerify: view.filter((c) => c.status === CapaStatus.RESOLVED).length }, rows: view };
  }

  private async capa(tx: Tx, id: string) {
    const c = await tx.capaAction.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không có phiếu khắc phục');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'capa:' + id}))`;
    return (await tx.capaAction.findUnique({ where: { id } }))!;
  }

  /** Ghi khắc phục: nguyên nhân gốc, cách sửa, cách phòng ngừa, ảnh sau khi sửa */
  async resolve(id: string, dto: CapaResolveDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.capa(tx, id);
      this.assertPerm(u, 'QA.CAPA', c.propertyId);
      if (c.status !== CapaStatus.OPEN) throw new ConflictException({ statusCode: 409, code: 'CAPA_NOT_OPEN', message: 'Phiếu không ở trạng thái đang khắc phục' });
      await this.assertPhoto(tx, c.propertyId, dto.evidencePhotoId);
      const out = await tx.capaAction.update({ where: { id }, data: { status: CapaStatus.RESOLVED, rootCause: dto.rootCause.trim(), correctiveAction: dto.correctiveAction.trim(), preventiveAction: dto.preventiveAction.trim(), evidencePhotoId: dto.evidencePhotoId, resolvedBy: u.username, resolvedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'qa.capa_resolve', entity: 'capa_action', entityId: id, after: { title: c.title, dueDate: fromDbDate(c.dueDate), onTime: vnToday() <= fromDbDate(c.dueDate) } });
      return { id, status: out.status };
    });
  }

  /** Kiểm lại đạt: người kiểm lại khác người khắc phục; đạt thì khoá phiếu */
  async verify(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.capa(tx, id);
      this.assertPerm(u, 'QA.CAPA.VERIFY', c.propertyId);
      if (c.status !== CapaStatus.RESOLVED) throw new ConflictException({ statusCode: 409, code: 'CAPA_NOT_RESOLVED', message: 'Chỉ kiểm lại phiếu đã ghi khắc phục' });
      if (c.resolvedBy === u.username) throw new ConflictException({ statusCode: 409, code: 'CAPA_SELF_VERIFY', message: 'Người khắc phục không tự kiểm lại phiếu của mình' });
      const out = await tx.capaAction.update({ where: { id }, data: { status: CapaStatus.VERIFIED, verifiedBy: u.username, verifiedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'qa.capa_verify', entity: 'capa_action', entityId: id, after: { title: c.title, resolvedBy: c.resolvedBy } });
      return { id, status: out.status };
    });
  }

  /** Kiểm lại chưa đạt: mở lại phiếu (hạn giữ nguyên), ghi lý do */
  async reopen(id: string, dto: CapaReopenDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.capa(tx, id);
      this.assertPerm(u, 'QA.CAPA.VERIFY', c.propertyId);
      if (c.status !== CapaStatus.RESOLVED) throw new ConflictException({ statusCode: 409, code: 'CAPA_NOT_RESOLVED', message: 'Chỉ mở lại phiếu đã ghi khắc phục' });
      if (c.resolvedBy === u.username) throw new ConflictException({ statusCode: 409, code: 'CAPA_SELF_VERIFY', message: 'Người khắc phục không tự kiểm lại phiếu của mình' });
      const out = await tx.capaAction.update({ where: { id }, data: { status: CapaStatus.OPEN, reopenCount: c.reopenCount + 1, reopenNote: dto.note.trim(), resolvedBy: null, resolvedAt: null } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'qa.capa_reopen', entity: 'capa_action', entityId: id, before: { rootCause: c.rootCause, correctiveAction: c.correctiveAction, preventiveAction: c.preventiveAction, evidencePhotoId: c.evidencePhotoId, resolvedBy: c.resolvedBy }, after: { note: dto.note.trim(), reopenCount: out.reopenCount } });
      return { id, status: out.status, reopenCount: out.reopenCount };
    });
  }

  /** Phiếu quá hạn chưa khắc phục: báo một lần (realtime + webhook QA_CAPA_WEBHOOK_URL) */
  async scanOverdue(now = new Date()) {
    const today = vnToday(now);
    const due = await this.prisma.capaAction.findMany({ where: { status: CapaStatus.OPEN, overdueAlertedAt: null, dueDate: { lt: toDbDate(today) } }, orderBy: { dueDate: 'asc' }, take: 200 });
    for (const c of due) {
      const n = await this.prisma.capaAction.updateMany({ where: { id: c.id, overdueAlertedAt: null, status: CapaStatus.OPEN }, data: { overdueAlertedAt: now } });
      if (!n.count) continue;
      const payload = { propertyId: c.propertyId, capaId: c.id, zone: c.zone, title: c.title, severity: c.severity, dueDate: fromDbDate(c.dueDate) };
      await this.audit.log(this.prisma, { actor: 'system', propertyId: c.propertyId, action: 'qa.capa_overdue', entity: 'capa_action', entityId: c.id, after: payload });
      this.rt?.emit([`property:${c.propertyId}`], 'qa.capa_overdue', payload);
      await this.hooks?.enqueue('qa.capa_overdue', process.env.QA_CAPA_WEBHOOK_URL, payload).catch(() => undefined);
    }
    return { alerted: due.length };
  }

  /** Toàn chuỗi: điểm kiểm gần nhất, trung bình 90 ngày, phiếu đang mở / quá hạn theo từng cơ sở người dùng được xem */
  async overview(u: AuthUser) {
    const props = (await this.prisma.property.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, shortName: true, kind: true }, orderBy: { id: 'asc' } }))
      .filter((p) => hasPerm(u, 'QA.AUDIT', p.id) || hasPerm(u, 'QA.CAPA', p.id));
    const since = toDbDate(addDays(vnToday(), -90));
    const today = toDbDate(vnToday());
    const out = [];
    for (const p of props) {
      const [audits, open, overdue] = await Promise.all([
        this.prisma.qaAudit.findMany({ where: { propertyId: p.id, status: QaAuditStatus.SUBMITTED, auditDate: { gte: since } }, select: { auditDate: true, score: true }, orderBy: { auditDate: 'desc' } }),
        this.prisma.capaAction.count({ where: { propertyId: p.id, status: { not: CapaStatus.VERIFIED } } }),
        this.prisma.capaAction.count({ where: { propertyId: p.id, status: CapaStatus.OPEN, dueDate: { lt: today } } }),
      ]);
      const scores = audits.map((a) => num(a.score)!).filter((x) => x !== null);
      out.push({ propertyId: p.id, name: p.shortName ?? p.name, hotel: hasRooms(p.kind), lastAudit: audits[0] ? { date: fromDbDate(audits[0].auditDate), score: num(audits[0].score) } : null, avg90: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null, audits90: audits.length, openCapas: open, overdueCapas: overdue });
    }
    return { threshold: qaThreshold(), properties: out };
  }
}
