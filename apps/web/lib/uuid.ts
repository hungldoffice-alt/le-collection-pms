/**
 * Mã ngẫu nhiên kiểu UUID v4 cho khoá chống ghi trùng (idempotency) ở trình duyệt.
 * crypto.randomUUID() chỉ có khi trang mở bằng https hoặc localhost; PMS trong mạng nội bộ chạy http (http://<IP máy>)
 * thì hàm này không tồn tại và trang folio / minibar báo lỗi. crypto.getRandomValues() chạy được cả trên http.
 */
export function newId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
