import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { can } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { DispatchDto, LinenCountDto, LinenItemDto, LinenStockInDto, LinenWriteOffDto, ReceiveDto } from './dto';
import { LaundryService } from './laundry.service';
import { LinenStockService } from './linen-stock.service';

const HKM = [Role.HOUSEKEEPING, Role.MANAGER];

/** Phase 25: giao nhận đồ vải với xưởng giặt */
@Controller()
export class LaundryController {
  constructor(private readonly laundry: LaundryService, private readonly stock: LinenStockService, private readonly prisma: PrismaService) {}

  @Allow([...HKM, Role.ACCOUNTANT], 'any')
  @Get('linen-items')
  items() {
    return this.laundry.items();
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('HK.LINEN')
  @Post('linen-items')
  saveItem(@Body() dto: LinenItemDto, @CurrentUser() u: AuthUser) {
    return this.laundry.saveItem(dto, u);
  }

  @Allow([...HKM, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/linen-manifests')
  list(@Param('propertyId') propertyId: string, @Query('status') status?: string) {
    return this.laundry.list(propertyId, status);
  }

  @Allow(HKM, 'param:propertyId')
  @Perm('HK.LINEN')
  @Post('properties/:propertyId/linen-manifests')
  dispatch(@Param('propertyId') propertyId: string, @Body() dto: DispatchDto, @CurrentUser() u: AuthUser) {
    return this.laundry.dispatch(propertyId, dto, u);
  }

  @Allow(HKM, 'linenManifest')
  @Perm('HK.LINEN')
  @Post('linen-manifests/:id/receive')
  receive(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReceiveDto, @CurrentUser() u: AuthUser) {
    return this.laundry.receive(id, dto, u);
  }

  /** Phase 130: xưởng giặt (cơ sở gửi hoặc cơ sở giặt chị em) xác nhận đã nhận chuyến hàng */
  @Allow(HKM, 'any')
  @Post('linen-manifests/:id/plant-intake')
  plantIntake(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.laundry.plantIntake(id, u);
  }

  /** Phase 130: tồn 3 trạng thái và định mức toàn chuỗi (các cơ sở người dùng được xem) */
  @Allow([...HKM, Role.ACCOUNTANT, Role.STOREKEEPER], 'any')
  @Get('linen/par')
  async par(@CurrentUser() u: AuthUser) {
    const ids = (await this.prisma.property.findMany({ select: { id: true } })).map((p) => p.id).filter((id) => can(u, [...HKM, Role.ACCOUNTANT, Role.STOREKEEPER], id));
    return this.stock.overview(ids);
  }

  @Allow([Role.MANAGER, Role.STOREKEEPER], 'any')
  @Post('linen/par-alerts/:id/ack')
  ackPar(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.stock.ackAlert(id, u);
  }

  /** Kiểm định mức ngay (tác vụ nền chạy vài lần mỗi ngày) */
  @Allow([Role.MANAGER], 'any')
  @Perm('HK.LINEN')
  @Post('linen/par/check')
  parCheck() {
    return this.stock.runParCheck();
  }

  @Allow(HKM, 'param:propertyId')
  @Perm('HK.LINEN')
  @Post('properties/:propertyId/linen-stock/in')
  stockIn(@Param('propertyId') pid: string, @Body() dto: LinenStockInDto, @CurrentUser() u: AuthUser) {
    return this.stock.stockIn(pid, dto, u);
  }

  /** Ghi hỏng / mất: chỉ quản lý */
  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('HK.LINEN')
  @Post('properties/:propertyId/linen-stock/write-off')
  writeOff(@Param('propertyId') pid: string, @Body() dto: LinenWriteOffDto, @CurrentUser() u: AuthUser) {
    return this.stock.writeOff(pid, dto, u);
  }

  @Allow(HKM, 'param:propertyId')
  @Perm('HK.LINEN')
  @Post('properties/:propertyId/linen-stock/count')
  count(@Param('propertyId') pid: string, @Body() dto: LinenCountDto, @CurrentUser() u: AuthUser) {
    return this.stock.count(pid, dto, u);
  }

  @Allow([...HKM, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/linen-movements')
  movements(@Param('propertyId') pid: string) {
    return this.stock.movements(pid);
  }

  /** Vòng đời: số lần giặt, giặt lại, hỏng, mất, chi phí trên phòng có khách của cơ sở gửi */
  @Allow([...HKM, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/linen-lifecycle')
  lifecycle(@Param('propertyId') pid: string, @Query('from') from: string, @Query('to') to: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(to ?? '')) throw new BadRequestException('Chọn từ ngày, đến ngày');
    return this.stock.lifecycle(pid, from, to);
  }
}
