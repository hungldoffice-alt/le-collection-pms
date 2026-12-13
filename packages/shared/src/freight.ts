/**
 * Phase 173–176: hàng mua từ đất liền ra đảo.
 * - Lô hàng ghép (173): nhiều đơn mua đi chung một chuyến phà / tàu hàng / container; cước, phí cảng phân bổ vào giá nhập theo
 *   khối lượng hoặc giá trị.
 * - Hàng đi đường (174): từ lúc tàu chạy đến lúc dỡ hàng, giá trị nằm ở TK 151; quá giờ đến dự kiến thì báo trễ.
 * - Dỡ hàng (175): mỗi dòng đếm đủ, thiếu, hỏng; phần thiếu / hỏng thành phiếu đòi tiền (giấy báo nợ) nhà xe hoặc nhà cung cấp,
 *   không vào kho nên không làm lệch giá bình quân.
 * - Vỏ bao bì ký quỹ (176): pallet, phuy, két, bình gas của nhà cung cấp: nhận, gửi trả đất liền, nhà cung cấp hoàn ký quỹ.
 */
import type { IsoDate } from './business-date';

export const FREIGHT_HUBS = ['HCM', 'HN', 'RACH_GIA', 'OTHER'] as const;
export type FreightHub = (typeof FREIGHT_HUBS)[number];
export const FREIGHT_HUB_LABEL: Record<FreightHub, string> = { HCM: 'TP. Hồ Chí Minh', HN: 'Hà Nội', RACH_GIA: 'Rạch Giá', OTHER: 'Nơi khác' };

export const FREIGHT_MODES = ['FERRY', 'CARGO_SHIP', 'CONTAINER', 'AIR'] as const;
export type FreightMode = (typeof FREIGHT_MODES)[number];
export const FREIGHT_MODE_LABEL: Record<FreightMode, string> = { FERRY: 'Phà, tàu cao tốc', CARGO_SHIP: 'Tàu hàng', CONTAINER: 'Container qua phà', AIR: 'Hàng không' };

export const SHIPMENT_STATUSES = ['DRAFT', 'DEPARTED', 'ARRIVED', 'CLOSED', 'CANCELLED'] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];
export const SHIPMENT_STATUS_LABEL: Record<ShipmentStatus, string> = { DRAFT: 'Đang gom hàng', DEPARTED: 'Đang đi đường', ARRIVED: 'Đã cập cảng', CLOSED: 'Đã dỡ xong', CANCELLED: 'Đã huỷ' };
/** Lô đang giữ hàng đi đường (TK 151) */
export const IN_TRANSIT_STATUSES: readonly ShipmentStatus[] = ['DEPARTED', 'ARRIVED'];

export const ALLOCATION_METHODS = ['WEIGHT', 'VALUE'] as const;
export type AllocationMethod = (typeof ALLOCATION_METHODS)[number];
export const ALLOCATION_LABEL: Record<AllocationMethod, string> = { WEIGHT: 'Theo khối lượng (kg)', VALUE: 'Theo giá trị hàng' };

export const VARIANCE_KINDS = ['SHORT_SHIPPED', 'TRANSIT_DAMAGED'] as const;
export type VarianceKind = (typeof VARIANCE_KINDS)[number];
export const VARIANCE_LABEL: Record<VarianceKind, string> = { SHORT_SHIPPED: 'Thiếu so với phiếu xếp hàng', TRANSIT_DAMAGED: 'Hỏng, ướt khi vận chuyển' };

export const LIABLE_PARTIES = ['CARRIER', 'SUPPLIER'] as const;
export type LiableParty = (typeof LIABLE_PARTIES)[number];
export const LIABLE_LABEL: Record<LiableParty, string> = { CARRIER: 'Nhà xe, hãng tàu', SUPPLIER: 'Nhà cung cấp' };
/** Mặc định nhà xe / hãng tàu chịu cả thiếu lẫn hỏng (chủ đầu tư chốt 13/12/2026); người dỡ hàng vẫn đổi được từng dòng */
export const defaultLiable = (_k: VarianceKind): LiableParty => 'CARRIER';

export const CLAIM_SETTLE_KINDS = ['OFFSET', 'CASH', 'BANK', 'WRITE_OFF'] as const;
export type ClaimSettleKind = (typeof CLAIM_SETTLE_KINDS)[number];
export const CLAIM_SETTLE_LABEL: Record<ClaimSettleKind, string> = { OFFSET: 'Trừ vào tiền phải trả', CASH: 'Thu tiền mặt', BANK: 'Thu chuyển khoản', WRITE_OFF: 'Xoá, công ty chịu' };

export const PACKAGING_KINDS = ['PALLET', 'DRUM', 'CRATE', 'CYLINDER', 'KEG', 'IBC', 'OTHER'] as const;
export type PackagingKind = (typeof PACKAGING_KINDS)[number];
export const PACKAGING_KIND_LABEL: Record<PackagingKind, string> = {
  PALLET: 'Pallet', DRUM: 'Phuy, can hoá chất', CRATE: 'Két, sọt', CYLINDER: 'Bình gas, bình khí', KEG: 'Bom bia', IBC: 'Bồn IBC', OTHER: 'Khác',
};
export const PACKAGING_MOVE_KINDS = ['RECEIVED', 'RETURN_SENT', 'CREDITED', 'REJECTED', 'LOST'] as const;
export type PackagingMoveKind = (typeof PACKAGING_MOVE_KINDS)[number];
export const PACKAGING_MOVE_LABEL: Record<PackagingMoveKind, string> = {
  RECEIVED: 'Nhận kèm hàng', RETURN_SENT: 'Gửi trả', CREDITED: 'Nhà cung cấp đã hoàn ký quỹ', REJECTED: 'Nhà cung cấp không nhận lại', LOST: 'Mất, hỏng tại cơ sở',
};

/**
 * Chia một số tiền theo trọng số (khối lượng gram hoặc giá trị đồng) bằng phần dư lớn nhất: tổng các phần đúng bằng số tiền,
 * dòng trọng số 0 nhận 0. Mọi trọng số bằng 0 thì chia đều.
 */
export function allocateFreight(total: bigint, weights: readonly bigint[]): bigint[] {
  if (total < 0n) throw new Error('Số tiền phân bổ không âm');
  if (!weights.length) return [];
  if (weights.some((w) => w < 0n)) throw new Error('Trọng số không âm');
  const sum = weights.reduce((a, w) => a + w, 0n);
  const ws = sum === 0n ? weights.map(() => 1n) : weights;
  const s = sum === 0n ? BigInt(weights.length) : sum;
  const base = ws.map((w) => (total * w) / s);
  let left = total - base.reduce((a, b) => a + b, 0n);
  const order = ws.map((w, i) => ({ i, rem: (total * w) % s })).sort((a, b) => (b.rem === a.rem ? a.i - b.i : b.rem > a.rem ? 1 : -1));
  for (const o of order) {
    if (left <= 0n) break;
    base[o.i] += 1n;
    left -= 1n;
  }
  return base;
}

/** Số thập phân (tối đa 4 chữ số lẻ, như số lượng kho) sang số nguyên × 10.000 */
export function scale4(v: string | number): bigint {
  const s = String(v).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`Số không hợp lệ: ${s}`);
  const [i, f = ''] = s.split('.');
  return BigInt(i) * 10_000n + BigInt((f + '0000').slice(0, 4));
}
/** Khối lượng kg (tối đa 3 chữ số lẻ) sang gram */
export const grams = (kg: string | number): bigint => scale4(kg) / 10n;

/** Chia giá trị một dòng theo số đủ / thiếu / hỏng: tổng đúng bằng giá trị dòng */
export function splitByQty(total: bigint, qtys: readonly (string | number)[]): bigint[] {
  return allocateFreight(total, qtys.map(scale4));
}

/** Giờ đến dự kiến: giờ đã khai, không có thì ngày tàu chạy + số ngày đi đường (14:00 giờ Việt Nam) */
export function shipmentEta(etaAt: Date | null, departedOn: IsoDate | null, leadDays: number): Date | null {
  if (etaAt) return etaAt;
  if (!departedOn) return null;
  const d = new Date(`${departedOn}T14:00:00+07:00`);
  return new Date(d.getTime() + leadDays * 86_400_000);
}
/** Số giờ trễ so với giờ đến dự kiến (0 nếu chưa trễ); đã cập cảng thì tính đến lúc cập cảng */
export function delayHours(eta: Date | null, arrivedAt: Date | null, now: Date): number {
  if (!eta) return 0;
  const end = arrivedAt ?? now;
  return Math.max(0, Math.floor((end.getTime() - eta.getTime()) / 3_600_000));
}
/** Lô còn đi đường, quá giờ đến dự kiến + thời gian chờ thì báo trễ */
export function isDelayed(eta: Date | null, arrivedAt: Date | null, now: Date, graceHours: number): boolean {
  return !arrivedAt && !!eta && now.getTime() > eta.getTime() + graceHours * 3_600_000;
}

/** Còn phải thu của một phiếu đòi tiền */
export const claimOutstanding = (amount: bigint, settlements: readonly { amount: bigint }[]) => amount - settlements.reduce((a, s) => a + s.amount, 0n);

export interface PackagingMoveLite {
  kind: PackagingMoveKind;
  qty: number;
  moveDate: string;
}
/**
 * Vị trí vỏ bao bì của một cơ sở với một nhà cung cấp, một loại vỏ: đang giữ = nhận − gửi trả − mất; đang trên đường trả =
 * gửi trả − đã hoàn − bị từ chối. `oldestHeld`: ngày nhận của vỏ giữ lâu nhất (nhập trước trả trước).
 */
export function packagingPosition(moves: readonly PackagingMoveLite[]) {
  const sum = (k: PackagingMoveKind) => moves.filter((m) => m.kind === k).reduce((a, m) => a + m.qty, 0);
  const received = sum('RECEIVED');
  const returned = sum('RETURN_SENT');
  const credited = sum('CREDITED');
  const rejected = sum('REJECTED');
  const lost = sum('LOST');
  let out = returned + lost;
  let oldestHeld: string | null = null;
  for (const m of [...moves].filter((x) => x.kind === 'RECEIVED').sort((a, b) => a.moveDate.localeCompare(b.moveDate))) {
    if (out >= m.qty) {
      out -= m.qty;
      continue;
    }
    oldestHeld = m.moveDate.slice(0, 10);
    break;
  }
  return { received, returned, credited, rejected, lost, onHand: received - returned - lost, inReturn: returned - credited - rejected, oldestHeld };
}
