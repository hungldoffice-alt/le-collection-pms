import { NextResponse, type NextRequest } from 'next/server';
import { LOCALES, DEFAULT_LOCALE } from './lib/locales';

/** "/" và đường dẫn thiếu ngôn ngữ: chuyển sang /vi, /en, /ko hoặc /zh theo trình duyệt. */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApp = pathname === '/app' || pathname.startsWith('/app/');
  if (isApp && LOCALES.some((l) => pathname === `/app/${l}` || pathname.startsWith(`/app/${l}/`))) return NextResponse.next();
  if (!isApp && LOCALES.some((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`))) return NextResponse.next();
  const accept = (req.headers.get('accept-language') || '').toLowerCase();
  const pick = LOCALES.map((l) => ({ l, i: accept.indexOf(l) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i)[0]?.l ?? DEFAULT_LOCALE;
  const url = req.nextUrl.clone();
  url.pathname = isApp ? `/app/${pick}` : `/${pick}${pathname === '/' ? '' : pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Không chạm vào trang quản trị, API, tệp tĩnh
  matcher: ['/((?!admin|api|sso|_next|img|brand|media|favicon|manifest|sw\\.js|robots\\.txt|sitemap\\.xml|.*\\..*).*)'],
};
