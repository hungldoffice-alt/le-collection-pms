/**
 * Đọc số tiền VND trên sao kê ngân hàng. Dấu chấm hoặc phẩy có thể là hàng nghìn hoặc thập phân tuỳ ngân hàng:
 * "2.500.000", "2,500,000", "2,500,000.00", "2.500.000,00", "2500000.0" đều là 2.500.000.
 * Có cả hai dấu thì dấu đứng sau cùng là thập phân; chỉ một loại dấu thì sau dấu cuối còn 1 hoặc 2 chữ số là thập phân.
 * Dấu trừ hoặc ngoặc đơn là số âm. Ô trống hoặc chỉ có gạch ngang trả 0; không đọc được trả null.
 */
export function parseStatementMoney(v: string): bigint | null {
  const raw = v.replace(/VND|VNĐ|₫|đ/gi, '').replace(/[\s\u00a0']/g, '').replace(/−/g, '-');
  if (!raw || /^-+$/.test(raw)) return 0n;
  const neg = /^\(.*\)$/.test(raw) || raw.startsWith('-') || raw.endsWith('-');
  const t = raw.replace(/[()+-]/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  const tail = last < 0 ? '' : t.slice(last + 1);
  const both = t.includes('.') && t.includes(',');
  const decimal = last >= 0 && (tail.length < 3 || (both && t.split(t[last]).length === 2));
  const whole = (decimal ? t.slice(0, last) : t).replace(/[.,]/g, '');
  if (whole.length > 15) return null;
  const n = BigInt(whole) + (decimal && /^[5-9]/.test(tail) ? 1n : 0n);
  return neg ? -n : n;
}
