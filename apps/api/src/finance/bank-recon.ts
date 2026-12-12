/**
 * Phase 61: khớp dòng sao kê ngân hàng với dòng sổ cái của tài khoản 112x.
 * Mọi khoản tiền qua ngân hàng (khách chuyển khoản / VietQR, thu công nợ đại lý, trả nhà cung cấp, phí cà thẻ) đều đã có
 * bút toán trên 112x, nên khớp với sổ cái là đủ cả ba nguồn mà không phải dò từng phân hệ.
 * Thứ tự: (1) số tham chiếu / số chứng từ xuất hiện trong nội dung, cùng số tiền, trong khoảng ngày; (2) chỉ một dòng sổ cùng
 * số tiền trong khoảng ngày. Nhiều ứng viên ngang nhau thì để treo cho kế toán chọn (không đoán).
 */
export interface StmtLite { id: string; transactionRef: string; valueDate: string; amount: bigint; description: string }
export interface BookLite { id: string; postingDate: string; amount: bigint; voucherNo: string; text: string }
export interface MatchResult { stmtId: string; bookId: string; rule: 'AUTO_REF' | 'AUTO_AMOUNT' }

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

export function matchStatement(stmts: StmtLite[], book: BookLite[], windowDays: number): MatchResult[] {
  const used = new Set<string>();
  const out: MatchResult[] = [];
  const pending: StmtLite[] = [];
  // lượt 1: theo tham chiếu
  for (const s of [...stmts].sort((a, b) => a.valueDate.localeCompare(b.valueDate))) {
    const desc = norm(`${s.description} ${s.transactionRef}`);
    const cands = book.filter((b) => !used.has(b.id) && b.amount === s.amount && days(b.postingDate, s.valueDate) <= windowDays);
    const byRef = cands.filter((b) => {
      const v = norm(b.voucherNo);
      const ref = norm(s.transactionRef);
      return (v.length >= 4 && desc.includes(v)) || (ref.length >= 6 && norm(b.text).includes(ref));
    });
    if (byRef.length === 1) {
      used.add(byRef[0].id);
      out.push({ stmtId: s.id, bookId: byRef[0].id, rule: 'AUTO_REF' });
    } else pending.push(s);
  }
  // lượt 2: một ứng viên duy nhất theo số tiền và ngày; dòng sao kê cùng số tiền cạnh tranh cùng ứng viên thì bỏ qua
  for (const s of pending) {
    const cands = book.filter((b) => !used.has(b.id) && b.amount === s.amount && days(b.postingDate, s.valueDate) <= windowDays);
    if (cands.length !== 1) continue;
    const rivals = pending.filter((o) => o !== s && o.amount === s.amount && days(cands[0].postingDate, o.valueDate) <= windowDays && !out.some((m) => m.stmtId === o.id));
    if (rivals.length) continue;
    used.add(cands[0].id);
    out.push({ stmtId: s.id, bookId: cands[0].id, rule: 'AUTO_AMOUNT' });
  }
  return out;
}

/** Đọc số tiền trên sao kê: "1.234.567", "1,234,567", "-500000", "(500.000)" */
export function parseVnd(v: string): bigint | null {
  const t = v.trim();
  if (!t) return null;
  const neg = /^\(.*\)$/.test(t) || t.startsWith('-');
  const d = t.replace(/[^\d]/g, '');
  if (!d || d.length > 15) return null;
  return neg ? -BigInt(d) : BigInt(d);
}
