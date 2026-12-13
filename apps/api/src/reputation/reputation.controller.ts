import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { can, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { CreateReviewDto, HubQuery, ImportReviewsDto, OutreachDto, ReasonDto, ResolveDto, ResponseDto, ReviewListQuery, TagDto } from './dto';
import { ReputationHubService } from './hub';
import { PrismaService } from '../prisma/prisma.service';
import { ReputationService } from './reputation.service';

const ROLES = [Role.MANAGER, Role.SALES, Role.FRONT_OFFICE];

/** Phase 43: đánh giá trực tuyến, trả lời có duyệt */
@Controller()
export class ReputationController {
  constructor(private readonly rep: ReputationService, private readonly hub: ReputationHubService, private readonly prisma: PrismaService) {}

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

  // ---------------------------------------------------------------- Phase 142: trung tâm danh tiếng, khôi phục 30 phút

  @Allow(ROLES, 'param:propertyId')
  @Perm('SM.REVIEW')
  @Post('properties/:propertyId/reviews/import')
  importMany(@Param('propertyId') pid: string, @Body() dto: ImportReviewsDto, @CurrentUser() u: AuthUser) {
    return this.rep.importMany(pid, dto.rows, u);
  }

  @Allow([...ROLES, Role.VIEWER], 'param:propertyId')
  @Get('properties/:propertyId/reputation-hub')
  hubView(@Param('propertyId') pid: string, @Query() q: HubQuery) {
    return this.hub.hub(pid, q.days ?? 90);
  }

  @Allow([...ROLES, Role.VIEWER], 'any')
  @Get('reputation-hub')
  async chain(@Query() q: HubQuery, @CurrentUser() u: AuthUser) {
    const props = await this.prisma.property.findMany({ where: { status: { not: 'CLOSED' } }, select: { id: true, name: true }, orderBy: { id: 'asc' } });
    const mine = props.filter((p) => can(u, [...ROLES, Role.VIEWER], p.id));
    const rows = await this.hub.chain(mine.map((p) => p.id), q.days ?? 90);
    return rows.map((r) => ({ ...r, name: mine.find((p) => p.id === r.propertyId)?.name ?? r.propertyId }));
  }

  @Allow(ROLES, 'any')
  @HttpCode(200)
  @Post('reviews/:id/outreach')
  outreach(@Param('id', ParseUUIDPipe) id: string, @Body() dto: OutreachDto, @CurrentUser() u: AuthUser) {
    return this.hub.outreach(id, dto, u);
  }

  @Allow(ROLES, 'any')
  @HttpCode(200)
  @Post('reviews/:id/resolve')
  resolve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ResolveDto, @CurrentUser() u: AuthUser) {
    return this.hub.resolve(id, dto.note, u);
  }

  @Allow(ROLES, 'any')
  @Patch('reviews/:id/tags')
  tag(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TagDto, @CurrentUser() u: AuthUser) {
    return this.hub.tag(id, dto, u);
  }
}
