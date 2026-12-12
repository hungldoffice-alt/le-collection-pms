import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { OwnerContractDto, SettlementQuery } from './dto';
import { OwnersService } from './owners.service';

const FIN = [Role.ACCOUNTANT, Role.MANAGER];

/** Phase 41: hợp đồng chủ sở hữu, quyết toán chia doanh thu */
@Controller()
export class OwnersController {
  constructor(private readonly owners: OwnersService) {}

  @Allow([...FIN, Role.FRONT_OFFICE], 'param:propertyId')
  @Get('properties/:propertyId/owner-contracts')
  list(@Param('propertyId') pid: string) {
    return this.owners.list(pid);
  }

  @Allow(FIN, 'param:propertyId')
  @Perm('GL.OWNER')
  @Post('properties/:propertyId/owner-contracts')
  create(@Param('propertyId') pid: string, @Body() dto: OwnerContractDto, @CurrentUser() u: AuthUser) {
    return this.owners.create(pid, dto, u);
  }

  @Allow(FIN, 'any')
  @Put('owner-contracts/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: OwnerContractDto, @CurrentUser() u: AuthUser) {
    return this.owners.update(id, dto, u);
  }

  @Allow(FIN, 'any')
  @Get('owner-contracts/:id/settlement')
  settlement(@Param('id', ParseUUIDPipe) id: string, @Query() q: SettlementQuery, @CurrentUser() u: AuthUser) {
    return this.owners.settlement(id, q.month, u);
  }
}
