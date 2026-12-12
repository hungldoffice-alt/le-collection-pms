import { computeLine, DEFAULT_CONFIG, progressivePit } from '../src/payroll/calc';
import { client, login, makeApp } from './helpers';

/** Tính lương: công thức BH, thuế TNCN 2026; bảng lương từ bảng công khoá, duyệt ghi sổ, chi lương, file chuyển khoản, huỷ. */
describe('Tính lương', () => {
  it('biểu thuế lũy tiến 5 bậc và giảm trừ 2026', () => {
    expect(progressivePit(0n, DEFAULT_CONFIG.pit)).toBe(0n);
    expect(progressivePit(10_000_000n, DEFAULT_CONFIG.pit)).toBe(500_000n);
    expect(progressivePit(30_000_000n, DEFAULT_CONFIG.pit)).toBe(2_500_000n);
    expect(progressivePit(60_000_000n, DEFAULT_CONFIG.pit)).toBe(8_500_000n);
    expect(progressivePit(100_000_000n, DEFAULT_CONFIG.pit)).toBe(20_500_000n);
    expect(progressivePit(120_000_000n, DEFAULT_CONFIG.pit)).toBe(27_500_000n);
  });

  it('phiếu lương: trần BH, thử việc không đóng BH và khấu trừ 10%, phí phục vụ chịu thuế', () => {
    const base = { contractType: 'INDEFINITE' as const, baseSalary: 100_000_000n, insuranceSalary: 100_000_000n, stdDays: 26, workDays: 26, paidLeave: 0, otHours: 0, allowances: [], bonus: 0n, scAmount: 0n, dependents: 0, region: 'II' };
    const r = computeLine(base, DEFAULT_CONFIG);
    // trần BHXH/BHYT 20 × 2,34 tr = 46,8 tr; BHTN 20 × 4,73 tr = 94,6 tr
    expect(r.insuranceSalary).toBe(46_800_000n);
    expect([r.empSi, r.empHi, r.empUi]).toEqual([3_744_000n, 702_000n, 946_000n]);
    expect([r.erSi, r.erHi, r.erUi, r.erUnion]).toEqual([8_190_000n, 1_404_000n, 946_000n, 936_000n]);
    expect(r.net).toBe(r.gross - r.empSi - r.empHi - r.empUi - r.pit);

    const p = computeLine({ ...base, contractType: 'PROBATION', baseSalary: 6_000_000n, insuranceSalary: 6_000_000n, workDays: 13 }, DEFAULT_CONFIG);
    expect(p).toMatchObject({ salary: 3_000_000n, empSi: 0n, erSi: 0n, pitMethod: 'FLAT10', pit: 300_000n });

    // nghỉ không lương từ 14 ngày: không đóng BH tháng đó
    expect(computeLine({ ...base, baseSalary: 10_000_000n, insuranceSalary: 10_000_000n, workDays: 12 }, DEFAULT_CONFIG).empSi).toBe(0n);
    expect(computeLine({ ...base, baseSalary: 10_000_000n, insuranceSalary: 10_000_000n, workDays: 13 }, DEFAULT_CONFIG).empSi).toBe(800_000n);

    const sc = computeLine({ ...base, baseSalary: 20_000_000n, insuranceSalary: 20_000_000n, scAmount: 3_000_000n }, DEFAULT_CONFIG);
    const noSc = computeLine({ ...base, baseSalary: 20_000_000n, insuranceSalary: 20_000_000n }, DEFAULT_CONFIG);
    expect(sc.gross - noSc.gross).toBe(3_000_000n);
    expect(sc.taxableIncome - noSc.taxableIncome).toBe(3_000_000n);
    expect(computeLine({ ...base, baseSalary: 20_000_000n, scAmount: 3_000_000n }, { ...DEFAULT_CONFIG, includeSc: false }).scAmount).toBe(0n);
  });

  describe('bảng lương cơ sở', () => {
    let ctx: Awaited<ReturnType<typeof makeApp>>;
    let a: ReturnType<typeof client>;
    let hr: ReturnType<typeof client>;
    let acc: ReturnType<typeof client>;
    const P = 'LE_JARDIN';
    const M = '2033-03';
    let e1: { id: string };
    let e2: { id: string };
    let e3: { id: string };

    beforeAll(async () => {
      ctx = await makeApp();
      a = ctx.http();
      await a.post('/api/users').send({ username: 'ns.jardin', fullName: 'Nhân sự Jardin', password: 'MatKhau@123', roles: [{ role: 'HR', propertyId: P }] }).expect(201);
      await a.post('/api/users').send({ username: 'kt.jardin', fullName: 'Kế toán Jardin', password: 'MatKhau@123', roles: [{ role: 'ACCOUNTANT', propertyId: P }] }).expect(201);
      hr = client(ctx.app, await login(ctx.app, 'ns.jardin', 'MatKhau@123'));
      acc = client(ctx.app, await login(ctx.app, 'kt.jardin', 'MatKhau@123'));
      const mk = async (code: string, department: string) => (await hr.post(`/api/properties/${P}/employees`).send({ code, fullName: `Nhân viên ${code}`, department, position: 'NV', gradeCode: 'B2', startDate: '2033-01-01' }).expect(201)).body;
      e1 = await mk('T-PR-01', 'ADMIN');
      e2 = await mk('T-PR-02', 'HK');
      e3 = await mk('T-PR-03', 'HK');
      await hr.patch(`/api/employees/${e1.id}/profile`).send({ dependents: 1, bankName: 'MB', bankAccount: '0001112223' }).expect(200);
      await hr.post(`/api/employees/${e1.id}/contracts`).send({ contractNo: 'T-PR-HD1', type: 'INDEFINITE', startDate: '2033-01-01', baseSalary: '40000000', insuranceSalary: '40000000', allowances: [{ code: 'LUNCH', name: 'Ăn trưa', amount: '730000', taxable: false }, { code: 'PHONE', name: 'Điện thoại', amount: '520000', taxable: true }] }).expect(201);
      await hr.post(`/api/employees/${e2.id}/contracts`).send({ contractNo: 'T-PR-HD2', type: 'PROBATION', startDate: '2033-03-01', endDate: '2033-04-30', baseSalary: '6000000', insuranceSalary: '6000000' }).expect(201);
      for (let d = 1; d <= 22; d++) {
        const date = `${M}-${String(d).padStart(2, '0')}`;
        for (const e of [e1, e2]) await hr.put(`/api/properties/${P}/attendance`).send({ employeeId: e.id, date, status: 'PRESENT', checkIn: '08:00', checkOut: '17:00', ...(e === e1 && d === 3 ? { otMinutes: 120 } : {}) }).expect(200);
      }
    });
    afterAll(async () => ctx.app.close());

    it('lập từ bảng công khoá, duyệt ghi sổ, chi lương, chặn mở khoá và huỷ sau khi chi', async () => {
      await hr.post(`/api/properties/${P}/payroll`).send({ month: M }).expect(409); // bảng công chưa khoá
      // Phase 29: tăng ca nhân sự nhập phải được quản lý duyệt trước khi khoá bảng công
      await hr.post(`/api/properties/${P}/timesheet/lock`).send({ month: M }).expect(409);
      const ot = await ctx.prisma.attendance.findFirstOrThrow({ where: { employeeId: e1.id, otRequestedMinutes: 120 } });
      await a.post(`/api/attendance/${ot.id}/decide-ot`).send({ otMinutes: 120, nightMinutes: 0 }).expect(200);
      await hr.post(`/api/properties/${P}/timesheet/lock`).send({ month: M }).expect(201);
      const run = (await hr.post(`/api/properties/${P}/payroll`).send({ month: M }).expect(201)).body;
      expect(run.lineCount).toBe(2);
      expect(run.skipped.map((s: { code: string }) => s.code)).toEqual(['T-PR-03']);

      let detail = (await hr.get(`/api/payroll/${run.id}`).expect(200)).body;
      const l1 = detail.lines.find((l: { employeeId: string }) => l.employeeId === e1.id);
      await hr.patch(`/api/payroll-lines/${l1.id}`).send({ bonus: '1000000', note: 'Thưởng tháng' }).expect(200);
      // tính lại giữ thưởng
      await hr.post(`/api/properties/${P}/payroll`).send({ month: M }).expect(201);
      detail = (await hr.get(`/api/payroll/${run.id}`).expect(200)).body;
      const L1 = detail.lines.find((l: { employeeId: string }) => l.employeeId === e1.id);
      const L2 = detail.lines.find((l: { employeeId: string }) => l.employeeId === e2.id);
      expect(L1).toMatchObject({
        expenseAccount: '6421',
        salary: '33846154',
        allowanceTaxable: '440000',
        allowanceExempt: '617692',
        otPay: '576924',
        otExempt: '192308',
        bonus: '1000000',
        note: 'Thưởng tháng',
        gross: '36480770',
        empSi: '3200000',
        empHi: '600000',
        empUi: '400000',
        familyDeduction: '21700000',
        assessable: '9770770',
        pit: '488539',
        net: '31792231',
        erSi: '7000000',
        erUnion: '800000',
      });
      expect(L2).toMatchObject({ expenseAccount: '154', salary: '5076923', empSi: '0', pitMethod: 'FLAT10', pit: '507692', net: '4569231' });

      await hr.post(`/api/payroll/${run.id}/approve`).expect(403); // nhân sự không duyệt
      const ap = (await acc.post(`/api/payroll/${run.id}/approve`).expect(201)).body;
      expect(ap.voucherNo).toMatch(/^TH3303-/);
      const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { id: ap.glEntryId }, include: { lines: true } });
      const tot = (code: string, side: 'debit' | 'credit') => gl.lines.filter((x) => x.accountCode === code).reduce((s, x) => s + x[side], 0n);
      expect(tot('6421', 'debit')).toBe(36_480_770n + 9_400_000n);
      expect(tot('154', 'debit')).toBe(5_076_923n);
      expect(tot('334', 'credit') - tot('334', 'debit')).toBe(31_792_231n + 4_569_231n);
      expect(tot('3335', 'credit')).toBe(488_539n + 507_692n);
      expect(tot('3383', 'credit')).toBe(3_200_000n + 7_000_000n);
      expect(tot('3382', 'credit')).toBe(800_000n);
      await hr.patch(`/api/payroll-lines/${L1.id}`).send({ bonus: '0' }).expect(409);
      await a.post(`/api/accounting/entries/${gl.id}/reverse`).send({ postingDate: '2033-03-31', reason: 'thử đảo' }).expect(409);

      // không mở khoá bảng công khi lương đã duyệt
      await a.post(`/api/properties/${P}/timesheet/unlock`).send({ month: M }).expect(409);

      const f = await acc.get(`/api/payroll/${run.id}/bank-file`).expect(200);
      expect(f.text).toContain('0001112223');
      expect(f.text).toContain('31792231');

      const paid = (await acc.post(`/api/payroll/${run.id}/pay`).send({ method: 'BANK', date: '2033-04-05' }).expect(201)).body;
      expect(paid.payVoucherNo).toMatch(/^BN3304-/);
      await acc.post(`/api/payroll/${run.id}/cancel`).send({ reason: 'thử huỷ' }).expect(409);
      await hr.post(`/api/properties/${P}/payroll`).send({ month: M }).expect(409);
    });

    it('huỷ bảng đã duyệt lập chứng từ đảo, rồi lập lại được', async () => {
      const M2 = '2033-04';
      for (let d = 1; d <= 14; d++) await hr.put(`/api/properties/${P}/attendance`).send({ employeeId: e1.id, date: `${M2}-${String(d).padStart(2, '0')}`, status: 'PRESENT', checkIn: '08:00', checkOut: '17:00' }).expect(200);
      await hr.post(`/api/properties/${P}/timesheet/lock`).send({ month: M2 }).expect(201);
      const run = (await hr.post(`/api/properties/${P}/payroll`).send({ month: M2 }).expect(201)).body;
      // Kiểm soát hai người: quản trị tính lại bảng lương thì không tự duyệt được dù có đủ quyền; kế toán (chưa đụng vào) duyệt được
      await ctx.http().post(`/api/properties/${P}/payroll`).send({ month: M2 }).expect(201);
      const self = await ctx.http().post(`/api/payroll/${run.id}/approve`).expect(403);
      expect(self.body.message).toMatch(/cần hai người/);
      const ap = (await acc.post(`/api/payroll/${run.id}/approve`).expect(201)).body;
      const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'payroll.approve', entityId: run.id } });
      expect(log.after).toMatchObject({ checker: 'kt.jardin', makers: expect.arrayContaining(['ns.jardin', 'admin']) });
      expect(ap.voucherNo).toBeTruthy();
      await hr.post(`/api/payroll/${run.id}/cancel`).send({ reason: 'sai ngày công' }).expect(403);
      const c = (await acc.post(`/api/payroll/${run.id}/cancel`).send({ reason: 'sai ngày công' }).expect(201)).body;
      expect(c.status).toBe('CANCELLED');
      expect(c.reversalVoucherNo).toMatch(/^TH3304-/);
      const again = (await hr.post(`/api/properties/${P}/payroll`).send({ month: M2 }).expect(201)).body;
      expect(again.id).not.toBe(run.id);
      expect((await hr.get(`/api/properties/${P}/payroll`).expect(200)).body.filter((r: { month: string }) => r.month === M2).map((r: { status: string }) => r.status).sort()).toEqual(['CANCELLED', 'DRAFT']);
    });
  });
});
