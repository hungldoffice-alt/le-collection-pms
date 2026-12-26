import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MediaStatus, Role } from '@lc/db';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { Response } from 'express';
import {
  CA_PROVIDER_LABEL, CA_PROVIDERS, ECONTRACT_KIND_LABEL, ECONTRACT_KINDS, ECONTRACT_MIN_SIGNATURES, ECONTRACT_STATE_LABEL, ECONTRACT_STATES, econtractInForce, econtractNext,
  fromDbDate, pdfIsIncrementalOf, pdfLatestSigningTime, pdfSignatureCount, toDbDate, type EContractKind, type EContractState, type IsoDate,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { econtractGuardOn, salesContractSigned, signedCreditMax, vnToday } from '../common/econtract-guard';
import { runsBackground } from '../common/runtime-role';
import { mediaMaxBytes } from '../media/media-storage';
import { MediaService } from '../media/media.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

const EDIT = [Role.SALES, Role.MANAGER];
const VIEW = [Role.SALES, Role.MANAGER, Role.ACCOUNTANT];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const warnDays = () => { const n = Number(process.env.ECONTRACT_EXPIRY_WARN_DAYS ?? 30); return Number.isInteger(n) && n >= 1 && n <= 180 ? n : 30; };
const vnd = (n: bigint) => n.toLocaleString('vi-VN');

export class EContractDto {
  @IsIn(ECONTRACT_KINDS) kind!: EContractKind;
  @IsOptional() @IsString() agentId?: string;
  @IsOptional() @IsString() supplierId?: string;
  @IsOptional() @IsString() salesContractId?: string;
  @IsString() @MinLength(3) @MaxLength(200) title!: string;
  @IsOptional() @Matches(/^\d{1,15}$/) creditLimit?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @Matches(ISO) effectiveFrom!: string;
  @Matches(ISO) effectiveTo!: string;
  @IsOptional() @IsIn(CA_PROVIDERS) caProvider?: string;
  @IsOptional() @IsString() @MaxLength(120) counterpartySignerName?: string;
  @IsOptional() @IsString() @MaxLength(120) internalSignerName?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class EContractUploadDto {
  @IsOptional() @IsString() @MaxLength(120) signerName?: string;
  @IsOptional() @IsIn(CA_PROVIDERS) caProvider?: string;
}
export class EContractVoidDto {
  @IsString() @MinLength(10) @MaxLength(500) reason!: string;
}
export class EContractListQuery {
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsIn(ECONTRACT_STATES) state?: string;
  @IsOptional() @IsIn(ECONTRACT_KINDS) kind?: string;
  @IsOptional() @IsString() agentId?: string;
}

type Step = 'draft' | 'counterparty' | 'internal';

@Injectable()
export class EContractsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('EContracts');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly media: MediaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = Number(process.env.ECONTRACT_SCAN_MS ?? 3600_000);
    if (Number.isFinite(every) && every > 0) {
      this.timer = setInterval(() => void this.scan('econtract-scan').catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private canEdit(u: AuthUser, pid: string) {
    return can(u, EDIT, pid) && hasPerm(u, 'SM.ECONTRACT', pid);
  }
  private canSign(u: AuthUser, pid: string) {
    return can(u, [Role.MANAGER], pid) && hasPerm(u, 'SM.ECONTRACT.SIGN', pid);
  }

  private async load(id: string, tx: Tx | PrismaService = this.prisma, lock = false) {
    if (lock) await (tx as Tx).$queryRaw`SELECT id FROM e_contracts WHERE id = ${id}::uuid FOR UPDATE`;
    const c = await tx.eContract.findUnique({
      where: { id },
      include: {
        agent: { select: { id: true, code: true, name: true, kind: true, creditLimit: true, paymentTermDays: true } },
        supplier: { select: { id: true, code: true, name: true } },
        salesContract: { select: { id: true, code: true, propertyId: true, isActive: true, validFrom: true, validTo: true } },
      },
    });
    if (!c) throw new NotFoundException('Không có hợp đồng điện tử');
    return c;
  }
  private view(c: Awaited<ReturnType<EContractsService['load']>>, today = vnToday()) {
    const to = fromDbDate(c.effectiveTo);
    const daysLeft = Math.round((Date.parse(to) - Date.parse(today)) / 86_400_000);
    return {
      ...c,
      effectiveFrom: fromDbDate(c.effectiveFrom),
      effectiveTo: to,
      stateLabel: ECONTRACT_STATE_LABEL[c.state as EContractState] ?? c.state,
      kindLabel: ECONTRACT_KIND_LABEL[c.kind as EContractKind] ?? c.kind,
      caProviderLabel: c.caProvider ? CA_PROVIDER_LABEL[c.caProvider as (typeof CA_PROVIDERS)[number]] ?? c.caProvider : null,
      inForce: econtractInForce({ state: c.state, effectiveTo: to }, today) && fromDbDate(c.effectiveFrom) <= today,
      daysLeft: c.state === 'FULLY_SIGNED' ? daysLeft : null,
      expiringSoon: c.state === 'FULLY_SIGNED' && daysLeft >= 0 && daysLeft <= warnDays(),
      counterparty: c.agent?.name ?? c.supplier?.name ?? null,
    };
  }

  async list(q: EContractListQuery, u: AuthUser) {
    const rows = await this.prisma.eContract.findMany({
      where: { propertyId: q.propertyId || undefined, state: q.state || undefined, kind: q.kind || undefined, agentId: q.agentId || undefined },
      include: {
        agent: { select: { id: true, code: true, name: true, kind: true, creditLimit: true, paymentTermDays: true } },
        supplier: { select: { id: true, code: true, name: true } },
        salesContract: { select: { id: true, code: true, propertyId: true, isActive: true, validFrom: true, validTo: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 500,
    });
    const today = vnToday();
    const mine = rows.filter((r) => can(u, VIEW, r.propertyId)).map((r) => this.view(r, today));
    const by = (s: string) => mine.filter((r) => r.state === s).length;
    return {
      rows: mine,
      summary: { draft: by('DRAFT'), waitingCounterparty: by('PENDING_COUNTERPARTY_SIGN'), waitingInternal: by('PENDING_INTERNAL_CA_SIGN'), signed: by('FULLY_SIGNED'), expiringSoon: mine.filter((r) => r.expiringSoon).length, expired: by('EXPIRED') },
      guard: econtractGuardOn(),
      warnDays: warnDays(),
      pendingSalesContracts: econtractGuardOn() ? await this.pendingSalesContracts(u) : [],
    };
  }

  /** Hợp đồng giá tạo khi bật kiểm soát, đang chờ hợp đồng điện tử ký đủ để có hiệu lực */
  private async pendingSalesContracts(u: AuthUser) {
    const rows = await this.prisma.salesContract.findMany({
      where: { isActive: false, validTo: { gte: toDbDate(vnToday()) }, econtractRequiredAt: { not: null } },
      select: { id: true, code: true, propertyId: true, agentId: true, validFrom: true, validTo: true, agent: { select: { name: true } }, eContracts: { select: { id: true, state: true, contractNo: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.filter((r) => can(u, VIEW, r.propertyId)).map((r) => ({ ...r, validFrom: fromDbDate(r.validFrom), validTo: fromDbDate(r.validTo) }));
  }

  async get(id: string, u: AuthUser) {
    const c = await this.load(id);
    if (!can(u, VIEW, c.propertyId)) throw new ForbiddenException('Không có quyền xem hợp đồng điện tử này');
    const history = await this.prisma.auditLog.findMany({ where: { entity: 'e_contract', entityId: id }, orderBy: { at: 'asc' }, select: { action: true, actor: true, at: true, after: true } });
    return { ...this.view(c), history };
  }

  async create(propertyId: string, dto: EContractDto, u: AuthUser) {
    if (!this.canEdit(u, propertyId)) throw new ForbiddenException('Cần quyền hợp đồng điện tử (SM.ECONTRACT) tại cơ sở này');
    if (!(await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true } }))) throw new NotFoundException('Không có cơ sở');
    if (dto.effectiveFrom > dto.effectiveTo) throw new BadRequestException('Ngày bắt đầu hiệu lực sau ngày hết hạn');
    let agentId: string | null = null;
    let supplierId: string | null = null;
    let salesContractId: string | null = null;
    let creditLimit: bigint | null = null;
    if (dto.kind === 'VENDOR') {
      if (!dto.supplierId) throw new BadRequestException('Hợp đồng nhà cung cấp cần chọn nhà cung cấp');
      const s = await this.prisma.supplier.findUnique({ where: { id: dto.supplierId }, select: { id: true } });
      if (!s) throw new BadRequestException('Không có nhà cung cấp này');
      supplierId = s.id;
    } else {
      if (!dto.agentId) throw new BadRequestException('Cần chọn đại lý / công ty');
      const a = await this.prisma.salesAgent.findUnique({ where: { id: dto.agentId }, select: { id: true, isActive: true } });
      if (!a?.isActive) throw new BadRequestException('Đối tác không tồn tại hoặc đã ngừng');
      agentId = a.id;
      if (dto.kind === 'CORPORATE_CREDIT') {
        if (!dto.creditLimit || BigInt(dto.creditLimit) <= 0n) throw new BadRequestException('Hợp đồng tín dụng phải ghi hạn mức công nợ (lớn hơn 0)');
        creditLimit = BigInt(dto.creditLimit);
      }
      if (dto.salesContractId) {
        if (dto.kind !== 'AGENCY_RATE') throw new BadRequestException('Chỉ hợp đồng giá mới gắn với hợp đồng giá trong hệ thống');
        const sc = await this.prisma.salesContract.findUnique({ where: { id: dto.salesContractId }, select: { id: true, agentId: true, propertyId: true } });
        if (!sc || sc.agentId !== agentId) throw new BadRequestException('Hợp đồng giá không thuộc đối tác này');
        if (sc.propertyId !== propertyId) throw new BadRequestException('Hợp đồng giá thuộc cơ sở khác: lập hợp đồng điện tử ở cơ sở của hợp đồng giá');
        const open = await this.prisma.eContract.findFirst({ where: { salesContractId: sc.id, state: { in: ['DRAFT', 'PENDING_COUNTERPARTY_SIGN', 'PENDING_INTERNAL_CA_SIGN'] } }, select: { contractNo: true } });
        if (open) throw new ConflictException(`Hợp đồng giá này đang có hợp đồng điện tử ${open.contractNo} chưa ký xong`);
        salesContractId = sc.id;
      }
    }
    return this.prisma.$transaction(async (tx) => {
      const ym = vnToday().slice(2, 7).replace('-', '');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'econtract:' + ym}))`;
      const n = await tx.eContract.count({ where: { contractNo: { startsWith: `HD${ym}-` } } });
      const c = await tx.eContract.create({
        data: {
          contractNo: `HD${ym}-${String(n + 1).padStart(4, '0')}`, kind: dto.kind, propertyId, agentId, supplierId, salesContractId, title: dto.title.trim(), creditLimit,
          paymentTermDays: dto.paymentTermDays ?? null, effectiveFrom: toDbDate(dto.effectiveFrom), effectiveTo: toDbDate(dto.effectiveTo), caProvider: dto.caProvider ?? null,
          counterpartySignerName: dto.counterpartySignerName?.trim() || null, internalSignerName: dto.internalSignerName?.trim() || null, note: dto.note?.trim() || null, createdBy: u.username,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'econtract.create', entity: 'e_contract', entityId: c.id, after: { no: c.contractNo, kind: c.kind, agentId, supplierId, salesContractId, creditLimit, effectiveFrom: dto.effectiveFrom, effectiveTo: dto.effectiveTo } });
      return this.view(await this.load(c.id, tx));
    });
  }

  /** Tải bản nháp (chưa ký) để gửi đối tác: chỉ khi còn nháp */
  async uploadDraft(id: string, file: { buffer: Buffer; originalname?: string } | undefined, u: AuthUser) {
    const c0 = await this.load(id);
    if (!this.canEdit(u, c0.propertyId)) throw new ForbiddenException('Cần quyền hợp đồng điện tử (SM.ECONTRACT)');
    if (c0.state !== 'DRAFT') throw new ConflictException('Chỉ thay bản nháp khi hợp đồng còn nháp');
    const buf = this.pdf(file);
    const m = await this.media.store(c0.propertyId, { buffer: buf, originalname: file?.originalname }, { category: 'CONTRACT', title: `${c0.contractNo} bản nháp`, status: MediaStatus.APPROVED }, u);
    return this.prisma.$transaction(async (tx) => {
      const c = await this.load(id, tx, true);
      if (c.state !== 'DRAFT') throw new ConflictException('Chỉ thay bản nháp khi hợp đồng còn nháp');
      await tx.eContract.update({ where: { id }, data: { draftMediaId: m.id, draftSha256: m.sha256 } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'econtract.draft', entity: 'e_contract', entityId: id, after: { mediaId: m.id, sha256: m.sha256, signatures: pdfSignatureCount(buf) } });
      return this.view(await this.load(id, tx));
    });
  }

  async send(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.load(id, tx, true);
      if (!this.canEdit(u, c.propertyId)) throw new ForbiddenException('Cần quyền hợp đồng điện tử (SM.ECONTRACT)');
      const next = econtractNext(c.state as EContractState, 'SEND');
      if (!next) throw new ConflictException(`Hợp đồng đang ở trạng thái "${ECONTRACT_STATE_LABEL[c.state as EContractState]}", không gửi ký được`);
      await tx.eContract.update({ where: { id }, data: { state: next, sentAt: new Date(), sentBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'econtract.send', entity: 'e_contract', entityId: id, before: { state: c.state }, after: { state: next } });
      return this.view(await this.load(id, tx));
    });
  }

  private pdf(file: { buffer: Buffer } | undefined) {
    if (!file?.buffer?.length) throw new BadRequestException('Chưa chọn tệp PDF');
    if (pdfSignatureCount(new Uint8Array(file.buffer)) < 0) throw new BadRequestException('Tệp không phải PDF');
    return file.buffer;
  }

  /** Bản đối tác đã ký số: ≥ 1 chữ ký trong tệp; có bản nháp thì phải ký tiếp trên đúng bản nháp */
  async counterpartySigned(id: string, file: { buffer: Buffer; originalname?: string } | undefined, dto: EContractUploadDto, u: AuthUser) {
    const c0 = await this.load(id);
    if (!this.canEdit(u, c0.propertyId)) throw new ForbiddenException('Cần quyền hợp đồng điện tử (SM.ECONTRACT)');
    if (!econtractNext(c0.state as EContractState, 'COUNTERPARTY_SIGNED')) throw new ConflictException('Hợp đồng chưa gửi đối tác ký, hoặc đối tác đã ký');
    const buf = this.pdf(file);
    const bytes = new Uint8Array(buf);
    const sigs = pdfSignatureCount(bytes);
    if (sigs < ECONTRACT_MIN_SIGNATURES.COUNTERPARTY_SIGNED) throw new ConflictException({ statusCode: 409, code: 'ECONTRACT_NOT_SIGNED', message: 'Tệp PDF chưa có chữ ký số nào: tải bản đối tác đã ký số (không phải bản scan, bản in)' });
    if (c0.draftMediaId) {
      const draft = await this.media.sealedFile(c0.propertyId, c0.draftMediaId);
      if (!pdfIsIncrementalOf(new Uint8Array(draft.data), bytes)) throw new ConflictException({ statusCode: 409, code: 'ECONTRACT_NOT_INCREMENTAL', message: 'Bản đối tác ký không phải ký tiếp trên đúng bản nháp đã gửi (nội dung đã bị thay đổi hoặc là bản khác)' });
    }
    const signedAt = pdfLatestSigningTime(bytes);
    const m = await this.media.store(c0.propertyId, { buffer: buf, originalname: file?.originalname }, { category: 'CONTRACT', title: `${c0.contractNo} đối tác đã ký`, status: MediaStatus.APPROVED }, u);
    return this.prisma.$transaction(async (tx) => {
      const c = await this.load(id, tx, true);
      const next = econtractNext(c.state as EContractState, 'COUNTERPARTY_SIGNED');
      if (!next) throw new ConflictException('Hợp đồng chưa gửi đối tác ký, hoặc đối tác đã ký');
      await tx.eContract.update({
        where: { id },
        data: {
          state: next, counterpartyMediaId: m.id, counterpartySha256: m.sha256, counterpartySignatures: sigs, counterpartySignedAt: signedAt, counterpartyUploadedAt: new Date(), counterpartyUploadedBy: u.username,
          counterpartySignerName: dto.signerName?.trim() || c.counterpartySignerName,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'econtract.counterparty_signed', entity: 'e_contract', entityId: id, before: { state: c.state }, after: { state: next, sha256: m.sha256, signatures: sigs, signedAt } });
      return this.view(await this.load(id, tx));
    });
  }

  /**
   * Bản công ty ký số từ xa (Remote CA) tiếp trên bản đối tác đã ký: nhiều chữ ký hơn bản đối tác, ký tiếp đúng bản đó.
   * Ký đủ: hợp đồng giá gắn kèm có hiệu lực; hợp đồng tín dụng áp hạn mức khi tới ngày hiệu lực.
   */
  async internalSigned(id: string, file: { buffer: Buffer; originalname?: string } | undefined, dto: EContractUploadDto, u: AuthUser) {
    const c0 = await this.load(id);
    if (!this.canSign(u, c0.propertyId)) throw new ForbiddenException('Cần quyền ký hợp đồng điện tử phía công ty (SM.ECONTRACT.SIGN)');
    if (!econtractNext(c0.state as EContractState, 'INTERNAL_SIGNED') || !c0.counterpartyMediaId) throw new ConflictException('Hợp đồng chưa có bản đối tác đã ký, hoặc đã ký đủ');
    const buf = this.pdf(file);
    const bytes = new Uint8Array(buf);
    const sigs = pdfSignatureCount(bytes);
    const need = Math.max(ECONTRACT_MIN_SIGNATURES.INTERNAL_SIGNED, (c0.counterpartySignatures ?? 1) + 1);
    if (sigs < need) throw new ConflictException({ statusCode: 409, code: 'ECONTRACT_NOT_SIGNED', message: `Tệp có ${sigs} chữ ký số, cần ít nhất ${need} (chữ ký đối tác và chữ ký số của công ty)` });
    const cp = await this.media.sealedFile(c0.propertyId, c0.counterpartyMediaId);
    if (!pdfIsIncrementalOf(new Uint8Array(cp.data), bytes)) throw new ConflictException({ statusCode: 409, code: 'ECONTRACT_NOT_INCREMENTAL', message: 'Bản công ty ký không phải ký tiếp trên đúng bản đối tác đã ký (chữ ký đối tác sẽ mất hiệu lực)' });
    const signedAt = pdfLatestSigningTime(bytes);
    const m = await this.media.store(c0.propertyId, { buffer: buf, originalname: file?.originalname }, { category: 'CONTRACT', title: `${c0.contractNo} đã ký đủ`, status: MediaStatus.APPROVED }, u);
    return this.prisma.$transaction(async (tx) => {
      const c = await this.load(id, tx, true);
      const next = econtractNext(c.state as EContractState, 'INTERNAL_SIGNED');
      if (!next) throw new ConflictException('Hợp đồng chưa có bản đối tác đã ký, hoặc đã ký đủ');
      const now = new Date();
      await tx.eContract.update({
        where: { id },
        data: {
          state: next, internalMediaId: m.id, internalSha256: m.sha256, internalSignatures: sigs, internalSignedAt: signedAt, internalUploadedAt: now, internalUploadedBy: u.username, fullySignedAt: now,
          internalSignerName: dto.signerName?.trim() || c.internalSignerName, caProvider: dto.caProvider ?? c.caProvider,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'econtract.fully_signed', entity: 'e_contract', entityId: id, before: { state: c.state }, after: { state: next, sha256: m.sha256, signatures: sigs, signedAt, caProvider: dto.caProvider ?? c.caProvider } });
      const effects = await this.activateTx(tx, id, u.username);
      return { ...this.view(await this.load(id, tx)), effects };
    });
  }

  /** Áp hiệu lực của hợp đồng đã ký đủ: kích hoạt hợp đồng giá gắn kèm; áp hạn mức tín dụng khi tới ngày hiệu lực */
  private async activateTx(tx: Tx, id: string, actor: string, today = vnToday()) {
    const c = await this.load(id, tx);
    const effects: string[] = [];
    if (c.state !== 'FULLY_SIGNED') return effects;
    const from = fromDbDate(c.effectiveFrom);
    const to = fromDbDate(c.effectiveTo);
    if (today > to) return effects;
    if (c.salesContract && !c.salesContract.isActive && fromDbDate(c.salesContract.validTo) >= today) {
      await tx.salesContract.update({ where: { id: c.salesContract.id }, data: { isActive: true, endedOn: null } });
      await this.audit.log(tx, { actor, propertyId: c.salesContract.propertyId, action: 'sales.contract.activate_econtract', entity: 'sales_contract', entityId: c.salesContract.id, after: { econtract: c.contractNo } });
      effects.push(`Hợp đồng giá ${c.salesContract.code} đã có hiệu lực`);
    }
    if (c.kind === 'CORPORATE_CREDIT' && c.agent && c.creditLimit !== null && !c.creditAppliedAt && from <= today) {
      await tx.salesAgent.update({ where: { id: c.agent.id }, data: { creditLimit: c.creditLimit, paymentTermDays: c.paymentTermDays ?? undefined } });
      await tx.eContract.update({ where: { id }, data: { creditAppliedAt: new Date() } });
      await this.audit.log(tx, { actor, action: 'ar.credit_limit_econtract', entity: 'sales_agent', entityId: c.agent.id, before: { creditLimit: c.agent.creditLimit, paymentTermDays: c.agent.paymentTermDays }, after: { creditLimit: c.creditLimit, paymentTermDays: c.paymentTermDays, econtract: c.contractNo } });
      effects.push(`Hạn mức công nợ của ${c.agent.name} thành ${vnd(c.creditLimit)} ₫`);
    } else if (c.kind === 'CORPORATE_CREDIT' && from > today) {
      effects.push(`Hạn mức ${vnd(c.creditLimit ?? 0n)} ₫ sẽ áp từ ngày hiệu lực`);
    }
    return effects;
  }

  async void(id: string, dto: EContractVoidDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.load(id, tx, true);
      if (!this.canSign(u, c.propertyId)) throw new ForbiddenException('Cần quyền SM.ECONTRACT.SIGN để huỷ hợp đồng điện tử');
      const next = econtractNext(c.state as EContractState, 'VOID');
      if (!next) throw new ConflictException('Hợp đồng đã ký đủ không huỷ được: để hết hạn hoặc lập phụ lục / hợp đồng thanh lý mới');
      await tx.eContract.update({ where: { id }, data: { state: next, voidedAt: new Date(), voidedBy: u.username, voidReason: dto.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'econtract.void', entity: 'e_contract', entityId: id, before: { state: c.state }, after: { state: next, reason: dto.reason } });
      return this.view(await this.load(id, tx));
    });
  }

  async file(id: string, step: Step, u: AuthUser) {
    const c = await this.load(id);
    if (!can(u, VIEW, c.propertyId)) throw new ForbiddenException('Không có quyền xem hợp đồng điện tử này');
    const mediaId = step === 'draft' ? c.draftMediaId : step === 'counterparty' ? c.counterpartyMediaId : c.internalMediaId;
    if (!mediaId) throw new NotFoundException('Chưa có tệp ở bước này');
    const f = await this.media.sealedFile(c.propertyId, mediaId);
    await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'econtract.file_view', entity: 'e_contract', entityId: id, after: { step, mediaId, sha256: f.sha256, intact: f.sha256 === f.storedSha256 } }));
    return { ...f, name: `${c.contractNo}-${step}.pdf` };
  }

  /** Quét: hết hạn → ngừng hợp đồng giá gắn kèm, hạ hạn mức tín dụng; tới ngày hiệu lực → áp hạn mức */
  async scan(actor: string, today = vnToday()) {
    const unlock = this.redis ? await this.redis.tryLock('econtract:scan', 10 * 60_000) : null;
    if (this.redis && !unlock) return { expired: 0, applied: 0 };
    try {
      let expired = 0;
      let applied = 0;
      const due = await this.prisma.eContract.findMany({ where: { state: 'FULLY_SIGNED', effectiveTo: { lt: toDbDate(today) } }, select: { id: true } });
      for (const d of due) {
        await this.prisma.$transaction(async (tx) => {
          const c = await this.load(d.id, tx, true);
          if (c.state !== 'FULLY_SIGNED' || fromDbDate(c.effectiveTo) >= today) return;
          await tx.eContract.update({ where: { id: c.id }, data: { state: 'EXPIRED', expiredAt: new Date() } });
          await this.audit.log(tx, { actor, propertyId: c.propertyId, action: 'econtract.expire', entity: 'e_contract', entityId: c.id, before: { state: c.state }, after: { state: 'EXPIRED', effectiveTo: fromDbDate(c.effectiveTo) } });
          if (c.salesContract?.isActive && !(await salesContractSigned(tx, c.salesContract.id, today))) {
            await tx.salesContract.update({ where: { id: c.salesContract.id }, data: { isActive: false, endedOn: (await tx.property.findUniqueOrThrow({ where: { id: c.salesContract.propertyId }, select: { businessDate: true } })).businessDate } });
            await this.audit.log(tx, { actor, propertyId: c.salesContract.propertyId, action: 'sales.contract.deactivate_econtract', entity: 'sales_contract', entityId: c.salesContract.id, after: { econtract: c.contractNo, reason: 'Hợp đồng điện tử hết hạn' } });
          }
          if (c.kind === 'CORPORATE_CREDIT' && c.agent && c.creditAppliedAt) {
            const keep = (await signedCreditMax(tx, c.agent.id, today)) ?? 0n;
            if (c.agent.creditLimit === null || c.agent.creditLimit > keep) {
              await tx.salesAgent.update({ where: { id: c.agent.id }, data: { creditLimit: keep } });
              await this.audit.log(tx, { actor, action: 'ar.credit_limit_econtract_expire', entity: 'sales_agent', entityId: c.agent.id, before: { creditLimit: c.agent.creditLimit }, after: { creditLimit: keep, econtract: c.contractNo } });
            }
          }
          expired++;
        });
      }
      const pending = await this.prisma.eContract.findMany({ where: { state: 'FULLY_SIGNED', kind: 'CORPORATE_CREDIT', creditAppliedAt: null, effectiveFrom: { lte: toDbDate(today) }, effectiveTo: { gte: toDbDate(today) } }, select: { id: true } });
      for (const p of pending) {
        await this.prisma.$transaction(async (tx) => {
          await this.load(p.id, tx, true);
          if ((await this.activateTx(tx, p.id, actor, today)).length) applied++;
        });
      }
      return { expired, applied };
    } finally {
      if (unlock) await unlock();
    }
  }
}

@Controller()
export class EContractsController {
  constructor(private readonly svc: EContractsService) {}

  @Allow(VIEW, 'any')
  @Get('econtracts')
  list(@Query() q: EContractListQuery, @CurrentUser() u: AuthUser) {
    return this.svc.list(q, u);
  }
  @Allow(VIEW, 'any')
  @Get('econtracts/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.get(id, u);
  }
  @Allow(EDIT, 'param:propertyId')
  @Perm('SM.ECONTRACT')
  @Post('properties/:propertyId/econtracts')
  create(@Param('propertyId') pid: string, @Body() dto: EContractDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(pid, dto, u);
  }
  @Allow(EDIT, 'any')
  @Perm('SM.ECONTRACT')
  @Post('econtracts/:id/draft')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: mediaMaxBytes() } }))
  draft(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.uploadDraft(id, file, u);
  }
  @Allow(EDIT, 'any')
  @Perm('SM.ECONTRACT')
  @Post('econtracts/:id/send')
  @HttpCode(200)
  send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.send(id, u);
  }
  @Allow(EDIT, 'any')
  @Perm('SM.ECONTRACT')
  @Post('econtracts/:id/counterparty-signed')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: mediaMaxBytes() } }))
  counterparty(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined, @Body() dto: EContractUploadDto, @CurrentUser() u: AuthUser) {
    return this.svc.counterpartySigned(id, file, dto, u);
  }
  @Allow([Role.MANAGER], 'any')
  @Perm('SM.ECONTRACT.SIGN')
  @Sensitive()
  @Post('econtracts/:id/internal-signed')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: mediaMaxBytes() } }))
  internal(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined, @Body() dto: EContractUploadDto, @CurrentUser() u: AuthUser) {
    return this.svc.internalSigned(id, file, dto, u);
  }
  @Allow([Role.MANAGER], 'any')
  @Perm('SM.ECONTRACT.SIGN')
  @Post('econtracts/:id/void')
  @HttpCode(200)
  void(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EContractVoidDto, @CurrentUser() u: AuthUser) {
    return this.svc.void(id, dto, u);
  }
  @Allow(VIEW, 'any')
  @Sensitive()
  @Get('econtracts/:id/files/:step')
  async file(@Param('id', ParseUUIDPipe) id: string, @Param('step') step: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    if (!['draft', 'counterparty', 'internal'].includes(step)) throw new NotFoundException('Không có bước này');
    const f = await this.svc.file(id, step as Step, u);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Content-Sha256', f.sha256);
    res.send(f.data);
  }
  /** Chạy quét hết hạn / áp hạn mức ngay (máy chủ tự quét mỗi giờ) */
  @Allow([Role.MANAGER], 'any')
  @Perm('SM.ECONTRACT.SIGN')
  @Post('econtracts/run-scan')
  @HttpCode(200)
  runScan(@CurrentUser() u: AuthUser) {
    return this.svc.scan(u.username);
  }
}
