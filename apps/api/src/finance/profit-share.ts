import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Prisma, Role } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import {
  BASE_FEE_ON, fromDbDate, isInterCompanyEntry, PARTNER_ROLES, periodInContract, periodRange, PROFIT_SHARE_KINDS, profitShareWaterfall, splitDistributable, toDbDate, validateShares,
  type BaseFeeOn, type IsoDate, type ProfitShareTerms,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';

const FIN = [Role.ACCOUNTANT, Role.MANAGER];
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Phase 178: chỉ chốt bảng chia khi kỳ kế toán đã khoá sổ (số liệu không đổi nữa); 'off' cho phép chốt kỳ đang mở */
export const profitShareRequireClosed = () => (process.env.PROFIT_SHARE_REQUIRE_CLOSED ?? 'on').toLowerCase() !== 'off';

class PartnerDto {
  @IsString() @MinLength(2) @MaxLength(150) name!: string;
  @IsIn([...PARTNER_ROLES]) role!: string;
  @IsOptional() @IsUUID() organizationId?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(10000) shareBp!: number;
}
class TermsDto {
  @Type(() => Number) @IsInt() @Min(0) @Max(5000) baseFeeBp!: number;
  @IsIn([...BASE_FEE_ON]) baseFeeOn!: BaseFeeOn;
  @Type(() => Number) @IsInt() @Min(0) @Max(5000) incentiveFeeBp!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(10000) incentiveHurdleBp!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(2000) ffeReserveBp!: number;
  @IsBoolean() includeCorporateAlloc!: boolean;
  @IsBoolean() lossCarryForward!: boolean;
}
export class ProfitShareContractDto extends TermsDto {
  @Matches(/^[A-Z0-9_.-]{3,30}$/, { message: 'Mã hợp đồng: 3-30 chữ in hoa, số, . _ -' }) code!: string;
  @IsString() @MaxLength(30) propertyId!: string;
  @IsIn([...PROFIT_SHARE_KINDS]) kind!: string;
  @IsString() @MinLength(3) @MaxLength(200) name!: string;
  @Matches(DATE) startDate!: string;
  @IsOptional() @Matches(DATE) endDate?: string;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PartnerDto) partners!: PartnerDto[];
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
export class UpdateProfitShareContractDto {
  @IsOptional() @IsString() @MinLength(3) @MaxLength(200) name?: string;
  @IsOptional() @Matches(DATE) endDate?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  /** chỉ khi chưa có bảng chia chốt */
  @IsOptional() @ValidateNested() @Type(() => TermsDto) terms?: TermsDto;
  @IsOptional() @IsArray() @ArrayMinSize(2) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PartnerDto) partners?: PartnerDto[];
}
class PeriodQuery {
  @Matches(PERIOD, { message: 'Kỳ phải dạng YYYY-MM' }) period!: string;
}
class ListQuery {
  @IsOptional() @IsString() @MaxLength(30) propertyId?: string;
  @IsOptional() @IsUUID() contractId?: string;
}
export class IssueStatementDto {
  @Matches(PERIOD, { message: 'Kỳ phải dạng YYYY-MM' }) period!: string;
}
export class VoidStatementDto {
  @IsString() @MinLength(10) @MaxLength(500) reason!: string;
}

const prevPeriod = (p: string) => {
  const [y, m] = p.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
const termsOf = (c: { baseFeeBp: number; baseFeeOn: string; incentiveFeeBp: number; incentiveHurdleBp: number; ffeReserveBp: number; lossCarryForward: boolean }): ProfitShareTerms => ({
  baseFeeBp: c.baseFeeBp, baseFeeOn: c.baseFeeOn as BaseFeeOn, incentiveFeeBp: c.incentiveFeeBp, incentiveHurdleBp: c.incentiveHurdleBp, ffeReserveBp: c.ffeReserveBp, lossCarryForward: c.lossCarryForward,
});

/**
 * Lãi lỗ hoạt động của một cơ sở trong kỳ từ sổ cái (cùng cách tính GOP của báo cáo lãi lỗ toàn chuỗi, Phase 26):
 * doanh thu thuần = 511 − 521; chi phí trực tiếp = 632; chi phí cố định = 641, 642 gắn cơ sở (trừ bút toán phân bổ chi phí công ty
 * và khấu hao TSCĐ, để riêng). Giao dịch nội bộ với cơ sở khác giữ nguyên (là doanh thu / chi phí thật của cơ sở này). Bỏ kết chuyển.
 */
export async function propertyOperatingPnl(db: Tx | PrismaService, propertyId: string, from: IsoDate, to: IsoDate) {
  const lines = await db.glLine.findMany({
    where: { propertyId, postingDate: { gte: toDbDate(from), lte: toDbDate(to) }, entry: { voucherType: { not: 'KC' }, source: { not: 'CLOSING' } }, OR: ['511', '521', '632', '641', '642'].map((p) => ({ accountCode: { startsWith: p } })) },
    select: { accountCode: true, debit: true, credit: true, description: true, entry: { select: { source: true, reversalOf: { select: { source: true } } } } },
  });
  let revenue = 0n, directCost = 0n, fixedCost = 0n, corporateAlloc = 0n, interCompany = 0n;
  for (const l of lines) {
    const a = l.accountCode, dr = l.debit - l.credit;
    if ((l.entry.source === 'ALLOC' || l.entry.reversalOf?.source === 'ALLOC') && (a.startsWith('641') || a.startsWith('642'))) { corporateAlloc += dr; continue; }
    if (l.entry.source === 'DEPRECIATION' && (l.description ?? '').startsWith('Khấu hao')) continue;
    if (a.startsWith('511')) { revenue -= dr; if (isInterCompanyEntry(l.entry)) interCompany -= dr; }
    else if (a.startsWith('521')) revenue -= dr;
    else if (a.startsWith('632')) directCost += dr;
    else fixedCost += dr;
  }
  return { revenue, directCost, fixedCost, corporateAlloc, interCompany };
}

/**
 * Phase 178: hợp đồng chia lợi nhuận (BCC, liên doanh, hợp đồng quản lý) và bảng chia hằng tháng.
 * Thác chia: doanh thu thuần → GOP → phí quản lý cơ bản + khuyến khích → quỹ FF&E → lợi nhuận được chia → bù lỗ kỳ trước → các bên.
 * Bảng chia chốt theo thứ tự tháng, chỉ khi kỳ đã khoá sổ; đã chốt không sửa (trigger), huỷ có lý do để chốt lại.
 * Không tự ghi sổ cái: kế toán hạch toán chia lợi nhuận theo hợp đồng từ bảng đã chốt.
 */
@Injectable()
export class ProfitShareService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private viewable(u: AuthUser, pid: string) {
    return can(u, FIN, pid) && hasPerm(u, 'FIN.PROFIT_SHARE', pid);
  }
  private assertEdit(u: AuthUser, pid: string) {
    if (!can(u, FIN, pid) || !hasPerm(u, 'FIN.PROFIT_SHARE.EDIT', pid)) throw new ForbiddenException('Cần quyền FIN.PROFIT_SHARE.EDIT tại cơ sở này');
  }
  private async contract(id: string, u: AuthUser) {
    const c = await this.prisma.profitShareContract.findUnique({ where: { id }, include: { partners: { orderBy: { sortOrder: 'asc' } } } });
    if (!c || !this.viewable(u, c.propertyId)) throw new NotFoundException('Không có hợp đồng');
    return c;
  }

  private partnersOk(partners: PartnerDto[]) {
    const err = validateShares(partners.map((p) => ({ key: p.name.trim(), shareBp: p.shareBp })));
    if (err) throw new BadRequestException(err);
  }

  async list(u: AuthUser, q: ListQuery) {
    const rows = await this.prisma.profitShareContract.findMany({
      where: q.propertyId ? { propertyId: q.propertyId } : {},
      include: { partners: { orderBy: { sortOrder: 'asc' } }, property: { select: { name: true } }, statements: { where: { status: 'ISSUED' }, orderBy: { period: 'desc' }, take: 1, select: { period: true, distributable: true, lossOut: true } } },
      orderBy: [{ isActive: 'desc' }, { code: 'asc' }],
    });
    return rows.filter((c) => this.viewable(u, c.propertyId)).map(({ statements, property, ...c }) => ({
      ...c, propertyName: property.name, startDate: fromDbDate(c.startDate), endDate: c.endDate ? fromDbDate(c.endDate) : null,
      lastIssued: statements[0] ?? null, canEdit: hasPerm(u, 'FIN.PROFIT_SHARE.EDIT', c.propertyId) && can(u, FIN, c.propertyId),
    }));
  }

  async create(d: ProfitShareContractDto, u: AuthUser) {
    this.assertEdit(u, d.propertyId);
    if (!(await this.prisma.property.findUnique({ where: { id: d.propertyId }, select: { id: true } }))) throw new NotFoundException('Không có cơ sở');
    if (d.endDate && d.endDate < d.startDate) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    this.partnersOk(d.partners);
    const orgIds = d.partners.map((p) => p.organizationId).filter((x): x is string => !!x);
    if (orgIds.length && (await this.prisma.organization.count({ where: { id: { in: orgIds } } })) !== new Set(orgIds).size) throw new BadRequestException('Có pháp nhân không tồn tại');
    // một cơ sở, mỗi thời điểm một hợp đồng đang hiệu lực (tránh chia hai lần cùng một lợi nhuận)
    const overlap = await this.prisma.profitShareContract.findFirst({
      where: { propertyId: d.propertyId, isActive: true, startDate: { lte: d.endDate ? toDbDate(d.endDate as IsoDate) : new Date('9999-12-31') }, OR: [{ endDate: null }, { endDate: { gte: toDbDate(d.startDate as IsoDate) } }] },
      select: { code: true },
    });
    if (overlap) throw new ConflictException({ statusCode: 409, code: 'PROFIT_SHARE_OVERLAP', message: `Cơ sở đã có hợp đồng ${overlap.code} hiệu lực trùng thời gian: ghi ngày kết thúc hợp đồng cũ trước` });
    try {
      return await this.prisma.$transaction(async (tx) => {
        const c = await tx.profitShareContract.create({
          data: {
            code: d.code, propertyId: d.propertyId, kind: d.kind, name: d.name.trim(), startDate: toDbDate(d.startDate as IsoDate), endDate: d.endDate ? toDbDate(d.endDate as IsoDate) : null,
            baseFeeBp: d.baseFeeBp, baseFeeOn: d.baseFeeOn, incentiveFeeBp: d.incentiveFeeBp, incentiveHurdleBp: d.incentiveHurdleBp, ffeReserveBp: d.ffeReserveBp,
            includeCorporateAlloc: d.includeCorporateAlloc, lossCarryForward: d.lossCarryForward, note: d.note?.trim() || null, createdBy: u.username,
            partners: { create: d.partners.map((p, i) => ({ name: p.name.trim(), role: p.role, organizationId: p.organizationId ?? null, shareBp: p.shareBp, sortOrder: i })) },
          },
          include: { partners: true },
        });
        await this.audit.log(tx, { actor: u.username, propertyId: d.propertyId, action: 'profit_share.contract_create', entity: 'profit_share_contract', entityId: c.id, after: { code: c.code, kind: c.kind, terms: termsOf(c), includeCorporateAlloc: c.includeCorporateAlloc, partners: c.partners.map((p) => ({ name: p.name, role: p.role, shareBp: p.shareBp })) }, sensitive: true });
        return c;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Mã hợp đồng đã có');
      throw e;
    }
  }

  async update(id: string, d: UpdateProfitShareContractDto, u: AuthUser) {
    const c = await this.contract(id, u);
    this.assertEdit(u, c.propertyId);
    const issued = await this.prisma.profitShareStatement.count({ where: { contractId: id, status: 'ISSUED' } });
    if (issued && (d.terms || d.partners)) throw new ConflictException({ statusCode: 409, code: 'PROFIT_SHARE_LOCKED', message: 'Hợp đồng đã có bảng chia chốt: không sửa điều khoản, các bên; ghi ngày kết thúc và lập hợp đồng mới từ kỳ sau' });
    if (d.partners) this.partnersOk(d.partners);
    if (d.endDate && d.endDate < fromDbDate(c.startDate)) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.profitShareContract.update({
        where: { id },
        data: { name: d.name?.trim(), endDate: d.endDate ? toDbDate(d.endDate as IsoDate) : undefined, isActive: d.isActive, note: d.note !== undefined ? d.note.trim() || null : undefined, ...(d.terms ?? {}), updatedBy: u.username },
      });
      if (d.partners) {
        await tx.profitSharePartner.deleteMany({ where: { contractId: id } });
        await tx.profitSharePartner.createMany({ data: d.partners.map((p, i) => ({ contractId: id, name: p.name.trim(), role: p.role, organizationId: p.organizationId ?? null, shareBp: p.shareBp, sortOrder: i })) });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'profit_share.contract_update', entity: 'profit_share_contract', entityId: id, before: { terms: termsOf(c), endDate: c.endDate, isActive: c.isActive, partners: c.partners.map((p) => ({ name: p.name, shareBp: p.shareBp })) }, after: { terms: d.terms, endDate: d.endDate, isActive: d.isActive, partners: d.partners?.map((p) => ({ name: p.name, shareBp: p.shareBp })) }, sensitive: true });
      return out;
    });
  }

  /** Tính thác chia một kỳ (dùng cho xem trước và khi chốt) */
  private async compute(db: Tx | PrismaService, c: Awaited<ReturnType<ProfitShareService['contract']>>, period: string) {
    const { from, to } = periodRange(period);
    const pnl = await propertyOperatingPnl(db, c.propertyId, from as IsoDate, to as IsoDate);
    const prev = await db.profitShareStatement.findFirst({ where: { contractId: c.id, status: 'ISSUED', period: { lt: period } }, orderBy: { period: 'desc' }, select: { period: true, lossOut: true } });
    const operatingCost = pnl.directCost + pnl.fixedCost + (c.includeCorporateAlloc ? pnl.corporateAlloc : 0n);
    const w = profitShareWaterfall({ revenue: pnl.revenue, operatingCost, lossIn: prev?.lossOut ?? 0n }, termsOf(c));
    const split = splitDistributable(w.distributable, c.partners.map((p) => ({ key: p.id, shareBp: p.shareBp })));
    return { pnl, prevPeriod: prev?.period ?? null, waterfall: w, allocations: c.partners.map((p, i) => ({ partnerId: p.id, partnerName: p.name, role: p.role, shareBp: p.shareBp, amount: split[i].amount })) };
  }

  /** Điều kiện chốt kỳ: trong thời hạn hợp đồng, kỳ đã khoá sổ, chưa chốt, không có kỳ sau đã chốt, kỳ trước (trong hạn) đã chốt */
  private async blockers(db: Tx | PrismaService, c: { id: string; startDate: Date; endDate: Date | null }, period: string) {
    const out: string[] = [];
    const start = fromDbDate(c.startDate), end = c.endDate ? fromDbDate(c.endDate) : null;
    if (!periodInContract(period, start, end)) out.push('Kỳ nằm ngoài thời hạn hợp đồng');
    if (profitShareRequireClosed()) {
      const ap = await db.accountingPeriod.findUnique({ where: { month: period }, select: { status: true } });
      if (ap?.status !== 'CLOSED') out.push(`Kỳ kế toán ${period.slice(5)}/${period.slice(0, 4)} chưa khoá sổ`);
    }
    if (await db.profitShareStatement.count({ where: { contractId: c.id, period, status: 'ISSUED' } })) out.push('Kỳ này đã chốt');
    if (await db.profitShareStatement.count({ where: { contractId: c.id, period: { gt: period }, status: 'ISSUED' } })) out.push('Đã chốt kỳ sau: huỷ các kỳ sau trước');
    const prev = prevPeriod(period);
    if (periodInContract(prev, start, end) && !(await db.profitShareStatement.count({ where: { contractId: c.id, period: prev, status: 'ISSUED' } }))) out.push(`Chưa chốt kỳ trước (${prev.slice(5)}/${prev.slice(0, 4)}): chốt theo thứ tự tháng để bù lỗ đúng`);
    return out;
  }

  async preview(id: string, period: string, u: AuthUser) {
    const c = await this.contract(id, u);
    const r = await this.compute(this.prisma, c, period);
    return { contractId: id, period, ...r, blockers: await this.blockers(this.prisma, c, period) };
  }

  async issue(id: string, d: IssueStatementDto, u: AuthUser) {
    const c = await this.contract(id, u);
    this.assertEdit(u, c.propertyId);
    const out = await this.prisma.$transaction(async (tx) => {
      // chốt tuần tự theo hợp đồng: hai người bấm cùng lúc không tạo hai bảng
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'profit-share:' + id}))`;
      const block = await this.blockers(tx, c, d.period);
      if (block.length) throw new ConflictException({ statusCode: 409, code: 'PROFIT_SHARE_BLOCKED', message: block.join('; '), blockers: block });
      const r = await this.compute(tx, c, d.period);
      const yymm = d.period.slice(2, 4) + d.period.slice(5, 7);
      const seq = (await tx.profitShareStatement.count({ where: { statementNo: { startsWith: `CLN${yymm}-` } } })) + 1;
      const w = r.waterfall;
      const st = await tx.profitShareStatement.create({
        data: {
          statementNo: `CLN${yymm}-${String(seq).padStart(4, '0')}`, contractId: id, propertyId: c.propertyId, period: d.period,
          revenue: w.revenue, directCost: r.pnl.directCost, fixedCost: r.pnl.fixedCost, corporateAlloc: c.includeCorporateAlloc ? r.pnl.corporateAlloc : 0n, gop: w.gop,
          baseFee: w.baseFee, incentiveFee: w.incentiveFee, ffeReserve: w.ffeReserve, ndp: w.ndp, lossIn: w.lossIn, lossUsed: w.lossUsed, lossOut: w.lossOut, shortfall: w.shortfall, distributable: w.distributable,
          terms: { ...termsOf(c), includeCorporateAlloc: c.includeCorporateAlloc, gopMarginBp: w.gopMarginBp, incentiveEligible: w.incentiveEligible } as Prisma.InputJsonValue,
          issuedBy: u.username,
          allocations: { create: r.allocations.map((a) => ({ partnerId: a.partnerId, partnerName: a.partnerName, role: a.role, shareBp: a.shareBp, amount: a.amount })) },
        },
        include: { allocations: true },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'profit_share.issue', entity: 'profit_share_statement', entityId: st.id, after: { statementNo: st.statementNo, period: d.period, gop: w.gop, distributable: w.distributable, lossOut: w.lossOut }, sensitive: true });
      return st;
    });
    return out;
  }

  async voidStatement(id: string, d: VoidStatementDto, u: AuthUser) {
    const st = await this.prisma.profitShareStatement.findUnique({ where: { id } });
    if (!st || !this.viewable(u, st.propertyId)) throw new NotFoundException('Không có bảng chia');
    this.assertEdit(u, st.propertyId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'profit-share:' + st.contractId}))`;
      const cur = await tx.profitShareStatement.findUnique({ where: { id } });
      if (cur?.status !== 'ISSUED') throw new ConflictException('Bảng chia đã huỷ');
      if (await tx.profitShareStatement.count({ where: { contractId: st.contractId, status: 'ISSUED', period: { gt: st.period } } })) throw new ConflictException({ statusCode: 409, code: 'PROFIT_SHARE_LOCKED', message: 'Đã chốt kỳ sau: huỷ từ kỳ mới nhất trở về (lỗ mang sang phụ thuộc kỳ trước)' });
      const out = await tx.profitShareStatement.update({ where: { id }, data: { status: 'VOID', voidedBy: u.username, voidedAt: new Date(), voidReason: d.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: st.propertyId, action: 'profit_share.void', entity: 'profit_share_statement', entityId: id, before: { status: 'ISSUED' }, after: { status: 'VOID', reason: d.reason.trim() }, sensitive: true });
      return out;
    });
  }

  async statements(u: AuthUser, q: ListQuery) {
    const rows = await this.prisma.profitShareStatement.findMany({
      where: { ...(q.contractId ? { contractId: q.contractId } : {}), ...(q.propertyId ? { propertyId: q.propertyId } : {}) },
      include: { allocations: { orderBy: { shareBp: 'desc' } }, contract: { select: { code: true, name: true } } },
      orderBy: [{ period: 'desc' }, { issuedAt: 'desc' }],
      take: 200,
    });
    return rows.filter((s) => this.viewable(u, s.propertyId));
  }
}

@Controller('profit-share')
export class ProfitShareController {
  constructor(private readonly svc: ProfitShareService) {}

  @Allow(FIN, 'any') @Perm('FIN.PROFIT_SHARE') @Sensitive()
  @Get('contracts')
  list(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    return this.svc.list(u, q);
  }

  @Allow(FIN, 'any') @Perm('FIN.PROFIT_SHARE.EDIT')
  @Post('contracts')
  create(@Body() d: ProfitShareContractDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(d, u);
  }

  @Allow(FIN, 'any') @Perm('FIN.PROFIT_SHARE.EDIT')
  @Patch('contracts/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateProfitShareContractDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, d, u);
  }

  @Allow(FIN, 'any') @Perm('FIN.PROFIT_SHARE') @Sensitive()
  @Get('contracts/:id/preview')
  preview(@Param('id', ParseUUIDPipe) id: string, @Query() q: PeriodQuery, @CurrentUser() u: AuthUser) {
    return this.svc.preview(id, q.period, u);
  }

  @Allow(FIN, 'any') @Perm('FIN.PROFIT_SHARE.EDIT')
  @Post('contracts/:id/statements')
  issue(@Param('id', ParseUUIDPipe) id: string, @Body() d: IssueStatementDto, @CurrentUser() u: AuthUser) {
    return this.svc.issue(id, d, u);
  }

  @Allow(FIN, 'any') @Perm('FIN.PROFIT_SHARE') @Sensitive()
  @Get('statements')
  statements(@Query() q: ListQuery, @CurrentUser() u: AuthUser) {
    return this.svc.statements(u, q);
  }

  @Allow(FIN, 'any') @Perm('FIN.PROFIT_SHARE.EDIT')
  @HttpCode(200)
  @Post('statements/:id/void')
  void(@Param('id', ParseUUIDPipe) id: string, @Body() d: VoidStatementDto, @CurrentUser() u: AuthUser) {
    return this.svc.voidStatement(id, d, u);
  }
}
