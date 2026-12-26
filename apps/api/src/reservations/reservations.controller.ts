import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Sensitive, Perm } from '../auth/decorators';
import { Role } from '@lc/db';
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { OverbookDto, OverbookLimitDto, UndoCheckOutDto, WalkDto, WalkPlanDto, AddSharerDto, CheckInDto, CancelReservationDto, ConfirmTentativeDto, TentativeOptionDto, ChangeDatesDto, ConfirmWaitlistDto, CopyReservationDto, ExtraBedDto, WaitlistDto, CreateReservationDto, GroupRegistrationQuery, ListReservationsQuery, MoveRoomDto, NoShowDto, FeeQuery, SetRateDto, UpdateReservationDto } from './dto';
import { AddFolioDto, CheckOutDto, RoomNightChargeDto } from '../folio/dto';
import { FrontDeskService } from './front-desk.service';
import { DashboardService } from './dashboard.service';
import { InventoryService } from './inventory.service';
import { ReservationExtrasService } from './reservation-extras.service';
import { ReservationsService } from './reservations.service';
import { OverbookService } from './overbook.service';

@Controller()
export class ReservationsController {
  constructor(
    private readonly reservations: ReservationsService,
    private readonly inventory: InventoryService,
    private readonly dashboard: DashboardService,
    private readonly desk: FrontDeskService,
    private readonly extras: ReservationExtrasService,
    private readonly overbook: OverbookService,
  ) {}

  /** Bán vượt có kiểm soát: giới hạn / đã dùng / còn lại theo hạng × đêm */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES], 'param:propertyId')
  @Get('properties/:propertyId/overbook')
  overbookBoard(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.overbook.board(propertyId, isoOr400(from), isoOr400(to));
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'param:propertyId')
  @Post('properties/:propertyId/overbook-limits')
  @Perm('RM.OVERBOOK.LIMIT')
  setOverbookLimit(@Param('propertyId') propertyId: string, @Body() dto: OverbookLimitDto, @CurrentUser() u: AuthUser) {
    return this.overbook.setLimit(propertyId, dto, u.username);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/overbook/report')
  overbookReport(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.overbook.report(propertyId, isoOr400(from), isoOr400(to));
  }

  @Allow(R.FRONT, 'body:propertyId')
  @Post('reservations/overbook')
  @Perm('FO.RES.OVERBOOK')
  createOverbook(@Body() dto: OverbookDto, @CurrentUser() u: AuthUser) {
    return this.overbook.create(dto, u.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/walk')
  @Perm('FO.RES.OVERBOOK')
  walk(@Param('id', ParseUUIDPipe) id: string, @Body() dto: WalkDto, @CurrentUser() u: AuthUser) {
    return this.overbook.walk(id, dto, u.username);
  }

  /** Phase 118: cụm và thứ tự cơ sở chị em nhận khách khi bán vượt phải chuyển khách */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES], 'param:propertyId')
  @Get('properties/:propertyId/walk-plan')
  walkPlan(@Param('propertyId') propertyId: string) {
    return this.overbook.walkPlan(propertyId);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Put('properties/:propertyId/walk-plan')
  @Perm('RM.WALK.PLAN')
  setWalkPlan(@Param('propertyId') propertyId: string, @Body() dto: WalkPlanDto, @CurrentUser() u: AuthUser) {
    return this.overbook.setWalkPlan(propertyId, dto, u);
  }

  @Allow(R.FRONT, 'reservation')
  @Get('reservations/:id/walk-options')
  walkOptions(@Param('id', ParseUUIDPipe) id: string) {
    return this.overbook.walkOptions(id);
  }

  /** Danh sách đặt phòng: tìm theo mã, mã đại lý/OTA, tên khách, số phòng; lọc theo ngày, trạng thái, nguồn. */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/reservations')
  list(@Param('propertyId') propertyId: string, @Query() q: ListReservationsQuery) {
    return this.desk.list(propertyId, q);
  }

  /** Phiếu đăng ký lưu trú theo đoàn: khách theo từng phòng của một sự kiện hoặc các đặt phòng được chọn (không giấy tờ) */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/group-registration')
  groupRegistration(@Param('propertyId') propertyId: string, @Query() q: GroupRegistrationQuery) {
    return this.desk.groupRegistration(propertyId, q);
  }

  /** Phòng trống ở các cơ sở chị em (chỉ số đếm theo hạng, không lộ khách / folio cơ sở khác) */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES], 'param:propertyId')
  @Get('properties/:propertyId/sister-availability')
  sisterAvailability(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.desk.sisterAvailability(propertyId, from, to);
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
  @Perm('FO.RES.EDIT')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateReservationDto, @CurrentUser() u?: AuthUser) {
    return this.desk.update(id, dto, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/move-room')
  @Perm('FO.RES.EDIT')
  moveRoom(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveRoomDto, @CurrentUser() u?: AuthUser) {
    return this.desk.moveRoom(id, dto, u?.username, u);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/change-dates')
  @Perm('FO.RES.EDIT')
  changeDates(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeDatesDto, @CurrentUser() u?: AuthUser) {
    return this.desk.changeDates(id, dto, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/rate')
  @Perm('FO.RES.RATE')
  setRate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetRateDto, @CurrentUser() u?: AuthUser) {
    return this.desk.setRate(id, dto, u?.username, u);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/no-show')
  // Người có quyền huỷ vẫn đánh không đến như trước; quyền riêng FO.RES.NOSHOW cho người chỉ được đánh không đến
  @Perm('FO.RES.CANCEL|FO.RES.NOSHOW')
  noShow(@Param('id', ParseUUIDPipe) id: string, @Body() dto: NoShowDto, @CurrentUser() u?: AuthUser) {
    return this.desk.noShow(id, dto.reason, u?.username, { feeAmount: dto.feeAmount, user: u, forceMajeureEventId: dto.forceMajeureEventId });
  }

  /** Danh sách chờ: chưa giữ phòng; kèm số phòng trống hiện có của hạng phòng muốn đặt. */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES], 'param:propertyId')
  @Get('properties/:propertyId/waitlist')
  waitlist(@Param('propertyId') propertyId: string) {
    return this.extras.waitlist(propertyId);
  }

  @Allow(R.FRONT, 'body:propertyId')
  @Post('reservations/waitlist')
  @Perm('FO.RES.NEW')
  addWaitlist(@Body() dto: WaitlistDto, @CurrentUser() u?: AuthUser) {
    return this.extras.addWaitlist(dto, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/confirm-waitlist')
  @Perm('FO.RES.EDIT')
  confirmWaitlist(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmWaitlistDto, @CurrentUser() u?: AuthUser) {
    return this.extras.confirmWaitlist(id, dto, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/extra-bed')
  @Perm('FO.RES.EDIT')
  extraBed(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExtraBedDto, @CurrentUser() u?: AuthUser) {
    return this.extras.setExtraBed(id, dto, u?.username);
  }

  /** Khôi phục đặt phòng đã huỷ (giữ lại đúng phòng và ngày cũ nếu còn trống). */
  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/reinstate')
  @Perm('FO.RES.REINSTATE')
  reinstate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u?: AuthUser) {
    return this.extras.reinstate(id, u?.username);
  }

  /** Nhân bản sang ngày khác: cùng khách, hạng phòng, giá, nguồn. */
  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/copy')
  @Perm('FO.RES.NEW')
  copy(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CopyReservationDto, @CurrentUser() u?: AuthUser) {
    return this.extras.copy(id, dto, u?.username);
  }

  /** Khách ở chung phòng, có folio riêng. */
  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/sharers')
  @Perm('FO.RES.EDIT')
  addSharer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddSharerDto, @CurrentUser() u?: AuthUser) {
    return this.extras.addSharer(id, dto, u?.username);
  }

  /** Tách khách ở chung (trả phòng trước): folio riêng phải hết số dư. */
  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/sharers/:occupantId/break')
  @Perm('FO.RES.EDIT')
  breakShare(@Param('id', ParseUUIDPipe) id: string, @Param('occupantId', ParseUUIDPipe) occupantId: string, @CurrentUser() u?: AuthUser) {
    return this.extras.breakShare(id, occupantId, u?.username);
  }

  @Allow(R.FRONT, 'body:propertyId')
  @Post('reservations')
  @Perm('FO.RES.NEW')
  create(@Body() dto: CreateReservationDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.create(dto, u?.username, u);
  }

  @Allow(R.CASHIER, 'reservation')
  @Sensitive() // trả cả hồ sơ khách (giấy tờ, ngày sinh)
  @Get('reservations/:id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.reservations.get(id);
    if (!r) throw new NotFoundException('Không có đặt phòng');
    return r;
  }

  /** Phí huỷ / không đến theo chính sách mã giá (để lễ tân xem trước khi huỷ) */
  @Get('reservations/:id/cancel-fee')
  @Allow([...R.FRONT, Role.SALES], 'reservation')
  cancelFee(@Param('id', ParseUUIDPipe) id: string, @Query() q: FeeQuery) {
    return this.reservations.feeQuote(id, q.kind);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/cancel')
  @Perm('FO.RES.CANCEL')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelReservationDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.cancel(id, dto.reason, u?.username, { feeAmount: dto.feeAmount, user: u, forceMajeureEventId: dto.forceMajeureEventId });
  }

  /** Xác nhận đặt phòng chờ xác nhận (TENTATIVE → CONFIRMED) */
  @Allow([...R.FRONT, Role.SALES], 'reservation')
  @Post('reservations/:id/confirm')
  @Perm('FO.RES.EDIT')
  confirmTentative(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmTentativeDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.confirmTentative(id, u?.username, dto?.note);
  }

  /** Đổi hạn giữ chỗ của đặt phòng chờ xác nhận */
  @Allow([...R.FRONT, Role.SALES], 'reservation')
  @Post('reservations/:id/option')
  @Perm('FO.RES.EDIT')
  setOption(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TentativeOptionDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.setTentativeOption(id, dto.optionUntil, dto.reason, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/check-in')
  @Perm('FO.CHECKIN')
  checkIn(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CheckInDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.checkIn(id, u?.username, { user: u, dirtyReason: dto?.dirtyReason, idReason: dto?.idReason });
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/check-out')
  @Perm('FO.CHECKOUT')
  checkOut(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CheckOutDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.checkOut(id, u?.username, dto?.payments ?? [], dto?.ackOpenIncidents === true, dto?.waiveRoomNightReason?.trim() || undefined);
  }

  /** Ghi tiền phòng các đêm chưa ghi vào folio (khách đi trước kiểm toán đêm), rồi mới thu tiền và trả phòng */
  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/room-night-charge')
  @Perm('FO.CHECKOUT')
  roomNightCharge(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RoomNightChargeDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.chargeRoomNights(id, dto, u?.username);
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
  @Perm('CH.POST')
  addFolio(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddFolioDto, @CurrentUser() u?: AuthUser) {
    return this.desk.addFolio(id, dto.label, u?.username);
  }

  /** Huỷ trả phòng trong ngày: chỉ quản lý */
  @Allow([Role.MANAGER], 'reservation')
  @Post('reservations/:id/undo-check-out')
  @Perm('FO.CHECKOUT.UNDO')
  undoCheckOut(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UndoCheckOutDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.undoCheckOut(id, u?.username, dto?.reason?.trim() || undefined);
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
  movements(@Param('propertyId') propertyId: string, @CurrentUser() u: AuthUser, @Query('date') date?: string) {
    return this.reservations.movements(propertyId, date, u);
  }

  /** Tồn phòng theo hạng để đẩy lên OTA */
  @Allow(R.FRONT, 'param:propertyId')
  @Get('properties/:propertyId/inventory')
  inv(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.inventory.inventory(propertyId, from, to);
  }
}

function isoOr400(v: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v ?? '')) throw new BadRequestException('Ngày phải dạng YYYY-MM-DD');
  return v;
}
