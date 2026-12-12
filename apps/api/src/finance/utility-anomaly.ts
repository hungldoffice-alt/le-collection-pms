import { Prisma, RoomNightKind } from '@lc/db';
import { fromDbDate } from '@lc/shared';
import { SOLD_NIGHT } from '../common/sellable';

/**
 * Phase 54: cảnh báo điện, nước, gas, dầu tăng bất thường.
 * Mỗi lần ghi chỉ số: tiêu thụ kỳ này chia cho số đêm phòng có khách (ORN) trong khoảng giữa hai lần đọc;
 * kỳ không có khách thì chia theo số ngày. So với trung bình N kỳ trước cùng đồng hồ, cùng cách tính;
 * vượt quá UTILITY_SPIKE_PCT % thì ghi utility_alerts (một cảnh báo cho mỗi lần đọc) để kỹ thuật kiểm tra rò rỉ.
 */
export const utilityCfg = () => ({
  spikePct: Math.max(1, Number(process.env.UTILITY_SPIKE_PCT ?? 20)),
  baselineReadings: Math.min(24, Math.max(1, Number(process.env.UTILITY_BASELINE_READINGS ?? 4))),
  minBaseline: Math.max(1, Number(process.env.UTILITY_BASELINE_MIN ?? 2)),
  webhook: process.env.UTILITY_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL || null,
});

export type Basis = 'ORN' | 'DAY';
export interface Interval { usage: number; orn: number; days: number }

const per = (i: Interval, b: Basis) => (b === 'ORN' ? i.usage / i.orn : i.usage / i.days);

/** Hàm thuần để test: trả null khi chưa đủ dữ liệu hoặc không vượt ngưỡng */
export function evaluateUtility(current: Interval, history: Interval[], cfg = utilityCfg()) {
  if (current.days <= 0) return null;
  const basis: Basis = current.orn > 0 ? 'ORN' : 'DAY';
  const base = history.filter((h) => h.days > 0 && (basis === 'DAY' || h.orn > 0)).slice(0, cfg.baselineReadings);
  if (base.length < cfg.minBaseline) return null;
  const baseline = base.reduce((s, h) => s + per(h, basis), 0) / base.length;
  const perUnit = per(current, basis);
  if (baseline <= 0) return perUnit > 0 ? { basis, perUnit, baseline, increasePct: 100 } : null;
  const increasePct = ((perUnit - baseline) / baseline) * 100;
  return increasePct > cfg.spikePct ? { basis, perUnit, baseline, increasePct } : null;
}

const DAY = 86_400_000;
/** Đêm phòng có khách (phòng bán, không tính Nội bộ) trong [from, to) */
async function orn(tx: Prisma.TransactionClient, propertyId: string, from: Date, to: Date) {
  return tx.roomNight.count({ where: { propertyId, kind: RoomNightKind.OCCUPIED, night: { gte: from, lt: to }, ...SOLD_NIGHT } });
}

/** Gọi trong giao dịch ghi chỉ số, sau khi đã tạo bản ghi. Trả cảnh báo (nếu có) để gửi sau khi commit. */
export async function checkUtilityTx(tx: Prisma.TransactionClient, r: { id: string; propertyId: string; meter: string; meterCode: string; readingDate: Date; usage: Prisma.Decimal | null }) {
  if (r.usage === null) return null;
  const cfg = utilityCfg();
  const rows = await tx.utilityReading.findMany({ where: { propertyId: r.propertyId, meter: r.meter, meterCode: r.meterCode, readingDate: { lte: r.readingDate } }, orderBy: { readingDate: 'desc' }, take: cfg.baselineReadings + 2, select: { readingDate: true, usage: true } });
  // rows[0] là lần đọc hiện tại; khoảng i = (rows[i+1].date, rows[i].date]
  const intervals: (Interval & { from: Date; to: Date })[] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    const to = rows[i].readingDate;
    const from = rows[i + 1].readingDate;
    const days = Math.round((to.getTime() - from.getTime()) / DAY);
    if (rows[i].usage === null) { if (i === 0) return null; continue; } // đồng hồ thay mới: không so sánh qua mốc
    intervals.push({ usage: Number(rows[i].usage), orn: await orn(tx, r.propertyId, from, to), days, from, to });
  }
  if (!intervals.length) return null;
  const [cur, ...hist] = intervals;
  const hit = evaluateUtility(cur, hist, cfg);
  if (!hit) return null;
  const alert = await tx.utilityAlert.create({
    data: {
      propertyId: r.propertyId, readingId: r.id, meter: r.meter, meterCode: r.meterCode, periodFrom: cur.from, periodTo: cur.to,
      usage: r.usage, roomNights: cur.orn, perUnit: new Prisma.Decimal(hit.perUnit.toFixed(4)), baseline: new Prisma.Decimal(hit.baseline.toFixed(4)),
      increasePct: new Prisma.Decimal(hit.increasePct.toFixed(2)), basis: hit.basis,
    },
  });
  return { ...alert, periodFrom: fromDbDate(alert.periodFrom), periodTo: fromDbDate(alert.periodTo) };
}
