/**
 * 15/12/2026: đọc sheet "Chấm công" trong file bảng lương của công ty (mỗi ô một ký hiệu W, W/2, OFF, NOP…).
 * Thuần (không đọc CSDL). Cột nhận theo tiêu đề; cột ngày bắt đầu từ ô ngày đầu tiên của hàng tiêu đề
 * và chạy liên tiếp (ô ghi ngày dạng Date hoặc chỉ số ngày trong tháng) tới cột tổng "Working day".
 */
import { addDays, parseAttendanceCell, summarizeCodes, type IsoDate } from '@lc/shared';
import { norm, type CellValue } from '../common/xlsx-grid';

export interface AttendanceRow {
  row: number; // số hàng trong file
  code: string | null; // MSNV nếu file có
  fullName: string;
  unit: string; // cột Đơn vị (ô gộp: lấy theo hàng trên)
  position: string;
  phone: string | null;
  startDate: IsoDate | null; // ngày nhận việc
  days: { date: IsoDate; code: string; otHours: number }[];
  /** cột "Total Working Day" trong file (để đối chiếu), null nếu không có */
  fileWorkDays: number | null;
  workDays: number;
}

export interface ParsedAttendance {
  sheet: string;
  from: IsoDate | null;
  to: IsoDate | null;
  rows: AttendanceRow[];
  errors: string[];
  warnings: string[];
}

const isoOf = (d: Date) => d.toISOString().slice(0, 10) as IsoDate;
const text = (v: CellValue) => (v === null || v === undefined ? '' : v instanceof Date ? isoOf(v) : String(v).replace(/\s+/g, ' ').trim());

export function parseAttendanceSheet(sheet: string, grid: CellValue[][]): ParsedAttendance {
  const out: ParsedAttendance = { sheet, from: null, to: null, rows: [], errors: [], warnings: [] };
  // hàng tiêu đề: có ô "Full Name / Họ và Tên"
  const h = grid.findIndex((r) => (r ?? []).some((c) => /(full name|ho va ten)/.test(norm(c))));
  if (h < 0) {
    out.errors.push('Không thấy cột "Họ và Tên" trong sheet chấm công');
    return out;
  }
  const head = grid[h] ?? [];
  const sub = grid[h + 1] ?? [];
  const col = (re: RegExp) => head.findIndex((c) => re.test(norm(c)));
  const cName = col(/(full name|ho va ten)/);
  const cCode = col(/(msnv|^code|ma nhan vien)/);
  const cUnit = col(/^(don vi|bo phan)/);
  const cPos = col(/(position|vi tri|chuc vu)/);
  const cPhone = col(/(number phone|so dt|dien thoai)/);
  const cStart = col(/(nhan viec|onboard)/);
  // cột tổng công: tiêu đề "Total Working Day" ở hàng dưới
  const cTotal = sub.findIndex((c) => norm(c).startsWith('total working day'));
  // cột ngày
  const c0 = head.findIndex((c) => c instanceof Date);
  if (c0 < 0) {
    out.errors.push('Không thấy hàng ngày (ô ngày đầu kỳ) trong tiêu đề sheet chấm công');
    return out;
  }
  const start = isoOf(head[c0] as Date);
  const dateCols: { c: number; date: IsoDate }[] = [];
  for (let c = c0; c < head.length; c++) {
    const v = head[c];
    const date = addDays(start, c - c0);
    if (v instanceof Date) {
      if (isoOf(v) !== date) {
        out.errors.push(`Cột ngày không liên tiếp ở cột ${c + 1}: ${isoOf(v)} (mong đợi ${date})`);
        return out;
      }
    } else if (typeof v === 'number') {
      if (v !== Number(date.slice(8, 10))) {
        out.errors.push(`Cột ngày không liên tiếp ở cột ${c + 1}: ngày ${v} (mong đợi ${date.slice(8, 10)})`);
        return out;
      }
    } else break;
    dateCols.push({ c, date });
  }
  if (dateCols.length > 62) {
    out.errors.push('Kỳ công dài hơn 62 ngày');
    return out;
  }
  out.from = start;
  out.to = dateCols[dateCols.length - 1].date;
  let unit = '';
  for (let r = h + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const name = text(row[cName]);
    if (cUnit >= 0 && text(row[cUnit])) unit = text(row[cUnit]);
    if (/^tong/.test(norm(name)) || /^tong/.test(norm(row[cPos]))) break;
    // hàng đánh số cột; hàng thứ trong tuần (ô họ tên gộp với tiêu đề nên đọc ra chữ tiêu đề)
    if (!name || /^\d+$/.test(name) || /(full name|ho va ten)/.test(norm(name))) continue;
    const days: AttendanceRow['days'] = [];
    for (const { c, date } of dateCols) {
      const p = parseAttendanceCell(row[c]);
      if (!p) continue;
      if ('error' in p) {
        out.errors.push(`Hàng ${r + 1} (${name}), ngày ${date}: ${p.error}`);
        continue;
      }
      days.push({ date, code: p.code, otHours: p.otHours });
    }
    const sum = summarizeCodes(days.map((d) => d.code));
    const fileTotal = cTotal >= 0 && typeof row[cTotal] === 'number' ? (row[cTotal] as number) : null;
    const startRaw = cStart >= 0 ? row[cStart] : null;
    out.rows.push({
      row: r + 1,
      code: cCode >= 0 && text(row[cCode]) && !/^\d+$/.test(text(row[cCode])) ? text(row[cCode]).toUpperCase() : null,
      fullName: name,
      unit,
      position: cPos >= 0 ? text(row[cPos]) : '',
      phone: cPhone >= 0 && text(row[cPhone]) ? text(row[cPhone]).replace(/[^\d+]/g, '') || null : null,
      startDate: startRaw instanceof Date ? isoOf(startRaw) : null,
      days,
      fileWorkDays: fileTotal,
      workDays: sum.workDays,
    });
    if (fileTotal !== null && Math.abs(fileTotal - sum.workDays) > 0.01) out.warnings.push(`Hàng ${r + 1} (${name}): file ghi ${fileTotal} công, đếm theo ký hiệu được ${sum.workDays}`);
  }
  if (!out.rows.length) out.errors.push('Sheet chấm công không có dòng nhân viên');
  return out;
}

/** Tìm sheet chấm công trong workbook: tên bắt đầu "Chấm công", không có thì sheet đầu tiên đọc được */
export function pickAttendanceSheet(sheets: { name: string; grid: CellValue[][] }[]): ParsedAttendance {
  const named = sheets.filter((s) => /^cham cong|timesheet/.test(norm(s.name)));
  let first: ParsedAttendance | null = null;
  for (const s of [...named, ...sheets.filter((x) => !named.includes(x))]) {
    const p = parseAttendanceSheet(s.name, s.grid);
    if (p.rows.length) return p;
    first ??= p;
  }
  return first ?? { sheet: '', from: null, to: null, rows: [], errors: ['File không có sheet chấm công'], warnings: [] };
}

/**
 * Danh sách nhân viên từ sheet có cột "Mã nhân viên" + "Họ và tên" (sheet Bảng lương cùng file): mã, đơn vị, chức vụ theo họ tên.
 * Chỉ đọc 4 cột này, không kiểm số liệu lương.
 */
export function readStaffIndex(grid: CellValue[][]): { code: string; fullName: string; unit: string; position: string }[] {
  const h = grid.findIndex((r) => (r ?? []).some((c) => norm(c) === 'ma nhan vien') && (r ?? []).some((c) => norm(c) === 'ho va ten'));
  if (h < 0) return [];
  const head = grid[h];
  const col = (re: RegExp) => head.findIndex((c) => re.test(norm(c)));
  const [cCode, cName, cUnit, cPos] = [col(/^ma nhan vien$/), col(/^ho va ten$/), col(/^(bo phan|don vi)/), col(/^(chuc vu|vi tri)/)];
  const out: { code: string; fullName: string; unit: string; position: string }[] = [];
  for (let r = h + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const code = text(row[cCode]).toUpperCase();
    const fullName = text(row[cName]);
    if (/^tong/.test(norm(fullName)) || /^tong/.test(norm(code))) break;
    if (!code || !fullName || !/^[A-Z0-9_-]{2,20}$/.test(code)) continue;
    out.push({ code, fullName, unit: cUnit >= 0 ? text(row[cUnit]) : '', position: cPos >= 0 ? text(row[cPos]) : '' });
  }
  return out;
}
