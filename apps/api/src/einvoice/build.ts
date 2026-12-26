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
  /** Phase 111: TTĐB nằm trong giá chưa VAT trên hoá đơn; phí thu hộ nhà nước không lên hoá đơn GTGT */
  excise?: bigint;
  levy?: bigint;
  vatOnServiceCharge?: boolean;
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
// Phase 111: chỉ doanh thu bán hàng (511x) lên hoá đơn; chi hộ / thu hộ (1388, 3388…) cũng ngoài hoá đơn
const outOfScope = (l: SrcLine) => !l.revenueAccount.startsWith('511');
const unitOf = (dept: string) => (dept === 'ROOM' || dept === 'EXTRA_BED' || dept === 'ROOM_UNUSED' ? 'Đêm' : 'Lần');
const round = (n: bigint, bp: number) => (n * BigInt(bp) + 5000n) / 10000n;

/**
 * Gộp dòng folio thành dòng hoá đơn: mỗi bộ phận và thuế suất một dòng (giá chưa thuế), phí phục vụ tách dòng riêng
 * theo thuế suất. Giảm trừ, điều chỉnh sau Night Audit cộng thẳng vào bộ phận của nó. Tổng hoá đơn khớp đúng tổng folio
 * (trừ khoản bồi thường).
 */
export function buildLines(src: SrcLine[]): Built {
  type G = { dept: string; vatBp: number; scBp: number; scTaxed: boolean; qty: number; net: bigint; sc: bigint; vat: bigint; parts: number };
  const groups = new Map<string, G>();
  let excluded = 0n;
  for (const l of src) {
    if (outOfScope(l)) {
      excluded += l.gross;
      continue;
    }
    const scTaxed = l.vatOnServiceCharge !== false;
    const k = `${l.department}|${l.vatBp}|${scTaxed ? 1 : 0}`;
    const g = groups.get(k) ?? { dept: l.department, vatBp: l.vatBp, scBp: l.serviceChargeBp, scTaxed, qty: 0, net: 0n, sc: 0n, vat: 0n, parts: 0 };
    if (l.type === 'CHARGE') g.qty += l.quantity;
    // TTĐB là một phần giá bán chưa VAT (giá tính VAT gồm TTĐB); phí thu hộ nhà nước không thuộc hoá đơn GTGT
    g.net += l.net + (l.excise ?? 0n);
    excluded += l.levy ?? 0n;
    g.sc += l.serviceCharge;
    g.vat += l.vat;
    g.parts++;
    if (l.serviceChargeBp) g.scBp = l.serviceChargeBp;
    groups.set(k, g);
  }
  const lines: InvLine[] = [];
  const sc = new Map<string, { scBp: number; vatBp: number; net: bigint; vat: bigint }>();
  // phí phục vụ ngoài giá tính VAT (quy tắc BASE_AMOUNT): dòng phí phục vụ không tính thuế
  for (const g of [...groups.values()].sort((a, b) => order(a.dept) - order(b.dept) || a.vatBp - b.vatBp)) {
    if (g.net === 0n && g.sc === 0n && g.vat === 0n) continue;
    if (g.net < 0n || g.sc < 0n) throw new Error(`Bộ phận ${g.dept} có tổng âm sau giảm trừ, không lập hoá đơn được`);
    const vatSc = g.scTaxed ? round(g.sc, g.vatBp) : 0n;
    const vatNet = g.vat - vatSc;
    // Phase 93: mỗi dòng một thuế suất; thuế của dòng phải đúng thuế suất đó (chỉ cho lệch làm tròn của từng dòng folio)
    if (!lineVatConsistent(g.net, g.vatBp, vatNet, 2 * g.parts + 1)) throw new Error(`Thuế GTGT của bộ phận ${g.dept} không khớp thuế suất ${g.vatBp / 100}%: kiểm tra lại dòng folio trước khi lập hoá đơn`);
    let qty = g.qty > 0 ? g.qty : 1;
    if (g.net % BigInt(qty) !== 0n) qty = 1;
    const name = isDepartment(g.dept) ? DEPARTMENTS[g.dept].name : g.dept;
    lines.push({ lineNo: 0, name, unit: qty === 1 && g.qty !== 1 ? 'Lần' : unitOf(g.dept), quantity: qty, unitPrice: g.net / BigInt(qty), net: g.net, vatBp: g.vatBp, vat: vatNet, amount: g.net + vatNet, taxCategory: taxCategoryOf(g.dept) });
    if (g.sc > 0n) {
      const scVatBp = g.scTaxed ? g.vatBp : 0;
      const k = `${g.scBp}|${scVatBp}`;
      const s = sc.get(k) ?? { scBp: g.scBp, vatBp: scVatBp, net: 0n, vat: 0n };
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
  const set = new Set<string>(methods.map((m) => (m === 'CASH' ? 'TM' : m === 'CITY_LEDGER' ? 'Công nợ' : m === 'GIFT_VOUCHER' ? 'Phiếu quà tặng' : m === 'LOYALTY' ? 'Điểm thưởng' : 'CK')));
  if (!set.size) return 'TM/CK';
  return ['TM', 'CK', 'Công nợ'].filter((x) => set.has(x)).join('/');
}

/** Ghi chú bắt buộc khi có dòng thuế suất 8% (giảm 2% thuế GTGT đến hết 31/12/2026) */
export const vatNote = (lines: { vatBp: number }[]) => (lines.some((l) => l.vatBp === 800) ? 'Thuế suất 8% áp dụng giảm thuế GTGT theo Nghị quyết 204/2025/QH15.' : null);
