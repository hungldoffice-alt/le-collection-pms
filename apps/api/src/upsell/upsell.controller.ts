import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Public } from '../auth/decorators';
import { GenerateOffersDto } from './dto';
import { UpsellService } from './upsell.service';

const FO = [Role.FRONT_OFFICE, Role.MANAGER, Role.SALES];

/** Phase 55: lời mời nâng hạng phòng (lễ tân) */
@Controller()
export class UpsellController {
  constructor(private readonly upsell: UpsellService) {}

  @Get('properties/:propertyId/upgrade-offers')
  @Allow(FO, 'param:propertyId')
  list(@Param('propertyId') pid: string) {
    return this.upsell.list(pid);
  }

  @Post('properties/:propertyId/upgrade-offers/generate')
  @Allow(FO, 'param:propertyId')
  @Perm('FO.UPSELL')
  @HttpCode(200)
  generate(@Param('propertyId') pid: string, @Body() dto: GenerateOffersDto, @CurrentUser() u: AuthUser) {
    return this.upsell.generate(pid, u.username, dto.reservationId);
  }

  @Post('upgrade-offers/:id/accept')
  @Allow(FO, 'upgradeOffer')
  @Perm('FO.UPSELL')
  @HttpCode(200)
  accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.upsell.accept(id, u.username, u);
  }

  @Post('upgrade-offers/:id/cancel')
  @Allow(FO, 'upgradeOffer')
  @Perm('FO.UPSELL')
  @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.upsell.decline(id, u.username, u);
  }
}

/** Trang khách mở từ đường link (mã bí mật 32 ký tự, không lộ thông tin cá nhân) */
@Public()
@Controller('upgrade')
export class PublicUpsellController {
  constructor(private readonly upsell: UpsellService) {}

  @Get(':token')
  view(@Param('token') token: string) {
    return this.upsell.publicView(token);
  }
  @Post(':token/accept')
  @HttpCode(200)
  accept(@Param('token') token: string) {
    return this.upsell.acceptByToken(token);
  }
  @Post(':token/decline')
  @HttpCode(200)
  decline(@Param('token') token: string) {
    return this.upsell.declineByToken(token);
  }
}
