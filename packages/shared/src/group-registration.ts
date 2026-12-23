/** Phiếu đăng ký lưu trú theo đoàn: xếp khách của từng đặt phòng vào từng phòng, chỗ chưa có tên để trống cho khách tự ghi. */
export interface GroupRegGuest { fullName: string; nationality: string | null }
export interface GroupRegStay {
  /** Khách đứng tên, xếp vào phòng đầu tiên */
  guest: GroupRegGuest;
  /** Khách ở cùng đã khai; room = số phòng nếu đã biết */
  sharers: (GroupRegGuest & { room: string | null })[];
  /** Tổng người lớn + trẻ em của đặt phòng */
  pax: number;
  rooms: string[];
}

/**
 * Mỗi phần tử trả về là một phòng (cùng thứ tự stay.rooms), gồm các dòng khách; null = dòng trống.
 * Mỗi phòng ít nhất một dòng. Số khách chia đều cho các phòng, phần dư vào các phòng đầu. Khách đã khai không bao giờ bị bỏ:
 * khai nhiều hơn số khách của đặt phòng thì thêm dòng.
 */
export function groupRegistrationLines(stay: GroupRegStay): (GroupRegGuest | null)[][] {
  const n = stay.rooms.length;
  if (!n) return [];
  const named: GroupRegGuest[][] = stay.rooms.map(() => []);
  const strip = (g: GroupRegGuest): GroupRegGuest => ({ fullName: g.fullName, nationality: g.nationality });
  named[0].push(strip(stay.guest));
  const size = stay.rooms.map((_, i) => Math.max(1, Math.floor(stay.pax / n) + (i < stay.pax % n ? 1 : 0)));
  const loose: GroupRegGuest[] = [];
  for (const s of stay.sharers) {
    const i = s.room === null ? -1 : stay.rooms.indexOf(s.room);
    if (i >= 0) named[i].push(strip(s));
    else loose.push(strip(s));
  }
  for (const g of loose) {
    const i = named.findIndex((x, k) => x.length < size[k]);
    named[i >= 0 ? i : 0].push(g);
  }
  // Phòng khai dư khách thì bớt dòng trống ở phòng khác, để tổng số dòng vẫn bằng số khách
  let extra = named.reduce((a, x, i) => a + Math.max(0, x.length - size[i]), 0);
  for (let i = n - 1; i >= 0 && extra > 0; i--) {
    const cut = Math.min(extra, size[i] - Math.max(1, named[i].length));
    if (cut > 0) { size[i] -= cut; extra -= cut; }
  }
  return named.map((x, i) => [...x, ...Array<null>(Math.max(0, size[i] - x.length)).fill(null)]);
}
