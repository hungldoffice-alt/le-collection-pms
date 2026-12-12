import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AssetStatus } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Perm } from '../auth/decorators';
import { AllocationRuleDto, AssetDto, DepreciationRunDto, DisposeDto, JournalTemplateDto, PERIOD, PeriodDto, PostTemplateDto, ReverseRunDto, TransferAssetDto, UpdateAllocationRuleDto, UpdateAssetDto, UpdateJournalTemplateDto } from './dto';
import { AssetsService } from './assets.service';
import { JournalsService } from './journals.service';

const period = (v?: string) => {
  if (!v || !PERIOD.test(v)) throw new BadRequestException('period phải có dạng YYYY-MM');
  return v;
};

/** Kiểm quyền theo cơ sở của tài sản nằm trong service; bút toán mẫu cấp công ty và phân bổ cần quyền toàn chuỗi. */
@Controller()
export class AssetsController {
  constructor(
    private readonly assets: AssetsService,
    private readonly journals: JournalsService,
  ) {}

  @Get('assets')
  @Allow(R.FINANCE, 'any')
  list(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId?: string, @Query('status') status?: string, @Query('kind') kind?: string) {
    return this.assets.list(u, { propertyId, status: Object.values(AssetStatus).includes(status as AssetStatus) ? (status as AssetStatus) : undefined, kind });
  }
  @Post('assets')
  @Allow(R.FINANCE, 'body:propertyId')
  @Perm('FA.ASSET')
  create(@Body() dto: AssetDto, @CurrentUser() u: AuthUser) {
    return this.assets.create(dto, u);
  }
  @Get('assets/depreciation/preview')
  @Allow(R.FINANCE, 'any')
  preview(@CurrentUser() u: AuthUser, @Query('period') p?: string, @Query('propertyId') propertyId?: string) {
    return this.assets.preview(u, period(p), propertyId);
  }
  @Post('assets/depreciation')
  @Allow(R.FINANCE, 'any')
  @Perm('FA.DEPRECIATION')
  run(@Body() dto: DepreciationRunDto, @CurrentUser() u: AuthUser) {
    return this.assets.run(u, dto.period, dto.propertyId);
  }
  @Get('assets/depreciation/runs')
  @Allow(R.FINANCE, 'any')
  runs(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId?: string) {
    return this.assets.runs(u, propertyId);
  }
  @Post('assets/depreciation/runs/:id/reverse')
  @Allow(R.FINANCE, 'any')
  @Perm('FA.DEPRECIATION')
  reverseRun(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReverseRunDto, @CurrentUser() u: AuthUser) {
    return this.assets.reverseRun(u, id, dto.date, dto.reason);
  }
  @Get('assets/:id')
  @Allow(R.FINANCE, 'any')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.assets.get(u, id);
  }
  @Patch('assets/:id')
  @Allow(R.FINANCE, 'any')
  @Perm('FA.ASSET')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAssetDto, @CurrentUser() u: AuthUser) {
    return this.assets.update(id, dto, u);
  }
  @Post('assets/:id/dispose')
  @Allow(R.FINANCE, 'any')
  @Perm('FA.ASSET')
  dispose(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DisposeDto, @CurrentUser() u: AuthUser) {
    return this.assets.dispose(u, id, dto);
  }

  @Post('assets/:id/transfer')
  @Allow(R.FINANCE, 'any')
  @Perm('FA.TRANSFER')
  @HttpCode(200)
  transfer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferAssetDto, @CurrentUser() u: AuthUser) {
    return this.assets.transfer(u, id, dto);
  }

  // bút toán mẫu
  @Get('journal-templates')
  @Allow(R.FINANCE, 'any')
  templates(@CurrentUser() u: AuthUser) {
    return this.journals.templates(u);
  }
  @Post('journal-templates')
  @Allow(R.FINANCE, 'any')
  @Perm('GL.JV')
  createTemplate(@Body() dto: JournalTemplateDto, @CurrentUser() u: AuthUser) {
    return this.journals.createTemplate(dto, u);
  }
  @Patch('journal-templates/:id')
  @Allow(R.FINANCE, 'any')
  @Perm('GL.JV')
  updateTemplate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateJournalTemplateDto, @CurrentUser() u: AuthUser) {
    return this.journals.updateTemplate(id, dto, u);
  }
  @Post('journal-templates/:id/post')
  @Allow(R.FINANCE, 'any')
  @Perm('GL.JV')
  postTemplate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PostTemplateDto, @CurrentUser() u: AuthUser) {
    return this.journals.postTemplate(id, dto, u);
  }

  // phân bổ chi phí chung
  @Get('allocation-rules')
  @Allow(R.FINANCE, 'any')
  rules(@CurrentUser() u: AuthUser) {
    return this.journals.rules(u);
  }
  @Post('allocation-rules')
  @Allow(R.FINANCE, 'any')
  @Perm('FA.DEPRECIATION')
  createRule(@Body() dto: AllocationRuleDto, @CurrentUser() u: AuthUser) {
    return this.journals.createRule(dto, u);
  }
  @Patch('allocation-rules/:id')
  @Allow(R.FINANCE, 'any')
  @Perm('FA.DEPRECIATION')
  updateRule(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAllocationRuleDto, @CurrentUser() u: AuthUser) {
    return this.journals.updateRule(id, dto, u);
  }
  @Get('allocation-rules/:id/preview')
  @Allow(R.FINANCE, 'any')
  previewRule(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Query('period') p?: string) {
    return this.journals.previewRule(id, period(p), u);
  }
  @Post('allocation-rules/:id/run')
  @Allow(R.FINANCE, 'any')
  @Perm('FA.DEPRECIATION')
  runRule(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PeriodDto, @CurrentUser() u: AuthUser) {
    return this.journals.runRule(id, dto.period, u);
  }
  @Get('journal-history')
  @Allow(R.FINANCE, 'any')
  history(@CurrentUser() u: AuthUser) {
    return this.journals.history(u);
  }
}
