import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CapexMilestoneStatus, Role } from '@lc/db';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { CAPEX_GATE_LABEL, fmtDate, fromDbDate, type CapexGate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;

export class SnagDto {
  @IsString() @MinLength(3) @MaxLength(300) title!: string;
  @IsOptional() @IsString() @MaxLength(120) location?: string;
  @IsOptional() @IsUUID() roomId?: string;
  @IsOptional() @IsIn(['LOW', 'MEDIUM', 'HIGH']) severity?: 'LOW' | 'MEDIUM' | 'HIGH';
  @IsOptional() @IsUUID() photoAssetId?: string;
}
export class SnagCloseDto {
  @IsIn(['FIXED', 'WAIVED']) status!: 'FIXED' | 'WAIVED';
  @IsString() @MinLength(5) @MaxLength(500) note!: string;
}
export class RetentionReleaseDto {
  @IsString() @MinLength(10) @MaxLength(500) note!: string;
}

/**
 * Phase 161 + 163: giải ngân theo mốc và tiền giữ lại bảo hành.
 * - Giải ngân: ngân sách → đã lập mốc → đã gắn hoá đơn → đã nghiệm thu → tiền giữ lại (chưa trả được) → được trả.
 * - Tiền giữ lại chỉ trả khi qua hạn bảo hành (tính từ nghiệm thu hoàn thành) và không còn lỗi công trình đang mở.
 */
@Injectable()
export class CapexRetentionService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async project(pid: string, id: string) {
    const p = await this.prisma.capexProject.findFirst({ where: { id, propertyId: pid }, include: { milestones: { orderBy: { seq: 'asc' } }, snags: { orderBy: { reportedAt: 'desc' } } } });
    if (!p) throw new NotFoundException('Không tìm thấy dự án');
    return p;
  }

  async drawdown(pid: string, id: string) {
    const p = await this.project(pid, id);
    const invIds = p.milestones.map((m) => m.purchaseInvoiceId).filter((x): x is string => !!x);
    const invs = invIds.length ? await this.prisma.purchaseInvoice.findMany({ where: { id: { in: invIds } }, select: { id: true, serial: true, invoiceNo: true, total: true, status: true, expenseAccount: true } }) : [];
    const inv = new Map(invs.map((i) => [i.id, i]));
    const sum = (f: (m: (typeof p.milestones)[number]) => bigint) => p.milestones.reduce((a, m) => a + f(m), 0n);
    const invoiced = sum((m) => (m.purchaseInvoiceId && inv.get(m.purchaseInvoiceId)?.status === 'POSTED' ? inv.get(m.purchaseInvoiceId)!.total : 0n));
    const certifiedInvoiced = sum((m) => (m.status === CapexMilestoneStatus.CERTIFIED && m.purchaseInvoiceId && inv.get(m.purchaseInvoiceId)?.status === 'POSTED' ? inv.get(m.purchaseInvoiceId)!.total : 0n));
    const retentionHeld = sum((m) => (m.status === CapexMilestoneStatus.CERTIFIED && !m.retentionReleasedAt ? m.retentionAmount : 0n));
    const retentionReleased = sum((m) => (m.retentionReleasedAt ? m.retentionAmount : 0n));
    const open = p.snags.filter((s) => s.status === 'OPEN').length;
    const today = todayVN();
    const dlp = p.dlpEndsOn ? fromDbDate(p.dlpEndsOn) : null;
    return {
      project: { id: p.id, code: p.code, name: p.name, budgetType: p.budgetType, retentionBp: p.retentionBp, defectLiabilityMonths: p.defectLiabilityMonths, finalAcceptedOn: p.finalAcceptedOn ? fromDbDate(p.finalAcceptedOn) : null, dlpEndsOn: dlp, retentionReleasedAt: p.retentionReleasedAt, retentionReleasedBy: p.retentionReleasedBy },
      totals: { budget: p.budget, planned: sum((m) => m.amount), invoiced, certified: sum((m) => (m.status === CapexMilestoneStatus.CERTIFIED ? m.amount : 0n)), payable: certifiedInvoiced - retentionHeld, retentionHeld, retentionReleased, heldPending: invoiced - certifiedInvoiced },
      milestones: p.milestones.map((m) => {
        const i = m.purchaseInvoiceId ? inv.get(m.purchaseInvoiceId) : undefined;
        return { id: m.id, seq: m.seq, name: m.name, gate: m.gate, gateLabel: m.gate ? CAPEX_GATE_LABEL[m.gate as CapexGate] : null, amount: m.amount, status: m.status, invoice: i ? { serial: i.serial, invoiceNo: i.invoiceNo, total: i.total, account: i.expenseAccount, cancelled: i.status !== 'POSTED' } : null, retentionAmount: m.retentionAmount, retentionReleasedAt: m.retentionReleasedAt, certifiedAt: m.certifiedAt };
      }),
      snags: p.snags.map((s) => ({ ...s })),
      openSnags: open,
      release: { due: !!dlp && dlp <= today, blockedBy: !dlp ? 'Chưa nghiệm thu hoàn thành' : dlp > today ? `Còn trong hạn bảo hành đến ${fmtDate(dlp)}` : open ? `Còn ${open} lỗi công trình đang mở` : retentionHeld === 0n ? 'Không có tiền giữ lại' : null },
    };
  }

  async addSnag(pid: string, id: string, dto: SnagDto, u: AuthUser) {
    const p = await this.project(pid, id);
    if (p.status === 'CANCELLED') throw new ConflictException('Dự án đã huỷ');
    if (dto.roomId && !(await this.prisma.room.count({ where: { id: dto.roomId, propertyId: pid } }))) throw new BadRequestException('Phòng không thuộc cơ sở này');
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.capexSnag.create({ data: { projectId: id, title: dto.title.trim(), location: dto.location?.trim() || null, roomId: dto.roomId ?? null, severity: dto.severity ?? 'MEDIUM', photoAssetId: dto.photoAssetId ?? null, reportedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'capex.snag', entity: 'capex_snag', entityId: s.id, after: { project: p.code, title: s.title, severity: s.severity } });
      return s;
    });
  }

  async closeSnag(pid: string, id: string, sid: string, dto: SnagCloseDto, u: AuthUser) {
    const p = await this.project(pid, id);
    const s = p.snags.find((x) => x.id === sid);
    if (!s) throw new NotFoundException('Không có lỗi công trình');
    if (s.status !== 'OPEN') throw new ConflictException({ statusCode: 409, code: 'SNAG_LOCKED', message: 'Lỗi đã đóng' });
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.capexSnag.update({ where: { id: sid }, data: { status: dto.status, closedBy: u.username, closedAt: new Date(), closeNote: dto.note.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: `capex.snag_${dto.status.toLowerCase()}`, entity: 'capex_snag', entityId: sid, after: { project: p.code, title: s.title, note: dto.note.trim() }, sensitive: dto.status === 'WAIVED' });
      return r;
    });
  }

  /** Trả tiền giữ lại: qua hạn bảo hành và không còn lỗi mở; sau đó khoản giữ lại được tính vào số trả được cho nhà thầu */
  async release(pid: string, id: string, dto: RetentionReleaseDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'capex-retention:' + id}))`;
      const p = await tx.capexProject.findFirst({ where: { id, propertyId: pid }, include: { milestones: true } });
      if (!p) throw new NotFoundException('Không tìm thấy dự án');
      if (p.retentionReleasedAt) throw new ConflictException({ statusCode: 409, code: 'RETENTION_LOCKED', message: 'Tiền giữ lại đã trả' });
      const held = p.milestones.filter((m) => m.status === CapexMilestoneStatus.CERTIFIED && !m.retentionReleasedAt && m.retentionAmount > 0n);
      if (!held.length) throw new BadRequestException('Dự án không có tiền giữ lại đang giữ');
      const pending = p.milestones.filter((m) => m.status !== CapexMilestoneStatus.CERTIFIED);
      if (pending.length) throw new ConflictException({ statusCode: 409, code: 'RETENTION_NOT_DUE', message: `Còn ${pending.length} mốc chưa nghiệm thu` });
      const today = todayVN();
      const dlp = p.dlpEndsOn ? fromDbDate(p.dlpEndsOn) : null;
      if (!dlp || dlp > today) throw new ConflictException({ statusCode: 409, code: 'RETENTION_NOT_DUE', message: dlp ? `Còn trong hạn bảo hành công trình đến ${fmtDate(dlp)}` : 'Chưa nghiệm thu hoàn thành: chưa tính hạn bảo hành' });
      const open = await tx.capexSnag.count({ where: { projectId: id, status: 'OPEN' } });
      if (open) throw new ConflictException({ statusCode: 409, code: 'RETENTION_OPEN_SNAGS', message: `Còn ${open} lỗi công trình đang mở: nhà thầu sửa xong (hoặc quản lý miễn có lý do) mới trả tiền giữ lại` });
      const now = new Date();
      await tx.capexMilestone.updateMany({ where: { id: { in: held.map((m) => m.id) } }, data: { retentionReleasedAt: now } });
      await tx.capexProject.update({ where: { id }, data: { retentionReleasedAt: now, retentionReleasedBy: u.username, retentionReleaseNote: dto.note.trim() } });
      const amount = held.reduce((a, m) => a + m.retentionAmount, 0n);
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'capex.retention_release', entity: 'capex_project', entityId: id, after: { project: p.code, amount, dlpEndsOn: dlp, note: dto.note.trim() }, sensitive: true });
      return { ok: true, amount };
    });
  }
}

const VIEW = [Role.MANAGER, Role.ACCOUNTANT, Role.FRONT_OFFICE, Role.HOUSEKEEPING];

@Controller('properties/:propertyId/capex/:id')
export class CapexRetentionController {
  constructor(private readonly svc: CapexRetentionService) {}

  @Allow(VIEW, 'param:propertyId')
  @Get('drawdown')
  drawdown(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.drawdown(pid, id);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT, Role.HOUSEKEEPING], 'param:propertyId')
  @Perm('FA.CAPEX|HK.MAINT')
  @Post('snags')
  snag(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SnagDto, @CurrentUser() u: AuthUser) {
    return this.svc.addSnag(pid, id, dto, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('FA.CAPEX.CERTIFY')
  @HttpCode(200)
  @Post('snags/:sid/close')
  close(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Param('sid', ParseUUIDPipe) sid: string, @Body() dto: SnagCloseDto, @CurrentUser() u: AuthUser) {
    return this.svc.closeSnag(pid, id, sid, dto, u);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Perm('FA.CAPEX.RETENTION')
  @Sensitive()
  @HttpCode(200)
  @Post('retention/release')
  release(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RetentionReleaseDto, @CurrentUser() u: AuthUser) {
    return this.svc.release(pid, id, dto, u);
  }
}
