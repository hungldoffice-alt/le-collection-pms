import ExcelJS from 'exceljs';
import { parseAttendanceSheet } from '../src/hr/attendance-import';
import type { CellValue } from '../src/payroll/import';
import { client, login, makeApp } from './helpers';

/**
 * 15/12/2026: nhập bảng chấm công của công ty (sheet "Chấm công", ký hiệu W, W/2, OFF, NOP…), cập nhật hồ sơ theo file,
 * khối văn phòng điều hành. Dữ liệu giả, không phải bảng công thật.
 */
const D = (s: string) => new Date(`${s}T00:00:00Z`);
// bố cục giống file công ty: hàng 1 "From", hàng 2 tiêu đề + ngày (Date cho ngày đầu, số ngày cho các ngày sau), hàng 3 thứ + cột tổng, hàng 4 đánh số cột
const HEAD = ['No', 'Đơn vị', 'Code\nMSNV', 'Full Name\nHọ và Tên', 'Position\nVị trí', 'Number phone\nSố ĐT', 'Ngày \nNhận việc\nOnboard day', 'Dư đầu', null, null, D('2033-10-30'), D('2033-10-31'), 1, 2, 3, 'WORKING DAY/ NGÀY LÀM VIỆC'];
const SUB = [null, null, null, null, null, null, null, 'AL', 'CL', 'LL', 'SUN', 'MON', 'TU', 'WED', 'THU', 'Total \nWorking Day'];
const NUM = [null, null, 1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4, 5, 30];
const sheet = (rows: CellValue[][]): CellValue[][] => [[null, null, null, null, null, null, null, null, null, null, 'From'], HEAD, SUB, NUM, ...rows, [null, null, null, null, 'TỔNG SỐ NHÂN VIÊN '], [], ['W:', null, null, 'Working day']];

describe('Nhập bảng chấm công từ file Excel', () => {
  it('đọc ngày liên tiếp qua tháng, ô gộp đơn vị, ký hiệu, tăng ca, đối chiếu cột tổng', () => {
    const p = parseAttendanceSheet('Chấm công T11', sheet([
      [1, 'CÔNG TY', null, 'Người A', 'Giám đốc điều hành', null, null, null, null, null, 'OFF', 'W', 'W+3', 'NOP', 'W/2', 3.5],
      [2, null, 'X02', 'Người B', 'NV Buồng', '0901 234 567', D('2033-10-31'), null, null, null, null, 'W', 'AL', 'W', 'XYZ', 5],
    ]));
    expect([p.from, p.to]).toEqual(['2033-10-30', '2033-11-03']);
    expect(p.rows).toHaveLength(2);
    expect(p.rows[0]).toMatchObject({ unit: 'CÔNG TY', code: null, workDays: 3.5, fileWorkDays: 3.5 });
    expect(p.rows[0].days.find((d) => d.date === '2033-11-01')).toEqual({ date: '2033-11-01', code: 'W', otHours: 3 });
    expect(p.rows[1]).toMatchObject({ unit: 'CÔNG TY', code: 'X02', phone: '0901234567', startDate: '2033-10-31', workDays: 2 });
    expect(p.errors.join('|')).toMatch(/XYZ/);
    expect(p.warnings.join('|')).toMatch(/Người B.*file ghi 5/);
    // ngày không liên tiếp
    const bad = parseAttendanceSheet('x', [HEAD.map((v, i) => (i === 13 ? 9 : v)), SUB]);
    expect(bad.errors[0]).toMatch(/không liên tiếp/);
  });

  describe('qua API', () => {
    let ctx: Awaited<ReturnType<typeof makeApp>>;
    let hr: ReturnType<typeof client>;
    const P = 'LE_LODGE';
    const xlsx = async (rows: CellValue[][], pay?: CellValue[][]) => {
      const wb = new ExcelJS.Workbook();
      if (pay) {
        const ws = wb.addWorksheet('Bảng lương');
        pay.forEach((r) => ws.addRow(r));
      }
      const ws = wb.addWorksheet('Chấm công T11');
      sheet(rows).forEach((r) => ws.addRow(r));
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    const post = (c: ReturnType<typeof client>, dryRun: boolean, f: Buffer, applyProfile = true) => c.post('/api/attendance/import').field('dryRun', String(dryRun)).field('applyProfile', String(applyProfile)).attach('file', f, 'Bang cong.xlsx');

    beforeAll(async () => {
      ctx = await makeApp();
      const a = ctx.http();
      await a.post('/api/users').send({ username: 'ns.bangcong', fullName: 'Nhân sự cơ sở', password: 'MatKhau@123', roles: [{ role: 'HR', propertyId: P }] }).expect(201);
      hr = client(ctx.app, await login(ctx.app, 'ns.bangcong', 'MatKhau@123'));
      for (const [code, fullName] of [['T-AT-01', 'Trần Thử Một'], ['T-AT-02', 'Lê Thử Hai'], ['T-AT-03', 'Ngô Thử Ba']]) await a.post(`/api/properties/${P}/employees`).send({ code, fullName, department: 'HK', position: 'NV', gradeCode: 'B2', startDate: '2033-01-01' }).expect(201);
    });
    afterAll(async () => ctx.app.close());

    it('xem trước, nhập từng ngày theo ký hiệu, xếp lịch ca, cập nhật hồ sơ, giữ ngày chấm máy, khối văn phòng chỉ nhân sự toàn chuỗi', async () => {
      const prisma = ctx.prisma;
      const e2 = await prisma.employee.findUniqueOrThrow({ where: { code: 'T-AT-02' } });
      // ngày 31/10 nhân viên 2 đã chấm bằng máy: giữ nguyên
      await prisma.attendance.create({ data: { employeeId: e2.id, propertyId: P, date: D('2033-10-31'), status: 'PRESENT', workDays: 1, source: 'CLOCK', checkIn: new Date('2033-10-31T01:00:00Z') } });
      const pay = [[], [], [], ['ST', 'Mã nhân viên', 'BỘ PHẬN', 'Họ và tên', 'Chức vụ'], [], [1, 'T-AT-01', 'LE LODGE', 'Trần Thử Một', 'Quản lý Lễ Tân Le Lodge']];
      const rows: CellValue[][] = [
        [1, 'LE LODGE', null, 'Trần Thử Một', null, null, D('2033-02-01'), null, null, null, 'OFF', 'W', 'W+2', 'NOP', 'W/2', 3.5],
        [2, null, 'T-AT-02', 'Lê Thử Hai', 'NV Buồng', null, null, null, null, null, 'N', 'W', 'AL', 'OFF', 'UP', 2],
        [3, 'CÔNG TY', null, 'Ngô Thử Ba', 'Trưởng phòng Kinh doanh', null, null, null, null, null, 'W', 'W', 'W', 'W', 'W', 5],
        [4, null, null, 'Không Có Hồ Sơ', 'NV', null, null, null, null, null, 'W', null, null, null, null, 1],
      ];
      const file = await xlsx(rows, pay);
      const pre = (await post(hr, true, file).expect(201)).body;
      expect(pre.committed).toBe(false);
      expect(pre.unmatched.map((u: { fullName: string }) => u.fullName)).toEqual(['Không Có Hồ Sơ']);
      const L = (n: string) => pre.lines.find((l: { fullName: string }) => l.fullName === n);
      expect(L('Trần Thử Một')).toMatchObject({ code: 'T-AT-01', matchedBy: 'payroll', workDays: 3.5, profile: { position: 'Quản lý Lễ Tân Le Lodge', startDate: '2033-02-01', orgUnit: 'PROPERTY', orgLevel: 'HEAD', department: 'FO' } });
      expect(L('Lê Thử Hai')).toMatchObject({ code: 'T-AT-02', matchedBy: 'code' });
      expect(L('Ngô Thử Ba').profile.orgUnit).toBeUndefined(); // nhân sự cơ sở không chuyển được sang văn phòng điều hành
      expect(pre.warnings.join('|')).toMatch(/T-AT-03.*toàn chuỗi/);
      expect(pre.kept).toBe(1);

      const done = (await post(hr, false, file).expect(201)).body;
      expect(done.committed).toBe(true);
      const att = await prisma.attendance.findMany({ where: { employee: { code: { in: ['T-AT-01', 'T-AT-02'] } } }, include: { employee: { select: { code: true } } }, orderBy: { date: 'asc' } });
      const at = (code: string, d: string) => att.find((a) => a.employee.code === code && a.date.toISOString().startsWith(d));
      expect(at('T-AT-01', '2033-11-01')).toMatchObject({ code: 'W', status: 'PRESENT', otRequestedMinutes: 120, otMinutes: 0, source: 'IMPORT' }); // nhân sự nhập: tăng ca chờ quản lý duyệt
      expect(Number(at('T-AT-01', '2033-11-03')!.workDays)).toBe(0.5);
      expect(at('T-AT-02', '2033-10-31')).toMatchObject({ source: 'CLOCK', code: null });
      expect(at('T-AT-02', '2033-11-01')).toMatchObject({ code: 'AL', status: 'LEAVE' });
      const e1 = await prisma.employee.findUniqueOrThrow({ where: { code: 'T-AT-01' } });
      expect(e1).toMatchObject({ position: 'Quản lý Lễ Tân Le Lodge', orgLevel: 'HEAD', department: 'FO' });
      expect(e1.startDate.toISOString().slice(0, 10)).toBe('2033-02-01');
      const roster = await prisma.rosterEntry.findMany({ where: { employeeId: e1.id }, include: { shift: true }, orderBy: { date: 'asc' } });
      expect(roster.map((r) => (r.kind === 'OFF' ? 'OFF' : r.shift?.code))).toEqual(['OFF', 'W', 'W', 'W', 'W/2']);

      // bảng công tháng 11: ký hiệu từng ngày, nghỉ theo ký hiệu tính có lương / không lương
      const ts = (await hr.get(`/api/properties/${P}/timesheet?month=2033-11`).expect(200)).body;
      const r2 = ts.rows.find((r: { employee: { code: string } }) => r.employee.code === 'T-AT-02');
      expect(r2.codes['2033-11-01']).toBe('AL');
      expect([r2.paidLeave, r2.unpaidLeave]).toEqual([1, 1]);
      expect(ts.rows.find((r: { employee: { code: string } }) => r.employee.code === 'T-AT-01').codes['2033-11-01']).toBe('W+2');

      // admin (toàn chuỗi) nhập lại: chuyển T-AT-03 sang văn phòng điều hành, danh sách khối văn phòng
      const admin = ctx.http();
      const again = (await post(admin, false, file).expect(201)).body;
      expect(again.lines.find((l: { fullName: string }) => l.fullName === 'Ngô Thử Ba').profile).toMatchObject({ orgUnit: 'HQ', orgLevel: 'HEAD', department: 'HQ_SM' });
      const hq = (await admin.get('/api/hq-employees').expect(200)).body;
      expect(hq.map((e: { code: string }) => e.code)).toContain('T-AT-03');
      await hr.get('/api/hq-employees').expect(403);

      // chấm tay theo ký hiệu, không cần giờ vào/ra
      const e3 = await prisma.employee.findUniqueOrThrow({ where: { code: 'T-AT-02' } });
      const set = (await admin.put(`/api/properties/${P}/attendance`).send({ employeeId: e3.id, date: '2033-11-02', status: 'PRESENT', code: 'N/2' }).expect(200)).body;
      expect(set).toMatchObject({ code: 'N/2', status: 'PRESENT' });
      expect(Number(set.workDays)).toBe(0.5);
      await admin.put(`/api/properties/${P}/attendance`).send({ employeeId: e3.id, date: '2033-11-02', status: 'PRESENT', code: 'ZZ' }).expect(400);

      // tháng đã khoá: không nhập
      await prisma.timesheetPeriod.create({ data: { propertyId: P, month: '2033-10', lockedAt: new Date(), lockedBy: 'test' } });
      const locked = (await post(admin, false, file).expect(201)).body;
      expect(locked.committed).toBe(false);
      expect(locked.errors.join('|')).toMatch(/2033-10.*đã khoá/);
    });
  });
});
