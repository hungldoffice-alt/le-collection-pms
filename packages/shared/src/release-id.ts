/**
 * Mã ghi chú "Có gì mới" dạng YYYY-MM-DD-<số thứ tự>, ví dụ 2026-12-12-33.
 * So theo ngày rồi theo SỐ thứ tự. So chuỗi thông thường sai từ bản thứ 10 trong ngày ("2026-12-12-7" > "2026-12-12-33"),
 * làm hộp "Có gì mới" hiện lại ở mọi trang vì máy chủ không ghi nhận được là đã xem bản mới nhất.
 */
const RELEASE_ID = /^(\d{4}-\d{2}-\d{2})-(\d{1,6})$/;

export const isReleaseId = (id: string) => RELEASE_ID.test(id);

/** < 0: a cũ hơn b; 0: bằng; > 0: a mới hơn b. Mã không đúng dạng thì xếp sau mọi mã đúng dạng (coi là cũ nhất). */
export function compareReleaseId(a: string, b: string): number {
  const x = RELEASE_ID.exec(a);
  const y = RELEASE_ID.exec(b);
  if (!x || !y) return x ? 1 : y ? -1 : a < b ? -1 : a > b ? 1 : 0;
  if (x[1] !== y[1]) return x[1] < y[1] ? -1 : 1;
  return Number(x[2]) - Number(y[2]);
}

/** Bản a mới hơn bản đã xem (chưa xem gì = mới) */
export const isNewerRelease = (a: string, lastSeen: string | null | undefined) => !lastSeen || compareReleaseId(a, lastSeen) > 0;
