import { defaultVatBpOn } from '../common/vat-default';
import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Prisma, type ChargeTaxRule } from '@lc/db';
import { DEPARTMENTS, describeTaxRule, fromDbDate, isDepartment, splitByRule, toDbDate, type TaxRuleLike } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { resolveTaxRuleTx } from '../common/tax-rule';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService, BOOK_ROLES } from './accounting.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ACCT = /^\d{3,10}$/;
/** Không đặt quy tắc cho chênh lệch tỷ giá, bán phiếu quà tặng (không phải doanh thu bán hàng, đã có cách hạch toán riêng) */
const NO_RULE_DEPARTMENTS = ['FX_GAIN_LOSS', 'GIFT_VOUCHER'];

export class TaxRuleDto {
  @IsOptional() @IsString() propertyId?: string;
  @IsString() department!: string;
  @Matches(DATE) effectiveFrom!: string;
  @IsIn(['PROPERTY', 'NONE', 'CUSTOM']) scMode!: 'PROPERTY' | 'NONE' | 'CUSTOM';
  @IsOptional() @IsInt() @Min(0) @Max(2000) scBp?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) vatBp?: number;
  @IsIn(['TAX_ON_SERVICE_CHARGE', 'BASE_AMOUNT']) vatBase!: 'TAX_ON_SERVICE_CHARGE' | 'BASE_AMOUNT';
  @IsOptional() @IsInt() @Min(0) @Max(7000) exciseBp?: number;
  @IsOptional() @IsIn(['TAX_ON_SERVICE_CHARGE', 'BASE_AMOUNT']) exciseBase?: 'TAX_ON_SERVICE_CHARGE' | 'BASE_AMOUNT';
  @IsOptional() @IsInt() @Min(0) @Max(2000) levyBp?: number;
  @IsOptional() @Matches(/^\d{1,9}$/) levyPerUnit?: string;
  @IsOptional() @IsBoolean() passThrough?: boolean;
  @IsOptional() @Matches(ACCT) revenueAccount?: string;
  @IsOptional() @Matches(ACCT) scAccount?: string;
  @IsOptional() @Matches(ACCT) vatAccount?: string;
  @IsOptional() @Matches(ACCT) exciseAccount?: string;
  @IsOptional() @Matches(ACCT) levyAccount?: string;
  @IsOptional() @Matches(ACCT) passThroughAccount?: string;
  @IsString() @MaxLength(300) note!: string;
}
export class TaxRuleQuery {
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsString() department?: string;
}
export class TaxPreviewQuery {
  @IsString() propertyId!: string;
  @IsString() department!: string;
  @Matches(/^\d{1,12}$/) gross!: string;
  @IsOptional() @Matches(/^\d{1,4}$/) quantity?: string;
  @IsOptional() @Matches(DATE) on?: string;
}

const view = (r: ChargeTaxRule) => ({ ...r, effectiveFrom: fromDbDate(r.effectiveFrom), describe: describeTaxRule(r as TaxRuleLike) });

/**
 * Phase 111: quy tắc thuế nhiều tầng theo bộ phận. Quy tắc không sửa, không xoá; đổi = thêm quy tắc có ngày hiệu lực sau.
 * Ngày hiệu lực không được trước ngày kinh doanh hiện tại của cơ sở (không tính lại phát sinh đã ghi).
 */
@Injectable()
export class TaxRulesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(q: TaxRuleQuery) {
    const rows = await this.prisma.chargeTaxRule.findMany({
      where: { ...(q.propertyId ? { OR: [{ propertyId: q.propertyId }, { propertyId: null }] } : {}), ...(q.department ? { department: q.department } : {}) },
      orderBy: [{ department: 'asc' }, { propertyId: 'asc' }, { effectiveFrom: 'desc' }],
    });
    const used = rows.length ? await this.prisma.folioLine.groupBy({ by: ['taxRuleId'], where: { taxRuleId: { in: rows.map((r) => r.id) } }, _count: { _all: true } }) : [];
    const n = new Map(used.map((u) => [u.taxRuleId, u._count._all]));
    return rows.map((r) => ({ ...view(r), lines: n.get(r.id) ?? 0 }));
  }

  async create(dto: TaxRuleDto, u: AuthUser) {
    if (!isDepartment(dto.department) || NO_RULE_DEPARTMENTS.includes(dto.department)) throw new BadRequestException('Bộ phận không đặt được quy tắc thuế');
    if (dto.scMode === 'CUSTOM' && dto.scBp === undefined) throw new BadRequestException('Chọn tỷ lệ phí phục vụ riêng');
    const pass = dto.passThrough === true;
    if (pass && ((dto.exciseBp ?? 0) || (dto.levyBp ?? 0) || BigInt(dto.levyPerUnit ?? '0') || dto.scMode !== 'NONE' || (dto.vatBp ?? 0))) {
      throw new BadRequestException('Chi hộ, thu hộ không có phí phục vụ, thuế hay phí thu hộ');
    }
    if (dto.revenueAccount && !/^(511|711)/.test(dto.revenueAccount)) throw new BadRequestException('Tài khoản doanh thu phải là 511x hoặc 711');
    const accts = [dto.revenueAccount, dto.scAccount, dto.vatAccount, dto.exciseAccount, dto.levyAccount, dto.passThroughAccount].filter((x): x is string => !!x);
    if (accts.length) {
      const found = await this.prisma.ledgerAccount.findMany({ where: { code: { in: accts }, isPostable: true, isActive: true }, select: { code: true } });
      const missing = accts.filter((a) => !found.some((f) => f.code === a));
      if (missing.length) throw new BadRequestException(`Tài khoản ${missing.join(', ')} không có hoặc không hạch toán trực tiếp được`);
    }
    // không lùi ngày hiệu lực về trước ngày kinh doanh hiện tại (phát sinh đã ghi giữ nguyên cách tính cũ)
    const props = await this.prisma.property.findMany({ where: dto.propertyId ? { id: dto.propertyId } : { status: { not: 'CLOSED' } }, select: { id: true, businessDate: true } });
    if (dto.propertyId && !props.length) throw new NotFoundException('Không có cơ sở');
    const latest = props.reduce((m, p) => (fromDbDate(p.businessDate) > m ? fromDbDate(p.businessDate) : m), '0000-00-00');
    if (dto.effectiveFrom < latest) throw new BadRequestException(`Ngày hiệu lực phải từ ngày kinh doanh hiện tại (${latest.split('-').reverse().join('/')}) trở đi`);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const r = await tx.chargeTaxRule.create({
          data: {
            propertyId: dto.propertyId ?? null,
            department: dto.department,
            effectiveFrom: toDbDate(dto.effectiveFrom),
            scMode: pass ? 'NONE' : dto.scMode,
            scBp: dto.scMode === 'CUSTOM' && !pass ? dto.scBp : null,
            vatBp: pass ? 0 : dto.vatBp ?? null,
            vatBase: dto.vatBase,
            exciseBp: dto.exciseBp ?? 0,
            exciseBase: dto.exciseBase ?? 'TAX_ON_SERVICE_CHARGE',
            levyBp: dto.levyBp ?? 0,
            levyPerUnit: BigInt(dto.levyPerUnit ?? '0'),
            passThrough: pass,
            revenueAccount: dto.revenueAccount ?? null,
            ...(dto.scAccount ? { scAccount: dto.scAccount } : {}),
            ...(dto.vatAccount ? { vatAccount: dto.vatAccount } : {}),
            ...(dto.exciseAccount ? { exciseAccount: dto.exciseAccount } : {}),
            ...(dto.levyAccount ? { levyAccount: dto.levyAccount } : {}),
            ...(dto.passThroughAccount ? { passThroughAccount: dto.passThroughAccount } : {}),
            note: dto.note.trim(),
            createdBy: u.username,
          },
        });
        await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId ?? undefined, action: 'tax.rule_create', entity: 'charge_tax_rule', entityId: r.id, after: { ...r, describe: describeTaxRule(r as TaxRuleLike) }, sensitive: true });
        return view(r);
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Đã có quy tắc cho bộ phận này cùng ngày hiệu lực; ngừng quy tắc cũ hoặc chọn ngày khác');
      throw e;
    }
  }

  async scopeOf(id: string) {
    const r = await this.prisma.chargeTaxRule.findUnique({ where: { id }, select: { propertyId: true } });
    if (!r) throw new NotFoundException('Không có quy tắc');
    return r.propertyId;
  }

  async retire(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.chargeTaxRule.findUnique({ where: { id } });
      if (!r) throw new NotFoundException('Không có quy tắc');
      if (r.retiredAt) throw new ConflictException('Quy tắc đã ngừng dùng');
      const n = await tx.chargeTaxRule.update({ where: { id }, data: { retiredAt: new Date(), retiredBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId ?? undefined, action: 'tax.rule_retire', entity: 'charge_tax_rule', entityId: id, before: { describe: describeTaxRule(r as TaxRuleLike) }, sensitive: true });
      return view(n);
    });
  }

  /** Tính thử một số tiền theo quy tắc đang áp (để kế toán kiểm tra trước khi bật) */
  async preview(q: TaxPreviewQuery) {
    if (!isDepartment(q.department)) throw new BadRequestException('Bộ phận không hợp lệ');
    const p = await this.prisma.property.findUnique({ where: { id: q.propertyId } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    const on = q.on ?? fromDbDate(p.businessDate);
    const rule = await resolveTaxRuleTx(this.prisma, p.id, q.department, on);
    const s = splitByRule(BigInt(q.gross), Number(q.quantity ?? 1), rule, { propertyScBp: p.serviceChargeBp, defaultVatBp: defaultVatBpOn(p.defaultVatBp, on), department: DEPARTMENTS[q.department] });
    return { on, rule: rule ? view(rule) : null, split: s };
  }
}

@Controller()
export class TaxRulesController {
  constructor(private readonly svc: TaxRulesService, private readonly acc: AccountingService) {}

  @Get('accounting/tax-rules')
  @Allow(BOOK_ROLES, 'any')
  @Perm('TAX.RULES')
  list(@Query() q: TaxRuleQuery, @CurrentUser() u: AuthUser) {
    if (q.propertyId) this.acc.assertScope(u, q.propertyId);
    return this.svc.list(q);
  }

  @Get('accounting/tax-rules/preview')
  @Allow(BOOK_ROLES, 'any')
  @Perm('TAX.RULES')
  preview(@Query() q: TaxPreviewQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.svc.preview(q);
  }

  /** Quy tắc riêng một cơ sở: kế toán / quản lý cơ sở đó; quy tắc chung cả chuỗi: kế toán / quản lý toàn chuỗi */
  @Post('accounting/tax-rules')
  @Allow(BOOK_ROLES, 'any')
  @Perm('TAX.RULES')
  create(@Body() dto: TaxRuleDto, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, dto.propertyId ?? null);
    return this.svc.create(dto, u);
  }

  @Post('accounting/tax-rules/:id/retire')
  @Allow(BOOK_ROLES, 'any')
  @Perm('TAX.RULES')
  async retire(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, await this.svc.scopeOf(id));
    return this.svc.retire(id, u);
  }
}
