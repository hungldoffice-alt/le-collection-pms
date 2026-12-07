import { NextResponse, type NextRequest } from 'next/server';

/** Chưa đăng nhập thì chuyển về /login. Trang đặt phòng (/book) và QR thanh toán (/pay) của khách công khai. */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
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
