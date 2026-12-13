import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AssignTransferDto, CreateTransferDto, FleetQuery, FleetRouteDto, FuelLogDto, TransferListQuery, TransferStatusDto, TripDto, VehicleDto, VoidDto } from './dto';
import { FleetService } from './fleet.service';
import { TransfersService } from './transfers.service';

const OPS = [Role.FRONT_OFFICE, Role.MANAGER];

/** Phase 45: đưa đón sân bay / bến tàu */
@Controller()
export class TransfersController {
  constructor(
    private readonly t: TransfersService,
    private readonly fleet: FleetService,
  ) {}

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

  // ---- Phase 114: tuyến chuẩn, chuyến xe, nhiên liệu (quyền theo cơ sở kiểm trong FleetService)
  @Allow([...OPS, Role.ACCOUNTANT, Role.STOREKEEPER], 'param:propertyId')
  @Get('properties/:propertyId/fleet/routes')
  routes(@Param('propertyId') pid: string) {
    return this.fleet.routes(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('FO.TRANSFER.CONFIG')
  @Put('properties/:propertyId/fleet/routes')
  saveRoute(@Param('propertyId') pid: string, @Body() dto: FleetRouteDto, @CurrentUser() u: AuthUser) {
    return this.fleet.saveRoute(pid, dto, u);
  }

  @Allow([...OPS, Role.ACCOUNTANT, Role.STOREKEEPER], 'param:propertyId')
  @Get('properties/:propertyId/fleet/trips')
  trips(@Param('propertyId') pid: string, @Query() q: FleetQuery) {
    return this.fleet.trips(pid, q.from, q.to, q.vehicleId);
  }

  @Allow([...OPS, Role.STOREKEEPER], 'param:propertyId')
  @Perm('FLEET.TRIP')
  @Post('properties/:propertyId/fleet/trips')
  addTrip(@Param('propertyId') pid: string, @Body() dto: TripDto, @CurrentUser() u: AuthUser) {
    return this.fleet.addTrip(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('FO.TRANSFER.CONFIG')
  @HttpCode(200)
  @Post('fleet/trips/:id/void')
  voidTrip(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto, @CurrentUser() u: AuthUser) {
    return this.fleet.voidTrip(id, dto, u);
  }

  @Allow([...OPS, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/fleet/fuel')
  fuel(@Param('propertyId') pid: string, @Query() q: FleetQuery) {
    return this.fleet.fuelLogs(pid, q.from, q.to, q.vehicleId);
  }

  @Allow([...OPS, Role.ACCOUNTANT], 'param:propertyId')
  @Perm('FLEET.FUEL')
  @Post('properties/:propertyId/fleet/fuel')
  addFuel(@Param('propertyId') pid: string, @Body() dto: FuelLogDto, @CurrentUser() u: AuthUser) {
    return this.fleet.addFuel(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('FO.TRANSFER.CONFIG')
  @HttpCode(200)
  @Post('fleet/fuel/:id/void')
  voidFuel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto, @CurrentUser() u: AuthUser) {
    return this.fleet.voidFuel(id, dto, u);
  }

  @Allow([...OPS, Role.ACCOUNTANT], 'param:propertyId')
  @Perm('FLEET.FUEL|FO.TRANSFER.CONFIG')
  @Get('properties/:propertyId/fleet/report')
  report(@Param('propertyId') pid: string, @Query() q: FleetQuery) {
    return this.fleet.report(pid, q.from, q.to);
  }
}
