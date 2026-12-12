import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { AuditExceptionStatus, ForceMajeureAction, NightAuditStatus, Prisma, ReservationStatus } from '@lc/db';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { FNB_STAFF_MAX_DISCOUNT_PCT } from '../fnb/fnb.service';
import { OTA_COLLECT_LABEL } from '../folio/routing';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { absAmount, detectNearCapDiscounts, detectSplits, EXCEPTION_RULE_VI, splitThreshold } from './exception-rules';

const SPLIT_ACTIONS = ['folio.rebate', 'folio.adjustment', 'folio.refund', 'folio.payment_reversal'];

/**
 * Phase 67: kiểm soát nội bộ tự động ngay sau mỗi Night Audit của cơ sở. Ghi audit_exceptions (một dòng cho mỗi phát hiện,
 * không lặp lại phát hiện cũ còn mở), cập nhật night_audits.exception_count, gửi bản tóm tắt (không có tên khách) qua hàng đợi
 * webhook AUDIT_DIGEST_WEBHOOK_URL. Quản lý / kế toán giải trình trên trang Ngoại lệ kiểm soát; kiểm toán độc lập xem được.
 */
@Injectable()
export class ExceptionScannerService {
  private readonly log = new Logger('AuditException');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  async scan(nightAuditId: string, now = new Date(), propertyId?: string) {
    const na = await this.prisma.nightAudit.findUnique({ where: { id: nightAuditId } });
    if (!na || (propertyId && na.propertyId !== propertyId)) throw new NotFoundException('Không có Night Audit');
    if (na.status !== NightAuditStatus.COMPLETED) throw new BadRequestException('Night Audit chưa hoàn tất');
    const pid = na.propertyId;
    const bd = na.businessDate;
    const bdIso = fromDbDate(bd);
    const found: Omit<Prisma.AuditExceptionCreateManyInput, 'nightAuditId' | 'propertyId' | 'businessDate'>[] = [];

    // 1. Phòng có khách đêm bd mà giá 0, không gắn Nội bộ / Khách mời / chủ ở / giá hỗ trợ bất khả kháng
    const nights = await this.prisma.roomNight.findMany({
      where: { propertyId: pid, night: bd, reservationRoomId: { not: null } },
      include: { room: { select: { number: true } }, reservationRoom: { include: { nightRates: { where: { night: bd } }, reservation: { select: { id: true, code: true, status: true, houseUse: true, ownerContractId: true } } } } },
    });
    const zero = nights.filter((n) => {
      const rr = n.reservationRoom!;
      const r = rr.reservation;
      if (r.status !== ReservationStatus.CHECKED_IN && r.status !== ReservationStatus.CHECKED_OUT) return false;
      if (r.houseUse || r.ownerContractId) return false;
      return (rr.nightRates[0]?.rate ?? rr.ratePerNight) <= 0n;
    });
    const fmTagged = new Set((await this.prisma.forceMajeureActionLog.findMany({ where: { reservationId: { in: zero.map((n) => n.reservationRoom!.reservation.id) }, action: ForceMajeureAction.DISTRESS_RATE }, select: { reservationId: true } })).map((x) => x.reservationId));
    // Phase 106: đêm miễn phí của đoàn theo hợp đồng (FOC) không phải ngoại lệ
    const focNights = new Set((await this.prisma.groupFocGrant.findMany({ where: { night: bd, reservationRoomId: { in: zero.map((n) => n.reservationRoomId!) } }, select: { reservationRoomId: true } })).map((x) => x.reservationRoomId));
    for (const n of zero) {
      const r = n.reservationRoom!.reservation;
      if (fmTagged.has(r.id) || focNights.has(n.reservationRoomId!)) continue;
      found.push({ rule: 'ZERO_RATE_OCCUPIED', refKey: `${n.reservationRoomId}:${bdIso}`, entity: 'reservation', entityId: r.id, title: `Phòng ${n.room.number} (${r.code}) có khách đêm ${bdIso.split('-').reverse().join('/')} giá 0 ₫`, amount: 0n, detail: { room: n.room.number, reservation: r.code } });
    }

    // 2. Trả phòng quá 24 giờ còn số dư folio (chưa thu, chưa chuyển công nợ, chưa hoàn)
    const since = new Date(now.getTime() - 90 * 864e5);
    const out = await this.prisma.reservation.findMany({
      where: { propertyId: pid, status: ReservationStatus.CHECKED_OUT, checkedOutAt: { lt: new Date(now.getTime() - 24 * 3600_000), gte: since } },
      select: { id: true, code: true, checkedOutAt: true, folios: { select: { id: true, label: true } } },
    });
    const folioIds = out.flatMap((r) => r.folios.filter((f) => f.label !== OTA_COLLECT_LABEL).map((f) => f.id));
    if (folioIds.length) {
      const [lines, pays] = await Promise.all([
        this.prisma.folioLine.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { gross: true } }),
        this.prisma.payment.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { amount: true } }),
      ]);
      const bal = new Map<string, bigint>();
      for (const l of lines) bal.set(l.folioId, (bal.get(l.folioId) ?? 0n) + (l._sum.gross ?? 0n));
      for (const p of pays) bal.set(p.folioId, (bal.get(p.folioId) ?? 0n) - (p._sum.amount ?? 0n));
      for (const r of out) {
        for (const f of r.folios) {
          const b = bal.get(f.id) ?? 0n;
          if (f.label === OTA_COLLECT_LABEL || b === 0n) continue;
          found.push({ rule: 'OPEN_BALANCE_AFTER_CHECKOUT', refKey: f.id, entity: 'folio', entityId: f.id, title: `${r.code} trả phòng ${r.checkedOutAt ? fromDbDate(r.checkedOutAt).split('-').reverse().join('/') : ''} còn ${b > 0n ? 'phải thu' : 'phải hoàn'} ${(b < 0n ? -b : b).toLocaleString('vi-VN')} ₫ (folio "${f.label}")`, amount: b, detail: { reservation: r.code, folioLabel: f.label, balance: b.toString() } });
        }
      }
    }

    // 3. Chia nhỏ giảm trừ / hoàn tiền dưới ngưỡng trong ngày kinh doanh (từ Night Audit trước đến Night Audit này)
    const prev = await this.prisma.nightAudit.findFirst({ where: { propertyId: pid, businessDate: { lt: bd }, status: NightAuditStatus.COMPLETED }, orderBy: { businessDate: 'desc' }, select: { completedAt: true } });
    // lần Night Audit đầu tiên của cơ sở: lấy 36 giờ trước lúc bắt đầu chạy
    const from = prev?.completedAt ?? new Date(na.startedAt.getTime() - 36 * 3600_000);
    const to = na.completedAt ?? now;
    const logs = await this.prisma.auditLog.findMany({ where: { propertyId: pid, at: { gte: from, lte: to }, action: { in: [...SPLIT_ACTIONS, 'fnb.check.discount'] }, actor: { not: null } }, select: { id: true, at: true, actor: true, action: true, entityId: true, after: true } });
    const money = logs.filter((l) => SPLIT_ACTIONS.includes(l.action)).map((l) => {
      const a = (l.after ?? {}) as Record<string, unknown>;
      return { actor: l.actor!, action: l.action, amount: absAmount(a.gross ?? a.amount), ref: l.entityId ?? String(l.id), at: l.at };
    });
    const threshold = splitThreshold();
    for (const s of detectSplits(money, threshold)) {
      found.push({ rule: 'SPLIT_ACTION', refKey: `${nightAuditId}:${s.actor}`, entity: 'user', entityId: null, title: `${s.actor}: ${s.count} lần giảm trừ / hoàn, mỗi lần dưới ${threshold.toLocaleString('vi-VN')} ₫, tổng ${s.total.toLocaleString('vi-VN')} ₫`, amount: s.total, detail: { actor: s.actor, threshold: threshold.toString(), items: s.items.map((i) => ({ action: i.action, amount: i.amount.toString(), ref: i.ref, at: i.at.toISOString() })) } });
    }
    const disc = logs.filter((l) => l.action === 'fnb.check.discount').map((l) => ({ actor: l.actor!, bp: Number(((l.after ?? {}) as Record<string, unknown>).discountBp ?? 0), ref: l.entityId ?? String(l.id) }));
    for (const d of detectNearCapDiscounts(disc, FNB_STAFF_MAX_DISCOUNT_PCT)) {
      found.push({ rule: 'SPLIT_DISCOUNT', refKey: `${nightAuditId}:${d.actor}`, entity: 'user', entityId: null, title: `${d.actor}: ${d.refs.length} bill giảm giá sát mức tối đa ${FNB_STAFF_MAX_DISCOUNT_PCT}% không cần duyệt`, amount: null, detail: { actor: d.actor, checks: d.refs } });
    }

    // Ghi: phát hiện đã có (còn mở hoặc đã giải trình) thì không tạo lại
    const existing = new Set((await this.prisma.auditException.findMany({ where: { OR: found.map((f) => ({ rule: f.rule, refKey: f.refKey })) }, select: { rule: true, refKey: true } })).map((x) => `${x.rule}|${x.refKey}`));
    const fresh = found.filter((f) => !existing.has(`${f.rule}|${f.refKey}`));
    if (fresh.length) await this.prisma.auditException.createMany({ data: fresh.map((f) => ({ ...f, detail: (f.detail ?? {}) as Prisma.InputJsonValue, nightAuditId, propertyId: pid, businessDate: bd })), skipDuplicates: true });
    const openCount = await this.prisma.auditException.count({ where: { propertyId: pid, status: AuditExceptionStatus.OPEN } });
    await this.prisma.nightAudit.update({ where: { id: nightAuditId }, data: { exceptionCount: fresh.length } });
    const byRule = Object.fromEntries(Object.keys(EXCEPTION_RULE_VI).map((k) => [k, fresh.filter((f) => f.rule === k).length]));
    if (fresh.length) {
      await this.hooks?.enqueue('audit.digest', process.env.AUDIT_DIGEST_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL, { kind: 'audit.digest', severity: byRule.SPLIT_ACTION || byRule.OPEN_BALANCE_AFTER_CHECKOUT ? 'HIGH' : 'MEDIUM', propertyId: pid, businessDate: bdIso, title: `Night Audit ${pid} ${bdIso.split('-').reverse().join('/')}: ${fresh.length} ngoại lệ mới, ${openCount} đang mở`, newExceptions: fresh.length, open: openCount, byRule }).catch(() => undefined);
    }
    return { nightAuditId, businessDate: bdIso, created: fresh.length, open: openCount, byRule };
  }

  async list(propertyId: string, q: { status?: AuditExceptionStatus; date?: IsoDate }) {
    const rows = await this.prisma.auditException.findMany({ where: { propertyId, ...(q.status ? { status: q.status } : {}), ...(q.date ? { businessDate: toDbDate(q.date) } : {}) }, orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }], take: 300 });
    return rows.map((r) => ({ ...r, businessDate: fromDbDate(r.businessDate), amount: r.amount?.toString() ?? null, ruleLabel: EXCEPTION_RULE_VI[r.rule] ?? r.rule }));
  }

  async clear(propertyId: string, id: string, note: string, u: AuthUser) {
    const r = await this.prisma.auditException.findUnique({ where: { id } });
    if (!r || r.propertyId !== propertyId) throw new NotFoundException('Không có ngoại lệ ở cơ sở này');
    if (r.status === AuditExceptionStatus.CLEARED) return r;
    const n = note.trim();
    if (n.length < 10) throw new BadRequestException('Ghi giải trình (ít nhất 10 ký tự)');
    // người bị nêu tên trong ngoại lệ chia nhỏ không tự giải trình cho mình
    const actor = ((r.detail ?? {}) as Record<string, unknown>).actor;
    if (actor && actor === u.username) throw new BadRequestException('Không tự giải trình ngoại lệ của chính mình: nhờ quản lý khác');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.auditException.update({ where: { id }, data: { status: AuditExceptionStatus.CLEARED, clearedBy: u.username, clearedAt: new Date(), clearNote: n } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'audit_exception.clear', entity: 'audit_exception', entityId: id, after: { rule: r.rule, note: n } });
      return out;
    });
  }
}
