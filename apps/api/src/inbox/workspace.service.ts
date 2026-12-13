import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@lc/db';
import { addDays, fmtDate, fromDbDate, nightAuditLagDays, toDbDate } from '@lc/shared';
import { can, type AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { InboxItem } from './inbox.service';
import { SELLABLE_ROOM, SOLD_NIGHT } from '../common/sellable';
import { cporRows } from '../reports/erp-reports';

export interface WorkspaceStat {
  key: string;
  label: string;
  value: string;
  sub?: string;
  /** money = value là số tiền VND dạng chuỗi số nguyên */
  kind?: 'count' | 'money' | 'percent';
}
export interface Workspace {
  module: WorkspaceModule;
  businessDate: string;
  stats: WorkspaceStat[];
  tasks: InboxItem[];
}

export const WORKSPACE_MODULES = ['FO', 'HK', 'CASHIER', 'SM', 'POS', 'BO', 'HR'] as const;
export type WorkspaceModule = (typeof WORKSPACE_MODULES)[number];

const { FRONT_OFFICE: FO, MANAGER: MG, HOUSEKEEPING: HK, ACCOUNTANT: AC, SALES: SA, FNB, SPA, HR, STOREKEEPER: ST, VIEWER: VW } = Role;
/** Vai trò mở được trang chủ phân hệ tại cơ sở (giống menu) */
const ROLES: Record<WorkspaceModule, Role[]> = {
  FO: [FO, MG, VW],
  HK: [HK, FO, MG],
  CASHIER: [FO, MG, AC],
  SM: [SA, MG, VW],
  POS: [FNB, SPA, MG],
  BO: [AC, MG, ST],
  HR: [HR, MG],
};

const DAY = 864e5;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const month = (d: Date) => iso(d).slice(0, 7);
/** 0h giờ Việt Nam của ngày kinh doanh, để so với các mốc thời gian (timestamp) */
const vnStart = (bd: Date) => new Date(bd.getTime() - 7 * 3600_000);

/**
 * Trang chủ từng phân hệ (workspace kiểu Opera): số liệu hôm nay và việc cần làm, mỗi việc có đường dẫn tới màn hình xử lý.
 * Chỉ trả số đếm và tổng tiền, không trả dữ liệu khách. Việc của vai trò khác ở cùng phân hệ chỉ hiện khi tài khoản có vai trò đó.
 */
@Injectable()
export class WorkspaceService {
  constructor(private readonly prisma: PrismaService) {}

  async get(propertyId: string, module: string, u: AuthUser): Promise<Workspace> {
    if (!(WORKSPACE_MODULES as readonly string[]).includes(module)) throw new BadRequestException('Phân hệ không hợp lệ');
    const m = module as WorkspaceModule;
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    if (!can(u, ROLES[m], propertyId)) throw new ForbiddenException('Tài khoản không dùng phân hệ này tại cơ sở');
    const bd = p.businessDate;
    const q = `property=${encodeURIComponent(propertyId)}`;
    const has = (roles: Role[]) => can(u, roles, propertyId);
    const out = await this[m](propertyId, bd, q, has);
    return { module: m, businessDate: iso(bd), stats: out.stats, tasks: (out.tasks as (InboxItem | null)[]).filter((t): t is InboxItem => !!t && t.count > 0) };
  }

  private task(key: string, title: string, count: number, href: string, tone: InboxItem['tone'] = 'info'): InboxItem {
    return { key, title, count, href, tone, category: tone === 'warn' ? 'URGENT' : 'OPS' };
  }

  private async rooms(propertyId: string) {
    return this.prisma.room.count({ where: { propertyId, ...SELLABLE_ROOM } });
  }

  private async FO(propertyId: string, bd: Date, q: string) {
    const soon = toDbDate(addDays(fromDbDate(bd), 2)); // khách đến hôm nay và 2 ngày tới
    const now = new Date();
    const [arr, arrDone, dep, depLate, depDone, inHouse, total, ooo, waitlist, unassigned] = await Promise.all([
      this.prisma.reservation.count({ where: { propertyId, status: 'CONFIRMED', checkIn: { lte: bd } } }),
      this.prisma.reservation.count({ where: { propertyId, status: 'CHECKED_IN', checkIn: bd } }),
      this.prisma.reservation.count({ where: { propertyId, status: 'CHECKED_IN', checkOut: { lte: bd } } }),
      this.prisma.reservation.count({ where: { propertyId, status: 'CHECKED_IN', checkOut: { lt: bd } } }),
      this.prisma.reservation.count({ where: { propertyId, status: 'CHECKED_OUT', checkOut: bd } }),
      this.prisma.reservation.count({ where: { propertyId, status: 'CHECKED_IN' } }),
      this.rooms(propertyId),
      this.prisma.roomNight.count({ where: { propertyId, night: bd, kind: 'OUT_OF_ORDER', room: SELLABLE_ROOM } }),
      this.prisma.reservation.count({ where: { propertyId, status: 'WAITLIST' } }),
      this.prisma.reservation.count({ where: { propertyId, status: 'CONFIRMED', checkIn: { lte: soon }, rooms: { none: {} } } }),
    ]);
    // Công suất đêm nay: đêm phòng bán đã đặt (gồm khách sắp đến hôm nay). Đang ở: phòng thực có khách đã nhận phòng,
    // cộng phòng của khách quá hạn trả (không còn đêm phòng tối nay) để hai số đối chiếu được với nhau.
    const [occ, inHouseRooms, overdueRooms, residencePending] = await Promise.all([
      this.prisma.roomNight.count({ where: { propertyId, night: bd, kind: 'OCCUPIED', AND: [SOLD_NIGHT] } }),
      this.prisma.roomNight.count({ where: { propertyId, night: bd, kind: 'OCCUPIED', reservationRoom: { reservation: { status: 'CHECKED_IN' } } } }),
      this.prisma.reservationRoom.count({ where: { reservation: { propertyId, status: 'CHECKED_IN', checkOut: { lte: bd } } } }),
      this.prisma.reservation.count({ where: { propertyId, status: 'CHECKED_IN', OR: [{ occupants: { none: {} } }, { occupants: { some: { leftAt: null, declaredAt: null } } }] } }),
    ]);
    const sellable = Math.max(total - ooo, 1);
    const [requestsOpen, requestsLate, feedback, incidents, lowSurveys] = await Promise.all([
      this.prisma.guestRequest.count({ where: { propertyId, status: { in: ['NEW', 'ACKNOWLEDGED'] } } }),
      this.prisma.guestRequest.count({ where: { propertyId, status: 'NEW', slaDueAt: { lt: now } } }),
      this.prisma.stayFeedback.count({ where: { propertyId, needsAttention: true, handledAt: null } }),
      this.prisma.stayIncident.count({ where: { propertyId, status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      this.prisma.staySurvey.count({ where: { propertyId, needsAttention: true, handledAt: null, submittedAt: { not: null } } }),
    ]);
    const lag = nightAuditLagDays(fromDbDate(bd), now);
    const roomsNow = inHouseRooms + overdueRooms;
    return {
      stats: [
        { key: 'arrivals', label: 'Khách đến', value: `${arrDone}/${arrDone + arr}`, sub: 'đã nhận / tổng' },
        { key: 'departures', label: 'Khách đi', value: `${depDone}/${depDone + dep}`, sub: depLate ? `đã trả / tổng, ${depLate} quá hạn` : 'đã trả / tổng' },
        { key: 'inhouse', label: 'Đang ở', value: String(roomsNow), sub: `phòng, ${inHouse} đặt phòng${overdueRooms ? `, ${overdueRooms} phòng quá hạn trả` : ''}` },
        { key: 'occ', label: 'Công suất đêm nay', value: String(Math.round((occ * 100) / sellable)), kind: 'percent' as const, sub: `${occ}/${sellable} phòng bán, gồm khách sắp đến` },
      ],
      tasks: [
        lag ? { key: 'na-late', title: `Trễ Kiểm toán đêm ${lag} ngày (ngày kinh doanh ${fmtDate(fromDbDate(bd))})`, count: lag, href: `/night-audit?${q}`, tone: 'warn' as const, category: 'URGENT' as const } : null,
        this.task('departures-late', 'Khách quá hạn trả phòng', depLate, `/front-desk?${q}&tab=departures`, 'warn'),
        this.task('arrivals', 'Khách đến chưa nhận phòng', arr, `/front-desk?${q}&tab=arrivals`),
        this.task('unassigned', 'Khách sắp đến (3 ngày) chưa gán phòng', unassigned, `/reservations?${q}&status=CONFIRMED`, 'warn'),
        this.task('departures', 'Khách đến hạn trả phòng hôm nay', dep - depLate, `/front-desk?${q}&tab=departures`, lag ? 'warn' : 'info'),
        this.task('residence', 'Khách đang ở chưa khai báo lưu trú (ASM)', residencePending, `/residence?${q}`, 'warn'),
        { ...this.task('requests', requestsLate ? `Yêu cầu khách (QR) đang chờ xử lý, ${requestsLate} quá hạn tiếp nhận` : 'Yêu cầu khách (QR) đang chờ xử lý', requestsOpen, `/requests?${q}`, requestsLate ? 'warn' : 'info') },
        this.task('feedback', 'Đánh giá dưới 4 sao chưa xử lý', feedback, `/requests?${q}&tab=feedback`, 'warn'),
        this.task('incidents', 'Sự cố của khách chưa xử lý', incidents, `/requests?${q}&tab=incidents`, 'warn'),
        this.task('survey-low', 'Khảo sát sau lưu trú điểm thấp chưa xử lý', lowSurveys, `/messages?${q}&tab=surveys`, 'warn'),
        this.task('waitlist', 'Đặt phòng đang chờ (waitlist)', waitlist, `/reservations?${q}&status=WAITLIST`),
      ],
    };
  }

  private async HK(propertyId: string, bd: Date, q: string) {
    const by = await this.prisma.room.groupBy({ by: ['hkStatus'], where: { propertyId, isActive: true, kind: { not: 'WHOLE_VILLA' } }, _count: true });
    const n = (s: string) => by.find((b) => b.hkStatus === s)?._count ?? 0;
    const arrivalsDirty = await this.prisma.room.count({
      where: { propertyId, isActive: true, hkStatus: { in: ['DIRTY', 'CLEANING'] }, nights: { some: { night: bd, kind: 'OCCUPIED', reservationRoom: { reservation: { status: 'CONFIRMED', checkIn: bd } } } } },
    });
    const assigned = await this.prisma.hkAssignment.findMany({ where: { propertyId, businessDate: bd }, select: { roomId: true } });
    const unassigned = await this.prisma.room.count({ where: { propertyId, isActive: true, hkStatus: 'DIRTY', id: { notIn: assigned.map((a) => a.roomId) } } });
    const linenOpen = await this.prisma.linenManifest.count({ where: { propertyId, status: 'DISPATCHED', dispatchedAt: { lt: new Date(Date.now() - 3 * DAY) } } });
    const linenShort = await this.prisma.linenManifest.count({ where: { propertyId, hasShortage: true, receivedAt: { gte: new Date(Date.now() - 7 * DAY) } } });
    const [oooLate, oosLate] = await Promise.all([
      this.prisma.roomOutOfOrder.count({ where: { propertyId, releasedAt: null, toDate: { lte: bd } } }),
      this.prisma.room.count({ where: { propertyId, hkStatus: 'OUT_OF_SERVICE', oosUntil: { lt: bd } } }),
    ]);
    return {
      stats: [
        { key: 'dirty', label: 'Phòng bẩn', value: String(n('DIRTY')) },
        { key: 'cleaning', label: 'Đang dọn', value: String(n('CLEANING')) },
        { key: 'ready', label: 'Sạch, đã kiểm', value: String(n('CLEAN') + n('INSPECTED')), sub: `${n('INSPECTED')} đã kiểm` },
        { key: 'ooo', label: 'Hỏng, tạm ngừng', value: String(n('OUT_OF_ORDER') + n('OUT_OF_SERVICE')) },
      ],
      tasks: [
        this.task('arrival-dirty', 'Phòng có khách đến hôm nay chưa sạch', arrivalsDirty, `/hotel-status?${q}&f=arr`, 'warn'),
        this.task('unassigned', 'Phòng bẩn chưa phân công', unassigned, `/hk?${q}&all=1`),
        this.task('to-inspect', 'Phòng sạch chờ kiểm', n('CLEAN'), `/hk?${q}&all=1`),
        this.task('linen-open', 'Đồ vải gửi giặt quá 3 ngày chưa nhận về', linenOpen, `/hk/linen?${q}`, 'warn'),
        this.task('linen-short', 'Phiếu giặt 7 ngày qua bị thiếu đồ', linenShort, `/hk/linen?${q}`, 'warn'),
        this.task('maint-overdue', 'Phòng hỏng, tạm ngừng quá hạn sửa', oooLate + oosLate, `/hotel-status?${q}`, 'warn'),
      ],
    };
  }

  private async CASHIER(propertyId: string, bd: Date, q: string) {
    const pays = await this.prisma.payment.groupBy({ by: ['method'], where: { propertyId, businessDate: bd }, _sum: { amount: true } });
    const sum = (m?: string) => pays.filter((p) => !m || p.method === m).reduce((s, p) => s + (p._sum.amount ?? 0n), 0n);
    const [deposits, openFolios, shifts, oldShifts, einvFailed, einvPending] = await Promise.all([
      this.prisma.payment.aggregate({ where: { propertyId, businessDate: bd, isDeposit: true }, _sum: { amount: true } }),
      this.prisma.folio.count({ where: { propertyId, status: 'OPEN', reservation: { status: 'CHECKED_OUT' } } }),
      this.prisma.cashierShift.count({ where: { propertyId, closedAt: null } }),
      this.prisma.cashierShift.count({ where: { propertyId, closedAt: null, businessDate: { lt: bd } } }),
      this.prisma.eInvoice.count({ where: { propertyId, status: 'FAILED' } }),
      this.prisma.eInvoice.count({ where: { propertyId, status: 'PENDING', createdAt: { lt: new Date(Date.now() - 3600_000) } } }),
    ]);
    return {
      stats: [
        { key: 'collected', label: 'Đã thu hôm nay', value: String(sum()), kind: 'money' as const, sub: 'mọi hình thức, đã trừ huỷ' },
        { key: 'cash', label: 'Tiền mặt', value: String(sum('CASH')), kind: 'money' as const },
        { key: 'deposit', label: 'Đặt cọc nhận hôm nay', value: String(deposits._sum.amount ?? 0n), kind: 'money' as const },
        { key: 'shifts', label: 'Ca đang mở', value: String(shifts) },
      ],
      tasks: [
        this.task('old-shift', 'Ca thu ngân từ ngày trước chưa đóng', oldShifts, `/fnb?${q}`, 'warn'),
        this.task('open-folio', 'Folio còn mở của khách đã trả phòng', openFolios, `/reservations?${q}&status=CHECKED_OUT`, 'warn'),
        this.task('einv-failed', 'Hoá đơn điện tử phát hành lỗi', einvFailed, `/invoices?${q}`, 'warn'),
        this.task('einv-pending', 'Hoá đơn điện tử chờ gửi quá 1 giờ', einvPending, `/invoices?${q}`),
      ],
    };
  }

  private async SM(propertyId: string, bd: Date, q: string) {
    const to30 = new Date(bd.getTime() + 30 * DAY);
    const [rooms, otb, pickupRes, pickupNights, expiring, options, eventsSoon] = await Promise.all([
      this.rooms(propertyId),
      this.prisma.roomNight.count({ where: { propertyId, kind: 'OCCUPIED', night: { gte: bd, lt: to30 }, AND: [SOLD_NIGHT] } }),
      this.prisma.reservation.count({ where: { propertyId, createdAt: { gte: new Date(Date.now() - 7 * DAY) }, status: { notIn: ['CANCELLED', 'WAITLIST'] } } }),
      this.prisma.roomNight.count({ where: { propertyId, kind: 'OCCUPIED', AND: [SOLD_NIGHT], reservationRoom: { reservation: { createdAt: { gte: new Date(Date.now() - 7 * DAY) } } } } }),
      this.prisma.salesContract.count({ where: { propertyId, validTo: { gte: bd, lte: to30 } } }),
      this.prisma.event.count({ where: { propertyId, status: 'TENTATIVE', optionDate: { lte: new Date(bd.getTime() + 3 * DAY) } } }),
      this.prisma.event.count({ where: { propertyId, status: { in: ['TENTATIVE', 'DEFINITE'] }, startDate: { gte: bd, lte: new Date(bd.getTime() + 7 * DAY) } } }),
    ]);
    return {
      stats: [
        { key: 'otb', label: 'Công suất 30 ngày tới', value: String(rooms ? Math.round((otb * 100) / (rooms * 30)) : 0), kind: 'percent' as const, sub: `${otb} đêm phòng đã đặt` },
        { key: 'pickup', label: 'Đặt mới 7 ngày qua', value: String(pickupRes), sub: `${pickupNights} đêm phòng` },
        { key: 'events', label: 'Sự kiện 7 ngày tới', value: String(eventsSoon) },
      ],
      tasks: [
        this.task('option', 'Sự kiện giữ chỗ sắp hết hạn option', options, `/mice?${q}`, 'warn'),
        this.task('contract', 'Hợp đồng đại lý hết hạn trong 30 ngày', expiring, `/sales?${q}&tab=contracts`),
      ],
    };
  }

  private async POS(propertyId: string, bd: Date, q: string, has: (r: Role[]) => boolean) {
    const from = vnStart(bd);
    const to = new Date(from.getTime() + DAY);
    const fnb = has([FNB, MG]);
    const spa = has([SPA, MG]);
    const [open, oldOpen, settled, shifts, spaToday, spaInProgress, spaLate] = await Promise.all([
      fnb ? this.prisma.fnbCheck.count({ where: { propertyId, status: 'OPEN' } }) : 0,
      fnb ? this.prisma.fnbCheck.count({ where: { propertyId, status: 'OPEN', openedAt: { lt: new Date(Date.now() - 4 * 3600_000) } } }) : 0,
      fnb ? this.prisma.fnbCheck.count({ where: { propertyId, status: 'SETTLED', settledAt: { gte: from, lt: to } } }) : 0,
      fnb ? this.prisma.cashierShift.count({ where: { propertyId, closedAt: null, outletId: { not: null } } }) : 0,
      spa ? this.prisma.spaAppointment.count({ where: { propertyId, startsAt: { gte: from, lt: to }, status: { notIn: ['CANCELLED'] } } }) : 0,
      spa ? this.prisma.spaAppointment.count({ where: { propertyId, status: 'IN_PROGRESS' } }) : 0,
      spa ? this.prisma.spaAppointment.count({ where: { propertyId, status: 'BOOKED', startsAt: { lt: new Date(Date.now() - 15 * 60_000), gte: from } } }) : 0,
    ]);
    const stats: WorkspaceStat[] = [];
    if (fnb) stats.push({ key: 'open', label: 'Bàn đang mở', value: String(open) }, { key: 'settled', label: 'Bill đã thanh toán hôm nay', value: String(settled) }, { key: 'shifts', label: 'Ca thu ngân đang mở', value: String(shifts) });
    if (spa) stats.push({ key: 'spa', label: 'Lịch spa hôm nay', value: String(spaToday), sub: `${spaInProgress} đang làm` });
    return {
      stats,
      tasks: [
        this.task('old-open', 'Bàn mở quá 4 giờ', oldOpen, `/fnb?${q}`, 'warn'),
        this.task('spa-late', 'Khách spa quá giờ hẹn chưa đến', spaLate, `/spa?${q}`, 'warn'),
      ],
    };
  }

  private async BO(propertyId: string, bd: Date, q: string, has: (r: Role[]) => boolean) {
    const acc = has([AC, MG]);
    const [overdue, apDue, prSubmitted, prApproved, openPeriods, einvFailed] = await Promise.all([
      acc ? this.prisma.arInvoice.aggregate({ where: { propertyId, status: 'OPEN', dueDate: { lt: bd } }, _sum: { amount: true }, _count: true }) : null,
      acc ? this.prisma.purchaseInvoice.aggregate({ where: { propertyId, status: 'POSTED', dueDate: { gte: bd, lte: new Date(bd.getTime() + 7 * DAY) } }, _sum: { total: true }, _count: true }) : null,
      has([MG]) ? this.prisma.purchaseRequest.count({ where: { propertyId, status: 'SUBMITTED' } }) : 0,
      has([ST]) ? this.prisma.purchaseRequest.count({ where: { propertyId, status: 'APPROVED' } }) : 0,
      acc ? this.prisma.accountingPeriod.count({ where: { status: 'OPEN', month: { lt: month(new Date(bd.getUTCFullYear(), bd.getUTCMonth() - 1, 15)) } } }) : 0,
      acc ? this.prisma.eInvoice.count({ where: { propertyId, status: 'FAILED' } }) : 0,
    ]);
    // Cảnh báo bất thường chưa xử lý (đăng nhập lạ không gắn cơ sở nên tính cả chuỗi)
    // Phase 25: vật tư 7 ngày qua vượt định mức / phòng có khách
    const overPar = has([MG]) ? (await cporRows(this.prisma, propertyId, addDays(fromDbDate(bd), -7), addDays(fromDbDate(bd), -1))).rows.filter((r) => r.overPar).length : 0;
    const alerts = has([MG]) ? await this.prisma.securityAlert.count({ where: { ackAt: null, OR: [{ propertyId }, { propertyId: null }] } }) : 0;
    const stats: WorkspaceStat[] = [];
    if (overdue) stats.push({ key: 'ar-overdue', label: 'Phải thu quá hạn', value: String(overdue._sum.amount ?? 0n), kind: 'money', sub: `${overdue._count} hoá đơn công nợ` });
    if (apDue) stats.push({ key: 'ap-due', label: 'Phải trả đến hạn 7 ngày', value: String(apDue._sum.total ?? 0n), kind: 'money', sub: `${apDue._count} hoá đơn mua vào` });
    return {
      stats,
      tasks: [
        this.task('ar-overdue', 'Công nợ phải thu quá hạn', overdue?._count ?? 0, `/ar?${q}`, 'warn'),
        this.task('purchase', 'Yêu cầu mua hàng chờ duyệt', prSubmitted, `/inventory?${q}&tab=requests`),
        this.task('purchase-approved', 'Yêu cầu mua đã duyệt, chờ lên đơn', prApproved, `/inventory?${q}&tab=requests`),
        this.task('periods', 'Kỳ kế toán trước tháng trước chưa khoá', openPeriods, `/accounting?${q}&tab=periods`),
        this.task('einv-failed', 'Hoá đơn điện tử phát hành lỗi', einvFailed, `/invoices?${q}`, 'warn'),
        this.task('cpor-over', 'Vật tư 7 ngày qua vượt định mức mỗi phòng', overPar, `/reports?${q}&r=cpor`, 'warn'),
        this.task('security-alerts', 'Cảnh báo bất thường chưa xử lý', alerts, `/security?${q}`, 'warn'),
      ],
    };
  }

  private async HR(propertyId: string, bd: Date, q: string) {
    const prevMonth = month(new Date(Date.UTC(bd.getUTCFullYear(), bd.getUTCMonth() - 1, 15)));
    const [rostered, present, onLeave, leave, expiring, ts] = await Promise.all([
      this.prisma.rosterEntry.count({ where: { date: bd, kind: 'SHIFT', employee: { propertyId } } }),
      this.prisma.attendance.count({ where: { propertyId, date: bd, status: 'PRESENT' } }),
      this.prisma.leaveRequest.count({ where: { status: 'APPROVED', fromDate: { lte: bd }, toDate: { gte: bd }, employee: { propertyId } } }),
      this.prisma.leaveRequest.count({ where: { status: 'SUBMITTED', employee: { propertyId } } }),
      this.prisma.employmentContract.count({ where: { status: 'ACTIVE', endDate: { gte: bd, lte: new Date(bd.getTime() + 30 * DAY) }, employee: { propertyId } } }),
      this.prisma.timesheetPeriod.findUnique({ where: { propertyId_month: { propertyId, month: prevMonth } }, select: { lockedAt: true } }),
    ]);
    const otPending = await this.prisma.attendance.count({ where: { otDecidedAt: null, OR: [{ otRequestedMinutes: { gt: 0 } }, { nightRequestedMinutes: { gt: 0 } }], AND: [{ OR: [{ propertyId }, { workedPropertyId: propertyId }] }] } });
    return {
      stats: [
        { key: 'present', label: 'Có mặt hôm nay', value: `${present}/${rostered}`, sub: 'đã chấm / xếp ca' },
        { key: 'leave', label: 'Nghỉ phép hôm nay', value: String(onLeave) },
      ],
      tasks: [
        this.task('leave', 'Đơn nghỉ phép chờ duyệt', leave, `/hr?${q}&tab=leave`),
        this.task('ot-pending', 'Tăng ca / làm đêm chờ quản lý duyệt', otPending, `/hr?${q}&tab=overtime`, 'warn'),
        this.task('contracts', 'Hợp đồng lao động hết hạn trong 30 ngày', expiring, `/hr?${q}&tab=staff`, 'warn'),
        this.task('timesheet', `Bảng công tháng ${prevMonth.slice(5)}/${prevMonth.slice(0, 4)} chưa khoá`, ts?.lockedAt ? 0 : 1, `/hr?${q}&tab=timesheet&month=${prevMonth}`),
      ],
    };
  }
}
