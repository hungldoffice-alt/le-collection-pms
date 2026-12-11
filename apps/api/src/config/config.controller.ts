import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ConfigService } from './config.service';
import { AuditQuery, CreateRoomDto, CreateRoomTypeDto, UpdateRoomDto, UpdateRoomTypeDto } from './dto';

const MG = [Role.MANAGER];

@Controller()
export class ConfigController {
  constructor(private readonly cfg: ConfigService) {}

  /** Hạng phòng và phòng của cơ sở (kể cả phòng đã ngừng dùng) */
  @Allow(MG, 'param:propertyId')
  @Get('properties/:propertyId/config/rooms')
  rooms(@Param('propertyId') pid: string) {
    return this.cfg.rooms(pid);
  }

  @Allow(MG, 'param:propertyId')
  @Perm('SYS.CONFIG')
  @Post('properties/:propertyId/room-types')
  createType(@Param('propertyId') pid: string, @Body() dto: CreateRoomTypeDto, @CurrentUser() u: AuthUser) {
    return this.cfg.createRoomType(pid, dto, u);
  }

  @Allow(MG, 'roomType')
  @Perm('SYS.CONFIG')
  @Patch('room-types/:id')
  updateType(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoomTypeDto, @CurrentUser() u: AuthUser) {
    return this.cfg.updateRoomType(id, dto, u);
  }

  @Allow(MG, 'param:propertyId')
  @Perm('SYS.CONFIG')
  @Post('properties/:propertyId/rooms')
  createRoom(@Param('propertyId') pid: string, @Body() dto: CreateRoomDto, @CurrentUser() u: AuthUser) {
    return this.cfg.createRoom(pid, dto, u);
  }

  @Allow(MG, 'room')
  @Perm('SYS.CONFIG')
  @Patch('rooms/:id')
  updateRoom(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoomDto, @CurrentUser() u: AuthUser) {
    return this.cfg.updateRoom(id, dto, u);
  }

  /** Nhật ký hệ thống: quản lý xem cơ sở của mình, quản trị xem toàn chuỗi */
  @Allow(MG, 'any')
  @Get('audit-logs')
  logs(@Query() q: AuditQuery, @CurrentUser() u: AuthUser) {
    return this.cfg.auditLogs(q, u);
  }
}
