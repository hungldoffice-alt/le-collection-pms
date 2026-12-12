/** Định dạng gọn cho câu trả lời của trợ lý AI: tiền VND có dấu chấm, phần trăm 1 chữ số. */
export function vnd(v: string | number | bigint | null | undefined): string | null {
  if (v === null || v === undefined || v === '') return null;
  const n = BigInt(typeof v === 'number' ? Math.round(v) : v);
  const neg = n < 0n;
  const s = (neg ? -n : n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}${s} ₫`;
}

export function pct(part: number, whole: number): string {
  return whole > 0 ? `${((part * 100) / whole).toFixed(1)}%` : '0%';
}

export function addDays(d: string, n: number): string {
  return new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
}

export const isoDate = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : null);

/**
 * Phase 27: chữ do khách / đối tác / OTA nhập (tên, ghi chú, yêu cầu, nhận xét, tên công ty) được bọc trong dấu ranh giới
 * để trợ lý AI coi là dữ liệu, không phải lệnh (chống chèn lệnh gián tiếp). Xoá mọi dấu ranh giới có sẵn trong chữ
 * để không ai đóng khung sớm được, bỏ ký tự điều khiển, cắt 500 ký tự.
 */
export const UNTRUSTED_OPEN = '«UNTRUSTED_TEXT»';
export const UNTRUSTED_CLOSE = '«/UNTRUSTED_TEXT»';
export function untrusted(v: string | null | undefined): string | undefined {
  if (v === null || v === undefined) return undefined;
  const s = String(v)
    .replace(/«\/?UNTRUSTED_TEXT»/gi, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u2028-\u202E\u2060-\u206F]/g, ' ')
    .slice(0, 500);
  if (!s.trim()) return undefined;
  return `${UNTRUSTED_OPEN}${s}${UNTRUSTED_CLOSE}`;
}
