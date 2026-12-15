import ExcelJS from 'exceljs';
import { applyStatutory, computeLine, DEFAULT_CONFIG, statutoryWarnings } from '../src/payroll/calc';
import { parsePayrollSheet, type CellValue } from '../src/payroll/import';
import { client, login, makeApp } from './helpers';

/**
 * 15/12/2026: nhập bảng lương từ file Excel của công ty (thu nhập theo file, phần luật định PMS tự tính),
 * quy tắc mới của bộ tính (công nhật, công lễ, công vượt chuẩn, tạm ứng, cộng bù, làm tròn), tách tham số luật định / công ty.
 * Dữ liệu trong test là số giả, không phải bảng lương thật.
 */

// bố cục giống file "Bảng lương tháng …": 2 hàng tiêu đề (nhóm + cột con), dữ liệu từ hàng 6, dòng TỔNG CỘNG ở cuối
const HEAD1 = ['ST', 'Mã nhân viên', 'BỘ PHẬN', 'Họ và tên', 'Chức vụ', 'Bảo hiểm', 'Phân loại', 'Lương thử việc', 'Thông tin lương', null, null, 'Ngày công thực tế', null, 'Lương thực tế', null, null, 'Phụ cấp ăn trưa', 'Thu nhập khác', null, null, null, null, null, 'Tổng thu nhập', 'Lương đóng bảo hiểm', 'Các khoản trích vào chi phí doanh nghiệp', null, null, null, null, 'Các khoản trích trừ vào lương', null, null, null, 'Thuế TNCN khấu trừ', 'Cộng bù / Truy lĩnh', 'Tạm ứng/Tạm giữ', 'Thực lĩnh', 'Số tài khoản', 'Ngân hàng', 'Ghi chú'];
const HEAD2 = [null, null, null, null, null, null, null, null, 'Lương chính', 'Ăn trưa\n(đ/ngày)', 'Công chuẩn', 'Tổng công hưởng lương', 'Ngày công chính thức', 'Lương theo công chính thức', 'Lương theo công thử việc', 'Tổng lương thực tế', null, 'Công NOP\n(không nghỉ lễ)', 'Lương NOP\n(x3 lương ngày)', 'Giờ tăng ca', 'Tiền tăng ca', 'Phụ cấp, hỗ trợ', 'Thưởng', null, null, 'KPCĐ (2%)', 'BHXH (17,5%)', 'BHYT (3%)', 'BHTN (1%)', 'Tổng', 'BHXH (8%)', 'BHYT (1,5%)', 'BHTN (1%)', 'Tổng'];
// lương 13 tr / 26 công: làm 26 công + 1 NOP (x3 = 1.5 tr), tăng ca 8 giờ trả 100% (500.000), thưởng 200.000, tạm ứng 1 tr
const row = (code: string, opt: { insured?: string; kind?: string; base?: number; days?: number; nop?: number; ot?: number; bonus?: number; advance?: number; net?: number } = {}) => {
  const base = opt.base ?? 13_000_000;
  const days = opt.days ?? 26;
  const salary = opt.kind === 'Công nhật' ? base * days : (base / 26) * days;
  const nop = opt.nop ?? 1;
  const nopPay = (base / 26) * nop * 3;
  const ot = opt.ot ?? 8;
  const otPay = (ot * base) / 26 / 8;
  const bonus = opt.bonus ?? 200_000;
  const gross = salary + nopPay + otPay + bonus;
  const adv = opt.advance ?? 1_000_000;
  const net = opt.net ?? Math.round((gross - adv) / 1000) * 1000;
  return [1, code, 'LE GARDEN', `Nhân viên ${code}`, 'NV', opt.insured ?? 'Có', opt.kind ?? 'Chính thức', base, base, 0, 26, days, days, salary, 0, salary, 0, nop, nopPay, ot, otPay, 0, bonus, gross, null, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, adv, net, null, null, null];
};
const grid = (rows: CellValue[][]): CellValue[][] => [['BẢNG TÍNH LƯƠNG'], ['Tháng 11 năm 2033'], [], HEAD1, HEAD2, ...rows, ['TỔNG CỘNG']];

describe('Nhập bảng lương từ file Excel và chế độ theo luật', () => {
  it('đọc file theo tiêu đề cột, tách BHTN doanh nghiệp / người lao động, báo dòng sai', () => {
    const p = parsePayrollSheet('Bảng lương', grid([row('X01'), row('X02', { net: 999 }), [2, 'X03', 'LE GARDEN', 'Trống', 'NV', 'Không', 'Chính thức', 0, 0], row('X01')]));
    expect(p.rows.map((r) => r.code)).toEqual(['X01']);
    expect(p.rows[0]).toMatchObject({ insured: true, stdDays: 26, paidDays: 26, holidayDays: 1, holidayPay: 1_500_000n, otHours: 8, otPay: 500_000n, bonus: 200_000n, gross: 15_200_000n, advance: 1_000_000n, net: 14_200_000n, rounding: 0n });
    expect(p.empty.map((e) => e.code)).toEqual(['X03']);
    expect(p.errors.join(' | ')).toMatch(/X02.*thực lĩnh/);
    expect(p.errors.join(' | ')).toMatch(/mã X01 lặp lại/);
    expect(parsePayrollSheet('x', [['a'], ['b']]).errors[0]).toMatch(/Mã nhân viên/);
  });

  it('phần luật định: bù tăng ca lên 150%, BH theo lương chính, thuế lũy tiến / 10%, làm tròn nghìn', () => {
    const cfg = { ...DEFAULT_CONFIG, roundNetTo: 1000 };
    const base = { kind: 'OFFICIAL' as const, insured: true, baseSalary: 13_000_000n, stdDays: 26, otHours: 8, otPay: 500_000n, gross: 15_200_000n, exempt: 1_000_000n, advance: 1_000_000n, adjustment: 0n, dependents: 0, region: 'II' };
    const s = applyStatutory(base, cfg);
    expect(s.otTopUp).toBe(250_000n); // 8 giờ × 62.500 × 150% = 750.000, file trả 500.000
    expect(s.gross).toBe(15_450_000n);
    expect([s.empSi, s.empHi, s.empUi]).toEqual([1_040_000n, 195_000n, 130_000n]);
    expect([s.erSi, s.erHi, s.erUi, s.erUnion]).toEqual([2_275_000n, 390_000n, 130_000n, 260_000n]);
    // chịu thuế = 15.450.000 − 1.000.000 (công lễ phần trên 100%) − 250.000 (phần tăng ca trên 100%) = 14.200.000; trừ BH, giảm trừ 15,5 tr → 0
    expect(s.taxableIncome).toBe(14_200_000n);
    expect(s.pit).toBe(0n);
    expect(s.net % 1000n).toBe(0n);
    expect(s.net).toBe(15_450_000n - 1_365_000n - 1_000_000n + s.rounding);

    const notInsured = applyStatutory({ ...base, insured: false }, cfg);
    expect(notInsured.empSi).toBe(0n);
    const probation = applyStatutory({ ...base, kind: 'PROBATION' }, cfg);
    expect(probation).toMatchObject({ empSi: 0n, erSi: 0n, pitMethod: 'FLAT10', pit: 1_420_000n });
    const daily = applyStatutory({ ...base, kind: 'DAILY', baseSalary: 500_000n, otHours: 0, otPay: 0n, gross: 1_900_000n, exempt: 0n }, cfg);
    expect(daily).toMatchObject({ empSi: 0n, pitMethod: 'NONE', pit: 0n }); // dưới 2 triệu không khấu trừ
  });

  it('bộ tính PMS: công nhật, công vượt chuẩn, công lễ 300%, tạm ứng, cộng bù, làm tròn', () => {
    const base = { contractType: 'INDEFINITE' as const, baseSalary: 13_000_000n, insuranceSalary: 0n, stdDays: 26, workDays: 28, paidLeave: 0, otHours: 0, allowances: [{ code: 'LUNCH', name: 'Ăn trưa', amount: 30_000n, taxable: false, perDay: true }], bonus: 0n, scAmount: 0n, dependents: 0, region: 'II' };
    expect(computeLine(base, DEFAULT_CONFIG).salary).toBe(13_000_000n); // mặc định chặn ở công chuẩn
    const beyond = computeLine(base, { ...DEFAULT_CONFIG, payBeyondStd: true });
    expect(beyond.salary).toBe(14_000_000n);
    expect(beyond.allowances[0].amount).toBe('840000'); // 28 công × 30.000
    const daily = computeLine({ ...base, payBasis: 'DAILY', baseSalary: 600_000n, workDays: 10 }, DEFAULT_CONFIG);
    expect(daily.salary).toBe(6_000_000n);
    const hol = computeLine({ ...base, workDays: 25, holidayDays: 1, advance: 2_000_000n, adjustment: 300_000n }, { ...DEFAULT_CONFIG, roundNetTo: 1000 });
    expect(hol.holidayPay).toBe(1_500_000n); // 500.000 × 300%
    expect(hol.taxableIncome).toBe(hol.gross - 1_000_000n - hol.allowanceExempt); // phần công lễ trên 100% không chịu thuế
    expect(hol.net % 1000n).toBe(0n);
    expect(hol.net).toBe(hol.gross - hol.empSi - hol.empHi - hol.empUi - hol.pit - 2_000_000n + 300_000n + hol.rounding);
  });

  it('cảnh báo tham số thấp hơn quy định nhà nước', () => {
    expect(statutoryWarnings({ ...DEFAULT_CONFIG, holidays: ['2033-09-02'] })).toEqual([]);
    const w = statutoryWarnings({ ...DEFAULT_CONFIG, otRateBp: 10000, holidays: [] }).join(' | ');
    expect(w).toMatch(/150%/);
    expect(w).toMatch(/ngày lễ/);
  });

  describe('qua API', () => {
    let ctx: Awaited<ReturnType<typeof makeApp>>;
    let hr: ReturnType<typeof client>;
    let acc: ReturnType<typeof client>;
    const P = 'LE_HARMONY';
    const M = '2033-11';
    const xlsx = async (rows: CellValue[][]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Bảng lương');
      grid(rows).forEach((r) => ws.addRow(r));
      wb.addWorksheet('Phiếu lương');
      return Buffer.from(await wb.xlsx.writeBuffer());
    };

    beforeAll(async () => {
      ctx = await makeApp();
      const a = ctx.http();
      await a.post('/api/users').send({ username: 'ns.import', fullName: 'Nhân sự nhập lương', password: 'MatKhau@123', roles: [{ role: 'HR', propertyId: P }] }).expect(201);
      await a.post('/api/users').send({ username: 'kt.import', fullName: 'Kế toán duyệt lương', password: 'MatKhau@123', roles: [{ role: 'ACCOUNTANT', propertyId: P }] }).expect(201);
      hr = client(ctx.app, await login(ctx.app, 'ns.import', 'MatKhau@123'));
      acc = client(ctx.app, await login(ctx.app, 'kt.import', 'MatKhau@123'));
      for (const code of ['T-IM-01', 'T-IM-02']) await hr.post(`/api/properties/${P}/employees`).send({ code, fullName: `Nhân viên ${code}`, department: 'HK', position: 'NV', gradeCode: 'B2', startDate: '2033-01-01' }).expect(201);
    });
    afterAll(async () => ctx.app.close());

    it('xem trước, báo mã chưa có hồ sơ, nhập thành bảng nháp, người khác duyệt ghi sổ 334/141', async () => {
      const file = await xlsx([row('T-IM-01'), row('T-IM-02', { insured: 'Không', kind: 'Thử việc', base: 8_000_000, nop: 0, ot: 0, bonus: 0, advance: 0 }), row('T-IM-99')]);
      const post = (c: ReturnType<typeof client>, dryRun: boolean, f = file) => c.post('/api/payroll/import').field('month', M).field('dryRun', String(dryRun)).attach('file', f, 'Bang luong 11.xlsx');

      const pre = (await post(hr, true).expect(201)).body;
      expect(pre.imported).toBe(false);
      expect(pre.unmatched.map((u: { code: string }) => u.code)).toEqual(['T-IM-99']);
      expect(pre.properties).toHaveLength(1);
      expect(pre.properties[0]).toMatchObject({ propertyId: P, lines: 2, otTopUp: '250000', pit: '800000' });
      await post(hr, false).expect(400); // còn mã chưa có hồ sơ

      const ok = await xlsx([row('T-IM-01'), row('T-IM-02', { insured: 'Không', kind: 'Thử việc', base: 8_000_000, nop: 0, ot: 0, bonus: 0, advance: 0 })]);
      const done = (await post(hr, false, ok).expect(201)).body;
      expect(done.imported).toBe(true);
      const runId = done.runs[0].id;
      const run = (await hr.get(`/api/payroll/${runId}`).expect(200)).body;
      expect(run).toMatchObject({ source: 'IMPORT', status: 'DRAFT' });
      const L1 = run.lines.find((l: { employee: { code: string } }) => l.employee.code === 'T-IM-01');
      expect(L1).toMatchObject({ holidayPay: '1500000', otPay: '750000', advance: '1000000', empSi: '1040000', erUnion: '260000', gross: '15450000' });
      // bảng nhập từ file: không tính lại theo bảng công, không sửa từng phiếu
      await hr.post(`/api/properties/${P}/payroll`).send({ month: M }).expect(409);
      await hr.patch(`/api/payroll-lines/${L1.id}`).send({ bonus: '1' }).expect(409);
      // 15/12: phiếu nhập từ file vẫn sửa được cộng bù / truy thu (sau thuế), thực lĩnh làm tròn lại
      const raw0 = BigInt(L1.net) - BigInt(L1.rounding);
      await hr.patch(`/api/payroll-lines/${L1.id}`).send({ bonus: L1.bonus, adjustment: '-269231', note: 'Trừ 1 công' }).expect(200);
      const L1b = (await hr.get(`/api/payroll/${runId}`).expect(200)).body.lines.find((l: { id: string }) => l.id === L1.id);
      const raw1 = raw0 - 269_231n;
      expect(L1b).toMatchObject({ adjustment: '-269231', gross: L1.gross, pit: L1.pit, note: 'Trừ 1 công' });
      expect(BigInt(L1b.net)).toBe(((raw1 + 500n) / 1000n) * 1000n);
      expect(BigInt(L1b.net) - BigInt(L1b.rounding)).toBe(raw1);
      const runAfter = (await hr.get(`/api/payroll/${runId}`).expect(200)).body;

      const ap = (await acc.post(`/api/payroll/${runId}/approve`).expect(201)).body;
      const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { id: ap.glEntryId }, include: { lines: true } });
      const tot = (code: string, side: 'debit' | 'credit') => gl.lines.filter((x) => x.accountCode === code).reduce((s, x) => s + x[side], 0n);
      expect(tot('141', 'credit')).toBe(1_000_000n);
      // 334 còn lại đúng bằng tổng thực lĩnh (đã gồm làm tròn)
      expect(tot('334', 'credit') - tot('334', 'debit')).toBe(BigInt(runAfter.net));
      await post(hr, false, ok).expect(400); // đã duyệt thì không nhập đè
    });

    it('tham số: tách nhóm luật định / công ty, cảnh báo, bỏ khoá lạ', async () => {
      const s = (await acc.get('/api/payroll-settings').expect(200)).body;
      expect(s.groups.statutory).toContain('otRateBp');
      expect(s.groups.company).toContain('payBeyondStd');
      expect(s.warnings.join(' ')).toMatch(/ngày lễ/);
      const put = (await acc.put('/api/payroll-settings').send({ config: { ...s, holidays: ['2033-09-02'], roundNetTo: 1000 } }).expect(200)).body;
      expect(put.groups).toBeUndefined();
      expect(put.holidays).toEqual(['2033-09-02']);
      await acc.put('/api/payroll-settings').send({ config: { holidays: ['02/09/2033'] } }).expect(400);
      // tham số dùng chung CSDL test: trả về mặc định cho các bộ test khác
      await acc.put('/api/payroll-settings').send({ config: { holidays: [], roundNetTo: 0 } }).expect(200);
    });
  });
});
