import { CashForecastService } from '../finance/cash-forecast.service';
import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, PropertyStatus, Role } from '@lc/db';
import { addDays, NON_REVENUE_DEPARTMENTS, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can } from '../auth/auth.types';
import { SELLABLE_ROOM } from '../common/sellable';
import { PrismaService } from '../prisma/prisma.service';

const LIVE = ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const div = (a: bigint, b: number) => (b ? (a + BigInt(Math.floor(b / 2))) / BigInt(b) : 0n);
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;

/** Nhóm doanh thu cho TRevPAR */
const STREAM: Record<string, string> = { ROOMS: 'Phòng', FB: 'Ăn uống', MINIBAR: 'Ăn uống', SPA: 'Spa' };
export const streamOf = (usali: string, dept: string) => (dept === 'TRANSFER' ? 'Đưa đón' : dept === 'LAUNDRY' ? 'Giặt là' : STREAM[usali] ?? 'Khác');
export const METHOD: Record<string, string> = { CASH: 'Tiền mặt', VIETQR: 'VietQR', BANK_TRANSFER: 'Chuyển khoản', CARD: 'Thẻ', EWALLET: 'Ví điện tử', CITY_LEDGER: 'Công nợ OTA / đại lý', GIFT_VOUCHER: 'Phiếu quà tặng', LOYALTY: 'Điểm thưởng' };

type OtbRow = { property_id: string; sold: bigint; ooo: bigint; rev: bigint };

/**
 * Phase 48: bảng điều hành toàn chuỗi.
 * 1. Sổ đặt phòng (OTB) 30 / 60 / 90 ngày tới: đêm phòng, công suất, doanh thu theo giá trên đặt phòng; so với cùng kỳ năm trước
 *    (cùng thứ, 364 ngày trước) tính tại cùng thời điểm năm trước (đặt phòng tạo trước mốc đó).
 * 2. TRevPAR 30 ngày qua: doanh thu thuần (trước phí phục vụ, VAT) của phòng, ăn uống, spa, đưa đón, giặt là, khác / đêm phòng sẵn bán.
 * 3. Tiền thu trong ngày theo hình thức (tiền mặt, VietQR, chuyển khoản, thẻ, công nợ OTA).
 * Chỉ các cơ sở người xem có vai trò quản lý / kế toán.
 */
@Injectable()
export class BiService {
  constructor(private readonly prisma: PrismaService, private readonly cash: CashForecastService) {}

  async executive(u: AuthUser, asOfIn?: string) {
    const asOf = (asOfIn ?? todayVN()) as IsoDate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new BadRequestException('Ngày không hợp lệ');
    const props = (await this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED } }, select: { id: true, name: true, shortName: true, kind: true }, orderBy: { id: 'asc' } }))
      .filter((p) => can(u, [Role.MANAGER, Role.ACCOUNTANT], p.id));
    const ids = props.map((p) => p.id);
    if (!ids.length) return { asOf, properties: [], otb: [], trevpar: null, cash: null };
    const roomCounts = await this.prisma.room.groupBy({ by: ['propertyId'], where: { propertyId: { in: ids }, ...SELLABLE_ROOM }, _count: { _all: true } });
    const rooms = new Map(roomCounts.map((r) => [r.propertyId, r._count._all]));
    const totalRooms = [...rooms.values()].reduce((a, b) => a + b, 0);

    // ---------------------------------------------------------------- 1. OTB
    const otbQuery = (from: IsoDate, to: IsoDate, bookedBefore?: Date) => this.prisma.$queryRaw<OtbRow[]>`
      select rn.property_id,
        count(*) filter (where rn.kind = 'OCCUPIED') as sold,
        count(*) filter (where rn.kind = 'OUT_OF_ORDER') as ooo,
        coalesce(sum(case when rn.kind = 'OCCUPIED' then coalesce(nr.rate, rr.rate_per_night) end), 0)::bigint as rev
      from room_nights rn
      join rooms r on r.id = rn.room_id
      join room_types rt on rt.id = r.room_type_id
      left join reservation_rooms rr on rr.id = rn.reservation_room_id
      left join reservations res on res.id = rr.reservation_id
      left join reservation_night_rates nr on nr.reservation_room_id = rr.id and nr.night = rn.night
      where rn.property_id = any(${ids}) and rn.night >= ${from}::date and rn.night <= ${to}::date
        and r.kind <> 'WHOLE_VILLA' and rt.is_sellable
        and (rn.kind = 'OUT_OF_ORDER' or (rn.kind = 'OCCUPIED' and res.house_use = false and res.status::text = any(${LIVE})
             ${bookedBefore ? Prisma.sql`and res.created_at < ${bookedBefore}` : Prisma.empty}))
      group by rn.property_id`;
    const otb = [];
    for (const days of [30, 60, 90]) {
      const to = addDays(asOf, days - 1);
      const cutoff = new Date(`${addDays(asOf, -364)}T00:00:00+07:00`);
      const [cur, ly] = await Promise.all([otbQuery(asOf, to), otbQuery(addDays(asOf, -364), addDays(to, -364), cutoff)]);
      const sum = (rows: OtbRow[], pid?: string) => {
        const xs = rows.filter((r) => !pid || r.property_id === pid);
        const sold = xs.reduce((a, r) => a + Number(r.sold), 0);
        const ooo = xs.reduce((a, r) => a + Number(r.ooo), 0);
        const rev = xs.reduce((a, r) => a + r.rev, 0n);
        const avail = (pid ? rooms.get(pid) ?? 0 : totalRooms) * days - ooo;
        return { roomNights: sold, available: avail, occupancy: pct(sold, avail), revenue: rev.toString(), adr: div(rev, sold).toString() };
      };
      const c = sum(cur);
      const l = sum(ly);
      otb.push({
        days, from: asOf, to, ...c,
        lastYear: { roomNights: l.roomNights, occupancy: l.occupancy, revenue: l.revenue },
        paceRoomNights: c.roomNights - l.roomNights,
        paceRevenuePct: BigInt(l.revenue) > 0n ? pct(Number(BigInt(c.revenue) - BigInt(l.revenue)), Number(l.revenue)) : null,
        byProperty: props.map((p) => ({ propertyId: p.id, ...sum(cur, p.id), lastYearRoomNights: sum(ly, p.id).roomNights })),
      });
    }

    // ---------------------------------------------------------------- 2. TRevPAR 30 ngày qua
    const tFrom = addDays(asOf, -30);
    const tTo = addDays(asOf, -1);
    const [rev, ooo] = await Promise.all([
      this.prisma.$queryRaw<{ property_id: string; usali_dept: string; department: string; net: bigint }[]>`
        select property_id, usali_dept, department, sum(net)::bigint as net from folio_lines
        where property_id = any(${ids}) and business_date >= ${tFrom}::date and business_date <= ${tTo}::date
          and not (department = any(${[...NON_REVENUE_DEPARTMENTS]}))
        group by property_id, usali_dept, department`,
      this.prisma.$queryRaw<{ property_id: string; n: bigint }[]>`
        select rn.property_id, count(*) as n from room_nights rn join rooms r on r.id = rn.room_id join room_types rt on rt.id = r.room_type_id
        where rn.property_id = any(${ids}) and rn.kind = 'OUT_OF_ORDER' and rn.night >= ${tFrom}::date and rn.night <= ${tTo}::date and r.kind <> 'WHOLE_VILLA' and rt.is_sellable
        group by rn.property_id`,
    ]);
    const streams = ['Phòng', 'Ăn uống', 'Spa', 'Đưa đón', 'Giặt là', 'Khác'];
    const tre = (pid?: string) => {
      const by: Record<string, bigint> = Object.fromEntries(streams.map((s) => [s, 0n]));
      for (const r of rev.filter((x) => !pid || x.property_id === pid)) by[streamOf(r.usali_dept, r.department)] += r.net;
      const total = Object.values(by).reduce((a, b) => a + b, 0n);
      const o = ooo.filter((x) => !pid || x.property_id === pid).reduce((a, x) => a + Number(x.n), 0);
      const avail = (pid ? rooms.get(pid) ?? 0 : totalRooms) * 30 - o;
      return { available: avail, total: total.toString(), trevpar: div(total, avail).toString(), revpar: div(by['Phòng'], avail).toString(), byStream: streams.map((s) => ({ stream: s, amount: by[s].toString() })) };
    };
    const trevpar = { from: tFrom, to: tTo, ...tre(), byProperty: props.map((p) => ({ propertyId: p.id, ...tre(p.id) })) };

    // ---------------------------------------------------------------- 3. Tiền thu trong ngày
    const pays = await this.prisma.$queryRaw<{ property_id: string; method: string; amount: bigint; n: bigint }[]>`
      select property_id, method::text as method, sum(amount)::bigint as amount, count(*) filter (where amount > 0) as n
      from payments where property_id = any(${ids}) and business_date = ${asOf}::date
      group by property_id, method`;
    const methods = Object.keys(METHOD);
    const cashOf = (pid?: string) => {
      const xs = pays.filter((p) => !pid || p.property_id === pid);
      const by = methods.map((m) => ({ method: m, label: METHOD[m], amount: xs.filter((x) => x.method === m).reduce((a, x) => a + x.amount, 0n).toString(), count: xs.filter((x) => x.method === m).reduce((a, x) => a + Number(x.n), 0) }));
      return { total: xs.reduce((a, x) => a + x.amount, 0n).toString(), byMethod: by };
    };
    const cash = { date: asOf, ...cashOf(), byProperty: props.map((p) => ({ propertyId: p.id, ...cashOf(p.id) })) };

    return {
      asOf,
      note: 'OTB: doanh thu theo giá trên đặt phòng (gồm phí phục vụ, VAT), không tính Nội bộ. Cùng kỳ: cùng thứ năm trước, chỉ đặt phòng đã có trước cùng ngày năm trước (đặt phòng huỷ sau đó không còn trên sổ nên không tính). TRevPAR: doanh thu thuần trước phí phục vụ, VAT. Tiền thu: theo ngày kinh doanh của khoản thu, đã trừ khoản huỷ thu.',
      properties: props.map((p) => ({ id: p.id, name: p.name, shortName: p.shortName, rooms: rooms.get(p.id) ?? 0 })),
      otb, trevpar, cash,
      // Phase 63: tuần đầu tiên tiền cuối tuần dưới mức tối thiểu của cơ sở / pháp nhân
      liquidity: await this.cash.warnings(u),
      // Phase 67: ngoại lệ kiểm soát sau Night Audit còn mở theo cơ sở
      auditExceptions: (await this.prisma.auditException.groupBy({ by: ['propertyId'], where: { propertyId: { in: ids }, status: 'OPEN' }, _count: { _all: true } })).map((g) => ({ propertyId: g.propertyId, open: g._count._all })),
    };
  }
}
