import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ArInvoiceStatus, ReservationStatus, Role } from '@lc/db';
import { fromDbDate, NON_REVENUE_DEPARTMENTS, toDbDate, type IsoDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import type { ReportColumn, TableData } from '../common/xlsx';
import { PrismaService } from '../prisma/prisma.service';

type Param = 'property' | 'date' | 'range' | 'asOf';
export interface ReportQuery { propertyId?: string; date?: string; from?: string; to?: string; asOf?: string }
interface Ctx { pid: string | null; date: IsoDate; from: IsoDate; to: IsoDate }
interface ReportDef {
  key: string;
  group: string;
  title: string;
  description: string;
  roles: Role[];
  params: Param[];
  /** true: cần chọn cơ sở; false: báo cáo toàn công ty (lọc cơ sở tuỳ chọn) */
  needsProperty: boolean;
  run: (c: Ctx) => Promise<Omit<TableData, 'title'>>;
}

const FRONT: Role[] = [Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT];
const FIN: Role[] = [Role.ACCOUNTANT, Role.MANAGER];
const CASH: Role[] = [Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER];
const STATUS_VI: Record<string, string> = { WAITLIST: 'Chờ', TENTATIVE: 'Tạm giữ', CONFIRMED: 'Đã xác nhận', CHECKED_IN: 'Đang ở', CHECKED_OUT: 'Đã trả phòng', CANCELLED: 'Đã huỷ', NO_SHOW: 'Không đến' };
const METHOD_VI: Record<string, string> = { CASH: 'Tiền mặt', BANK_TRANSFER: 'Chuyển khoản', CARD: 'Thẻ', VIETQR: 'VietQR', EWALLET: 'Ví điện tử', CITY_LEDGER: 'Công nợ đối tác', GIFT_VOUCHER: 'Phiếu quà tặng' };
const dmy = (s: string) => s.slice(0, 10).split('-').reverse().join('/');
const sum = <T>(xs: T[], f: (x: T) => bigint) => xs.reduce((a, x) => a + f(x), 0n);

/**
 * Trang Báo cáo chung (theo Smile: thư viện báo cáo theo nhóm, phân quyền từng báo cáo, in và xuất Excel).
 * Mỗi báo cáo trả về bảng cột + dòng + dòng tổng; web hiển thị, in ra PDF, API xuất .xlsx.
 */
@Injectable()
export class ReportsService {
  private readonly defs: ReportDef[];
  constructor(private readonly prisma: PrismaService) {
    this.defs = [
      { key: 'arrivals', group: 'Lễ tân', title: 'Khách đến trong ngày', description: 'Đặt phòng có ngày đến là ngày chọn (kể cả đã nhận phòng, không đến).', roles: FRONT, params: ['property', 'date'], needsProperty: true, run: (c) => this.movement(c, 'arrivals') },
      { key: 'departures', group: 'Lễ tân', title: 'Khách đi trong ngày', description: 'Đặt phòng có ngày đi là ngày chọn, kèm số dư folio.', roles: FRONT, params: ['property', 'date'], needsProperty: true, run: (c) => this.movement(c, 'departures') },
      { key: 'in-house', group: 'Lễ tân', title: 'Khách đang ở', description: 'Tất cả đặt phòng đang ở, kèm số dư folio.', roles: FRONT, params: ['property'], needsProperty: true, run: (c) => this.movement(c, 'in-house') },
      { key: 'no-show-cancel', group: 'Lễ tân', title: 'Không đến và huỷ', description: 'Đặt phòng huỷ hoặc không đến có ngày đến trong kỳ, kèm lý do.', roles: [...FRONT, Role.SALES], params: ['property', 'range'], needsProperty: true, run: (c) => this.noShowCancel(c) },
      { key: 'daily-revenue', group: 'Doanh thu', title: 'Doanh thu theo ngày và bộ phận', description: 'Phát sinh trên folio theo ngày kinh doanh: doanh thu thuần, phí phục vụ, VAT.', roles: FIN, params: ['property', 'range'], needsProperty: true, run: (c) => this.revenue(c) },
      { key: 'payments', group: 'Thu ngân', title: 'Thu tiền theo hình thức và người thu', description: 'Tổng thu (và hoàn) theo ngày, hình thức thanh toán, người thu.', roles: CASH, params: ['property', 'range'], needsProperty: true, run: (c) => this.payments(c) },
      { key: 'ar-aging', group: 'Công nợ', title: 'Tuổi nợ phải thu theo đối tác', description: 'Hoá đơn công nợ còn mở theo số ngày quá hạn.', roles: FIN, params: ['property', 'asOf'], needsProperty: false, run: (c) => this.aging(c) },
      { key: 'ar-invoices', group: 'Công nợ', title: 'Hoá đơn công nợ trong kỳ', description: 'Các lần chuyển công nợ sang đối tác, đã thu, còn lại.', roles: [...FIN, Role.SALES], params: ['property', 'range'], needsProperty: false, run: (c) => this.arInvoices(c) },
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
    const c: Ctx = { pid, date: ok(q.date) ?? ok(q.asOf) ?? today, from: ok(q.from) ?? ((today.slice(0, 8) + '01') as IsoDate), to: ok(q.to) ?? today };
    if (c.from > c.to) throw new BadRequestException('Từ ngày phải trước đến ngày');
    if (d.params.includes('range') && Date.parse(c.to) - Date.parse(c.from) > 366 * 864e5) throw new BadRequestException('Kỳ báo cáo tối đa 1 năm');
    const out = await d.run(c);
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
      _sum: { net: true, serviceCharge: true, vat: true, gross: true },
      _count: { _all: true },
      orderBy: [{ businessDate: 'asc' }, { department: 'asc' }],
    });
    const rows = g.map((x) => ({ date: fromDbDate(x.businessDate), department: x.department, lines: x._count._all, net: x._sum.net ?? 0n, sc: x._sum.serviceCharge ?? 0n, vat: x._sum.vat ?? 0n, gross: x._sum.gross ?? 0n }));
    return {
      columns: [
        { key: 'date', label: 'Ngày', type: 'date' as const }, { key: 'department', label: 'Bộ phận' }, { key: 'lines', label: 'Số dòng', type: 'int' as const },
        { key: 'net', label: 'Doanh thu thuần', type: 'money' as const }, { key: 'sc', label: 'Phí phục vụ', type: 'money' as const }, { key: 'vat', label: 'VAT', type: 'money' as const }, { key: 'gross', label: 'Tổng', type: 'money' as const },
      ],
      rows,
      totals: { lines: rows.reduce((a, r) => a + r.lines, 0), net: sum(rows, (r) => r.net), sc: sum(rows, (r) => r.sc), vat: sum(rows, (r) => r.vat), gross: sum(rows, (r) => r.gross) },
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
}

