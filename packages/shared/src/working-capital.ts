/**
 * Phase 156: vốn lưu động và chu kỳ chuyển đổi tiền mặt (CCC) theo tháng, từng pháp nhân và cả chuỗi.
 * - DSO (số ngày thu tiền) = phải thu khách hàng bình quân (131) ÷ doanh thu trong tháng × số ngày.
 * - DIO (số ngày tồn kho) = hàng tồn kho bình quân (152, 153, 155, 156) ÷ giá vốn / chi phí vật tư trong tháng × số ngày.
 * - DPO (số ngày trả tiền) = phải trả người bán bình quân (331) ÷ giá trị mua vào trong tháng × số ngày.
 * - CCC = DSO + DIO − DPO. Số bình quân = (đầu tháng + cuối tháng) ÷ 2.
 */
export interface WcMonthInput {
  month: string;
  days: number;
  arOpen: bigint;
  arClose: bigint;
  invOpen: bigint;
  invClose: bigint;
  apOpen: bigint;
  apClose: bigint;
  revenue: bigint;
  cogs: bigint;
  purchases: bigint;
}
export interface WcMonth {
  month: string;
  dso: number | null;
  dio: number | null;
  dpo: number | null;
  ccc: number | null;
  arAvg: bigint;
  invAvg: bigint;
  apAvg: bigint;
  revenue: bigint;
  cogs: bigint;
  purchases: bigint;
}

const avg = (a: bigint, b: bigint) => (a + b) / 2n;
/** số ngày, 1 chữ số thập phân; null khi mẫu số ≤ 0 */
export function daysRatio(balance: bigint, flow: bigint, days: number): number | null {
  if (flow <= 0n) return null;
  const b = balance < 0n ? 0n : balance;
  return Math.round(Number((b * BigInt(days) * 100n) / flow) / 10) / 10;
}

export function wcMonth(x: WcMonthInput): WcMonth {
  const arAvg = avg(x.arOpen, x.arClose);
  const invAvg = avg(x.invOpen, x.invClose);
  const apAvg = avg(x.apOpen, x.apClose);
  const dso = daysRatio(arAvg, x.revenue, x.days);
  const dio = daysRatio(invAvg, x.cogs, x.days);
  const dpo = daysRatio(apAvg, x.purchases, x.days);
  const ccc = dso === null && dio === null ? null : Math.round(((dso ?? 0) + (dio ?? 0) - (dpo ?? 0)) * 10) / 10;
  return { month: x.month, dso, dio, dpo, ccc, arAvg, invAvg, apAvg, revenue: x.revenue, cogs: x.cogs, purchases: x.purchases };
}

export interface WcThresholds {
  dsoMax: number;
  dioMax: number;
  dpoMin: number;
  cccMax: number;
  /** tăng so với bình quân 3 tháng trước, phần trăm */
  jumpPct: number;
}
export const WC_THRESHOLDS_DEFAULT: WcThresholds = { dsoMax: 30, dioMax: 45, dpoMin: 15, cccMax: 45, jumpPct: 25 };

export interface WcFlag {
  metric: 'DSO' | 'DIO' | 'DPO' | 'CCC';
  level: 'WARN' | 'HIGH';
  message: string;
}

const prevAvg = (hist: readonly WcMonth[], k: 'dso' | 'dio' | 'dpo' | 'ccc') => {
  const v = hist.map((m) => m[k]).filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/** Điểm nghẽn: vượt ngưỡng tuyệt đối (HIGH) hoặc tăng mạnh so với bình quân 3 tháng trước (WARN). DPO thấp = trả tiền quá sớm. */
export function wcFlags(m: WcMonth, prev3: readonly WcMonth[], t: WcThresholds = WC_THRESHOLDS_DEFAULT): WcFlag[] {
  const out: WcFlag[] = [];
  const jump = (k: 'dso' | 'dio' | 'ccc', name: 'DSO' | 'DIO' | 'CCC', what: string) => {
    const v = m[k];
    const p = prevAvg(prev3, k);
    if (v !== null && p !== null && p > 0 && v > p * (1 + t.jumpPct / 100) && v - p >= 3) out.push({ metric: name, level: 'WARN', message: `${what} tăng từ ${p.toFixed(1)} lên ${v.toFixed(1)} ngày so với bình quân 3 tháng trước` });
  };
  if (m.dso !== null && m.dso > t.dsoMax) out.push({ metric: 'DSO', level: 'HIGH', message: `Thu tiền chậm: ${m.dso.toFixed(1)} ngày (ngưỡng ${t.dsoMax})` });
  else jump('dso', 'DSO', 'Số ngày thu tiền');
  if (m.dio !== null && m.dio > t.dioMax) out.push({ metric: 'DIO', level: 'HIGH', message: `Tồn kho lâu: ${m.dio.toFixed(1)} ngày (ngưỡng ${t.dioMax})` });
  else jump('dio', 'DIO', 'Số ngày tồn kho');
  if (m.dpo !== null && m.dpo < t.dpoMin) out.push({ metric: 'DPO', level: 'WARN', message: `Trả nhà cung cấp sớm: ${m.dpo.toFixed(1)} ngày (dưới ${t.dpoMin}), cân nhắc dùng đủ hạn thanh toán` });
  if (m.ccc !== null && m.ccc > t.cccMax) out.push({ metric: 'CCC', level: 'HIGH', message: `Chu kỳ tiền mặt dài: ${m.ccc.toFixed(1)} ngày (ngưỡng ${t.cccMax})` });
  else jump('ccc', 'CCC', 'Chu kỳ tiền mặt');
  return out;
}

export const daysInMonth = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
export function monthsBack(month: string, n: number): string[] {
  const out: string[] = [];
  let y = +month.slice(0, 4);
  let m = +month.slice(5, 7);
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, '0')}`);
    m--;
    if (m === 0) { m = 12; y--; }
  }
  return out;
}
