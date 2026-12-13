import { fromDbDate } from '@lc/shared';
import { randomBytes } from 'crypto';
import type { PrismaService, Tx } from '../prisma/prisma.service';

/** Phase 167: tách riêng để MessagingService dùng mà không kéo cả module nhận phòng trước (tránh vòng import) */
const publicBase = () => (process.env.PUBLIC_WEB_URL ?? process.env.WEB_ORIGIN?.split(',')[0] ?? 'http://localhost:3000').replace(/\/$/, '');
export const prearrivalUrl = (token: string) => `${publicBase()}/checkin/${token}`;

/** Tạo (hoặc lấy lại) liên kết nhận phòng trước của một đặt phòng; hạn dùng đến trưa ngày đi */
export async function ensurePrearrivalTx(db: Tx | PrismaService, r: { id: string; propertyId: string; checkOut: Date }, actor = 'system') {
  const expiresAt = new Date(`${fromDbDate(r.checkOut)}T12:00:00+07:00`);
  return db.prearrivalCheckin.upsert({ where: { reservationId: r.id }, create: { reservationId: r.id, propertyId: r.propertyId, token: randomBytes(16).toString('hex'), expiresAt, createdBy: actor }, update: { expiresAt } });
}
