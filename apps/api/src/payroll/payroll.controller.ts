import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Patch, Post, Put, StreamableFile } from '@nestjs/common';
import { Role } from '@lc/db';
import type { IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Sensitive, Perm } from '../auth/decorators';
import type { PayrollConfig } from './calc';
import { CancelPayrollDto, ComputePayrollDto, PayPayrollDto, PayrollLineDto, PayrollSettingsDto } from './dto';
import { PAY_APPROVE, PAY_EDIT, PAY_VIEW, PayrollService } from './payroll.service';

const ANYONE = Object.values(Role);

@Controller()
export class PayrollController {
  constructor(private readonly pay: PayrollService) {}

  @Get('payroll-settings')
  @Allow(PAY_VIEW, 'any')
  settings() {
    return this.pay.settings();
  }
  @Put('payroll-settings')
  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any')
  @Perm('PAY.SETTINGS')
  updateSettings(@Body() dto: PayrollSettingsDto, @CurrentUser() u: AuthUser) {
    return this.pay.updateSettings(dto.config as Partial<PayrollConfig>, u);
  }

  @Get('properties/:propertyId/payroll')
  @Allow(PAY_VIEW, 'param:propertyId')
  list(@Param('propertyId') pid: string) {
    return this.pay.list(pid);
  }
  @Post('properties/:propertyId/payroll')
  @Allow(PAY_EDIT, 'param:propertyId')
  @Perm('PAY.COMPUTE')
  compute(@Param('propertyId') pid: string, @Body() dto: ComputePayrollDto, @CurrentUser() u: AuthUser) {
    return this.pay.compute(pid, dto.month, u);
  }
  @Get('payroll/:id')
  @Allow(PAY_VIEW, 'any')
  @Sensitive()
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.pay.get(id, u);
  }
  @Patch('payroll-lines/:id')
  @Allow(PAY_EDIT, 'any')
  @Perm('PAY.COMPUTE')
  setLine(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PayrollLineDto, @CurrentUser() u: AuthUser) {
    return this.pay.setLine(id, BigInt(dto.bonus), dto.note?.trim() || null, u);
  }
  @Post('payroll/:id/approve')
  @Allow(PAY_APPROVE, 'any')
  @Perm('PAY.APPROVE')
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.pay.approve(id, u);
  }
  @Post('payroll/:id/pay')
  @Allow(PAY_APPROVE, 'any')
  @Perm('PAY.APPROVE')
  payOut(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PayPayrollDto, @CurrentUser() u: AuthUser) {
    return this.pay.pay(id, dto.method, dto.date as IsoDate, u);
  }
  @Post('payroll/:id/cancel')
  @Allow([...PAY_EDIT], 'any')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelPayrollDto, @CurrentUser() u: AuthUser) {
    return this.pay.cancel(id, dto.reason, u);
  }
  @Get('payroll/:id/bank-file')
  @Allow(PAY_APPROVE, 'any')
  @Sensitive()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async bankFile(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const f = await this.pay.bankFile(id, u);
    return new StreamableFile(Buffer.from(f.content, 'utf8'), { disposition: `attachment; filename="${f.filename}"` });
  }

  @Get('me/payslips')
  @Allow(ANYONE, 'any')
  mine(@CurrentUser() u: AuthUser) {
    return this.pay.myPayslips(u);
  }
}
