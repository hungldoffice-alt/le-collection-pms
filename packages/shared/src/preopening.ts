/**
 * Phase 161–164: mở cơ sở mới.
 * - 161: ngân sách cải tạo / trước khai trương tách khỏi P&L vận hành; mốc nghiệm thu chuẩn theo thứ tự trước khi trả nhà thầu.
 * - 162: cổng sẵn sàng khai trương (giấy phép, PCCC, ANTT, VSATTP, thử PMS / OTA / VietQR) chặn chuyển cơ sở sang hoạt động.
 * - 163: giữ lại tiền bảo hành công trình trên hoá đơn nhà thầu đến hết thời hạn bảo hành mà không còn lỗi mở.
 * - 164: mở bán dần theo giai đoạn (30% → 60% → 100% số phòng) và kế hoạch tuyển dụng theo giai đoạn.
 */
export const CAPEX_BUDGET_TYPES = ['RENOVATION', 'PRE_OPENING'] as const;
export type CapexBudgetType = (typeof CAPEX_BUDGET_TYPES)[number];
export const CAPEX_BUDGET_TYPE_LABEL: Record<CapexBudgetType, string> = { RENOVATION: 'Cải tạo', PRE_OPENING: 'Trước khai trương' };

export const CAPEX_GATES = ['SITE_HANDOVER', 'FIT_OUT_50', 'MEP_COMMISSIONED', 'FINAL_ACCEPTANCE'] as const;
export type CapexGate = (typeof CAPEX_GATES)[number];
export const CAPEX_GATE_LABEL: Record<CapexGate, string> = {
  SITE_HANDOVER: 'Bàn giao mặt bằng',
  FIT_OUT_50: 'Hoàn thiện 50%',
  MEP_COMMISSIONED: 'Chạy thử cơ điện (MEP)',
  FINAL_ACCEPTANCE: 'Nghiệm thu hoàn thành',
};
export const capexGateRank = (g: string | null | undefined) => (g ? CAPEX_GATES.indexOf(g as CapexGate) : -1);

/** Tài khoản được ghi cho hoá đơn nhà thầu của dự án (ngoài P&L vận hành): XDCB dở dang, chi phí trả trước, TSCĐ */
export const CAPEX_ACCOUNT_PREFIXES = ['241', '242', '211', '213'] as const;
export const capexAccountOk = (acct: string) => CAPEX_ACCOUNT_PREFIXES.some((p) => acct.startsWith(p));

export interface GateMilestone { id: string; gate: string | null; status: string; name: string }
/**
 * Mốc có cổng chỉ nghiệm thu khi mọi mốc có cổng đứng trước đã nghiệm thu; nghiệm thu hoàn thành khi mọi mốc khác đã nghiệm thu.
 * Trả lý do chặn hoặc null.
 */
export function gateBlocker(target: GateMilestone, all: readonly GateMilestone[]): string | null {
  const r = capexGateRank(target.gate);
  if (r < 0) return null;
  const before = all.filter((m) => m.id !== target.id && capexGateRank(m.gate) >= 0 && capexGateRank(m.gate) < r && m.status !== 'CERTIFIED');
  if (before.length) return `Chưa nghiệm thu mốc trước: ${before.map((m) => m.name).join(', ')}`;
  if (target.gate === 'FINAL_ACCEPTANCE') {
    const open = all.filter((m) => m.id !== target.id && m.status !== 'CERTIFIED');
    if (open.length) return `Nghiệm thu hoàn thành cần mọi mốc khác đã nghiệm thu: ${open.map((m) => m.name).join(', ')}`;
  }
  return null;
}

/** Tiền giữ lại bảo hành (bp trên tổng hoá đơn có thuế, làm tròn xuống đồng) */
export const retentionAmount = (total: bigint, bp: number) => (total * BigInt(Math.max(0, Math.min(bp, 10_000)))) / 10_000n;
export const RETENTION_BP_MIN = 500;
export const RETENTION_BP_MAX = 1_000;

export const READINESS_ITEMS = ['BUSINESS_REGISTRATION', 'FIRE_SAFETY_PCCC', 'SECURITY_ORDER_ANTT', 'FOOD_HYGIENE_VSATTP', 'PMS_SMOKE', 'OTA_SMOKE', 'VIETQR_SMOKE'] as const;
export type ReadinessItem = (typeof READINESS_ITEMS)[number];
export const READINESS_ITEM_LABEL: Record<ReadinessItem, string> = {
  BUSINESS_REGISTRATION: 'Đăng ký kinh doanh, giấy phép lưu trú',
  FIRE_SAFETY_PCCC: 'Nghiệm thu PCCC',
  SECURITY_ORDER_ANTT: 'Giấy chứng nhận đủ điều kiện ANTT',
  FOOD_HYGIENE_VSATTP: 'Giấy chứng nhận cơ sở đủ điều kiện VSATTP',
  PMS_SMOKE: 'Chạy thử PMS (hạng phòng, phòng, giá, tài khoản)',
  OTA_SMOKE: 'Kiểm tra kênh OTA (nguồn đặt, trang khách sạn)',
  VIETQR_SMOKE: 'Thử nhận tiền VietQR',
};

export interface RampStage { fromDate: string; capPct: number }
/** Trần phòng bán được một đêm theo giai đoạn mở bán dần (không có giai đoạn áp cho đêm đó = không giới hạn) */
export function rampCap(stages: readonly RampStage[], night: string, activeRooms: number): number | null {
  const s = [...stages].filter((x) => x.fromDate <= night).sort((a, b) => (a.fromDate < b.fromDate ? 1 : -1))[0];
  if (!s) return null;
  if (s.capPct >= 100) return null;
  return Math.floor((activeRooms * Math.max(0, s.capPct)) / 100);
}
/** Giai đoạn phải tăng dần theo ngày và theo phần trăm, kết thúc ở 100% */
export function rampStagesError(stages: readonly RampStage[]): string | null {
  if (!stages.length) return 'Cần ít nhất một giai đoạn';
  const s = [...stages].sort((a, b) => (a.fromDate < b.fromDate ? -1 : 1));
  for (let i = 0; i < s.length; i++) {
    if (s[i].capPct < 1 || s[i].capPct > 100) return 'Phần trăm phòng mở bán 1–100';
    if (i && s[i].fromDate === s[i - 1].fromDate) return 'Hai giai đoạn trùng ngày bắt đầu';
    if (i && s[i].capPct <= s[i - 1].capPct) return 'Phần trăm phòng mở bán phải tăng dần';
  }
  if (s[s.length - 1].capPct !== 100) return 'Giai đoạn cuối phải mở bán 100% số phòng';
  return null;
}

/** Cộng tháng cho ngày yyyy-mm-dd (ngày cuối tháng nếu tháng đích ngắn hơn): hạn bảo hành tính từ ngày nghiệm thu hoàn thành */
export function addMonthsIso(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10);
}
