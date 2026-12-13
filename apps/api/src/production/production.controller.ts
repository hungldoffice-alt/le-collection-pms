import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BatchDto, ContainerAccountDto, ContainerAccountPatchDto, ContainerMoveDto, TouQuery, WaterQcDto } from './dto';
import { ProductionService } from './production.service';

const PLANT = [Role.STOREKEEPER, Role.HOUSEKEEPING, Role.MANAGER];
const VIEW = [Role.STOREKEEPER, Role.HOUSEKEEPING, Role.MANAGER, Role.ACCOUNTANT];
const CONT = [Role.STOREKEEPER, Role.ACCOUNTANT, Role.MANAGER];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const iso = (v: string | undefined, what: string) => {
  if (v === undefined || v === '') return undefined;
  if (!ISO.test(v)) throw new BadRequestException(`${what}: ngày không hợp lệ`);
  return v;
};

/** Phase 69: xưởng giặt / nước đóng chai và sổ vỏ bình ký quỹ */
@Controller('properties/:propertyId')
export class ProductionController {
  constructor(private readonly svc: ProductionService) {}

  @Allow(VIEW, 'param:propertyId')
  @Get('production-batches')
  list(@Param('propertyId') pid: string, @Query('from') from?: string, @Query('to') to?: string, @Query('plant') plant?: string) {
    return this.svc.batches(pid, { from: iso(from, 'Từ ngày'), to: iso(to, 'Đến ngày'), plant });
  }

  @Allow(PLANT, 'param:propertyId')
  @Perm('IV.PRODUCTION')
  @Post('production-batches')
  create(@Param('propertyId') pid: string, @Body() dto: BatchDto, @CurrentUser() u: AuthUser) {
    return this.svc.createBatch(pid, dto, u);
  }

  /** Phase 103: điện theo khung giá và mẻ chạy giờ cao điểm */
  @Allow(VIEW, 'param:propertyId')
  @Get('energy-tou')
  tou(@Param('propertyId') pid: string, @Query() q: TouQuery) {
    return this.svc.touReport(pid, q.from, q.to);
  }

  /** Phase 86: kiểm tra pH / TDS / tiệt trùng; lô nước chỉ được giao khi đạt */
  @Allow([Role.STOREKEEPER, Role.MANAGER], 'param:propertyId')
  @Perm('IV.WATER.QC')
  @Post('production-batches/:id/qc')
  qc(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: WaterQcDto, @CurrentUser() u: AuthUser) {
    return this.svc.waterQc(pid, id, dto, u);
  }

  @Allow(VIEW, 'param:propertyId')
  @Get('production-yield')
  report(@Param('propertyId') pid: string, @Query('from') from: string, @Query('to') to: string) {
    const f = iso(from, 'Từ ngày'), t = iso(to, 'Đến ngày');
    if (!f || !t || f > t) throw new BadRequestException('Chọn kỳ báo cáo hợp lệ');
    return this.svc.yieldReport(pid, f, t);
  }

  @Allow(CONT, 'param:propertyId')
  @Get('container-accounts')
  accounts(@Param('propertyId') pid: string) {
    return this.svc.containerAccounts(pid);
  }

  @Allow(CONT, 'param:propertyId')
  @Perm('IV.CONTAINER')
  @Post('container-accounts')
  createAccount(@Param('propertyId') pid: string, @Body() dto: ContainerAccountDto, @CurrentUser() u: AuthUser) {
    return this.svc.createContainerAccount(pid, dto, u);
  }

  @Allow(CONT, 'param:propertyId')
  @Perm('IV.CONTAINER')
  @Patch('container-accounts/:id')
  patchAccount(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ContainerAccountPatchDto, @CurrentUser() u: AuthUser) {
    return this.svc.patchContainerAccount(pid, id, dto, u);
  }

  @Allow(CONT, 'param:propertyId')
  @Get('container-accounts/:id/moves')
  moves(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.moves(pid, id);
  }

  @Allow(CONT, 'param:propertyId')
  @Perm('IV.CONTAINER')
  @HttpCode(200)
  @Post('container-accounts/:id/moves')
  addMove(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ContainerMoveDto, @CurrentUser() u: AuthUser) {
    return this.svc.addMove(pid, id, dto, u);
  }

  @Allow(CONT, 'param:propertyId')
  @Get('container-deposits')
  depositReport(@Param('propertyId') pid: string) {
    return this.svc.containerReport(pid);
  }
}
