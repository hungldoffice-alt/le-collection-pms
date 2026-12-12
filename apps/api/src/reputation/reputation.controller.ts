import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { CreateReviewDto, ReasonDto, ResponseDto, ReviewListQuery } from './dto';
import { ReputationService } from './reputation.service';

const ROLES = [Role.MANAGER, Role.SALES, Role.FRONT_OFFICE];

/** Phase 43: đánh giá trực tuyến, trả lời có duyệt */
@Controller()
export class ReputationController {
  constructor(private readonly rep: ReputationService) {}

  @Allow([...ROLES, Role.VIEWER], 'param:propertyId')
  @Get('properties/:propertyId/reviews')
  list(@Param('propertyId') pid: string, @Query() q: ReviewListQuery) {
    return this.rep.list(pid, q);
  }

  @Allow(ROLES, 'param:propertyId')
  @Perm('SM.REVIEW')
  @Post('properties/:propertyId/reviews')
  create(@Param('propertyId') pid: string, @Body() dto: CreateReviewDto, @CurrentUser() u: AuthUser) {
    return this.rep.create(pid, dto, u);
  }

  @Allow(ROLES, 'any')
  @Put('reviews/:id/response')
  respond(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ResponseDto, @CurrentUser() u: AuthUser) {
    return this.rep.respond(id, dto.draft, u);
  }

  @Allow([Role.MANAGER], 'any')
  @HttpCode(200)
  @Post('reviews/:id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.rep.approve(id, u);
  }

  @Allow([Role.MANAGER], 'any')
  @HttpCode(200)
  @Post('reviews/:id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser) {
    return this.rep.reject(id, dto.reason, u);
  }

  @Allow(ROLES, 'any')
  @HttpCode(200)
  @Post('reviews/:id/published')
  published(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.rep.markPublished(id, u);
  }
}
