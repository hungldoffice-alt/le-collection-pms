import { Inject, Injectable } from '@nestjs/common';
import { KeyCredentialStatus } from '@lc/db';
import { fromDbDate } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { STAY_PASS_REVOKE_REASONS, issueStayPassesTx, revokeStayPassesTx } from '../common/stay-pass';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { SMART_LOCK_PROVIDER, type SmartLockProvider } from './provider';

const TZ_MS = 7 * 3600_000;
const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
export const lockConfig = () => ({
  /** giờ trả phòng chuẩn (giờ Việt Nam) */
  checkoutTime: /^\d{2}:\d{2}$/.test(process.env.LOCK_CHECKOUT_TIME ?? '') ? process.env.LOCK_CHECKOUT_TIME! : '12:00',
  /** thêm sau giờ trả phòng để khách lấy hành lý */
  graceMinutes: num(process.env.LOCK_GRACE_MINUTES, 60),
});

/** Hạn thẻ: ngày đi, giờ trả phòng chuẩn + thời gian ân hạn */
export function keyValidUntil(checkOut: Date, now = new Date()) {
  const { checkoutTime, graceMinutes } = lockConfig();
  const [h, m] = checkoutTime.split(':').map(Number);
  const d = fromDbDate(checkOut);
  const t = new Date(Date.parse(`${d}T00:00:00Z`) + (h * 60 + m + graceMinutes) * 60_000 - TZ_MS);
  return t > now ? t : new Date(now.getTime() + Math.max(graceMinutes, 15) * 60_000);
}

/**
 * Phase 31: vòng đời thẻ phòng. Cấp khi nhận phòng (hạn tới giờ trả phòng + ân hạn), thu hồi thẻ phòng cũ ngay khi đổi phòng,
 * thu hồi tất cả khi trả phòng, huỷ, không đến. Mỗi lần cấp / thu hồi ghi nhật ký key.issue / key.revoke.
 * Chạy trong cùng giao dịch với nghiệp vụ, nên không có thẻ "mồ côi" khi thao tác lỗi.
 */
@Injectable()
export class SmartLockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(SMART_LOCK_PROVIDER) private readonly provider: SmartLockProvider,
  ) {}

  list(reservationId: string) {
    return this.prisma.keyCredential.findMany({ where: { reservationId }, orderBy: { issuedAt: 'asc' } });
  }

  /** Cấp thẻ cho mọi phòng của đặt phòng chưa có thẻ còn hiệu lực */
  async issueTx(tx: Tx, reservationId: string, actor: string | undefined, reason = 'check_in') {
    const res = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, select: { code: true, propertyId: true, checkOut: true, rooms: { select: { roomId: true, room: { select: { number: true } } } } } });
    const active = await tx.keyCredential.findMany({ where: { reservationId, status: KeyCredentialStatus.ACTIVE }, select: { roomId: true } });
    const now = new Date();
    const validUntil = keyValidUntil(res.checkOut, now);
    const out = [];
    for (const rr of res.rooms) {
      if (active.some((a) => a.roomId === rr.roomId)) continue;
      const r = await this.provider.issue({ propertyId: res.propertyId, roomNumber: rr.room.number, reservationCode: res.code, validFrom: now, validUntil });
      const k = await tx.keyCredential.create({ data: { propertyId: res.propertyId, reservationId, roomId: rr.roomId, roomNumber: rr.room.number, provider: this.provider.name, externalRef: r.externalRef, validFrom: now, validUntil, issuedBy: actor ?? null } });
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'key.issue', entity: 'key_credential', entityId: k.id, after: { reservation: res.code, room: rr.room.number, validUntil: validUntil.toISOString(), provider: k.provider, reason } });
      out.push(k);
    }
    // Phase 116: QR dịch vụ phòng cùng vòng đời thẻ phòng (chỉ cấp khi đang ở, không cấp lại khi đổi ngày)
    await issueStayPassesTx(tx, reservationId, actor, this.audit);
    return out;
  }

  /** Thu hồi thẻ còn hiệu lực (một phòng hoặc cả đặt phòng) */
  async revokeTx(tx: Tx, reservationId: string, actor: string | undefined, reason: string, roomId?: string) {
    const keys = await tx.keyCredential.findMany({ where: { reservationId, status: KeyCredentialStatus.ACTIVE, ...(roomId ? { roomId } : {}) } });
    const now = new Date();
    for (const k of keys) {
      await this.provider.revoke({ propertyId: k.propertyId, roomNumber: k.roomNumber, externalRef: k.externalRef });
      await tx.keyCredential.update({ where: { id: k.id }, data: { status: KeyCredentialStatus.REVOKED, revokedAt: now, revokedBy: actor ?? null, revokeReason: reason } });
      await this.audit.log(tx, { actor, propertyId: k.propertyId, action: 'key.revoke', entity: 'key_credential', entityId: k.id, after: { room: k.roomNumber, reason } });
    }
    if ((STAY_PASS_REVOKE_REASONS as readonly string[]).includes(reason)) await revokeStayPassesTx(tx, reservationId, actor, reason, this.audit, roomId);
    return keys.length;
  }

  /** Cấp lại (mất thẻ, gia hạn): thu hồi hết rồi cấp mới */
  async reissue(reservationId: string, actor: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const revoked = await this.revokeTx(tx, reservationId, actor, reason);
      const issued = await this.issueTx(tx, reservationId, actor, reason);
      return { revoked, issued: issued.length };
    });
  }
}
