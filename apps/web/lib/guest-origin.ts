import { headers } from 'next/headers';
import QRCode from 'qrcode';

/** Địa chỉ trang khách (QR concierge): GUEST_WEB_ORIGIN nếu đặt, không thì theo máy đang phục vụ trang (chỉ gọi ở server) */
export async function guestOrigin() {
  const h = (await headers());
  return process.env.GUEST_WEB_ORIGIN ?? `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
}

/** SVG mã QR cho đường dẫn trang khách */
export const qrSvg = (url: string) => QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#17534F' } });
