import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { fmtDate } from '@lc/shared';
import type { Response } from 'express';
import { ExportService } from '../common/export.service';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AccountingService, BOOK_ROLES } from './accounting.service';
import { AsOfQuery, RangeQuery, ReopenDto } from './dto';
import { StatementsService } from './statements.service';

const PERIOD = /^\d{4}-((0[1-9]|1[0-2])|Q[1-4])$/;
const ROW_NAMES: [string, string][] = [
  ['22', 'Thuế GTGT còn được khấu trừ kỳ trước chuyển sang'],
  ['23', 'Giá trị hàng hoá, dịch vụ mua vào'],
  ['24', 'Thuế GTGT của hàng hoá, dịch vụ mua vào'],
  ['25', 'Thuế GTGT được khấu trừ kỳ này'],
  ['26', 'Hàng hoá, dịch vụ bán ra không chịu thuế GTGT'],
  ['27', 'Hàng hoá, dịch vụ bán ra chịu thuế GTGT ([27]=[29]+[30]+[32]+[32a])'],
  ['28', 'Thuế GTGT của hàng hoá, dịch vụ bán ra ([28]=[31]+[33])'],
  ['29', 'Bán ra chịu thuế suất 0%'],
  ['30', 'Bán ra chịu thuế suất 5%: giá trị'],
  ['31', 'Bán ra chịu thuế suất 5%: thuế'],
  ['32', 'Bán ra chịu thuế suất 10% (gồm 8% được giảm): giá trị'],
  ['33', 'Bán ra chịu thuế suất 10% (gồm 8% được giảm): thuế'],
  ['32a', 'Hàng hoá, dịch vụ bán ra không phải kê khai, tính nộp thuế GTGT'],
  ['34', 'Tổng doanh thu hàng hoá, dịch vụ bán ra ([34]=[26]+[27])'],
  ['35', 'Tổng thuế GTGT của hàng hoá, dịch vụ bán ra ([35]=[28])'],
  ['36', 'Thuế GTGT phát sinh trong kỳ ([36]=[35]-[25])'],
  ['37', 'Điều chỉnh giảm thuế GTGT còn được khấu trừ của các kỳ trước'],
  ['38', 'Điều chỉnh tăng thuế GTGT còn được khấu trừ của các kỳ trước'],
  ['39a', 'Thuế GTGT nhận bàn giao được khấu trừ'],
  ['40a', 'Thuế GTGT phải nộp của hoạt động SXKD trong kỳ'],
  ['40b', 'Thuế GTGT mua vào của dự án đầu tư được bù trừ'],
  ['40', 'Thuế GTGT còn phải nộp trong kỳ ([40]=[40a]-[40b])'],
  ['41', 'Thuế GTGT chưa khấu trừ hết kỳ này'],
  ['42', 'Thuế GTGT đề nghị hoàn'],
  ['43', 'Thuế GTGT còn được khấu trừ chuyển kỳ sau ([43]=[41]-[42])'],
];

/** Báo cáo tài chính (B01-DN, B02-DN) và tờ khai thuế GTGT 01/GTGT. */
@Controller('accounting')
export class StatementsController {
  constructor(
    private readonly ex: ExportService,
    private readonly st: StatementsService,
    private readonly acc: AccountingService,
  ) {}

  @Allow(BOOK_ROLES, 'any')
  @Get('statements/b01')
  b01(@Query() q: AsOfQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.st.b01(q.asOf, q.propertyId);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('statements/b01.csv')
  async b01Csv(@Query() q: AsOfQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    this.acc.assertScope(u, q.propertyId);
    const b = await this.st.b01(q.asOf, q.propertyId);
    const rows: unknown[][] = [['BÁO CÁO TÌNH HÌNH TÀI CHÍNH (Mẫu số B01-DN, Thông tư 99/2025/TT-BTC)'], [`Tại ngày ${q.asOf}${q.propertyId ? ` - ${q.propertyId} (báo cáo nội bộ)` : ''}`], ['Đơn vị tính: đồng'], ['Chỉ tiêu', 'Mã số', 'Số cuối kỳ', 'Số đầu năm']];
    for (const l of b.lines) rows.push([l.name, l.code, l.value, l.opening]);
    return this.ex.send(res, u, q.format, { module: 'B01_DN', propertyId: q.propertyId, title: 'Báo cáo tình hình tài chính (B01-DN)', date: q.asOf, grid: rows, csvName: `B01-DN_${q.asOf}.csv` });
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('statements/b02')
  b02(@Query() q: RangeQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.st.b02(q.from, q.to, q.propertyId);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('statements/b02.csv')
  async b02Csv(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    this.acc.assertScope(u, q.propertyId);
    const b = await this.st.b02(q.from, q.to, q.propertyId);
    const rows: unknown[][] = [['BÁO CÁO KẾT QUẢ HOẠT ĐỘNG KINH DOANH (Mẫu số B02-DN, Thông tư 99/2025/TT-BTC)'], [`Từ ${q.from} đến ${q.to}${q.propertyId ? ` - ${q.propertyId} (báo cáo nội bộ)` : ''}`], ['Đơn vị tính: đồng'], ['Chỉ tiêu', 'Mã số', 'Kỳ này', 'Cùng kỳ năm trước']];
    for (const l of b.lines) rows.push([l.name, l.code, l.value, l.prior]);
    return this.ex.send(res, u, q.format, { module: 'B02_DN', propertyId: q.propertyId, title: 'Báo cáo kết quả hoạt động kinh doanh (B02-DN)', date: q.to, grid: rows, csvName: `B02-DN_${q.from}_${q.to}.csv` });
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('vat-returns')
  vatReturns() {
    return this.st.vatReturns();
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('vat-returns/:period')
  vat(@Param('period') period: string, @CurrentUser() u: AuthUser) {
    if (!PERIOD.test(period)) throw new BadRequestException('Kỳ dạng YYYY-MM hoặc YYYY-Qn');
    this.acc.assertScope(u, null);
    return this.st.vatPreview(period);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('vat-returns/:period/csv')
  async vatCsv(@Param('period') period: string, @Query('format') format: string | undefined, @CurrentUser() u: AuthUser, @Res() res: Response) {
    if (!PERIOD.test(period)) throw new BadRequestException('Kỳ dạng YYYY-MM hoặc YYYY-Qn');
    this.acc.assertScope(u, null);
    const p = await this.st.vatPreview(period);
    const rows: unknown[][] = [['TỜ KHAI THUẾ GIÁ TRỊ GIA TĂNG (Mẫu số 01/GTGT) - số liệu tham khảo để nhập phần mềm khai thuế'], [`Kỳ ${period} (${p.from} - ${p.to})`], ['Chỉ tiêu', 'Mã', 'Số tiền']];
    for (const [k, name] of ROW_NAMES) rows.push([name, `[${k}]`, p.rows[k] ?? 0n]);
    if (p.reducedRateAppendix.length) {
      rows.push([], ['PHỤ LỤC GIẢM THUẾ GTGT (thuế suất 8%)'], ['Giá trị chưa thuế', 'Thuế suất', 'Thuế GTGT', 'Số thuế được giảm (2%)']);
      for (const r of p.reducedRateAppendix) rows.push([r.value, `${r.rate / 100}%`, r.tax, r.reduction]);
    }
    return this.ex.send(res, u, format, { module: `TO_KHAI_01GTGT_${period}`, title: 'Tờ khai thuế GTGT (01/GTGT)', date: p.to, grid: rows, csvName: `01GTGT_${period}.csv` });
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('vat-returns/:period/file')
  @HttpCode(200)
  @Perm('TAX.VAT')
  file(@Param('period') period: string, @CurrentUser() u: AuthUser) {
    if (!PERIOD.test(period)) throw new BadRequestException('Kỳ dạng YYYY-MM hoặc YYYY-Qn');
    return this.st.fileVat(period, u);
  }

  /** Chỉ quản trị viên */
  @Post('vat-returns/:period/revoke')
  @HttpCode(200)
  @Perm('TAX.VAT')
  revoke(@Param('period') period: string, @Body() dto: ReopenDto, @CurrentUser() u: AuthUser) {
    if (!PERIOD.test(period)) throw new BadRequestException('Kỳ dạng YYYY-MM hoặc YYYY-Qn');
    return this.st.revokeVat(period, dto.reason, u);
  }
}
