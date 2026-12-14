import ExcelJS from 'exceljs';
import { parseAttendanceSheet } from '../src/hr/attendance-import';
import type { CellValue } from '../src/payroll/import';
import { client, login, makeApp } from './helpers';

/**
 * 15/12/2026: ký hiệu chấm công của công ty (W, W/2, OFF, NOP…), bảng chấm công ký hiệu theo kỳ công 27 → 26,
 * nhập sheet "Chấm công" từ file Excel, mục văn phòng điều hành trong Nhân sự. Họ tên, ngày trong test là dữ liệu giả.
 */

const d = (s: string) => new Date(`${s}T00:00:00Z`);
// bố cục giống sheet "Chấm công T11": hàng "From", hàng tiêu đề có ngày (4 ô ngày rồi số ngày), hàng thứ, hàng đánh số, dữ liệu, TỔNG, chú thích
const sheet = (rows: CellValue[][], start = '2033-10-27', n = 31): CellValue[][] => {
  const days: CellValue[] = [];
  for (let i = 0; i < n; i++) {
    const t = new Date(d(start).getTime() + i * 86400_000);
    days.push(i < 4 ? t : t.getUTCDate());
  }
  return [
    [null, null, null, null, null, null, null, null, null, null, 'From', d(start)],
    ['No', 'Đơn vị', 'Code\nMSNV', 'Full Name\nHọ và Tên', 'Position\nVị trí', 'Số ĐT', 'Ngày nhận việc', 'Dư đầu', 'Dư đầu', 'Dư đầu', ...days, 'WORKING DAY/ NGÀY LÀM VIỆC'],
    ['No', 'Đơn vị', 'Code\nMSNV', 'Full Name\nHọ và Tên', 'Position\nVị trí', null, null, 'AL', 'CL', 'LL', 'TU', 'WED'],
    [null, null, 1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3],
    ...rows,
    [null, null, null, null, 'TỔNG SỐ NHÂN VIÊN', null, null, null, null, null, 2],
    ['W:', null, null, 'Working day (Làm việc đủ ngày)'],
  ];
};
const person = (no: number, name: string, cells: string[], code: string | null = null): CellValue[] => [no, 'LE GARDEN', code, name, 'NV', null, null, null, null, null, ...cells];

describe('Ký hiệu chấm công và bảng chấm công', () => {
  it('đọc kỳ công, ký hiệu theo ngày, bỏ hàng tiêu đề phụ / tổng / chú thích, hiểu W+3 là NOP', () => {
    const p = parseAttendanceSheet('Chấm công T11', sheet([person(1, 'Nguyễn Văn A', ['W', 'w/2', ' OFF', '', 'NOP']), person(2, 'Trần B', ['', '', 'W+3'], 'x-01'), person(3, 'Nguyễn Văn A', ['W'])]));
    expect(p.from).toBe('2033-10-27');
    expect(p.to).toBe('2033-11-26');
    expect(p.rows).toHaveLength(2);
    expect(p.rows[0]).toMatchObject({ fullName: 'Nguyễn Văn A', code: '', days: { '2033-10-27': 'W', '2033-10-28': 'W/2', '2033-10-29': 'OFF', '2033-10-31': 'NOP' } });
    expect(p.rows[1]).toMatchObject({ code: 'X-01', days: { '2033-10-29': 'NOP' } });
    expect(p.warnings.join(' ')).toMatch(/W\+3.*NOP/);
    expect(p.errors.join(' ')).toMatch(/lặp lại/);
    // cột ngày lệch kỳ (thiếu một ngày giữa kỳ) thì báo lỗi, không đọc sai ngày
    const bad = sheet([person(1, 'A', ['W'])]);
    bad[1][14] = 5;
    expect(parseAttendanceSheet('x', bad).errors[0]).toMatch(/cột ngày thứ 5/);
    expect(parseAttendanceSheet('x', [['a']]).errors[0]).toMatch(/Họ và Tên/);
  });

  describe('qua API', () => {
    let ctx: Awaited<ReturnType<typeof makeApp>>;
    let admin: ReturnType<typeof client>;
    let hr: ReturnType<typeof client>;
    const P = 'LE_LODGE';
    const xlsx = async (rows: CellValue[][], start?: string) => {
      const wb = new ExcelJS.Workbook();
      wb.addWorksheet('Bảng lương').addRow(['không phải bảng chấm công']);
      const ws = wb.addWorksheet('Chấm công T11');
      sheet(rows, start).forEach((r) => ws.addRow(r));
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    const post = (c: ReturnType<typeof client>, f: Buffer, dryRun: boolean) => c.post('/api/attendance/import').field('dryRun', String(dryRun)).attach('file', f, 'Cham cong T11.xlsx');

    beforeAll(async () => {
      ctx = await makeApp();
      admin = ctx.http();
      await admin.post('/api/users').send({ username: 'ns.chamcong', fullName: 'Nhân sự chấm công', password: 'MatKhau@123', roles: [{ role: 'HR', propertyId: P }] }).expect(201);
      hr = client(ctx.app, await login(ctx.app, 'ns.chamcong', 'MatKhau@123'));
      await hr.post(`/api/properties/${P}/employees`).send({ code: 'T-CC-01', fullName: 'Phạm Thị Chấm', department: 'HK', position: 'NV', gradeCode: 'B2', startDate: '2033-01-01' }).expect(201);
      await hr.post(`/api/properties/${P}/employees`).send({ code: 'T-CC-02', fullName: 'Lý Văn Công', department: 'FO', position: 'NV', gradeCode: 'B2', startDate: '2033-01-01' }).expect(201);
      await admin.post(`/api/properties/${P}/employees`).send({ code: 'T-CC-HQ', fullName: 'Đỗ Văn Phòng', department: 'HQ_FIN', orgUnit: 'HQ', orgLevel: 'STAFF', gradeCode: 'B2', startDate: '2033-01-01' }).expect(201);
    });
    afterAll(async () => ctx.app.close());

    it('danh mục ký hiệu: có sẵn theo chú thích file, chỉ nhân sự toàn chuỗi sửa', async () => {
      const codes = (await hr.get('/api/attendance-codes').expect(200)).body as { code: string; status: string; workDays: string; payRatePct: number; paid: boolean }[];
      expect(codes.map((c) => c.code)).toEqual(expect.arrayContaining(['W', 'W/2', 'N', 'N/2', 'OFF', 'NO', 'NOP', 'NOPN', 'PH', 'AL', 'CL', 'LL', 'UP', 'SL', 'WL', 'FL', 'ML', 'PL', 'T', 'BT']));
      expect(codes.find((c) => c.code === 'NOP')).toMatchObject({ status: 'PRESENT', workDays: '1', payRatePct: 300 });
      expect(codes.find((c) => c.code === 'NO')).toMatchObject({ payRatePct: 200 });
      expect(codes.find((c) => c.code === 'PH')).toMatchObject({ status: 'OFF', paid: true });
      const body = { name: 'Làm ca gãy', kind: 'WORK', workDays: 1, paid: false, payRatePct: 100 };
      await hr.put('/api/attendance-codes/SP').send(body).expect(403);
      await admin.put('/api/attendance-codes/SP').send({ ...body, kind: 'OFF' }).expect(400);
      expect((await admin.put('/api/attendance-codes/SP').send(body).expect(200)).body).toMatchObject({ code: 'SP', status: 'PRESENT' });
    });

    it('nhập chấm công: xem trước theo họ tên, báo người chưa có hồ sơ và ký hiệu lạ, ghi rồi hiện trên bảng chấm công', async () => {
      const W = Array(31).fill('W');
      const rows = [person(1, 'Phạm Thị Chấm', ['W', 'W/2', 'OFF', 'NOP', ...Array(27).fill('W')]), person(2, 'Người Chưa Có Hồ Sơ', W), person(3, 'Lý Văn Công', ['W', 'ZZ'])];
      const pre = (await post(hr, await xlsx(rows), true).expect(201)).body;
      expect(pre).toMatchObject({ from: '2033-10-27', to: '2033-11-26', imported: false });
      expect(pre.unmatched.map((u: { fullName: string }) => u.fullName)).toEqual(['Người Chưa Có Hồ Sơ']);
      expect(pre.errors.join(' ')).toMatch(/Ký hiệu "ZZ"/);
      await post(hr, await xlsx(rows), false).expect(400);

      const ok = [person(1, 'Phạm Thị Chấm', ['W', 'W/2', 'OFF', 'NOP', ...Array(27).fill('W')]), person(2, 'Lý Văn Công', ['AL', 'W'])];
      const pre2 = (await post(hr, await xlsx(ok), true).expect(201)).body;
      expect(pre2.errors).toEqual([]);
      expect(pre2.rows.find((r: { code: string }) => r.code === 'T-CC-01')).toMatchObject({ days: 31, workDays: 29.5, counts: { W: 28, 'W/2': 1, OFF: 1, NOP: 1 } });
      const done = (await post(hr, await xlsx(ok), false).expect(201)).body;
      expect(done.imported).toBe(true);
      expect(done.totals.cells).toBe(33);

      const g = (await hr.get(`/api/properties/${P}/attendance-grid?from=2033-10-27&to=2033-11-26`).expect(200)).body;
      const row = g.rows.find((r: { employee: { code: string } }) => r.employee.code === 'T-CC-01');
      expect(row.cells).toMatchObject({ '2033-10-27': 'W', '2033-10-28': 'W/2', '2033-10-29': 'OFF', '2033-10-30': 'NOP' });
      expect(row.workDays).toBe(29.5);
      // bảng công tháng: nghỉ phép chấm bằng ký hiệu AL tính là nghỉ có lương, NOP là ngày hưởng hệ số
      const ts = (await hr.get(`/api/properties/${P}/timesheet?month=2033-10`).expect(200)).body;
      expect(ts.rows.find((r: { employee: { code: string } }) => r.employee.code === 'T-CC-02')).toMatchObject({ paidLeave: 1, symbols: { AL: 1 } });
      expect(ts.rows.find((r: { employee: { code: string } }) => r.employee.code === 'T-CC-01')).toMatchObject({ premiumDays: 1 });

      // sửa tay một ô bằng ký hiệu (không cần giờ vào/ra)
      const emp = g.rows.find((r: { employee: { code: string } }) => r.employee.code === 'T-CC-02').employee;
      await hr.put(`/api/properties/${P}/attendance`).send({ employeeId: emp.id, date: '2033-10-27', status: 'PRESENT', code: 'W/2' }).expect(200);
      const g2 = (await hr.get(`/api/properties/${P}/attendance-grid?from=2033-10-27&to=2033-10-27`).expect(200)).body;
      expect(g2.rows.find((r: { employee: { code: string } }) => r.employee.code === 'T-CC-02').cells['2033-10-27']).toBe('W/2');

      // tháng đã khoá thì không ghi
      await admin.post(`/api/properties/${P}/timesheet/lock`).send({ month: '2033-11' }).expect(201);
      expect((await post(hr, await xlsx(ok), true).expect(201)).body.errors.join(' ')).toMatch(/đã khoá/);
    });

    it('văn phòng điều hành: danh sách và bảng chấm công riêng, chỉ nhân sự toàn chuỗi', async () => {
      await hr.get('/api/hq/employees').expect(403);
      await hr.get('/api/hq/attendance-grid?from=2033-10-27&to=2033-11-26').expect(403);
      const list = (await admin.get('/api/hq/employees').expect(200)).body as { code: string; orgUnit: string }[];
      expect(list.some((e) => e.code === 'T-CC-HQ')).toBe(true);
      expect(list.every((e) => e.orgUnit === 'HQ')).toBe(true);
      // nhân sự cơ sở không nhập được chấm công cho người văn phòng điều hành
      const pre = (await post(hr, await xlsx([person(1, 'Đỗ Văn Phòng', ['W'])], '2033-12-27'), true).expect(201)).body;
      expect(pre.unmatched).toHaveLength(1);
      const byAdmin = (await post(admin, await xlsx([person(1, 'Đỗ Văn Phòng', ['W'])], '2033-12-27'), false).expect(201)).body;
      expect(byAdmin.imported).toBe(true);
      const g = (await admin.get('/api/hq/attendance-grid?from=2033-12-27&to=2034-01-26').expect(200)).body;
      expect(g.rows.map((r: { employee: { code: string } }) => r.employee.code)).toContain('T-CC-HQ');
      expect(g.rows.find((r: { employee: { code: string } }) => r.employee.code === 'T-CC-HQ').cells['2033-12-27']).toBe('W');
    });
  });
});
