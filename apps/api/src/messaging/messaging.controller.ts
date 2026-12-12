import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Public, R, Perm } from '../auth/decorators';
import { CreateTemplateDto, HandleSurveyDto, ReviewLinksDto, OutboxQuery, SurveyDto, SurveyQuery, TemplateDto } from './dto';
import { MessagingService } from './messaging.service';

@Controller()
export class MessagingController {
  constructor(private readonly m: MessagingService) {}

  // ---- khảo sát sau lưu trú (khách, không đăng nhập)
  @Public()
  @Get('survey/:token')
  survey(@Param('token') token: string) {
    return this.m.surveyView(token);
  }

  @Public()
  @Post('survey/:token')
  @HttpCode(200)
  submit(@Param('token') token: string, @Body() dto: SurveyDto) {
    return this.m.surveySubmit(token, dto);
  }

  // ---- nhân viên
  @Allow(R.FRONT, 'param:propertyId')
  @Get('properties/:propertyId/guest-messages')
  outbox(@Param('propertyId') propertyId: string, @Query() q: OutboxQuery) {
    return this.m.outbox(propertyId, q.status, q.kind);
  }

  @Allow(R.FRONT, 'guestMessage')
  @Post('guest-messages/:id/retry')
  @HttpCode(200)
  retry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.m.retry(id, u);
  }

  /** Chạy ngay việc lập lịch và gửi tin của cơ sở (bình thường tự chạy mỗi 10 phút) */
  @Allow([Role.MANAGER], 'param:propertyId')
  @Post('properties/:propertyId/messaging/run')
  @HttpCode(200)
  run(@Param('propertyId') propertyId: string) {
    return this.m.run(new Date(), propertyId);
  }

  @Allow(R.FRONT, 'param:propertyId')
  @Get('properties/:propertyId/surveys')
  surveys(@Param('propertyId') propertyId: string, @Query() q: SurveyQuery) {
    return this.m.surveys(propertyId, q.from, q.to, !!q.attention);
  }

  @Allow(R.FRONT, 'param:propertyId')
  @Get('properties/:propertyId/review-links')
  getReviewLinks(@Param('propertyId') propertyId: string) {
    return this.m.getReviewLinks(propertyId);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Put('properties/:propertyId/review-links')
  setReviewLinks(@Param('propertyId') propertyId: string, @Body() dto: ReviewLinksDto, @CurrentUser() u: AuthUser) {
    return this.m.setReviewLinks(propertyId, { ...dto }, u);
  }

  @Allow(R.FRONT, 'staySurvey')
  @Post('surveys/:id/handle')
  @HttpCode(200)
  handle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HandleSurveyDto, @CurrentUser() u: AuthUser) {
    return this.m.handleSurvey(id, dto.note, u);
  }

  @Allow([Role.MANAGER], 'any')
  @Get('message-templates')
  templates() {
    return this.m.templates();
  }

  @Allow([Role.MANAGER], 'any')
  @Get('messaging/channels')
  channels() {
    return this.m.channels();
  }

  /** Quyền theo phạm vi mẫu kiểm trong service: "*" cần quản trị/quản lý toàn chuỗi */
  @Allow([Role.MANAGER], 'any')
  @Patch('message-templates/:id')
  @Perm('SYS.CONFIG.MSG')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TemplateDto, @CurrentUser() u: AuthUser) {
    return this.m.updateTemplate(id, dto, u);
  }

  @Allow([Role.MANAGER], 'any')
  @Post('message-templates')
  @Perm('SYS.CONFIG.MSG')
  create(@Body() dto: CreateTemplateDto, @CurrentUser() u: AuthUser) {
    return this.m.createTemplate(dto, u);
  }
}
