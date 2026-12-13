/**
 * Phase 137: nhật ký trạm xử lý nước thải và chứng từ chất thải nguy hại (CTNH).
 *
 * Giới hạn mặc định theo QCVN 14:2025/BTNMT (Thông tư 05/2025/TT-BTNMT, hiệu lực 01/09/2025), bảng 2: nước thải sinh hoạt
 * của dự án, cơ sở. Cột A: nguồn tiếp nhận dùng cấp nước sinh hoạt / chất lượng mức A (QCVN 08:2023); cột B: nguồn tiếp nhận
 * mức B; cột C: nơi khác. Chưa có phân vùng xả thải thì áp cột B. Cơ sở đã hoạt động hoặc đã nộp hồ sơ môi trường trước
 * 01/09/2025 được dùng QCVN 14:2008/BTNMT đến hết 31/12/2031: khi đó (và với xưởng giặt là nước thải công nghiệp) khai giới
 * hạn theo giấy phép môi trường (CUSTOM).
 *
 * CTNH: thời gian lưu giữ tại cơ sở không quá 01 năm kể từ ngày phát sinh (Nghị định 08/2022/NĐ-CP, Điều 71), quá hạn mà chưa
 * chuyển giao phải báo cáo bằng văn bản cho cơ quan môi trường cấp tỉnh. Sau khi chuyển giao, hai liên cuối chứng từ phải
 * được trả lại trong 6 tháng, nếu không chủ nguồn thải báo cáo.
 */

export const WW_STANDARDS = ['QCVN14_2025', 'CUSTOM'] as const;
export type WwStandard = (typeof WW_STANDARDS)[number];
export const WW_STANDARD_LABEL: Record<WwStandard, string> = {
  QCVN14_2025: 'QCVN 14:2025/BTNMT (nước thải sinh hoạt, bảng 2)',
  CUSTOM: 'Theo giấy phép môi trường (tự khai)',
};
export const WW_COLUMNS = ['A', 'B', 'C'] as const;
export type WwColumn = (typeof WW_COLUMNS)[number];
export const WW_COLUMN_LABEL: Record<WwColumn, string> = {
  A: 'Cột A: nguồn tiếp nhận cấp nước sinh hoạt / mức A',
  B: 'Cột B: nguồn tiếp nhận mức B (mặc định khi chưa phân vùng)',
  C: 'Cột C: nơi tiếp nhận khác',
};
export const WW_PLANT_KINDS = ['DOMESTIC', 'LAUNDRY', 'OTHER'] as const;
export type WwPlantKind = (typeof WW_PLANT_KINDS)[number];
export const WW_PLANT_KIND_LABEL: Record<WwPlantKind, string> = { DOMESTIC: 'Nước thải sinh hoạt (khu nghỉ, khách sạn)', LAUNDRY: 'Xưởng giặt', OTHER: 'Khác' };

/** Thông số đo, tên cột trong CSDL và đơn vị */
export const WW_PARAMS = ['effluentPh', 'bod5', 'cod', 'tss', 'nh4', 'totalN', 'totalP', 'coliform', 'oilGrease'] as const;
export type WwParam = (typeof WW_PARAMS)[number];
export const WW_PARAM_LABEL: Record<WwParam | 'flow', string> = {
  effluentPh: 'pH đầu ra',
  bod5: 'BOD5',
  cod: 'COD',
  tss: 'TSS (chất rắn lơ lửng)',
  nh4: 'Amoni (theo N)',
  totalN: 'Tổng N',
  totalP: 'Tổng P',
  coliform: 'Tổng Coliform',
  oilGrease: 'Dầu mỡ động thực vật',
  flow: 'Lưu lượng xả',
};
export const WW_PARAM_UNIT: Record<WwParam | 'flow', string> = { effluentPh: '', bod5: 'mg/L', cod: 'mg/L', tss: 'mg/L', nh4: 'mg/L', totalN: 'mg/L', totalP: 'mg/L', coliform: 'MPN/100 mL', oilGrease: 'mg/L', flow: 'm³/ngày' };

export interface WwLimits {
  phMin: number | null;
  phMax: number | null;
  bod5: number | null;
  cod: number | null;
  tss: number | null;
  nh4: number | null;
  totalN: number | null;
  totalP: number | null;
  coliform: number | null;
  oilGrease: number | null;
}

/** QCVN 14:2025/BTNMT bảng 2. Tổng P lấy giá trị nguồn tiếp nhận không phải hồ (ao, hồ thì khai CUSTOM). */
export const QCVN14_2025_TABLE2: Record<WwColumn, WwLimits> = {
  A: { phMin: 5, phMax: 9, bod5: 30, cod: 80, tss: 50, nh4: 6, totalN: 25, totalP: 4, coliform: 3000, oilGrease: 10 },
  B: { phMin: 5, phMax: 9, bod5: 35, cod: 90, tss: 60, nh4: 8, totalN: 30, totalP: 6, coliform: 5000, oilGrease: 15 },
  C: { phMin: 5, phMax: 9, bod5: 40, cod: 100, tss: 70, nh4: 10, totalN: 40, totalP: 10, coliform: 5000, oilGrease: 20 },
};

/** Giới hạn có hiệu lực: chuẩn có sẵn, rồi phần tự khai (giấy phép môi trường chặt hơn thì ghi đè). CUSTOM bắt buộc khai. */
export function effectiveLimits(standard: WwStandard, column: WwColumn | null, custom: Partial<WwLimits>): WwLimits {
  const base: WwLimits = standard === 'QCVN14_2025' ? { ...QCVN14_2025_TABLE2[column ?? 'B'] } : { phMin: null, phMax: null, bod5: null, cod: null, tss: null, nh4: null, totalN: null, totalP: null, coliform: null, oilGrease: null };
  for (const k of Object.keys(base) as (keyof WwLimits)[]) {
    const v = custom[k];
    if (v !== undefined && v !== null) base[k] = v;
  }
  return base;
}

export interface WwReading {
  dischargeM3: number;
  effluentPh?: number | null;
  bod5?: number | null;
  cod?: number | null;
  tss?: number | null;
  nh4?: number | null;
  totalN?: number | null;
  totalP?: number | null;
  coliform?: number | null;
  oilGrease?: number | null;
}
export interface WwExceedance {
  parameter: WwParam | 'flow';
  value: number;
  limit: string;
}

/** Thông số vượt giới hạn (giá trị bằng giới hạn là đạt). Lưu lượng vượt công suất thiết kế cũng là vượt. */
export function wwExceedances(r: WwReading, lim: WwLimits, designCapacityM3?: number | null): WwExceedance[] {
  const out: WwExceedance[] = [];
  if (r.effluentPh !== null && r.effluentPh !== undefined) {
    if (lim.phMin !== null && r.effluentPh < lim.phMin) out.push({ parameter: 'effluentPh', value: r.effluentPh, limit: `${lim.phMin}–${lim.phMax ?? ''}` });
    else if (lim.phMax !== null && r.effluentPh > lim.phMax) out.push({ parameter: 'effluentPh', value: r.effluentPh, limit: `${lim.phMin ?? ''}–${lim.phMax}` });
  }
  for (const k of ['bod5', 'cod', 'tss', 'nh4', 'totalN', 'totalP', 'coliform', 'oilGrease'] as const) {
    const v = r[k];
    const l = lim[k];
    if (v !== null && v !== undefined && l !== null && v > l) out.push({ parameter: k, value: v, limit: `≤ ${l}` });
  }
  if (designCapacityM3 && r.dischargeM3 > designCapacityM3) out.push({ parameter: 'flow', value: r.dischargeM3, limit: `≤ ${designCapacityM3}` });
  return out;
}

/** Có số đo phòng thí nghiệm (BOD5, COD, TSS, amoni, N, P, coliform, dầu mỡ) thì phải ghi số phiếu kết quả */
export function wwHasLabReadings(r: WwReading): boolean {
  return (['bod5', 'cod', 'tss', 'nh4', 'totalN', 'totalP', 'coliform', 'oilGrease'] as const).some((k) => r[k] !== null && r[k] !== undefined);
}

export const HAZ_CATEGORIES = ['FLUORESCENT', 'BATTERY', 'LEAD_ACID_BATTERY', 'CHEMICAL_CONTAINER', 'WASTE_OIL', 'INK_TONER', 'ELECTRONIC', 'MEDICAL', 'OTHER'] as const;
export type HazCategory = (typeof HAZ_CATEGORIES)[number];
export const HAZ_CATEGORY_LABEL: Record<HazCategory, string> = {
  FLUORESCENT: 'Bóng đèn huỳnh quang',
  BATTERY: 'Pin thải',
  LEAD_ACID_BATTERY: 'Ắc quy chì thải',
  CHEMICAL_CONTAINER: 'Can, thùng hoá chất đã dùng',
  WASTE_OIL: 'Dầu nhớt thải',
  INK_TONER: 'Hộp mực in thải',
  ELECTRONIC: 'Thiết bị điện, điện tử thải',
  MEDICAL: 'Chất thải y tế (phòng y tế)',
  OTHER: 'Khác',
};
/** Mã CTNH gợi ý: phải đối chiếu Phụ lục III Thông tư 02/2022/TT-BTNMT và sổ đăng ký chủ nguồn thải trước khi dùng */
export const HAZ_CODE_HINT: Partial<Record<HazCategory, string>> = { FLUORESCENT: '16 01 06', LEAD_ACID_BATTERY: '19 06 01', WASTE_OIL: '17 02 03', INK_TONER: '08 02 04' };
export const HAZ_CODE_RE = /^\d{2} \d{2} \d{2}$/;

export interface HazStorageState {
  storedFrom: string; // YYYY-MM-DD
  transferDate: string | null;
  returnedCopyAt: string | null;
}
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);

/**
 * Tình trạng một lô CTNH tại ngày `today`:
 * - STORED_OK / STORED_WARN (còn ≤ warnDays đến hạn 1 năm) / STORED_OVERDUE (quá 1 năm: phải báo cáo Sở);
 * - TRANSFERRED (đã chuyển giao, đã nhận lại liên chứng từ) / COPY_PENDING (chưa nhận lại) / COPY_OVERDUE (quá 6 tháng chưa nhận lại).
 */
export function hazStatus(s: HazStorageState, today: string, maxDays = 365, warnDays = 30): { code: 'STORED_OK' | 'STORED_WARN' | 'STORED_OVERDUE' | 'COPY_PENDING' | 'COPY_OVERDUE' | 'TRANSFERRED'; daysStored: number; daysLeft: number | null } {
  if (s.transferDate) {
    const days = dayDiff(s.storedFrom, s.transferDate);
    if (s.returnedCopyAt) return { code: 'TRANSFERRED', daysStored: days, daysLeft: null };
    return { code: dayDiff(s.transferDate, today) > 183 ? 'COPY_OVERDUE' : 'COPY_PENDING', daysStored: days, daysLeft: null };
  }
  const days = dayDiff(s.storedFrom, today);
  const left = maxDays - days;
  return { code: left < 0 ? 'STORED_OVERDUE' : left <= warnDays ? 'STORED_WARN' : 'STORED_OK', daysStored: days, daysLeft: left };
}
export const HAZ_STATUS_LABEL: Record<ReturnType<typeof hazStatus>['code'], string> = {
  STORED_OK: 'Đang lưu giữ',
  STORED_WARN: 'Sắp đến hạn 1 năm',
  STORED_OVERDUE: 'Quá 1 năm: phải báo cáo Sở',
  COPY_PENDING: 'Đã chuyển giao, chờ nhận lại liên chứng từ',
  COPY_OVERDUE: 'Quá 6 tháng chưa nhận lại chứng từ',
  TRANSFERRED: 'Đã chuyển giao, đủ chứng từ',
};
