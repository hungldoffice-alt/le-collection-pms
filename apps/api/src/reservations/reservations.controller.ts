import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Sensitive } from '../auth/decorators';
import { Role } from '@lc/db';
import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AddSharerDto, CancelReservationDto, ChangeDatesDto, ConfirmWaitlistDto, CopyReservationDto, ExtraBedDto, WaitlistDto, CreateReservationDto, ListReservationsQuery, MoveRoomDto, NoShowDto, SetRateDto, UpdateReservationDto } from './dto';
import { AddFolioDto, CheckOutDto } from '../folio/dto';
import { FrontDeskService } from './front-desk.service';
import { DashboardService } from './dashboard.service';
import { InventoryService } from './inventory.service';
import { ReservationExtrasService } from './reservation-extras.service';
import { ReservationsService } from './reservations.service';

@Controller()
export class ReservationsController {
  constructor(
    private readonly reservations: ReservationsService,
    private readonly inventory: InventoryService,
    private readonly dashboard: DashboardService,
    private readonly desk: FrontDeskService,
    private readonly extras: ReservationExtrasService,
  ) {}

  /** Danh sách đặt phòng: tìm theo mã, mã đại lý/OTA, tên khách, số phòng; lọc theo ngày, trạng thái, nguồn. */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/reservations')
  list(@Param('propertyId') propertyId: string, @Query() q: ListReservationsQuery) {
    return this.desk.list(propertyId, q);
  }

  /** Phòng trống mọi đêm trong khoảng, theo hạng phòng, kèm giá gốc (để tạo đặt phòng). */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES], 'param:propertyId')
  @Get('properties/:propertyId/availability')
  availability(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.desk.availability(propertyId, from, to);
  }

  /** Chi tiết cho lễ tân: liên hệ khách (không giấy tờ), phòng, đêm, số dư folio, thao tác được phép. */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES, Role.ACCOUNTANT], 'reservation')
  @Sensitive() // có số điện thoại, email của khách
  @Get('reservations/:id/overview')
  overview(@Param('id', ParseUUIDPipe) id: string) {
    return this.desk.overview(id);
  }

  @Allow(R.FRONT, 'reservation')
  @Patch('reservations/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateReservationDto, @CurrentUser() u?: AuthUser) {
    return this.desk.update(id, dto, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/move-room')
  moveRoom(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveRoomDto, @CurrentUser() u?: AuthUser) {
    return this.desk.moveRoom(id, dto, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/change-dates')
  changeDates(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeDatesDto, @CurrentUser() u?: AuthUser) {
    return this.desk.changeDates(id, dto, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/rate')
  setRate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetRateDto, @CurrentUser() u?: AuthUser) {
    return this.desk.setRate(id, dto, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/no-show')
  noShow(@Param('id', ParseUUIDPipe) id: string, @Body() dto: NoShowDto, @CurrentUser() u?: AuthUser) {
    return this.desk.noShow(id, dto.reason, u?.username);
  }

  /** Danh sách chờ: chưa giữ phòng; kèm số phòng trống hiện có của hạng phòng muốn đặt. */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES], 'param:propertyId')
  @Get('properties/:propertyId/waitlist')
  waitlist(@Param('propertyId') propertyId: string) {
    return this.extras.waitlist(propertyId);
  }

  @Allow(R.FRONT, 'body:propertyId')
  @Post('reservations/waitlist')
  addWaitlist(@Body() dto: WaitlistDto, @CurrentUser() u?: AuthUser) {
    return this.extras.addWaitlist(dto, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/confirm-waitlist')
  confirmWaitlist(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmWaitlistDto, @CurrentUser() u?: AuthUser) {
    return this.extras.confirmWaitlist(id, dto, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/extra-bed')
  extraBed(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExtraBedDto, @CurrentUser() u?: AuthUser) {
    return this.extras.setExtraBed(id, dto, u?.username);
  }

  /** Khôi phục đặt phòng đã huỷ (giữ lại đúng phòng và ngày cũ nếu còn trống). */
  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/reinstate')
  reinstate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u?: AuthUser) {
    return this.extras.reinstate(id, u?.username);
  }

  /** Nhân bản sang ngày khác: cùng khách, hạng phòng, giá, nguồn. */
  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/copy')
  copy(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CopyReservationDto, @CurrentUser() u?: AuthUser) {
    return this.extras.copy(id, dto, u?.username);
  }

  /** Khách ở chung phòng, có folio riêng. */
  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/sharers')
  addSharer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddSharerDto, @CurrentUser() u?: AuthUser) {
    return this.extras.addSharer(id, dto, u?.username);
  }

  /** Tách khách ở chung (trả phòng trước): folio riêng phải hết số dư. */
  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/sharers/:occupantId/break')
  breakShare(@Param('id', ParseUUIDPipe) id: string, @Param('occupantId', ParseUUIDPipe) occupantId: string, @CurrentUser() u?: AuthUser) {
    return this.extras.breakShare(id, occupantId, u?.username);
  }

  @Allow(R.FRONT, 'body:propertyId')
  @Post('reservations')
  create(@Body() dto: CreateReservationDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.create(dto, u?.username);
  }

  @Allow(R.CASHIER, 'reservation')
  @Sensitive() // trả cả hồ sơ khách (giấy tờ, ngày sinh)
  @Get('reservations/:id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.reservations.get(id);
    if (!r) throw new NotFoundException('Không có đặt phòng');
    return r;
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelReservationDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.cancel(id, dto.reason, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/check-in')
  checkIn(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u?: AuthUser) {
    return this.reservations.checkIn(id, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/check-out')
  checkOut(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CheckOutDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.checkOut(id, u?.username, dto?.payments ?? []);
  }

  /** Tiền cọc đang giữ của các đặt phòng chưa đến, đã huỷ hoặc không đến (nhắc hoàn cọc). */
  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], 'param:propertyId')
  @Get('properties/:propertyId/deposits')
  deposits(@Param('propertyId') propertyId: string) {
    return this.desk.deposits(propertyId);
  }

  /** Mở thêm folio cho đặt phòng */
  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/folios')
  addFolio(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddFolioDto, @CurrentUser() u?: AuthUser) {
    return this.desk.addFolio(id, dto.label, u?.username);
  }

  /** Huỷ trả phòng trong ngày: chỉ quản lý */
  @Allow([Role.MANAGER], 'reservation')
  @Post('reservations/:id/undo-check-out')
  undoCheckOut(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u?: AuthUser) {
    return this.reservations.undoCheckOut(id, u?.username);
  }

  /** Tape Chart: GET /properties/LE_JARDIN/grid?from=2026-12-20&to=2026-12-27 */
  @Allow(R.VIEW_ROOMS, 'param:propertyId')
  @Get('properties/:propertyId/grid')
  grid(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.inventory.grid(propertyId, from, to);
  }

  /** Tổng quan cơ sở: công suất tối nay và N ngày tới (mặc định 30), ADR, RevPAR, nguồn khách, hạng phòng. Số tiền là giá gộp. */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT, Role.SALES], 'param:propertyId')
  @Get('properties/:propertyId/dashboard')
  dashboardOf(@Param('propertyId') propertyId: string, @Query('days') days?: string) {
    return this.dashboard.property(propertyId, days ? Number(days) : 30);
  }

  /** Khách đến, khách đi và khách đang ở của một ngày (mặc định ngày kinh doanh). Không trả giấy tờ tuỳ thân. */
  @Allow(R.VIEW_ROOMS, 'param:propertyId')
  @Get('properties/:propertyId/movements')
  movements(@Param('propertyId') propertyId: string, @Query('date') date?: string) {
    return this.reservations.movements(propertyId, date);
  }

  /** Tồn phòng theo hạng để đẩy lên OTA */
  @Allow(R.FRONT, 'param:propertyId')
  @Get('properties/:propertyId/inventory')
  inv(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.inventory.inventory(propertyId, from, to);
  }
}
