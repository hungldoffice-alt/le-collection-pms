import { WorkforceService, evaluate } from '../src/hr/workforce.service';
import { client, login, makeApp } from './helpers';

/** Nhân sự: hồ sơ (nhạy cảm), hợp đồng, ca, lịch phân ca, chấm công, nghỉ phép có duyệt, bảng công và khoá kỳ. */
describe('Nhân sự: ca, chấm công, nghỉ phép', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  const P = 'LE_LODGE';
  let emp: { id: string };
  let emp2: { id: string };
  let shifts: { id: string; code: string }[];
  let staffUser: { id: string };
  let staff: ReturnType<typeof client>;
  let hr: ReturnType<typeof client>;

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
    staffUser = (await a.post('/api/users').send({ username: 'nv.hr1', fullName: 'Nhân viên một', password: 'MatKhau@123', roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201)).body;
    await a.post('/api/users').send({ username: 'ns.lodge', fullName: 'Nhân sự Lodge', password: 'MatKhau@123', roles: [{ role: 'HR', propertyId: P }] }).expect(201);
    staff = client(ctx.app, await login(ctx.app, 'nv.hr1', 'MatKhau@123'));
    hr = client(ctx.app, await login(ctx.app, 'ns.lodge', 'MatKhau@123'));
    emp = (await hr.post(`/api/properties/${P}/employees`).send({ code: 'T-HR-01', fullName: 'Nguyễn Văn Một', department: 'HK', position: 'Nhân viên buồng', gradeCode: 'B1', startDate: '2030-03-10', userId: staffUser.id }).expect(201)).body;
    emp2 = (await hr.post(`/api/properties/${P}/employees`).send({ code: 'T-HR-02', fullName: 'Trần Thị Hai', department: 'HK', position: 'Giám sát', gradeCode: 'B4', startDate: '2020-01-01' }).expect(201)).body;
    shifts = (await hr.get(`/api/properties/${P}/work-shifts`).expect(200)).body;
  });
  afterAll(async () => ctx.app.close());

  it('tính công theo ca, kể cả ca qua đêm', () => {
    const s = { startTime: '06:00', endTime: '14:00', breakMinutes: 30, workDays: 1 as never };
    const t = (h: string, d = '2032-01-05') => new Date(`${d}T${h}:00+07:00`);
    expect(evaluate(s, '2032-01-05', t('06:10'), t('14:00'))).toMatchObject({ lateMinutes: 10, earlyMinutes: 0, workedMinutes: 440 });
    expect(Number(evaluate(s, '2032-01-05', t('06:10'), t('14:00')).workDays)).toBe(1);
    expect(Number(evaluate(s, '2032-01-05', t('06:00'), t('11:00')).workDays)).toBe(0.5);
    expect(Number(evaluate(s, '2032-01-05', t('06:00'), t('08:00')).workDays)).toBe(0);
    const night = { startTime: '22:00', endTime: '06:00', breakMinutes: 30, workDays: 1 as never };
    const r = evaluate(night, '2032-01-05', t('22:00'), t('05:50', '2032-01-06'));
    expect(r).toMatchObject({ earlyMinutes: 10, workedMinutes: 440 });
    expect(Number(r.workDays)).toBe(1);
  });

  it('hồ sơ cá nhân là dữ liệu nhạy cảm; hợp đồng mới tự kết thúc hợp đồng cũ', async () => {
    await hr.patch(`/api/employees/${emp.id}/profile`).send({ gender: 'M', birthDate: '1995-05-05', idNumber: '079095000001', taxCode: '0790950000', dependents: 1, bankAccount: '0123456789' }).expect(200);
    const list = (await hr.get(`/api/properties/${P}/employees`).expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === emp.id).idNumber).toBeUndefined();
    const prof = (await hr.get(`/api/employees/${emp.id}/profile`).expect(200)).body;
    expect(prof).toMatchObject({ idNumber: '079095000001', dependents: 1 });
    await staff.get(`/api/employees/${emp.id}/profile`).expect(403);
    // Kế toán (không có HR.EMPLOYEE.PII) chỉ thấy 4 số cuối, địa chỉ ẩn; nhân sự mở hồ sơ thì ghi nhật ký nhạy cảm
    await a.post('/api/users').send({ username: 'kt.hr-pii', fullName: 'Kế toán Lodge', password: 'MatKhau@123', roles: [{ role: 'ACCOUNTANT', propertyId: P }] }).expect(201);
    const kt = client(ctx.app, await login(ctx.app, 'kt.hr-pii', 'MatKhau@123'));
    const masked = (await kt.get(`/api/employees/${emp.id}/profile`).expect(200)).body;
    expect(masked).toMatchObject({ piiMasked: true, idNumber: '••••••••0001', taxCode: '••••••0000', bankAccount: '••••••6789', address: null, dependents: 1 });
    expect(prof.piiMasked).toBe(false);
    const logs = await ctx.prisma.auditLog.findMany({ where: { action: 'hr.employee.pii_view', entityId: emp.id } });
    expect(logs.length).toBeGreaterThan(0);

    await hr.post(`/api/employees/${emp.id}/contracts`).send({ contractNo: 'T-HD-01', type: 'PROBATION', startDate: '2030-03-10', endDate: '2030-05-09', baseSalary: '6000000', insuranceSalary: '6000000' }).expect(201);
    await hr.post(`/api/employees/${emp.id}/contracts`).send({ contractNo: 'T-HD-02', type: 'FIXED_TERM', startDate: '2030-05-10', baseSalary: '7000000', insuranceSalary: '6000000' }).expect(400);
    await hr.post(`/api/employees/${emp.id}/contracts`).send({ contractNo: 'T-HD-02', type: 'INDEFINITE', startDate: '2030-05-10', baseSalary: '7000000', insuranceSalary: '6500000', allowances: [{ code: 'LUNCH', name: 'Ăn trưa', amount: '730000', taxable: false }] }).expect(201);
    const cs = (await hr.get(`/api/employees/${emp.id}/profile`).expect(200)).body.contracts;
    expect(cs.map((c: { contractNo: string; status: string; endDate: string | null }) => [c.contractNo, c.status, c.endDate?.slice(0, 10) ?? null])).toEqual([
      ['T-HD-02', 'ACTIVE', null],
      ['T-HD-01', 'ENDED', '2030-05-09'],
    ]);
  });

  it('xếp lịch, chép tuần, tự chấm công vào/ra, nhập tay; khoá bảng công chặn sửa', async () => {
    const S = shifts.find((s) => s.code === 'S')!;
    const cells = ['2032-01-05', '2032-01-06', '2032-01-07', '2032-01-08', '2032-01-09'].map((date) => ({ employeeId: emp.id, date, kind: 'SHIFT', shiftId: S.id }));
    await hr.put(`/api/properties/${P}/roster`).send({ cells: [...cells, { employeeId: emp.id, date: '2032-01-10', kind: 'OFF' }, { employeeId: emp.id, date: '2032-01-11', kind: 'OFF' }] }).expect(200);
    await hr.put(`/api/properties/${P}/roster`).send({ cells: [{ employeeId: emp.id, date: '2032-01-12', kind: 'OFF', shiftId: S.id }] }).expect(400);
    await staff.put(`/api/properties/${P}/roster`).send({ cells }).expect(403);
    expect((await hr.post(`/api/properties/${P}/roster/copy-week`).send({ fromWeekStart: '2032-01-05', toWeekStart: '2032-01-12' }).expect(201)).body.saved).toBe(7);
    const ro = (await hr.get(`/api/properties/${P}/roster?from=2032-01-12&to=2032-01-18`).expect(200)).body;
    expect(ro.cells.filter((c: { employeeId: string }) => c.employeeId === emp.id)).toHaveLength(7);

    const wf = ctx.app.get(WorkforceService);
    const u = { id: staffUser.id, username: 'nv.hr1', fullName: '', roles: [{ role: 'HOUSEKEEPING' as never, propertyId: P }] };
    expect(await wf.clock(u, 'IN', new Date('2032-01-05T06:07:00+07:00'))).toMatchObject({ date: '2032-01-05', time: '06:07', lateMinutes: 7, shift: 'S' });
    await expect(wf.clock(u, 'IN', new Date('2032-01-05T06:09:00+07:00'))).rejects.toThrow('Đã chấm vào');
    expect(await wf.clock(u, 'OUT', new Date('2032-01-05T14:02:00+07:00'))).toMatchObject({ date: '2032-01-05', workedMinutes: 443 });
    await expect(wf.clock(u, 'OUT', new Date('2032-01-05T14:05:00+07:00'))).rejects.toThrow('Chưa chấm vào');
    // tài khoản không gắn hồ sơ
    await a.post('/api/me/clock').send({ action: 'IN' }).expect(403);

    // nhập tay ngày 6 (về sớm 3 tiếng = nửa công), ngày 7 vắng, ngày 8 có tăng ca
    await hr.put(`/api/properties/${P}/attendance`).send({ employeeId: emp.id, date: '2032-01-06', status: 'PRESENT', checkIn: '06:00', checkOut: '11:00' }).expect(200);
    await hr.put(`/api/properties/${P}/attendance`).send({ employeeId: emp.id, date: '2032-01-07', status: 'ABSENT', note: 'Không báo' }).expect(200);
    const ot = (await hr.put(`/api/properties/${P}/attendance`).send({ employeeId: emp.id, date: '2032-01-08', status: 'PRESENT', checkIn: '05:55', checkOut: '16:00', otMinutes: 120 }).expect(200)).body;
    // Phase 29: nhân sự nhập tăng ca thành đề nghị; quản lý duyệt mới vào bảng công
    expect(ot).toMatchObject({ otMinutes: 0, otRequestedMinutes: 120 });
    await a.post(`/api/attendance/${ot.id}/decide-ot`).send({ otMinutes: 120, nightMinutes: 0 }).expect(200);
    await hr.put(`/api/properties/${P}/attendance`).send({ employeeId: emp.id, date: '2032-01-09', status: 'PRESENT' }).expect(400);
    const day = (await hr.get(`/api/properties/${P}/attendance?date=2032-01-06`).expect(200)).body;
    const row = day.rows.find((r: { employee: { id: string } }) => r.employee.id === emp.id);
    expect(row.roster.shift.code).toBe('S');
    expect(row.attendance).toMatchObject({ checkIn: '06:00', checkOut: '11:00', earlyMinutes: 180, workDays: '0.5' });

    const ts = (await hr.get(`/api/properties/${P}/timesheet?month=2032-01`).expect(200)).body;
    expect(ts.rows.find((r: { employee: { id: string } }) => r.employee.id === emp.id)).toMatchObject({ workDays: 2.5, presentDays: 3, absentDays: 1, lateCount: 1, otHours: 2 });
    await staff.post(`/api/properties/${P}/timesheet/lock`).send({ month: '2032-01' }).expect(403);
    await hr.post(`/api/properties/${P}/timesheet/lock`).send({ month: '2032-01' }).expect(201);
    await hr.put(`/api/properties/${P}/attendance`).send({ employeeId: emp.id, date: '2032-01-09', status: 'ABSENT' }).expect(409);
    await hr.post(`/api/properties/${P}/timesheet/unlock`).send({ month: '2032-01' }).expect(403);
    await a.post(`/api/properties/${P}/timesheet/unlock`).send({ month: '2032-01' }).expect(201);
  });

  it('xin nghỉ: trừ ngày nghỉ tuần, không tự duyệt, phép năm theo thâm niên và tháng vào làm, huỷ đơn đã duyệt', async () => {
    const types = (await staff.get('/api/leave-types').expect(200)).body;
    expect(types.map((t: { code: string }) => t.code)).toEqual(expect.arrayContaining(['AL', 'SL', 'UL']));
    // vào làm 10/03/2030: năm 2030 được 12 × 10/12 = 10 ngày; năm 2032 đủ 12
    expect((await hr.get(`/api/employees/${emp.id}/leave-balance?year=2030`).expect(200)).body).toMatchObject({ entitled: 10 });
    // vào 2020: năm 2032 thâm niên 12 năm → 12 + 2
    expect((await hr.get(`/api/employees/${emp2.id}/leave-balance?year=2032`).expect(200)).body).toMatchObject({ entitled: 14 });

    // 14–18/01 có 2 ngày OFF (17, 18 theo lịch chép) → 3 ngày
    const r = (await staff.post('/api/me/leave-requests').send({ typeCode: 'AL', fromDate: '2032-01-14', toDate: '2032-01-18', reason: 'Về quê' }).expect(201)).body;
    expect(r.days).toBe('3');
    await staff.post('/api/me/leave-requests').send({ typeCode: 'UL', fromDate: '2032-01-16', toDate: '2032-01-16', reason: 'Trùng' }).expect(409);
    await staff.post('/api/me/leave-requests').send({ typeCode: 'AL', fromDate: '2032-02-01', toDate: '2032-02-20', reason: 'Quá phép' }).expect(409);
    await staff.post(`/api/leave-requests/${r.id}/decide`).send({ decision: 'APPROVE' }).expect(403);

    // người duyệt là chính nhân viên (tài khoản quản lý gắn hồ sơ) → chặn
    const mgr = (await a.post('/api/users').send({ username: 'ql.hr', fullName: 'Quản lý', password: 'MatKhau@123', roles: [{ role: 'MANAGER', propertyId: P }] }).expect(201)).body;
    await a.patch(`/api/employees/${emp2.id}`).send({}).expect(200);
    await ctx.prisma.employee.update({ where: { id: emp2.id }, data: { userId: mgr.id } });
    const m = client(ctx.app, await login(ctx.app, 'ql.hr', 'MatKhau@123'));
    const own = (await m.post('/api/leave-requests').send({ employeeId: emp2.id, typeCode: 'PL', fromDate: '2032-01-20', toDate: '2032-01-20', halfDay: true, reason: 'Việc riêng' }).expect(201)).body;
    expect(own.days).toBe('0.5');
    await m.post(`/api/leave-requests/${own.id}/decide`).send({ decision: 'APPROVE' }).expect(403);

    await hr.post(`/api/leave-requests/${r.id}/decide`).send({ decision: 'APPROVE', note: 'Đồng ý' }).expect(201);
    const att = await ctx.prisma.attendance.findMany({ where: { employeeId: emp.id, status: 'LEAVE' }, orderBy: { date: 'asc' } });
    expect(att.map((x) => x.date.toISOString().slice(0, 10))).toEqual(['2032-01-14', '2032-01-15', '2032-01-16']);
    expect((await hr.get(`/api/employees/${emp.id}/leave-balance?year=2032`).expect(200)).body).toMatchObject({ entitled: 12, used: 3, remaining: 9 });
    // chấm công tay ngày nghỉ đã duyệt bị chặn
    await hr.put(`/api/properties/${P}/attendance`).send({ employeeId: emp.id, date: '2032-01-15', status: 'ABSENT' }).expect(409);
    // còn đơn chưa duyệt trong tháng → không khoá được
    await hr.post(`/api/properties/${P}/timesheet/lock`).send({ month: '2032-01' }).expect(409);
    await hr.post(`/api/leave-requests/${own.id}/decide`).send({ decision: 'REJECT' }).expect(201);
    const ts = (await hr.get(`/api/properties/${P}/timesheet?month=2032-01`).expect(200)).body;
    expect(ts.rows.find((x: { employee: { id: string } }) => x.employee.id === emp.id)).toMatchObject({ paidLeave: 3, unpaidLeave: 0 });

    // nhân viên không huỷ được đơn đã duyệt; nhân sự huỷ thì bảng công bỏ ngày nghỉ
    await staff.post(`/api/leave-requests/${r.id}/cancel`).expect(403);
    await hr.post(`/api/leave-requests/${r.id}/cancel`).expect(201);
    expect(await ctx.prisma.attendance.count({ where: { employeeId: emp.id, status: 'LEAVE' } })).toBe(0);
    const me = (await staff.get('/api/me/work').expect(200)).body;
    expect(me.employee.code).toBe('T-HR-01');
    expect(me.leaves[0]).toMatchObject({ status: 'CANCELLED' });
  });
});
