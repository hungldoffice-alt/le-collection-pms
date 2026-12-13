/**
 * Phase 130: đồ vải luân chuyển theo 3 trạng thái và định mức (par) theo số phòng.
 * Định mức mặc định 3,0 lần (một bộ trên giường, một bộ trong kho sạch, một bộ ở xưởng giặt);
 * tồn dùng được toàn chuỗi dưới 2,8 lần thì báo mua hàng.
 */
export const LINEN_STATES = ['ON_PROPERTY_CLEAN', 'IN_TRANSIT', 'AT_LAUNDRY_PLANT'] as const;
export type LinenStateCode = (typeof LINEN_STATES)[number];
export const LINEN_STATE_LABEL: Record<LinenStateCode, string> = {
  ON_PROPERTY_CLEAN: 'Tại cơ sở (trên giường, kho sạch)',
  IN_TRANSIT: 'Đang chuyển đi giặt',
  AT_LAUNDRY_PLANT: 'Tại xưởng giặt',
};

export const LINEN_MOVE_KINDS = ['OPENING', 'PURCHASE', 'DISPATCH', 'PLANT_INTAKE', 'RETURN_CLEAN', 'DISCARD', 'LOST', 'COUNT_ADJUST'] as const;
export type LinenMoveKindCode = (typeof LINEN_MOVE_KINDS)[number];
export const LINEN_MOVE_LABEL: Record<LinenMoveKindCode, string> = {
  OPENING: 'Số đầu kỳ',
  PURCHASE: 'Mua mới',
  DISPATCH: 'Gửi đi giặt',
  PLANT_INTAKE: 'Xưởng nhận',
  RETURN_CLEAN: 'Nhận về sạch',
  DISCARD: 'Hỏng, loại bỏ',
  LOST: 'Ghi mất',
  COUNT_ADJUST: 'Điều chỉnh kiểm đếm',
};

/** Định mức mặc định (phần trăm của số bộ cho mọi phòng): 300 = 3,0 lần */
export const LINEN_PAR_DEFAULT_PCT = 300;
export const linenParAlertPct = (raw: string | undefined) => {
  const n = Number(raw ?? 280);
  return Number.isFinite(n) && n > 0 && n <= 1000 ? Math.round(n) : 280;
};

export interface ParInput {
  /** tổng tồn ở 3 trạng thái (đang luân chuyển, dùng được) */
  usable: number;
  rooms: number;
  perRoomQty: number;
  parPct: number;
  alertPct: number;
}
export interface ParResult {
  /** số cái cho một lượt phủ mọi phòng */
  perTurn: number;
  /** số cái theo định mức (perTurn × par) */
  target: number;
  /** tồn so với một lượt phủ, phần trăm (280 = 2,8 lần); null khi không theo dõi định mức */
  ratioPct: number | null;
  /** số cái cần mua để về định mức */
  shortfall: number;
  belowAlert: boolean;
}

export function linenPar(a: ParInput): ParResult {
  const perTurn = Math.max(0, a.rooms) * Math.max(0, a.perRoomQty);
  if (perTurn === 0) return { perTurn: 0, target: 0, ratioPct: null, shortfall: 0, belowAlert: false };
  const target = Math.ceil((perTurn * a.parPct) / 100);
  const ratioPct = Math.floor((Math.max(0, a.usable) * 100) / perTurn);
  return { perTurn, target, ratioPct, shortfall: Math.max(0, target - a.usable), belowAlert: ratioPct < a.alertPct };
}

/** "2,80 lần" */
export const parLabel = (pct: number | null) => (pct === null ? 'Không theo dõi' : `${(pct / 100).toFixed(2).replace('.', ',')} lần`);

export interface LifecycleInput {
  sent: number;
  cleanReturned: number;
  rewash: number;
  discarded: number;
  lost: number;
  unitCost: bigint | null;
  occupiedRooms: number;
}
export interface LifecycleResult {
  /** tỷ lệ giặt lại trên số gửi, phần vạn (bp) */
  rewashBp: number | null;
  /** tỷ lệ hỏng + mất trên số gửi, phần vạn */
  lossBp: number | null;
  /** giá trị đồ hỏng và mất (VND) theo đơn giá */
  writeOffValue: bigint;
  /** chi phí đồ vải hao hụt trên mỗi phòng có khách (VND) */
  costPerOccupiedRoom: bigint | null;
}

export function linenLifecycle(a: LifecycleInput): LifecycleResult {
  const bp = (n: number) => (a.sent > 0 ? Math.round((n * 10000) / a.sent) : null);
  const writeOffValue = (a.unitCost ?? 0n) * BigInt(a.discarded + a.lost);
  return { rewashBp: bp(a.rewash), lossBp: bp(a.discarded + a.lost), writeOffValue, costPerOccupiedRoom: a.occupiedRooms > 0 ? writeOffValue / BigInt(a.occupiedRooms) : null };
}

/** Số lần giặt bình quân mỗi cái: tổng lượt nhận về sạch / số cái đã đưa vào dùng */
export const avgWashCycles = (cleanReturns: number, pieces: number) => (pieces > 0 ? Math.round((cleanReturns * 10) / pieces) / 10 : null);

/** Phân bổ số nhận về: sạch + hỏng + giặt lại + thiếu = gửi; thiếu âm = nhận thêm đồ giặt lại của chuyến trước */
export function linenReceiveSplit(sent: number, clean: number, damaged: number, rewash: number) {
  const shortage = sent - clean - damaged - rewash;
  return { shortage, extraFromPlant: shortage < 0 ? -shortage : 0, pendingAtPlant: rewash + Math.max(0, shortage) };
}
