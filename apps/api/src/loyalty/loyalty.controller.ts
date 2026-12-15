import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { LoyaltyRatesDto, MemberPhoneDto, VelocityDecideDto } from './dto';
import { LoyaltyService } from './loyalty.service';
import { leCircleStatus } from './le-circle';
import { PrismaService } from '../prisma/prisma.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DESK = [Role.FRONT_OFFICE, Role.FNB, Role.SPA, Role.MANAGER, Role.ACCOUNTANT];

/** Phase 131: ví điểm thưởng toàn chuỗi */
@Controller()
export class LoyaltyController {
  constructor(private readonly svc: LoyaltyService, private readonly prisma: PrismaService) {}

  /** Hạng hội viên Le Circle của khách (tính từ lịch sử lưu trú đã trả phòng) */
  @Allow([Role.MANAGER, Role.ACCOUNTANT, Role.FRONT_OFFICE], 'any')
  @Perm('SM.LOYALTY|FIN.LOYALTY|FO.GUEST.PREF')
  @Get('guests/:id/le-circle')
  leCircle(@Param('id', ParseUUIDPipe) id: string) {
    return leCircleStatus(this.prisma, id);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/loyalty-rates')
  rates(@Param('propertyId') pid: string) {
    return this.svc.rates(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('SM.LOYALTY')
  @Put('properties/:propertyId/loyalty-rates')
  setRates(@Param('propertyId') pid: string, @Body() dto: LoyaltyRatesDto, @CurrentUser() u: AuthUser) {
    return this.svc.setRates(pid, dto.rates, u);
  }

  /** Ví của khách gắn với folio: dùng ở màn hình thu tiền */
  @Allow(DESK, 'folio')
  @Get('folios/:id/loyalty')
  folioWallet(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.folioWallet(id);
  }

  /** Gắn khách thành viên theo số điện thoại cho bill lẻ (ăn uống, spa) để tích điểm và dùng điểm */
  @Allow([Role.FRONT_OFFICE, Role.FNB, Role.SPA, Role.MANAGER], 'folio')
  @Post('folios/:id/loyalty-member')
  @HttpCode(200)
  attach(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MemberPhoneDto, @CurrentUser() u: AuthUser) {
    return this.svc.attachMember(id, dto.phone, u);
  }

  @Allow(DESK, 'any')
  @Get('loyalty/lookup')
  lookup(@Query('phone') phone: string) {
    return this.svc.lookup(phone ?? '');
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT, Role.FRONT_OFFICE], 'any')
  @Perm('SM.LOYALTY|FIN.LOYALTY|FO.GUEST.PREF')
  @Get('guests/:id/loyalty')
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.walletHistory(id);
  }

  /** Nợ phải trả điểm thưởng và bù trừ giữa cơ sở */
  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Perm('FIN.LOYALTY')
  @Get('loyalty/liability')
  liability(@CurrentUser() u: AuthUser, @Query('from') from: string, @Query('to') to: string) {
    if (!DATE.test(from ?? '') || !DATE.test(to ?? '')) throw new BadRequestException('Chọn từ ngày, đến ngày');
    return this.svc.liability(u, from, to);
  }

  /** Phase 157: điểm bị giữ vì vượt trần tích điểm trong ngày */
  @Allow([Role.MANAGER], 'any')
  @Perm('LOY.VELOCITY')
  @Get('loyalty/velocity-holds')
  velocityHolds(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId?: string, @Query('status') status?: string) {
    return this.svc.velocityHolds(u, { propertyId: propertyId || undefined, status });
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('LOY.VELOCITY')
  @Sensitive()
  @Post('loyalty/velocity-holds/:id/release')
  @HttpCode(200)
  releaseHold(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VelocityDecideDto) {
    return this.svc.releaseHold(u, id, dto.note);
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('LOY.VELOCITY')
  @Sensitive()
  @Post('loyalty/velocity-holds/:id/reject')
  @HttpCode(200)
  rejectHold(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VelocityDecideDto) {
    return this.svc.rejectHold(u, id, dto.note);
  }

  /** Tích điểm và ghi sổ bù trừ ngay (tác vụ nền chạy mỗi 15 phút) */
  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Perm('FIN.LOYALTY')
  @Post('loyalty/scan')
  @HttpCode(200)
  scan() {
    return this.svc.scan();
  }
}
