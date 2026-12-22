import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { IsoDate } from '@lc/shared';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { CardsService } from './cards.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export class CardSettleDto {
  @Matches(/^\d{1,15}$/, { message: 'Số thực nhận là số nguyên VND' }) netSettled!: string;
  @Matches(DATE) settledOn!: string;
  @IsOptional() @IsString() @MaxLength(60) bankRef?: string;
}
export class CardListQuery {
  @Matches(DATE) from!: string;
  @Matches(DATE) to!: string;
}

/** Phase 58: đối soát tiền thẻ, ví điện tử, hồ sơ chứng cứ khiếu nại thẻ */
@Controller()
export class CardsController {
  constructor(private readonly cards: CardsService) {}

  @Get('properties/:propertyId/card-payments')
  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'param:propertyId')
  list(@Param('propertyId') pid: string, @Query() q: CardListQuery) {
    return this.cards.list(pid, q.from as IsoDate, q.to as IsoDate);
  }

  @Post('payments/:id/card-settlement')
  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'payment')
  @Perm('CH.CARD.SETTLE')
  @HttpCode(200)
  settle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CardSettleDto, @CurrentUser() u: AuthUser) {
    return this.cards.settle(id, dto, u);
  }

  @Get('reservations/:id/chargeback-evidence')
  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'reservation')
  @Perm('CH.CHARGEBACK')
  evidence(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.cards.evidence(id, u);
  }
}
