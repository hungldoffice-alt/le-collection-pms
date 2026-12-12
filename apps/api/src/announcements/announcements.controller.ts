import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Public } from '../auth/decorators';
import { AckDto, AnnouncementDto, HeartbeatDto, PairRequestDto, PairStatusDto, SpeakerPairDto, SpeakerUpdateDto, VoiceRuleDto } from './dto';
import { AnnouncementsService } from './announcements.service';

const SENDERS = [Role.MANAGER, Role.FRONT_OFFICE, Role.HOUSEKEEPING, Role.FNB];

/** Phát thông báo ra loa: soạn, hẹn giờ, nhật ký; quản lý máy loa và đọc tự động */
@Controller('properties/:propertyId')
export class AnnouncementsController {
  constructor(private readonly svc: AnnouncementsService) {}

  @Allow(SENDERS, 'param:propertyId')
  @Perm('SYS.ANNOUNCE|SYS.SPEAKER')
  @Get('announcements')
  list(@Param('propertyId') pid: string, @Query('kind') kind?: string, @Query('limit') limit?: string) {
    return this.svc.list(pid, { kind, limit: limit ? Number(limit) : undefined });
  }

  @Allow(SENDERS, 'param:propertyId')
  @Perm('SYS.ANNOUNCE')
  @Post('announcements')
  create(@Param('propertyId') pid: string, @Body() dto: AnnouncementDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(pid, dto, u);
  }

  @Allow(SENDERS, 'param:propertyId')
  @Perm('SYS.ANNOUNCE')
  @Post('announcements/:id/cancel')
  @HttpCode(200)
  cancel(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.cancel(pid, id, u);
  }

  @Allow(SENDERS, 'param:propertyId')
  @Perm('SYS.ANNOUNCE|SYS.SPEAKER')
  @Get('speakers')
  speakers(@Param('propertyId') pid: string) {
    return this.svc.speakers(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('SYS.SPEAKER')
  @Post('speakers')
  pair(@Param('propertyId') pid: string, @Body() dto: SpeakerPairDto, @CurrentUser() u: AuthUser) {
    return this.svc.pair(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('SYS.SPEAKER')
  @Patch('speakers/:id')
  update(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SpeakerUpdateDto, @CurrentUser() u: AuthUser) {
    return this.svc.updateSpeaker(pid, id, dto, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('SYS.SPEAKER')
  @Post('speakers/:id/revoke')
  @HttpCode(200)
  revoke(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.revokeSpeaker(pid, id, u);
  }

  @Allow(SENDERS, 'param:propertyId')
  @Perm('SYS.ANNOUNCE|SYS.SPEAKER')
  @Post('speakers/:id/test')
  @HttpCode(200)
  test(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.testSpeaker(pid, id, u);
  }

  @Allow(SENDERS, 'param:propertyId')
  @Perm('SYS.ANNOUNCE|SYS.SPEAKER')
  @Get('voice-rules')
  rules(@Param('propertyId') pid: string) {
    return this.svc.rules(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('SYS.SPEAKER')
  @Put('voice-rules')
  setRule(@Param('propertyId') pid: string, @Body() dto: VoiceRuleDto, @CurrentUser() u: AuthUser) {
    return this.svc.setRule(pid, dto.type, dto.enabled, u);
  }
}

/**
 * Máy loa (trang /loa): không đăng nhập tài khoản nhân viên. Máy mới xin mã ghép 6 số, quản lý nhập mã trong PMS;
 * sau đó máy dùng khoá riêng (header X-Speaker-Key) chỉ để đọc cấu hình, báo còn sống và xác nhận đã phát.
 */
@Public()
@Controller('speakers')
export class SpeakerDeviceController {
  constructor(private readonly svc: AnnouncementsService) {}

  @Post('pair-requests')
  pairRequest(@Body() dto: PairRequestDto) {
    return this.svc.pairRequest(dto.userAgent);
  }

  @Post('pair-requests/:id/status')
  @HttpCode(200)
  pairStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PairStatusDto) {
    return this.svc.pairStatus(id, dto.secret);
  }

  @Get('me')
  me(@Headers('x-speaker-key') key?: string) {
    return this.svc.me(key);
  }

  @Post('me/heartbeat')
  @HttpCode(200)
  heartbeat(@Headers('x-speaker-key') key: string | undefined, @Body() dto: HeartbeatDto) {
    return this.svc.heartbeat(key, dto);
  }

  @Get('me/pending')
  pending(@Headers('x-speaker-key') key?: string) {
    return this.svc.pending(key);
  }

  @Post('me/ack')
  @HttpCode(200)
  ack(@Headers('x-speaker-key') key: string | undefined, @Body() dto: AckDto) {
    return this.svc.ack(key, dto.announcementId, dto.played);
  }
}
