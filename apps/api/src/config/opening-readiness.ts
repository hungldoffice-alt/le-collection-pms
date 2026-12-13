import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ComplianceKind, PropertyStatus, Role } from '@lc/db';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { fmtDate, fromDbDate, hasRooms, READINESS_ITEM_LABEL, READINESS_ITEMS, toDbDate, type IsoDate, type ReadinessItem } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { bankConfig } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';

/** Phase 162: bật mặc định; 'off' = chuyển cơ sở sang hoạt động không cần ký đủ hạng mục bắt buộc */
export const readinessGateOn = () => (process.env.READINESS_GATE ?? 'on').toLowerCase() !== 'off';
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const DOC_KIND: Partial<Record<ReadinessItem, ComplianceKind>> = {
  BUSINESS_REGISTRATION: ComplianceKind.BUSINESS_LICENSE,
  FIRE_SAFETY_PCCC: ComplianceKind.FIRE_SAFETY,
  SECURITY_ORDER_ANTT: ComplianceKind.SECURITY_ORDER,
  FOOD_HYGIENE_VSATTP: ComplianceKind.FOOD_HYGIENE,
};

export class ReadinessCustomDto {
  @IsString() @MinLength(3) @MaxLength(200) title!: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) dueDate?: string;
  @IsOptional() @IsString() @MaxLength(100) owner?: string;
}
export class ReadinessDoneDto {
  @IsString() @MinLength(5) @MaxLength(1000) evidenceNote!: string;
}
export class ReadinessSignDto {
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
export class ReadinessNaDto {
  @IsString() @MinLength(10) @MaxLength(500) reason!: string;
}

export interface Evidence { ok: boolean; detail: string; applicable: boolean }

/**
 * Phase 162: cổng sẵn sàng khai trương. Cơ sở mới (SETUP) chỉ chuyển sang hoạt động (mở bán công khai) khi mọi hạng mục bắt buộc
 * áp dụng được: có bằng chứng tự kiểm (giấy phép còn hạn trong kho hồ sơ, PMS đủ hạng phòng / phòng / giá / tài khoản, có nguồn OTA,
 * có tài khoản nhận VietQR), được quản lý đánh dấu xong kèm ghi chú và được quản trị toàn chuỗi ký.
 */
@Injectable()
export class OpeningReadinessService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async property(pid: string) {
    const p = await this.prisma.property.findUnique({ where: { id: pid }, select: { id: true, name: true, kind: true, status: true, organizationId: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    return p;
  }

  /** Tạo các hạng mục bắt buộc còn thiếu (cơ sở đang lập) */
  private async ensure(pid: string, actor: string) {
    const have = new Set((await this.prisma.propertyReadinessItem.findMany({ where: { propertyId: pid }, select: { code: true } })).map((x) => x.code));
    const miss = READINESS_ITEMS.filter((c) => !have.has(c));
    if (miss.length) await this.prisma.propertyReadinessItem.createMany({ data: miss.map((code) => ({ propertyId: pid, code, title: READINESS_ITEM_LABEL[code], mandatory: true, createdBy: actor })), skipDuplicates: true });
  }

  /** Bằng chứng tự kiểm của từng hạng mục bắt buộc */
  async evidence(pid: string): Promise<Record<ReadinessItem, Evidence>> {
    const p = await this.property(pid);
    const t = toDbDate(todayVN());
    const rooms = hasRooms(p.kind);
    const [docs, outlets, types, activeRooms, plans, staff, ota, org, paid] = await Promise.all([
      this.prisma.complianceDocument.findMany({ where: { propertyId: pid, isActive: true, renewedById: null, expiryDate: { gte: t } }, select: { kind: true, name: true, docNumber: true, expiryDate: true } }),
      this.prisma.fnbOutlet.count({ where: { propertyId: pid, isActive: true } }),
      this.prisma.roomType.count({ where: { propertyId: pid, isSellable: true } }),
      this.prisma.room.count({ where: { propertyId: pid, isActive: true } }),
      this.prisma.ratePlan.count({ where: { propertyId: pid, isActive: true } }),
      this.prisma.userRole.count({ where: { propertyId: pid, role: { not: Role.ADMIN }, user: { isActive: true } } }),
      this.prisma.bookingSource.count({ where: { propertyId: pid, isActive: true, kind: 'OTA' } }),
      p.organizationId ? this.prisma.organization.findUnique({ where: { id: p.organizationId }, select: { bankBin: true, bankAccountNo: true } }) : Promise.resolve(null),
      this.prisma.paymentRequest.count({ where: { propertyId: pid, status: 'PAID' } }),
    ]);
    const doc = (k: ComplianceKind, applicable = true): Evidence => {
      const d = docs.filter((x) => x.kind === k).sort((a, b) => +b.expiryDate - +a.expiryDate)[0];
      return { applicable, ok: !!d, detail: d ? `${d.name}${d.docNumber ? ` số ${d.docNumber}` : ''}, hạn ${fmtDate(fromDbDate(d.expiryDate))}` : 'Chưa có hồ sơ còn hạn trong kho giấy phép' };
    };
    const cfg = bankConfig();
    const bankOk = !!(org?.bankBin && org.bankAccountNo) || !!cfg.accountNo;
    const pmsMissing = [types ? null : 'hạng phòng bán được', activeRooms ? null : 'phòng', plans ? null : 'gói giá', staff ? null : 'tài khoản nhân viên'].filter(Boolean);
    return {
      BUSINESS_REGISTRATION: doc(DOC_KIND.BUSINESS_REGISTRATION!),
      FIRE_SAFETY_PCCC: doc(DOC_KIND.FIRE_SAFETY_PCCC!),
      SECURITY_ORDER_ANTT: doc(DOC_KIND.SECURITY_ORDER_ANTT!, rooms),
      FOOD_HYGIENE_VSATTP: doc(DOC_KIND.FOOD_HYGIENE_VSATTP!, outlets > 0),
      PMS_SMOKE: { applicable: rooms, ok: !pmsMissing.length, detail: pmsMissing.length ? `Còn thiếu: ${pmsMissing.join(', ')}` : `${types} hạng phòng, ${activeRooms} phòng, ${plans} gói giá, ${staff} tài khoản` },
      OTA_SMOKE: { applicable: rooms, ok: ota > 0, detail: ota ? `${ota} nguồn đặt OTA đang dùng` : 'Chưa có nguồn đặt OTA' },
      VIETQR_SMOKE: { applicable: true, ok: bankOk, detail: bankOk ? `Có tài khoản nhận tiền${paid ? `, ${paid} lần nhận tiền thử thành công` : ', chưa có lần nhận tiền thử'}` : 'Chưa khai tài khoản nhận tiền (pháp nhân hoặc VIETQR_ACCOUNT_NO)' },
    };
  }

  private canEdit(u: AuthUser, pid: string) {
    return can(u, [Role.MANAGER], pid) && hasPerm(u, 'PROP.READINESS', pid);
  }
  private isChainAdmin(u: AuthUser) {
    return u.roles.some((r) => r.role === Role.ADMIN && r.propertyId === null);
  }

  async list(pid: string, u: AuthUser) {
    const p = await this.property(pid);
    if (p.status === PropertyStatus.SETUP) await this.ensure(pid, u.username);
    const [items, ev] = await Promise.all([this.prisma.propertyReadinessItem.findMany({ where: { propertyId: pid }, orderBy: [{ mandatory: 'desc' }, { createdAt: 'asc' }] }), this.evidence(pid)]);
    const rows = items.map((i) => {
      const e = (ev as Record<string, Evidence | undefined>)[i.code];
      const applicable = e ? e.applicable : true;
      return { ...i, dueDate: i.dueDate ? fromDbDate(i.dueDate) : null, label: READINESS_ITEM_LABEL[i.code as ReadinessItem] ?? i.title, evidence: e ?? null, applicable, blocking: i.mandatory && applicable && i.status !== 'NOT_APPLICABLE' && (i.status !== 'SIGNED_OFF' || (e ? !e.ok : false)) };
    });
    // hạng mục bắt buộc theo thứ tự chuẩn, hạng mục thêm theo số
    const rank = (c: string) => { const i = (READINESS_ITEMS as readonly string[]).indexOf(c); return i < 0 ? 100 + Number(c.replace(/\D/g, '') || 0) : i; };
    rows.sort((a, b) => rank(a.code) - rank(b.code));
    return { property: p, gateOn: readinessGateOn(), canEdit: this.canEdit(u, pid), canSign: this.isChainAdmin(u), ready: !rows.some((r) => r.blocking), items: rows };
  }

  /** Lý do chặn chuyển sang hoạt động (rỗng = được), gọi ở PropertySetupService.setStatus */
  async blockers(pid: string): Promise<string[]> {
    if (!readinessGateOn()) return [];
    await this.ensure(pid, 'system');
    const v = await this.list(pid, { username: 'system', roles: [], perms: [] } as unknown as AuthUser);
    return v.items.filter((i) => i.blocking).map((i) => `${i.label}: ${i.status !== 'SIGNED_OFF' ? (i.status === 'DONE' ? 'chờ quản trị ký' : 'chưa xong') : i.evidence?.detail ?? 'thiếu bằng chứng'}`);
  }

  private async item(pid: string, id: string) {
    const i = await this.prisma.propertyReadinessItem.findFirst({ where: { id, propertyId: pid } });
    if (!i) throw new NotFoundException('Không có hạng mục');
    const p = await this.property(pid);
    if (p.status !== PropertyStatus.SETUP) throw new ConflictException({ statusCode: 409, code: 'READINESS_LOCKED', message: 'Cơ sở đã khai trương: danh mục sẵn sàng đã khoá' });
    return i;
  }

  async addCustom(pid: string, dto: ReadinessCustomDto, u: AuthUser) {
    const p = await this.property(pid);
    if (p.status !== PropertyStatus.SETUP) throw new ConflictException({ statusCode: 409, code: 'READINESS_LOCKED', message: 'Cơ sở đã khai trương' });
    if (!this.canEdit(u, pid)) throw new ForbiddenException('Cần quản lý có quyền PROP.READINESS ở cơ sở này');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'readiness:' + pid}))`;
      const n = await tx.propertyReadinessItem.count({ where: { propertyId: pid, code: { startsWith: 'CUSTOM-' } } });
      const r = await tx.propertyReadinessItem.create({ data: { propertyId: pid, code: `CUSTOM-${n + 1}`, title: dto.title.trim(), mandatory: false, dueDate: dto.dueDate ? toDbDate(dto.dueDate as IsoDate) : null, owner: dto.owner?.trim() || null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'readiness.add', entity: 'property_readiness_item', entityId: r.id, after: { code: r.code, title: r.title } });
      return r;
    });
  }

  async done(pid: string, id: string, dto: ReadinessDoneDto, u: AuthUser) {
    if (!this.canEdit(u, pid)) throw new ForbiddenException('Cần quản lý có quyền PROP.READINESS ở cơ sở này');
    const i = await this.item(pid, id);
    if (i.status === 'SIGNED_OFF') throw new ConflictException({ statusCode: 409, code: 'READINESS_LOCKED', message: 'Hạng mục đã được ký' });
    const ev = (await this.evidence(pid) as Record<string, Evidence | undefined>)[i.code];
    if (ev && ev.applicable && !ev.ok) throw new ConflictException({ statusCode: 409, code: 'READINESS_EVIDENCE_MISSING', message: `${READINESS_ITEM_LABEL[i.code as ReadinessItem]}: ${ev.detail}` });
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.propertyReadinessItem.update({ where: { id }, data: { status: 'DONE', evidenceNote: dto.evidenceNote.trim(), doneBy: u.username, doneAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'readiness.done', entity: 'property_readiness_item', entityId: id, after: { code: i.code, evidence: ev?.detail ?? null, note: dto.evidenceNote.trim() } });
      return r;
    });
  }

  /** Hạng mục bắt buộc không áp dụng (vd cơ sở không có bếp): chỉ quản trị toàn chuỗi, có lý do */
  async notApplicable(pid: string, id: string, dto: ReadinessNaDto, u: AuthUser) {
    if (!this.isChainAdmin(u)) throw new ForbiddenException('Chỉ quản trị toàn chuỗi đánh dấu không áp dụng');
    const i = await this.item(pid, id);
    const ev = (await this.evidence(pid) as Record<string, Evidence | undefined>)[i.code];
    if (i.mandatory && ev?.applicable && i.code !== 'FOOD_HYGIENE_VSATTP' && i.code !== 'OTA_SMOKE')
      throw new BadRequestException(`${READINESS_ITEM_LABEL[i.code as ReadinessItem]} bắt buộc với cơ sở này`);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.propertyReadinessItem.update({ where: { id }, data: { status: 'NOT_APPLICABLE', evidenceNote: dto.reason.trim(), doneBy: u.username, doneAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'readiness.not_applicable', entity: 'property_readiness_item', entityId: id, after: { code: i.code, reason: dto.reason.trim() }, sensitive: true });
      return r;
    });
  }

  /** Quản trị toàn chuỗi ký hạng mục đã xong; bằng chứng tự kiểm phải còn đạt lúc ký */
  async signOff(pid: string, id: string, dto: ReadinessSignDto, u: AuthUser) {
    if (!this.isChainAdmin(u)) throw new ForbiddenException('Chỉ quản trị toàn chuỗi ký hạng mục sẵn sàng khai trương');
    const i = await this.item(pid, id);
    if (i.status !== 'DONE') throw new ConflictException({ statusCode: 409, code: 'READINESS_NOT_DONE', message: 'Hạng mục chưa được đánh dấu xong kèm bằng chứng' });
    const ev = (await this.evidence(pid) as Record<string, Evidence | undefined>)[i.code];
    if (ev && ev.applicable && !ev.ok) throw new ConflictException({ statusCode: 409, code: 'READINESS_EVIDENCE_MISSING', message: `${READINESS_ITEM_LABEL[i.code as ReadinessItem]}: ${ev.detail}` });
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.propertyReadinessItem.update({ where: { id }, data: { status: 'SIGNED_OFF', signedOffBy: u.username, signedOffAt: new Date(), signOffNote: dto.note?.trim() || null } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'readiness.sign_off', entity: 'property_readiness_item', entityId: id, after: { code: i.code, evidence: ev?.detail ?? null, note: dto.note ?? null }, sensitive: true });
      return r;
    });
  }
}

const VIEW = [Role.MANAGER, Role.ACCOUNTANT, Role.HR];

@Controller('properties/:propertyId/readiness')
export class OpeningReadinessController {
  constructor(private readonly svc: OpeningReadinessService) {}

  @Allow(VIEW, 'param:propertyId')
  @Perm('PROP.READINESS')
  @Get()
  list(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.list(pid, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('PROP.READINESS')
  @Post()
  add(@Param('propertyId') pid: string, @Body() dto: ReadinessCustomDto, @CurrentUser() u: AuthUser) {
    return this.svc.addCustom(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('PROP.READINESS')
  @HttpCode(200)
  @Post(':id/done')
  done(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReadinessDoneDto, @CurrentUser() u: AuthUser) {
    return this.svc.done(pid, id, dto, u);
  }

  @Allow([Role.ADMIN], 'any')
  @Sensitive()
  @HttpCode(200)
  @Post(':id/not-applicable')
  na(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReadinessNaDto, @CurrentUser() u: AuthUser) {
    return this.svc.notApplicable(pid, id, dto, u);
  }

  @Allow([Role.ADMIN], 'any')
  @Sensitive()
  @HttpCode(200)
  @Post(':id/sign-off')
  sign(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReadinessSignDto, @CurrentUser() u: AuthUser) {
    return this.svc.signOff(pid, id, dto, u);
  }
}

export type ReadinessView = Awaited<ReturnType<OpeningReadinessService['list']>>;
