/**
 * Phase 29: tính giờ tăng ca / làm đêm từ chấm công, và kiểm tra điều kiện chấm công (mạng, vùng).
 * Giờ Việt Nam (UTC+7). Làm đêm theo Bộ luật Lao động: 22:00 đến 06:00 sáng hôm sau.
 */
const TZ_MS = 7 * 3600_000;
const DAY = 86_400_000;

/** Số phút trong khoảng [a, b) rơi vào 22:00–06:00 giờ Việt Nam */
export function nightMinutesBetween(a: Date, b: Date) {
  if (b <= a) return 0;
  let total = 0;
  // mốc 22:00 địa phương của ngày trước ngày bắt đầu, đi từng đêm
  const localA = a.getTime() + TZ_MS;
  let start = Math.floor(localA / DAY) * DAY - DAY + 22 * 3600_000 - TZ_MS;
  while (start < b.getTime()) {
    const end = start + 8 * 3600_000;
    const s = Math.max(start, a.getTime());
    const e = Math.min(end, b.getTime());
    if (e > s) total += e - s;
    start += DAY;
  }
  return Math.round(total / 60_000);
}

/** Tối thiểu bao nhiêu phút quá ca thì mới tính là đề nghị tăng ca */
export const OT_MIN_MINUTES = 15;

/** Phút làm quá giờ kết thúc ca (có ca), hoặc quá 8 giờ làm (không có ca) */
export function overtimeRequested(shiftEnd: Date | null, checkIn: Date, checkOut: Date, workedMinutes: number) {
  const over = shiftEnd ? Math.round((checkOut.getTime() - Math.max(shiftEnd.getTime(), checkIn.getTime())) / 60_000) : workedMinutes - 480;
  return over >= OT_MIN_MINUTES ? Math.min(over, 720) : 0;
}

export function normalizeIp(ip: string | undefined | null) {
  if (!ip) return '';
  const v = ip.trim();
  return v.startsWith('::ffff:') ? v.slice(7) : v;
}

function ipv4(ip: string) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((x) => x > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

export function ipInCidr(ip: string, cidr: string) {
  const [base, bits] = cidr.split('/');
  const a = ipv4(normalizeIp(ip));
  const b = ipv4(base);
  const n = Number(bits);
  if (a === null || b === null || !(n >= 0 && n <= 32)) return false;
  const mask = n === 0 ? 0 : (0xffffffff << (32 - n)) >>> 0;
  return ((a & mask) >>> 0) === ((b & mask) >>> 0);
}

/** Khoảng cách (mét) giữa hai toạ độ */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6_371_000;
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(lat2 - lat1);
  const dLng = r(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export type ClockPolicyLike = { enforce: boolean; allowedCidrs: string[]; lat: { toString(): string } | null; lng: { toString(): string } | null; radiusM: number | null };

/** Kiểm tra điều kiện chấm công. Trả null nếu được phép, hoặc lý do từ chối. */
export function clockAllowed(p: ClockPolicyLike | null, ip: string, lat?: number, lng?: number): string | null {
  if (!p?.enforce) return null;
  if (p.allowedCidrs.some((c) => ipInCidr(ip, c))) return null;
  if (p.lat !== null && p.lng !== null && p.radiusM && lat !== undefined && lng !== undefined) {
    const d = distanceM(Number(p.lat.toString()), Number(p.lng.toString()), lat, lng);
    if (d <= p.radiusM) return null;
    return `Vị trí cách cơ sở ${Math.round(d)} m (cho phép ${p.radiusM} m)`;
  }
  return p.radiusM ? 'Chấm công phải dùng mạng của cơ sở, hoặc bật định vị trên điện thoại khi ở cơ sở' : 'Chấm công phải dùng mạng nội bộ của cơ sở';
}
