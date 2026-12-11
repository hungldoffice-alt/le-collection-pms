import { client, login, makeApp } from './helpers';

const day = (n: number) => new Date(Date.now() + 7 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

/** Nghỉ bù (cộng ngày khi đi làm ngày nghỉ, dùng bằng đơn CL) và hồ sơ đào tạo, cảnh báo chứng chỉ sắp hết hạn. */
describe('Nhân sự: nghỉ bù, đào tạo', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let hr: ReturnType<typeof client>;
  let staff: ReturnType<typeof client>;
  const P = 'LE_LODGE';
  let emp: { id: string };

  beforeAll(async () => {
    ctx = await makeApp();
    const a = ctx.http();
    await a.post('/api/users').send({ username: 'ns.dev', fullName: 'Nhân sự', password: 'MatKhau@123', roles: [{ role: 'HR', propertyId: P }] }).expect(201);
    await a.post('/api/users').send({ username: 'nv.dev', fullName: 'Buồng phòng', password: 'MatKhau@123', roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201);
    hr = client(ctx.app, await login(ctx.app, 'ns.dev', 'MatKhau@123'));
    staff = client(ctx.app, await login(ctx.app, 'nv.dev', 'MatKhau@123'));
    emp = (await hr.post(`/api/properties/${P}/employees`).send({ code: 'T-DEV-01', fullName: 'Lê Văn Ba', department: 'HK', position: 'Nhân viên buồng', gradeCode: 'B1', startDate: '2022-01-01' }).expect(201)).body;
  });
  afterAll(async () => ctx.app.close());

  it('cộng nghỉ bù, xin nghỉ bù trong số còn lại, không cộng trùng ngày, thu hồi khi chưa dùng', async () => {
    expect((await ctx.http().get('/api/leave-types').expect(200)).body.some((t: { code: string }) => t.code === 'CL')).toBe(true);
    // chưa có ngày bù: không xin nghỉ bù được
    await hr.post('/api/leave-requests').send({ employeeId: emp.id, typeCode: 'CL', fromDate: day(20), toDate: day(20), reason: 'Nghỉ bù' }).expect(409);
    await hr.post('/api/comp-leave').send({ employeeId: emp.id, workDate: day(3), days: 1, reason: 'Làm ngày nghỉ' }).expect(400); // ngày chưa tới
    await staff.post('/api/comp-leave').send({ employeeId: emp.id, workDate: day(-3), days: 1, reason: 'Làm ngày nghỉ' }).expect(403);
    const c1 = (await hr.post('/api/comp-leave').send({ employeeId: emp.id, workDate: day(-3), days: 1, reason: 'Làm Chủ nhật' }).expect(201)).body;
    await hr.post('/api/comp-leave').send({ employeeId: emp.id, workDate: day(-3), days: 1, reason: 'Trùng' }).expect(409);
    const c2 = (await hr.post('/api/comp-leave').send({ employeeId: emp.id, workDate: day(-2), days: 0.5, reason: 'Làm nửa ngày lễ' }).expect(201)).body;
    let b = (await hr.get(`/api/employees/${emp.id}/comp-leave`).expect(200)).body;
    expect(b.balance).toMatchObject({ earned: 1.5, remaining: 1.5 });
    expect(b.credits).toHaveLength(2);

    // xin 2 ngày: không đủ; xin 1 ngày: được, duyệt
    await hr.post('/api/leave-requests').send({ employeeId: emp.id, typeCode: 'CL', fromDate: day(20), toDate: day(21), reason: 'Nghỉ bù' }).expect(409);
    const r = (await hr.post('/api/leave-requests').send({ employeeId: emp.id, typeCode: 'CL', fromDate: day(20), toDate: day(20), reason: 'Nghỉ bù' }).expect(201)).body;
    await hr.post(`/api/leave-requests/${r.id}/decide`).send({ decision: 'APPROVE' }).expect(201);
    b = (await hr.get(`/api/employees/${emp.id}/comp-leave`).expect(200)).body;
    expect(b.balance).toMatchObject({ earned: 1.5, used: 1, remaining: 0.5 });

    // ngày cộng 1 ngày đã được dùng: thu hồi làm thiếu → chặn; ngày nửa công: thu hồi được? còn lại 0.5 vừa đủ 1 ngày đã dùng
    await hr.post(`/api/comp-leave/${c1.id}/revoke`).expect(409);
    await hr.post(`/api/comp-leave/${c2.id}/revoke`).expect(201);
    b = (await hr.get(`/api/employees/${emp.id}/comp-leave`).expect(200)).body;
    expect(b.balance).toMatchObject({ earned: 1, remaining: 0 });
  });

  it('hồ sơ đào tạo, chứng chỉ sắp hết hạn, học lại thì hết cảnh báo', async () => {
    const base = { employeeId: emp.id, kind: 'CERTIFICATE', title: 'An toàn thực phẩm', provider: 'Sở Y tế', startDate: day(-700), hours: 8, cost: '500000', result: 'PASS', certificateNo: 'ATTP-001', expiresOn: day(30) };
    await staff.post('/api/training').send(base).expect(403);
    await hr.post('/api/training').send({ ...base, expiresOn: day(-800) }).expect(400);
    const t = (await hr.post('/api/training').send(base).expect(201)).body;
    await hr.post('/api/training').send({ employeeId: emp.id, kind: 'INTERNAL', title: 'Quy trình dọn phòng', startDate: day(-5), hours: 4 }).expect(201);
    let l = (await hr.get(`/api/properties/${P}/training`).expect(200)).body;
    expect(l.expiring.map((x: { id: string }) => x.id)).toContain(t.id);
    expect(l.summary.hours).toBeGreaterThanOrEqual(4);
    // học lại, chứng chỉ mới hạn 3 năm: hết cảnh báo
    await hr.post('/api/training').send({ ...base, startDate: day(-1), certificateNo: 'ATTP-002', expiresOn: day(1000) }).expect(201);
    l = (await hr.get(`/api/properties/${P}/training`).expect(200)).body;
    expect(l.expiring.map((x: { id: string }) => x.id)).not.toContain(t.id);
    const mine = (await hr.get(`/api/employees/${emp.id}/training`).expect(200)).body;
    expect(mine).toHaveLength(3);
    await hr.put(`/api/training/${t.id}`).send({ ...base, result: 'ATTENDED' }).expect(200);
    await hr.delete(`/api/training/${t.id}`).expect(200);
    expect((await hr.get(`/api/employees/${emp.id}/training`).expect(200)).body).toHaveLength(2);
  });
});
