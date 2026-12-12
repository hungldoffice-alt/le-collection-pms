import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BlockDto, CreateEventDto, CreateSpaceDto, DiaryQuery, EventBillingDto, EventBookingDto, ReservationBillingDto, EventListQuery, EventStatusDto, ItemDto, SessionDto, UpdateEventDto, UpdateSpaceDto, RoomingListDto, GroupActionDto, MilestonesDto, TaskQuery } from './dto';
import { MiceService } from './mice.service';
import { GroupsService } from './groups.service';

/** Kinh doanh lập và sửa sự kiện; các bộ phận vận hành xem BEO; lễ tân, kế toán ghi doanh thu vào folio tổng. */
const EDIT = [Role.SALES, Role.MANAGER];
const VIEW = [Role.SALES, Role.MANAGER, Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.FNB, Role.HOUSEKEEPING];
const BOOK = [Role.SALES, Role.MANAGER, Role.FRONT_OFFICE];
const POST = [Role.SALES, Role.MANAGER, Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.FNB];

@Controller()
export class MiceController {
  constructor(
    private readonly mice: MiceService,
    private readonly groups: GroupsService,
  ) {}

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/function-spaces')
  spaces(@Param('propertyId') pid: string) {
    return this.mice.spaces(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Post('properties/:propertyId/function-spaces')
  createSpace(@Param('propertyId') pid: string, @Body() dto: CreateSpaceDto, @CurrentUser() u: AuthUser) {
    return this.mice.createSpace(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'functionSpace')
  @Patch('function-spaces/:id')
  updateSpace(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSpaceDto, @CurrentUser() u: AuthUser) {
    return this.mice.updateSpace(id, dto, u);
  }

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/function-diary')
  diary(@Param('propertyId') pid: string, @Query() q: DiaryQuery) {
    return this.mice.diary(pid, q.from, q.to);
  }

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/events')
  list(@Param('propertyId') pid: string, @Query() q: EventListQuery) {
    return this.mice.list(pid, q);
  }

  @Allow(EDIT, 'param:propertyId')
  @Post('properties/:propertyId/events')
  @Perm('SM.EVENT')
  create(@Param('propertyId') pid: string, @Body() dto: CreateEventDto, @CurrentUser() u: AuthUser) {
    return this.mice.create(pid, dto, u);
  }

  @Allow(VIEW, 'event')
  @Get('events/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.mice.get(id);
  }

  @Allow(EDIT, 'event')
  @Patch('events/:id')
  @Perm('SM.EVENT')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEventDto, @CurrentUser() u: AuthUser) {
    return this.mice.update(id, dto, u);
  }

  @Allow(EDIT, 'event')
  @Post('events/:id/status')
  @Perm('SM.EVENT')
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EventStatusDto, @CurrentUser() u: AuthUser) {
    return this.mice.setStatus(id, dto, u);
  }

  @Allow(EDIT, 'event')
  @Post('events/:id/sessions')
  @Perm('SM.EVENT')
  addSession(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SessionDto, @CurrentUser() u: AuthUser) {
    return this.mice.addSession(id, dto, u);
  }

  @Allow(EDIT, 'eventSession')
  @Put('event-sessions/:id')
  @Perm('SM.EVENT')
  updateSession(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SessionDto, @CurrentUser() u: AuthUser) {
    return this.mice.updateSession(id, dto, u);
  }

  @Allow(EDIT, 'eventSession')
  @Post('event-sessions/:id/cancel')
  @Perm('SM.EVENT')
  cancelSession(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.mice.cancelSession(id, u);
  }

  @Allow(EDIT, 'eventSession')
  @Post('event-sessions/:id/items')
  @Perm('SM.EVENT')
  addItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ItemDto, @CurrentUser() u: AuthUser) {
    return this.mice.addItem(id, dto, u);
  }

  @Allow(EDIT, 'eventItem')
  @Put('event-items/:id')
  @Perm('SM.EVENT')
  updateItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ItemDto, @CurrentUser() u: AuthUser) {
    return this.mice.updateItem(id, dto, u);
  }

  @Allow(EDIT, 'eventItem')
  @Delete('event-items/:id')
  @Perm('SM.EVENT')
  deleteItem(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.mice.deleteItem(id, u);
  }

  @Allow(VIEW, 'event')
  @Get('events/:id/blocks')
  blocks(@Param('id', ParseUUIDPipe) id: string) {
    return this.mice.blocks(id);
  }

  @Allow(EDIT, 'event')
  @Put('events/:id/blocks')
  @Perm('SM.EVENT')
  setBlock(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BlockDto, @CurrentUser() u: AuthUser) {
    return this.mice.setBlock(id, dto, u);
  }

  /** Ai trả cho phòng đoàn: khách, tiền phòng vào folio tổng, hay mọi khoản vào folio tổng */
  @Allow(EDIT, 'event')
  @Put('events/:id/billing')
  billing(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EventBillingDto, @CurrentUser() u: AuthUser) {
    return this.mice.setBilling(id, dto, u);
  }

  @Allow(BOOK, 'reservation')
  @Put('reservations/:id/billing')
  reservationBilling(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReservationBillingDto, @CurrentUser() u: AuthUser) {
    return this.mice.setReservationBilling(id, dto, u);
  }

  @Allow(BOOK, 'event')
  @Post('events/:id/reservations')
  @Perm('FO.RES.NEW')
  book(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EventBookingDto, @CurrentUser() u: AuthUser) {
    return this.mice.book(id, dto, u);
  }

  /** Rooming list: tạo hàng loạt đặt phòng trong khối phòng của đoàn (dryRun để xem trước xếp phòng) */
  @Allow(BOOK, 'event')
  @Post('events/:id/rooming-list')
  @Perm('FO.RES.NEW')
  roomingList(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RoomingListDto, @CurrentUser() u: AuthUser) {
    return this.groups.roomingList(id, dto, u);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'event')
  @Post('events/:id/check-in')
  @Perm('FO.CHECKIN')
  groupCheckIn(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GroupActionDto, @CurrentUser() u: AuthUser) {
    return this.groups.checkIn(id, dto, u);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'event')
  @Post('events/:id/check-out')
  @Perm('FO.CHECKOUT')
  groupCheckOut(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GroupActionDto, @CurrentUser() u: AuthUser) {
    return this.groups.checkOut(id, dto, u);
  }

  @Allow(POST, 'event')
  @Post('events/:id/post')
  post(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.mice.post(id, u);
  }

  @Allow(EDIT, 'event')
  @Post('events/:id/beo')
  @Perm('SM.EVENT')
  issue(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.mice.issueBeo(id, u);
  }

  @Allow(VIEW, 'event')
  @Get('events/:id/beo')
  beo(@Param('id', ParseUUIDPipe) id: string) {
    return this.mice.beo(id);
  }

  @Allow(VIEW, 'event')
  @Get('events/:id/beo/:version')
  beoVersion(@Param('id', ParseUUIDPipe) id: string, @Param('version', ParseIntPipe) v: number) {
    return this.mice.beo(id, v);
  }

  // ------------------------------------------------------------ Phase 50: việc BEO theo bộ phận, mốc cọc

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/event-tasks')
  tasks(@Param('propertyId') propertyId: string, @Query() q: TaskQuery) {
    return this.mice.tasks(propertyId, q);
  }

  @Allow(VIEW, 'eventTask')
  @Post('event-tasks/:id/done')
  @HttpCode(200)
  @Perm('SM.EVENT.TASK')
  completeTask(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.mice.completeTask(id, u);
  }

  @Allow(EDIT, 'event')
  @Put('events/:id/deposit-milestones')
  @Perm('SM.EVENT')
  setMilestones(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MilestonesDto, @CurrentUser() u: AuthUser) {
    return this.mice.setMilestones(id, dto, u);
  }
}
