import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ConfigService } from './config.service';
import { PropertySetupService } from './property-setup.service';
import { ApplyBlueprintDto, AuditQuery, CreatePropertyDto, CreateRoomDto, CreateRoomTypeDto, PropertyStatusDto, UpdatePropertyDto, UpdateRoomDto, UpdateRoomTypeDto } from './dto';

const MG = [Role.MANAGER];

@Controller()
export class ConfigController {
  constructor(
    private readonly cfg: ConfigService,
    private readonly setup: PropertySetupService,
  ) {}

  /** Thêm cơ sở mới cho chuỗi (quản trị toàn chuỗi; kiểm lại trong service) */
  @Allow([Role.ADMIN], 'any')
  @Post('config/properties')
  createProperty(@Body() dto: CreatePropertyDto, @CurrentUser() u: AuthUser) {
    return this.setup.create(dto, u);
  }

  /** Kích hoạt, tạm ngưng, đóng cơ sở (có lý do, ghi nhật ký) */
  @Allow([Role.ADMIN], 'any')
  @Post('config/properties/:propertyId/status')
  setPropertyStatus(@Param('propertyId') pid: string, @Body() dto: PropertyStatusDto, @CurrentUser() u: AuthUser) {
    return this.setup.setStatus(pid, dto, u);
  }

  /** Phase 177: xem trước mẫu thiết lập của một cơ sở (số mục từng nhóm, phần dùng chung chuỗi, sổ sách không chép) */
  @Allow([Role.ADMIN], 'any')
  @Get('config/properties/:propertyId/blueprint')
  blueprint(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.setup.blueprint(pid, u);
  }

  /** Phase 177: áp mẫu từ cơ sở khác cho cơ sở đang thiết lập, chưa có sổ sách (chỉ thêm mục còn thiếu) */
  @Allow([Role.ADMIN], 'any')
  @Post('config/properties/:propertyId/blueprint')
  applyBlueprint(@Param('propertyId') pid: string, @Body() dto: ApplyBlueprintDto, @CurrentUser() u: AuthUser) {
    return this.setup.applyBlueprint(pid, dto, u);
  }

  /** Danh mục cơ sở kèm phí phục vụ, thuế mặc định (quản lý xem, quyền SYS.CONFIG.COMPANY sửa) */
  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Get('config/properties')
  properties() {
    return this.cfg.properties();
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Perm('SYS.CONFIG.COMPANY')
  @Patch('properties/:propertyId/settings')
  updateProperty(@Param('propertyId') pid: string, @Body() dto: UpdatePropertyDto, @CurrentUser() u: AuthUser) {
    return this.cfg.updateProperty(pid, dto, u);
  }

  /** Hạng phòng và phòng của cơ sở (kể cả phòng đã ngừng dùng) */
  @Allow(MG, 'param:propertyId')
  @Get('properties/:propertyId/config/rooms')
  rooms(@Param('propertyId') pid: string) {
    return this.cfg.rooms(pid);
  }

  @Allow(MG, 'param:propertyId')
  @Perm('SYS.CONFIG.ROOM')
  @Post('properties/:propertyId/room-types')
  createType(@Param('propertyId') pid: string, @Body() dto: CreateRoomTypeDto, @CurrentUser() u: AuthUser) {
    return this.cfg.createRoomType(pid, dto, u);
  }

  @Allow(MG, 'roomType')
  @Perm('SYS.CONFIG.ROOM')
  @Patch('room-types/:id')
  updateType(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoomTypeDto, @CurrentUser() u: AuthUser) {
    return this.cfg.updateRoomType(id, dto, u);
  }

  @Allow(MG, 'param:propertyId')
  @Perm('SYS.CONFIG.ROOM')
  @Post('properties/:propertyId/rooms')
  createRoom(@Param('propertyId') pid: string, @Body() dto: CreateRoomDto, @CurrentUser() u: AuthUser) {
    return this.cfg.createRoom(pid, dto, u);
  }

  @Allow(MG, 'room')
  @Perm('SYS.CONFIG.ROOM')
  @Patch('rooms/:id')
  updateRoom(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoomDto, @CurrentUser() u: AuthUser) {
    return this.cfg.updateRoom(id, dto, u);
  }

  /** Nhật ký hệ thống: quản lý xem cơ sở của mình, quản trị xem toàn chuỗi */
  @Allow([...MG, Role.EXTERNAL_AUDITOR], 'any')
  @Get('audit-logs')
  logs(@Query() q: AuditQuery, @CurrentUser() u: AuthUser) {
    return this.cfg.auditLogs(q, u);
  }
}
