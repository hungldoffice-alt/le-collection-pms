import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { runsBackground } from '../common/runtime-role';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ComplianceKind } from '@lc/db';
import { addDays, DIGITAL_ASSET_LABEL, DIGITAL_ASSET_STAGES, fmtDate, fromDbDate, isDigitalAsset, isStatutoryPermit, nightsBetween, STATUTORY_PERMIT_STAGES, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import type { ComplianceDocDto, RenewDocDto } from './dto';

export const KIND_LABEL: Record<ComplianceKind, string> = {
  FIRE_SAFETY: 'PCCC', SECURITY_ORDER: 'An ninh trật tự', FOOD_HYGIENE: 'An toàn thực phẩm', WATER_QUALITY: 'Chất lượng nước',
  BUSINESS_LICENSE: 'Giấy phép kinh doanh, lưu trú', INSURANCE: 'Bảo hiểm', MAINTENANCE_CONTRACT: 'Hợp đồng bảo trì', OTHER: 'Khác',
  BOTTLED_WATER_CONFORMITY: 'Công bố hợp quy nước đóng chai',
  ...DIGITAL_ASSET_LABEL,
};

/** Mốc cảnh báo cố định (ngày trước hạn); 0 = đã hết hạn. Thêm mốc renewalLeadDays của từng giấy nếu khác. */
export const STAGES = [60, 30, 7, 0];

/** Hôm nay theo giờ Việt Nam */
const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;

/** Số ngày từ hôm nay tới ngày hết hạn (âm = đã quá hạn) */
export const daysLeft = (today: IsoDate, expiry: IsoDate) => (expiry >= today ? nightsBetween(today, expiry).length : -nightsBetween(expiry, today).length);

/** Mốc nghiêm trọng nhất đã chạm: số nhỏ nhất trong các mốc ≥ số ngày còn lại */
export function stageFor(left: number, leadDays: number, kind?: string): number | null {
  if (left <= 0) return 0;
  // Phase 95: tài sản số (tên miền, chữ ký số, SSL, thuê bao) báo ở mốc 45 và 15 ngày
  // Phase 129: giấy phép bắt buộc (ANTT, PCCC, ATTP, hợp quy nước đóng chai) thêm mốc 15 và 3 ngày
  const base = kind && isDigitalAsset(kind) ? DIGITAL_ASSET_STAGES : kind && isStatutoryPermit(kind) ? STATUTORY_PERMIT_STAGES : STAGES;
  const stages = [...new Set([...base, leadDays])].filter((s) => s > 0).sort((a, b) => a - b);
  return stages.find((s) => left <= s) ?? null;
}

/**
 * Phase 47: giấy phép (PCCC, ANTT, ATTP, nước), bảo hiểm, hợp đồng bảo trì theo cơ sở.
 * Kiểm mỗi ngày: chạm mốc 60 / 30 / 7 ngày và khi hết hạn thì tạo một cảnh báo (mỗi mốc một lần) và gửi webhook.
 */
@Injectable()
export class LicensesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Licenses');
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly redis: RedisService, @Optional() private readonly hooks?: OutboundWebhookService) {}

  onModuleInit() {
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
    const every = +(process.env.COMPLIANCE_CHECK_INTERVAL_MS ?? 6 * 3600_000); // chạy vài lần mỗi ngày, mỗi mốc chỉ báo một lần
    if (every > 0) {
      this.timer = setInterval(() => void this.runCheck().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private view(d: { issueDate: Date | null; expiryDate: Date } & Record<string, unknown>, today = todayVN()) {
    const exp = fromDbDate(d.expiryDate);
    return { ...d, issueDate: d.issueDate ? fromDbDate(d.issueDate) : null, expiryDate: exp, daysLeft: daysLeft(today, exp) };
  }

  async list(propertyIds: string[]) {
    const today = todayVN();
    const docs = await this.prisma.complianceDocument.findMany({ where: { propertyId: { in: propertyIds } }, include: { alerts: { orderBy: { stage: 'asc' } } }, orderBy: [{ isActive: 'desc' }, { expiryDate: 'asc' }] });
    return docs.map((d) => this.view(d, today));
  }

  private check(dto: { issueDate?: string; expiryDate: string }) {
    if (dto.issueDate && dto.issueDate > dto.expiryDate) throw new BadRequestException('Ngày hết hạn trước ngày cấp');
  }

  /** Phase 95: chi phí gia hạn, người chịu trách nhiệm, tự gia hạn (không lưu mật khẩu, khoá bí mật hay mã PIN của chữ ký số) */
  private assetFields(dto: ComplianceDocDto) {
    return { renewalCost: dto.renewalCost ? BigInt(dto.renewalCost) : null, ownerRole: dto.ownerRole ?? null, autoRenew: dto.autoRenew ?? false };
  }

  /** Phase 95: chi phí gia hạn tài sản số theo tháng hết hạn trong 12 tháng tới */
  async renewalBudget(propertyIds: string[], now = new Date()) {
    const today = todayVN(now);
    const docs = await this.prisma.complianceDocument.findMany({ where: { propertyId: { in: propertyIds }, isActive: true, expiryDate: { lte: toDbDate(addDays(today, 365)) }, kind: { in: Object.keys(DIGITAL_ASSET_LABEL) as ComplianceKind[] } }, orderBy: { expiryDate: 'asc' } });
    const months = new Map<string, { month: string; count: number; cost: bigint; missingCost: number }>();
    for (const d of docs) {
      const m = fromDbDate(d.expiryDate).slice(0, 7);
      const x = months.get(m) ?? { month: m, count: 0, cost: 0n, missingCost: 0 };
      x.count++;
      if (d.renewalCost === null) x.missingCost++;
      else x.cost += d.renewalCost;
      months.set(m, x);
    }
    const rows = [...months.values()];
    return { months: rows, total: rows.reduce((a, r) => a + r.cost, 0n), assets: docs.map((d) => this.view(d, today)) };
  }

  async create(propertyId: string, dto: ComplianceDocDto, u: AuthUser) {
    this.check(dto);
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.complianceDocument.create({
        data: { propertyId, kind: dto.kind, name: dto.name.trim(), docNumber: dto.docNumber?.trim() || null, issuer: dto.issuer?.trim() || null, issueDate: dto.issueDate ? toDbDate(dto.issueDate as IsoDate) : null, expiryDate: toDbDate(dto.expiryDate as IsoDate), renewalLeadDays: dto.renewalLeadDays ?? (isDigitalAsset(dto.kind) ? 45 : 60), note: dto.note?.trim() || null, isActive: dto.isActive ?? true, createdBy: u.username, ...this.assetFields(dto) },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'compliance.doc.create', entity: 'compliance_document', entityId: d.id, after: this.view(d) });
      return this.view(d);
    });
  }

  private async own(id: string, u: AuthUser) {
    const d = await this.prisma.complianceDocument.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Không có giấy tờ');
    if (!hasPerm(u, 'SYS.COMPLIANCE', d.propertyId)) throw new ForbiddenException('Cần quyền SYS.COMPLIANCE tại cơ sở này');
    return d;
  }

  async update(id: string, dto: ComplianceDocDto, u: AuthUser) {
    const before = await this.own(id, u);
    this.check(dto);
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.complianceDocument.update({
        where: { id },
        data: { kind: dto.kind, name: dto.name.trim(), docNumber: dto.docNumber?.trim() || null, issuer: dto.issuer?.trim() || null, issueDate: dto.issueDate ? toDbDate(dto.issueDate as IsoDate) : null, expiryDate: toDbDate(dto.expiryDate as IsoDate), renewalLeadDays: dto.renewalLeadDays ?? before.renewalLeadDays, note: dto.note?.trim() || null, isActive: dto.isActive ?? before.isActive, ...this.assetFields(dto) },
      });
      // đổi ngày hết hạn: xoá các mốc đã báo để báo lại theo hạn mới
      if (+d.expiryDate !== +before.expiryDate) await tx.complianceAlert.deleteMany({ where: { documentId: id } });
      await this.audit.log(tx, { actor: u.username, propertyId: d.propertyId, action: 'compliance.doc.update', entity: 'compliance_document', entityId: id, before: this.view(before), after: this.view(d) });
      return this.view(d);
    });
  }

  /** Gia hạn: tạo bản mới (cùng loại, tên), bản cũ ngừng theo dõi và trỏ sang bản mới */
  async renew(id: string, dto: RenewDocDto, u: AuthUser) {
    const old = await this.own(id, u);
    if (old.renewedById) throw new ConflictException('Giấy này đã được gia hạn');
    if (dto.expiryDate <= fromDbDate(old.expiryDate)) throw new BadRequestException(`Hạn mới phải sau hạn cũ ${fmtDate(fromDbDate(old.expiryDate))}`);
    // Phase 129: giấy phép bắt buộc chỉ coi là đã gia hạn khi có số giấy phép / văn bản mới
    if (isStatutoryPermit(old.kind) && (dto.docNumber ?? '').trim().length < 2) throw new BadRequestException({ statusCode: 400, code: 'PERMIT_REF_REQUIRED', message: 'Gia hạn giấy phép bắt buộc: ghi số giấy phép hoặc số văn bản mới' });
    this.check(dto);
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.complianceDocument.create({
        data: { propertyId: old.propertyId, kind: old.kind, name: old.name, docNumber: dto.docNumber?.trim() || old.docNumber, issuer: old.issuer, issueDate: dto.issueDate ? toDbDate(dto.issueDate as IsoDate) : null, expiryDate: toDbDate(dto.expiryDate as IsoDate), renewalLeadDays: old.renewalLeadDays, note: dto.note?.trim() || old.note, createdBy: u.username, renewalCost: dto.renewalCost ? BigInt(dto.renewalCost) : old.renewalCost, ownerRole: old.ownerRole, autoRenew: old.autoRenew },
      });
      await tx.complianceDocument.update({ where: { id }, data: { isActive: false, renewedById: d.id } });
      await tx.complianceAlert.updateMany({ where: { documentId: id, ackAt: null }, data: { ackAt: new Date(), ackBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: old.propertyId, action: 'compliance.doc.renew', entity: 'compliance_document', entityId: d.id, before: { id, expiryDate: fromDbDate(old.expiryDate) }, after: { expiryDate: dto.expiryDate } });
      return this.view(d);
    });
  }

  async ack(alertId: string, u: AuthUser) {
    const a = await this.prisma.complianceAlert.findUnique({ where: { id: alertId }, include: { document: true } });
    if (!a) throw new NotFoundException('Không có cảnh báo');
    if (!hasPerm(u, 'SYS.COMPLIANCE', a.document.propertyId)) throw new ForbiddenException('Cần quyền SYS.COMPLIANCE tại cơ sở này');
    return this.prisma.complianceAlert.update({ where: { id: alertId }, data: { ackAt: new Date(), ackBy: u.username } });
  }

  /** Số cảnh báo chưa xử lý (cho bảng điều khiển) */
  openAlerts(propertyIds: string[]) {
    return this.prisma.complianceAlert.count({ where: { ackAt: null, document: { propertyId: { in: propertyIds }, isActive: true } } });
  }

  /** Kiểm hằng ngày: mỗi giấy đang theo dõi chạm mốc mới thì tạo cảnh báo (một lần mỗi mốc) và gửi webhook */
  async runCheck(now = new Date()) {
    const unlock = await this.redis.tryLock('compliance-check', 120_000);
    if (!unlock) return { created: 0, busy: true };
    try {
      const today = todayVN(now);
      const horizon = toDbDate(addDays(today, 366));
      const docs = await this.prisma.complianceDocument.findMany({ where: { isActive: true, expiryDate: { lte: horizon } }, include: { alerts: true } });
      let created = 0;
      for (const d of docs) {
        const left = daysLeft(today, fromDbDate(d.expiryDate));
        const stage = stageFor(left, d.renewalLeadDays, d.kind);
        if (stage === null || d.alerts.some((a) => a.stage <= stage)) continue; // đã báo mốc này hoặc mốc gắt hơn
        const r = await this.prisma.complianceAlert.createMany({ data: [{ documentId: d.id, stage, daysLeft: left }], skipDuplicates: true });
        if (!r.count) continue;
        created++;
        const sent = await this.notify({ propertyId: d.propertyId, kind: d.kind, name: d.name, docNumber: d.docNumber, expiryDate: fromDbDate(d.expiryDate), daysLeft: left, stage, ownerRole: d.ownerRole, renewalCost: d.renewalCost?.toString() ?? null, autoRenew: d.autoRenew });
        if (sent) await this.prisma.complianceAlert.update({ where: { documentId_stage: { documentId: d.id, stage } }, data: { notifiedAt: new Date() } });
      }
      return { created };
    } finally {
      await unlock();
    }
  }

  private async notify(p: { propertyId: string; kind: ComplianceKind; name: string; docNumber: string | null; expiryDate: string; daysLeft: number; stage: number; ownerRole?: string | null; renewalCost?: string | null; autoRenew?: boolean }) {
    const url = process.env.COMPLIANCE_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
    if (!url) return false;
    const title = p.daysLeft <= 0 ? `${KIND_LABEL[p.kind]}: "${p.name}" đã hết hạn ${fmtDate(p.expiryDate)}` : `${KIND_LABEL[p.kind]}: "${p.name}" còn ${p.daysLeft} ngày (hạn ${fmtDate(p.expiryDate)})`;
    try {
      // Phase 68: qua hàng đợi webhook; xếp được hàng là coi như đã báo (hàng đợi tự thử lại)
      return !!(await this.hooks?.enqueue('compliance.expiry', url, { ...p, documentKind: p.kind, kind: 'compliance.expiry', severity: p.stage <= 15 ? 'HIGH' : 'MEDIUM', title }));
    } catch (e) {
      this.log.warn(`Không gửi được cảnh báo giấy phép: ${(e as Error).message}`);
      return false;
    }
  }
}
