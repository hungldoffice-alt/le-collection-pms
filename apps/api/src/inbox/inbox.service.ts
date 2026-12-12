import { Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@lc/db';
import { can, type AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

export interface InboxItem {
  key: string;
  title: string;
  count: number;
  href: string;
  /** warn = cần xử lý sớm (khách phàn nàn, quá hạn) */
  tone: 'info' | 'warn';
}

const { FRONT_OFFICE: FO, MANAGER: MG, HOUSEKEEPING: HK, HR, STOREKEEPER: ST } = Role;

/**
 * Chuông thông báo trên thanh trên: việc đang chờ tại một cơ sở, chỉ những mục tài khoản có vai trò xử lý.
 * Chỉ trả số đếm và đường dẫn, không trả dữ liệu khách.
 */
@Injectable()
export class InboxService {
  constructor(private readonly prisma: PrismaService) {}

  async inbox(propertyId: string, u: AuthUser): Promise<{ businessDate: string; items: InboxItem[] }> {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    const day = p.businessDate;
    const q = `property=${encodeURIComponent(propertyId)}`;
    const jobs: Promise<InboxItem | null>[] = [];
    const add = (roles: Role[], fn: () => Promise<InboxItem | null>) => can(u, roles, propertyId) && jobs.push(fn());
    const item = (key: string, title: string, href: string, tone: InboxItem['tone']) => (count: number) => (count ? { key, title, count, href, tone } : null);

    add([FO, MG], () => this.prisma.reservation.count({ where: { propertyId, status: 'CONFIRMED', checkIn: { lte: day } } }).then(item('arrivals', 'Khách đến hôm nay chưa nhận phòng', `/front-desk?${q}&tab=arrivals`, 'info')));
    add([FO, MG], () => this.prisma.reservation.count({ where: { propertyId, status: 'CHECKED_IN', checkOut: { lte: day } } }).then(item('departures', 'Khách đến hạn trả phòng', `/front-desk?${q}&tab=departures`, 'info')));
    // Chuyển khoản VietQR lệch số tiền: thiếu (yêu cầu còn PARTIAL) hoặc thừa trong 3 ngày qua, lễ tân / thu ngân cần gọi khách hoặc hoàn tiền
    add([FO, MG, Role.ACCOUNTANT], () =>
      this.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM payment_requests WHERE property_id = ${propertyId} AND (status = 'PARTIAL' OR (status = 'PAID' AND received > amount AND paid_at > now() - interval '3 days'))`
        .then((r) => item('pay-mismatch', 'Chuyển khoản lệch số tiền (thiếu / thừa)', `/balances?${q}`, 'warn')(Number(r[0]?.n ?? 0))));
    add([FO, MG, HK], () => this.prisma.guestRequest.count({ where: { propertyId, status: 'NEW' } }).then(item('requests', 'Yêu cầu khách chưa nhận', `/requests?${q}`, 'warn')));
    add([FO, MG], () => this.prisma.stayFeedback.count({ where: { propertyId, needsAttention: true, handledAt: null } }).then(item('feedback', 'Đánh giá dưới 4 sao chưa xử lý', `/requests?${q}&tab=feedback`, 'warn')));
    add([MG], () => this.prisma.purchaseRequest.count({ where: { propertyId, status: 'SUBMITTED' } }).then(item('purchase', 'Yêu cầu mua hàng chờ duyệt', `/inventory?${q}&tab=requests`, 'info')));
    add([ST], () => this.prisma.purchaseRequest.count({ where: { propertyId, status: 'APPROVED' } }).then(item('purchase-approved', 'Yêu cầu mua đã duyệt, chờ lên đơn', `/inventory?${q}&tab=requests`, 'info')));
    add([MG, HR], () => this.prisma.leaveRequest.count({ where: { status: 'SUBMITTED', employee: { propertyId } } }).then(item('leave', 'Đơn nghỉ phép chờ duyệt', `/hr?${q}&tab=leave`, 'info')));

    const items = (await Promise.all(jobs)).filter((i): i is InboxItem => !!i);
    return { businessDate: day.toISOString().slice(0, 10), items };
  }
}
