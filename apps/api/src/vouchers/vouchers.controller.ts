import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, OnPremise } from '../auth/decorators';

const FIN = [Role.ACCOUNTANT, Role.MANAGER];
import { ReinstateVoucherDto, SellVoucherDto, VoidVoucherDto } from './dto';
import { VouchersService } from './vouchers.service';

/** Thu ngân nhà hàng, spa, lễ tân, quản lý; kế toán xem */
const SELLERS = [Role.FNB, Role.SPA, Role.FRONT_OFFICE, Role.MANAGER];
const READERS = [...SELLERS, Role.ACCOUNTANT];

@Controller()
export class VouchersController {
  constructor(private readonly vouchers: VouchersService) {}

  @Allow(READERS, 'param:propertyId')
  @Get('properties/:propertyId/gift-vouchers')
  list(@Param('propertyId') pid: string, @Query('q') q?: string, @Query('status') status?: string) {
    return this.vouchers.list(pid, q, status);
  }

  /** Tra mã phiếu trước khi nhận thanh toán; phiếu dùng được ở mọi cơ sở */
  @Allow(READERS, 'param:propertyId')
  @Get('properties/:propertyId/gift-vouchers/lookup')
  lookup(@Query('code') code = '') {
    return this.vouchers.lookup(code);
  }

  @Allow(SELLERS, 'param:propertyId')
  @Post('properties/:propertyId/gift-vouchers')
  @Perm('POS.VOUCHER')
  sell(@Param('propertyId') pid: string, @Body() dto: SellVoucherDto, @CurrentUser() u: AuthUser) {
    return this.vouchers.sell(pid, dto, u);
  }

  @Allow(SELLERS, 'param:propertyId')
  @Post('properties/:propertyId/gift-vouchers/:id/void')
  @OnPremise()
  @Perm('POS.VOUCHER.VOID')
  voidVoucher(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidVoucherDto, @CurrentUser() u: AuthUser) {
    return this.vouchers.void(pid, id, dto.reason, u);
  }

  /** Phase 150: phiếu hết hạn đã ghi nhận thu nhập, phiếu sắp hết hạn */
  @Allow(FIN, 'param:propertyId')
  @Get('properties/:propertyId/gift-vouchers/breakage')
  @Perm('FIN.VOUCHER')
  breakage(@Param('propertyId') pid: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.vouchers.breakageReport(pid, from, to);
  }

  @Allow(FIN, 'param:propertyId')
  @Post('properties/:propertyId/gift-vouchers/:id/reinstate')
  @Perm('FIN.VOUCHER')
  reinstate(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReinstateVoucherDto, @CurrentUser() u: AuthUser) {
    return this.vouchers.reinstate(pid, id, dto, u);
  }
}
