/*
 * Service worker tối giản của Le Collection PMS: KHÔNG lưu đệm dữ liệu (đặt phòng, folio luôn lấy mới từ máy chủ).
 * Chỉ giữ sẵn trang báo mất mạng và biểu tượng; khi mở trang mà không có mạng thì hiện trang báo thay vì lỗi trình duyệt.
 */
const CACHE = 'lc-shell-v3'; // v3: icon khối, nền trong suốt
const OFFLINE = '/offline.html';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, '/icons/icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});
