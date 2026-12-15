/* Service worker app khách Le Collection.
 * Ảnh, logo, tệp tĩnh: lấy bộ nhớ trước. Trang app: lấy mạng trước, mất mạng thì dùng bản đã lưu.
 * Không lưu trang đặt phòng, thanh toán, quản trị, API. */
const VERSION = 'lc-app-v1';
const SHELL = ['/app/vi', '/app/en', '/app/ko', '/app/zh'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).catch(() => undefined).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/^\/(admin|api)(\/|$)/.test(url.pathname)) return;
  const isStatic = /^\/(_next\/static|img|brand|media)\//.test(url.pathname);
  if (isStatic) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  if (req.mode === 'navigate' && url.pathname.startsWith('/app/')) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || caches.match('/app/vi'))));
  }
});
