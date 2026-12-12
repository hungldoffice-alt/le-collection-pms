import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { EcoOptInDto, EsgQuery, ReorderQuery, SeasonBufferDto } from './dto';
import { EsgService } from './esg.service';
import { ReorderService } from './reorder.service';

const STOCK = [Role.STOREKEEPER, Role.ACCOUNTANT, Role.MANAGER];
const ESG = [Role.MANAGER, Role.SALES, Role.ACCOUNTANT];
const ECO = [Role.HOUSEKEEPING, Role.FRONT_OFFICE, Role.MANAGER];

/** Phase 73 (điểm đặt hàng động) và Phase 75 (ESG, khách chọn sống xanh) */
@Controller('properties/:propertyId')
export class PlanningController {
  constructor(private readonly reorder: ReorderService, private readonly esg: EsgService) {}

  @Allow(STOCK, 'param:propertyId')
  @Get('stock/dynamic-reorder')
  dynamicReorder(@Param('propertyId') pid: string, @Query() q: ReorderQuery) {
    return this.reorder.report(pid, q.warehouseId, q.onlyBelow === '1' || q.onlyBelow === 'true');
  }

  @Allow(STOCK, 'param:propertyId')
  @Get('stock/season-buffers')
  buffers(@Param('propertyId') pid: string) {
    return this.reorder.buffers(pid);
  }

  @Allow([Role.STOREKEEPER, Role.MANAGER], 'param:propertyId')
  @Perm('IV.REORDER')
  @Post('stock/season-buffers')
  addBuffer(@Param('propertyId') pid: string, @Body() dto: SeasonBufferDto, @CurrentUser() u: AuthUser) {
    return this.reorder.addBuffer(pid, dto, u);
  }

  @Allow([Role.STOREKEEPER, Role.MANAGER], 'param:propertyId')
  @Perm('IV.REORDER')
  @Delete('stock/season-buffers/:id')
  removeBuffer(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.reorder.removeBuffer(pid, id, u);
  }

  @Allow(ESG, 'param:propertyId')
  @Perm('SM.ESG')
  @Get('esg')
  esgReport(@Param('propertyId') pid: string, @Query() q: EsgQuery) {
    return this.esg.report(pid, q.from as IsoDate, q.to as IsoDate);
  }

  @Allow([...ECO, Role.SALES], 'param:propertyId')
  @Get('eco-opt-ins')
  optIns(@Param('propertyId') pid: string, @Query('night') night?: string) {
    return this.esg.optIns(pid, night && /^\d{4}-\d{2}-\d{2}$/.test(night) ? night : undefined);
  }

  @Allow(ECO, 'param:propertyId')
  @Perm('HK.ECO')
  @Get('eco-opt-ins/in-house')
  inHouse(@Param('propertyId') pid: string) {
    return this.esg.inHouse(pid);
  }

  @Allow(ECO, 'param:propertyId')
  @Perm('HK.ECO')
  @Post('eco-opt-ins')
  addOptIn(@Param('propertyId') pid: string, @Body() dto: EcoOptInDto, @CurrentUser() u: AuthUser) {
    return this.esg.addOptIn(pid, dto, u);
  }
}
