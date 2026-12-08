import { NextResponse, type NextRequest } from 'next/server';

/**
 * Chưa đăng nhập thì chuyển về /login. Trang đặt phòng (/book), QR thanh toán (/pay) và QR concierge trong phòng (/stay), khảo sát sau lưu trú (/survey)
 * của khách công khai. Trang /stay, /survey gắn header x-lc-guest để layout bỏ thanh điều hướng PMS.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // Bản thể hiện hoá đơn điện tử cho khách tra cứu (QR, email): công khai, không có thanh điều hướng PMS
  if (pathname.startsWith('/invoice/')) {
    const headers = new Headers(req.headers);
    headers.set('x-lc-guest', '1');
    return NextResponse.next({ request: { headers } });
  }
  if (pathname.startsWith('/stay/') || pathname.startsWith('/survey/')) {
    const headers = new Headers(req.headers);
    headers.set('x-lc-guest', '1');
    return NextResponse.next({ request: { headers } });
  }
  if (pathname.startsWith('/login') || pathname.startsWith('/pay/') || pathname.startsWith('/book')) return NextResponse.next();
  if (!req.cookies.get('lc_token')) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/((?!_next/|favicon.ico).*)'] };
