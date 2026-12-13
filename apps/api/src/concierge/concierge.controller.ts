import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Public, Sensitive } from '../auth/decorators';
import { ConciergeService, STAFF } from './concierge.service';
import { GuestRequestSlaService } from './sla.service';
import { FeedbackDto, FeedbackListQuery, GuestRequestDto, HandleFeedbackDto, RequestListQuery, RequestStatusDto, SlaReportQuery } from './dto';

@Controller()
export class ConciergeController {
  constructor(
    private readonly c: ConciergeService,
    private readonly sla: GuestRequestSlaService,
  ) {}

  // ---- khách quét QR trong phòng (không đăng nhập)
  @Public()
  @Get('concierge/:token')
  view(@Param('token') token: string) {
    return this.c.view(token);
  }

  @Public()
  @Post('concierge/:token/requests')
  request(@Param('token') token: string, @Body() dto: GuestRequestDto) {
    return this.c.request(token, dto);
  }

  @Public()
  @Post('concierge/:token/feedback')
  @HttpCode(200)
  feedback(@Param('token') token: string, @Body() dto: FeedbackDto) {
    return this.c.feedback(token, dto);
  }

  // ---- nhân viên
  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/guest-requests')
  list(@Param('propertyId') propertyId: string, @Query() q: RequestListQuery) {
    return this.c.list(propertyId, q.status, q.date);
  }

  /** Quyền kiểm trong service: nhân viên tại cơ sở của phòng, hoặc nhân viên spa với yêu cầu đặt spa */
  @Allow(STAFF, 'any')
  @Post('guest-requests/:id/status')
  @HttpCode(200)
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RequestStatusDto, @CurrentUser() u: AuthUser) {
    return this.c.setStatus(id, dto.status, u, dto.note);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'param:propertyId')
  @Get('properties/:propertyId/stay-feedback')
  feedbackList(@Param('propertyId') propertyId: string, @Query() q: FeedbackListQuery) {
    return this.c.feedbackList(propertyId, q.from, q.to, !!q.attention);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'stayFeedback')
  @Post('stay-feedback/:id/handle')
  @HttpCode(200)
  handle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HandleFeedbackDto, @CurrentUser() u: AuthUser) {
    return this.c.handleFeedback(id, dto.note, u);
  }

  /** Mã QR là bí mật của phòng: VIEWER không xem */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'param:propertyId')
  @Sensitive()
  @Get('properties/:propertyId/room-qr')
  qr(@Param('propertyId') propertyId: string) {
    return this.c.qrSheet(propertyId);
  }

  @Allow([Role.MANAGER], 'room')
  @Post('rooms/:id/qr/rotate')
  @HttpCode(200)
  rotate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.c.rotate(id, u);
  }

  // ---- Phase 116: QR của lượt ở, hạn tiếp nhận
  /** QR là bí mật của lượt ở: VIEWER không xem */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'reservation')
  @Sensitive()
  @Get('reservations/:id/stay-passes')
  stayPasses(@Param('id', ParseUUIDPipe) id: string) {
    return this.c.stayPasses(id);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'reservation')
  @Perm('FO.STAY_PASS')
  @Post('reservations/:id/stay-passes/reissue')
  @HttpCode(200)
  reissue(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.c.reissueStayPasses(id, u);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'param:propertyId')
  @Get('properties/:propertyId/guest-requests/sla')
  slaReport(@Param('propertyId') propertyId: string, @Query() q: SlaReportQuery) {
    return this.c.slaReport(propertyId, q.from, q.to);
  }

  /** Chạy ngay một lượt quét quá hạn (quản lý; máy chủ tự quét mỗi phút) */
  @Allow([Role.MANAGER], 'any')
  @Post('guest-requests/sla/scan')
  @HttpCode(200)
  scan() {
    return this.sla.scan();
  }
}
