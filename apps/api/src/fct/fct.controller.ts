import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { IsBoolean, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { FctService } from './fct.service';

export class FctAgentDto {
  @IsBoolean() isForeign!: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(1000) fctVatBp?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) fctCitBp?: number;
  @IsOptional() @IsBoolean() fctGrossUp?: boolean;
}
export class FctInvoiceDto {
  @IsString() propertyId!: string;
  @IsString() agentId!: string;
  @IsString() @Length(1, 40) invoiceNo!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) invoiceDate!: string;
  @Matches(/^\d{1,15}$/) commission!: string;
}
export class FctScheduleQuery {
  @Matches(/^\d{4}-\d{2}$/) month!: string;
}

const FIN: Role[] = [Role.ACCOUNTANT, Role.MANAGER];

/** Phase 59: thuế nhà thầu nước ngoài trên hoa hồng OTA */
@Controller()
export class FctController {
  constructor(private readonly fct: FctService) {}

  @Put('sales-agents/:id/fct')
  @Allow(FIN, 'any')
  @Perm('TAX.FCT')
  setAgent(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FctAgentDto, @CurrentUser() u: AuthUser) {
    return this.fct.setAgent(id, dto, u);
  }

  @Post('fct/invoices')
  @Allow(FIN, 'body:propertyId')
  @Perm('TAX.FCT')
  invoice(@Body() dto: FctInvoiceDto, @CurrentUser() u: AuthUser) {
    return this.fct.invoice(dto, u);
  }

  @Get('fct/schedule')
  @Allow(FIN, 'any')
  schedule(@Query() q: FctScheduleQuery, @CurrentUser() u: AuthUser) {
    const global = u.roles.some((r) => r.propertyId === null && [...FIN, Role.ADMIN].includes(r.role));
    const pids = global ? null : [...new Set(u.roles.filter((r) => FIN.includes(r.role) && r.propertyId).map((r) => r.propertyId as string))];
    return this.fct.schedule(q.month, pids);
  }
}
