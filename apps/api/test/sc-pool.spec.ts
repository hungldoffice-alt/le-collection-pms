import { client, login, makeApp } from './helpers';

/** Chia quỹ phí phục vụ 5%: quỹ chỉ lấy từ các ngày đã chốt sổ, chia theo hệ số × ngày công × KPI, tổng khớp từng đồng. */
describe('Quỹ phí phục vụ (SC) và nhân viên', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let acc: ReturnType<typeof client>;
  let fnb: ReturnType<typeof client>;
  const P = 'LE_JARDIN';
  const PW = 'MatKhau@123';
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'ke.toan.jd', fullName: 'Kế toán', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'fnb.jd', fullName: 'Phục vụ', password: PW, roles: [{ role: 'FNB', propertyId: P }] }).expect(201);
    acc = client(ctx.app, await login(ctx.app, 'ke.toan.jd', PW));
    fnb = client(ctx.app, await login(ctx.app, 'fnb.jd', PW));

    const emp = async (code: string, gradeCode: string, startDate: string, department = 'FO') =>
      (ids[code] = (await ctx.http().post(`/api/properties/${P}/employees`).send({ code, fullName: `Nhân viên ${code}`, department, position: 'Nhân viên', gradeCode, startDate }).expect(201)).body.id);
    await emp('JD-01', 'B2', '2025-01-01');
    await emp('JD-02', 'B4', '2025-01-01', 'HK');
    await emp('JD-03', 'B1', '2025-11-16'); // vào làm giữa tháng
    await emp('JD-04', 'B2', '2025-01-01');
    await emp('JD-05', 'B5', '2025-01-01', 'ADMIN');
    await ctx.http().patch(`/api/employees/${ids['JD-04']}`).send({ status: 'TERMINATED', endDate: '2025-10-31' }).expect(200); // nghỉ trước tháng
    await ctx.http().patch(`/api/employees/${ids['JD-05']}`).send({ status: 'ON_LEAVE' }).expect(200);

    // Doanh thu tháng 11/2025: dòng đã chốt sổ (có nightAuditId) mới vào quỹ
    const na = await ctx.prisma.nightAudit.create({ data: { propertyId: P, businessDate: new Date('2025-11-20T00:00:00Z'), status: 'COMPLETED' } });
    const folio = await ctx.prisma.folio.create({ data: { propertyId: P, label: 'Test SC' } });
    const line = (sc: bigint, date: string, audited: boolean) =>
      ctx.prisma.folioLine.create({ data: { folioId: folio.id, propertyId: P, businessDate: new Date(`${date}T00:00:00Z`), department: 'ROOM', usaliDept: 'ROOMS', revenueAccount: '5113', description: 'Test', net: sc * 20n, serviceCharge: sc, vat: 0n, gross: sc * 21n, serviceChargeBp: 500, vatBp: 0, nightAuditId: audited ? na.id : null } });
    await line(1_000_000n, '2025-11-05', true);
    await line(500_000n, '2025-11-20', true);
    await line(-100_000n, '2025-11-21', true); // giảm trừ
    await line(300_000n, '2025-11-30', false); // chưa chốt sổ: không tính
    await line(999_000n, '2026-01-01', true); // sau tháng chia: không tính (không dùng 12/2025, tháng riêng của statements.spec)
  });
  afterAll(async () => ctx.app.close());

  let periodId: string;

  it('tạo kỳ chia: quỹ từ ngày đã chốt sổ, trừ phần giữ lại; ngày công mặc định theo thời gian làm việc', async () => {
    await acc.post(`/api/properties/${P}/sc-periods`).send({ month: '2025-11' }).expect(403);
    await fnb.get(`/api/properties/${P}/sc-periods`).expect(403);
    const r = await ctx.http().post(`/api/properties/${P}/sc-periods`).send({ month: '2025-11', retainPct: 10 }).expect(201);
    periodId = r.body.id;
    expect(r.body).toMatchObject({ collected: '1400000', retainBp: 1000, pool: '1260000', retained: '140000', status: 'DRAFT' });
    const days = Object.fromEntries(r.body.entries.map((e: { employee: { code: string }; workDays: number }) => [e.employee.code, e.workDays]));
    expect(days).toEqual({ 'JD-01': 30, 'JD-02': 30, 'JD-03': 15, 'JD-05': 30 }); // JD-04 nghỉ trước tháng
    await ctx.http().post(`/api/properties/${P}/sc-periods`).send({ month: '2025-11' }).expect(409);
  });

  it('nhập ngày công, KPI: chia theo hệ số × ngày công × KPI, tổng khớp quỹ', async () => {
    await acc.patch(`/api/sc-periods/${periodId}/entries`).send({ entries: [{ employeeId: ids['JD-05'], workDays: 0, kpiPct: 100 }] }).expect(403);
    await ctx.http().patch(`/api/sc-periods/${periodId}/entries`).send({ entries: [{ employeeId: ids['JD-05'], workDays: 10.3, kpiPct: 100 }] }).expect(400);
    const r = await ctx.http().patch(`/api/sc-periods/${periodId}/entries`).send({ entries: [{ employeeId: ids['JD-05'], workDays: 0, kpiPct: 100, note: 'Nghỉ phép cả tháng' }, { employeeId: ids['JD-02'], workDays: 30, kpiPct: 120 }] }).expect(200);
    const amt = Object.fromEntries(r.body.entries.map((e: { employee: { code: string }; amount: string }) => [e.employee.code, e.amount]));
    // điểm: 1,0×30×100% = 30; 1,5×30×120% = 54; 0,8×15×100% = 12; tổng 96
    expect(amt).toEqual({ 'JD-01': '393750', 'JD-02': '708750', 'JD-03': '157500', 'JD-05': '0' });
    expect(Object.values(amt).reduce((a, v) => a + BigInt(v as string), 0n)).toBe(1260000n);
  });

  it('kế toán xem và xuất file lương; duyệt xong thì khoá', async () => {
    await acc.get(`/api/sc-periods/${periodId}`).expect(200);
    const csv = await acc.get(`/api/sc-periods/${periodId}/export.csv`).expect(200);
    expect(csv.text.startsWith('﻿')).toBe(true);
    expect(csv.headers['content-disposition']).toContain('SC_LE_JARDIN_2025-11_NHAP.csv');
    expect(csv.text).toContain('Nợ 3388 / Có 334');
    expect(csv.text).toContain('393750');
    const ok = await ctx.http().post(`/api/sc-periods/${periodId}/approve`).expect(201);
    expect(ok.body).toMatchObject({ status: 'APPROVED', approvedBy: 'admin', pool: '1260000' });
    await ctx.http().patch(`/api/sc-periods/${periodId}/entries`).send({ entries: [{ employeeId: ids['JD-01'], workDays: 29, kpiPct: 100 }] }).expect(409);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'sc.period.approve', entityId: periodId } });
    expect(log.actor).toBe('admin');
  });

  it('tháng chưa chốt sổ hết thì chưa duyệt được', async () => {
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 7);
    const r = await ctx.http().post(`/api/properties/${P}/sc-periods`).send({ month: bd }).expect(201);
    await ctx.http().post(`/api/sc-periods/${r.body.id}/approve`).expect(409);
  });
});
