/**
 * Phase 125: xếp lịch spa theo 3 nguồn lực (kỹ thuật viên đủ kỹ năng, phòng trị liệu phù hợp, giới tính khách yêu cầu),
 * xoay tua công bằng giữa kỹ thuật viên đang trong ca, và tiền tip của khách.
 */

/** Kỹ thuật viên làm được dịch vụ: chưa khai báo kỹ năng nào = làm được mọi dịch vụ (dữ liệu cũ); đã khai báo thì chỉ các dịch vụ đó */
export function spaQualified(skills: ReadonlySet<string> | undefined, serviceId: string): boolean {
  return !skills || skills.size === 0 || skills.has(serviceId);
}

export interface SpaRoomLike {
  id: string;
  name: string;
  capacity: number;
  isVip: boolean;
}

/**
 * Phòng trị liệu dùng được cho dịch vụ: đủ chỗ cho số khách (dịch vụ đôi cần phòng từ 2 giường), dịch vụ chỉ làm ở phòng VIP thì chỉ phòng VIP.
 * Thứ tự tự xếp: phòng nhỏ nhất đủ chỗ trước, phòng thường trước phòng VIP (giữ phòng đôi / VIP cho khách cần), rồi theo tên.
 */
export function spaRoomsFor<T extends SpaRoomLike>(rooms: T[], pax: number, vipOnly: boolean): T[] {
  return rooms
    .filter((r) => r.capacity >= pax && (!vipOnly || r.isVip))
    .sort((a, b) => a.capacity - b.capacity || Number(a.isVip) - Number(b.isVip) || a.name.localeCompare(b.name, 'vi', { numeric: true }));
}

export interface SpaTurnLike {
  therapistId: string;
  startsAt: Date | string;
  minutes: number;
  /** khách yêu cầu đích danh kỹ thuật viên: không tính vào tua */
  requested: boolean;
}

export interface RotationRow {
  therapistId: string;
  name: string;
  /** số tua thường (không tính khách yêu cầu) trong ngày */
  turns: number;
  /** tổng phút tua thường */
  minutes: number;
  /** số lịch khách yêu cầu đích danh */
  requested: number;
  /** giờ bắt đầu tua thường gần nhất (ISO), null = chưa nhận tua */
  lastTurnAt: string | null;
}

/** Gom lịch trong ngày thành bảng tua cho từng kỹ thuật viên (kể cả người chưa có lịch) */
export function spaRotation(therapists: { id: string; name: string }[], turns: SpaTurnLike[]): RotationRow[] {
  const rows = new Map<string, RotationRow>(therapists.map((t) => [t.id, { therapistId: t.id, name: t.name, turns: 0, minutes: 0, requested: 0, lastTurnAt: null }]));
  for (const x of turns) {
    const r = rows.get(x.therapistId);
    if (!r) continue;
    if (x.requested) {
      r.requested++;
      continue;
    }
    r.turns++;
    r.minutes += x.minutes;
    const at = new Date(x.startsAt).toISOString();
    if (!r.lastTurnAt || at > r.lastTurnAt) r.lastTurnAt = at;
  }
  return rotationOrder([...rows.values()]);
}

/**
 * Thứ tự nhận tua kế tiếp: ít tua thường nhất trước; bằng tua thì ít phút hơn trước;
 * bằng nữa thì ai nhận tua gần nhất sớm hơn (hoặc chưa nhận) trước; cuối cùng theo tên.
 * Lịch khách yêu cầu đích danh không làm kỹ thuật viên mất lượt.
 */
export function rotationOrder<T extends RotationRow>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      a.turns - b.turns ||
      a.minutes - b.minutes ||
      (a.lastTurnAt ?? '').localeCompare(b.lastTurnAt ?? '') ||
      a.name.localeCompare(b.name, 'vi'),
  );
}

/** Độ lệch tua: (nhiều nhất − ít nhất) số tua thường; 0 = đều tuyệt đối */
export function rotationSpread(rows: RotationRow[]): number {
  if (!rows.length) return 0;
  const t = rows.map((r) => r.turns);
  return Math.max(...t) - Math.min(...t);
}

export const SPA_TIP_METHODS = ['CASH', 'CARD', 'TRANSFER'] as const;
export type SpaTipMethod = (typeof SPA_TIP_METHODS)[number];
export const SPA_TIP_METHOD_LABEL: Record<SpaTipMethod, string> = { CASH: 'Tiền mặt khách đưa trực tiếp', CARD: 'Quẹt thẻ tại quầy spa', TRANSFER: 'Chuyển khoản / QR' };
/** Tip tối đa cho một lịch (chặn gõ nhầm số) */
export const SPA_TIP_MAX_VND = 20_000_000n;
