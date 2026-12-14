import { client, login, makeApp } from './helpers';

/** 14/12: cơ cấu tổ chức nhân sự: văn phòng điều hành (HQ_*) + 3 cấp tại cơ sở; quyền phần mềm không đổi */
describe('Cơ cấu tổ chức nhân sự', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  let hrLodge: ReturnType<typeof client>;
  const P = 'LE_LODGE';
  const PW = 'MatKhau@123';
  let hq: { id: string; position: string };

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
    await a.post('/api/users').send({ username: 'ns.org.lodge', fullName: 'Nhân sự Lodge', password: PW, roles: [{ role: 'HR', propertyId: P }] }).expect(201);
    hrLodge = client(ctx.app, await login(ctx.app, 'ns.org.lodge', PW));
  });
  afterAll(async () => ctx.app.close());

  it('kiểm tổ hợp khối, cấp, bộ phận; chức danh chuẩn khi bỏ trống', async () => {
    const base = { fullName: 'Người thử', gradeCode: 'B2', startDate: '2031-01-01' };
    await a.post(`/api/properties/${P}/employees`).send({ ...base, code: 'ORG-X1', department: 'FO', orgLevel: 'MANAGER' }).expect(400);
    await a.post(`/api/properties/${P}/employees`).send({ ...base, code: 'ORG-X2', department: 'HQ_FIN' }).expect(400);
    await a.post(`/api/properties/${P}/employees`).send({ ...base, code: 'ORG-X3', department: 'FO', orgUnit: 'HQ' }).expect(400);
    await a.post(`/api/properties/${P}/employees`).send({ ...base, code: 'ORG-X4', department: 'HQ_FIN', orgUnit: 'HQ', orgLevel: 'MANAGER' }).expect(400);

    hq = (await a.post(`/api/properties/${P}/employees`).send({ ...base, code: 'ORG-HQ1', department: 'HQ_FIN', orgUnit: 'HQ', orgLevel: 'HEAD' }).expect(201)).body;
    expect(hq).toMatchObject({ orgUnit: 'HQ', orgLevel: 'HEAD', position: 'Trưởng phòng Tài chính – Kế toán' });
    const gm = (await hrLodge.post(`/api/properties/${P}/employees`).send({ ...base, code: 'ORG-GM1', department: 'MGMT', orgLevel: 'MANAGER' }).expect(201)).body;
    expect(gm.position).toBe('Quản lý cơ sở');
    const head = (await hrLodge.post(`/api/properties/${P}/employees`).send({ ...base, code: 'ORG-FO1', department: 'FO', orgLevel: 'HEAD', position: 'Trưởng lễ tân' }).expect(201)).body;
    expect(head.position).toBe('Trưởng lễ tân');
    // hồ sơ cũ không gửi khối / cấp vẫn tạo được như trước (mặc định cơ sở, nhân viên)
    const old = (await hrLodge.post(`/api/properties/${P}/employees`).send({ ...base, code: 'ORG-HK1', department: 'HK', position: 'Nhân viên buồng' }).expect(201)).body;
    expect(old).toMatchObject({ orgUnit: 'PROPERTY', orgLevel: 'STAFF' });
    // đổi cấp không ghi chức danh thì dùng chức danh chuẩn
    const up = (await hrLodge.patch(`/api/employees/${old.id}`).send({ orgLevel: 'HEAD' }).expect(200)).body;
    expect(up.position).toBe('Phụ trách buồng phòng');
    // chỉ đổi trạng thái thì không kiểm lại bộ phận
    await hrLodge.patch(`/api/employees/${old.id}`).send({ status: 'ON_LEAVE' }).expect(200);
  });

  it('nhân sự cơ sở không thấy, không sửa được văn phòng điều hành', async () => {
    await hrLodge.post(`/api/properties/${P}/employees`).send({ code: 'ORG-HQ2', fullName: 'Không được', gradeCode: 'B2', startDate: '2031-01-01', department: 'HQ_HR', orgUnit: 'HQ' }).expect(403);
    const list = (await hrLodge.get(`/api/properties/${P}/employees`).expect(200)).body as { id: string }[];
    expect(list.some((e) => e.id === hq.id)).toBe(false);
    expect(((await a.get(`/api/properties/${P}/employees`).expect(200)).body as { id: string }[]).some((e) => e.id === hq.id)).toBe(true);
    await hrLodge.get(`/api/employees/${hq.id}/profile`).expect(403);
    await hrLodge.patch(`/api/employees/${hq.id}`).send({ phone: '0900000000' }).expect(403);
    // chuyển một nhân viên cơ sở sang văn phòng điều hành cũng cần quyền toàn chuỗi
    const any = ((await hrLodge.get(`/api/properties/${P}/employees`).expect(200)).body as { id: string; code: string }[]).find((e) => e.code === 'ORG-FO1')!;
    await hrLodge.patch(`/api/employees/${any.id}`).send({ orgUnit: 'HQ', orgLevel: 'STAFF', department: 'HQ_SM' }).expect(403);
  });

  it('sơ đồ tổ chức theo quyền người xem', async () => {
    const all = (await a.get('/api/org-structure').expect(200)).body;
    const fin = all.hq.departments.find((d: { code: string }) => d.code === 'HQ_FIN');
    expect(fin.heads.map((e: { id: string }) => e.id)).toContain(hq.id);
    const lodge = all.properties.find((p: { id: string }) => p.id === P);
    expect(lodge.managers.map((e: { code: string }) => e.code)).toContain('ORG-GM1');
    const fo = lodge.departments.find((d: { code: string }) => d.code === 'FO');
    expect(fo.heads.map((e: { code: string }) => e.code)).toContain('ORG-FO1');
    expect(JSON.stringify(all)).not.toContain('idNumber');

    const mine = (await hrLodge.get('/api/org-structure').expect(200)).body;
    expect(mine.hq).toBeNull();
    expect(mine.properties.map((p: { id: string }) => p.id)).toEqual([P]);
  });

  it('văn phòng điều hành không vào kỳ chia phí phục vụ', async () => {
    const period = (await a.post(`/api/properties/${P}/sc-periods`).send({ month: '2031-03' }).expect(201)).body;
    const p = (await a.get(`/api/sc-periods/${period.id}`).expect(200)).body;
    const ids = p.entries.map((e: { employeeId: string }) => e.employeeId);
    expect(ids).not.toContain(hq.id);
    expect(ids.length).toBeGreaterThan(0);
  });
});
