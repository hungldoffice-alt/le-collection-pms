import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import { Role } from '@lc/db';
import type { Response } from 'express';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Sensitive, Perm } from '../auth/decorators';
import { AnonymizeDto, ConsentDto, PrivacyRequestDto, PrivacyRequestQuery, PrivacyResolveDto, DeclareDto, GuestSearchQuery, ResidenceCsvQuery, ResidenceQuery, RetentionDto, SetOccupantsDto } from './dto';
import { PrivacyService } from './privacy.service';
import { ResidenceAlertService } from './residence-alert.service';
import { ResidenceService } from './residence.service';

const PRIVACY = [Role.MANAGER];

@Controller()
export class ComplianceController {
  constructor(
    private readonly residence: ResidenceService,
    private readonly privacy: PrivacyService,
    private readonly residenceAlert: ResidenceAlertService,
  ) {}

  // ------------------------------------------------------------ khai báo lưu trú (lễ tân)

  @Allow(R.FRONT, 'reservation')
  @Sensitive()
  @Get('reservations/:id/occupants')
  async occupants(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const pid = await this.residence.propertyOf(id);
    return this.residence.occupants(id, hasPerm(u, 'FO.RESIDENCE', pid));
  }

  @Allow(R.FRONT, 'reservation')
  @Put('reservations/:id/occupants')
  @Perm('FO.RES.EDIT')
  async setOccupants(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetOccupantsDto, @CurrentUser() u: AuthUser) {
    const pid = await this.residence.propertyOf(id);
    return this.residence.setOccupants(id, dto, u.username, hasPerm(u, 'FO.RESIDENCE', pid));
  }

  @Allow(R.FRONT, 'param:propertyId')
  @Sensitive()
  @Get('properties/:propertyId/residence')
  report(@Param('propertyId') pid: string, @Query() q: ResidenceQuery, @CurrentUser() u: AuthUser) {
    // Số giấy tờ đầy đủ chỉ cho người có quyền khai báo lưu trú (FO.RESIDENCE); người khác thấy 4 ký tự cuối
    return this.residence.report(pid, q.date, hasPerm(u, 'FO.RESIDENCE', pid));
  }

  /** Phase 105: khách đang ở chưa khai báo trên cổng (dùng cho cảnh báo 21:30, không có số giấy tờ) */
  @Allow(R.FRONT, 'param:propertyId')
  @Get('properties/:propertyId/residence/pending')
  pending(@Param('propertyId') pid: string, @Query() q: ResidenceQuery) {
    return this.residence.pending(pid, q.date);
  }

  /** Phase 105: gửi nhắc ngay (không chờ 21:30), vd sau khi đổi ca */
  @Allow([Role.MANAGER, Role.FRONT_OFFICE], 'param:propertyId')
  @Post('properties/:propertyId/residence/alert')
  @HttpCode(200)
  @Perm('FO.RESIDENCE')
  alertNow(@Param('propertyId') pid: string) {
    return this.residenceAlert.runIfDue(new Date(), true, pid);
  }

  @Allow(R.FRONT, 'param:propertyId')
  @Sensitive()
  @Get('properties/:propertyId/residence.csv')
  @Perm('FO.RESIDENCE') // xuất file khai báo lưu trú chứa số giấy tờ: cần quyền khai báo; mỗi lần xuất ghi nhật ký nhạy cảm (residence.export)
  async csv(@Param('propertyId') pid: string, @Query() q: ResidenceCsvQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.residence.csv(pid, q.date, q.kind, q.pending === '1', u.username);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${f.filename}"`);
    res.setHeader('X-Skipped', String(f.skipped));
    res.send(f.body);
  }

  @Allow(R.FRONT, 'param:propertyId')
  @Post('properties/:propertyId/residence/declare')
  @HttpCode(200)
  @Perm('FO.RESIDENCE')
  declare(@Param('propertyId') pid: string, @Body() dto: DeclareDto, @CurrentUser() u: AuthUser) {
    return this.residence.declare(pid, dto.occupantIds, u.username);
  }

  // ------------------------------------------------------------ bảo vệ dữ liệu cá nhân (quản lý)

  @Allow(PRIVACY, 'any')
  @Get('privacy/guests')
  search(@Query() q: GuestSearchQuery, @CurrentUser() u: AuthUser) {
    return this.privacy.search(q.q, u);
  }

  @Allow(PRIVACY, 'guest')
  @Sensitive()
  @Get('privacy/guests/:id/export')
  @Perm('FO.GUEST.EXPORT') // xuất toàn bộ dữ liệu của một khách; ghi nhật ký privacy.export
  exportData(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.privacy.exportData(id, u.username);
  }

  @Allow([...PRIVACY, Role.FRONT_OFFICE], 'guest')
  @Put('privacy/guests/:id/consent')
  consent(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConsentDto, @CurrentUser() u: AuthUser) {
    return this.privacy.setConsent(id, dto.consent, u.username);
  }

  @Allow(PRIVACY, 'guest')
  @Post('privacy/guests/:id/anonymize')
  @HttpCode(200)
  @Perm('SYS.PRIVACY')
  anonymize(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AnonymizeDto, @CurrentUser() u: AuthUser) {
    return this.privacy.anonymize(id, dto.reason, u.username);
  }

  /** Chỉ quản trị viên: ẩn danh hàng loạt khách hết thời hạn lưu trữ. */
  @Post('privacy/retention')
  @HttpCode(200)
  @Perm('SYS.PRIVACY')
  retention(@Body() dto: RetentionDto, @CurrentUser() u: AuthUser) {
    return this.privacy.retention(dto.months, dto.dryRun ?? false, u.username);
  }

  // ------------------------------------------------------------ Phase 97: yêu cầu của chủ thể dữ liệu

  @Allow(PRIVACY, 'any')
  @Get('privacy/requests')
  @Perm('SYS.PRIVACY.REQUEST')
  requests(@Query() q: PrivacyRequestQuery, @CurrentUser() u: AuthUser) {
    return this.privacy.listRequests(u, q.status);
  }

  @Allow(PRIVACY, 'any')
  @Post('privacy/requests')
  @Perm('SYS.PRIVACY.REQUEST')
  createRequest(@Body() dto: PrivacyRequestDto, @CurrentUser() u: AuthUser) {
    return this.privacy.createRequest(dto, u);
  }

  @Allow(PRIVACY, 'any')
  @Post('privacy/requests/:id/complete')
  @HttpCode(200)
  @Perm('SYS.PRIVACY.REQUEST')
  completeRequest(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PrivacyResolveDto, @CurrentUser() u: AuthUser) {
    return this.privacy.completeRequest(id, dto.resultNote, u);
  }

  @Allow(PRIVACY, 'any')
  @Post('privacy/requests/:id/reject')
  @HttpCode(200)
  @Perm('SYS.PRIVACY.REQUEST')
  rejectRequest(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PrivacyResolveDto, @CurrentUser() u: AuthUser) {
    return this.privacy.rejectRequest(id, dto.resultNote, u);
  }
}
