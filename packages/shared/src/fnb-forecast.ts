import { addDays, type IsoDate } from './business-date';

/**
 * Phase 126: dự báo suất ăn sáng cho bếp lúc 18:00 (mặc định) và rà chênh lệch giá vốn món theo tuần.
 */
export const BREAKFAST_FORECAST_DEFAULT_AT = '18:00';
export const MEAL_PLANS_WITH_BREAKFAST = ['BB', 'HB', 'FB'] as const;
export const MEAL_PLAN_LABEL: Record<string, string> = { RO: 'Chỉ phòng', BB: 'Kèm ăn sáng', HB: 'Ăn sáng + 1 bữa', FB: 'Ba bữa' };

/** Tên nước thường gặp (mã ISO 3166-1 alpha-2); mã khác hiện nguyên mã */
export const NATIONALITY_LABEL: Record<string, string> = {
  VN: 'Việt Nam', KR: 'Hàn Quốc', CN: 'Trung Quốc', TW: 'Đài Loan', JP: 'Nhật Bản', US: 'Hoa Kỳ', AU: 'Úc', GB: 'Anh', FR: 'Pháp', DE: 'Đức',
  RU: 'Nga', IN: 'Ấn Độ', TH: 'Thái Lan', SG: 'Singapore', MY: 'Malaysia', CA: 'Canada', NL: 'Hà Lan', IT: 'Ý', ES: 'Tây Ban Nha', IL: 'Israel',
};
export const nationalityLabel = (code: string | null | undefined) => (!code ? 'Chưa rõ' : (NATIONALITY_LABEL[code.toUpperCase()] ?? code.toUpperCase()));

export interface ForecastStay {
  /** IN_HOUSE: đang ở (ở tiếp hoặc trả phòng sáng mai); ARRIVAL: dự kiến đến hôm nay, chưa nhận phòng */
  kind: 'IN_HOUSE' | 'ARRIVAL';
  mealPlan: string;
  adults: number;
  children: number;
  nationality: string | null;
  /** số phòng của đặt phòng (mặc định 1) */
  rooms?: number;
}

export interface Covers {
  rooms: number;
  adults: number;
  children: number;
}
const zero = (): Covers => ({ rooms: 0, adults: 0, children: 0 });
const add = (c: Covers, s: { adults: number; children: number; rooms?: number }) => {
  c.rooms += Math.max(1, s.rooms ?? 1);
  c.adults += Math.max(0, s.adults);
  c.children += Math.max(0, s.children);
};

/**
 * Suất ăn sáng ngày phục vụ: mọi đặt phòng ngủ đêm trước đó với mã giá kèm ăn sáng (BB, HB, FB).
 * Chia: đang ở và dự kiến đến; người lớn / trẻ em; theo gói bữa; theo quốc tịch khách đứng tên (số lượng, không tên khách).
 */
export function breakfastForecast(stays: ForecastStay[], topNationalities = 8) {
  const total = zero();
  const inHouse = zero();
  const arrivals = zero();
  const byPlan: Record<string, Covers> = {};
  const byNat = new Map<string, Covers>();
  for (const s of stays) {
    if (!(MEAL_PLANS_WITH_BREAKFAST as readonly string[]).includes(s.mealPlan)) continue;
    add(total, s);
    add(s.kind === 'IN_HOUSE' ? inHouse : arrivals, s);
    add((byPlan[s.mealPlan] ??= zero()), s);
    const k = (s.nationality ?? '').toUpperCase() || '??';
    add(byNat.get(k) ?? byNat.set(k, zero()).get(k)!, s);
  }
  const nat = [...byNat.entries()].map(([code, c]) => ({ code: code === '??' ? null : code, label: nationalityLabel(code === '??' ? null : code), ...c }));
  nat.sort((a, b) => b.adults + b.children - (a.adults + a.children) || a.label.localeCompare(b.label, 'vi'));
  const top = nat.slice(0, topNationalities);
  const rest = nat.slice(topNationalities);
  if (rest.length) top.push({ code: 'OTHER', label: `Nước khác (${rest.length})`, rooms: rest.reduce((a, x) => a + x.rooms, 0), adults: rest.reduce((a, x) => a + x.adults, 0), children: rest.reduce((a, x) => a + x.children, 0) });
  return { ...total, inHouse, arrivals, byMealPlan: byPlan, byNationality: top };
}

/** Giờ Việt Nam (UTC+7) hiện tại dạng HH:MM và ngày */
const local = (nowMs: number) => new Date(nowMs + 7 * 3600_000).toISOString();

/** Đến giờ dự báo chưa (giờ Việt Nam); ngày phục vụ = ngày mai theo lịch */
export function breakfastForecastDue(nowMs: number, at = BREAKFAST_FORECAST_DEFAULT_AT) {
  const iso = local(nowMs);
  const today = iso.slice(0, 10) as IsoDate;
  return { due: iso.slice(11, 16) >= (/^([01]\d|2[0-3]):[0-5]\d$/.test(at) ? at : BREAKFAST_FORECAST_DEFAULT_AT), today, serviceDate: addDays(today, 1) };
}

/** Độ chính xác dự báo: thực phục vụ / dự báo (%), null khi chưa có dự báo */
export function forecastAccuracyPct(forecast: number, actual: number): number | null {
  return forecast > 0 ? Math.round((actual / forecast) * 1000) / 10 : null;
}

export const FOOD_COST_VARIANCE_DEFAULT_PCT = 3;

/** Ngưỡng chênh lệch giá vốn (%), mặc định 3, trong khoảng 0,5–50 */
export function foodCostThreshold(v: string | undefined): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0.5 && n <= 50 ? n : FOOD_COST_VARIANCE_DEFAULT_PCT;
}

/** Chênh lệch giá vốn thực xuất so với lý thuyết (%), làm tròn 2 chữ số; null khi chưa có số lý thuyết */
export function foodCostVariancePct(theo: bigint, actual: bigint): number | null {
  if (theo <= 0n) return null;
  return Number(((actual - theo) * 10000n) / theo) / 100;
}

/**
 * Cờ chênh lệch: vượt ngưỡng theo cả hai chiều (xuất nhiều hơn định mức = hao hụt; ít hơn nhiều = định mức sai hoặc bán không qua POS).
 * Có xuất kho mà không có món bán theo định mức cũng gắn cờ.
 */
export function foodCostFlag(theo: bigint, actual: bigint, thresholdPct: number): boolean {
  const p = foodCostVariancePct(theo, actual);
  if (p === null) return actual > 0n;
  return Math.abs(p) > thresholdPct;
}

/** Tuần trước (thứ Hai đến Chủ nhật) của ngày `today` */
export function previousWeek(today: IsoDate): { from: IsoDate; to: IsoDate } {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = CN
  const monday = addDays(today, -((dow + 6) % 7));
  return { from: addDays(monday, -7), to: addDays(monday, -1) };
}
