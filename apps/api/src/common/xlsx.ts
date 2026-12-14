import { fmtDateTime } from '@lc/shared';
import ExcelJS from 'exceljs';
import { EXPORT_LOGOS } from './export-logos.generated';

export type ColType = 'text' | 'money' | 'int' | 'date' | 'percent';
export interface ReportColumn { key: string; label: string; type?: ColType }
export interface TableData { title: string; subtitle?: string; columns: ReportColumn[]; rows: Record<string, unknown>[]; totals?: Record<string, unknown> | null }
/** Tiêu đề chung của mọi file tải về: công ty, MST, cơ sở, người xuất. */
export interface ExportMeta {
  company?: string; taxCode?: string; address?: string; property?: string; user?: string; at?: Date;
  /** Mã cơ sở để gắn logo đúng cơ sở; không có (toàn chuỗi) hoặc cơ sở chưa có logo thì dùng logo Le Collection. false = không gắn logo */
  propertyId?: string | null | false;
}

/** Logo ngang trong suốt của cơ sở cho file Excel (giấy trắng); cơ sở chưa có logo → logo công ty. */
export const exportLogo = (propertyId?: string | null) => (propertyId && EXPORT_LOGOS[propertyId]) || EXPORT_LOGOS.LE_COLLECTION;
/** Logo (đã cắt sát nét) cao 50 px trong một hàng riêng cao 44 pt (≈ 59 px) ở đầu trang tính */
const LOGO_PX = 50;
const LOGO_ROW_PT = 44;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const cell = (v: unknown, t: ColType = 'text') => {
  if (v === null || v === undefined || v === '') return null;
  if (t === 'money' || t === 'int') return Number(typeof v === 'bigint' ? v : String(v));
  if (t === 'percent') return Number(v) / 100;
  if (t === 'date') {
    const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
    return ISO.test(s) ? new Date(s + 'T00:00:00Z') : String(v);
  }
  return String(v);
};
const FMT: Record<ColType, string> = { money: '#,##0', int: '#,##0', date: 'dd/mm/yyyy', percent: '0.0%', text: '@' };
const TEAL = 'FF084C4C';

/**
 * CHUẨN FILE EXCEL (mọi module): logo cơ sở tương ứng (toàn chuỗi: logo Le Collection) ở hàng đầu, rồi tên công ty + MST + cơ sở, tiêu đề in đậm, dòng mô tả,
 * "Xuất lúc dd/mm/yyyy HH:mm · người xuất", hàng tiêu đề cột cố định + lọc, ngày là ngày thật dd/mm/yyyy,
 * tiền #,##0, dòng tổng in đậm, in ngang vừa khổ A4, lặp tiêu đề cột mỗi trang, chân trang "Trang x/y".
 */
export async function tableToXlsx(d: TableData, meta: ExportMeta = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = meta.company ?? 'Le Collection PMS';
  wb.created = meta.at ?? new Date();
  const ws = wb.addWorksheet(d.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' ') || 'Sheet1');
  const width = Math.max(1, d.columns.length);
  const line = (text: string, font: Partial<ExcelJS.Font>) => {
    const r = ws.addRow([text]);
    r.font = font;
    if (width > 1) ws.mergeCells(r.number, 1, r.number, width);
    return r;
  };
  if (meta.propertyId !== false) {
    const logo = exportLogo(meta.propertyId || null);
    const r = ws.addRow([]);
    r.height = LOGO_ROW_PT;
    const id = wb.addImage({ base64: logo.base64, extension: 'png' });
    ws.addImage(id, { tl: { col: 0, row: 0.08 }, ext: { width: Math.round((LOGO_PX * logo.w) / logo.h), height: LOGO_PX }, editAs: 'oneCell' });
  }
  if (meta.company) line([meta.company, meta.taxCode ? `MST ${meta.taxCode}` : ''].filter(Boolean).join(' · '), { bold: true, color: { argb: TEAL } });
  if (meta.property) line(meta.property, { color: { argb: 'FF444444' } });
  line(d.title.toUpperCase(), { bold: true, size: 14 });
  if (d.subtitle) line(d.subtitle, { italic: true, color: { argb: 'FF666666' } });
  line(`Xuất lúc ${fmtDateTime(meta.at ?? new Date())}${meta.user ? ` · ${meta.user}` : ''}`, { size: 9, color: { argb: 'FF888888' } });
  ws.addRow([]);
  const head = ws.addRow(d.columns.map((c) => c.label));
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TEAL } };
    c.border = { bottom: { style: 'thin' } };
  });
  ws.views = [{ state: 'frozen', ySplit: head.number }];
  for (const r of d.rows) {
    const row = ws.addRow(d.columns.map((c) => cell(r[c.key], c.type)));
    const first = String(r[d.columns[0]?.key] ?? '');
    if (/^(tổng|cộng|số dư)/i.test(first)) row.font = { bold: true };
  }
  const lastData = ws.rowCount;
  if (d.rows.length) ws.autoFilter = { from: { row: head.number, column: 1 }, to: { row: lastData, column: width } };
  if (d.totals) {
    const t = ws.addRow(d.columns.map((c, i) => (i === 0 && d.totals![c.key] === undefined ? 'Tổng cộng' : cell(d.totals![c.key], c.type))));
    t.font = { bold: true };
    t.eachCell((c) => (c.border = { top: { style: 'thin' } }));
  }
  d.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    const fmt = FMT[c.type ?? 'text'];
    // chỉ định dạng phần bảng (không ghi đè dòng tiêu đề đã gộp ô)
    for (let r = head.number + 1; r <= ws.rowCount; r++) ws.getCell(r, i + 1).numFmt = fmt;
    if (c.type === 'money' || c.type === 'int' || c.type === 'percent') ws.getCell(head.number, i + 1).alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
    const sample = d.rows.slice(0, 500).map((r) => (c.type === 'date' ? 10 : c.type === 'money' ? Number(r[c.key] ?? 0).toLocaleString('vi-VN').length : String(r[c.key] ?? '').length));
    col.width = Math.min(60, Math.max(10, c.label.length + 2, ...sample.map((n) => n + 2)));
  });
  ws.pageSetup = { paperSize: 9, orientation: width > 6 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${head.number}:${head.number}`, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 } };
  ws.headerFooter = { oddFooter: `&L&8${(meta.company ?? 'Le Collection').replace(/&/g, '&&')}&C&8${d.title.replace(/&/g, '&&')}&R&8Trang &P/&N` };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/**
 * Bảng dạng lưới (dòng đầu = tiêu đề cột, như file CSV) → TableData. Tự nhận cột tiền/số (mọi giá trị là số)
 * và cột ngày (yyyy-mm-dd). Dòng trước hàng tiêu đề (vd "Sổ cái TK 111") thành dòng mô tả.
 */
export function gridToTable(title: string, grid: unknown[][], subtitle?: string): TableData {
  const w = Math.max(0, ...grid.map((r) => r.length));
  const hi = Math.max(0, grid.findIndex((r) => r.length === w));
  const pre = grid.slice(0, hi).map((r) => r.filter((v) => v !== '' && v != null).join(' ')).filter(Boolean);
  const header = grid[hi] ?? [];
  const body = grid.slice(hi + 1);
  const columns: ReportColumn[] = header.map((h, i) => {
    const vals = body.map((r) => r[i]).filter((v) => v !== '' && v !== null && v !== undefined);
    const num = vals.length > 0 && vals.every((v) => typeof v === 'number' || typeof v === 'bigint' || (typeof v === 'string' && /^-?\d+$/.test(v) && v.length < 16 && !/^0\d/.test(v)));
    const date = vals.length > 0 && vals.every((v) => v instanceof Date || (typeof v === 'string' && ISO.test(v.slice(0, 10)) && v.length <= 24));
    const code = /^(mã|số hiệu|số chứng từ|số ct|số hoá đơn|số hđ|ký hiệu|tk|tài khoản|mst|stk|số tài khoản|phòng|số phòng)/i.test(String(h ?? '').trim());
    return { key: `c${i}`, label: String(h ?? ''), type: date ? 'date' : num && !code ? 'money' : 'text' };
  });
  const rows = body.map((r) => Object.fromEntries(columns.map((c, i) => [c.key, r[i]])));
  return { title, subtitle: [subtitle, ...pre].filter(Boolean).join(' · ') || undefined, columns, rows };
}

/** Tên file chuẩn: MODULE_COSO_yyyymmdd.xlsx (không dấu, in hoa). */
export function exportFilename(module: string, propertyId?: string | null, date: Date | string = new Date(), ext = 'xlsx') {
  const d = typeof date === 'string' ? date.slice(0, 10) : new Date(date.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
  const clean = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'D').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase();
  return `${[clean(module), clean(propertyId || 'TOAN_CHUOI'), d.replace(/-/g, '')].filter(Boolean).join('_')}.${ext}`;
}

/** Tên file an toàn cho header Content-Disposition (ASCII + filename* UTF-8). */
export function attachment(name: string) {
  const ascii = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w.-]+/g, '-');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
