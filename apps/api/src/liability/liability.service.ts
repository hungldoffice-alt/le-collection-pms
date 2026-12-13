import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { LiabilityStatus, MediaStatus, Prisma, Role, type LiabilityIncident } from '@lc/db';
import {
  canonicalJson, cctvOverwriteDays, cctvPreserveBy, LIABILITY_ADDENDUM_LABEL, LIABILITY_CATEGORY_LABEL, LIABILITY_SEVERITY_LABEL, LIABILITY_ZONE_LABEL,
  liabilitySealPayload, liabilitySubmitErrors, type LiabilityAddendumKind, type LiabilityAttachmentRef, type LiabilityCategory, type LiabilityCctv,
  type LiabilityDraft, type LiabilitySeverity, type LiabilityWitness, type LiabilityZone,
} from '@lc/shared';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { LiabilityAddendumDto, LiabilityDraftDto, LiabilityListQuery } from './dto';

/** Ai lập hồ sơ sự cố: nhân viên tuyến đầu và quản lý tại cơ sở */
export const LIABILITY_REPORT_ROLES: Role[] = [Role.FRONT_OFFICE, Role.HOUSEKEEPING, Role.SPA, Role.FNB, Role.MANAGER];
const READ = 'SEC.LIABILITY.READ';

const sealed = (msg = 'Hồ sơ đã niêm phong, chỉ bổ sung bằng phụ lục') => new ConflictException({ statusCode: 409, code: 'LIABILITY_SEALED', message: msg });
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const arr = <T>(v: Prisma.JsonValue): T[] => (Array.isArray(v) ? (v as unknown as T[]) : []);
const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

/**
 * Phase 133: hồ sơ sự cố khách niêm phong (tai nạn, y tế, mất mát, hư hỏng có thể thành tranh chấp).
 * Nháp do người lập sửa; nộp thì tính dấu niêm phong (sha256 nội dung + mã băm từng tệp) và CSDL chặn mọi sửa, xoá.
 * Toàn văn chỉ người có SEC.LIABILITY.READ (quản lý cơ sở, pháp chế, quản trị) xem; mỗi lần xem / mở tệp ghi nhật ký nhạy cảm.
 */
@Injectable()
export class LiabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly media: MediaService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  private canRead(u: AuthUser, pid: string) {
    return hasPerm(u, READ, pid);
  }

  private async load(id: string) {
    const r = await this.prisma.liabilityIncident.findUnique({ where: { id }, include: { addenda: { orderBy: { createdAt: 'asc' } } } });
    if (!r) throw new NotFoundException('Không có hồ sơ sự cố');
    return r;
  }

  /** Người lập sửa nháp của mình; người có quyền xem toàn văn sửa được mọi nháp tại cơ sở */
  private assertDraftEditor(r: LiabilityIncident, u: AuthUser) {
    if (!can(u, LIABILITY_REPORT_ROLES, r.propertyId)) throw new ForbiddenException(`Bạn không lập hồ sơ sự cố tại ${r.propertyId}`);
    if (r.reportedBy !== u.username && !this.canRead(u, r.propertyId)) throw new ForbiddenException('Chỉ người lập hoặc quản lý cơ sở sửa được nháp này');
  }

  /** Sau khi ghi: người xem được toàn văn nhận toàn văn; người lập (sau khi nộp) chỉ nhận tóm tắt, không ghi nhật ký xem */
  private async after(id: string, u: AuthUser) {
    const r = await this.load(id);
    if ((r.status === LiabilityStatus.DRAFT && r.reportedBy === u.username) || this.canRead(u, r.propertyId)) return this.detail(id, u);
    return {
      ...this.summary(r, u), sealHash: r.sealHash, submittedBy: r.submittedBy, canEdit: false, canRead: false,
      canAddendum: r.status === LiabilityStatus.SUBMITTED && can(u, LIABILITY_REPORT_ROLES, r.propertyId) && r.reportedBy === u.username,
    };
  }

  private summary(r: LiabilityIncident & { addenda?: unknown[] }, u: AuthUser) {
    return {
      id: r.id, code: r.code, propertyId: r.propertyId, occurredAt: r.occurredAt, zone: r.zone, zoneLabel: LIABILITY_ZONE_LABEL[r.zone as LiabilityZone] ?? r.zone,
      category: r.category, categoryLabel: LIABILITY_CATEGORY_LABEL[r.category as LiabilityCategory] ?? r.category,
      severity: r.severity, severityLabel: LIABILITY_SEVERITY_LABEL[r.severity as LiabilitySeverity] ?? r.severity,
      status: r.status, reportedBy: r.reportedBy, submittedAt: r.submittedAt, addenda: r.addenda?.length ?? 0, mine: r.reportedBy === u.username,
    };
  }

  async list(pid: string, q: LiabilityListQuery, u: AuthUser) {
    const canRead = this.canRead(u, pid);
    const rows = await this.prisma.liabilityIncident.findMany({
      where: {
        propertyId: pid,
        status: q.status,
        occurredAt: q.from || q.to ? { gte: q.from ? new Date(q.from) : undefined, lte: q.to ? new Date(`${q.to.slice(0, 10)}T23:59:59.999Z`) : undefined } : undefined,
        // nháp chỉ người lập (hoặc người có quyền xem toàn văn) thấy
        ...(canRead ? {} : { OR: [{ status: LiabilityStatus.SUBMITTED }, { reportedBy: u.username }] }),
      },
      include: { addenda: { select: { id: true } } },
      orderBy: { occurredAt: 'desc' },
      take: 300,
    });
    return { canRead, cctvOverwriteDays: cctvOverwriteDays(process.env), rows: rows.map((r) => this.summary(r, u)) };
  }

  private async nextCode(tx: Prisma.TransactionClient, at: Date) {
    const ym = at.toISOString().slice(2, 4) + at.toISOString().slice(5, 7);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'liability:' + ym}))`;
    const n = await tx.liabilityIncident.count({ where: { code: { startsWith: `SC${ym}-` } } });
    return `SC${ym}-${String(n + 1).padStart(4, '0')}`;
  }

  private async draftData(pid: string, dto: LiabilityDraftDto) {
    if (dto.reservationId) {
      const res = await this.prisma.reservation.findUnique({ where: { id: dto.reservationId }, select: { propertyId: true } });
      if (!res || res.propertyId !== pid) throw new BadRequestException('Đặt phòng không thuộc cơ sở này');
    }
    const t = (s: string | null | undefined) => (s === undefined ? undefined : s === null ? null : s.trim() || null);
    return {
      reservationId: dto.reservationId === undefined ? undefined : dto.reservationId,
      occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : undefined,
      zone: dto.zone, zoneDetail: t(dto.zoneDetail), category: dto.category, severity: dto.severity,
      personName: dto.personName === undefined ? undefined : dto.personName.trim(), description: dto.description === undefined ? undefined : dto.description.trim(),
      firstAidGiven: dto.firstAidGiven, firstAidDetail: t(dto.firstAidDetail), medicalReferral: dto.medicalReferral, hospitalName: t(dto.hospitalName),
      ambulanceCalled: dto.ambulanceCalled, policeNotified: dto.policeNotified, policeRef: t(dto.policeRef),
      witnesses: dto.witnesses === undefined ? undefined : json(dto.witnesses.map((w) => ({ name: w.name.trim(), role: w.role, contact: w.contact?.trim() || null, statement: w.statement.trim() }))),
      cctv: dto.cctv === undefined ? undefined : json(dto.cctv.map((c) => ({ camera: c.camera.trim(), from: new Date(c.from).toISOString(), to: new Date(c.to).toISOString(), note: c.note?.trim() || null }))),
      noCctvReason: t(dto.noCctvReason),
    };
  }

  async create(pid: string, dto: LiabilityDraftDto, u: AuthUser) {
    const data = await this.draftData(pid, dto);
    const at = data.occurredAt ?? new Date();
    const r = await this.prisma.$transaction(async (tx) => {
      const code = await this.nextCode(tx, at);
      const row = await tx.liabilityIncident.create({
        data: {
          ...data, code, propertyId: pid, occurredAt: at, zone: data.zone ?? 'OTHER', category: data.category ?? 'OTHER', severity: data.severity ?? 'MINOR',
          personName: data.personName ?? '', description: data.description ?? '', ambulanceCalled: data.ambulanceCalled ?? false, policeNotified: data.policeNotified ?? false, reportedBy: u.username,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'liability.create', entity: 'liability_incident', entityId: row.id, after: { code, zone: row.zone, category: row.category, severity: row.severity } });
      return row;
    });
    return this.detail(r.id, u);
  }

  async update(id: string, dto: LiabilityDraftDto, u: AuthUser) {
    const r = await this.load(id);
    if (r.status !== LiabilityStatus.DRAFT) throw sealed();
    this.assertDraftEditor(r, u);
    const data = await this.draftData(r.propertyId, dto);
    await this.prisma.$transaction(async (tx) => {
      await tx.liabilityIncident.update({ where: { id }, data });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'liability.update', entity: 'liability_incident', entityId: id, after: { fields: Object.keys(dto) } });
    });
    return this.detail(id, u);
  }

  /** Toàn văn: người lập xem nháp của mình; còn lại cần SEC.LIABILITY.READ. Mỗi lần xem ghi nhật ký nhạy cảm. */
  async detail(id: string, u: AuthUser) {
    const r = await this.load(id);
    const ownDraft = r.status === LiabilityStatus.DRAFT && r.reportedBy === u.username;
    if (!ownDraft && !this.canRead(u, r.propertyId)) throw new ForbiddenException('Toàn văn hồ sơ sự cố chỉ quản lý cơ sở, pháp chế, quản trị hệ thống xem được');
    await this.audit.log(this.prisma, { actor: u.username, propertyId: r.propertyId, action: 'liability.view', entity: 'liability_incident', entityId: id, after: { code: r.code, status: r.status }, sensitive: true });
    const res = r.reservationId ? await this.prisma.reservation.findUnique({ where: { id: r.reservationId }, select: { code: true, checkIn: true, checkOut: true } }) : null;
    const days = cctvOverwriteDays(process.env);
    const cctv = arr<LiabilityCctv>(r.cctv).map((c) => ({ ...c, preserveBy: cctvPreserveBy(c.from, days) }));
    const exported = r.addenda.some((a) => a.kind === 'CCTV_EXPORT');
    return {
      ...this.summary(r, u), zoneDetail: r.zoneDetail, reservationId: r.reservationId, reservation: res, personName: r.personName, description: r.description,
      firstAidGiven: r.firstAidGiven, firstAidDetail: r.firstAidDetail, medicalReferral: r.medicalReferral, hospitalName: r.hospitalName, ambulanceCalled: r.ambulanceCalled,
      policeNotified: r.policeNotified, policeRef: r.policeRef, witnesses: arr<LiabilityWitness>(r.witnesses), cctv, cctvExported: exported, noCctvReason: r.noCctvReason,
      attachments: arr<LiabilityAttachmentRef>(r.attachments), sealHash: r.sealHash, submittedBy: r.submittedBy, createdAt: r.createdAt, updatedAt: r.updatedAt,
      addenda: r.addenda.map((a) => ({ id: a.id, kind: a.kind, kindLabel: LIABILITY_ADDENDUM_LABEL[a.kind as LiabilityAddendumKind] ?? a.kind, body: a.body, mediaId: a.mediaId, sha256: a.sha256, createdBy: a.createdBy, createdAt: a.createdAt })),
      canEdit: r.status === LiabilityStatus.DRAFT && (r.reportedBy === u.username || this.canRead(u, r.propertyId)),
      canAddendum: r.status === LiabilityStatus.SUBMITTED && can(u, LIABILITY_REPORT_ROLES, r.propertyId) && (r.reportedBy === u.username || this.canRead(u, r.propertyId)),
      canRead: this.canRead(u, r.propertyId),
      submitErrors: r.status === LiabilityStatus.DRAFT ? liabilitySubmitErrors(this.asDraft(r)) : [],
    };
  }

  private asDraft(r: LiabilityIncident): LiabilityDraft {
    return {
      occurredAt: r.occurredAt.toISOString(), zone: r.zone, zoneDetail: r.zoneDetail, category: r.category, severity: r.severity, personName: r.personName, description: r.description,
      firstAidGiven: r.firstAidGiven, firstAidDetail: r.firstAidDetail, medicalReferral: r.medicalReferral, hospitalName: r.hospitalName, ambulanceCalled: r.ambulanceCalled,
      policeNotified: r.policeNotified, policeRef: r.policeRef, witnesses: arr<LiabilityWitness>(r.witnesses), cctv: arr<LiabilityCctv>(r.cctv), noCctvReason: r.noCctvReason,
      attachments: arr<LiabilityAttachmentRef>(r.attachments),
    };
  }

  private sealOf(r: LiabilityIncident, submittedBy: string, submittedAt: Date) {
    return sha(canonicalJson(liabilitySealPayload({ ...this.asDraft(r), code: r.code, propertyId: r.propertyId, reservationId: r.reservationId, reportedBy: r.reportedBy, submittedBy, submittedAt: submittedAt.toISOString() })));
  }

  /** Thêm tệp: nháp thì vào danh sách tệp của hồ sơ; đã niêm phong thì thành phụ lục "tệp bổ sung" */
  async attach(id: string, file: { buffer: Buffer; originalname?: string } | undefined, label: string | undefined, u: AuthUser) {
    const r = await this.load(id);
    if (r.status === LiabilityStatus.DRAFT) this.assertDraftEditor(r, u);
    else this.assertAddendum(r, u);
    const m = await this.media.store(r.propertyId, file, { category: 'INCIDENT', title: `${r.code} ${label?.trim() || 'tệp đính kèm'}`.slice(0, 200), status: MediaStatus.APPROVED }, u);
    const ref = { mediaId: m.id, sha256: m.sha256, label: label?.trim().slice(0, 120) || null };
    await this.prisma.$transaction(async (tx) => {
      if (r.status === LiabilityStatus.DRAFT) {
        await tx.$queryRaw`SELECT id FROM liability_incidents WHERE id = ${id}::uuid FOR UPDATE`;
        const cur = await tx.liabilityIncident.findUniqueOrThrow({ where: { id } });
        if (cur.status !== LiabilityStatus.DRAFT) throw sealed();
        const list = arr<LiabilityAttachmentRef>(cur.attachments);
        if (list.length >= 30) throw new BadRequestException('Tối đa 30 tệp trên một hồ sơ');
        await tx.liabilityIncident.update({ where: { id }, data: { attachments: json([...list, ref]) } });
      } else {
        await tx.liabilityAddendum.create({ data: { incidentId: id, kind: 'ATTACHMENT', body: `Tệp bổ sung: ${ref.label ?? m.id}`, mediaId: m.id, sha256: m.sha256, createdBy: u.username } });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'liability.attach', entity: 'liability_incident', entityId: id, after: { mediaId: m.id, sha256: m.sha256, sealed: r.status !== LiabilityStatus.DRAFT } });
    });
    return this.after(id, u);
  }

  /** Nháp: bỏ một tệp khỏi danh sách (tệp vẫn còn trong kho, không xoá bằng chứng) */
  async detach(id: string, mediaId: string, u: AuthUser) {
    const r = await this.load(id);
    if (r.status !== LiabilityStatus.DRAFT) throw sealed();
    this.assertDraftEditor(r, u);
    const list = arr<LiabilityAttachmentRef>(r.attachments);
    if (!list.some((a) => a.mediaId === mediaId)) throw new NotFoundException('Tệp không thuộc hồ sơ này');
    await this.prisma.$transaction(async (tx) => {
      await tx.liabilityIncident.update({ where: { id }, data: { attachments: json(list.filter((a) => a.mediaId !== mediaId)) } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'liability.detach', entity: 'liability_incident', entityId: id, after: { mediaId } });
    });
    return this.detail(id, u);
  }

  /** Mở tệp: người có quyền xem toàn văn (hoặc người lập với nháp của mình); ghi nhật ký mỗi lần */
  async file(id: string, mediaId: string, u: AuthUser) {
    const r = await this.load(id);
    const ownDraft = r.status === LiabilityStatus.DRAFT && r.reportedBy === u.username;
    if (!ownDraft && !this.canRead(u, r.propertyId)) throw new ForbiddenException('Tệp hồ sơ sự cố chỉ quản lý cơ sở, pháp chế, quản trị hệ thống mở được');
    const owned = arr<LiabilityAttachmentRef>(r.attachments).some((a) => a.mediaId === mediaId) || r.addenda.some((a) => a.mediaId === mediaId);
    if (!owned) throw new NotFoundException('Tệp không thuộc hồ sơ này');
    const f = await this.media.sealedFile(r.propertyId, mediaId);
    await this.audit.log(this.prisma, { actor: u.username, propertyId: r.propertyId, action: 'liability.file_view', entity: 'liability_incident', entityId: id, after: { code: r.code, mediaId, intact: f.sha256 === f.storedSha256 }, sensitive: true });
    return f;
  }

  async submit(id: string, u: AuthUser) {
    const r = await this.load(id);
    if (r.status !== LiabilityStatus.DRAFT) throw sealed('Hồ sơ đã nộp');
    this.assertDraftEditor(r, u);
    const errors = liabilitySubmitErrors(this.asDraft(r));
    if (errors.length) throw new BadRequestException({ statusCode: 400, code: 'LIABILITY_INCOMPLETE', message: `Hồ sơ chưa đủ để niêm phong: ${errors.join('; ')}`, errors });
    // Mã băm từng tệp phải khớp bản ghi kho tệp (tệp đúng loại, đúng cơ sở)
    const refs = arr<LiabilityAttachmentRef>(r.attachments);
    if (refs.length) {
      const rows = await this.prisma.mediaAsset.findMany({ where: { id: { in: refs.map((a) => a.mediaId) }, propertyId: r.propertyId, category: 'INCIDENT' }, select: { id: true, sha256: true } });
      const by = new Map(rows.map((m) => [m.id, m.sha256]));
      if (refs.some((a) => by.get(a.mediaId) !== a.sha256)) throw new ConflictException('Có tệp đính kèm không khớp kho tệp; bỏ tệp đó rồi tải lại');
    }
    const at = new Date();
    const out = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM liability_incidents WHERE id = ${id}::uuid FOR UPDATE`;
      const cur = await tx.liabilityIncident.findUniqueOrThrow({ where: { id } });
      if (cur.status !== LiabilityStatus.DRAFT || cur.updatedAt.getTime() !== r.updatedAt.getTime()) throw new ConflictException('Hồ sơ vừa được sửa ở nơi khác, tải lại rồi nộp');
      const sealHash = this.sealOf(cur, u.username, at);
      const done = await tx.liabilityIncident.update({ where: { id }, data: { status: LiabilityStatus.SUBMITTED, submittedAt: at, submittedBy: u.username, sealHash } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'liability.submit', entity: 'liability_incident', entityId: id, after: { code: r.code, severity: r.severity, sealHash, attachments: refs.length }, sensitive: true });
      return done;
    });
    if (out.severity === 'SERIOUS' || out.severity === 'CRITICAL') this.rt?.emit([`property:${out.propertyId}`], 'guest.alert', { kind: 'liability', id: out.id, code: out.code, severity: out.severity });
    return this.after(id, u);
  }

  private assertAddendum(r: LiabilityIncident, u: AuthUser) {
    if (r.status !== LiabilityStatus.SUBMITTED) throw new ConflictException({ statusCode: 409, code: 'LIABILITY_NOT_SEALED', message: 'Hồ sơ còn nháp: sửa trực tiếp' });
    if (!can(u, LIABILITY_REPORT_ROLES, r.propertyId) || (r.reportedBy !== u.username && !this.canRead(u, r.propertyId))) throw new ForbiddenException('Chỉ người lập hoặc quản lý cơ sở bổ sung được phụ lục');
  }

  async addAddendum(id: string, dto: LiabilityAddendumDto, u: AuthUser) {
    const r = await this.load(id);
    this.assertAddendum(r, u);
    await this.prisma.$transaction(async (tx) => {
      const a = await tx.liabilityAddendum.create({ data: { incidentId: id, kind: dto.kind, body: dto.body.trim(), createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'liability.addendum', entity: 'liability_incident', entityId: id, after: { addendumId: a.id, kind: a.kind }, sensitive: true });
    });
    return this.after(id, u);
  }

  /** Kiểm niêm phong: tính lại dấu từ nội dung đang lưu và mã băm từng tệp trên đĩa */
  async verify(id: string, u: AuthUser) {
    const r = await this.load(id);
    if (!this.canRead(u, r.propertyId)) throw new ForbiddenException('Cần quyền xem toàn văn hồ sơ sự cố');
    if (r.status !== LiabilityStatus.SUBMITTED || !r.submittedAt || !r.submittedBy) throw new ConflictException({ statusCode: 409, code: 'LIABILITY_NOT_SEALED', message: 'Hồ sơ chưa niêm phong' });
    const sealOk = this.sealOf(r, r.submittedBy, r.submittedAt) === r.sealHash;
    const refs = [...arr<LiabilityAttachmentRef>(r.attachments).map((a) => ({ mediaId: a.mediaId, sha256: a.sha256, where: 'HỒ SƠ' })), ...r.addenda.filter((a) => a.mediaId).map((a) => ({ mediaId: a.mediaId!, sha256: a.sha256!, where: 'PHỤ LỤC' }))];
    const files: { mediaId: string; where: string; ok: boolean; reason?: string }[] = [];
    for (const f of refs) {
      try {
        const got = await this.media.sealedFile(r.propertyId, f.mediaId);
        files.push({ mediaId: f.mediaId, where: f.where, ok: got.sha256 === f.sha256, reason: got.sha256 === f.sha256 ? undefined : 'Nội dung tệp đã thay đổi' });
      } catch {
        files.push({ mediaId: f.mediaId, where: f.where, ok: false, reason: 'Không còn tệp trên máy chủ' });
      }
    }
    const ok = sealOk && files.every((f) => f.ok);
    await this.audit.log(this.prisma, { actor: u.username, propertyId: r.propertyId, action: 'liability.verify', entity: 'liability_incident', entityId: id, after: { code: r.code, ok, sealOk, files: files.length }, sensitive: true });
    return { ok, sealOk, sealHash: r.sealHash, files, checkedAt: new Date() };
  }

  /** Ai đã xem / mở tệp / kiểm hồ sơ này */
  async views(id: string, u: AuthUser) {
    const r = await this.load(id);
    if (!this.canRead(u, r.propertyId)) throw new ForbiddenException('Cần quyền xem toàn văn hồ sơ sự cố');
    const rows = await this.prisma.auditLog.findMany({ where: { entity: 'liability_incident', entityId: id }, orderBy: { at: 'desc' }, take: 500, select: { at: true, actor: true, action: true } });
    return rows.map((x) => ({ at: x.at, actor: x.actor, action: x.action }));
  }
}
