import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { fmtDate } from '@lc/shared';
import type { Response } from 'express';
import { ExportService } from '../common/export.service';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AccountingService, BOOK_ROLES, JOURNAL_SCREEN_ROWS } from './accounting.service';
import { CreateAccountDto, JournalQuery, LedgerQuery, ManualEntryDto, RangeQuery, ReopenDto, ReverseDto } from './dto';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Sổ kế toán pháp lý (TT99). Quyền chi tiết theo cơ sở kiểm trong service: sổ toàn công ty cần vai trò toàn chuỗi. */
@Controller('accounting')
export class AccountingController {
  constructor(
    private readonly ex: ExportService,
    private readonly acc: AccountingService) {}

  @Allow(BOOK_ROLES, 'any')
  @Get('accounts')
  accounts() {
    return this.acc.accounts();
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('accounts')
  @Perm('GL.COA')
  createAccount(@Body() dto: CreateAccountDto, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, null);
    return this.acc.createAccount(dto, u);
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('entries')
  @Perm('GL.JV')
  create(@Body() dto: ManualEntryDto, @CurrentUser() u: AuthUser) {
    return this.acc.createEntry(dto, u);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('entries/:id')
  async entry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const e = await this.acc.entry(id);
    this.acc.assertScope(u, e.propertyId);
    return e;
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('entries/:id/reverse')
  @Perm('GL.REVERSE')
  reverse(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReverseDto, @CurrentUser() u: AuthUser) {
    return this.acc.reverse(id, dto.postingDate, dto.reason, u);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('journal')
  async journal(@Query() q: JournalQuery, @CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) {
    this.acc.assertScope(u, q.propertyId);
    // Màn hình nhận tối đa 2.000 chứng từ đầu; tổng số chứng từ của kỳ đi kèm ở tiêu đề để màn hình báo khi còn thiếu.
    const [list, total] = await Promise.all([this.acc.journal(q.from, q.to, q.propertyId, q.type), this.acc.journalCount(q.from, q.to, q.propertyId, q.type)]);
    res.setHeader('X-Total-Count', String(total));
    return list;
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('journal/count')
  async journalCount(@Query() q: JournalQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return { total: await this.acc.journalCount(q.from, q.to, q.propertyId, q.type), screen: JOURNAL_SCREEN_ROWS };
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('journal.csv')
  async journalCsv(@Query() q: JournalQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    this.acc.assertScope(u, q.propertyId);
    const list = await this.acc.journal(q.from, q.to, q.propertyId, q.type, { all: true });
    const rows: unknown[][] = [['Ngày ghi sổ', 'Số chứng từ', 'Ngày chứng từ', 'Diễn giải', 'Tài khoản', 'Tên tài khoản', 'Nợ', 'Có', 'Cơ sở']];
    for (const e of list) for (const l of e.lines) rows.push([e.postingDate.toISOString().slice(0, 10), e.voucherNo, e.docDate.toISOString().slice(0, 10), l.description ?? e.description, l.accountCode, l.account.name, l.debit, l.credit, l.propertyId ?? '']);
    return this.ex.send(res, u, q.format, { module: 'SO_NHAT_KY_CHUNG', propertyId: q.propertyId, title: 'Sổ nhật ký chung', subtitle: `Từ ${fmtDate(q.from)} đến ${fmtDate(q.to)}`, date: q.to, grid: rows, csvName: `SO_NHAT_KY_CHUNG_${q.from}_${q.to}.csv` });
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('trial-balance')
  trialBalance(@Query() q: RangeQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.acc.trialBalance(q.from, q.to, q.propertyId);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('trial-balance.csv')
  async trialBalanceCsv(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    this.acc.assertScope(u, q.propertyId);
    const t = await this.acc.trialBalance(q.from, q.to, q.propertyId);
    const rows: unknown[][] = [['Số hiệu TK', 'Tên tài khoản', 'Dư Nợ đầu kỳ', 'Dư Có đầu kỳ', 'Phát sinh Nợ', 'Phát sinh Có', 'Dư Nợ cuối kỳ', 'Dư Có cuối kỳ']];
    for (const l of t.lines) rows.push([l.code, l.name, l.opening.debit, l.opening.credit, l.period.debit, l.period.credit, l.closing.debit, l.closing.credit]);
    rows.push(['Tổng cộng', '', t.totals.opening.debit, t.totals.opening.credit, t.totals.period.debit, t.totals.period.credit, t.totals.closing.debit, t.totals.closing.credit]);
    return this.ex.send(res, u, q.format, { module: 'CAN_DOI_SO_PHAT_SINH', propertyId: q.propertyId, title: 'Bảng cân đối số phát sinh', subtitle: `Từ ${fmtDate(q.from)} đến ${fmtDate(q.to)}`, date: q.to, grid: rows, csvName: `CAN_DOI_SO_PHAT_SINH_${q.from}_${q.to}.csv` });
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('ledger')
  ledger(@Query() q: LedgerQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.acc.ledgerBook(q.account, q.from, q.to, q.propertyId);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('ledger.csv')
  async ledgerCsv(@Query() q: LedgerQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    this.acc.assertScope(u, q.propertyId);
    const b = await this.acc.ledgerBook(q.account, q.from, q.to, q.propertyId, { all: true });
    const rows: unknown[][] = [[`Sổ cái TK ${b.account.code} - ${b.account.name}`], ['Ngày ghi sổ', 'Số chứng từ', 'Diễn giải', 'TK', 'TK đối ứng', 'Nợ', 'Có', 'Số dư'], ['', '', 'Số dư đầu kỳ', '', '', '', '', b.opening]];
    for (const r of b.rows) rows.push([r.date, r.voucherNo, r.description, r.account, r.contra.join(' '), r.debit, r.credit, r.balance]);
    rows.push(['', '', 'Cộng phát sinh', '', '', b.totals.debit, b.totals.credit, ''], ['', '', 'Số dư cuối kỳ', '', '', '', '', b.closing]);
    return this.ex.send(res, u, q.format, { module: `SO_CAI_${q.account}`, propertyId: q.propertyId, title: `Sổ cái tài khoản ${q.account}`, subtitle: `Từ ${fmtDate(q.from)} đến ${fmtDate(q.to)}`, date: q.to, grid: rows, csvName: `SO_CAI_${q.account}_${q.from}_${q.to}.csv` });
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('periods')
  periods() {
    return this.acc.periods();
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('periods/:month/close')
  @HttpCode(200)
  @Perm('GL.PERIOD')
  close(@Param('month') month: string, @CurrentUser() u: AuthUser) {
    if (!MONTH.test(month)) throw new BadRequestException('Tháng dạng YYYY-MM');
    return this.acc.closePeriod(month, u);
  }

  /** Quản trị, hoặc chức danh được cấp quyền mở lại kỳ (vd kế toán trưởng) */
  @Post('periods/:month/reopen')
  @Allow(BOOK_ROLES, 'any')
  @HttpCode(200)
  @Perm('GL.PERIOD.REOPEN')
  reopen(@Param('month') month: string, @Body() dto: ReopenDto, @CurrentUser() u: AuthUser) {
    return this.acc.reopenPeriod(month, dto.reason, u);
  }

  /** Chỉ quản trị viên: ghi sổ cái cho các Night Audit chạy trước khi có sổ */
  @Post('backfill-night-audits')
  @HttpCode(200)
  backfill(@CurrentUser() u: AuthUser) {
    return this.acc.backfillNightAudits(u);
  }
}
