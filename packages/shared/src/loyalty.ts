/**
 * Phase 131: ví điểm thưởng dùng chung toàn chuỗi.
 * Tích điểm trên doanh thu thuần của folio đã đóng (phòng, ăn uống, spa), theo tỷ lệ từng bộ phận của cơ sở.
 * Giá trị điểm ghi nhận là doanh thu chưa thực hiện (Nợ TK doanh thu / Có 3387) tại cơ sở tích.
 * Khách dùng điểm thanh toán ở cơ sở khác: bù trừ nội bộ giữa hai cơ sở
 * (cùng pháp nhân: 336 / 136; khác pháp nhân: 3388 / 1388).
 */
export const LOYALTY_LIABILITY_ACCOUNT = '3387';
/** Bộ phận được tích điểm mặc định */
export const LOYALTY_DEPTS = ['ROOMS', 'FB', 'SPA'] as const;
export type LoyaltyDept = (typeof LOYALTY_DEPTS)[number];
export const LOYALTY_DEPT_LABEL: Record<LoyaltyDept, string> = { ROOMS: 'Phòng', FB: 'Ăn uống', SPA: 'Spa' };
/** Phương thức thanh toán không được tính điểm: công nợ đối tác (người trả là công ty / OTA), chính điểm thưởng, phiếu quà tặng */
export const LOYALTY_EXCLUDED_METHODS = ['CITY_LEDGER', 'LOYALTY', 'GIFT_VOUCHER'];

export interface LoyaltyConfig {
  enabled: boolean;
  /** tỷ lệ tích mặc định, phần vạn (100 = 1%) */
  defaultRateBp: number;
  /** giá trị một điểm (VND) */
  pointValue: bigint;
  /** số tháng điểm còn hạn; 0 = không hết hạn */
  expiryMonths: number;
}

export function loyaltyConfig(env: Record<string, string | undefined> = {}): LoyaltyConfig {
  const num = (v: string | undefined, d: number, max: number) => {
    const n = Number(v ?? d);
    return Number.isFinite(n) && n >= 0 && n <= max ? Math.floor(n) : d;
  };
  const pv = /^\d{1,9}$/.test(env.LOYALTY_POINT_VALUE_VND ?? '') && BigInt(env.LOYALTY_POINT_VALUE_VND!) > 0n ? BigInt(env.LOYALTY_POINT_VALUE_VND!) : 1000n;
  return { enabled: env.LOYALTY_ENABLED === 'on', defaultRateBp: num(env.LOYALTY_EARN_RATE_BP, 100, 2000), pointValue: pv, expiryMonths: num(env.LOYALTY_EXPIRY_MONTHS, 24, 120) };
}

export interface EarnLine {
  usaliDept: string;
  revenueAccount: string;
  net: bigint;
}

export interface EarnResult {
  /** doanh thu tính điểm (VND) */
  base: bigint;
  points: bigint;
  /** giá trị điểm (VND) = points × pointValue */
  value: bigint;
  /** phần giá trị ghi giảm từng TK doanh thu (để Nợ TK doanh thu / Có 3387) */
  byAccount: { account: string; value: bigint }[];
}

/**
 * Điểm cho một folio: doanh thu thuần các bộ phận có tỷ lệ tích (chỉ TK 511x), nhân phần khách tự trả
 * (trừ công nợ đối tác, điểm, phiếu quà tặng) trên tổng đã thanh toán; quy đổi theo giá trị điểm, làm tròn xuống.
 */
export function loyaltyEarn(lines: EarnLine[], rates: Record<string, number>, paid: { total: bigint; excluded: bigint }, pointValue: bigint): EarnResult {
  const zero: EarnResult = { base: 0n, points: 0n, value: 0n, byAccount: [] };
  if (paid.total <= 0n || pointValue <= 0n) return zero;
  const own = paid.excluded >= paid.total ? 0n : paid.total - (paid.excluded > 0n ? paid.excluded : 0n);
  const raw = new Map<string, { base: bigint; earn: bigint }>();
  for (const l of lines) {
    const rate = rates[l.usaliDept] ?? 0;
    if (rate <= 0 || !l.revenueAccount.startsWith('511')) continue;
    const x = raw.get(l.revenueAccount) ?? { base: 0n, earn: 0n };
    x.base += l.net;
    x.earn += (l.net * BigInt(rate)) / 10000n;
    raw.set(l.revenueAccount, x);
  }
  let base = 0n;
  let earn = 0n;
  for (const x of raw.values()) {
    if (x.base > 0n) {
      base += x.base;
      earn += x.earn;
    }
  }
  if (base <= 0n || earn <= 0n) return zero;
  // phần khách tự trả
  const scaledBase = (base * own) / paid.total;
  const scaledEarn = (earn * own) / paid.total;
  const points = scaledEarn / pointValue;
  if (points <= 0n) return { ...zero, base: scaledBase };
  const value = points * pointValue;
  // chia giá trị theo TK doanh thu, phần dư dồn vào TK lớn nhất
  const accts = [...raw.entries()].filter(([, x]) => x.earn > 0n).sort((a, b) => (b[1].earn > a[1].earn ? 1 : b[1].earn < a[1].earn ? -1 : a[0].localeCompare(b[0])));
  const byAccount = accts.map(([account, x]) => ({ account, value: (value * x.earn) / earn }));
  const rest = value - byAccount.reduce((a, b) => a + b.value, 0n);
  if (byAccount.length) byAccount[0].value += rest;
  return { base: scaledBase, points, value, byAccount: byAccount.filter((b) => b.value > 0n) };
}

export interface LotLike {
  id: string;
  remainingPoints: bigint;
  pointValue: bigint;
  earnPropertyId: string;
  expiresOn: string | null;
}

/**
 * Trừ điểm theo lô: lô sắp hết hạn trước, rồi lô cũ trước (thứ tự truyền vào đã sắp).
 * Số tiền phải chia hết cho giá trị điểm của các lô được dùng; thiếu điểm thì báo lỗi.
 */
export function allocateRedemption(lots: LotLike[], amount: bigint): { lotId: string; earnPropertyId: string; points: bigint; value: bigint }[] {
  if (amount <= 0n) throw new RangeError('Số tiền đổi điểm phải lớn hơn 0');
  let left = amount;
  const out: { lotId: string; earnPropertyId: string; points: bigint; value: bigint }[] = [];
  for (const l of lots) {
    if (left === 0n) break;
    if (l.remainingPoints <= 0n || l.pointValue <= 0n) continue;
    const want = left / l.pointValue;
    const take = want < l.remainingPoints ? want : l.remainingPoints;
    if (take <= 0n) continue;
    out.push({ lotId: l.id, earnPropertyId: l.earnPropertyId, points: take, value: take * l.pointValue });
    left -= take * l.pointValue;
  }
  if (left !== 0n) {
    const have = lots.reduce((a, l) => a + l.remainingPoints * l.pointValue, 0n);
    throw new RangeError(have < amount ? `Ví chỉ còn ${have.toString()} VND điểm thưởng` : 'Số tiền đổi điểm phải là bội số giá trị một điểm');
  }
  return out;
}

/** Bút toán bù trừ khi điểm tích ở cơ sở A được dùng ở cơ sở B */
export function loyaltyClearingAccounts(crossEntity: boolean) {
  return crossEntity
    ? { earnSide: { debit: '3387', credit: '3388' }, redeemSide: { debit: '1388', credit: '3387' } }
    : { earnSide: { debit: '3387', credit: '336' }, redeemSide: { debit: '136', credit: '3387' } };
}

/** Hạn dùng của lô: cuối tháng thứ N kể từ ngày tích; 0 tháng = không hết hạn */
export function loyaltyExpiry(earnedOn: string, months: number): string | null {
  if (!months) return null;
  const y = +earnedOn.slice(0, 4);
  const m = +earnedOn.slice(5, 7) - 1 + months;
  const yy = y + Math.floor(m / 12);
  const mm = (m % 12) + 1;
  const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${String(mm).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
}
