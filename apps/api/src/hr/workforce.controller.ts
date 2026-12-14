import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { LeaveStatus, Role } from '@lc/db';
import type { IsoDate } from '@lc/shared';
import { hasChainPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Sensitive, Perm } from '../auth/decorators';
import { AttendanceCodeDto, AttendanceDto, ClockDto, ImportAttendanceDto, ClockPolicyDto, DecideOtDto, ContractDto, CopyWeekDto, DecideLeaveDto, EndContractDto, LeaveRequestDto, MonthDto, MyLeaveDto, ProfileDto, RosterDto, ShiftDto, UpdateShiftDto } from './dto';
import { HR_EDIT, HR_VIEW, WorkforceService } from './workforce.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const date = (v: string | undefined, n: string) => {
  if (!v || !DATE.test(v)) throw new BadRequestException(`${n} phải có dạng YYYY-MM-DD`);
  return v as IsoDate;
};
/** Mọi nhân viên đăng nhập đều tự chấm công, xem lịch, xin nghỉ của mình */
const ANYONE = Object.values(Role);

@Controller()
export class WorkforceController {
  constructor(private readonly wf: WorkforceService) {}

  // hồ sơ, hợp đồng
  @Get('employees/:id/profile')
  @Allow(HR_VIEW, 'employee')
  @Sensitive()
  profile(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.wf.profile(id, u);
  }
  @Patch('employees/:id/profile')
  @Allow(HR_EDIT, 'employee')
  @Perm('HR.EMPLOYEE')
  updateProfile(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ProfileDto, @CurrentUser() u: AuthUser) {
    return this.wf.updateProfile(id, dto, u);
  }
  @Post('employees/:id/contracts')
  @Allow(HR_EDIT, 'employee')
  @Perm('HR.CONTRACT')
  createContract(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ContractDto, @CurrentUser() u: AuthUser) {
    return this.wf.createContract(id, dto, u);
  }
  @Post('contracts/:id/end')
  @Allow(HR_EDIT, 'any')
  @Perm('HR.CONTRACT')
  endContract(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EndContractDto, @CurrentUser() u: AuthUser) {
    return this.wf.endContract(id, dto.endDate, u);
  }

  // ca, lịch
  @Get('properties/:propertyId/work-shifts')
  @Allow([...HR_VIEW, Role.FRONT_OFFICE, Role.HOUSEKEEPING, Role.FNB, Role.SPA], 'param:propertyId')
  shifts(@Param('propertyId') pid: string) {
    return this.wf.shifts(pid);
  }
  @Post('properties/:propertyId/work-shifts')
  @Allow(HR_EDIT, 'param:propertyId')
  @Perm('HR.ROSTER')
  createShift(@Param('propertyId') pid: string, @Body() dto: ShiftDto, @CurrentUser() u: AuthUser) {
    return this.wf.createShift(pid, dto, u);
  }
  @Patch('work-shifts/:id')
  @Allow(HR_EDIT, 'any')
  @Perm('HR.ROSTER')
  updateShift(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateShiftDto, @CurrentUser() u: AuthUser) {
    return this.wf.updateShift(id, dto, u);
  }
  @Get('properties/:propertyId/roster')
  @Allow(HR_VIEW, 'param:propertyId')
  roster(@Param('propertyId') pid: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.wf.roster(pid, date(from, 'from'), date(to, 'to'));
  }
  @Put('properties/:propertyId/roster')
  @Allow(HR_EDIT, 'param:propertyId')
  @Perm('HR.ROSTER')
  saveRoster(@Param('propertyId') pid: string, @Body() dto: RosterDto, @CurrentUser() u: AuthUser) {
    return this.wf.saveRoster(pid, dto, u);
  }
  @Post('properties/:propertyId/roster/copy-week')
  @Allow(HR_EDIT, 'param:propertyId')
  @Perm('HR.ROSTER')
  copyWeek(@Param('propertyId') pid: string, @Body() dto: CopyWeekDto, @CurrentUser() u: AuthUser) {
    return this.wf.copyWeek(pid, dto, u);
  }

  // chấm công
  @Get('properties/:propertyId/attendance')
  @Allow(HR_VIEW, 'param:propertyId')
  daily(@Param('propertyId') pid: string, @Query('date') d?: string) {
    return this.wf.daily(pid, date(d, 'date'));
  }
  @Put('properties/:propertyId/attendance')
  @Allow(HR_EDIT, 'param:propertyId')
  @Perm('HR.ATTENDANCE')
  setAttendance(@Param('propertyId') pid: string, @Body() dto: AttendanceDto, @CurrentUser() u: AuthUser) {
    return this.wf.setAttendance(pid, dto, u);
  }
  // Phase 29: duyệt tăng ca / làm đêm; điều kiện chấm công
  @Get('properties/:propertyId/overtime-pending')
  @Allow(HR_VIEW, 'param:propertyId')
  pendingOt(@Param('propertyId') pid: string) {
    return this.wf.pendingOt(pid);
  }
  @Post('attendance/:id/decide-ot')
  @Allow([Role.MANAGER], 'any')
  @HttpCode(200)
  decideOt(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideOtDto, @CurrentUser() u: AuthUser) {
    return this.wf.decideOt(id, dto, u);
  }
  @Get('properties/:propertyId/clock-policy')
  @Allow(HR_VIEW, 'param:propertyId')
  clockPolicy(@Param('propertyId') pid: string) {
    return this.wf.clockPolicy(pid);
  }
  /** Phase 70: màn hình mã điểm chấm công đặt tại cơ sở (đăng nhập bằng tài khoản quản lý) */
  @Get('properties/:propertyId/clock-checkpoint')
  @Allow([Role.MANAGER, Role.HR], 'param:propertyId')
  @Perm('HR.ATTENDANCE')
  clockCheckpoint(@Param('propertyId') pid: string) {
    return this.wf.clockCheckpoint(pid);
  }
  @Put('properties/:propertyId/clock-policy')
  @Allow([Role.MANAGER], 'param:propertyId')
  setClockPolicy(@Param('propertyId') pid: string, @Body() dto: ClockPolicyDto, @CurrentUser() u: AuthUser) {
    return this.wf.setClockPolicy(pid, dto, u);
  }
  @Get('properties/:propertyId/timesheet')
  @Allow(HR_VIEW, 'param:propertyId')
  timesheet(@Param('propertyId') pid: string, @Query('month') m?: string) {
    if (!m || !MONTH.test(m)) throw new BadRequestException('month phải có dạng YYYY-MM');
    return this.wf.timesheet(pid, m);
  }
  @Post('properties/:propertyId/timesheet/lock')
  @Allow(HR_EDIT, 'param:propertyId')
  @Perm('HR.TIMESHEET')
  lock(@Param('propertyId') pid: string, @Body() dto: MonthDto, @CurrentUser() u: AuthUser) {
    return this.wf.lock(pid, dto.month, u, true);
  }
  @Post('properties/:propertyId/timesheet/unlock')
  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('HR.TIMESHEET.UNLOCK')
  unlock(@Param('propertyId') pid: string, @Body() dto: MonthDto, @CurrentUser() u: AuthUser) {
    return this.wf.lock(pid, dto.month, u, false);
  }

  // 15/12/2026: ký hiệu chấm công, bảng chấm công ký hiệu, nhập bảng chấm công từ Excel
  @Get('attendance-codes')
  @Allow(ANYONE, 'any')
  attendanceCodes(@Query('all') all?: string) {
    return this.wf.attendanceCodes(all === '1');
  }
  @Put('attendance-codes/:code')
  @Allow(HR_EDIT, 'any')
  @Perm('HR.EMPLOYEE')
  saveAttendanceCode(@Param('code') code: string, @Body() dto: AttendanceCodeDto, @CurrentUser() u: AuthUser) {
    return this.wf.saveAttendanceCode(decodeURIComponent(code).toUpperCase(), dto, u);
  }
  @Get('properties/:propertyId/attendance-grid')
  @Allow(HR_VIEW, 'param:propertyId')
  grid(@Param('propertyId') pid: string, @Query('from') f?: string, @Query('to') t?: string) {
    return this.wf.attendanceGrid({ propertyId: pid }, date(f, 'from'), date(t, 'to'));
  }
  /** Văn phòng điều hành: bảng chấm công ký hiệu của nhân sự khối văn phòng (nhân sự toàn chuỗi) */
  @Get('hq/attendance-grid')
  @Allow(HR_VIEW, 'any')
  hqGrid(@Query('from') f: string | undefined, @Query('to') t: string | undefined, @CurrentUser() u: AuthUser) {
    if (!hasChainPerm(u, 'HR.EMPLOYEE')) throw new ForbiddenException('Văn phòng điều hành chỉ nhân sự toàn chuỗi xem được');
    return this.wf.attendanceGrid({ hq: true }, date(f, 'from'), date(t, 'to'));
  }
  @Post('attendance/import')
  @Allow(HR_EDIT, 'any')
  @Perm('HR.ATTENDANCE')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  importAttendance(@UploadedFile() file: Express.Multer.File | undefined, @Body() dto: ImportAttendanceDto, @CurrentUser() u: AuthUser) {
    if (!file?.buffer?.length) throw new BadRequestException('Chưa chọn file chấm công');
    if (!/\.xlsx$/i.test(file.originalname)) throw new BadRequestException('Chỉ nhận file Excel .xlsx');
    return this.wf.importAttendance(Buffer.from(file.originalname, 'latin1').toString('utf8'), file.buffer, dto.dryRun !== 'false', u);
  }

  // nghỉ phép
  @Get('leave-types')
  @Allow(ANYONE, 'any')
  leaveTypes() {
    return this.wf.leaveTypes();
  }
  @Get('properties/:propertyId/leave-requests')
  @Allow(HR_VIEW, 'param:propertyId')
  leaves(@Param('propertyId') pid: string, @Query('status') status?: string) {
    return this.wf.leaveRequests(pid, Object.values(LeaveStatus).includes(status as LeaveStatus) ? (status as LeaveStatus) : undefined);
  }
  @Post('leave-requests')
  @Allow(HR_EDIT, 'any')
  requestLeave(@Body() dto: LeaveRequestDto, @CurrentUser() u: AuthUser) {
    return this.wf.requestLeave(dto, u);
  }
  @Post('leave-requests/:id/decide')
  @Allow(HR_EDIT, 'any')
  @Perm('HR.LEAVE.APPROVE')
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideLeaveDto, @CurrentUser() u: AuthUser) {
    return this.wf.decideLeave(id, dto.decision, dto.note, u);
  }
  @Post('leave-requests/:id/cancel')
  @Allow(ANYONE, 'any')
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.wf.cancelLeave(id, u);
  }
  @Get('employees/:id/leave-balance')
  @Allow(HR_VIEW, 'employee')
  balance(@Param('id', ParseUUIDPipe) id: string, @Query('year') year?: string) {
    return this.wf.annualBalance(id, Number(year) || new Date().getUTCFullYear());
  }

  // tự phục vụ
  @Get('me/work')
  @Allow(ANYONE, 'any')
  me(@CurrentUser() u: AuthUser) {
    return this.wf.me(u);
  }
  @Post('me/clock')
  @Allow(ANYONE, 'any')
  clock(@Body() dto: ClockDto, @CurrentUser() u: AuthUser, @Req() req: Request) {
    return this.wf.clock(u, dto.action, new Date(), { ip: req.ip, lat: dto.lat, lng: dto.lng, propertyId: dto.propertyId, accuracy: dto.accuracy, mocked: dto.mocked, bssid: dto.bssid, checkpoint: dto.checkpoint });
  }
  @Post('me/leave-requests')
  @Allow(ANYONE, 'any')
  async myLeave(@Body() dto: MyLeaveDto, @CurrentUser() u: AuthUser) {
    return this.wf.requestLeave({ ...dto, employeeId: await this.wf.myEmployeeId(u) }, u, true);
  }
}
