/** Định dạng hiển thị thống nhất (vi-VN). Tiền luôn là số nguyên VND, không có phần thập phân. */
export const money = (v: string | number | bigint) => {
  const s = String(v);
  const neg = s.startsWith('-');
  const n = BigInt(neg ? s.slice(1) : s).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return neg ? `-${n}` : n;
};
export const dmy = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
export const dm = (iso: string) => iso.slice(5, 10).split('-').reverse().join('/');
export const weekday = (iso: string) => ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(`${iso.slice(0, 10)}T00:00:00Z`).getUTCDay()];
