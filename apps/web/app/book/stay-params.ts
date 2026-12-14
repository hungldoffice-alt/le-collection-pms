const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Ngày nhận / trả hợp lệ (đúng dạng, trả sau nhận, tối đa 30 đêm); sai thì bỏ, trang dùng ngày mặc định */
export function validStay(checkIn?: string, checkOut?: string): { checkIn?: string; checkOut?: string } {
  if (typeof checkIn !== 'string' || typeof checkOut !== 'string' || !DATE.test(checkIn) || !DATE.test(checkOut)) return {};
  const a = Date.parse(checkIn + 'T00:00:00Z'), b = Date.parse(checkOut + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || b - a > 30 * 864e5) return {};
  return { checkIn, checkOut };
}
