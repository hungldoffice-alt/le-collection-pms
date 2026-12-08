// Bản sao của apps/web/app/invoice/[code]/words.ts (web không dùng gói @lc/shared); sửa thì sửa cả hai.
const D = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];

function triple(n: number, full: boolean): string {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const u = n % 10;
  const out: string[] = [];
  if (h || full) out.push(`${D[h]} trăm`);
  if (t > 1) out.push(`${D[t]} mươi`);
  else if (t === 1) out.push('mười');
  else if (u && (h || full)) out.push('linh');
  if (u) out.push(u === 1 && t > 1 ? 'mốt' : u === 5 && t > 0 ? 'lăm' : u === 4 && t > 1 ? 'tư' : D[u]);
  return out.join(' ');
}

function below1e9(n: bigint, lead: boolean): string {
  const units = ['', ' nghìn', ' triệu'];
  const groups = [Number(n % 1000n), Number((n / 1000n) % 1000n), Number(n / 1000000n)];
  const parts: string[] = [];
  let started = !lead;
  for (let i = 2; i >= 0; i--) {
    const g = groups[i];
    if (!g) continue;
    parts.push(triple(g, started) + units[i]);
    started = true;
  }
  return parts.join(' ');
}

function read(n: bigint, lead: boolean): string {
  const B = 1_000_000_000n;
  if (n < B) return below1e9(n, lead);
  const rest = n % B;
  return `${read(n / B, lead)} tỷ${rest ? ' ' + below1e9(rest, false) : ''}`;
}

/** Đọc số tiền bằng chữ (VND), ví dụ 1.134.000 → "Một triệu một trăm ba mươi tư nghìn đồng" */
export function vndWords(value: string | number): string {
  let n = BigInt(value);
  const neg = n < 0n;
  if (neg) n = -n;
  if (n === 0n) return 'Không đồng';
  const s = (neg ? 'âm ' : '') + read(n, true).replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng';
}
