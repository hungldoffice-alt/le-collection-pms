/**
 * 15/12/2026: đọc bảng chấm công ký hiệu của công ty (sheet "Chấm công T11" trong file bảng lương):
 * mỗi nhân viên một dòng, mỗi ngày của kỳ công một cột (27 tháng trước → 26 tháng này), ô là ký hiệu W, W/2, OFF, NOP…
 * Thuần (không đọc CSDL): nhận ma trận giá trị ô, trả về kỳ công, các dòng nhân viên với ký hiệu theo ngày, lỗi.
 *
 * Cột được nhận theo tiêu đề: "Họ và Tên", "MSNV" (mã nhân viên, có thể trống), "Đơn vị", "Vị trí".
 * Cột ngày bắt đầu ở ô ngày đầu tiên của hàng tiêu đề, kéo dài tới cột tổng ("Working day").
 */
import { addDays, type IsoDate } from '@lc/shared';
import { norm, type CellValue } from '../payroll/import';

export interface AttendanceSheetRow {
  row: number;
  code: string;
  fullName: string;
  unit: string;
  position: string;
  /** ngày → ký hiệu đã chuẩn hoá (chữ in hoa, bỏ khoảng trắng); ngày trống không có mặt */
  days: Record<IsoDate, string>;
}

export interface AttendanceSheet {
  sheet: string;
  from: IsoDate | null;
  to: IsoDate | null;
  rows: AttendanceSheetRow[];
  errors: string[];
  warnings: string[];
}

/**
 * Ký hiệu viết khác trong file → ký hiệu chuẩn. "W+3" là cách ghi tay đi làm ngày lễ (hưởng thêm 3 lần lương ngày),
 * cùng cột với các ô NOP của người khác.
 */
export const SYMBOL_ALIASES: Record<string, string> = { 'W+3': 'NOP', 'W1/2': 'W/2', 'N1/2': 'N/2', '1/2W': 'W/2', X: 'W' };

export const normSymbol = (v: CellValue) => String(v ?? '').toUpperCase().replace(/\s+/g, '');

const isoOf = (d: Date) => d.toISOString().slice(0, 10) as IsoDate;

export function parseAttendanceSheet(sheet: string, g: CellValue[][]): AttendanceSheet {
  const out: AttendanceSheet = { sheet, from: null, to: null, rows: [], errors: [], warnings: [] };
  // hàng tiêu đề: có ô "Họ và Tên" và ít nhất một ô ngày
  let head = -1;
  let nameCol = -1;
  for (let r = 0; r < Math.min(g.length, 15) && head < 0; r++) {
    const row = g[r] ?? [];
    const c = row.findIndex((v) => typeof v === 'string' && norm(v).includes('ho va ten'));
    if (c >= 0 && row.some((v) => v instanceof Date)) {
      head = r;
      nameCol = c;
    }
  }
  if (head < 0) {
    out.errors.push(`Sheet "${sheet}": không thấy hàng tiêu đề có cột "Họ và Tên" và các cột ngày`);
    return out;
  }
  const H = g[head];
  const find = (...keys: string[]) => H.findIndex((v) => typeof v === 'string' && keys.some((k) => norm(v).includes(k)));
  const codeCol = find('msnv', 'ma nv', 'ma nhan vien');
  const unitCol = find('don vi', 'bo phan');
  const posCol = find('vi tri', 'chuc vu', 'position');
  const first = H.findIndex((v) => v instanceof Date);
  const start = isoOf(H[first] as Date);
  // cột ngày: ô ngày (Date) hoặc số ngày 1–31 liên tiếp; dừng ở cột tổng
  let n = 0;
  while (first + n < H.length) {
    const v = H[first + n];
    if (v instanceof Date || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 31)) n++;
    else break;
  }
  if (n < 7 || n > 31) {
    out.errors.push(`Sheet "${sheet}": đọc được ${n} cột ngày, cần một kỳ công 7–31 ngày`);
    return out;
  }
  // số ngày ghi trên tiêu đề phải khớp ngày tính từ ngày đầu kỳ (bắt lỗi file chèn thiếu cột)
  for (let i = 0; i < n; i++) {
    const v = H[first + i];
    const want = addDays(start, i);
    const day = v instanceof Date ? isoOf(v) : null;
    if ((day && day !== want) || (typeof v === 'number' && v !== Number(want.slice(8)))) {
      out.errors.push(`Sheet "${sheet}": cột ngày thứ ${i + 1} ghi ${v instanceof Date ? day : v}, theo kỳ công phải là ${want}`);
      return out;
    }
  }
  out.from = start;
  out.to = addDays(start, n - 1);

  const seen = new Map<string, number>();
  for (let r = head + 1; r < g.length; r++) {
    const row = g[r] ?? [];
    if (row.slice(0, nameCol + 3).some((v) => typeof v === 'string' && norm(v).startsWith('tong'))) break;
    const name = typeof row[nameCol] === 'string' ? (row[nameCol] as string).replace(/\s+/g, ' ').trim() : '';
    // dòng nhân viên: có số thứ tự ở cột đầu và họ tên (bỏ hàng tiêu đề phụ, hàng đánh số cột, chú thích)
    if (typeof row[0] !== 'number' || !name) continue;
    const code = codeCol >= 0 && row[codeCol] !== null && row[codeCol] !== undefined ? String(row[codeCol]).trim().toUpperCase() : '';
    const days: Record<IsoDate, string> = {};
    for (let i = 0; i < n; i++) {
      let s = normSymbol(row[first + i]);
      if (!s) continue;
      if (SYMBOL_ALIASES[s]) {
        out.warnings.push(`Hàng ${r + 1} (${name}) ngày ${addDays(start, i)}: "${s}" hiểu là ${SYMBOL_ALIASES[s]}`);
        s = SYMBOL_ALIASES[s];
      }
      days[addDays(start, i)] = s;
    }
    const key = code || norm(name);
    if (seen.has(key)) {
      out.errors.push(`Hàng ${r + 1}: ${code ? `mã ${code}` : `họ tên "${name}"`} lặp lại (đã có ở hàng ${seen.get(key)})`);
      continue;
    }
    seen.set(key, r + 1);
    out.rows.push({
      row: r + 1,
      code,
      fullName: name,
      unit: unitCol >= 0 && row[unitCol] ? String(row[unitCol]).trim() : '',
      position: posCol >= 0 && row[posCol] ? String(row[posCol]).trim() : '',
      days,
    });
  }
  if (!out.rows.length) out.errors.push(`Sheet "${sheet}": không có dòng nhân viên nào`);
  return out;
}
