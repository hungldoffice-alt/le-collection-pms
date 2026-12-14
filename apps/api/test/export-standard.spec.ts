import ExcelJS from 'exceljs';
import { EXPORT_LOGOS } from '../src/common/export-logos.generated';
import { exportFilename, gridToTable, tableToXlsx } from '../src/common/xlsx';
import { login, makeApp, client } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const binary = (res: any, cb: (e: Error | null, b: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (wb: ExcelJS.Workbook, b: unknown) => wb.xlsx.load(b as any);
/** Logo (base64) gắn ở trang tính đầu */
const logoOf = (wb: ExcelJS.Workbook) => {
  const img = wb.worksheets[0].getImages()[0];
  const m = img ? wb.getImage(Number(img.imageId)) : null;
  return m?.buffer ? Buffer.from(m.buffer as unknown as Uint8Array).toString('base64') : m?.base64 ?? null;
};

/** Chuẩn file tải về: Excel có tiêu đề công ty/cơ sở, ngày là ngày thật dd/mm/yyyy, tiền #,##0, tên file MODULE_COSO_yyyymmdd */
describe('Chuẩn xuất Excel và tiêu đề bản in', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.prisma.companyProfile.upsert({ where: { id: 'company' }, create: { id: 'company', name: 'CÔNG TY TNHH THỬ NGHIỆM', taxCode: '0101234567', address: 'Phú Quốc' }, update: {} });
  });
  afterAll(async () => ctx.app.close());

  it('logo theo cơ sở: mỗi cơ sở logo riêng, cơ sở chưa có logo và toàn chuỗi dùng logo Le Collection, false không gắn', async () => {
    const t = { title: 'Thử', columns: [{ key: 'a', label: 'A' }], rows: [{ a: 'x' }] };
    for (const id of ['LE_GARDEN', 'LE_LODGE', 'LE_BOUTIQUE', 'LE_JARDIN', 'LE_HARMONY']) {
      const wb = new ExcelJS.Workbook();
      await load(wb, await tableToXlsx(t, { propertyId: id }));
      expect(logoOf(wb)).toBe(EXPORT_LOGOS[id].base64);
      const img = wb.worksheets[0].getImages()[0];
      expect(img.range.tl.nativeRow).toBe(0);
    }
    const ids = new Set(Object.values(EXPORT_LOGOS).map((l) => l.base64));
    expect(ids.size).toBe(6);
    for (const id of [null, 'CO_SO_MOI']) {
      const wb = new ExcelJS.Workbook();
      await load(wb, await tableToXlsx(t, { propertyId: id }));
      expect(logoOf(wb)).toBe(EXPORT_LOGOS.LE_COLLECTION.base64);
    }
    const wb = new ExcelJS.Workbook();
    await load(wb, await tableToXlsx(t, { propertyId: false }));
    expect(wb.worksheets[0].getImages()).toHaveLength(0);
    expect(String(wb.worksheets[0].getCell(1, 1).value)).toBe('THỬ');
  });

  it('gridToTable nhận cột ngày, cột tiền, giữ mã tài khoản là chữ', () => {
    const t = gridToTable('Sổ', [['Sổ cái TK 111'], ['Ngày', 'Tài khoản', 'Nợ'], ['2026-12-01', '111', 1000000n], ['2026-12-02', '112', 5]]);
    expect(t.columns.map((c) => c.type)).toEqual(['date', 'text', 'money']);
    expect(t.subtitle).toContain('Sổ cái TK 111');
    expect(exportFilename('Sổ cái 111', 'LE_GARDEN', '2026-12-31')).toBe('SO_CAI_111_LE_GARDEN_20261231.xlsx');
    expect(exportFilename('x', null, '2026-01-05', 'csv')).toBe('X_TOAN_CHUOI_20260105.csv');
  });

  it('sổ nhật ký chung: CSV giữ nguyên cho MISA, format=xlsx ra Excel chuẩn có tiêu đề và ghi nhật ký', async () => {
    const q = 'from=2026-01-01&to=2026-12-31';
    const csv = await ctx.http().get(`/api/accounting/journal.csv?${q}`).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain('SO_NHAT_KY_CHUNG_2026-01-01_2026-12-31.csv');

    const x = await ctx.http().get(`/api/accounting/journal.csv?${q}&format=xlsx`).buffer(true).parse(binary).expect(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    expect(x.headers['content-disposition']).toContain('SO_NHAT_KY_CHUNG_TOAN_CHUOI_20261231.xlsx');
    const wb = new ExcelJS.Workbook();
    await load(wb, x.body);
    const ws = wb.worksheets[0];
    // hàng 1 dành cho logo (toàn chuỗi: logo Le Collection), hàng 2 tên công ty + MST
    expect(logoOf(wb)).toBe(EXPORT_LOGOS.LE_COLLECTION.base64);
    expect(String(ws.getCell(2, 1).value)).toContain('CÔNG TY TNHH THỬ NGHIỆM');
    expect(String(ws.getCell(2, 1).value)).toContain('MST 0101234567');
    const values = ws.getSheetValues().flat().map(String);
    expect(values.some((v) => v === 'SỔ NHẬT KÝ CHUNG')).toBe(true);
    expect(values.some((v) => v.startsWith('Xuất lúc ') && v.includes('admin'))).toBe(true);
    expect(ws.pageSetup.fitToWidth).toBe(1);
    expect(ws.headerFooter.oddFooter).toContain('Trang &P/&N');
    // cột ngày là ngày thật, định dạng dd/mm/yyyy
    let header = 0;
    ws.eachRow((r, n) => { if (!header && r.getCell(1).value === 'Ngày ghi sổ') header = n; });
    expect(header).toBeGreaterThan(0);
    if (ws.rowCount > header) {
      expect(ws.getCell(header + 1, 1).value).toBeInstanceOf(Date);
      expect(ws.getCell(header + 1, 1).numFmt).toBe('dd/mm/yyyy');
      expect(ws.getCell(header + 1, 7).numFmt).toBe('#,##0');
    }
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: 'export.download', entityId: 'SO_NHAT_KY_CHUNG' }, orderBy: { at: 'desc' } });
    expect(log?.after).toMatchObject({ format: 'xlsx' });
  });

  it('báo cáo .xlsx có tiêu đề công ty, tên file chuẩn; tiêu đề bản in cho mọi nhân viên, không có tài khoản ngân hàng', async () => {
    const r = await ctx.http().get('/api/reports/flash/xlsx?propertyId=LE_GARDEN').buffer(true).parse(binary).expect(200);
    expect(r.headers['content-disposition']).toMatch(/_LE_GARDEN_\d{8}\.xlsx/);
    const wb = new ExcelJS.Workbook();
    await load(wb, r.body);
    expect(String(wb.worksheets[0].getCell(3, 1).value)).toContain('Le Garden');
    expect(logoOf(wb)).toBe(EXPORT_LOGOS.LE_GARDEN.base64);

    await ctx.http().post('/api/users').send({ username: 'exp.hk', fullName: 'HK', password: 'MatKhau@123', roles: [{ role: 'HOUSEKEEPING', propertyId: 'LE_GARDEN' }] }).expect(201);
    const hk = client(ctx.app, await login(ctx.app, 'exp.hk', 'MatKhau@123'));
    const h = (await hk.get('/api/print-header?propertyId=LE_GARDEN').expect(200)).body;
    expect(h.company.taxCode).toBe('0101234567');
    expect(h.property.id).toBe('LE_GARDEN');
    expect(h.company.bankInfo).toBeUndefined();
  });
});
