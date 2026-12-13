/**
 * Phase 114: công tơ mét từng chuyến và mức tiêu hao nhiên liệu (lít / 100 km) theo phương pháp đầy bình đến đầy bình.
 * Hàm thuần, km là số nguyên.
 */

export const TRIP_PURPOSES = ['TRANSFER', 'LOGISTICS', 'OTHER'] as const;
export type TripPurpose = (typeof TRIP_PURPOSES)[number];
export const TRIP_PURPOSE_LABEL: Record<TripPurpose, string> = { TRANSFER: 'Đưa đón khách', LOGISTICS: 'Chở hàng giữa cơ sở, đi chợ', OTHER: 'Khác' };

export interface TripCheckInput {
  /** công tơ cuối chuyến gần nhất còn hiệu lực của xe (null: chuyến đầu tiên) */
  lastEnd: number | null;
  start: number;
  end: number;
  /** km chuẩn của tuyến (cả đi và về), null nếu không có tuyến */
  expectedKm: number | null;
  /** % cho phép vượt tuyến chuẩn */
  routeTolerancePct: number;
  /** km chênh giữa cuối chuyến trước và đầu chuyến này được bỏ qua (đổ xăng, quay đầu) */
  gapToleranceKm: number;
  maxTripKm: number;
}

export type TripCheck =
  | { ok: false; code: 'ODOMETER_ORDER' | 'ODOMETER_BACKWARDS' | 'TRIP_TOO_LONG'; message: string }
  | { ok: true; distanceKm: number; gapKm: number; gapFlag: boolean; overBaseline: boolean; overPct: number | null };

export function checkTrip(i: TripCheckInput): TripCheck {
  if (!Number.isInteger(i.start) || !Number.isInteger(i.end) || i.start < 0 || i.end <= i.start) {
    return { ok: false, code: 'ODOMETER_ORDER', message: 'Công tơ cuối chuyến phải lớn hơn công tơ đầu chuyến (số km nguyên)' };
  }
  if (i.lastEnd !== null && i.start < i.lastEnd) {
    return { ok: false, code: 'ODOMETER_BACKWARDS', message: `Công tơ đầu chuyến ${i.start} nhỏ hơn cuối chuyến trước ${i.lastEnd}: kiểm tra lại số, hoặc huỷ chuyến trước nếu ghi sai` };
  }
  const distanceKm = i.end - i.start;
  if (distanceKm > i.maxTripKm) return { ok: false, code: 'TRIP_TOO_LONG', message: `Một chuyến ${distanceKm} km vượt mức tối đa ${i.maxTripKm} km: kiểm tra lại số công tơ` };
  const gapKm = i.lastEnd === null ? 0 : i.start - i.lastEnd;
  const overPct = i.expectedKm && i.expectedKm > 0 ? Math.round(((distanceKm - i.expectedKm) / i.expectedKm) * 1000) / 10 : null;
  return { ok: true, distanceKm, gapKm, gapFlag: gapKm > i.gapToleranceKm, overBaseline: overPct !== null && overPct > i.routeTolerancePct, overPct };
}

export interface FuelFill { id: string; odometer: number; liters: number; fullTank: boolean; filledAt: string }
export interface FuelSegment {
  /** lần đầy bình kết thúc đoạn */
  toFillId: string;
  fromOdometer: number;
  toOdometer: number;
  km: number;
  liters: number;
  l100: number;
  filledAt: string;
}

/**
 * Đầy bình đến đầy bình: lít của các lần đổ sau lần đầy bình trước, tính cả lần đầy bình này, chia km giữa hai lần đầy bình.
 * Lần đổ không đầy bình được cộng dồn vào đoạn kế tiếp. Đoạn có km = 0 bị bỏ (ghi trùng công tơ).
 */
export function fuelSegments(fills: FuelFill[]): FuelSegment[] {
  const sorted = [...fills].sort((a, b) => a.odometer - b.odometer || (a.filledAt < b.filledAt ? -1 : 1));
  const out: FuelSegment[] = [];
  let anchor: FuelFill | null = null;
  let liters = 0;
  for (const f of sorted) {
    if (!anchor) {
      if (f.fullTank) anchor = f;
      continue;
    }
    liters += f.liters;
    if (!f.fullTank) continue;
    const km = f.odometer - anchor.odometer;
    if (km > 0) out.push({ toFillId: f.id, fromOdometer: anchor.odometer, toOdometer: f.odometer, km, liters: Math.round(liters * 100) / 100, l100: Math.round((liters / km) * 10000) / 100, filledAt: f.filledAt });
    anchor = f;
    liters = 0;
  }
  return out;
}

/** Tiêu hao chung của nhiều đoạn (tổng lít / tổng km) */
export function fuelL100(segments: Pick<FuelSegment, 'km' | 'liters'>[]): number | null {
  const km = segments.reduce((a, s) => a + s.km, 0);
  const l = segments.reduce((a, s) => a + s.liters, 0);
  return km > 0 ? Math.round((l / km) * 10000) / 100 : null;
}

/** % vượt định mức; dương là tốn hơn định mức */
export const fuelVariancePct = (actual: number | null, baseline: number | null) =>
  actual !== null && baseline !== null && baseline > 0 ? Math.round(((actual - baseline) / baseline) * 1000) / 10 : null;
