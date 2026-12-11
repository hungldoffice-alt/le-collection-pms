import ExcelJS from 'exceljs';

export type ColType = 'text' | 'money' | 'int' | 'date' | 'percent';
export interface ReportColumn { key: string; label: string; type?: ColType }
export interface TableData { title: string; subtitle?: string; columns: ReportColumn[]; rows: Record<string, unknown>[]; totals?: Record<string, unknown> | null }

const cell = (v: unknown, t: ColType = 'text') => {
  if (v === null || v === undefined || v === '') return null;
  if (t === 'money' || t === 'int') return Number(typeof v === 'bigint' ? v : String(v));
  if (t === 'percent') return Number(v) / 100;
  if (t === 'date') {
    const s = String(v).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00Z') : String(v);
  }
  return String(v);
};

/** Một bảng báo cáo → file Excel (.xlsx): tiêu đề, dòng mô tả, tiêu đề cột cố định, định dạng số VN, dòng tổng. */
export async function tableToXlsx(d: TableData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Le Collection PMS';
  const ws = wb.addWorksheet(d.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
  ws.addRow([d.title]).font = { bold: true, size: 14 };
  if (d.subtitle) ws.addRow([d.subtitle]).font = { italic: true, color: { argb: 'FF666666' } };
  ws.addRow([]);
  const head = ws.addRow(d.columns.map((c) => c.label));
  head.font = { bold: true };
  head.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7EFEE' } };
    c.border = { bottom: { style: 'thin' } };
  });
  ws.views = [{ state: 'frozen', ySplit: head.number }];
  for (const r of d.rows) ws.addRow(d.columns.map((c) => cell(r[c.key], c.type)));
  if (d.totals) {
    const t = ws.addRow(d.columns.map((c, i) => (i === 0 && d.totals![c.key] === undefined ? 'Tổng cộng' : cell(d.totals![c.key], c.type))));
    t.font = { bold: true };
    t.eachCell((c) => (c.border = { top: { style: 'thin' } }));
  }
  d.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.numFmt = c.type === 'money' || c.type === 'int' ? '#,##0' : c.type === 'date' ? 'dd/mm/yyyy' : c.type === 'percent' ? '0.0%' : '@';
    const longest = Math.max(c.label.length, ...d.rows.slice(0, 500).map((r) => String(r[c.key] ?? '').length));
    col.width = Math.min(60, Math.max(10, longest + 2));
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Tên file an toàn cho header Content-Disposition (ASCII + filename* UTF-8). */
export function attachment(name: string) {
  const ascii = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w.-]+/g, '-');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
