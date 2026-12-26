import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { Role } from '@lc/db';
import type { Response } from 'express';
import { ExportService } from '../common/export.service';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AgentBookingDto, CommissionQuery, CreateAgentDto, CreateContractDto, PayCommissionsDto, RangeQuery, SetAllotmentDto, SetContractSeasonsDto, SettleAllotmentDto, UpdateAgentDto, UpdateContractDto, VoidCommissionDto, VoidSettlementDto } from './dto';
import { SalesService } from './sales.service';
import { AllotmentReleaseService } from './allotment-release.service';
import { AllotmentSettlementService } from './allotment-settlement.service';

/** Kinh doanh quản lý đối tác, hợp đồng, allotment; lễ tân xem và đặt phòng theo hợp đồng; kế toán chi hoa hồng. */
const SALES = [Role.SALES, Role.MANAGER];
const VIEW = [Role.SALES, Role.MANAGER, Role.FRONT_OFFICE, Role.ACCOUNTANT];
const BOOK = [Role.SALES, Role.MANAGER, Role.FRONT_OFFICE];
const PAY = [Role.ACCOUNTANT, Role.MANAGER];

@Controller()
export class SalesController {
  constructor(private readonly sales: SalesService, private readonly ex: ExportService, private readonly release: AllotmentReleaseService, private readonly settlement: AllotmentSettlementService) {}

  @Allow(VIEW, 'any')
  @Get('sales/agents')
  agents() {
    return this.sales.agents();
  }

  @Allow(SALES, 'any')
  @Post('sales/agents')
  @Perm('SM.AGENT')
  createAgent(@Body() dto: CreateAgentDto, @CurrentUser() u: AuthUser) {
    return this.sales.createAgent(dto, u);
  }

  @Allow(SALES, 'any')
  @Patch('sales/agents/:id')
  @Perm('SM.AGENT')
  updateAgent(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAgentDto, @CurrentUser() u: AuthUser) {
    return this.sales.updateAgent(id, dto, u);
  }

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/contracts')
  contracts(@Param('propertyId') pid: string) {
    return this.sales.contracts(pid);
  }

  @Allow(SALES, 'param:propertyId')
  @Post('properties/:propertyId/contracts')
  @Perm('SM.CONTRACT')
  createContract(@Param('propertyId') pid: string, @Body() dto: CreateContractDto, @CurrentUser() u: AuthUser) {
    return this.sales.createContract(pid, dto, u);
  }

  @Allow(VIEW, 'contract')
  @Get('contracts/:id')
  contract(@Param('id', ParseUUIDPipe) id: string) {
    return this.sales.contract(id);
  }

  @Allow(SALES, 'contract')
  @Patch('contracts/:id')
  @Perm('SM.CONTRACT')
  updateContract(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateContractDto, @CurrentUser() u: AuthUser) {
    return this.sales.updateContract(id, dto, u);
  }

  @Allow(SALES, 'contract')
  @Put('contracts/:id/allotments')
  @Perm('SM.CONTRACT')
  setAllotment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetAllotmentDto, @CurrentUser() u: AuthUser) {
    return this.sales.setAllotment(id, dto, u);
  }

  @Allow(VIEW, 'contract')
  @Get('contracts/:id/seasons')
  seasons(@Param('id', ParseUUIDPipe) id: string) {
    return this.sales.seasons(id);
  }

  @Allow(SALES, 'contract')
  @Put('contracts/:id/seasons')
  @Perm('SM.CONTRACT')
  setSeasons(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetContractSeasonsDto, @CurrentUser() u: AuthUser) {
    return this.sales.setSeasons(id, dto, u);
  }

  /** Phase 74: chạy ngay job nhả allotment / hết hạn hợp đồng cho một cơ sở (job nền tự chạy mỗi giờ) */
  @Allow(SALES, 'param:propertyId')
  @Perm('SM.CONTRACT')
  @HttpCode(200)
  @Post('properties/:propertyId/allotments/release')
  runRelease(@Param('propertyId') propertyId: string, @CurrentUser() u: AuthUser) {
    return this.release.run(propertyId, u.username);
  }

  @Allow(VIEW, 'contract')
  @Get('contracts/:id/allotments')
  allotments(@Param('id', ParseUUIDPipe) id: string, @Query() q: RangeQuery) {
    return this.sales.allotments(id, q.from, q.to);
  }

  @Allow([...VIEW], 'contract')
  @Get('contracts/:id/hard-block-statement')
  hardBlock(@Param('id', ParseUUIDPipe) id: string, @Query() q: RangeQuery) {
    return this.settlement.statement(id, q.from, q.to);
  }

  /** Các kỳ chốt của hợp đồng mua đứt / cam kết: số liệu tính lại, biên bản đã chốt */
  @Allow(VIEW, 'contract')
  @Get('contracts/:id/allotment-settlements')
  settlements(@Param('id', ParseUUIDPipe) id: string) {
    return this.settlement.periods(id);
  }

  @Allow(PAY, 'contract')
  @Post('contracts/:id/allotment-settlements')
  @Perm('AR.ALLOTMENT')
  settle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SettleAllotmentDto, @CurrentUser() u: AuthUser) {
    return this.settlement.settle(id, dto, u);
  }

  @Allow(PAY, 'contract')
  @Post('contracts/:id/allotment-settlements/:settlementId/void')
  @HttpCode(200)
  @Perm('AR.ALLOTMENT')
  voidSettlement(@Param('id', ParseUUIDPipe) id: string, @Param('settlementId', ParseUUIDPipe) sid: string, @Body() dto: VoidSettlementDto, @CurrentUser() u: AuthUser) {
    return this.settlement.void(id, sid, dto.reason, u);
  }

  /** Quỹ phòng theo hợp đồng trong khoảng đêm: đã dùng, sắp nhả, thiếu cam kết dự kiến, kỳ chờ chốt */
  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/allotment-performance')
  performance(@Param('propertyId') pid: string, @Query() q: RangeQuery) {
    return this.settlement.performance(pid, q.from, q.to);
  }

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/allotment-board')
  board(@Param('propertyId') pid: string, @Query() q: RangeQuery) {
    return this.sales.board(pid, q.from, q.to);
  }

  @Allow(BOOK, 'contract')
  @Post('contracts/:id/reservations')
  @Perm('FO.RES.NEW')
  book(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AgentBookingDto, @CurrentUser() u: AuthUser) {
    return this.sales.book(id, dto, u);
  }

  @Allow([...PAY, Role.SALES], 'param:propertyId')
  @Get('properties/:propertyId/commissions')
  commissions(@Param('propertyId') pid: string, @Query() q: CommissionQuery) {
    return this.sales.commissions(pid, q.status);
  }

  @Allow([...PAY, Role.SALES], 'param:propertyId')
  @Get('properties/:propertyId/commissions.csv')
  async commissionsCsv(@Param('propertyId') pid: string, @Query() q: CommissionQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.sales.commissionsCsv(pid, q.status);
    return this.ex.send(res, u, q.format, { module: 'HOA_HONG', propertyId: pid, title: 'Bảng kê hoa hồng đại lý', grid: f.grid, csvName: f.filename });
  }

  @Allow(PAY, 'param:propertyId')
  @Post('properties/:propertyId/commissions/accrue')
  @HttpCode(200)
  @Perm('SM.COMMISSION')
  accrue(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.sales.accrue(pid, u.username);
  }

  @Allow(PAY, 'param:propertyId')
  @Post('properties/:propertyId/commissions/pay')
  @HttpCode(200)
  @Perm('SM.COMMISSION')
  pay(@Param('propertyId') pid: string, @Body() dto: PayCommissionsDto, @CurrentUser() u: AuthUser) {
    return this.sales.pay(pid, dto.ids, dto.paidRef, u.username);
  }

  @Allow([Role.MANAGER], 'commission')
  @Post('commissions/:id/void')
  @HttpCode(200)
  @Perm('SM.COMMISSION')
  voidCommission(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidCommissionDto, @CurrentUser() u: AuthUser) {
    return this.sales.voidCommission(id, dto.reason, u.username);
  }
}
