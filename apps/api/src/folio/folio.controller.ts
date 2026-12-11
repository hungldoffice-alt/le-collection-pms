import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R } from '../auth/decorators';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Role } from '@lc/db';
import { PaymentDto, PostChargeDto, RebateDto, TransferDto, VoidDto } from './dto';
import { FolioService } from './folio.service';

@Controller()
export class FolioController {
  constructor(private readonly folio: FolioService) {}

  @Allow(R.CASHIER, 'folio')
  @Get('folios/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.folio.get(id);
  }

  @Allow(R.CASHIER, 'folio')
  @Post('folios/:id/charges')
  charge(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PostChargeDto, @CurrentUser() u?: AuthUser) {
    return this.folio.postCharge(id, dto, u?.username);
  }

  @Allow(R.CASHIER, 'folio')
  @Post('folios/:id/payments')
  pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PaymentDto, @CurrentUser() u?: AuthUser) {
    return this.folio.pay(id, dto, u?.username);
  }

  @Allow(R.CASHIER, 'folio')
  @Post('folios/:id/close')
  close(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u?: AuthUser) {
    return this.folio.close(id, u?.username);
  }

  /** Giảm trừ, điều chỉnh: chỉ kế toán và quản lý */
  @Allow(R.FINANCE, 'folioLine')
  @Post('folio-lines/:id/rebate')
  rebate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RebateDto, @CurrentUser() u?: AuthUser) {
    return this.folio.rebate(id, dto.reason, dto.amount, u?.username);
  }

  /** Huỷ dòng phát sinh trong ngày (trước Night Audit), có lý do */
  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'folioLine')
  @Post('folio-lines/:id/void')
  voidLine(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto, @CurrentUser() u?: AuthUser) {
    return this.folio.voidLine(id, dto.reason, u?.username);
  }

  /** Huỷ khoản thu trong ngày (trước Night Audit), có lý do */
  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'folio')
  @Post('folios/:id/payments/:paymentId/void')
  voidPayment(@Param('id', ParseUUIDPipe) id: string, @Param('paymentId', ParseUUIDPipe) paymentId: string, @Body() dto: VoidDto, @CurrentUser() u?: AuthUser) {
    return this.folio.voidPayment(id, paymentId, dto.reason, u?.username);
  }

  /** Chuyển dòng phát sinh / khoản thu sang folio khác cùng cơ sở */
  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'folio')
  @Post('folios/:id/transfer')
  transfer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferDto, @CurrentUser() u?: AuthUser) {
    return this.folio.transfer(id, dto, u?.username);
  }
}
