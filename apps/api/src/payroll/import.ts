/**
 * 15/12/2026: đọc file Excel "Bảng lương tháng …" của công ty (sheet "Bảng lương") để nhập nguyên số liệu vào PMS.
 * Thuần (không đọc CSDL): nhận ma trận giá trị ô đã lấy kết quả công thức, trả về các dòng đã chuẩn hoá và lỗi.
 *
 * Cột được nhận theo tiêu đề (hai hàng tiêu đề: nhóm + cột con), không theo vị trí, để file thêm/bớt cột vẫn đọc được.
 * Hai cột "BHTN (1%)" trùng tên: cột thuộc nhóm "Các khoản trích vào chi phí doanh nghiệp" là phần doanh nghiệp đóng,
 * cột thuộc nhóm "Các khoản trích trừ vào lương" là phần người lao động.
 */

export type CellValue = string | number | boolean | Date | null;

export interface ImportedRow {
  row: number; // số hàng trong file (để báo lỗi)
  code: string;
  fullName: string;
  unit: string; // cột BỘ PHẬN trong file (CÔNG TY, LE GARDEN, …)
  position: string;
  kind: string; // Phân loại: Chính thức / Thử việc / Công nhật
  /** cột "Bảo hiểm" = Có */
  insured: boolean;
  baseSalary: bigint;
  stdDays: number;
  paidDays: number;
  salary: bigint;
  lunch: bigint;
  holidayDays: number;
  holidayPay: bigint;
  otHours: number;
  otPay: bigint;
  allowance: bigint;
  bonus: bigint;
  gross: bigint;
  insuranceSalary: bigint;
  erUnion: bigint;
  erSi: bigint;
  erHi: bigint;
  erUi: bigint;
  empSi: bigint;
  empHi: bigint;
  empUi: bigint;
  pit: bigint;
  adjustment: bigint;
  advance: bigint;
  net: bigint;
  /** thực lĩnh trong file trừ (tổng thu nhập − BH − thuế − tạm ứng + cộng bù): phần làm tròn */
  rounding: bigint;
  note: string | null;
}

export interface ParsedPayroll {
  sheet: string;
  title: string | null;
  rows: ImportedRow[];
  /** dòng có mã nhưng không có lương tháng này (tổng thu nhập và thực lĩnh bằng 0) */
  empty: { row: number; code: string; fullName: string }[];
  errors: string[];
}

/** bỏ dấu, chữ thường, gộp khoảng trắng: so tiêu đề cột không phụ thuộc cách gõ */
export const norm = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

type Key = Exclude<keyof ImportedRow, 'row' | 'rounding' | 'erUnion' | 'erSi' | 'erHi' | 'erUi' | 'empSi' | 'empHi' | 'empUi'>;
/** tiêu đề (đã norm) → trường; khớp khi tiêu đề BẮT ĐẦU bằng chuỗi này */
const HEADERS: [string, Key][] = [
  ['ma nhan vien', 'code'],
  ['ho va ten', 'fullName'],
  ['bo phan', 'unit'],
  ['chuc vu', 'position'],
  ['phan loai', 'kind'],
  ['bao hiem', 'insured'],
  ['luong chinh', 'baseSalary'],
  ['cong chuan', 'stdDays'],
  ['tong cong huong luong', 'paidDays'],
  ['tong luong thuc te', 'salary'],
  ['phu cap an trua', 'lunch'],
  ['cong nop', 'holidayDays'],
  ['luong nop', 'holidayPay'],
  ['gio tang ca', 'otHours'],
  ['tien tang ca', 'otPay'],
  ['phu cap, ho tro', 'allowance'],
  ['thuong', 'bonus'],
  ['tong thu nhap', 'gross'],
  ['luong dong bao hiem', 'insuranceSalary'],
  ['thue tncn', 'pit'],
  ['cong bu', 'adjustment'],
  ['tam ung', 'advance'],
  ['thuc linh', 'net'],
  ['ghi chu', 'note'],
];
const REQUIRED: Key[] = ['code', 'fullName', 'gross', 'net'];
const NUMS: Key[] = ['stdDays', 'paidDays', 'holidayDays', 'otHours'];
const MONEY: Key[] = ['baseSalary', 'salary', 'lunch', 'holidayPay', 'otPay', 'allowance', 'bonus', 'gross', 'insuranceSalary', 'pit', 'adjustment', 'advance', 'net'];

const toNum = (v: CellValue): number => {
  if (v === null || v === '' || typeof v === 'boolean' || v instanceof Date) return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = v.replace(/[\s.]/g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
/** tiền VND: làm tròn về đồng (file Excel giữ số lẻ từ phép chia ngày công) */
const toVnd = (v: CellValue) => {
  const n = toNum(v);
  return Number.isNaN(n) ? NaN : Math.round(n);
};

export function parsePayrollSheet(sheet: string, grid: CellValue[][]): ParsedPayroll {
  const errors: string[] = [];
  const cell = (r: number, c: number) => grid[r]?.[c] ?? null;
  // hàng tiêu đề: hàng đầu tiên có ô "Mã nhân viên"
  const h = grid.findIndex((r) => r?.some((v) => norm(v) === 'ma nhan vien'));
  if (h < 0) return { sheet, title: null, rows: [], empty: [], errors: ['Không thấy cột "Mã nhân viên". Hãy chọn đúng file bảng lương (sheet "Bảng lương").'] };
  const width = Math.max(grid[h]?.length ?? 0, grid[h + 1]?.length ?? 0);
  const col = new Map<Key, number>();
  let erStart = -1;
  let empStart = -1;
  for (let c = 0; c < width; c++) {
    const top = norm(cell(h, c));
    if (top.startsWith('cac khoan trich vao chi phi')) erStart = c;
    if (top.startsWith('cac khoan trich tru vao luong')) empStart = c;
    for (const t of [norm(cell(h + 1, c)), top]) {
      if (!t) continue;
      const hit = HEADERS.find(([p]) => t.startsWith(p));
      if (hit && !col.has(hit[1])) {
        col.set(hit[1], c);
        break;
      }
    }
  }
  // cột bảo hiểm: theo nhóm
  const ins = new Map<'erUnion' | 'erSi' | 'erHi' | 'erUi' | 'empSi' | 'empHi' | 'empUi', number>();
  for (let c = 0; c < width; c++) {
    const t = norm(cell(h + 1, c));
    const group = empStart >= 0 && c >= empStart ? 'emp' : erStart >= 0 && c >= erStart ? 'er' : null;
    if (!group) continue;
    if (group === 'er' && t.startsWith('kpcd')) ins.set('erUnion', c);
    if (t.startsWith('bhxh')) ins.set(group === 'er' ? 'erSi' : 'empSi', c);
    if (t.startsWith('bhyt')) ins.set(group === 'er' ? 'erHi' : 'empHi', c);
    if (t.startsWith('bhtn')) ins.set(group === 'er' ? 'erUi' : 'empUi', c);
  }
  const missing = REQUIRED.filter((k) => !col.has(k));
  if (missing.length) errors.push(`Thiếu cột: ${missing.join(', ')}`);
  const title = [cell(0, 0), cell(1, 0)].filter((v) => v !== null && v !== '').map(String).join(' – ') || null;

  const rows: ImportedRow[] = [];
  const empty: ParsedPayroll['empty'] = [];
  const seen = new Set<string>();
  if (!missing.length) {
    for (let r = h + 2; r < grid.length; r++) {
      const code = String(cell(r, col.get('code')!) ?? '').trim();
      if (!code) continue;
      if (/^tong/i.test(norm(code))) break;
      const n = r + 1;
      if (!/^[A-Za-z0-9._-]{1,30}$/.test(code)) {
        errors.push(`Hàng ${n}: mã nhân viên "${code}" không hợp lệ`);
        continue;
      }
      if (seen.has(code)) {
        errors.push(`Hàng ${n}: mã ${code} lặp lại`);
        continue;
      }
      seen.add(code);
      const txt = (k: Key) => (col.has(k) ? String(cell(r, col.get(k)!) ?? '').trim() : '');
      const rec: Record<string, unknown> = { row: n, code, fullName: txt('fullName'), unit: txt('unit'), position: txt('position'), kind: txt('kind'), insured: norm(txt('insured')) === 'co', note: txt('note') || null };
      let bad = false;
      for (const k of NUMS) {
        const v = col.has(k) ? toNum(cell(r, col.get(k)!)) : 0;
        if (Number.isNaN(v) || v < 0 || v > 999) {
          errors.push(`Hàng ${n} (${code}): ${k} không phải số ngày/giờ hợp lệ`);
          bad = true;
        }
        rec[k] = Math.round(v * 10) / 10;
      }
      for (const k of MONEY) {
        const v = col.has(k) ? toVnd(cell(r, col.get(k)!)) : 0;
        if (Number.isNaN(v) || Math.abs(v) > 1e12) {
          errors.push(`Hàng ${n} (${code}): ${k} không phải số tiền hợp lệ`);
          bad = true;
        }
        rec[k] = BigInt(Number.isNaN(v) ? 0 : v);
      }
      for (const [k, c] of ins) {
        const v = toVnd(cell(r, c));
        if (Number.isNaN(v) || v < 0) {
          errors.push(`Hàng ${n} (${code}): ${k} không hợp lệ`);
          bad = true;
        }
        rec[k] = BigInt(Number.isNaN(v) ? 0 : v);
      }
      for (const k of ['erUnion', 'erSi', 'erHi', 'erUi', 'empSi', 'empHi', 'empUi'] as const) rec[k] ??= 0n;
      if (bad) continue;
      const x = rec as unknown as ImportedRow;
      if (x.gross === 0n && x.net === 0n) {
        empty.push({ row: n, code, fullName: x.fullName });
        continue;
      }
      if (x.gross < 0n || x.net < 0n) {
        errors.push(`Hàng ${n} (${code}): tổng thu nhập hoặc thực lĩnh âm`);
        continue;
      }
      // tổng thu nhập phải bằng cộng các khoản (sai lệch do làm tròn từng khoản tối đa vài đồng)
      const parts = x.salary + x.lunch + x.holidayPay + x.otPay + x.allowance + x.bonus;
      if (parts - x.gross > 10n || x.gross - parts > 10n) {
        errors.push(`Hàng ${n} (${code}): tổng thu nhập ${x.gross} khác cộng các khoản ${parts}`);
        continue;
      }
      const expect = x.gross - x.empSi - x.empHi - x.empUi - x.pit - x.advance + x.adjustment;
      x.rounding = x.net - expect;
      // file làm tròn thực lĩnh đến nghìn đồng: chênh lệch quá 1.000 đ là số liệu sai, không phải làm tròn
      if (x.rounding > 1000n || x.rounding < -1000n) {
        errors.push(`Hàng ${n} (${code}): thực lĩnh ${x.net} khác tổng thu nhập − BH − thuế − tạm ứng + cộng bù = ${expect}`);
        continue;
      }
      rows.push(x);
    }
  }
  if (!missing.length && !rows.length && !errors.length) errors.push('File không có dòng lương nào');
  return { sheet, title, rows, empty, errors };
}
