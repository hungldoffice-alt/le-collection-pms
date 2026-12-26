import { NextResponse, type NextRequest } from 'next/server';
import { PROPERTY_COOKIE, propertyParam } from './lib/property-pages';

/**
 * Chưa đăng nhập thì chuyển về /login. Trang đặt phòng (/book), QR thanh toán (/pay) và QR concierge trong phòng (/stay), khảo sát sau lưu trú (/survey), lời mời nâng hạng phòng (/upgrade), nhận phòng trước (/checkin)
 * của khách công khai. Trang /stay, /survey gắn header x-lc-guest để layout bỏ thanh điều hướng PMS.
 */
export function middleware(req: NextRequest) {
  const res = route(req);
  // Phase 70: mã thiết bị ngẫu nhiên (không chứa thông tin cá nhân) để quản lý thu hồi phiên đăng nhập theo máy
  if (!req.cookies.get('lc_did')) res.cookies.set('lc_did', crypto.randomUUID().replace(/-/g, ''), { path: '/', maxAge: 60 * 60 * 24 * 365 * 2, sameSite: 'lax', httpOnly: true, secure: req.nextUrl.protocol === 'https:' });
  return res;
}

function route(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // Bản thể hiện hoá đơn điện tử cho khách tra cứu (QR, email): công khai, không có thanh điều hướng PMS
  if (pathname.startsWith('/invoice/')) {
    const headers = new Headers(req.headers);
    headers.set('x-lc-guest', '1');
    return NextResponse.next({ request: { headers } });
  }
  // /loa: máy loa thông báo (TV box, máy tính nhỏ cắm ampli) không đăng nhập tài khoản nhân viên, ghép bằng mã 6 số
  if (pathname.startsWith('/stay/') || pathname.startsWith('/survey/') || pathname.startsWith('/upgrade/') || pathname.startsWith('/checkin/') || pathname === '/loa') {
    const headers = new Headers(req.headers);
    headers.set('x-lc-guest', '1');
    return NextResponse.next({ request: { headers } });
  }
  // Trang đặt phòng và trang thanh toán QR của khách: công khai, luôn giao diện sáng (không đổi sáng, tối theo giờ như PMS)
  if (pathname.startsWith('/pay/') || pathname.startsWith('/book')) {
    const headers = new Headers(req.headers);
    headers.set('x-lc-public', '1');
    return NextResponse.next({ request: { headers } });
  }
  if (pathname.startsWith('/login')) return NextResponse.next();
  if (!req.cookies.get('lc_token')) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return withProperty(req);
}

/**
 * Cơ sở làm việc chung cho mọi trang (như chọn khách sạn trên Opera): mở trang theo cơ sở mà URL chưa có tham số thì gắn cơ sở đang chọn;
 * URL đã có tham số thì trang làm việc ở đúng cơ sở đó: header x-lc-property cho layout biết cơ sở của chính yêu cầu này.
 * Middleware KHÔNG ghi nhớ cơ sở (cookie): Next tự tải trước mọi liên kết trên trang, kể cả thẻ của cơ sở khác, nên ghi nhớ ở đây làm cơ sở
 * đang chọn tự đổi khi người dùng không bấm gì (kiểm toán UX 26/12/2026). Việc ghi nhớ nằm ở components/pms/property-remember.tsx,
 * chỉ chạy khi trang thật sự được mở, và chỉ ghi cơ sở nằm trong danh sách máy chủ trả cho tài khoản.
 */
function withProperty(req: NextRequest) {
  const param = propertyParam(req.nextUrl.pathname);
  const saved = req.cookies.get(PROPERTY_COOKIE)?.value ?? '';
  // Xem trước bản in trong cửa sổ bật lên (components/pms/print-preview.tsx): ?embed=1 thì layout bỏ thanh trên, menu
  const embed = req.nextUrl.searchParams.get('embed') === '1';
  const next = () => {
    if (!embed) return NextResponse.next();
    const headers = new Headers(req.headers);
    headers.set('x-lc-embed', '1');
    return NextResponse.next({ request: { headers } });
  };
  if (!param || req.method !== 'GET') return next();
  const sp = req.nextUrl.searchParams;
  if (!sp.has(param)) {
    if (!saved) return next();
    const url = req.nextUrl.clone();
    url.searchParams.set(param, saved);
    return NextResponse.redirect(url);
  }
  const value = sp.get(param) ?? '';
  const headers = new Headers(req.headers);
  headers.set('x-lc-property', value);
  if (embed) headers.set('x-lc-embed', '1');
  return NextResponse.next({ request: { headers } });
}

// Tệp PWA (manifest, service worker, trang mất mạng, biểu tượng) và bộ đọc giấy tờ (scan/: mã QR, chữ MRZ, dùng cả ở trang khách tự nhận phòng) mở không cần đăng nhập
export const config = { matcher: ['/((?!_next/|favicon.ico|manifest.webmanifest|sw.js|offline.html|icons/|brand/|scan/).*)'] };
