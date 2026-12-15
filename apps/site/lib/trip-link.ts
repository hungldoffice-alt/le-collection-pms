/** Đường dẫn chuyến đi khách dán vào app: chỉ nhận trang khách của PMS Le Collection (nhận phòng, phòng, thanh toán, góp ý). */
export type TripLink = { kind: 'checkin' | 'stay' | 'pay' | 'survey'; url: string };

const PATH = /^\/(checkin|stay|pay|survey)\/([A-Za-z0-9_-]{8,128})\/?$/;

/**
 * Trả về đường dẫn đã chuẩn hoá, hoặc null nếu không phải trang khách của PMS.
 * `pmsOrigin` (NEXT_PUBLIC_PMS_URL) có thì phải trùng nguồn; chưa cấu hình thì chỉ nhận https.
 */
export function parseTripLink(raw: string, pmsOrigin: string): TripLink | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.username || u.password) return null;
  if (pmsOrigin) {
    let o: URL;
    try { o = new URL(pmsOrigin); } catch { return null; }
    if (u.origin !== o.origin) return null;
  } else if (u.protocol !== 'https:') return null;
  const m = PATH.exec(u.pathname);
  if (!m) return null;
  return { kind: m[1] as TripLink['kind'], url: `${u.origin}/${m[1]}/${m[2]}` };
}
