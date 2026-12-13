/// <reference types="multer" />
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Sensitive } from '../auth/decorators';
import { uploadInterceptor } from '../media/media.controller';
import { LiabilityAddendumDto, LiabilityDraftDto, LiabilityListQuery } from './dto';
import { LIABILITY_REPORT_ROLES, LiabilityService } from './liability.service';

/** Đọc: thêm VIEWER để chức danh pháp chế (vai trò chỉ xem + SEC.LIABILITY.READ) mở được; dịch vụ vẫn kiểm quyền từng hồ sơ */
const READ_ROLES: Role[] = [...LIABILITY_REPORT_ROLES, Role.VIEWER];

/** Phase 133: hồ sơ sự cố khách niêm phong */
@Controller()
export class LiabilityController {
  constructor(private readonly svc: LiabilityService) {}

  @Allow(READ_ROLES, 'param:propertyId') @Get('properties/:propertyId/liability-incidents')
  list(@Param('propertyId') pid: string, @Query() q: LiabilityListQuery, @CurrentUser() u: AuthUser) {
    return this.svc.list(pid, q, u);
  }

  @Allow(LIABILITY_REPORT_ROLES, 'param:propertyId') @Post('properties/:propertyId/liability-incidents')
  create(@Param('propertyId') pid: string, @Body() dto: LiabilityDraftDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(pid, dto, u);
  }

  @Allow(READ_ROLES, 'any') @Sensitive() @Get('liability-incidents/:id')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.detail(id, u);
  }

  @Allow(LIABILITY_REPORT_ROLES, 'any') @Patch('liability-incidents/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LiabilityDraftDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, dto, u);
  }

  @Allow(LIABILITY_REPORT_ROLES, 'any') @Post('liability-incidents/:id/files')
  @UseInterceptors(uploadInterceptor())
  attach(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined, @Query('label') label: string | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.attach(id, file, label, u);
  }

  @Allow(LIABILITY_REPORT_ROLES, 'any') @Post('liability-incidents/:id/files/:mediaId/detach') @HttpCode(200)
  detach(@Param('id', ParseUUIDPipe) id: string, @Param('mediaId', ParseUUIDPipe) mediaId: string, @CurrentUser() u: AuthUser) {
    return this.svc.detach(id, mediaId, u);
  }

  @Allow(READ_ROLES, 'any') @Sensitive() @Get('liability-incidents/:id/files/:mediaId')
  async file(@Param('id', ParseUUIDPipe) id: string, @Param('mediaId', ParseUUIDPipe) mediaId: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.file(id, mediaId, u);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${f.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'");
    res.end(f.data);
  }

  @Allow(LIABILITY_REPORT_ROLES, 'any') @Post('liability-incidents/:id/submit') @HttpCode(200)
  submit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.submit(id, u);
  }

  @Allow(LIABILITY_REPORT_ROLES, 'any') @Post('liability-incidents/:id/addenda')
  addendum(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LiabilityAddendumDto, @CurrentUser() u: AuthUser) {
    return this.svc.addAddendum(id, dto, u);
  }

  @Allow(READ_ROLES, 'any') @Sensitive() @Get('liability-incidents/:id/verify')
  verify(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.verify(id, u);
  }

  @Allow(READ_ROLES, 'any') @Sensitive() @Get('liability-incidents/:id/views')
  views(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.views(id, u);
  }
}
