import { assertSopCert } from '../sop/sop-cert';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Perm, OnPremise } from '../auth/decorators';
import { Body, Controller, Get, Optional, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { AutomationService } from '../automation/automation.service';
import { PaymentMethod, Role } from '@lc/db';
import { FxAdjustDto, PaymentDto, PostChargeDto, RebateDto, TransferDto, VoidDto } from './dto';
import { FolioService } from './folio.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller()
export class FolioController {
  constructor(
    private readonly folio: FolioService,
    private readonly prisma: PrismaService,
    @Optional() private readonly automation?: AutomationService,
  ) {}

  @Allow(R.CASHIER, 'folio')
  @Get('folios/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.folio.get(id);
  }

  @Allow(R.CASHIER, 'folio')
  @Post('folios/:id/charges')
  @Perm('CH.POST')
  charge(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PostChargeDto, @CurrentUser() u?: AuthUser) {
    return this.folio.postCharge(id, dto, u?.username);
  }

  @Allow(R.CASHIER, 'folio')
  @Post('folios/:id/payments')
  @OnPremise()
  @Perm('CH.PAYMENT')
  async pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PaymentDto, @CurrentUser() u?: AuthUser) {
    // Phase 51: hoàn tiền mặt (số âm, tiền mặt) cần chứng chỉ SOP thu ngân khi bật SOP_CERT_ENFORCE
    if (dto.method === PaymentMethod.CASH && ((dto.amount ?? '').startsWith('-') || (dto.foreignAmount ?? '').startsWith('-'))) await assertSopCert(this.prisma, u, 'SOP_CASHIER');
    const p = await this.folio.pay(id, dto, u?.username);
    // Phase 124: quy tắc tự động khi thu tiền (chỉ khoản thu dương)
    if (p && p.amount > 0n) this.automation?.fire('PAYMENT_RECEIVED', p.propertyId, p.id);
    return p;
  }

  @Allow(R.CASHIER, 'folio')
  @Post('folios/:id/close')
  @Perm('CH.CLOSE')
  close(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u?: AuthUser) {
    return this.folio.close(id, u?.username);
  }

  /** Khép chênh lệch tỷ giá nhỏ của folio ngoại tệ về 0 (lãi 515 / lỗ 635) */
  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'folio')
  @Post('folios/:id/fx-adjust')
  @OnPremise()
  @Perm('CH.FX.ADJUST')
  fxAdjust(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FxAdjustDto, @CurrentUser() u?: AuthUser) {
    return this.folio.fxAdjust(id, dto.reason, u?.username);
  }

  /** Giảm trừ, điều chỉnh: chỉ kế toán và quản lý */
  @Allow(R.FINANCE, 'folioLine')
  @Post('folio-lines/:id/rebate')
  @OnPremise()
  @Perm('CH.REBATE')
  rebate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RebateDto, @CurrentUser() u?: AuthUser) {
    return this.folio.rebate(id, dto.reason, dto.amount, u?.username);
  }

  /** Huỷ dòng phát sinh trong ngày (trước Night Audit), có lý do */
  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'folioLine')
  @Post('folio-lines/:id/void')
  @OnPremise()
  @Perm('CH.VOID')
  voidLine(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto, @CurrentUser() u?: AuthUser) {
    return this.folio.voidLine(id, dto.reason, u?.username);
  }

  /** Huỷ khoản thu trong ngày (trước Night Audit), có lý do */
  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'folio')
  @Post('folios/:id/payments/:paymentId/void')
  @OnPremise()
  @Perm('CH.VOID')
  voidPayment(@Param('id', ParseUUIDPipe) id: string, @Param('paymentId', ParseUUIDPipe) paymentId: string, @Body() dto: VoidDto, @CurrentUser() u?: AuthUser) {
    return this.folio.voidPayment(id, paymentId, dto.reason, u?.username);
  }

  /** Chuyển dòng phát sinh / khoản thu sang folio khác cùng cơ sở */
  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'folio')
  @Post('folios/:id/transfer')
  @OnPremise()
  @Perm('CH.TRANSFER')
  transfer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferDto, @CurrentUser() u?: AuthUser) {
    return this.folio.transfer(id, dto, u?.username);
  }
}
