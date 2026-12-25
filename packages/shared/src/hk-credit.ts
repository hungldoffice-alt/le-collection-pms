/**
 * Phase 121: điểm công dọn phòng theo loại việc và chia phòng cho nhân viên buồng phòng đang trong ca sao cho khối lượng
 * mỗi người lệch trung bình không quá ±10% (khi chia được). Điểm tính phần trăm công: 100 = 1,00 công (một phòng trả tiêu chuẩn).
 */
export const HK_TASK_TYPES = ['CHECKOUT_DIRTY', 'STAY_OVER', 'DEEP_CLEAN', 'VILLA_TURNOVER'] as const;
export type HkTaskTypeCode = (typeof HK_TASK_TYPES)[number];
export const HK_TASK_LABEL: Record<HkTaskTypeCode, string> = {
  CHECKOUT_DIRTY: 'Phòng khách trả',
  STAY_OVER: 'Phòng khách ở tiếp',
  DEEP_CLEAN: 'Tổng vệ sinh',
  VILLA_TURNOVER: 'Biệt thự khách trả',
};
/** Mặc định khi cơ sở chưa đặt: trả phòng 1,00; ở tiếp 0,50; tổng vệ sinh 2,00; biệt thự trả 1,50 */
export const DEFAULT_HK_CREDITS: Record<HkTaskTypeCode, number> = { CHECKOUT_DIRTY: 100, STAY_OVER: 50, DEEP_CLEAN: 200, VILLA_TURNOVER: 150 };

export interface HkRoomState {
  /** phòng còn bẩn / đang dọn */
  dirty: boolean;
  /** khách vừa trả hoặc trả hôm nay */
  departure: boolean;
  /** khách đang ở tiếp */
  occupied: boolean;
  /** phòng ngủ trong biệt thự */
  villa: boolean;
  deepCleanDue: boolean;
}

/** Loại việc của phòng hôm nay; null = không cần dọn */
export function hkTaskType(r: HkRoomState): HkTaskTypeCode | null {
  if (r.deepCleanDue && !r.occupied) return 'DEEP_CLEAN';
  if (!r.dirty) return null;
  if (r.departure) return r.villa ? 'VILLA_TURNOVER' : 'CHECKOUT_DIRTY';
  if (r.occupied) return 'STAY_OVER';
  return r.villa ? 'VILLA_TURNOVER' : 'CHECKOUT_DIRTY';
}

export interface BalanceRoom { id: string; credits: number; priority: number }
export interface BalanceAttendant { id: string; /** điểm đã giữ (phòng đang dọn, không chia lại) */ base?: number }
export interface BalanceResult {
  assignments: Record<string, string>;
  loads: Record<string, number>;
  mean: number;
  /** lệch lớn nhất so với trung bình, % (0 khi chỉ một người) */
  spreadPct: number;
  withinCorridor: boolean;
}

/**
 * Chia phòng: phòng nặng trước (cùng điểm thì phòng ưu tiên trước), mỗi phòng cho người đang nhẹ nhất; sau đó đổi / chuyển
 * từng phòng giữa người nặng nhất và nhẹ nhất khi làm giảm chênh lệch. Cùng đầu vào luôn ra cùng kết quả (sắp theo id khi bằng nhau).
 */
export function balanceAssign(rooms: BalanceRoom[], attendants: BalanceAttendant[], corridorPct = 10): BalanceResult {
  const loads: Record<string, number> = {};
  for (const a of attendants) loads[a.id] = a.base ?? 0;
  const assignments: Record<string, string> = {};
  if (!attendants.length) return { assignments, loads, mean: 0, spreadPct: 0, withinCorridor: rooms.length === 0 };
  const ids = attendants.map((a) => a.id).sort();
  const lightest = () => ids.reduce((m, id) => (loads[id] < loads[m] ? id : m), ids[0]);
  const sorted = [...rooms].sort((a, b) => b.credits - a.credits || a.priority - b.priority || a.id.localeCompare(b.id));
  for (const r of sorted) {
    const who = lightest();
    assignments[r.id] = who;
    loads[who] += r.credits;
  }
  // cải thiện: chuyển hoặc đổi một phòng giữa người nặng nhất và nhẹ nhất nếu chênh lệch giảm
  for (let iter = 0; iter < 200; iter++) {
    const hi = ids.reduce((m, id) => (loads[id] > loads[m] ? id : m), ids[0]);
    const lo = lightest();
    const gap = loads[hi] - loads[lo];
    if (gap <= 0) break;
    let best: { kind: 'move' | 'swap'; a: string; b?: string; gain: number } | null = null;
    const hiRooms = sorted.filter((r) => assignments[r.id] === hi);
    const loRooms = sorted.filter((r) => assignments[r.id] === lo);
    for (const r of hiRooms) {
      const g = gap - Math.abs(gap - 2 * r.credits);
      if (g > 0 && (!best || g > best.gain)) best = { kind: 'move', a: r.id, gain: g };
      for (const s of loRooms) {
        const d = r.credits - s.credits;
        if (d <= 0) continue;
        const g2 = gap - Math.abs(gap - 2 * d);
        if (g2 > 0 && (!best || g2 > best.gain)) best = { kind: 'swap', a: r.id, b: s.id, gain: g2 };
      }
    }
    if (!best) break;
    const ra = sorted.find((r) => r.id === best!.a)!;
    assignments[ra.id] = lo;
    loads[hi] -= ra.credits;
    loads[lo] += ra.credits;
    if (best.kind === 'swap') {
      const rb = sorted.find((r) => r.id === best!.b)!;
      assignments[rb.id] = hi;
      loads[lo] -= rb.credits;
      loads[hi] += rb.credits;
    }
  }
  const vals = ids.map((id) => loads[id]);
  const mean = vals.reduce((a, b) => a + b, 0) / ids.length;
  const spreadPct = mean > 0 ? Math.round((Math.max(...vals.map((v) => Math.abs(v - mean))) / mean) * 1000) / 10 : 0;
  return { assignments, loads, mean: Math.round(mean * 10) / 10, spreadPct, withinCorridor: spreadPct <= corridorPct };
}

export interface QueueKey { priority: number; /** lễ tân báo dọn gấp */ rush?: boolean; vip: boolean; earlyCheckIn: boolean; eta: string | null; number: string }
/**
 * Thứ tự dọn: nhóm ưu tiên (khách đến hôm nay chưa sạch trước) rồi phòng lễ tân báo dọn gấp, khách VIP / xin nhận sớm, rồi giờ đến dự kiến sớm hơn,
 * cuối cùng số phòng. Phòng không có giờ đến xếp sau phòng có giờ đến trong cùng nhóm.
 */
export function hkQueueCompare(a: QueueKey, b: QueueKey): number {
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (!!a.rush !== !!b.rush) return a.rush ? -1 : 1;
  const fa = a.vip || a.earlyCheckIn ? 0 : 1;
  const fb = b.vip || b.earlyCheckIn ? 0 : 1;
  if (fa !== fb) return fa - fb;
  if (a.eta !== b.eta) return a.eta === null ? 1 : b.eta === null ? -1 : a.eta.localeCompare(b.eta);
  return a.number.localeCompare(b.number);
}
