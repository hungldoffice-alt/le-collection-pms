import { Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@lc/db';
import { fmtDate, fromDbDate, nightAuditLagDays, type AlertCategory } from '@lc/shared';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { openClaimCount } from '../freight/claims';
import { packagingOverdueCount } from '../freight/packaging';
import { delayedShipmentCount } from '../freight/transit';

export interface InboxItem {
  key: string;
  title: string;
  count: number;
  href: string;
  /** warn = cần xử lý sớm (khách phàn nàn, quá hạn) */
  tone: 'info' | 'warn';
  /** Nhóm trên chuông: Khẩn cấp / Vận hành / Hệ thống */
  category: AlertCategory;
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
    const item = (key: string, title: string, href: string, tone: InboxItem['tone'], category: AlertCategory = 'OPS') => (count: number) => (count ? { key, title, count, href, tone, category } : null);
    const now = new Date();

    // Kiểm toán đêm trễ (ngày kinh doanh chậm hơn lịch, sau 6 giờ sáng): khẩn cấp với lễ tân, quản lý
    const lag = nightAuditLagDays(fromDbDate(day), now);
    add([FO, MG, Role.ACCOUNTANT], async () => (lag ? { key: 'na-late', title: `Trễ Kiểm toán đêm ${lag} ngày (đang ở ngày ${fmtDate(fromDbDate(day))})`, count: lag, href: `/night-audit?${q}`, tone: 'warn', category: 'URGENT' } : null));

    add([FO, MG], () => this.prisma.reservation.count({ where: { propertyId, status: 'CONFIRMED', checkIn: { lte: day } } }).then(item('arrivals', 'Khách đến hôm nay chưa nhận phòng', `/front-desk?${q}&tab=arrivals`, 'info')));
    add([FO, MG], () => this.prisma.reservation.count({ where: { propertyId, status: 'CHECKED_IN', checkOut: { lte: day } } }).then(item('departures', 'Khách đến hạn trả phòng', `/front-desk?${q}&tab=departures`, 'info')));
    // Chuyển khoản VietQR lệch số tiền: thiếu (yêu cầu còn PARTIAL) hoặc thừa trong 3 ngày qua, lễ tân / thu ngân cần gọi khách hoặc hoàn tiền
    add([FO, MG, Role.ACCOUNTANT], () =>
      this.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM payment_requests WHERE property_id = ${propertyId} AND (status = 'PARTIAL' OR (status = 'PAID' AND received > amount AND paid_at > now() - interval '3 days'))`
        .then((r) => item('pay-mismatch', 'Chuyển khoản lệch số tiền (thiếu / thừa)', `/balances?${q}`, 'warn', 'URGENT')(Number(r[0]?.n ?? 0))));
    // Yêu cầu khách chưa nhận; có yêu cầu quá hạn tiếp nhận (mặc định 15 phút) thì lên nhóm Khẩn cấp và ghi số quá hạn
    add([FO, MG, HK], async () => {
      const [open, late] = await Promise.all([
        this.prisma.guestRequest.count({ where: { propertyId, status: 'NEW' } }),
        this.prisma.guestRequest.count({ where: { propertyId, status: 'NEW', slaDueAt: { lt: now } } }),
      ]);
      return item('requests', late ? `Yêu cầu khách chưa nhận (${late} quá hạn)` : 'Yêu cầu khách chưa nhận', `/requests?${q}`, 'warn', late ? 'URGENT' : 'OPS')(open);
    });
    add([FO, MG], () => this.prisma.stayFeedback.count({ where: { propertyId, needsAttention: true, handledAt: null } }).then(item('feedback', 'Đánh giá dưới 4 sao chưa xử lý', `/requests?${q}&tab=feedback`, 'warn')));
    add([MG], () => this.prisma.purchaseRequest.count({ where: { propertyId, status: 'SUBMITTED' } }).then(item('purchase', 'Yêu cầu mua hàng chờ duyệt', `/inventory?${q}&tab=requests`, 'info')));
    add([ST], () => this.prisma.purchaseRequest.count({ where: { propertyId, status: 'APPROVED' } }).then(item('purchase-approved', 'Yêu cầu mua đã duyệt, chờ lên đơn', `/inventory?${q}&tab=requests`, 'info')));
    add([MG, HR], () => this.prisma.leaveRequest.count({ where: { status: 'SUBMITTED', employee: { propertyId } } }).then(item('leave', 'Đơn nghỉ phép chờ duyệt', `/hr?${q}&tab=leave`, 'info')));

    // Khoá cửa: lỗi ưu tiên cao (mất kết nối khi khách sắp đến) là khẩn cấp; pin yếu (dưới ngưỡng, mặc định 20%) là vận hành
    if (hasPerm(u, 'HK.LOCK', propertyId)) {
      jobs.push(this.prisma.roomLockFault.count({ where: { propertyId, clearedAt: null, priority: 'HIGH' } }).then(item('lock-urgent', 'Khoá cửa lỗi, khách sắp đến', `/maintenance/locks?${q}`, 'warn', 'URGENT')));
      jobs.push(this.prisma.roomLockFault.count({ where: { propertyId, clearedAt: null, priority: { not: 'HIGH' } } }).then(item('lock', 'Khoá cửa pin yếu, mất tín hiệu', `/maintenance/locks?${q}`, 'info')));
    }
    // Giá web trực tiếp đắt hơn OTA chưa xử lý
    if (hasPerm(u, 'RM.PARITY', propertyId)) jobs.push(this.prisma.rateParityAlert.count({ where: { propertyId, status: 'OPEN' } }).then(item('parity', 'Giá web cao hơn OTA chưa xử lý', `/revenue/parity?${q}`, 'warn')));
    // Phase 165: tin khách nhắn qua Zalo / WhatsApp / chat web đang chờ trả lời
    if (hasPerm(u, 'FO.INBOX', propertyId)) jobs.push(this.prisma.guestConversation.count({ where: { propertyId, status: 'OPEN' } }).then(item('guest-inbox', 'Tin khách chờ trả lời', `/guest-inbox?${q}`, 'warn')));
    // Phase 170: ca từ hôm nay trở đi thiếu người trực an toàn có chứng chỉ (cảnh báo chưa xử lý); Phase 172: sự cố an toàn lao động chưa đóng
    const today = new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
    add([MG, HR], () =>
      this.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM hr_alerts WHERE property_id = ${propertyId} AND ack_at IS NULL AND kind = 'SAFETY_COVERAGE_GAP' AND detail->>'date' >= ${today}`
        .then((r) => item('hse-gap', 'Ca sắp tới thiếu người trực an toàn có chứng chỉ', `/hse?${q}&tab=coverage`, 'warn', 'URGENT')(Number(r[0]?.n ?? 0))));
    if (hasPerm(u, 'HSE.INCIDENT', propertyId)) {
      jobs.push(
        Promise.all([
          this.prisma.safetyIncident.count({ where: { propertyId, status: { not: 'CLOSED' } } }),
          this.prisma.safetyIncident.count({ where: { propertyId, status: 'OPEN', severity: { in: ['SERIOUS', 'FATAL'] } } }),
        ]).then(([open, serious]) => item('hse-incidents', serious ? `Sự cố an toàn lao động chưa đóng (${serious} tai nạn nặng chưa điều tra)` : 'Sự cố an toàn lao động chưa đóng', `/hse?${q}&tab=incidents`, 'warn', serious ? 'URGENT' : 'OPS')(open)),
      );
    }
    // Phase 174-176: lô hàng ra đảo quá giờ đến, phiếu đòi tiền hàng thiếu / hỏng chưa tất toán, vỏ bao bì giữ quá hạn chưa gửi trả
    if (hasPerm(u, 'PC.FREIGHT', propertyId) || hasPerm(u, 'PC.RECEIVE', propertyId)) jobs.push(delayedShipmentCount(this.prisma, propertyId).then(item('freight-delayed', 'Lô hàng ra đảo trễ giờ đến', `/freight?${q}&tab=transit`, 'warn', 'URGENT')));
    if (hasPerm(u, 'PC.FREIGHT.CLAIM', propertyId)) jobs.push(openClaimCount(this.prisma, propertyId).then(item('freight-claims', 'Phiếu đòi tiền hàng thiếu, hỏng chưa tất toán', `/freight?${q}&tab=claims`, 'info')));
    if (hasPerm(u, 'IV.PACKAGING', propertyId)) jobs.push(packagingOverdueCount(this.prisma, propertyId).then(item('packaging-overdue', 'Vỏ bao bì giữ quá hạn chưa gửi trả', `/freight?${q}&tab=packaging`, 'info')));
    // Hệ thống: tin gửi khách lỗi 24 giờ qua, sự cố kết nối ngoài đang mở (cấp chuỗi)
    add([FO, MG], () => this.prisma.guestMessage.count({ where: { propertyId, status: 'FAILED', createdAt: { gte: new Date(now.getTime() - 86_400_000) } } }).then(item('msg-failed', 'Tin nhắn khách gửi lỗi 24 giờ qua', `/messages?${q}&status=FAILED`, 'info', 'SYSTEM')));
    if (hasPerm(u, 'SYS.INTEGRATION', null)) jobs.push(this.prisma.integrationIncident.count({ where: { resolvedAt: null } }).then(item('integration', 'Kết nối ngoài đang gặp sự cố', '/admin/integrations/health', 'warn', 'SYSTEM')));

    const items = (await Promise.all(jobs)).filter((i): i is InboxItem => !!i);
    return { businessDate: day.toISOString().slice(0, 10), items };
  }
}
