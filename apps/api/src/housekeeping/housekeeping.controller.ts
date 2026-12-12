import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AssignDto, DepartureCheckDto, OutOfOrderDto, SetHkStatusDto } from './dto';
import { HousekeepingService } from './housekeeping.service';

const HK = [Role.HOUSEKEEPING, Role.MANAGER, Role.FRONT_OFFICE];

@Controller()
export class HousekeepingController {
  constructor(private readonly hk: HousekeepingService) {}

  /** Hotel Status: toàn cảnh phòng và house count của ngày kinh doanh */
  @Allow([...HK, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/hotel-status')
  hotelStatus(@Param('propertyId') propertyId: string, @CurrentUser() u: AuthUser) {
    return this.hk.hotelStatus(propertyId, u);
  }

  /** Bảng phòng cho buồng phòng; ?mine=1 chỉ phòng được phân công cho mình */
  @Allow(HK, 'param:propertyId')
  @Get('properties/:propertyId/housekeeping')
  board(@Param('propertyId') propertyId: string, @CurrentUser() u: AuthUser, @Query('mine') mine?: string) {
    return this.hk.board(propertyId, u, mine === '1' || mine === 'true');
  }

  /** Kiểm phòng / minibar trước khi khách trả phòng; minibar ghi vào folio */
  @Allow(HK, 'reservation')
  @Post('reservations/:id/departure-check')
  @Perm('HK.STATUS')
  departureCheck(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DepartureCheckDto, @CurrentUser() u: AuthUser) {
    return this.hk.departureCheck(id, dto, u);
  }

  @Allow(HK, 'room')
  @Post('rooms/:id/hk-status')
  @Perm('HK.STATUS')
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetHkStatusDto, @CurrentUser() u: AuthUser) {
    return this.hk.setStatus(id, dto.status, u, dto.note, dto.revert, dto.until);
  }

  /** Nhân viên buồng phòng của cơ sở và khối lượng được giao hôm nay */
  @Allow([Role.MANAGER, Role.FRONT_OFFICE, Role.HOUSEKEEPING], 'param:propertyId')
  @Get('properties/:propertyId/housekeeping/staff')
  staff(@Param('propertyId') propertyId: string) {
    return this.hk.staff(propertyId);
  }

  /** Phân công: quản lý, lễ tân hoặc giám sát buồng phòng có quyền HK.ASSIGN */
  @Allow([Role.MANAGER, Role.FRONT_OFFICE, Role.HOUSEKEEPING], 'param:propertyId')
  @Post('properties/:propertyId/housekeeping/assign')
  @Perm('HK.ASSIGN')
  assign(@Param('propertyId') propertyId: string, @Body() dto: AssignDto, @CurrentUser() u: AuthUser) {
    return this.hk.assign(propertyId, dto.roomIds, dto.userId, u);
  }

  @Allow([Role.MANAGER, Role.FRONT_OFFICE], 'room')
  @Post('rooms/:id/out-of-order')
  @Perm('HK.OOO')
  ooo(@Param('id', ParseUUIDPipe) id: string, @Body() dto: OutOfOrderDto, @CurrentUser() u: AuthUser) {
    return this.hk.outOfOrder(id, dto, u);
  }

  @Allow([Role.MANAGER, Role.FRONT_OFFICE], 'outOfOrder')
  @Post('out-of-orders/:id/return')
  @Perm('HK.OOO')
  back(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.hk.returnToService(id, u);
  }

  @Allow(HK, 'param:propertyId')
  @Get('properties/:propertyId/out-of-orders')
  listOoo(@Param('propertyId') propertyId: string) {
    return this.hk.listOutOfOrder(propertyId);
  }

  /** Phòng hỏng / tạm ngừng đã quá ngày dự kiến xong (Phase 22) */
  @Allow(HK, 'param:propertyId')
  @Get('properties/:propertyId/maintenance/overdue')
  overdue(@Param('propertyId') propertyId: string) {
    return this.hk.overdueMaintenance(propertyId);
  }
}
