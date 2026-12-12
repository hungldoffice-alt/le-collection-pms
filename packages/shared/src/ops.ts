/**
 * Phase 85–87: quy tắc vận hành dùng chung: khách cần yên tĩnh (không xếp cạnh công trình), kiểm tra chất lượng lô nước,
 * bữa ăn cho sổ kiểm thực 3 bước, nhãn sổ giao ca.
 */

/** Khách VIP hoặc ghi chú / thẻ "yên tĩnh" thì không xếp vào phòng sát công trình đang thi công */
export function needsQuietRoom(g: { vip?: string | null; tags?: string[] | null; preferences?: string | null }, specialRequest?: string | null): { quiet: boolean; reason: string | null } {
  if (g.vip && g.vip.trim()) return { quiet: true, reason: `khách VIP (${g.vip.trim()})` };
  const re = /y[eê]n\s*t[iĩ]nh|quiet|[ií]t\s*[oồ]n|ch[oố]ng\s*[oồ]n|noise|light sleeper/i;
  if ((g.tags ?? []).some((t) => re.test(t) || /^QUIET$/i.test(t))) return { quiet: true, reason: 'khách có thẻ "yên tĩnh"' };
  if (re.test(g.preferences ?? '')) return { quiet: true, reason: 'sở thích khách ghi cần yên tĩnh' };
  if (re.test(specialRequest ?? '')) return { quiet: true, reason: 'yêu cầu đặc biệt ghi cần yên tĩnh' };
  return { quiet: false, reason: null };
}

export interface WaterQcLimits {
  phMin: number;
  phMax: number;
  tdsMaxPpm: number;
}
/** Ngưỡng mặc định: pH 6,5–8,5; TDS tối đa 500 mg/L. Chủ đầu tư chỉnh theo quy chuẩn nước đóng chai đang áp dụng (WATER_QC_* trong .env). */
export const DEFAULT_WATER_QC: WaterQcLimits = { phMin: 6.5, phMax: 8.5, tdsMaxPpm: 500 };
export const STERILIZATION_METHODS = ['UV', 'OZONE', 'UV_OZONE'] as const;

/** Kết quả kiểm lô nước: đạt khi pH, TDS trong ngưỡng và tiệt trùng (UV / ozone) chạy đạt. */
export function evaluateWaterQc(r: { ph: number; tdsPpm: number; sterilization: string; sterilizationOk: boolean }, lim: WaterQcLimits = DEFAULT_WATER_QC): { passed: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!(r.ph >= lim.phMin && r.ph <= lim.phMax)) issues.push(`pH ${r.ph} ngoài ${lim.phMin}–${lim.phMax}`);
  if (!(r.tdsPpm >= 0 && r.tdsPpm <= lim.tdsMaxPpm)) issues.push(`TDS ${r.tdsPpm} mg/L vượt ${lim.tdsMaxPpm}`);
  if (!(STERILIZATION_METHODS as readonly string[]).includes(r.sterilization)) issues.push('Chưa ghi cách tiệt trùng');
  if (!r.sterilizationOk) issues.push('Tiệt trùng UV / ozone không đạt');
  return { passed: issues.length === 0, issues };
}

export const MEALS = ['BREAKFAST', 'LUNCH', 'DINNER'] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_LABEL: Record<Meal, string> = { BREAKFAST: 'Bữa sáng', LUNCH: 'Bữa trưa', DINNER: 'Bữa tối' };
export const FOOD_STEP_LABEL = { RECEIVING: 'Bước 1: trước chế biến', PROCESSING: 'Bước 2: trong chế biến', SERVING: 'Bước 3: trước khi ăn' } as const;
/** Giờ kết thúc bữa (giờ Việt Nam, giờ:phút) để kiểm đủ 3 bước + mẫu; đặt lại bằng FOOD_MEAL_END_* */
export const DEFAULT_MEAL_END: Record<Meal, string> = { BREAKFAST: '10:30', LUNCH: '14:30', DINNER: '22:00' };

/** Bữa đã kết thúc tính đến thời điểm `now` (giờ VN) trong ngày `date` */
export function mealsEnded(now: Date, date: string, end: Record<Meal, string> = DEFAULT_MEAL_END): Meal[] {
  return MEALS.filter((m) => {
    const [h, mi] = end[m].split(':').map(Number);
    const t = Date.parse(`${date}T${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}:00+07:00`);
    return now.getTime() >= t;
  });
}

export const SHIFT_LOG_CATEGORY_LABEL = { VIP_ARRIVAL: 'Khách VIP đến', UNRESOLVED_FOLIO: 'Folio chưa xử lý xong', MAINTENANCE: 'Kỹ thuật, sửa chữa', GUEST_GLITCH: 'Sự cố với khách', OTHER: 'Khác' } as const;
export const SHIFT_LOG_PRIORITY_LABEL = { LOW: 'Thấp', NORMAL: 'Bình thường', HIGH: 'Cao', URGENT: 'Khẩn' } as const;
/** Việc mức này phải được người nhận ca xác nhận khi mở ca */
export const SHIFT_LOG_ACK_PRIORITIES = ['HIGH', 'URGENT'] as const;
