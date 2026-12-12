/**
 * Phase 101-104: dự báo nhân sự theo khối lượng việc, chỉ số giá so đối thủ (ARI), khung giá điện theo giờ, so sánh kết quả chạy song song.
 */

// ------------------------------------------------------------ Phase 101

export interface LaborWeights {
  /** phút dọn một phòng khách trả / phòng ở tiếp */
  hkCheckoutMin: number;
  hkStayoverMin: number;
  /** phút làm việc thực của một ca */
  shiftMin: number;
  /** số lượt nhận + trả phòng một lễ tân xử lý trong ca; tối thiểu số lễ tân mỗi ngày (trực đủ ca) */
  foMovesPerStaff: number;
  foMinStaff: number;
  /** phút một liệu trình spa (gồm dọn phòng trị liệu) */
  spaTreatmentMin: number;
  /** số khách ăn một nhân viên phục vụ được trong ngày; khách sự kiện tính thêm */
  fnbCoversPerStaff: number;
}
export const DEFAULT_LABOR_WEIGHTS: LaborWeights = { hkCheckoutMin: 45, hkStayoverMin: 20, shiftMin: 450, foMovesPerStaff: 30, foMinStaff: 3, spaTreatmentMin: 105, fnbCoversPerStaff: 25 };
export const LABOR_DEVIATION_PCT = 15;
export type LaborDept = 'HK' | 'FO' | 'SPA' | 'FB';
export interface LaborDay { departures: number; stayovers: number; arrivals: number; spaTreatments: number; inHouseGuests: number; eventGuests: number }

/** Số người cần theo bộ phận cho một ngày (làm tròn lên); bộ phận không có việc thì 0 */
export function recommendHeadcount(d: LaborDay, w: LaborWeights = DEFAULT_LABOR_WEIGHTS): Record<LaborDept, number> {
  const hkMin = d.departures * w.hkCheckoutMin + d.stayovers * w.hkStayoverMin;
  const moves = d.arrivals + d.departures;
  return {
    HK: Math.ceil(hkMin / w.shiftMin),
    FO: moves || d.stayovers ? Math.max(w.foMinStaff, Math.ceil(moves / w.foMovesPerStaff)) : 0,
    SPA: Math.ceil((d.spaTreatments * w.spaTreatmentMin) / w.shiftMin),
    FB: Math.ceil((d.inHouseGuests + d.eventGuests) / w.fnbCoversPerStaff),
  };
}

/** % lệch của số người đã xếp ca so với số cần; null khi không cần ai và cũng không xếp ai */
export function laborDeviationPct(scheduled: number, recommended: number): number | null {
  if (!recommended) return scheduled ? 100 : null;
  return Math.round(((scheduled - recommended) / recommended) * 1000) / 10;
}

// ------------------------------------------------------------ Phase 102

/** ARI = giá của mình / giá trung bình đối thủ × 100 (một số lẻ); null khi thiếu dữ liệu */
export function averageRateIndex(own: bigint | null, compset: bigint[]): number | null {
  const xs = compset.filter((x) => x > 0n);
  if (own === null || own <= 0n || !xs.length) return null;
  const avg = xs.reduce((a, b) => a + b, 0n) / BigInt(xs.length);
  return Math.round(Number((own * 10000n) / avg)) / 100;
}
export const DEFAULT_ARI_CORRIDOR = { min: 90, max: 115 };
export const ariStatus = (ari: number | null, c = DEFAULT_ARI_CORRIDOR): 'BELOW' | 'ABOVE' | 'IN' | null => (ari === null ? null : ari < c.min ? 'BELOW' : ari > c.max ? 'ABOVE' : 'IN');

// ------------------------------------------------------------ Phase 103

export type TariffWindow = 'OFF_PEAK' | 'STANDARD' | 'PEAK';
export const TARIFF_LABEL: Record<TariffWindow, string> = { OFF_PEAK: 'Thấp điểm', STANDARD: 'Bình thường', PEAK: 'Cao điểm' };
export interface TouConfig {
  /** khoảng phút trong ngày [từ, đến) giờ Việt Nam */
  peak: [number, number][];
  offPeak: [number, number][];
  /** ngày có giờ cao điểm (0 = Chủ nhật) */
  peakDays: number[];
}
const hm = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
};
/** "17:30-22:30,09:30-11:30" → khoảng phút */
export function parseWindows(s: string): [number, number][] {
  return s.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const [a, b] = x.split('-');
    if (!/^\d{1,2}:\d{2}$/.test(a ?? '') || !/^\d{1,2}:\d{2}$/.test(b ?? '')) throw new Error(`Khung giờ không hợp lệ: ${x}`);
    return [hm(a), hm(b) === 0 ? 1440 : hm(b)] as [number, number];
  });
}
/** Mặc định theo Quyết định 963/QĐ-BCT (2026): cao điểm 17:30-22:30 thứ Hai đến thứ Bảy, thấp điểm 00:00-06:00 mọi ngày, còn lại bình thường */
export const DEFAULT_TOU: TouConfig = { peak: [[17 * 60 + 30, 22 * 60 + 30]], offPeak: [[0, 360]], peakDays: [1, 2, 3, 4, 5, 6] };

export function tariffWindowAt(t: Date, c: TouConfig = DEFAULT_TOU): TariffWindow {
  const vn = new Date(t.getTime() + 7 * 3_600_000);
  const min = vn.getUTCHours() * 60 + vn.getUTCMinutes();
  const inAny = (ws: [number, number][]) => ws.some(([a, b]) => (a <= b ? min >= a && min < b : min >= a || min < b));
  if (c.peakDays.includes(vn.getUTCDay()) && inAny(c.peak)) return 'PEAK';
  if (inAny(c.offPeak)) return 'OFF_PEAK';
  return 'STANDARD';
}

/** Số phút theo từng khung giá của một lần chạy máy; khung của mẻ = cao điểm nếu có phút cao điểm, thấp điểm nếu toàn thấp điểm */
export function classifyRun(start: Date, end: Date, c: TouConfig = DEFAULT_TOU) {
  const minutes: Record<TariffWindow, number> = { OFF_PEAK: 0, STANDARD: 0, PEAK: 0 };
  const total = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));
  for (let i = 0; i < total; i++) minutes[tariffWindowAt(new Date(start.getTime() + i * 60_000), c)]++;
  const window: TariffWindow = minutes.PEAK > 0 ? 'PEAK' : total > 0 && minutes.OFF_PEAK === total ? 'OFF_PEAK' : 'STANDARD';
  return { window, minutes, total };
}

// ------------------------------------------------------------ Phase 104

const norm = (v: unknown): unknown => {
  if (typeof v === 'bigint') return `${v}n`;
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])]));
  return v;
};
/** Chuẩn hoá để lưu JSON (BigInt → chuỗi, khoá sắp xếp) */
export const toComparable = norm;

/** Các đường dẫn khác nhau giữa hai kết quả (tối đa `limit`), vd ["[2].rate", "total"] */
export function diffPaths(a: unknown, b: unknown, limit = 50): string[] {
  const out: string[] = [];
  const walk = (x: unknown, y: unknown, path: string) => {
    if (out.length >= limit) return;
    if (Array.isArray(x) && Array.isArray(y)) {
      if (x.length !== y.length) out.push(`${path || '$'}.length`);
      for (let i = 0; i < Math.min(x.length, y.length); i++) walk(x[i], y[i], `${path}[${i}]`);
      return;
    }
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) {
      const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
      for (const k of [...keys].sort()) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
      return;
    }
    if (JSON.stringify(x) !== JSON.stringify(y)) out.push(path || '$');
  };
  walk(norm(a), norm(b), '');
  return out;
}
