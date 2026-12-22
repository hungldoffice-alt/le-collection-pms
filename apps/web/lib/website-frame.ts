/** Địa chỉ trong mạng nội bộ: IP hoặc localhost, không có tên miền */
const isLan = (h: string) => h === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(h);

/**
 * Bản mạng nội bộ: PMS và website chạy trên cùng một máy, khác cổng. Đổi địa chỉ máy trong đường dẫn website theo địa chỉ đang mở PMS,
 * để IP máy đổi (đổi Wi-Fi) hoặc mở bằng localhost thì khung quản trị và cookie đăng nhập vẫn chạy. Tên miền thật giữ nguyên.
 */
export function websiteUrlFor(url: string, page: { protocol: string; hostname: string }): string {
  const u = new URL(url);
  if (u.protocol === 'http:' && page.protocol === 'http:' && isLan(u.hostname) && isLan(page.hostname)) u.hostname = page.hostname;
  return u.toString();
}

/**
 * Trang quản trị nhúng được khi cùng giao thức và cùng site với PMS (pms.lecollection.vn và lecollection.vn, hoặc cùng máy trong mạng nội bộ);
 * khác site thì trình duyệt không giữ cookie đăng nhập (SameSite=Lax) trong khung, phải mở thẻ mới.
 */
export function canEmbedWebsite(url: string, page: { protocol: string; hostname: string }): boolean {
  const u = new URL(websiteUrlFor(url, page));
  return u.protocol === page.protocol && (u.hostname === page.hostname || page.hostname.endsWith(`.${u.hostname.replace(/^www\./, '')}`));
}
