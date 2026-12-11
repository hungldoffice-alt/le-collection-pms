import { BadRequestException } from '@nestjs/common';
import { RoomKind, RoomNightKind, type PrismaClient } from '@lc/db';
import { addDays, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { TableData } from '../common/xlsx';
import { planNightlyRates } from '../rates/pricing';

/**
 * Quản trị doanh thu đơn giản (RMS, học từ ASTA): gợi ý giá theo công suất đã bán, lượng đặt mới 7 ngày qua và số ngày còn lại.
 * Chỉ gợi ý, không tự đổi giá: người làm giá tự áp ở Lịch giá (mọi thay đổi vào "Lịch sử thay đổi giá").
 * Quy tắc minh bạch, dễ giải thích cho nhân viên; chưa có giá đối thủ (cần nguồn dữ liệu).
 */
type Out = Omit<TableData, 'title'>;
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
const round10k = (v: number) => Math.round(v / 10_000) * 10_000;

/** Bậc điều chỉnh giá. Trả về % điều chỉnh và lý do. Xuất ra để kiểm thử. */
export function suggestStep(occ: number, pickupShare: number, leadDays: number): { pct: number; reason: string } {
  let p = 0;
  const why: string[] = [];
  if (occ >= 90) { p = 20; why.push('công suất ≥ 90%'); }
  else if (occ >= 80) { p = 12; why.push('công suất ≥ 80%'); }
  else if (occ >= 65) { p = 6; why.push('công suất ≥ 65%'); }
  else if (leadDays <= 7 && occ < 30) { p = -10; why.push('còn ≤ 7 ngày, công suất < 30%'); }
  else if (leadDays <= 14 && occ < 40) { p = -5; why.push('còn ≤ 14 ngày, công suất < 40%'); }
  if (pickupShare >= 25 && p >= 0) { p += 5; why.push('đặt mới 7 ngày qua ≥ 25% số phòng'); }
  return { pct: p, reason: why.join('; ') || 'giữ giá' };
}

export async function rateSuggestions(db: PrismaClient, pid: string, from: IsoDate, to: IsoDate, today: IsoDate): Promise<Out> {
  if (Date.parse(to) - Date.parse(from) > 62 * 864e5) throw new BadRequestException('Gợi ý giá tối đa 2 tháng mỗi lần');
  const [types, plans, nights] = await Promise.all([
    db.roomType.findMany({ where: { propertyId: pid, rooms: { some: { isActive: true, kind: { not: RoomKind.WHOLE_VILLA } } } }, include: { _count: { select: { rooms: { where: { isActive: true, kind: { not: RoomKind.WHOLE_VILLA } } } } } }, orderBy: { code: 'asc' } }),
    db.ratePlan.findMany({ where: { propertyId: pid, isActive: true }, orderBy: [{ sort: 'asc' }, { code: 'asc' }], select: { id: true, code: true } }),
    db.roomNight.findMany({
      where: { propertyId: pid, night: { gte: toDbDate(from), lte: toDbDate(to) }, room: { isActive: true, kind: { not: RoomKind.WHOLE_VILLA } } },
      select: { night: true, kind: true, createdAt: true, room: { select: { roomTypeId: true } }, reservationRoom: { select: { ratePerNight: true, nightRates: { select: { night: true, rate: true } } } } },
    }),
  ]);
  const plan = plans.find((p) => p.code === 'BAR') ?? plans[0];
  const dates: IsoDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  const week = Date.now() - 7 * 864e5;
  const rows = [];
  let up = 0;
  let down = 0;
  for (const t of types) {
    const prices = plan ? await planNightlyRates(db as never, plan.id, t.id, dates) : dates.map((night) => ({ night, rate: t.baseRate, seasonal: false }));
    for (const [i, d] of dates.entries()) {
      const ns = nights.filter((n) => n.room.roomTypeId === t.id && fromDbDate(n.night) === d);
      const ooo = ns.filter((n) => n.kind === RoomNightKind.OUT_OF_ORDER).length;
      const sold = ns.filter((n) => n.kind === RoomNightKind.OCCUPIED);
      const rooms = Math.max(0, t._count.rooms - ooo);
      const pickup = sold.filter((n) => n.createdAt.getTime() >= week).length;
      const revenue = sold.reduce((a, n) => a + Number(n.reservationRoom?.nightRates.find((x) => fromDbDate(x.night) === d)?.rate ?? n.reservationRoom?.ratePerNight ?? 0n), 0);
      const occ = pct(sold.length, rooms);
      const lead = Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
      const s = suggestStep(occ, pct(pickup, rooms), lead);
      const price = Number(prices[i].rate);
      // không gợi ý thấp hơn 70% giá cơ bản của hạng phòng
      const floor = Number(t.baseRate) * 0.7;
      const suggested = s.pct === 0 ? price : Math.max(round10k(price * (1 + s.pct / 100)), round10k(floor));
      if (suggested > price) up++;
      if (suggested < price) down++;
      rows.push({
        date: d, wd: WD[new Date(d + 'T00:00:00Z').getUTCDay()], type: t.code, rooms, sold: sold.length, occ, pickup,
        adr: sold.length ? BigInt(Math.round(revenue / sold.length)) : 0n, revpar: rooms ? BigInt(Math.round(revenue / rooms)) : 0n,
        price: BigInt(price), suggested: BigInt(suggested), change: price ? pct(suggested - price, price) : 0, reason: s.reason,
      });
    }
  }
  rows.sort((a, b) => (a.date === b.date ? a.type.localeCompare(b.type) : a.date < b.date ? -1 : 1));
  return {
    subtitle: `Giá hiện tại theo ${plan ? `bảng giá ${plan.code}` : 'giá cơ bản hạng phòng'} · ${up} ngày-hạng nên tăng, ${down} nên giảm · chỉ là gợi ý, áp giá ở Lịch giá`,
    columns: [
      { key: 'date', label: 'Ngày', type: 'date' }, { key: 'wd', label: 'Thứ' }, { key: 'type', label: 'Hạng phòng' }, { key: 'rooms', label: 'Phòng bán được', type: 'int' },
      { key: 'sold', label: 'Đã bán', type: 'int' }, { key: 'occ', label: 'Công suất %', type: 'percent' }, { key: 'pickup', label: 'Đặt mới 7 ngày', type: 'int' },
      { key: 'adr', label: 'ADR trên sổ', type: 'money' }, { key: 'revpar', label: 'RevPAR trên sổ', type: 'money' },
      { key: 'price', label: 'Giá hiện tại', type: 'money' }, { key: 'suggested', label: 'Giá gợi ý', type: 'money' }, { key: 'change', label: 'Thay đổi %', type: 'percent' }, { key: 'reason', label: 'Lý do' },
    ],
    rows,
    totals: null,
  };
}

/**
 * Hiệu quả doanh thu phòng: công suất, ADR, RevPAR từng ngày so với cùng thứ năm trước (364 ngày trước, cùng thứ trong tuần).
 * Ngày đã qua là số thực tế; ngày tới là số đã có trên sổ.
 */
export async function revenuePace(db: PrismaClient, pid: string, from: IsoDate, to: IsoDate, today: IsoDate): Promise<Out> {
  if (Date.parse(to) - Date.parse(from) > 92 * 864e5) throw new BadRequestException('Tối đa 3 tháng mỗi lần');
  const lyFrom = addDays(from, -364);
  const lyTo = addDays(to, -364);
  const rooms = await db.room.count({ where: { propertyId: pid, isActive: true, kind: { not: RoomKind.WHOLE_VILLA } } });
  const load = (a: IsoDate, b: IsoDate) =>
    db.roomNight.findMany({
      where: { propertyId: pid, night: { gte: toDbDate(a), lte: toDbDate(b) }, room: { kind: { not: RoomKind.WHOLE_VILLA } }, OR: [{ kind: RoomNightKind.OUT_OF_ORDER }, { kind: RoomNightKind.OCCUPIED, reservationRoom: { reservation: { status: { in: ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'TENTATIVE'] } } } }] },
      select: { night: true, kind: true, reservationRoom: { select: { ratePerNight: true, nightRates: { select: { night: true, rate: true } } } } },
    });
  const [cur, ly] = await Promise.all([load(from, to), load(lyFrom, lyTo)]);
  const stat = (ns: typeof cur, d: IsoDate) => {
    const xs = ns.filter((n) => fromDbDate(n.night) === d);
    const ooo = xs.filter((n) => n.kind === RoomNightKind.OUT_OF_ORDER).length;
    const sold = xs.filter((n) => n.kind === RoomNightKind.OCCUPIED);
    const rev = sold.reduce((a, n) => a + Number(n.reservationRoom?.nightRates.find((x) => fromDbDate(x.night) === d)?.rate ?? n.reservationRoom?.ratePerNight ?? 0n), 0);
    const avail = Math.max(0, rooms - ooo);
    return { sold: sold.length, avail, rev, occ: pct(sold.length, avail), adr: sold.length ? Math.round(rev / sold.length) : 0, revpar: avail ? Math.round(rev / avail) : 0 };
  };
  const rows = [];
  const tot = { sold: 0, avail: 0, rev: 0, lySold: 0, lyAvail: 0, lyRev: 0 };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const a = stat(cur, d);
    const b = stat(ly, addDays(d, -364));
    tot.sold += a.sold; tot.avail += a.avail; tot.rev += a.rev; tot.lySold += b.sold; tot.lyAvail += b.avail; tot.lyRev += b.rev;
    rows.push({
      date: d, kind: d < today ? 'Thực tế' : 'Trên sổ', occ: a.occ, adr: BigInt(a.adr), revpar: BigInt(a.revpar),
      lyOcc: b.occ, lyAdr: BigInt(b.adr), lyRevpar: BigInt(b.revpar), revparDiff: b.revpar ? pct(a.revpar - b.revpar, b.revpar) : null,
    });
  }
  const adr = tot.sold ? Math.round(tot.rev / tot.sold) : 0;
  const revpar = tot.avail ? Math.round(tot.rev / tot.avail) : 0;
  const lyRevpar = tot.lyAvail ? Math.round(tot.lyRev / tot.lyAvail) : 0;
  return {
    subtitle: 'Doanh thu theo giá trên đặt phòng (gồm phí phục vụ và VAT); cùng kỳ là cùng thứ năm trước',
    columns: [
      { key: 'date', label: 'Ngày', type: 'date' }, { key: 'kind', label: 'Số liệu' }, { key: 'occ', label: 'Công suất %', type: 'percent' }, { key: 'adr', label: 'ADR', type: 'money' }, { key: 'revpar', label: 'RevPAR', type: 'money' },
      { key: 'lyOcc', label: 'Công suất cùng kỳ %', type: 'percent' }, { key: 'lyAdr', label: 'ADR cùng kỳ', type: 'money' }, { key: 'lyRevpar', label: 'RevPAR cùng kỳ', type: 'money' }, { key: 'revparDiff', label: 'RevPAR so cùng kỳ %', type: 'percent' },
    ],
    rows,
    totals: {
      date: 'Cả kỳ', occ: pct(tot.sold, tot.avail), adr: BigInt(adr), revpar: BigInt(revpar),
      lyOcc: pct(tot.lySold, tot.lyAvail), lyAdr: BigInt(tot.lySold ? Math.round(tot.lyRev / tot.lySold) : 0), lyRevpar: BigInt(lyRevpar), revparDiff: lyRevpar ? pct(revpar - lyRevpar, lyRevpar) : null,
    },
  };
}
