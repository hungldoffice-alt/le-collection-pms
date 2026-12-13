/**
 * Phase 144: vòng đời lưu trữ tệp và chi phí hạ tầng trên mỗi phòng.
 * - Ảnh vận hành không mang giá trị pháp lý (kiểm định thương hiệu, kiểm tra thiết bị) cũ hơn 60 ngày: thu nhỏ, nén lại.
 * - Chứng từ / bản scan có giá trị pháp lý, thuế (biên bản nghiệm thu, ảnh mua hàng không hoá đơn, ảnh hư hỏng…) cũ hơn
 *   365 ngày: chuyển nguyên vẹn sang kho lạnh (thư mục / bucket gắn ngoài), kiểm SHA-256 trước khi xoá bản nóng; KHÔNG nén.
 * - Tệp niêm phong (hồ sơ sự cố, môi trường) không bao giờ nén; chuyển lạnh như chứng từ.
 */
export const COMPRESSIBLE_CATEGORIES = ['QA', 'INSPECTION', 'HK_CHECK'] as const;
export const COLD_CATEGORIES = ['CERTIFICATE', 'DAMAGE', 'LOCAL_PURCHASE', 'INCIDENT', 'ENVIRONMENT'] as const;
/** Ảnh công khai (ảnh phòng, ảnh đại diện, thực đơn spa…) phục vụ web đặt phòng: giữ nóng, không nén */
export const HOT_ONLY_CATEGORIES = ['HERO', 'ROOM_GALLERY', 'SPA_MENU', 'BRAND_KIT', 'FLOOR_PLAN'] as const;

export type TierAction = 'COMPRESS' | 'COLD' | null;

export interface TierInput {
  category: string;
  mime: string;
  createdAt: Date;
  tier: 'HOT' | 'COLD';
  compressedAt: Date | null;
  sizeBytes: number;
}

export interface TierOptions {
  compressAfterDays?: number;
  coldAfterDays?: number;
  /** ảnh nhỏ hơn số byte này không nén (không đáng) */
  minCompressBytes?: number;
  compressCategories?: readonly string[];
  coldCategories?: readonly string[];
}

const DAY = 86_400_000;

/** Việc cần làm với một tệp tại thời điểm now */
export function tierAction(m: TierInput, now: Date, o: TierOptions = {}): TierAction {
  if (m.tier === 'COLD') return null;
  const age = (now.getTime() - m.createdAt.getTime()) / DAY;
  const compressCats = o.compressCategories ?? COMPRESSIBLE_CATEGORIES;
  const coldCats = o.coldCategories ?? COLD_CATEGORIES;
  if (coldCats.includes(m.category)) return age >= (o.coldAfterDays ?? 365) ? 'COLD' : null;
  if (compressCats.includes(m.category)) {
    if (m.compressedAt) return null;
    if (m.mime !== 'image/jpeg' && m.mime !== 'image/png') return null;
    if (m.sizeBytes < (o.minCompressBytes ?? 300_000)) return null;
    return age >= (o.compressAfterDays ?? 60) ? 'COMPRESS' : null;
  }
  return null;
}

/** Kích thước sau khi thu nhỏ: cạnh dài tối đa maxEdge, giữ tỉ lệ, không phóng to */
export function fitWithin(width: number, height: number, maxEdge = 1600): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= maxEdge) return { width, height };
  const k = maxEdge / long;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

export interface CostAllocInput {
  propertyId: string;
  /** số phòng đang kinh doanh (không tính phòng ngừng bán dài hạn) */
  rooms: number;
  /** dung lượng tệp của cơ sở (byte) */
  bytes: bigint;
}

/**
 * Chia chi phí hạ tầng tháng cho các cơ sở: phần lưu trữ theo dung lượng tệp của cơ sở, phần còn lại (máy chủ, CSDL, sao lưu,
 * mạng) theo số phòng. Tổng khớp từng đồng (phần lẻ cho cơ sở lớn nhất). Trả chi phí và chi phí mỗi phòng.
 */
export function allocateInfraCost(props: CostAllocInput[], storageCost: bigint, otherCost: bigint) {
  const totalRooms = props.reduce((a, p) => a + p.rooms, 0);
  const totalBytes = props.reduce((a, p) => a + p.bytes, 0n);
  const share = (cost: bigint, w: (p: CostAllocInput) => bigint, total: bigint) => {
    if (total <= 0n || props.length === 0) return props.map(() => 0n);
    const raw = props.map((p) => (cost * w(p)) / total);
    let rest = cost - raw.reduce((a, x) => a + x, 0n);
    // phần lẻ: cơ sở có trọng số lớn nhất trước
    const order = props.map((p, i) => i).sort((a, b) => (w(props[b]) > w(props[a]) ? 1 : w(props[b]) < w(props[a]) ? -1 : a - b));
    for (const i of order) {
      if (rest <= 0n) break;
      raw[i] += 1n;
      rest -= 1n;
    }
    return raw;
  };
  // không có tệp nào: phần lưu trữ cũng chia theo phòng
  const st = totalBytes > 0n ? share(storageCost, (p) => p.bytes, totalBytes) : share(storageCost, (p) => BigInt(p.rooms), BigInt(totalRooms));
  const ot = share(otherCost, (p) => BigInt(p.rooms), BigInt(totalRooms));
  return props.map((p, i) => {
    const cost = st[i] + ot[i];
    return { propertyId: p.propertyId, rooms: p.rooms, bytes: p.bytes, storageCost: st[i], otherCost: ot[i], cost, costPerRoom: p.rooms > 0 ? cost / BigInt(p.rooms) : null };
  });
}
