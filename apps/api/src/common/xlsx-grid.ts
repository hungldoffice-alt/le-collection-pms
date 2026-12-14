import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { CellValue } from '../payroll/import';

/**
 * Đọc file .xlsx thành ma trận giá trị ô theo từng sheet: lấy kết quả công thức đã lưu trong file, chữ định dạng thành chuỗi.
 * Dùng chung cho nhập bảng lương và nhập bảng chấm công.
 */
export async function readXlsxGrids(buf: Buffer, what = 'file'): Promise<{ name: string; grid: CellValue[][] }[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new BadRequestException(`Không đọc được ${what}. Hãy lưu dạng .xlsx rồi tải lên lại.`);
  }
  const value = (v: ExcelJS.CellValue): CellValue => {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v instanceof Date) return v;
    if (typeof v === 'object') {
      if ('result' in v) return value((v as { result?: ExcelJS.CellValue }).result ?? null);
      if ('richText' in v) return (v as ExcelJS.CellRichTextValue).richText.map((t) => t.text).join('');
      if ('text' in v) return String((v as { text: unknown }).text);
      if ('error' in v) return null;
    }
    return null;
  };
  return wb.worksheets.map((ws) => {
    const g: CellValue[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, r) => {
      const a: CellValue[] = [];
      row.eachCell({ includeEmpty: true }, (c, i) => {
        a[i - 1] = value(c.value);
      });
      g[r - 1] = a;
    });
    for (let i = 0; i < g.length; i++) g[i] ??= [];
    return { name: ws.name, grid: g };
  });
}
