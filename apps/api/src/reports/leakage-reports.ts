import { ReservationStatus } from '@lc/db';
import { fromDbDate, NON_REVENUE_DEPARTMENTS, toDbDate, type IsoDate } from '@lc/shared';
import type { TableData } from '../common/xlsx';
import type { PrismaService } from '../prisma/prisma.service';

type Out = Omit<TableData, 'title'>;
const vnd = (v: bigint | null | undefined) => (v === null || v === undefined ? '' : Number(v).toLocaleString('vi-VN') + ' ₫');

/**
 * Phase 17: Ngoại lệ giá và số khách trong kỳ (chỉ đọc).
 * (a) Giá phòng nhập tay thấp hơn giá công bố của hạng (không mã giá, không hợp đồng), hoặc thấp hơn giá sàn.
 * (b) Khách đang ở vượt số người lớn tối đa của hạng mà không có giường phụ / phụ thu giường phụ trên folio.
 * (c) Nội bộ / Khách mời: ai duyệt, lý do.
 */
export async function rateExceptions(db: PrismaService, pid: string, from: IsoDate, to: IsoDate): Promise<Out> {
  const live = [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT];
  const res = await db.reservation.findMany({
    where: { propertyId: pid, status: { in: live }, checkIn: { lte: toDbDate(to) }, checkOut: { gt: toDbDate(from) } },
    select: {
      id: true, code: true, status: true, houseUse: true, ratePlanId: true, contractId: true, eventId: true, adults: true, checkIn: true, checkOut: true, createdBy: true,
      guest: { select: { fullName: true } },
      rooms: { select: { ratePerNight: true, extraBeds: true, room: { select: { number: true, roomType: { select: { code: true, baseRate: true, minRate: true, maxAdults: true } } } } } },
    },
    orderBy: { checkIn: 'asc' },
  });
  const extraLines = new Set(
    (await db.folioLine.findMany({ where: { propertyId: pid, department: 'EXTRA_BED', folio: { reservationId: { in: res.map((r) => r.id) } } }, select: { folio: { select: { reservationId: true } } } })).map((l) => l.folio.reservationId),
  );
  const hu = await db.auditLog.findMany({ where: { action: 'reservation.house_use', entityId: { in: res.filter((r) => r.houseUse).map((r) => r.id) } }, select: { entityId: true, actor: true, after: true } });
  const huBy = new Map(hu.map((h) => [h.entityId, h]));
  const rows: Record<string, unknown>[] = [];
  for (const r of res) {
    const base = { code: r.code, guest: r.guest.fullName, status: r.status, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut) };
    if (r.houseUse) {
      const h = huBy.get(r.id);
      rows.push({ ...base, kind: 'Nội bộ / Khách mời', rooms: r.rooms.map((x) => x.room.number).join(', '), detail: `Giá 0. Lý do: ${String((h?.after as Record<string, unknown> | null)?.reason ?? '(không có nhật ký)')}`, by: h?.actor ?? r.createdBy ?? '' });
      continue;
    }
    for (const x of r.rooms) {
      const t = x.room.roomType;
      if (t.minRate && x.ratePerNight < t.minRate) rows.push({ ...base, kind: 'Dưới giá sàn', rooms: x.room.number, detail: `Giá ${vnd(x.ratePerNight)}, sàn ${vnd(t.minRate)}`, by: r.createdBy ?? '' });
      else if (!r.ratePlanId && !r.contractId && !r.eventId && x.ratePerNight < t.baseRate) rows.push({ ...base, kind: 'Dưới giá công bố', rooms: x.room.number, detail: `Giá ${vnd(x.ratePerNight)}, công bố ${vnd(t.baseRate)} (${Math.round((1 - Number(x.ratePerNight) / Number(t.baseRate)) * 100)}% thấp hơn)`, by: r.createdBy ?? '' });
    }
    if (r.status === ReservationStatus.CHECKED_IN) {
      const cap = r.rooms.reduce((a, x) => a + x.room.roomType.maxAdults + x.extraBeds, 0);
      if (r.adults > cap && !extraLines.has(r.id)) rows.push({ ...base, kind: 'Quá số khách, chưa phụ thu', rooms: r.rooms.map((x) => x.room.number).join(', '), detail: `${r.adults} người lớn, hạng phòng tối đa ${cap}; chưa có giường phụ / phụ thu`, by: '' });
    }
  }
  const count = (k: string) => rows.filter((x) => x.kind === k).length;
  return {
    subtitle: `Dưới giá sàn ${count('Dưới giá sàn')} · Dưới giá công bố ${count('Dưới giá công bố')} · Quá số khách ${count('Quá số khách, chưa phụ thu')} · Nội bộ ${count('Nội bộ / Khách mời')}`,
    columns: [
      { key: 'kind', label: 'Loại ngoại lệ' }, { key: 'code', label: 'Mã đặt phòng' }, { key: 'guest', label: 'Khách' }, { key: 'status', label: 'Trạng thái' }, { key: 'rooms', label: 'Phòng' },
      { key: 'checkIn', label: 'Đến', type: 'date' }, { key: 'checkOut', label: 'Đi', type: 'date' }, { key: 'detail', label: 'Chi tiết' }, { key: 'by', label: 'Người tạo / duyệt' },
    ],
    rows,
    totals: null,
  };
}

const VAT_LABEL = (bp: number) => (bp === 0 ? 'VAT 0% / không chịu thuế' : `VAT ${bp / 100}%`);

/**
 * Phase 18: Tổng hợp doanh thu theo thuế suất từng ngày để đối chiếu phần mềm kế toán (MISA).
 * Mỗi ngày: doanh thu thuần, phí phục vụ, VAT theo từng thuế suất; tiền cọc nhận trong ngày (chưa phải doanh thu, không chịu thuế) tách riêng.
 */
export async function taxSummary(db: PrismaService, pid: string, from: IsoDate, to: IsoDate): Promise<Out> {
  const [g, dep] = await Promise.all([
    db.folioLine.groupBy({
      by: ['businessDate', 'vatBp'],
      where: { propertyId: pid, businessDate: { gte: toDbDate(from), lte: toDbDate(to) }, department: { notIn: [...NON_REVENUE_DEPARTMENTS] } },
      _sum: { net: true, serviceCharge: true, excise: true, levy: true, vat: true, gross: true },
      orderBy: [{ businessDate: 'asc' }, { vatBp: 'asc' }],
    }),
    db.payment.groupBy({ by: ['businessDate'], where: { propertyId: pid, isDeposit: true, businessDate: { gte: toDbDate(from), lte: toDbDate(to) } }, _sum: { amount: true }, orderBy: { businessDate: 'asc' } }),
  ]);
  const rows: Record<string, unknown>[] = g.map((x) => ({ date: fromDbDate(x.businessDate), group: VAT_LABEL(x.vatBp), net: x._sum.net ?? 0n, sc: x._sum.serviceCharge ?? 0n, excise: x._sum.excise ?? 0n, levy: x._sum.levy ?? 0n, vat: x._sum.vat ?? 0n, gross: x._sum.gross ?? 0n }));
  for (const d of dep) if (d._sum.amount) rows.push({ date: fromDbDate(d.businessDate), group: 'Tiền cọc nhận (chưa là doanh thu)', net: null, sc: null, excise: null, levy: null, vat: null, gross: d._sum.amount });
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.group).localeCompare(String(b.group)));
  const rev = rows.filter((r) => r.net !== null);
  const total = (k: string) => rev.reduce((a, r) => a + (r[k] as bigint), 0n);
  const byRate = new Map<string, bigint>();
  for (const r of rev) byRate.set(String(r.group), (byRate.get(String(r.group)) ?? 0n) + (r.vat as bigint));
  return {
    subtitle: [...byRate].map(([k, v]) => `${k}: thuế ${vnd(v)}`).join(' · '),
    columns: [
      { key: 'date', label: 'Ngày', type: 'date' }, { key: 'group', label: 'Thuế suất / loại' }, { key: 'net', label: 'Doanh thu thuần', type: 'money' },
      { key: 'sc', label: 'Phí phục vụ', type: 'money' }, { key: 'excise', label: 'Thuế TTĐB', type: 'money' }, { key: 'levy', label: 'Phí thu hộ', type: 'money' }, { key: 'vat', label: 'VAT', type: 'money' }, { key: 'gross', label: 'Tổng', type: 'money' },
    ],
    rows,
    totals: { net: total('net'), sc: total('sc'), excise: total('excise'), levy: total('levy'), vat: total('vat'), gross: total('gross') },
  };
}
