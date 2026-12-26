import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ArInvoiceStatus, PaymentMethod, ReservationStatus, Role, RoomNightKind } from '@lc/db';
import { addDays, fromDbDate, NON_REVENUE_DEPARTMENTS, toDbDate, type IsoDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import type { ReportColumn, TableData } from '../common/xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { controlOverrides, controlVoids, rateHistory } from './control-reports';
import { rateSuggestions, revenuePace } from './rms';
import { voucherLiability } from './liability-reports';
import { rateExceptions, taxSummary } from './leakage-reports';
import { chainPnl, laborAllocation, cpor, foodCostVariance, linenVariance, ownerSettlementSummary, spaCommission, stockExpiry } from './erp-reports';
import { OwnersService } from '../owners/owners.service';
import { SELLABLE_ROOM, SOLD_NIGHT } from '../common/sellable';

type Param = 'property' | 'date' | 'range' | 'asOf';
export interface ReportQuery { propertyId?: string; date?: string; from?: string; to?: string; asOf?: string }
interface Ctx { pid: string | null; date: IsoDate; from: IsoDate; to: IsoDate; today?: IsoDate }
interface ReportDef {
  key: string;
  group: string;
  title: string;
  description: string;
  roles: Role[];
  params: Param[];
  /** true: cần chọn cơ sở; false: báo cáo toàn công ty (lọc cơ sở tuỳ chọn) */
  needsProperty: boolean;
  /** Báo cáo nhìn về phía trước: kỳ mặc định từ ngày kinh doanh đến 30 ngày sau */
  forward?: boolean;
  /** Báo cáo kiểm soát: kỳ mặc định là ngày kinh doanh hiện tại (sửa / huỷ trong ngày) */
  today?: boolean;
  run: (c: Ctx) => Promise<Omit<TableData, 'title'>>;
}

const FRONT: Role[] = [Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT];
const FIN: Role[] = [Role.ACCOUNTANT, Role.MANAGER];
const CASH: Role[] = [Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER];
const MGMT: Role[] = [Role.MANAGER, Role.ACCOUNTANT, Role.SALES];
const SALES: Role[] = [Role.SALES, Role.MANAGER, Role.ACCOUNTANT, Role.FRONT_OFFICE];
const LIVE: ReservationStatus[] = [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT, ReservationStatus.TENTATIVE];
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
const div = (a: bigint, b: number) => (b > 0 ? a / BigInt(b) : 0n);
const STATUS_VI: Record<string, string> = { WAITLIST: 'Chờ', TENTATIVE: 'Chờ xác nhận', CONFIRMED: 'Đã xác nhận', CHECKED_IN: 'Đang ở', CHECKED_OUT: 'Đã trả phòng', CANCELLED: 'Đã huỷ', NO_SHOW: 'Không đến' };
const METHOD_VI: Record<string, string> = { CASH: 'Tiền mặt', BANK_TRANSFER: 'Chuyển khoản', CARD: 'Thẻ', VIETQR: 'VietQR', EWALLET: 'Ví điện tử', CITY_LEDGER: 'Công nợ đối tác', GIFT_VOUCHER: 'Phiếu quà tặng', LOYALTY: 'Điểm thưởng' };
const dmy = (s: string) => s.slice(0, 10).split('-').reverse().join('/');
const sum = <T>(xs: T[], f: (x: T) => bigint) => xs.reduce((a, x) => a + f(x), 0n);

/**
 * Trang Báo cáo chung (theo Smile: thư viện báo cáo theo nhóm, phân quyền từng báo cáo, in và xuất Excel).
 * Mỗi báo cáo trả về bảng cột + dòng + dòng tổng; web hiển thị, in ra PDF, API xuất .xlsx.
 */
@Injectable()
export class ReportsService {
  private readonly defs: ReportDef[];
  constructor(private readonly prisma: PrismaService, private readonly owners: OwnersService) {
    this.defs = [
      { key: 'flash', group: 'Quản lý', title: 'Báo cáo nhanh của quản lý', description: 'Mỗi cơ sở trong ngày: phòng bán, công suất, giá trung bình (ADR), RevPAR, doanh thu, khách đến/đi; kèm luỹ kế tháng.', roles: MGMT, params: ['property', 'date'], needsProperty: false, run: (c) => this.flash(c) },
      { key: 'forecast', group: 'Quản lý', title: 'Dự báo công suất', description: 'Theo từng ngày sắp tới: phòng đã bán, công suất, khách đến/đi, doanh thu phòng đã có trên sổ.', roles: [...MGMT, Role.FRONT_OFFICE], params: ['property', 'range'], needsProperty: true, forward: true, run: (c) => this.forecast(c) },
      { key: 'production', group: 'Kinh doanh', title: 'Sản lượng theo nguồn khách', description: 'Đêm phòng, doanh thu phòng và giá trung bình theo nguồn/kênh và phân khúc, tính theo các đêm trong kỳ.', roles: SALES, params: ['property', 'range'], needsProperty: true, run: (c) => this.production(c, 'source') },
      { key: 'room-type-production', group: 'Kinh doanh', title: 'Sản lượng theo hạng phòng', description: 'Đêm phòng, công suất, doanh thu phòng và giá trung bình theo hạng phòng trong kỳ.', roles: SALES, params: ['property', 'range'], needsProperty: true, run: (c) => this.production(c, 'roomType') },
      { key: 'nationality', group: 'Kinh doanh', title: 'Khách theo quốc tịch', description: 'Số đặt phòng, số khách và đêm phòng theo quốc tịch khách chính, theo ngày đến trong kỳ.', roles: SALES, params: ['property', 'range'], needsProperty: true, run: (c) => this.nationality(c) },
      { key: 'arrivals', group: 'Lễ tân', title: 'Khách đến trong ngày', description: 'Đặt phòng có ngày đến là ngày chọn (kể cả đã nhận phòng, không đến).', roles: FRONT, params: ['property', 'date'], needsProperty: true, run: (c) => this.movement(c, 'arrivals') },
      { key: 'departures', group: 'Lễ tân', title: 'Khách đi trong ngày', description: 'Đặt phòng có ngày đi là ngày chọn, kèm số dư folio.', roles: FRONT, params: ['property', 'date'], needsProperty: true, run: (c) => this.movement(c, 'departures') },
      { key: 'in-house', group: 'Lễ tân', title: 'Khách đang ở', description: 'Tất cả đặt phòng đang ở, kèm số dư folio.', roles: FRONT, params: ['property'], needsProperty: true, run: (c) => this.movement(c, 'in-house') },
      { key: 'deposits', group: 'Số dư', title: 'Tiền cọc đang giữ', description: 'Đặt phòng chưa đến (và đã huỷ, không đến) đang có tiền cọc trên folio: số đã thu, đã phát sinh, còn giữ.', roles: FRONT, params: ['property'], needsProperty: true, run: (c) => this.deposits(c) },
      { key: 'departed-open', group: 'Số dư', title: 'Khách đã đi còn số dư', description: 'Đặt phòng đã trả phòng nhưng folio chưa về 0 (còn nợ hoặc còn thừa tiền phải hoàn).', roles: FRONT, params: ['property'], needsProperty: true, run: (c) => this.departedOpen(c) },
      { key: 'guest-ledger', group: 'Số dư', title: 'Cân đối sổ khách theo ngày', description: 'Mỗi ngày kinh doanh: số dư đầu, phát sinh, đã thu, số dư cuối của toàn bộ folio tại cơ sở. Số dư cuối âm là tiền khách trả trước.', roles: FIN, params: ['property', 'range'], needsProperty: true, run: (c) => this.guestLedger(c) },
      { key: 'no-show-cancel', group: 'Lễ tân', title: 'Không đến và huỷ', description: 'Đặt phòng huỷ hoặc không đến có ngày đến trong kỳ, kèm lý do.', roles: [...FRONT, Role.SALES], params: ['property', 'range'], needsProperty: true, run: (c) => this.noShowCancel(c) },
      { key: 'no-show-fees', group: 'Lễ tân', title: 'Không đến: phí đã thu và chưa thu', description: 'Đặt phòng không đến có ngày đến trong kỳ: ai đánh, đánh từng đặt phòng hay khi chốt ngày, tiền cọc đang giữ, phí không đến đã ghi. Xem mỗi sáng để quyết có thu phí các đặt phòng chốt ngày không thu (không có cọc).', roles: FRONT, params: ['property', 'range'], needsProperty: true, run: (c) => this.noShowFees(c) },
      { key: 'daily-revenue', group: 'Doanh thu', title: 'Doanh thu theo ngày và bộ phận', description: 'Phát sinh trên folio theo ngày kinh doanh: doanh thu thuần, phí phục vụ, thuế TTĐB, phí thu hộ, VAT.', roles: FIN, params: ['property', 'range'], needsProperty: true, run: (c) => this.revenue(c) },
      { key: 'payments', group: 'Thu ngân', title: 'Thu tiền theo hình thức và người thu', description: 'Tổng thu (và hoàn) theo ngày, hình thức thanh toán, người thu.', roles: CASH, params: ['property', 'range'], needsProperty: true, run: (c) => this.payments(c) },
      { key: 'cash-outside-shift', group: 'Thu ngân', title: 'Tiền mặt thu ngoài ca', description: 'Khoản tiền mặt thu hoặc hoàn khi người thu chưa mở ca thu ngân tại cơ sở, theo ngày kinh doanh. Các khoản này không nằm trong số đếm tiền cuối ca nào nên cần người xem lại.', roles: CASH, params: ['property', 'range'], needsProperty: true, run: (c) => this.cashOutsideShift(c) },
      { key: 'ar-aging', group: 'Công nợ', title: 'Tuổi nợ phải thu theo đối tác', description: 'Hoá đơn công nợ còn mở theo số ngày quá hạn.', roles: FIN, params: ['property', 'asOf'], needsProperty: false, run: (c) => this.aging(c) },
      { key: 'ar-invoices', group: 'Công nợ', title: 'Hoá đơn công nợ trong kỳ', description: 'Các lần chuyển công nợ sang đối tác, đã thu, còn lại.', roles: [...FIN, Role.SALES], params: ['property', 'range'], needsProperty: false, run: (c) => this.arInvoices(c) },
      { key: 'rate-history', group: 'Giá phòng', title: 'Lịch sử thay đổi giá', description: 'Ai đổi giá theo ngày, giới hạn bán, bảng giá, giá cơ bản hạng phòng; giá trước và sau, theo thời điểm thao tác.', roles: [Role.MANAGER, Role.SALES, Role.ACCOUNTANT], params: ['property', 'range'], needsProperty: true, run: (c) => rateHistory(this.prisma, c.pid!, c.from, c.to) },
      { key: 'rate-suggestions', group: 'Giá phòng', title: 'Gợi ý giá phòng', description: 'Theo từng ngày và hạng phòng: công suất đã bán, đặt mới 7 ngày qua, ADR, giá hiện tại và giá gợi ý tăng/giảm kèm lý do. Chỉ gợi ý, áp giá ở Lịch giá.', roles: [Role.MANAGER, Role.SALES], params: ['property', 'range'], needsProperty: true, forward: true, run: (c) => rateSuggestions(this.prisma as never, c.pid!, c.from, c.to, c.today ?? c.date) },
      { key: 'revenue-pace', group: 'Giá phòng', title: 'Hiệu quả doanh thu phòng so cùng kỳ', description: 'Công suất, ADR, RevPAR từng ngày so với cùng thứ năm trước; ngày đã qua là thực tế, ngày tới là số trên sổ.', roles: MGMT, params: ['property', 'range'], needsProperty: true, run: (c) => revenuePace(this.prisma as never, c.pid!, c.from, c.to, c.today ?? c.date) },
      { key: 'control-voids', group: 'Kiểm soát', title: 'Sửa, huỷ và hoàn tiền', description: 'Huỷ đặt phòng, mở lại trả phòng, giảm trừ và điều chỉnh folio, huỷ phiếu thu, hoàn tiền, chuyển folio, huỷ món, huỷ hoặc mở lại bill; kèm người làm và lý do. Mặc định là ngày kinh doanh hiện tại.', roles: FIN, params: ['property', 'range'], needsProperty: true, today: true, run: (c) => controlVoids(this.prisma, c.pid!, c.from, c.to) },
      { key: 'rate-exceptions', group: 'Kiểm soát', title: 'Ngoại lệ giá và số khách', description: 'Giá phòng dưới giá sàn hoặc dưới giá công bố (giá nhập tay), khách đang ở vượt số người tối đa mà chưa phụ thu, đặt phòng Nội bộ / Khách mời kèm người duyệt và lý do. Mặc định là ngày kinh doanh hiện tại.', roles: [...FIN, Role.SALES], params: ['property', 'range'], needsProperty: true, today: true, run: (c) => rateExceptions(this.prisma, c.pid!, c.from, c.to) },
      { key: 'voucher-liability', group: 'Số dư', title: 'Nợ phiếu quà tặng chưa dùng', description: 'Phiếu quà tặng còn số dư tại ngày chọn (doanh thu chưa thực hiện, TK 3387), phiếu hết hạn còn dư tách riêng, đối chiếu số dư TK 3387 trên sổ cái. Phiếu dùng được ở mọi cơ sở nên mặc định xem toàn công ty.', roles: FIN, params: ['property', 'asOf'], needsProperty: false, run: (c) => voucherLiability(this.prisma, c.pid, c.date) },
      { key: 'tax-summary', group: 'Doanh thu', title: 'Tổng hợp doanh thu theo thuế suất', description: 'Mỗi ngày: doanh thu thuần, phí phục vụ, thuế TTĐB, phí thu hộ, VAT theo từng thuế suất (0%, 8%, 10%), tiền cọc nhận trong ngày tách riêng. Dùng đối chiếu với phần mềm kế toán.', roles: FIN, params: ['property', 'range'], needsProperty: true, run: (c) => taxSummary(this.prisma, c.pid!, c.from, c.to) },
      { key: 'cpor', group: 'Kho', title: 'Chi phí vật tư mỗi phòng có khách (CPOR)', description: 'Vật tư xuất dùng (nước uống, đồ dùng phòng, hoá chất) chia cho số đêm phòng có khách, so với định mức từng mặt hàng; mặt hàng vượt định mức xếp lên đầu.', roles: [...FIN, Role.STOREKEEPER, Role.HOUSEKEEPING], params: ['property', 'range'], needsProperty: true, run: (c) => cpor(this.prisma, c.pid!, c.from, c.to) },
      { key: 'linen-variance', group: 'Kho', title: 'Giao nhận đồ vải với xưởng giặt', description: 'Từng phiếu gửi giặt: số gửi, nhận sạch, hỏng, thiếu và ghi chú khi nhận; phiếu còn chờ nhận về.', roles: [...FIN, Role.HOUSEKEEPING], params: ['property', 'range'], needsProperty: true, run: (c) => linenVariance(this.prisma, c.pid!, c.from, c.to) },
      { key: 'spa-commission', group: 'Spa', title: 'Hoa hồng kỹ thuật viên spa', description: 'Hoa hồng theo tỷ lệ của từng kỹ thuật viên, chỉ tính khi lịch đã hoàn tất và đã thu đủ tiền (thu tại spa) hoặc đã ghi vào phòng khách đang ở. Lịch chưa thu đủ hiện ở cột Chờ thu.', roles: FIN, params: ['property', 'range'], needsProperty: true, run: (c) => spaCommission(this.prisma, c.pid!, c.from, c.to) },
      { key: 'stock-expiry', group: 'Kho', title: 'Hàng sắp hết hạn, đã hết hạn', description: 'Lô hàng có hạn dùng hết hạn trong 15 ngày tới (đổi bằng STOCK_EXPIRY_ALERT_DAYS) và lô đã hết hạn còn tồn. Xuất kho tự lấy lô hết hạn sớm nhất trước (FEFO), không cho xuất hàng đã hết hạn.', roles: [...FIN, Role.STOREKEEPER, Role.FNB], params: ['property', 'asOf'], needsProperty: true, run: (c) => stockExpiry(this.prisma, c.pid!, c.date) },
      { key: 'food-cost-variance', group: 'Kho', title: 'Giá vốn F&B: định mức so với thực xuất', description: 'Nguyên liệu theo định mức món (món đã thanh toán × định mức) so với số thực xuất kho cho nhà hàng, bar trong kỳ; chênh lệch dương là hao hụt, huỷ không ghi hoặc định mức sai.', roles: [...FIN, Role.STOREKEEPER, Role.FNB], params: ['property', 'range'], needsProperty: true, run: (c) => foodCostVariance(this.prisma, c.pid!, c.from, c.to) },
      { key: 'owner-settlement', group: 'Kế toán', title: 'Quyết toán chủ sở hữu (chia doanh thu)', description: 'Theo tháng của ngày bắt đầu: doanh thu phòng thuần của phòng thuộc từng hợp đồng chủ sở hữu trừ hoa hồng, vật tư phân bổ, phí quản lý, quỹ FF&E, phí dọn khi chủ tự ở. Chỉ số tổng hợp, không có dữ liệu khách.', roles: FIN, params: ['property', 'range'], needsProperty: true, run: (c) => ownerSettlementSummary(this.prisma, c.pid!, c.from, (id, m) => this.owners.compute(id, m)) },
      { key: 'chain-pnl', group: 'Kế toán', title: 'Lãi lỗ toàn chuỗi theo cơ sở (GOP trước và sau phân bổ)', description: 'Từ sổ cái: doanh thu, chi phí trực tiếp, chi phí cố định và GOP của từng cơ sở trước phân bổ; cột phân bổ chi phí chung công ty (theo quy tắc phân bổ) và lợi nhuận sau phân bổ đặt cạnh nhau; phân bổ nội bộ giữa các cơ sở bị loại trừ khi cộng toàn chuỗi.', roles: FIN, params: ['range'], needsProperty: false, run: (c) => chainPnl(this.prisma, c.from, c.to) },
      { key: 'labor-allocation', group: 'Nhân sự', title: 'Chi phí nhân công theo cơ sở làm thực tế', description: 'Bảng lương đã duyệt chia theo giờ làm tại từng cơ sở: nhân viên điều động sang cơ sở khác thì chi phí chuyển về nơi làm thực tế.', roles: [...FIN, Role.HR], params: ['range'], needsProperty: false, run: (c) => laborAllocation(this.prisma, c.from, c.to) },
      { key: 'control-overrides', group: 'Kiểm soát', title: 'Ghi đè giá và giảm giá', description: 'Đổi giá phòng của đặt phòng (giá trước, giá sau, % thay đổi, lý do) và giảm giá bill nhà hàng. Mặc định là ngày kinh doanh hiện tại.', roles: [...FIN, Role.SALES], params: ['property', 'range'], needsProperty: true, today: true, run: (c) => controlOverrides(this.prisma, c.pid!, c.from, c.to) },
    ];
  }

  catalog(u: AuthUser) {
    return this.defs.filter((d) => can(u, d.roles, null)).map(({ run: _run, ...d }) => d);
  }

  async run(key: string, q: ReportQuery, u: AuthUser): Promise<TableData & { key: string; params: Ctx }> {
    const d = this.defs.find((x) => x.key === key);
    if (!d) throw new NotFoundException('Không có báo cáo này');
    const pid = q.propertyId || null;
    if (d.needsProperty && !pid) throw new BadRequestException('Chọn cơ sở');
    if (!can(u, d.roles, pid)) throw new ForbiddenException(`Bạn không có quyền xem báo cáo "${d.title}"${pid ? ` tại ${pid}` : ''}`);
    const prop = pid ? await this.prisma.property.findUnique({ where: { id: pid } }) : null;
    if (pid && !prop) throw new BadRequestException('Không có cơ sở này');
    const today = (prop ? fromDbDate(prop.businessDate) : new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)) as IsoDate;
    const ok = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? (s as IsoDate) : undefined);
    const c: Ctx = d.forward
      ? { pid, date: today, from: ok(q.from) ?? today, to: ok(q.to) ?? addDays(ok(q.from) ?? today, 30) }
      : { pid, date: ok(q.date) ?? ok(q.asOf) ?? today, from: ok(q.from) ?? (d.today ? today : ((today.slice(0, 8) + '01') as IsoDate)), to: ok(q.to) ?? today };
    if (c.from > c.to) throw new BadRequestException('Từ ngày phải trước đến ngày');
    if (d.params.includes('range') && Date.parse(c.to) - Date.parse(c.from) > 366 * 864e5) throw new BadRequestException('Kỳ báo cáo tối đa 1 năm');
    const out = await d.run({ ...c, today });
    const where = prop ? prop.name : 'Toàn công ty';
    const when = d.params.includes('range') ? `từ ${dmy(c.from)} đến ${dmy(c.to)}` : d.params.includes('date') ? `ngày ${dmy(c.date)}` : d.params.includes('asOf') ? `tại ngày ${dmy(c.date)}` : `ngày kinh doanh ${dmy(today)}`;
    return { key, title: d.title, ...out, subtitle: [where, when, out.subtitle].filter(Boolean).join(' · '), params: c };
  }

  // ------------------------------------------------------------ lễ tân

  private async balances(folioIds: string[]) {
    if (!folioIds.length) return new Map<string, bigint>();
    const [l, p] = await Promise.all([
      this.prisma.folioLine.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { gross: true } }),
      this.prisma.payment.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { amount: true } }),
    ]);
    const m = new Map<string, bigint>();
    for (const x of l) m.set(x.folioId, (m.get(x.folioId) ?? 0n) + (x._sum.gross ?? 0n));
    for (const x of p) m.set(x.folioId, (m.get(x.folioId) ?? 0n) - (x._sum.amount ?? 0n));
    return m;
  }

  private async movement(c: Ctx, kind: 'arrivals' | 'departures' | 'in-house') {
    const live = { notIn: [ReservationStatus.CANCELLED, ReservationStatus.WAITLIST] };
    const where =
      kind === 'arrivals' ? { propertyId: c.pid!, checkIn: toDbDate(c.date), status: live }
      : kind === 'departures' ? { propertyId: c.pid!, checkOut: toDbDate(c.date), status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT] } }
      : { propertyId: c.pid!, status: ReservationStatus.CHECKED_IN };
    const rs = await this.prisma.reservation.findMany({
      where,
      include: { guest: { select: { fullName: true, nationality: true } }, agent: { select: { name: true } }, rooms: { select: { room: { select: { number: true } } } }, folios: { select: { id: true } } },
      orderBy: [{ checkIn: 'asc' }, { code: 'asc' }],
    });
    const bal = await this.balances(rs.flatMap((r) => r.folios.map((f) => f.id)));
    const rows = rs.map((r) => ({
      code: r.code, guest: r.guest.fullName, nationality: r.guest.nationality ?? '', rooms: r.rooms.map((x) => x.room.number).join(', '),
      checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), pax: `${r.adults}${r.children ? `+${r.children}` : ''}`,
      source: r.agent?.name ?? r.channel, status: STATUS_VI[r.status] ?? r.status, eta: kind === 'departures' ? r.etd ?? '' : r.eta ?? '',
      balance: sum(r.folios, (f) => bal.get(f.id) ?? 0n),
    }));
    const columns: ReportColumn[] = [
      { key: 'code', label: 'Mã đặt phòng' }, { key: 'guest', label: 'Khách' }, { key: 'nationality', label: 'Quốc tịch' }, { key: 'rooms', label: 'Phòng' },
      { key: 'checkIn', label: 'Đến', type: 'date' }, { key: 'checkOut', label: 'Đi', type: 'date' }, { key: 'pax', label: 'Số khách' }, { key: 'source', label: 'Nguồn / đối tác' },
      { key: 'status', label: 'Trạng thái' }, { key: 'eta', label: kind === 'departures' ? 'Giờ đi' : 'Giờ đến' }, { key: 'balance', label: 'Số dư folio', type: 'money' },
    ];
    return { columns, rows, totals: { code: `${rows.length} đặt phòng`, rooms: `${rows.reduce((a, r) => a + (r.rooms ? r.rooms.split(', ').length : 0), 0)} phòng`, balance: sum(rows, (r) => r.balance) } };
  }

  // ------------------------------------------------------------ số dư (học từ màn Balances của ASTA)

  private static readonly NOT_ARRIVED: ReservationStatus[] = [ReservationStatus.WAITLIST, ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW];

  /** Folio của các đặt phòng theo trạng thái, kèm phát sinh, đã thu và số dư từng đặt phòng */
  private async reservationBalances(pid: string, status: ReservationStatus[], onlyOpenFolio = false) {
    const rs = await this.prisma.reservation.findMany({
      where: { propertyId: pid, status: { in: status }, folios: { some: onlyOpenFolio ? { status: 'OPEN' } : { payments: { some: {} } } } },
      include: { guest: { select: { fullName: true } }, agent: { select: { name: true } }, folios: { select: { id: true } } },
      orderBy: [{ checkIn: 'asc' }, { code: 'asc' }],
    });
    const ids = rs.flatMap((r) => r.folios.map((f) => f.id));
    if (!ids.length) return [];
    const [l, p] = await Promise.all([
      this.prisma.folioLine.groupBy({ by: ['folioId'], where: { folioId: { in: ids } }, _sum: { gross: true } }),
      this.prisma.payment.groupBy({ by: ['folioId'], where: { folioId: { in: ids } }, _sum: { amount: true } }),
    ]);
    const ch = new Map(l.map((x) => [x.folioId, x._sum.gross ?? 0n]));
    const pd = new Map(p.map((x) => [x.folioId, x._sum.amount ?? 0n]));
    return rs.map((r) => {
      const charges = sum(r.folios, (f) => ch.get(f.id) ?? 0n);
      const paid = sum(r.folios, (f) => pd.get(f.id) ?? 0n);
      return { r, charges, paid, balance: charges - paid };
    });
  }

  private async deposits(c: Ctx) {
    const xs = (await this.reservationBalances(c.pid!, ReportsService.NOT_ARRIVED)).filter((x) => x.paid !== 0n);
    const rows = xs.map(({ r, charges, paid, balance }) => ({
      code: r.code, guest: r.guest.fullName, status: STATUS_VI[r.status] ?? r.status, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut),
      source: r.agent?.name ?? r.channel, paid, charges, held: -balance,
      // Phase 65: cọc giữ làm tín dụng theo sự kiện bất khả kháng
      creditUntil: r.depositCreditUntil ? fromDbDate(r.depositCreditUntil) : '',
    }));
    return {
      columns: [
        { key: 'code', label: 'Mã đặt phòng' }, { key: 'guest', label: 'Khách' }, { key: 'status', label: 'Trạng thái' }, { key: 'checkIn', label: 'Đến', type: 'date' as const }, { key: 'checkOut', label: 'Đi', type: 'date' as const },
        { key: 'source', label: 'Nguồn / đối tác' }, { key: 'paid', label: 'Đã thu cọc', type: 'money' as const }, { key: 'charges', label: 'Đã phát sinh', type: 'money' as const }, { key: 'held', label: 'Còn giữ', type: 'money' as const },
        { key: 'creditUntil', label: 'Giữ làm tín dụng đến', type: 'date' as const },
      ],
      rows,
      totals: { code: `${rows.length} đặt phòng`, paid: sum(rows, (r) => r.paid), charges: sum(rows, (r) => r.charges), held: sum(rows, (r) => r.held) },
      subtitle: rows.some((r) => r.status !== STATUS_VI.CONFIRMED && r.status !== STATUS_VI.TENTATIVE && r.status !== STATUS_VI.WAITLIST) ? 'Có đặt phòng đã huỷ hoặc không đến vẫn giữ cọc: hoàn tiền hoặc thu phí huỷ.' : undefined,
    };
  }

  private async departedOpen(c: Ctx) {
    const xs = (await this.reservationBalances(c.pid!, [ReservationStatus.CHECKED_OUT], true)).filter((x) => x.balance !== 0n);
    const rows = xs.map(({ r, charges, paid, balance }) => ({
      code: r.code, guest: r.guest.fullName, checkOut: fromDbDate(r.checkOut), source: r.agent?.name ?? r.channel, charges, paid, balance, kind: balance > 0n ? 'Khách còn nợ' : 'Thừa tiền, phải hoàn',
    }));
    return {
      columns: [
        { key: 'code', label: 'Mã đặt phòng' }, { key: 'guest', label: 'Khách' }, { key: 'checkOut', label: 'Ngày đi', type: 'date' as const }, { key: 'source', label: 'Nguồn / đối tác' },
        { key: 'charges', label: 'Phát sinh', type: 'money' as const }, { key: 'paid', label: 'Đã thu', type: 'money' as const }, { key: 'balance', label: 'Số dư', type: 'money' as const }, { key: 'kind', label: 'Tình trạng' },
      ],
      rows,
      totals: { code: `${rows.length} đặt phòng`, charges: sum(rows, (r) => r.charges), paid: sum(rows, (r) => r.paid), balance: sum(rows, (r) => r.balance) },
    };
  }

  /** Số dư sổ khách (mọi folio của cơ sở) trước một ngày, và phát sinh/thu theo từng ngày trong kỳ */
  private async ledgerDays(pid: string, from: IsoDate, to: IsoDate) {
    const range = { gte: toDbDate(from), lte: toDbDate(to) };
    const [lo, po, l, p] = await Promise.all([
      this.prisma.folioLine.aggregate({ where: { propertyId: pid, businessDate: { lt: toDbDate(from) } }, _sum: { gross: true } }),
      this.prisma.payment.aggregate({ where: { propertyId: pid, businessDate: { lt: toDbDate(from) } }, _sum: { amount: true } }),
      this.prisma.folioLine.groupBy({ by: ['businessDate'], where: { propertyId: pid, businessDate: range }, _sum: { gross: true } }),
      this.prisma.payment.groupBy({ by: ['businessDate'], where: { propertyId: pid, businessDate: range }, _sum: { amount: true } }),
    ]);
    const ch = new Map(l.map((x) => [fromDbDate(x.businessDate), x._sum.gross ?? 0n]));
    const pd = new Map(p.map((x) => [fromDbDate(x.businessDate), x._sum.amount ?? 0n]));
    let bal = (lo._sum.gross ?? 0n) - (po._sum.amount ?? 0n);
    const days: { date: IsoDate; opening: bigint; charges: bigint; payments: bigint; closing: bigint }[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const charges = ch.get(d) ?? 0n;
      const payments = pd.get(d) ?? 0n;
      days.push({ date: d, opening: bal, charges, payments, closing: bal + charges - payments });
      bal += charges - payments;
    }
    return days;
  }

  private async guestLedger(c: Ctx) {
    const rows = await this.ledgerDays(c.pid!, c.from, c.to);
    return {
      columns: [
        { key: 'date', label: 'Ngày', type: 'date' as const }, { key: 'opening', label: 'Số dư đầu', type: 'money' as const }, { key: 'charges', label: 'Phát sinh', type: 'money' as const },
        { key: 'payments', label: 'Đã thu (gồm chuyển công nợ)', type: 'money' as const }, { key: 'closing', label: 'Số dư cuối', type: 'money' as const },
      ],
      rows,
      totals: { date: `${rows.length} ngày`, opening: rows[0]?.opening ?? 0n, charges: sum(rows, (r) => r.charges), payments: sum(rows, (r) => r.payments), closing: rows.at(-1)?.closing ?? 0n },
    };
  }

  /**
   * Màn Số dư gộp: tiền cọc, khách đang ở, đã đi còn số dư, công nợ đối tác và cân đối sổ khách hôm nay trên một trang.
   * Sổ khách = cọc (âm) + đang ở + đã đi + folio lẻ (POS, sự kiện, khách vãng lai); phần "khác" là chênh lệch còn lại.
   */
  async balancesSummary(pid: string, u: AuthUser) {
    if (!can(u, FRONT, pid)) throw new ForbiddenException('Bạn không có quyền xem số dư tại cơ sở này');
    const prop = await this.prisma.property.findUnique({ where: { id: pid } });
    if (!prop) throw new NotFoundException('Không có cơ sở này');
    const today = fromDbDate(prop.businessDate) as IsoDate;
    const [dep, inh, out, [led]] = await Promise.all([
      this.reservationBalances(pid, ReportsService.NOT_ARRIVED),
      this.reservationBalances(pid, [ReservationStatus.CHECKED_IN], true),
      this.reservationBalances(pid, [ReservationStatus.CHECKED_OUT], true),
      this.ledgerDays(pid, today, today),
    ]);
    const deposits = dep.filter((x) => x.paid !== 0n);
    const departed = out.filter((x) => x.balance !== 0n);
    const depositHeld = -sum(deposits, (x) => x.balance);
    const inHouse = sum(inh, (x) => x.balance);
    const departedBal = sum(departed, (x) => x.balance);
    let ar: { invoices: number; open: bigint; overdue: bigint; agents: number } | null = null;
    if (can(u, FIN, pid)) {
      const inv = await this.prisma.arInvoice.findMany({
        where: { propertyId: pid, status: ArInvoiceStatus.OPEN },
        select: { agentId: true, amount: true, dueDate: true, allocations: { where: { unappliedAt: null }, select: { amount: true } } },
      });
      const open = inv.map((i) => ({ ...i, open: i.amount - sum(i.allocations, (a) => a.amount) })).filter((i) => i.open > 0n);
      ar = { invoices: open.length, open: sum(open, (i) => i.open), overdue: sum(open.filter((i) => fromDbDate(i.dueDate) < today), (i) => i.open), agents: new Set(open.map((i) => i.agentId)).size };
    }
    // Chuyển khoản VietQR lệch số tiền: còn thiếu (PARTIAL) hoặc thừa trong 3 ngày qua
    const mism = await this.prisma.$queryRaw<{ ref: string; folio_id: string; code: string | null; status: string; amount: bigint; received: bigint }[]>`
      SELECT pr.payment_ref AS ref, pr.folio_id, r.code, pr.status::text AS status, pr.amount, pr.received
      FROM payment_requests pr JOIN folios f ON f.id = pr.folio_id LEFT JOIN reservations r ON r.id = f.reservation_id
      WHERE pr.property_id = ${pid} AND (pr.status = 'PARTIAL' OR (pr.status = 'PAID' AND pr.received > pr.amount AND pr.paid_at > now() - interval '3 days'))
      ORDER BY pr.created_at DESC LIMIT 20`;
    return {
      propertyId: pid,
      name: prop.name,
      businessDate: today,
      paymentMismatches: mism.map((m) => ({ paymentRef: m.ref, folioId: m.folio_id, reservationCode: m.code, kind: m.status === 'PARTIAL' ? 'UNDERPAID' : 'OVERPAID', requested: m.amount, received: m.received, difference: m.received - m.amount })),
      deposits: { count: deposits.length, held: depositHeld, forfeitable: deposits.filter((x) => x.r.status === ReservationStatus.CANCELLED || x.r.status === ReservationStatus.NO_SHOW).length },
      inHouse: { count: inh.length, balance: inHouse, owing: inh.filter((x) => x.balance > 0n).length },
      departed: { count: departed.length, balance: departedBal, owing: sum(departed.filter((x) => x.balance > 0n), (x) => x.balance), refund: -sum(departed.filter((x) => x.balance < 0n), (x) => x.balance) },
      ar,
      ledger: { ...led, other: led.closing - (inHouse + departedBal - depositHeld) },
    };
  }

  /**
   * Tiền mặt thu ngoài ca (chủ dự án duyệt 26/12/2026: bước 1 chỉ nhắc và báo cáo, chưa chặn).
   * Ca thu ngân gom khoản thu theo người thu và khoảng thời gian mở ca, nên khoản tiền mặt ghi lúc người thu không có ca nào đang mở
   * sẽ không vào số đếm cuối ca của ai. Báo cáo chỉ đọc.
   */
  private async cashOutsideShift(c: Ctx) {
    const all = await this.prisma.payment.findMany({
      where: { propertyId: c.pid!, method: PaymentMethod.CASH, businessDate: { gte: toDbDate(c.from), lte: toDbDate(c.to) }, createdBy: { not: null } },
      select: { id: true, businessDate: true, createdAt: true, createdBy: true, amount: true, reference: true, isDeposit: true, reversalOfId: true, folio: { select: { label: true, reservation: { select: { code: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    // Chỉ xét người thu là tài khoản nhân viên: khoản do hệ thống hoặc đợt nhập dữ liệu ghi không thuộc ca nào
    const staff = new Set((await this.prisma.user.findMany({ where: { username: { in: [...new Set(all.map((p) => p.createdBy!))] } }, select: { username: true } })).map((x) => x.username));
    const pays = all.filter((p) => staff.has(p.createdBy!));
    const first = pays[0]?.createdAt;
    const shifts = first ? await this.prisma.cashierShift.findMany({ where: { propertyId: c.pid!, OR: [{ closedAt: null }, { closedAt: { gte: first } }] }, select: { username: true, openedAt: true, closedAt: true } }) : [];
    const inShift = (by: string, at: Date) => shifts.some((s) => s.username === by && s.openedAt <= at && (!s.closedAt || at < s.closedAt));
    const hm = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(11, 16);
    const rows = pays.filter((p) => !inShift(p.createdBy!, p.createdAt)).map((p) => ({
      date: fromDbDate(p.businessDate), time: hm(p.createdAt), user: p.createdBy!, code: p.folio.reservation?.code ?? '', folio: p.folio.label,
      kind: p.reversalOfId ? 'Huỷ thu' : p.amount < 0n ? 'Hoàn tiền' : p.isDeposit ? 'Nhận cọc' : 'Thu', amount: p.amount, reference: p.reference ?? '',
    }));
    const users = new Set(rows.map((r) => r.user));
    return {
      columns: [
        { key: 'date', label: 'Ngày kinh doanh', type: 'date' as const }, { key: 'time', label: 'Giờ ghi' }, { key: 'user', label: 'Người thu' }, { key: 'code', label: 'Mã đặt phòng' },
        { key: 'folio', label: 'Folio' }, { key: 'kind', label: 'Loại' }, { key: 'amount', label: 'Số tiền', type: 'money' as const }, { key: 'reference', label: 'Ghi chú' },
      ],
      rows,
      totals: { date: `${rows.length} khoản`, user: `${users.size} người thu`, amount: sum(rows, (r) => r.amount) },
      subtitle: `${rows.length} trên ${pays.length} khoản tiền mặt trong kỳ được ghi khi người thu chưa mở ca`,
    };
  }

  /**
   * Báo cáo sáng về khách không đến (chủ dự án duyệt 26/12/2026): chốt ngày hàng loạt vẫn không thu phí khi đặt phòng không có cọc,
   * nên quản lý cần một danh sách để xem lại. Báo cáo chỉ đọc, không tự thu và không truy thu.
   */
  private async noShowFees(c: Ctx) {
    const rs = await this.prisma.reservation.findMany({
      where: { propertyId: c.pid!, status: ReservationStatus.NO_SHOW, checkIn: { gte: toDbDate(c.from), lte: toDbDate(c.to) } },
      include: { guest: { select: { fullName: true } }, agent: { select: { name: true } }, rooms: { select: { ratePerNight: true } }, folios: { select: { id: true } } },
      orderBy: [{ checkIn: 'asc' }, { code: 'asc' }],
    });
    const folioIds = rs.flatMap((r) => r.folios.map((f) => f.id));
    const [fees, deposits, logs] = await Promise.all([
      folioIds.length ? this.prisma.folioLine.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds }, department: 'CANCEL_FEE' }, _sum: { gross: true } }) : [],
      folioIds.length ? this.prisma.payment.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds }, isDeposit: true }, _sum: { amount: true } }) : [],
      rs.length ? this.prisma.auditLog.findMany({ where: { action: 'reservation.no_show', entity: 'reservation', entityId: { in: rs.map((r) => r.id) } }, select: { entityId: true, actor: true, after: true }, orderBy: { id: 'asc' } }) : [],
    ]);
    const feeOf = new Map(fees.map((x) => [x.folioId, x._sum.gross ?? 0n]));
    const depOf = new Map(deposits.map((x) => [x.folioId, x._sum.amount ?? 0n]));
    const logOf = new Map(logs.map((l) => [l.entityId!, l]));
    const rows = rs.map((r) => {
      const log = logOf.get(r.id);
      const bulk = !!(log?.after as { nightAuditId?: string } | null)?.nightAuditId;
      const fee = sum(r.folios, (f) => feeOf.get(f.id) ?? 0n);
      return {
        code: r.code, guest: r.guest.fullName, checkIn: fromDbDate(r.checkIn), rooms: r.rooms.length, source: r.agent?.name ?? r.channel,
        firstNight: sum(r.rooms, (x) => x.ratePerNight), deposit: sum(r.folios, (f) => depOf.get(f.id) ?? 0n), fee,
        how: log ? (bulk ? 'Khi chốt ngày' : 'Từng đặt phòng') : '', by: log?.actor ?? r.cancelledBy ?? '', note: fee > 0n ? 'Đã ghi phí' : 'Chưa thu phí',
      };
    });
    const unpaid = rows.filter((r) => r.fee === 0n);
    return {
      columns: [
        { key: 'code', label: 'Mã đặt phòng' }, { key: 'guest', label: 'Khách' }, { key: 'checkIn', label: 'Ngày đến', type: 'date' as const }, { key: 'rooms', label: 'Phòng', type: 'int' as const },
        { key: 'source', label: 'Nguồn' }, { key: 'firstNight', label: 'Tiền phòng đêm đầu', type: 'money' as const }, { key: 'deposit', label: 'Tiền cọc đã nhận', type: 'money' as const },
        { key: 'fee', label: 'Phí không đến đã ghi', type: 'money' as const }, { key: 'how', label: 'Cách đánh' }, { key: 'by', label: 'Người đánh' }, { key: 'note', label: 'Tình trạng phí' },
      ],
      rows,
      totals: { code: `${rows.length} đặt phòng`, rooms: rows.reduce((a, r) => a + r.rooms, 0), firstNight: sum(rows, (r) => r.firstNight), deposit: sum(rows, (r) => r.deposit), fee: sum(rows, (r) => r.fee) },
      subtitle: `${unpaid.length} đặt phòng chưa thu phí (tiền phòng đêm đầu ${sum(unpaid, (r) => r.firstNight).toLocaleString('vi-VN')} ₫), ${rows.length - unpaid.length} đã ghi phí`,
    };
  }

  private async noShowCancel(c: Ctx) {
    const rs = await this.prisma.reservation.findMany({
      where: { propertyId: c.pid!, status: { in: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW] }, checkIn: { gte: toDbDate(c.from), lte: toDbDate(c.to) } },
      include: { guest: { select: { fullName: true } }, agent: { select: { name: true } }, rooms: { select: { ratePerNight: true } } },
      orderBy: [{ checkIn: 'asc' }, { code: 'asc' }],
    });
    const rows = rs.map((r) => {
      const nights = Math.round((r.checkOut.getTime() - r.checkIn.getTime()) / 864e5);
      return {
        code: r.code, guest: r.guest.fullName, status: STATUS_VI[r.status], checkIn: fromDbDate(r.checkIn), nights, rooms: r.rooms.length,
        lost: sum(r.rooms, (x) => x.ratePerNight) * BigInt(nights), source: r.agent?.name ?? r.channel, cancelNo: r.cancelNo ?? '', reason: r.cancelReason ?? '', by: r.cancelledBy ?? '',
      };
    });
    return {
      columns: [
        { key: 'code', label: 'Mã đặt phòng' }, { key: 'guest', label: 'Khách' }, { key: 'status', label: 'Loại' }, { key: 'checkIn', label: 'Ngày đến', type: 'date' as const },
        { key: 'nights', label: 'Đêm', type: 'int' as const }, { key: 'rooms', label: 'Phòng', type: 'int' as const }, { key: 'lost', label: 'Tiền phòng mất', type: 'money' as const },
        { key: 'source', label: 'Nguồn' }, { key: 'cancelNo', label: 'Số huỷ' }, { key: 'reason', label: 'Lý do' }, { key: 'by', label: 'Người huỷ' },
      ],
      rows,
      totals: { code: `${rows.length} đặt phòng`, nights: rows.reduce((a, r) => a + r.nights * r.rooms, 0), rooms: rows.reduce((a, r) => a + r.rooms, 0), lost: sum(rows, (r) => r.lost) },
      subtitle: `${rows.filter((r) => r.status === STATUS_VI.NO_SHOW).length} không đến, ${rows.filter((r) => r.status === STATUS_VI.CANCELLED).length} huỷ`,
    };
  }

  // ------------------------------------------------------------ doanh thu, thu ngân

  private async revenue(c: Ctx) {
    const g = await this.prisma.folioLine.groupBy({
      by: ['businessDate', 'department'],
      // tiền bán phiếu quà tặng chưa phải doanh thu
      where: { propertyId: c.pid!, businessDate: { gte: toDbDate(c.from), lte: toDbDate(c.to) }, department: { notIn: [...NON_REVENUE_DEPARTMENTS] } },
      _sum: { net: true, serviceCharge: true, excise: true, levy: true, vat: true, gross: true },
      _count: { _all: true },
      orderBy: [{ businessDate: 'asc' }, { department: 'asc' }],
    });
    const rows = g.map((x) => ({ date: fromDbDate(x.businessDate), department: x.department, lines: x._count._all, net: x._sum.net ?? 0n, sc: x._sum.serviceCharge ?? 0n, excise: x._sum.excise ?? 0n, levy: x._sum.levy ?? 0n, vat: x._sum.vat ?? 0n, gross: x._sum.gross ?? 0n }));
    return {
      columns: [
        { key: 'date', label: 'Ngày', type: 'date' as const }, { key: 'department', label: 'Bộ phận' }, { key: 'lines', label: 'Số dòng', type: 'int' as const },
        { key: 'net', label: 'Doanh thu thuần', type: 'money' as const }, { key: 'sc', label: 'Phí phục vụ', type: 'money' as const }, { key: 'excise', label: 'Thuế TTĐB', type: 'money' as const }, { key: 'levy', label: 'Phí thu hộ', type: 'money' as const }, { key: 'vat', label: 'VAT', type: 'money' as const }, { key: 'gross', label: 'Tổng', type: 'money' as const },
      ],
      rows,
      totals: { lines: rows.reduce((a, r) => a + r.lines, 0), net: sum(rows, (r) => r.net), sc: sum(rows, (r) => r.sc), excise: sum(rows, (r) => r.excise), levy: sum(rows, (r) => r.levy), vat: sum(rows, (r) => r.vat), gross: sum(rows, (r) => r.gross) },
    };
  }

  private async payments(c: Ctx) {
    const g = await this.prisma.payment.groupBy({
      by: ['businessDate', 'method', 'createdBy'],
      where: { propertyId: c.pid!, businessDate: { gte: toDbDate(c.from), lte: toDbDate(c.to) } },
      _sum: { amount: true },
      _count: { _all: true },
      orderBy: [{ businessDate: 'asc' }, { method: 'asc' }],
    });
    const rows = g.map((x) => ({ date: fromDbDate(x.businessDate), method: METHOD_VI[x.method] ?? x.method, user: x.createdBy ?? '', count: x._count._all, amount: x._sum.amount ?? 0n }));
    const byMethod = new Map<string, bigint>();
    for (const r of rows) byMethod.set(r.method, (byMethod.get(r.method) ?? 0n) + r.amount);
    return {
      columns: [{ key: 'date', label: 'Ngày', type: 'date' as const }, { key: 'method', label: 'Hình thức' }, { key: 'user', label: 'Người thu' }, { key: 'count', label: 'Số lần', type: 'int' as const }, { key: 'amount', label: 'Số tiền', type: 'money' as const }],
      rows,
      totals: { count: rows.reduce((a, r) => a + r.count, 0), amount: sum(rows, (r) => r.amount) },
      subtitle: [...byMethod].map(([m, a]) => `${m}: ${a.toLocaleString('vi-VN')}`).join(' · '),
    };
  }

  // ------------------------------------------------------------ công nợ

  private async aging(c: Ctx) {
    const inv = await this.prisma.arInvoice.findMany({
      where: { status: { not: ArInvoiceStatus.VOID }, issueDate: { lte: toDbDate(c.date) }, ...(c.pid ? { propertyId: c.pid } : {}) },
      include: { agent: { select: { code: true, name: true } }, allocations: { where: { unappliedAt: null, receipt: { date: { lte: toDbDate(c.date) } } }, select: { amount: true } } },
    });
    const B = ['current', 'd30', 'd60', 'd90', 'over'] as const;
    const by = new Map<string, Record<string, unknown> & Record<(typeof B)[number] | 'total', bigint>>();
    for (const i of inv) {
      const open = i.amount - sum(i.allocations, (a) => a.amount);
      if (open <= 0n) continue;
      const late = Math.round((Date.parse(c.date) - i.dueDate.getTime()) / 864e5);
      const b = late <= 0 ? 'current' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : late <= 90 ? 'd90' : 'over';
      const row = by.get(i.agentId) ?? { code: i.agent.code, name: i.agent.name, current: 0n, d30: 0n, d60: 0n, d90: 0n, over: 0n, total: 0n };
      row[b] += open;
      row.total += open;
      by.set(i.agentId, row);
    }
    const rows = [...by.values()].sort((a, b) => (b.total > a.total ? 1 : -1));
    const totals: Record<string, unknown> = { code: `${rows.length} đối tác` };
    for (const k of [...B, 'total'] as const) totals[k] = sum(rows, (r) => r[k]);
    return {
      columns: [
        { key: 'code', label: 'Mã' }, { key: 'name', label: 'Đối tác' }, { key: 'current', label: 'Chưa đến hạn', type: 'money' as const }, { key: 'd30', label: 'Quá hạn 1–30 ngày', type: 'money' as const },
        { key: 'd60', label: '31–60 ngày', type: 'money' as const }, { key: 'd90', label: '61–90 ngày', type: 'money' as const }, { key: 'over', label: 'Trên 90 ngày', type: 'money' as const }, { key: 'total', label: 'Tổng còn nợ', type: 'money' as const },
      ],
      rows,
      totals,
    };
  }

  private async arInvoices(c: Ctx) {
    const inv = await this.prisma.arInvoice.findMany({
      where: { issueDate: { gte: toDbDate(c.from), lte: toDbDate(c.to) }, ...(c.pid ? { propertyId: c.pid } : {}) },
      include: { agent: { select: { name: true } }, allocations: { where: { unappliedAt: null }, select: { amount: true } } },
      orderBy: [{ issueDate: 'asc' }, { invoiceNo: 'asc' }],
    });
    const rows = inv.map((i) => {
      const paid = i.status === ArInvoiceStatus.VOID ? 0n : sum(i.allocations, (a) => a.amount);
      return { no: i.invoiceNo, date: fromDbDate(i.issueDate), due: fromDbDate(i.dueDate), agent: i.agent.name, guest: i.guestName ?? '', property: i.propertyId, status: i.status === 'VOID' ? 'Đã huỷ' : i.status === 'PAID' ? 'Đã thu đủ' : 'Còn nợ', amount: i.status === 'VOID' ? 0n : i.amount, paid, open: i.status === 'VOID' ? 0n : i.amount - paid };
    });
    return {
      columns: [
        { key: 'no', label: 'Số hoá đơn' }, { key: 'date', label: 'Ngày', type: 'date' as const }, { key: 'due', label: 'Hạn', type: 'date' as const }, { key: 'agent', label: 'Đối tác' }, { key: 'guest', label: 'Khách' },
        { key: 'property', label: 'Cơ sở' }, { key: 'status', label: 'Trạng thái' }, { key: 'amount', label: 'Số tiền', type: 'money' as const }, { key: 'paid', label: 'Đã thu', type: 'money' as const }, { key: 'open', label: 'Còn lại', type: 'money' as const },
      ],
      rows,
      totals: { no: `${rows.length} hoá đơn`, amount: sum(rows, (r) => r.amount), paid: sum(rows, (r) => r.paid), open: sum(rows, (r) => r.open) },
    };
  }

  // ------------------------------------------------------------ quản lý, kinh doanh

  /** Phòng bán được (không tính phòng cha "nguyên căn" để không đếm trùng, không tính loại phòng Nội bộ và đặt phòng Nội bộ / Khách mời), phòng đã bán, phòng hỏng theo ngày */
  private async roomStats(propertyIds: string[], from: IsoDate, to: IsoDate) {
    const rooms = await this.prisma.room.groupBy({ by: ['propertyId'], where: { propertyId: { in: propertyIds }, ...SELLABLE_ROOM }, _count: { _all: true } });
    const nights = await this.prisma.roomNight.groupBy({
      by: ['propertyId', 'night', 'kind'],
      where: { propertyId: { in: propertyIds }, night: { gte: toDbDate(from), lte: toDbDate(to) }, room: SELLABLE_ROOM, AND: [SOLD_NIGHT] },
      _count: { _all: true },
    });
    const total = new Map(rooms.map((r) => [r.propertyId, r._count._all]));
    const at = (pid: string, d: IsoDate) => {
      const xs = nights.filter((n) => n.propertyId === pid && fromDbDate(n.night) === d);
      const sold = xs.filter((n) => n.kind !== RoomNightKind.OUT_OF_ORDER).reduce((a, n) => a + n._count._all, 0);
      const ooo = xs.filter((n) => n.kind === RoomNightKind.OUT_OF_ORDER).reduce((a, n) => a + n._count._all, 0);
      return { rooms: total.get(pid) ?? 0, sold, ooo };
    };
    return at;
  }

  /** Doanh thu phòng đã có trên sổ theo đêm: giá từng đêm (nếu có) hoặc giá mỗi đêm của dòng phòng */
  private async onBooks(pid: string, from: IsoDate, to: IsoDate) {
    const ns = await this.prisma.roomNight.findMany({
      where: { propertyId: pid, kind: RoomNightKind.OCCUPIED, night: { gte: toDbDate(from), lte: toDbDate(to) }, room: { roomType: { isSellable: true } }, reservationRoom: { reservation: { status: { in: LIVE }, houseUse: false } } },
      select: {
        night: true,
        room: { select: { roomType: { select: { id: true, code: true, name: true } } } },
        reservationRoom: { select: { ratePerNight: true, nightRates: { select: { night: true, rate: true } }, reservation: { select: { id: true, channel: true, segment: true, agent: { select: { name: true } } } } } },
      },
    });
    return ns.map((n) => {
      const d = fromDbDate(n.night);
      const rr = n.reservationRoom!;
      const rate = rr.nightRates.find((x) => fromDbDate(x.night) === d)?.rate ?? rr.ratePerNight;
      return { date: d, rate, type: n.room.roomType, res: rr.reservation };
    });
  }

  private async flash(c: Ctx) {
    const props = await this.prisma.property.findMany({ where: { kind: { notIn: ['SPA', 'RESTAURANT'] }, status: { not: 'SETUP' }, ...(c.pid ? { id: c.pid } : {}) }, orderBy: { id: 'asc' } });
    const ids = props.map((p) => p.id);
    const monthStart = (c.date.slice(0, 8) + '01') as IsoDate;
    const at = await this.roomStats(ids, monthStart, c.date);
    const [rev, revMtd, arr, dep] = await Promise.all([
      this.prisma.folioLine.groupBy({ by: ['propertyId', 'department'], where: { propertyId: { in: ids }, businessDate: toDbDate(c.date), department: { notIn: [...NON_REVENUE_DEPARTMENTS] } }, _sum: { net: true, gross: true } }),
      this.prisma.folioLine.groupBy({ by: ['propertyId', 'department'], where: { propertyId: { in: ids }, businessDate: { gte: toDbDate(monthStart), lte: toDbDate(c.date) }, department: { notIn: [...NON_REVENUE_DEPARTMENTS] } }, _sum: { net: true } }),
      this.prisma.reservation.groupBy({ by: ['propertyId'], where: { propertyId: { in: ids }, checkIn: toDbDate(c.date), status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT] } }, _count: { _all: true } }),
      this.prisma.reservation.groupBy({ by: ['propertyId'], where: { propertyId: { in: ids }, checkOut: toDbDate(c.date), status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT] } }, _count: { _all: true } }),
    ]);
    const days: IsoDate[] = [];
    for (let d = monthStart; d <= c.date; d = addDays(d, 1)) days.push(d);
    const rows = props.map((p) => {
      const s = at(p.id, c.date);
      const avail = s.rooms - s.ooo;
      const room = rev.filter((x) => x.propertyId === p.id && x.department === 'ROOM').reduce((a, x) => a + (x._sum.net ?? 0n), 0n);
      const total = rev.filter((x) => x.propertyId === p.id).reduce((a, x) => a + (x._sum.gross ?? 0n), 0n);
      const mtdSold = days.reduce((a, d) => a + at(p.id, d).sold, 0);
      const mtdAvail = days.reduce((a, d) => { const x = at(p.id, d); return a + x.rooms - x.ooo; }, 0);
      const mtdRoom = revMtd.filter((x) => x.propertyId === p.id && x.department === 'ROOM').reduce((a, x) => a + (x._sum.net ?? 0n), 0n);
      return {
        property: p.name, rooms: s.rooms, ooo: s.ooo, sold: s.sold, occ: pct(s.sold, avail), adr: div(room, s.sold), revpar: div(room, avail), roomRevenue: room, totalRevenue: total,
        arrivals: arr.find((x) => x.propertyId === p.id)?._count._all ?? 0, departures: dep.find((x) => x.propertyId === p.id)?._count._all ?? 0,
        mtdOcc: pct(mtdSold, mtdAvail), mtdAdr: div(mtdRoom, mtdSold), mtdRoomRevenue: mtdRoom,
        _sold: mtdSold, _avail: mtdAvail,
      };
    });
    const t = { rooms: rows.reduce((a, r) => a + r.rooms, 0), ooo: rows.reduce((a, r) => a + r.ooo, 0), sold: rows.reduce((a, r) => a + r.sold, 0), room: sum(rows, (r) => r.roomRevenue), mtdRoom: sum(rows, (r) => r.mtdRoomRevenue), mtdSold: rows.reduce((a, r) => a + r._sold, 0), mtdAvail: rows.reduce((a, r) => a + r._avail, 0) };
    return {
      columns: [
        { key: 'property', label: 'Cơ sở' }, { key: 'rooms', label: 'Tổng phòng', type: 'int' as const }, { key: 'ooo', label: 'Phòng hỏng', type: 'int' as const }, { key: 'sold', label: 'Phòng bán', type: 'int' as const },
        { key: 'occ', label: 'Công suất %', type: 'percent' as const }, { key: 'adr', label: 'ADR', type: 'money' as const }, { key: 'revpar', label: 'RevPAR', type: 'money' as const },
        { key: 'roomRevenue', label: 'DT phòng (thuần)', type: 'money' as const }, { key: 'totalRevenue', label: 'Tổng phát sinh', type: 'money' as const },
        { key: 'arrivals', label: 'Khách đến', type: 'int' as const }, { key: 'departures', label: 'Khách đi', type: 'int' as const },
        { key: 'mtdOcc', label: 'Công suất tháng %', type: 'percent' as const }, { key: 'mtdAdr', label: 'ADR tháng', type: 'money' as const }, { key: 'mtdRoomRevenue', label: 'DT phòng tháng', type: 'money' as const },
      ],
      rows: rows.map(({ _sold, _avail, ...r }) => r),
      totals: {
        rooms: t.rooms, ooo: t.ooo, sold: t.sold, occ: pct(t.sold, t.rooms - t.ooo), adr: div(t.room, t.sold), revpar: div(t.room, t.rooms - t.ooo), roomRevenue: t.room, totalRevenue: sum(rows, (r) => r.totalRevenue),
        arrivals: rows.reduce((a, r) => a + r.arrivals, 0), departures: rows.reduce((a, r) => a + r.departures, 0), mtdOcc: pct(t.mtdSold, t.mtdAvail), mtdAdr: div(t.mtdRoom, t.mtdSold), mtdRoomRevenue: t.mtdRoom,
      },
      subtitle: 'Doanh thu theo ngày kinh doanh đã chạy Night Audit; ADR và RevPAR tính trên doanh thu phòng thuần',
    };
  }

  private async forecast(c: Ctx) {
    if (Date.parse(c.to) - Date.parse(c.from) > 92 * 864e5) throw new BadRequestException('Dự báo tối đa 3 tháng mỗi lần');
    const pid = c.pid!;
    const [at, books, arr, dep] = await Promise.all([
      this.roomStats([pid], c.from, c.to),
      this.onBooks(pid, c.from, c.to),
      this.prisma.reservation.groupBy({ by: ['checkIn'], where: { propertyId: pid, checkIn: { gte: toDbDate(c.from), lte: toDbDate(c.to) }, status: { in: LIVE } }, _count: { _all: true } }),
      this.prisma.reservation.groupBy({ by: ['checkOut'], where: { propertyId: pid, checkOut: { gte: toDbDate(c.from), lte: toDbDate(c.to) }, status: { in: LIVE } }, _count: { _all: true } }),
    ]);
    const rows = [];
    for (let d = c.from; d <= c.to; d = addDays(d, 1)) {
      const s = at(pid, d);
      const avail = s.rooms - s.ooo;
      const revenue = books.filter((b) => b.date === d).reduce((a, b) => a + b.rate, 0n);
      rows.push({
        date: d, rooms: avail, sold: s.sold, free: Math.max(0, avail - s.sold), occ: pct(s.sold, avail),
        arrivals: arr.find((x) => fromDbDate(x.checkIn) === d)?._count._all ?? 0, departures: dep.find((x) => fromDbDate(x.checkOut) === d)?._count._all ?? 0,
        revenue, adr: div(revenue, s.sold),
      });
    }
    const sold = rows.reduce((a, r) => a + r.sold, 0);
    const avail = rows.reduce((a, r) => a + r.rooms, 0);
    const revenue = sum(rows, (r) => r.revenue);
    return {
      columns: [
        { key: 'date', label: 'Ngày', type: 'date' as const }, { key: 'rooms', label: 'Phòng bán được', type: 'int' as const }, { key: 'sold', label: 'Đã bán', type: 'int' as const }, { key: 'free', label: 'Còn trống', type: 'int' as const },
        { key: 'occ', label: 'Công suất %', type: 'percent' as const }, { key: 'arrivals', label: 'Khách đến', type: 'int' as const }, { key: 'departures', label: 'Khách đi', type: 'int' as const },
        { key: 'revenue', label: 'DT phòng trên sổ', type: 'money' as const }, { key: 'adr', label: 'ADR', type: 'money' as const },
      ],
      rows,
      totals: { rooms: avail, sold, free: rows.reduce((a, r) => a + r.free, 0), occ: pct(sold, avail), arrivals: rows.reduce((a, r) => a + r.arrivals, 0), departures: rows.reduce((a, r) => a + r.departures, 0), revenue, adr: div(revenue, sold) },
      subtitle: 'Doanh thu theo giá trên đặt phòng, đã gồm phí phục vụ và VAT',
    };
  }

  private async production(c: Ctx, by: 'source' | 'roomType') {
    const books = await this.onBooks(c.pid!, c.from, c.to);
    const m = new Map<string, { key: string; segment: string; nights: number; revenue: bigint; res: Set<string> }>();
    for (const b of books) {
      const source = b.res.agent?.name ?? b.res.channel;
      const k = by === 'source' ? `${source}|${b.res.segment ?? ''}` : b.type.id;
      const row = m.get(k) ?? { key: by === 'source' ? source : `${b.type.code} · ${b.type.name}`, segment: by === 'source' ? b.res.segment ?? '' : '', nights: 0, revenue: 0n, res: new Set<string>() };
      row.nights++;
      row.revenue += b.rate;
      row.res.add(b.res.id);
      m.set(k, row);
    }
    const nights = books.length;
    const revenue = sum(books, (b) => b.rate);
    let roomsInPeriod = 0;
    if (by === 'roomType') {
      const types = await this.prisma.room.groupBy({ by: ['roomTypeId'], where: { propertyId: c.pid!, ...SELLABLE_ROOM }, _count: { _all: true } });
      const days = Math.round((Date.parse(c.to) - Date.parse(c.from)) / 864e5) + 1;
      for (const t of types) { if (!m.has(t.roomTypeId)) { const rt = await this.prisma.roomType.findUnique({ where: { id: t.roomTypeId } }); m.set(t.roomTypeId, { key: rt ? `${rt.code} · ${rt.name}` : t.roomTypeId, segment: '', nights: 0, revenue: 0n, res: new Set() }); } }
      roomsInPeriod = types.reduce((a, t) => a + t._count._all, 0) * days;
      for (const [id, row] of m) (row as typeof row & { occ?: number }).occ = pct(row.nights, (types.find((t) => t.roomTypeId === id)?._count._all ?? 0) * days);
    }
    const rows = [...m.values()]
      .sort((a, b) => (b.revenue > a.revenue ? 1 : b.revenue < a.revenue ? -1 : 0))
      .map((r) => ({ key: r.key, segment: r.segment, reservations: r.res.size, nights: r.nights, share: pct(r.nights, nights), occ: (r as typeof r & { occ?: number }).occ, revenue: r.revenue, adr: div(r.revenue, r.nights) }));
    const cols = by === 'source'
      ? [{ key: 'key', label: 'Nguồn / đối tác' }, { key: 'segment', label: 'Phân khúc' }]
      : [{ key: 'key', label: 'Hạng phòng' }];
    return {
      columns: [
        ...cols, { key: 'reservations', label: 'Đặt phòng', type: 'int' as const }, { key: 'nights', label: 'Đêm phòng', type: 'int' as const }, { key: 'share', label: 'Tỷ trọng %', type: 'percent' as const },
        ...(by === 'roomType' ? [{ key: 'occ', label: 'Công suất %', type: 'percent' as const }] : []),
        { key: 'revenue', label: 'DT phòng', type: 'money' as const }, { key: 'adr', label: 'ADR', type: 'money' as const },
      ],
      rows,
      totals: { reservations: new Set(books.map((b) => b.res.id)).size, nights, share: nights ? 100 : 0, ...(by === 'roomType' ? { occ: pct(nights, roomsInPeriod) } : {}), revenue, adr: div(revenue, nights) },
      subtitle: 'Tính theo các đêm nằm trong kỳ; doanh thu theo giá trên đặt phòng, đã gồm phí phục vụ và VAT',
    };
  }

  private async nationality(c: Ctx) {
    const rs = await this.prisma.reservation.findMany({
      where: { propertyId: c.pid!, checkIn: { gte: toDbDate(c.from), lte: toDbDate(c.to) }, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT] } },
      select: { adults: true, children: true, checkIn: true, checkOut: true, guest: { select: { nationality: true } }, _count: { select: { rooms: true } } },
    });
    const m = new Map<string, { reservations: number; guests: number; nights: number }>();
    for (const r of rs) {
      const k = (r.guest.nationality ?? '').trim().toUpperCase() || 'Chưa rõ';
      const row = m.get(k) ?? { reservations: 0, guests: 0, nights: 0 };
      row.reservations++;
      row.guests += r.adults + r.children;
      row.nights += Math.round((r.checkOut.getTime() - r.checkIn.getTime()) / 864e5) * Math.max(1, r._count.rooms);
      m.set(k, row);
    }
    const guests = [...m.values()].reduce((a, r) => a + r.guests, 0);
    const rows = [...m.entries()].map(([nationality, r]) => ({ nationality, ...r, share: pct(r.guests, guests) })).sort((a, b) => b.guests - a.guests);
    return {
      columns: [{ key: 'nationality', label: 'Quốc tịch' }, { key: 'reservations', label: 'Đặt phòng', type: 'int' as const }, { key: 'guests', label: 'Số khách', type: 'int' as const }, { key: 'share', label: 'Tỷ trọng khách %', type: 'percent' as const }, { key: 'nights', label: 'Đêm phòng', type: 'int' as const }],
      rows,
      totals: { reservations: rs.length, guests, share: guests ? 100 : 0, nights: rows.reduce((a, r) => a + r.nights, 0) },
    };
  }
}

