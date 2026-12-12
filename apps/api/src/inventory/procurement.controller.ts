import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role, SoleSourceStatus } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BudgetEnvelopeDto, QuoteDto, SoleSourceDecideDto, SoleSourceDto } from './dto';
import { ProcurementService } from './procurement.service';
import { REQUEST_ROLES } from './purchasing.service';

const FIN = [Role.ACCOUNTANT, Role.MANAGER];
const oneOf = <T extends string>(v: string | undefined, all: T[]) => (v && (all as string[]).includes(v) ? (v as T) : undefined);

/** Phase 113 / 115: ngân sách bộ phận, báo giá, ngoại lệ một nguồn, điểm nhà cung cấp. Quyền theo cơ sở kiểm trong service. */
@Controller()
export class ProcurementController {
  constructor(private readonly p: ProcurementService) {}

  @Get('budgets')
  @Allow([...FIN, ...REQUEST_ROLES], 'any')
  @Perm('FIN.BUDGET|PC.APPROVE|FIN.BUDGET.OVERRIDE')
  board(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId: string, @Query('on') on?: string) {
    return this.p.budgetBoard(u, propertyId, on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : undefined);
  }

  @Get('budgets/envelopes')
  @Allow([...FIN, ...REQUEST_ROLES], 'any')
  @Perm('FIN.BUDGET|PC.APPROVE|FIN.BUDGET.OVERRIDE')
  envelopes(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId: string, @Query('year') year?: string) {
    const y = Number(year);
    return this.p.envelopes(u, propertyId, Number.isInteger(y) && y > 2000 && y < 2100 ? y : new Date().getFullYear());
  }

  @Put('budgets')
  @Allow(FIN, 'body:propertyId')
  @Perm('FIN.BUDGET')
  set(@Body() dto: BudgetEnvelopeDto, @CurrentUser() u: AuthUser) {
    return this.p.setEnvelope(dto, u);
  }

  @Get('budgets/preview')
  @Allow([...REQUEST_ROLES, ...FIN], 'any')
  @Perm('PC.REQUEST|FIN.BUDGET')
  preview(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId: string, @Query('department') department: string, @Query('amount') amount?: string) {
    return this.p.budgetPreview(u, propertyId, department, /^\d{1,15}$/.test(amount ?? '') ? BigInt(amount!) : 0n);
  }

  @Post('purchase-requests/:id/quotes')
  @Allow(FIN, 'any')
  @Perm('PC.QUOTE')
  addQuote(@Param('id', ParseUUIDPipe) id: string, @Body() dto: QuoteDto, @CurrentUser() u: AuthUser) {
    return this.p.addQuote(id, dto, u);
  }

  @Post('purchase-quotes/:id/withdraw')
  @Allow(FIN, 'any')
  @Perm('PC.QUOTE')
  @HttpCode(200)
  withdraw(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.p.withdrawQuote(id, u);
  }

  @Get('sole-source-exceptions')
  @Allow(FIN, 'any')
  @Perm('PC.SOLE_SOURCE|PC.SOLE_SOURCE.APPROVE|PC.ORDER')
  soleSources(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId: string, @Query('status') status?: string) {
    return this.p.soleSources(u, propertyId, oneOf(status, Object.values(SoleSourceStatus)));
  }

  @Post('sole-source-exceptions')
  @Allow(FIN, 'body:propertyId')
  @Perm('PC.SOLE_SOURCE')
  requestSoleSource(@Body() dto: SoleSourceDto, @CurrentUser() u: AuthUser) {
    return this.p.requestSoleSource(dto, u);
  }

  /** Chỉ quản trị hệ thống (PC.SOLE_SOURCE.APPROVE không cấp cho vai trò nào) */
  @Post('sole-source-exceptions/:id/decide')
  @Allow([Role.ADMIN], 'any')
  @Perm('PC.SOLE_SOURCE.APPROVE')
  @HttpCode(200)
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SoleSourceDecideDto, @CurrentUser() u: AuthUser) {
    return this.p.decideSoleSource(id, dto, u);
  }

  @Get('suppliers/scorecard')
  @Allow(FIN, 'any')
  @Perm('AP.VENDOR|PC.ORDER')
  scorecard(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId?: string, @Query('days') days?: string) {
    const d = Number(days);
    return this.p.scorecard(u, propertyId || undefined, Number.isInteger(d) && d > 0 ? d : undefined);
  }
}
