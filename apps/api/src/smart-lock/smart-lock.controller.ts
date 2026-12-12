import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ReservationStatus, Role } from '@lc/db';
import { ConflictException } from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { SmartLockService } from './smart-lock.service';

class ReissueDto {
  @IsString() @MinLength(5) @MaxLength(200) reason!: string;
}

@Controller()
export class SmartLockController {
  constructor(
    private readonly svc: SmartLockService,
    private readonly prisma: PrismaService,
  ) {}

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'reservation')
  @Get('reservations/:id/keys')
  list(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.list(id);
  }

  /** Mất thẻ / khách xin thêm thẻ: thu hồi thẻ cũ, cấp lại */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'reservation')
  @Post('reservations/:id/keys/reissue')
  async reissue(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReissueDto, @CurrentUser() u: AuthUser) {
    const r = await this.prisma.reservation.findUnique({ where: { id }, select: { status: true } });
    if (r?.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Chỉ cấp lại thẻ cho khách đang ở');
    return this.svc.reissue(id, u.username, dto.reason.trim());
  }
}
