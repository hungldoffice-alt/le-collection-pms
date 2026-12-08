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
