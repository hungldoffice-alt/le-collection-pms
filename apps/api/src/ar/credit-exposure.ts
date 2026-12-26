import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { FolioStatus, ReservationStatus } from '@lc/db';
import { evaluateExposure, fromDbDate, nightsBetween, type ExposureParts, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { agentOutstandingTx } from './ar-invoice';
import { cancelledReceiptsTx } from './ar-receipt';

/** Ngưỡng cảnh báo sắp chạm hạn mức (phần vạn), mặc định 80% */
export const exposureWarnBp = () => {
  const v = Number(process.env.CREDIT_EXPOSURE_WARN_PCT);
  return Math.round((Number.isFinite(v) && v > 0 && v <= 100 ? v : 80) * 100);
};

type ResRow = {
  id: string; code: string; status: ReservationStatus; propertyId: string; checkIn: Date; checkOut: Date;
  property: { businessDate: Date };
  guest: { fullName: string };
  rooms: { ratePerNight: bigint; extraBeds: number; extraBedRate: bigint; nightRates: { night: Date; rate: bigint }[] }[];
  folios: { id: string }[];
};

/** Tiền phòng các đêm từ ngày kinh doanh của cơ sở trở đi (chưa ghi folio): giá từng đêm nếu có, không thì giá đặt; cộng giường phụ */
function unpostedValue(r: ResRow) {
  const bd = fromDbDate(r.property.businessDate);
  const ci = fromDbDate(r.checkIn);
  const from = (ci > bd ? ci : bd) as IsoDate;
  const nights = nightsBetween(from, fromDbDate(r.checkOut));
  let v = 0n;
  for (const rm of r.rooms) {
    const by = new Map(rm.nightRates.map((n) => [fromDbDate(n.night), n.rate]));
    for (const n of nights) v += (by.get(n) ?? rm.ratePerNight) + rm.extraBedRate * BigInt(rm.extraBeds);
  }
  return { value: v, nights: nights.length };
}

/**
 * Phase 146: dư nợ tín dụng tổng của đối tác trên mọi cơ sở.
 * - ar: hoá đơn công nợ chưa thu − tiền đã thu chưa cấn trừ
 * - inHouse: số dư dương các folio đang mở của khách đang ở thuộc đối tác
 * - future: tiền phòng chưa ghi của đặt phòng đã xác nhận / đang ở (đêm từ ngày kinh doanh), trừ tiền cọc / tiền đã thu trên folio
 */
export async function agentExposureTx(tx: Tx, agentId: string) {
  const outstanding = await agentOutstandingTx(tx, agentId);
  // phiếu thu đã huỷ (chứng từ đã đảo) không còn là tiền thu chưa cấn trừ
  const dead = await cancelledReceiptsTx(tx, { agentId });
  const receipts = (await tx.arReceipt.findMany({ where: { agentId }, select: { id: true, amount: true, allocations: { where: { unappliedAt: null }, select: { amount: true, receiptAmount: true } } } })).filter((r) => !dead.has(r.id));
  const unapplied = receipts.reduce((s, r) => {
    const used = r.allocations.reduce((a, x) => a + (x.receiptAmount ?? x.amount), 0n);
    return s + (r.amount > used ? r.amount - used : 0n);
  }, 0n);
  const res: ResRow[] = await tx.reservation.findMany({
    where: { agentId, houseUse: false, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN] } },
    select: {
      id: true, code: true, status: true, propertyId: true, checkIn: true, checkOut: true,
      property: { select: { businessDate: true } },
      guest: { select: { fullName: true } },
      rooms: { select: { ratePerNight: true, extraBeds: true, extraBedRate: true, nightRates: { select: { night: true, rate: true } } } },
      folios: { where: { status: FolioStatus.OPEN }, select: { id: true } },
    },
    orderBy: { checkIn: 'asc' },
  });
  const folioIds = res.flatMap((r) => r.folios.map((f) => f.id));
  const [lines, pays] = folioIds.length
    ? await Promise.all([
        tx.folioLine.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { gross: true } }),
        tx.payment.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { amount: true } }),
      ])
    : [[], []];
  const charged = new Map(lines.map((l) => [l.folioId, l._sum.gross ?? 0n]));
  const paid = new Map(pays.map((p) => [p.folioId, p._sum.amount ?? 0n]));
  let inHouse = 0n;
  let future = 0n;
  const rows = res.map((r) => {
    const balance = r.folios.reduce((s, f) => s + (charged.get(f.id) ?? 0n) - (paid.get(f.id) ?? 0n), 0n);
    const u = unpostedValue(r);
    // tiền cọc / đã thu vượt phần đã ghi (số dư âm) trừ vào đêm chưa ghi
    const fut = u.value + (balance < 0n ? balance : 0n);
    const ih = r.status === ReservationStatus.CHECKED_IN && balance > 0n ? balance : 0n;
    const fu = fut > 0n ? fut : 0n;
    inHouse += ih;
    future += fu;
    return { id: r.id, code: r.code, status: r.status, propertyId: r.propertyId, guest: r.guest.fullName, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), unpostedNights: u.nights, unpostedValue: u.value, folioBalance: balance, inHouse: ih, future: fu };
  });
  const parts: ExposureParts = { ar: outstanding - unapplied, inHouse, future };
  return { parts, outstanding, unapplied, reservations: rows };
}

/**
 * Chặn đặt phòng trả sau mới của đối tác có hạn mức khi dư nợ tổng (đã gồm đặt phòng vừa tạo trong cùng giao dịch) vượt hạn mức.
 * Quản trị cho vượt có thời hạn (ar/accounts/:id/credit-override, có lý do) thì bỏ qua. Khoá theo đối tác để hai lệnh đặt
 * đồng thời không cùng lọt.
 */
export async function assertCreditExposureTx(tx: Tx, agentId: string, what = 'nhận đặt phòng trả sau mới') {
  const a = await tx.salesAgent.findUnique({ where: { id: agentId }, select: { name: true, creditLimit: true, creditOverrideUntil: true } });
  if (!a || a.creditLimit === null) return null;
  if (a.creditOverrideUntil && a.creditOverrideUntil > new Date()) return null;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ar-agent:' + agentId}))`;
  const e = await agentExposureTx(tx, agentId);
  const ev = evaluateExposure(e.parts, a.creditLimit, exposureWarnBp());
  if (ev.status !== 'OVER') return ev;
  const f = (v: bigint) => (v > 0n ? v : 0n).toLocaleString('vi-VN');
  throw new ConflictException({
    code: 'CREDIT_EXPOSURE_EXCEEDED',
    message: `${a.name} vượt hạn mức tín dụng ${a.creditLimit.toLocaleString('vi-VN')} ₫: dư nợ tổng ${ev.total.toLocaleString('vi-VN')} ₫ (công nợ chưa thu ${f(e.parts.ar)}, khách đang ở ${f(e.parts.inHouse)}, đặt phòng sắp tới ${f(e.parts.future)}). Không ${what}: thu cọc / thu nợ trước, hoặc quản trị cho vượt có thời hạn.`,
    exposure: { total: ev.total.toString(), limit: a.creditLimit.toString(), ar: e.parts.ar.toString(), inHouse: e.parts.inHouse.toString(), future: e.parts.future.toString() },
  });
}

const VIEW = ['MANAGER', 'ACCOUNTANT', 'SALES'] as const;

@Injectable()
export class CreditExposureService {
  constructor(private readonly prisma: PrismaService) {}

  private chain(u: AuthUser) {
    // dư nợ tính trên mọi cơ sở: chỉ tài khoản cấp chuỗi (hoặc quản trị) xem được
    if (!u.roles.some((r) => r.role === 'ADMIN' || (r.propertyId === null && (VIEW as readonly string[]).includes(r.role)))) {
      throw new ForbiddenException('Dư nợ tín dụng tổng tính trên mọi cơ sở: chỉ tài khoản cấp chuỗi (quản lý, kế toán, kinh doanh) xem được');
    }
  }

  /** Mọi đối tác đang hoạt động có hạn mức hoặc có dư nợ */
  async list(u: AuthUser) {
    this.chain(u);
    const agents = await this.prisma.salesAgent.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true, kind: true, creditLimit: true, creditOverrideUntil: true, creditOverrideReason: true }, orderBy: { name: 'asc' } });
    const warn = exposureWarnBp();
    const out = [];
    for (const a of agents) {
      const e = await agentExposureTx(this.prisma as unknown as Tx, a.id);
      const ev = evaluateExposure(e.parts, a.creditLimit, warn);
      if (a.creditLimit === null && ev.total === 0n) continue;
      out.push({
        id: a.id, code: a.code, name: a.name, kind: a.kind,
        limit: a.creditLimit?.toString() ?? null,
        ar: e.parts.ar.toString(), inHouse: e.parts.inHouse.toString(), future: e.parts.future.toString(),
        total: ev.total.toString(), available: ev.available?.toString() ?? null, usedBp: ev.usedBp, status: ev.status,
        override: a.creditOverrideUntil && a.creditOverrideUntil > new Date() ? { until: a.creditOverrideUntil, reason: a.creditOverrideReason } : null,
        reservations: e.reservations.length,
      });
    }
    const rank = { OVER: 0, WARN: 1, OK: 2, NO_LIMIT: 3 } as const;
    out.sort((x, y) => rank[x.status] - rank[y.status] || (y.usedBp ?? 0) - (x.usedBp ?? 0));
    return { warnPct: warn / 100, items: out };
  }

  async detail(agentId: string, u: AuthUser) {
    this.chain(u);
    const a = await this.prisma.salesAgent.findUnique({ where: { id: agentId }, select: { id: true, code: true, name: true, creditLimit: true, creditOverrideUntil: true, creditOverrideReason: true, creditOverrideBy: true } });
    if (!a) throw new NotFoundException('Không có đối tác');
    const e = await agentExposureTx(this.prisma as unknown as Tx, agentId);
    const ev = evaluateExposure(e.parts, a.creditLimit, exposureWarnBp());
    const props = await this.prisma.property.findMany({ select: { id: true, name: true } });
    const pname = new Map(props.map((p) => [p.id, p.name]));
    return {
      agent: { ...a, creditLimit: a.creditLimit?.toString() ?? null },
      outstanding: e.outstanding.toString(), unapplied: e.unapplied.toString(),
      ar: e.parts.ar.toString(), inHouse: e.parts.inHouse.toString(), future: e.parts.future.toString(),
      total: ev.total.toString(), available: ev.available?.toString() ?? null, usedBp: ev.usedBp, status: ev.status,
      reservations: e.reservations.map((r) => ({ ...r, property: pname.get(r.propertyId) ?? r.propertyId, unpostedValue: r.unpostedValue.toString(), folioBalance: r.folioBalance.toString(), inHouse: r.inHouse.toString(), future: r.future.toString() })),
    };
  }
}
