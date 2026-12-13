/// <reference types="multer" />
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { uploadInterceptor } from '../media/media.controller';
import { CapaReopenDto, CapaResolveDto, QaScoreDto, QaStartDto, QaTemplateDto } from './dto';
import { QaService } from './qa.service';

/** Ai làm phiếu khắc phục: quản lý và trưởng các bộ phận (lễ tân, buồng phòng, spa, nhà hàng) */
const CAPA_ROLES: Role[] = [Role.MANAGER, Role.FRONT_OFFICE, Role.HOUSEKEEPING, Role.SPA, Role.FNB];

/** Phase 119: kiểm định chất lượng thương hiệu và phiếu khắc phục (CAPA) */
@Controller()
export class QaController {
  constructor(private readonly svc: QaService) {}

  @Allow(CAPA_ROLES, 'any') @Get('qa/templates')
  templates() {
    return this.svc.templates();
  }

  @Allow([], 'any') @Perm('QA.TEMPLATE') @Post('qa/templates')
  createTemplate(@Body() dto: QaTemplateDto, @CurrentUser() u: AuthUser) {
    return this.svc.createTemplate(dto, u);
  }

  @Allow(CAPA_ROLES, 'any') @Get('qa/overview')
  overview(@CurrentUser() u: AuthUser) {
    return this.svc.overview(u);
  }

  @Allow(CAPA_ROLES, 'param:propertyId') @Perm('QA.AUDIT|QA.CAPA') @Get('properties/:propertyId/qa/audits')
  audits(@Param('propertyId') pid: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.audits(pid, from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : undefined, to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : undefined);
  }

  @Allow([Role.MANAGER], 'param:propertyId') @Perm('QA.AUDIT') @Post('properties/:propertyId/qa/audits')
  start(@Param('propertyId') pid: string, @Body() dto: QaStartDto, @CurrentUser() u: AuthUser) {
    return this.svc.start(pid, dto, u);
  }

  @Allow(CAPA_ROLES, 'param:propertyId') @Perm('QA.AUDIT|QA.CAPA') @Post('properties/:propertyId/qa/photos')
  @UseInterceptors(uploadInterceptor())
  photo(@Param('propertyId') pid: string, @UploadedFile() file: Express.Multer.File | undefined, @Query('title') title: string | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.uploadPhoto(pid, file, title, u);
  }

  @Allow(CAPA_ROLES, 'any') @Get('qa/audits/:id')
  audit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.auditDetail(id, u);
  }

  @Allow([Role.MANAGER], 'any') @Put('qa/audits/:id/scores')
  score(@Param('id', ParseUUIDPipe) id: string, @Body() dto: QaScoreDto, @CurrentUser() u: AuthUser) {
    return this.svc.score(id, dto, u);
  }

  @Allow([Role.MANAGER], 'any') @Post('qa/audits/:id/submit')
  submit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.submit(id, u);
  }

  @Allow([Role.MANAGER], 'any') @Post('qa/audits/:id/discard')
  discard(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.discard(id, u);
  }

  @Allow(CAPA_ROLES, 'param:propertyId') @Perm('QA.AUDIT|QA.CAPA') @Get('properties/:propertyId/qa/capas')
  capas(@Param('propertyId') pid: string, @Query('status') status?: string) {
    return this.svc.capas(pid, status);
  }

  @Allow(CAPA_ROLES, 'any') @Post('qa/capas/:id/resolve')
  resolve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CapaResolveDto, @CurrentUser() u: AuthUser) {
    return this.svc.resolve(id, dto, u);
  }

  @Allow([Role.MANAGER], 'any') @Post('qa/capas/:id/verify')
  verify(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.verify(id, u);
  }

  @Allow([Role.MANAGER], 'any') @Post('qa/capas/:id/reopen')
  reopen(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CapaReopenDto, @CurrentUser() u: AuthUser) {
    return this.svc.reopen(id, dto, u);
  }
}
