/**
 * Phase 112: nhận diện khách dùng chung toàn chuỗi (lễ tân, đặt phòng web, OTA, spa, nhà hàng).
 * Khoá chuẩn hoá được CSDL tự tính (trigger guests_identity, hàm lc_phone_e164 / lc_email_norm / lc_id_norm / lc_name_key);
 * các hàm dưới đây là bản giống hệt để chấm điểm, hiển thị và kiểm thử (tên có ký tự ngoài tiếng Việt như ø, ß thì CSDL là chuẩn).
 */

/** Điện thoại về E.164: giữ mã nước khi có "+" / "00"; số Việt Nam 0xxxxxxxxx, 84xxxxxxxxx, 9 số di động -> +84…; còn lại không đoán */
export function phoneE164(p: string | null | undefined): string | null {
  if (p == null) return null;
  const s = p.trim();
  let d = s.replace(/\D/g, '');
  if (!d) return null;
  if (s.startsWith('+')) {
    /* giữ nguyên */
  } else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('84') && (d.length === 11 || d.length === 12)) {
    /* đã có mã nước */
  } else if (d.startsWith('0') && (d.length === 10 || d.length === 11)) d = '84' + d.slice(1);
  else if (d.length === 9 && '35789'.includes(d[0])) d = '84' + d;
  else return null;
  if (d.startsWith('840')) d = '84' + d.slice(3);
  if (d.length < 8 || d.length > 15) return null;
  return '+' + d;
}

export function emailNorm(e: string | null | undefined): string | null {
  const v = (e ?? '').trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v : null;
}

export function idNorm(i: string | null | undefined): string | null {
  const v = (i ?? '').replace(/[\s.\-/]/g, '').toUpperCase();
  return v || null;
}

const fold = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** Họ tên bỏ dấu, viết thường, các chữ xếp theo thứ tự (không phụ thuộc thứ tự họ / tên như trên hộ chiếu, OTA) */
export function nameKey(n: string | null | undefined): string | null {
  const t = fold(n ?? '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).sort();
  return t.length ? t.join(' ') : null;
}

/** Jaro-Winkler cho hai chuỗi đã chuẩn hoá */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length ? 1 : 0;
  if (!a.length || !b.length) return 0;
  const win = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const ma = new Array<boolean>(a.length).fill(false);
  const mb = new Array<boolean>(b.length).fill(false);
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - win); j < Math.min(b.length, i + win + 1); j++) {
      if (mb[j] || a[i] !== b[j]) continue;
      ma[i] = mb[j] = true;
      m++;
      break;
    }
  }
  if (!m) return 0;
  let t = 0;
  for (let i = 0, k = 0; i < a.length; i++) {
    if (!ma[i]) continue;
    while (!mb[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (m / a.length + m / b.length + (m - t / 2) / m) / 3;
  let p = 0;
  while (p < Math.min(4, a.length, b.length) && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}

/**
 * Độ giống họ tên (0..1) trên khoá tên: so khớp từng chữ (Jaro-Winkler ≥ 0,9 coi là cùng chữ, bắt lỗi gõ),
 * điểm = số chữ khớp / số chữ của tên dài hơn. "Nguyen Van Hung" ~ "Hung Nguyen" = 2/3; "Nguyen Van Hungg" ~ "Nguyen Van Hung" = 1.
 */
export function nameSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  const ta = (nameKey(a) ?? '').split(' ').filter(Boolean);
  const tb = (nameKey(b) ?? '').split(' ').filter(Boolean);
  if (!ta.length || !tb.length) return 0;
  const used = new Array<boolean>(tb.length).fill(false);
  let hit = 0;
  for (const x of ta) {
    let best = -1, score = 0;
    tb.forEach((y, j) => {
      if (used[j]) return;
      const s = x === y ? 1 : jaroWinkler(x, y);
      if (s > score) { score = s; best = j; }
    });
    if (best >= 0 && score >= 0.9) { used[best] = true; hit++; }
  }
  return hit / Math.max(ta.length, tb.length);
}

export type MatchReason = 'ID' | 'EMAIL' | 'PHONE' | 'NAME' | 'NAME_DOB';
export const MATCH_REASON_LABEL: Record<MatchReason, string> = { ID: 'Cùng số giấy tờ', EMAIL: 'Cùng email', PHONE: 'Cùng số điện thoại', NAME: 'Tên giống nhau', NAME_DOB: 'Cùng tên và ngày sinh' };

export interface IdentityLike {
  fullName: string;
  phone?: string | null;
  email?: string | null;
  idNumber?: string | null;
  dateOfBirth?: string | null;
}

/** Tên phải giống tối thiểu bao nhiêu thì cùng email / điện thoại mới được coi là cùng người (email, số đại lý dùng chung cho nhiều khách) */
export const AUTO_MATCH_NAME_MIN = 0.66;

/**
 * Điểm giống nhau của hai hồ sơ (0..100) và lý do.
 * - cùng số giấy tờ: 100 (chắc chắn);
 * - cùng email / điện thoại VÀ tên giống: 90 / 85 (tự dùng lại hồ sơ); cùng email / điện thoại mà tên khác: 40 (chỉ gợi ý, có thể là đại lý, người nhà);
 * - cùng tên và ngày sinh: 80; chỉ tên giống: 50 × độ giống.
 */
export function matchScore(a: IdentityLike, b: IdentityLike): { score: number; reasons: MatchReason[]; auto: boolean } {
  const reasons: MatchReason[] = [];
  const ia = idNorm(a.idNumber), ib = idNorm(b.idNumber);
  if (ia && ib && ia === ib) return { score: 100, reasons: ['ID'], auto: true };
  const sim = nameSimilarity(a.fullName, b.fullName);
  const sameEmail = !!emailNorm(a.email) && emailNorm(a.email) === emailNorm(b.email);
  const pa = phoneE164(a.phone);
  const samePhone = !!pa && pa === phoneE164(b.phone);
  if (sameEmail) reasons.push('EMAIL');
  if (samePhone) reasons.push('PHONE');
  const sameDob = !!a.dateOfBirth && a.dateOfBirth === b.dateOfBirth;
  if (sim >= 0.99 && sameDob) reasons.push('NAME_DOB');
  else if (sim >= AUTO_MATCH_NAME_MIN) reasons.push('NAME');
  let score = 0;
  if ((sameEmail || samePhone) && sim >= AUTO_MATCH_NAME_MIN) score = sameEmail ? 90 : 85;
  else if (sameEmail || samePhone) score = 40;
  if (sim >= 0.99 && sameDob) score = Math.max(score, 80);
  score = Math.max(score, Math.round(50 * sim));
  // chỉ tự dùng lại khi chắc chắn; giấy tờ khác nhau rõ ràng thì không bao giờ tự gộp
  const auto = score >= 85 && !(ia && ib && ia !== ib);
  return { score, reasons, auto };
}

// ------------------------------------------------------------ sở thích có cấu trúc

export const PREF_CATEGORIES = ['ALLERGY', 'DIET', 'PILLOW', 'BED', 'ROOM', 'AMENITY', 'OTHER'] as const;
export type PrefCategory = (typeof PREF_CATEGORIES)[number];
export const PREF_LABEL: Record<PrefCategory, string> = {
  ALLERGY: 'Dị ứng',
  DIET: 'Ăn uống',
  PILLOW: 'Gối',
  BED: 'Giường',
  ROOM: 'Phòng',
  AMENITY: 'Vật dụng',
  OTHER: 'Khác',
};
/** Gợi ý nhanh khi nhập */
export const PREF_SUGGESTIONS: Record<PrefCategory, string[]> = {
  ALLERGY: ['Hải sản', 'Đậu phộng', 'Sữa', 'Gluten', 'Trứng', 'Phấn hoa', 'Lông vũ'],
  DIET: ['Ăn chay', 'Không ăn thịt bò', 'Không ăn thịt heo', 'Halal', 'Ít đường'],
  PILLOW: ['Gối cứng', 'Gối mềm', 'Gối thấp', 'Gối không lông vũ', 'Thêm gối'],
  BED: ['Giường đôi', 'Hai giường đơn', 'Thêm chăn'],
  ROOM: ['Tầng cao', 'Tầng thấp', 'Xa thang máy', 'Hướng biển', 'Phòng yên tĩnh', 'Không hút thuốc'],
  AMENITY: ['Nôi em bé', 'Ấm siêu tốc', 'Bàn ủi', 'Thêm nước suối'],
  OTHER: [],
};

// ------------------------------------------------------------ hạng khách gợi ý

export interface TierRule { tier: string; nights: number; ltv: bigint }
/** Mặc định: VIP1 từ 5 đêm hoặc 20 triệu, VIP2 từ 15 đêm hoặc 60 triệu, VIP3 từ 30 đêm hoặc 150 triệu (doanh thu thuần, chưa phí phục vụ, VAT) */
export const DEFAULT_TIER_RULES: TierRule[] = [
  { tier: 'VIP1', nights: 5, ltv: 20_000_000n },
  { tier: 'VIP2', nights: 15, ltv: 60_000_000n },
  { tier: 'VIP3', nights: 30, ltv: 150_000_000n },
];

/** "VIP1:5:20000000,VIP2:15:60000000,VIP3:30:150000000" (biến GUEST_TIER_RULES); sai định dạng thì dùng mặc định */
export function parseTierRules(raw: string | undefined | null): TierRule[] {
  if (!raw?.trim()) return DEFAULT_TIER_RULES;
  const out: TierRule[] = [];
  for (const part of raw.split(',')) {
    const m = /^\s*(VIP[1-3])\s*:\s*(\d{1,4})\s*:\s*(\d{1,13})\s*$/.exec(part);
    if (!m) return DEFAULT_TIER_RULES;
    out.push({ tier: m[1], nights: Number(m[2]), ltv: BigInt(m[3]) });
  }
  return out.sort((a, b) => a.tier.localeCompare(b.tier));
}

const RANK: Record<string, number> = { VIP1: 1, VIP2: 2, VIP3: 3 };
// Tách riêng để bộ dò tệp của Next (nft) không tính thử biểu thức bigint với `best` = null
const millions = (v: bigint) => (v / 1_000_000n).toString();
/** Hạng gợi ý theo số đêm đã ở hoặc giá trị trọn đời; hệ thống không tự đổi hạng, người có quyền bấm áp dụng */
export function suggestTier(stats: { nights: number; ltvNet: bigint }, rules: TierRule[] = DEFAULT_TIER_RULES): { tier: string | null; reason: string | null } {
  let best: TierRule | null = null;
  for (const r of rules) if ((stats.nights >= r.nights || stats.ltvNet >= r.ltv) && (!best || RANK[r.tier] > RANK[best.tier])) best = r;
  if (!best) return { tier: null, reason: null };
  return { tier: best.tier, reason: stats.nights >= best.nights ? `đã ở ${stats.nights} đêm (từ ${best.nights} đêm)` : `giá trị trọn đời từ ${millions(best.ltv)} triệu` };
}
export const tierRank = (t: string | null | undefined) => (t ? RANK[t] ?? 0 : 0);
