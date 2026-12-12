/**
 * Phase 77: mô phỏng khả thi mở cơ sở mới (chỉ tính toán, không ghi sổ). Tiền là số nguyên VND (Number đủ chính xác
 * tới 9 triệu tỷ); kết quả là ước tính để ra quyết định, không phải số liệu kế toán.
 */
export interface FeasibilityInput {
  rooms: number;
  /** giá phòng bình quân (VND / đêm, đã gồm phí, thuế như số liệu sổ) */
  adr: number;
  /** công suất ổn định, 0–1 */
  occupancy: number;
  /** số tháng đạt dần tới công suất ổn định (tăng tuyến tính từ 40%) */
  rampMonths: number;
  /** doanh thu khác (ăn uống, spa…) so với doanh thu phòng, 0–3 */
  otherRevenuePct: number;
  /** chi phí trực tiếp (632) trên tổng doanh thu, 0–1 */
  directCostPct: number;
  /** hoa hồng OTA / đại lý trên doanh thu phòng, 0–1 */
  commissionPct: number;
  /** chi phí cố định mỗi tháng (lương bộ máy, thuê, điện nước nền, bảo trì) */
  fixedMonthly: number;
  /** vốn đầu tư ban đầu (cải tạo, trang thiết bị) + chi phí trước khai trương */
  capex: number;
  months?: number;
  daysPerMonth?: number;
}

export interface FeasibilityMonth { month: number; occupancy: number; revenue: number; gop: number; cumulative: number }
export interface FeasibilityResult {
  months: FeasibilityMonth[];
  /** công suất hoà vốn hoạt động (GOP = 0) ở giá ADR này; null = không thể hoà vốn (biên đóng góp ≤ 0) */
  breakEvenOccupancy: number | null;
  /** tháng thu hồi vốn (luỹ kế ≥ 0); null = chưa thu hồi trong kỳ mô phỏng */
  paybackMonth: number | null;
  stabilizedMonthlyGop: number;
  totalGop: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

/** Đóng góp mỗi phòng-đêm bán được sau chi phí biến đổi */
function contribution(i: FeasibilityInput) {
  const roomRev = i.adr;
  const total = roomRev * (1 + i.otherRevenuePct);
  return { total, margin: total * (1 - i.directCostPct) - roomRev * i.commissionPct };
}

export function simulateFeasibility(raw: FeasibilityInput): FeasibilityResult {
  const i = { ...raw, occupancy: clamp(raw.occupancy, 0, 1), directCostPct: clamp(raw.directCostPct, 0, 1), commissionPct: clamp(raw.commissionPct, 0, 1), otherRevenuePct: clamp(raw.otherRevenuePct, 0, 3), rampMonths: Math.floor(clamp(raw.rampMonths, 0, 36)) };
  const n = Math.floor(clamp(raw.months ?? 36, 1, 120));
  const days = raw.daysPerMonth ?? 30.4;
  const { total, margin } = contribution(i);
  const months: FeasibilityMonth[] = [];
  let cum = -i.capex;
  let payback: number | null = null;
  let totalGop = 0;
  for (let m = 1; m <= n; m++) {
    const ramp = i.rampMonths > 0 && m <= i.rampMonths ? 0.4 + (0.6 * (m - 1)) / i.rampMonths : 1;
    const occ = i.occupancy * ramp;
    const sold = i.rooms * days * occ;
    const gop = Math.round(sold * margin - i.fixedMonthly);
    totalGop += gop;
    cum += gop;
    if (payback === null && cum >= 0) payback = m;
    months.push({ month: m, occupancy: Math.round(occ * 10000) / 10000, revenue: Math.round(sold * total), gop, cumulative: Math.round(cum) });
  }
  const capacity = i.rooms * days * margin;
  const be = capacity > 0 ? i.fixedMonthly / capacity : null;
  return {
    months,
    breakEvenOccupancy: be === null ? null : Math.round(be * 10000) / 10000,
    paybackMonth: payback,
    stabilizedMonthlyGop: Math.round(i.rooms * days * i.occupancy * margin - i.fixedMonthly),
    totalGop,
  };
}

/** Ma trận độ nhạy: GOP tháng ổn định theo ADR (hệ số) × công suất */
export function sensitivityMatrix(i: FeasibilityInput, adrFactors: number[], occupancies: number[]) {
  return adrFactors.map((f) => ({
    adrFactor: f,
    adr: Math.round(i.adr * f),
    cells: occupancies.map((o) => {
      const r = simulateFeasibility({ ...i, adr: i.adr * f, occupancy: o, rampMonths: 0 });
      return { occupancy: o, monthlyGop: r.stabilizedMonthlyGop, paybackMonth: r.paybackMonth };
    }),
  }));
}
