import { DEPARTMENTS, isDepartment, lineVatConsistent, taxCategoryOf, type EInvoiceTaxCategory } from '@lc/shared';

/** Dòng folio tối thiểu để dựng hoá đơn */
export interface SrcLine {
  department: string;
  revenueAccount: string;
  description: string;
  type: string;
  quantity: number;
  net: bigint;
  serviceCharge: bigint;
  vat: bigint;
  gross: bigint;
  vatBp: number;
  serviceChargeBp: number;
}

export interface InvLine {
  lineNo: number;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: bigint;
  net: bigint;
  vatBp: number;
  vat: bigint;
  amount: bigint;
  /** Phase 93: nhóm thuế của dòng */
  taxCategory: EInvoiceTaxCategory;
}

export interface Built {
  lines: InvLine[];
  net: bigint;
  vat: bigint;
  total: bigint;
  excluded: bigint;
}

/**
 * Bồi thường, thu nhập khác (TK 711), tiền bán phiếu quà tặng (TK 3387, lập hoá đơn khi khách dùng phiếu) và
 * chênh lệch tỷ giá (515 / 635, không phải doanh thu bán hàng) không lập hoá đơn ở đây
 */
const outOfScope = (l: SrcLine) => l.revenueAccount.startsWith('711') || l.revenueAccount === '3387' || l.revenueAccount === '515' || l.revenueAccount === '635';
const unitOf = (dept: string) => (dept === 'ROOM' || dept === 'EXTRA_BED' ? 'Đêm' : 'Lần');
const round = (n: bigint, bp: number) => (n * BigInt(bp) + 5000n) / 10000n;

/**
 * Gộp dòng folio thành dòng hoá đơn: mỗi bộ phận và thuế suất một dòng (giá chưa thuế), phí phục vụ tách dòng riêng
 * theo thuế suất. Giảm trừ, điều chỉnh sau Night Audit cộng thẳng vào bộ phận của nó. Tổng hoá đơn khớp đúng tổng folio
 * (trừ khoản bồi thường).
 */
export function buildLines(src: SrcLine[]): Built {
  type G = { dept: string; vatBp: number; scBp: number; qty: number; net: bigint; sc: bigint; vat: bigint; parts: number };
  const groups = new Map<string, G>();
  let excluded = 0n;
  for (const l of src) {
    if (outOfScope(l)) {
      excluded += l.gross;
      continue;
    }
    const k = `${l.department}|${l.vatBp}`;
    const g = groups.get(k) ?? { dept: l.department, vatBp: l.vatBp, scBp: l.serviceChargeBp, qty: 0, net: 0n, sc: 0n, vat: 0n, parts: 0 };
    if (l.type === 'CHARGE') g.qty += l.quantity;
    g.net += l.net;
    g.sc += l.serviceCharge;
    g.vat += l.vat;
    g.parts++;
    if (l.serviceChargeBp) g.scBp = l.serviceChargeBp;
    groups.set(k, g);
  }
  const lines: InvLine[] = [];
  const sc = new Map<string, { scBp: number; vatBp: number; net: bigint; vat: bigint }>();
  for (const g of [...groups.values()].sort((a, b) => order(a.dept) - order(b.dept) || a.vatBp - b.vatBp)) {
    if (g.net === 0n && g.sc === 0n && g.vat === 0n) continue;
    if (g.net < 0n || g.sc < 0n) throw new Error(`Bộ phận ${g.dept} có tổng âm sau giảm trừ, không lập hoá đơn được`);
    const vatSc = round(g.sc, g.vatBp);
    const vatNet = g.vat - vatSc;
    // Phase 93: mỗi dòng một thuế suất; thuế của dòng phải đúng thuế suất đó (chỉ cho lệch làm tròn của từng dòng folio)
    if (!lineVatConsistent(g.net, g.vatBp, vatNet, 2 * g.parts + 1)) throw new Error(`Thuế GTGT của bộ phận ${g.dept} không khớp thuế suất ${g.vatBp / 100}%: kiểm tra lại dòng folio trước khi lập hoá đơn`);
    let qty = g.qty > 0 ? g.qty : 1;
    if (g.net % BigInt(qty) !== 0n) qty = 1;
    const name = isDepartment(g.dept) ? DEPARTMENTS[g.dept].name : g.dept;
    lines.push({ lineNo: 0, name, unit: qty === 1 && g.qty !== 1 ? 'Lần' : unitOf(g.dept), quantity: qty, unitPrice: g.net / BigInt(qty), net: g.net, vatBp: g.vatBp, vat: vatNet, amount: g.net + vatNet, taxCategory: taxCategoryOf(g.dept) });
    if (g.sc > 0n) {
      const k = `${g.scBp}|${g.vatBp}`;
      const s = sc.get(k) ?? { scBp: g.scBp, vatBp: g.vatBp, net: 0n, vat: 0n };
      s.net += g.sc;
      s.vat += vatSc;
      sc.set(k, s);
    }
  }
  for (const s of sc.values()) {
    lines.push({ lineNo: 0, name: `Phí phục vụ ${s.scBp / 100}%`, unit: 'Lần', quantity: 1, unitPrice: s.net, net: s.net, vatBp: s.vatBp, vat: s.vat, amount: s.net + s.vat, taxCategory: 'SERVICE_CHARGE' });
  }
  lines.forEach((l, i) => (l.lineNo = i + 1));
  const net = lines.reduce((a, l) => a + l.net, 0n);
  const vat = lines.reduce((a, l) => a + l.vat, 0n);
  return { lines, net, vat, total: net + vat, excluded };
}

const ORDER = Object.keys(DEPARTMENTS);
const order = (d: string) => (ORDER.includes(d) ? ORDER.indexOf(d) : 999);

/** Ký hiệu hoá đơn máy tính tiền: C (có mã) + 2 số cuối năm + M + 2 chữ tự đặt */
export const symbolFor = (at: Date, suffix: string) => `C${vnYear(at) % 100}M${suffix}`;
export const vnYear = (at: Date) => new Date(at.getTime() + 7 * 3_600_000).getUTCFullYear();

/** Hình thức thanh toán ghi trên hoá đơn */
export function paymentLabel(methods: string[]): string {
  const set = new Set<string>(methods.map((m) => (m === 'CASH' ? 'TM' : m === 'CITY_LEDGER' ? 'Công nợ' : m === 'GIFT_VOUCHER' ? 'Phiếu quà tặng' : 'CK')));
  if (!set.size) return 'TM/CK';
  return ['TM', 'CK', 'Công nợ'].filter((x) => set.has(x)).join('/');
}

/** Ghi chú bắt buộc khi có dòng thuế suất 8% (giảm 2% thuế GTGT đến hết 31/12/2026) */
export const vatNote = (lines: { vatBp: number }[]) => (lines.some((l) => l.vatBp === 800) ? 'Thuế suất 8% áp dụng giảm thuế GTGT theo Nghị quyết 204/2025/QH15.' : null);
