import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AssignTransferDto, CreateTransferDto, TransferListQuery, TransferStatusDto, VehicleDto } from './dto';
import { TransfersService } from './transfers.service';

const OPS = [Role.FRONT_OFFICE, Role.MANAGER];

/** Phase 45: đưa đón sân bay / bến tàu */
@Controller()
export class TransfersController {
  constructor(private readonly t: TransfersService) {}

  @Allow([...OPS, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/vehicles')
  vehicles(@Param('propertyId') pid: string) {
    return this.t.vehicles(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('FO.TRANSFER.CONFIG')
  @Post('properties/:propertyId/vehicles')
  createVehicle(@Param('propertyId') pid: string, @Body() dto: VehicleDto, @CurrentUser() u: AuthUser) {
    return this.t.createVehicle(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'any')
  @Put('vehicles/:id')
  updateVehicle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VehicleDto, @CurrentUser() u: AuthUser) {
    return this.t.updateVehicle(id, dto, u);
  }

  @Allow(OPS, 'param:propertyId')
  @Get('properties/:propertyId/transfer-drivers')
  drivers(@Param('propertyId') pid: string) {
    return this.t.drivers(pid);
  }

  @Allow([...OPS, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/transfers')
  list(@Param('propertyId') pid: string, @Query() q: TransferListQuery) {
    return this.t.list(pid, q.from, q.to);
  }

  @Allow(OPS, 'param:propertyId')
  @Perm('FO.TRANSFER')
  @Post('properties/:propertyId/transfers')
  create(@Param('propertyId') pid: string, @Body() dto: CreateTransferDto, @CurrentUser() u: AuthUser) {
    return this.t.create(pid, dto, u);
  }

  @Allow(OPS, 'any')
  @HttpCode(200)
  @Post('transfers/:id/assign')
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignTransferDto, @CurrentUser() u: AuthUser) {
    return this.t.assign(id, dto, u);
  }

  @Allow(OPS, 'any')
  @HttpCode(200)
  @Post('transfers/:id/status')
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferStatusDto, @CurrentUser() u: AuthUser) {
    return this.t.setStatus(id, dto, u);
  }
}
