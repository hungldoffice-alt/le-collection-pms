import { ForceMajeureAction, ReconfirmStatus, ReservationStatus } from '@lc/db';
import { addDays, channelKindOf, DEFAULT_NOSHOW_PROB, fromDbDate, guaranteeOf, nightsBetween, noShowCushion, noShowRisk, toDbDate, type GuaranteeKind, type IsoDate, type NoShowFactor, type NoShowProb, type NoShowTierCode } from '@lc/shared';
import type { PrismaService, Tx } from '../prisma/prisma.service';

type Db = Tx | PrismaService;

const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) && v >= 0 ? v : d;
};
/** Ngưỡng bậc rủi ro (điểm): mặc định vừa từ 25, cao từ 50 */
export const noShowCuts = () => ({ medium: envNum('NOSHOW_MEDIUM_SCORE', 25), high: envNum('NOSHOW_HIGH_SCORE', 50) });
/** Xác suất không đến theo bậc (%), quản lý chỉnh theo số liệu thực của cơ sở */
export const noShowProb = (): NoShowProb => ({
  LOW: Math.min(100, envNum('NOSHOW_PROB_LOW_PCT', DEFAULT_NOSHOW_PROB.LOW)),
  MEDIUM: Math.min(100, envNum('NOSHOW_PROB_MEDIUM_PCT', DEFAULT_NOSHOW_PROB.MEDIUM)),
  HIGH: Math.min(100, envNum('NOSHOW_PROB_HIGH_PCT', DEFAULT_NOSHOW_PROB.HIGH)),
});
/** Ngày theo giờ Việt Nam của một thời điểm (thời gian đặt trước tính theo ngày lịch tại cơ sở) */
const vnDay = (d: Date): IsoDate => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const dayDiff = (a: IsoDate, b: IsoDate) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);

export interface ReservationRisk {
  id: string;
  code: string;
  propertyId: string;
  guestId: string;
  guestName: string;
  channel: string;
  checkIn: IsoDate;
  checkOut: IsoDate;
  overbooked: boolean;
  /** số phòng theo hạng: phòng đã xếp (theo hạng của phòng) hoặc số phòng bán vượt chưa xếp */
  rooms: { roomTypeId: string; count: number }[];
  roomTotal: bigint;
  paid: bigint;
  guarantee: GuaranteeKind;
  leadDays: number;
  priorNoShows: number;
  reconfirmed: boolean;
  reconfirmStatus: ReconfirmStatus | null;
  score: number;
  tier: NoShowTierCode;
  factors: NoShowFactor[];
}

const SELECT = {
  id: true, code: true, propertyId: true, guestId: true, channel: true, checkIn: true, checkOut: true, createdAt: true, agentId: true, otaCollect: true,
  overbooked: true, overbookRate: true, waitlistRoomTypeId: true, waitlistRooms: true,
  guest: { select: { fullName: true } },
  rooms: { select: { ratePerNight: true, room: { select: { roomTypeId: true } } } },
  folios: { select: { id: true } },
  reconfirmations: { select: { checkIn: true, status: true } },
} as const;

/**
 * Phase 118: điểm rủi ro không đến của các đặt phòng (đã xác nhận, chưa nhận phòng). Chỉ dùng dữ liệu PMS:
 * tiền đã trả trên folio (gồm dòng huỷ thu âm), OTA thu hộ, công nợ đại lý, loại nguồn đặt trong danh mục,
 * số ngày đặt trước (theo ngày Việt Nam), số lần không đến trước đây của khách (bỏ lần được miễn phí do bất khả kháng)
 * và kết quả gọi xác nhận lại cho đúng ngày đến hiện tại (đổi ngày đến thì phải xác nhận lại).
 */
export async function reservationRisks(db: Db, where: { ids?: string[]; propertyId?: string; checkInFrom?: IsoDate; checkInTo?: IsoDate; staysFrom?: IsoDate; staysTo?: IsoDate }): Promise<ReservationRisk[]> {
  const rows = await db.reservation.findMany({
    where: {
      status: ReservationStatus.CONFIRMED,
      houseUse: false,
      ...(where.ids ? { id: { in: where.ids } } : {}),
      ...(where.propertyId ? { propertyId: where.propertyId } : {}),
      ...(where.checkInFrom || where.checkInTo ? { checkIn: { ...(where.checkInFrom ? { gte: toDbDate(where.checkInFrom) } : {}), ...(where.checkInTo ? { lte: toDbDate(where.checkInTo) } : {}) } } : {}),
      ...(where.staysFrom && where.staysTo ? { checkIn: { lt: toDbDate(where.staysTo) }, checkOut: { gt: toDbDate(where.staysFrom) } } : {}),
    },
    select: SELECT,
    orderBy: [{ checkIn: 'asc' }, { code: 'asc' }],
  });
  if (!rows.length) return [];
  const folioIds = rows.flatMap((r) => r.folios.map((f) => f.id));
  const guestIds = [...new Set(rows.map((r) => r.guestId))];
  const props = [...new Set(rows.map((r) => r.propertyId))];
  const [paidRows, sources, noShows] = await Promise.all([
    db.payment.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { amount: true } }),
    db.bookingSource.findMany({ where: { propertyId: { in: props } }, select: { propertyId: true, name: true, kind: true } }),
    db.reservation.groupBy({
      by: ['guestId'],
      where: { guestId: { in: guestIds }, status: ReservationStatus.NO_SHOW, forceMajeureActions: { none: { action: ForceMajeureAction.WAIVE_FEE } } },
      _count: { _all: true },
    }),
  ]);
  const paidByFolio = new Map(paidRows.map((p) => [p.folioId, p._sum.amount ?? 0n]));
  const kindOf = new Map(sources.map((s) => [`${s.propertyId}|${s.name}`, s.kind as string]));
  const prior = new Map(noShows.map((n) => [n.guestId, n._count._all]));
  const cuts = noShowCuts();
  return rows.map((r) => {
    const checkIn = fromDbDate(r.checkIn);
    const checkOut = fromDbDate(r.checkOut);
    const nights = nightsBetween(checkIn, checkOut).length;
    const rooms = new Map<string, number>();
    let roomTotal = 0n;
    if (r.overbooked && r.waitlistRoomTypeId) {
      const n = r.waitlistRooms ?? 1;
      rooms.set(r.waitlistRoomTypeId, n);
      roomTotal = (r.overbookRate ?? 0n) * BigInt(nights) * BigInt(n);
    } else {
      for (const x of r.rooms) {
        rooms.set(x.room.roomTypeId, (rooms.get(x.room.roomTypeId) ?? 0) + 1);
        roomTotal += x.ratePerNight * BigInt(nights);
      }
    }
    const paid = r.folios.reduce((a, f) => a + (paidByFolio.get(f.id) ?? 0n), 0n);
    const guarantee = guaranteeOf({ otaCollect: r.otaCollect, paid, roomTotal, agentCredit: r.agentId !== null });
    const leadDays = Math.max(0, dayDiff(vnDay(r.createdAt), checkIn));
    const rc = r.reconfirmations.find((x) => fromDbDate(x.checkIn) === checkIn) ?? null;
    const reconfirmed = rc?.status === ReconfirmStatus.CONFIRMED;
    const priorNoShows = prior.get(r.guestId) ?? 0;
    const risk = noShowRisk({ guarantee, channelKind: channelKindOf(r.channel, kindOf.get(`${r.propertyId}|${r.channel}`)), leadDays, priorNoShows, reconfirmed }, cuts);
    return {
      id: r.id, code: r.code, propertyId: r.propertyId, guestId: r.guestId, guestName: r.guest.fullName, channel: r.channel, checkIn, checkOut, overbooked: r.overbooked,
      rooms: [...rooms].map(([roomTypeId, count]) => ({ roomTypeId, count })), roomTotal, paid, guarantee, leadDays, priorNoShows, reconfirmed,
      reconfirmStatus: rc?.status ?? null, score: risk.score, tier: risk.tier, factors: risk.factors,
    };
  });
}

/**
 * Số phòng dự kiến khách không đến theo hạng × đêm (làm tròn xuống) cho [from, to): đặt phòng đã xác nhận chưa nhận phòng,
 * mỗi phòng góp xác suất theo bậc rủi ro. Giới hạn bán vượt không được vượt số này (Phase 118).
 */
export async function noShowForecast(db: Db, propertyId: string, from: IsoDate, to: IsoDate, roomTypeId?: string) {
  const risks = await reservationRisks(db, { propertyId, staysFrom: from, staysTo: to });
  const buckets = new Map<string, { tier: NoShowTierCode; rooms: number }[]>();
  for (const r of risks) {
    for (const n of nightsBetween(r.checkIn, r.checkOut)) {
      if (n < from || n >= to) continue;
      for (const x of r.rooms) {
        if (roomTypeId && x.roomTypeId !== roomTypeId) continue;
        const k = `${x.roomTypeId}|${n}`;
        const list = buckets.get(k) ?? [];
        list.push({ tier: r.tier, rooms: x.count });
        buckets.set(k, list);
      }
    }
  }
  const prob = noShowProb();
  const out = new Map<string, { expected: number; cushion: number }>();
  for (const [k, list] of buckets) out.set(k, noShowCushion(list, prob));
  return out;
}

/** Bán vượt bị giới hạn theo dự báo không đến (mặc định bật; OVERBOOK_NOSHOW_CAP=off giữ cách cũ: chỉ giới hạn do quản lý đặt) */
export const noShowCapOn = () => (process.env.OVERBOOK_NOSHOW_CAP ?? 'on').toLowerCase() !== 'off';

/** Khoảng ngày quét gọi xác nhận lại: từ ngày kinh doanh tới NOSHOW_RECONFIRM_DAYS ngày tới (mặc định 2) */
export const reconfirmWindow = (bd: IsoDate) => ({ from: bd, to: addDays(bd, envNum('NOSHOW_RECONFIRM_DAYS', 2)) });
