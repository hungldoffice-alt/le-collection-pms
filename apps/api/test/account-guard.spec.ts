import { client, login, makeApp } from './helpers';

type Ctx = Awaited<ReturnType<typeof makeApp>>;
type Http = ReturnType<typeof client>;

/**
 * QĐ-01 (chủ dự án duyệt 26/12/2026, phương án B): người giữ SYS.USER mà không phải quản trị toàn hệ thống chỉ tạo và quản lý
 * nhân viên thông thường ở cơ sở mình; không cấp, không đụng quyền đặc quyền hay phạm vi toàn chuỗi.
 */
describe('Quản lý tài khoản không leo thang quyền', () => {
  let ctx: Ctx;
  let admin: Http;
  let itm: Http;
  let itmId: string;
  let pos: Record<string, string>;
  const P = 'LE_GARDEN';
  const OTHER = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  const NEW_PW = 'DoiMatKhau@999';

  const mk = async (username: string, body: Record<string, unknown>) => {
    const r = await admin.post('/api/users').send({ username, fullName: username, password: PW, ...body });
    if (r.status !== 201) throw new Error(`Không dựng được ${username}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body.id as string;
  };
  const byPos = (code: string, propertyId: string | null = P) => ({ positions: [{ positionId: pos[code], propertyId }] });
  const tryCreate = (username: string, body: Record<string, unknown>) => itm.post('/api/users').send({ username, fullName: username, password: PW, ...body });
  const snapshot = async () => JSON.stringify({
    roles: await ctx.prisma.userRole.findMany({ orderBy: { id: 'asc' } }),
    positions: await ctx.prisma.userPosition.findMany({ orderBy: { id: 'asc' } }),
    defs: await ctx.prisma.position.findMany({ orderBy: { id: 'asc' } }),
  });

  /** Mọi cách đụng tới một tài khoản đều phải bị từ chối */
  const untouchable = async (id: string, username: string) => {
    await itm.patch(`/api/users/${id}`).send({ password: NEW_PW }).expect(403);
    await itm.patch(`/api/users/${id}`).send({ isActive: false }).expect(403);
    await itm.patch(`/api/users/${id}`).send({ roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(403);
    await itm.put(`/api/users/${id}/positions`).send(byPos('GSA')).expect(403);
    await itm.put(`/api/users/${id}/employee`).send({ employeeId: null }).expect(403);
    await itm.post(`/api/users/${id}/lock`).send({ reason: 'Thử khoá tài khoản' }).expect(403);
    await itm.post(`/api/users/${id}/unlock`).expect(403);
    await login(ctx.app, username, PW); // mật khẩu cũ vẫn dùng được
  };

  beforeAll(async () => {
    ctx = await makeApp();
    admin = ctx.http();
    pos = Object.fromEntries(((await admin.get('/api/positions').expect(200)).body as { id: string; code: string }[]).map((p) => [p.code, p.id]));
    itmId = await mk('ag.itm', byPos('ITM'));
    itm = client(ctx.app, await login(ctx.app, 'ag.itm', PW));
  });
  afterAll(async () => ctx.app.close());

  it('vẫn tạo được mọi chức danh thông thường tại cơ sở mình', async () => {
    for (const code of ['GSA', 'FO-SUP', 'NIGHT-AUDIT', 'LT-DN', 'RA', 'HK-SUP', 'WAITER', 'FB-CASHIER', 'SPA-RECEP', 'THERAPIST', 'STORE', 'SALES-EXEC', 'RSVN']) {
      const r = await tryCreate(`ag.ok.${code.toLowerCase()}`, byPos(code));
      expect({ code, status: r.status }).toEqual({ code, status: 201 });
    }
    await tryCreate('ag.ok.role', { roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
  });

  it('không cấp được chức danh, vai trò đặc quyền; câu báo nói rõ nhóm và không lộ mã quyền', async () => {
    const before = await ctx.prisma.user.count();
    for (const code of ['GM', 'QL-CS', 'FOM', 'EHK', 'SPA-MGR', 'KTT', 'GC', 'HR-OFFICER', 'ITM', 'LEGAL', 'DOS']) {
      const r = await tryCreate('ag.no', byPos(code));
      expect({ code, status: r.status }).toEqual({ code, status: 403 });
      expect(r.body.message).toContain('nhờ quản trị toàn hệ thống');
      expect(r.body.message).not.toMatch(/[A-Z]{2,}\.[A-Z]/);
    }
    for (const role of ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'HR', 'EXTERNAL_AUDITOR']) await tryCreate('ag.no', { roles: [{ role, propertyId: P }] }).expect(403);
    // một dòng hợp lệ không che được dòng đặc quyền
    await tryCreate('ag.no', { positions: [...byPos('GSA').positions, ...byPos('KTT').positions] }).expect(403);
    expect(await ctx.prisma.user.count()).toBe(before);
  });

  it('nhìn theo quyền thật của chức danh, không theo tên hay vai trò', async () => {
    const p = (await admin.post('/api/positions').send({ code: 'AG-HIDE', name: 'Lễ tân ca tối', department: 'Thử', roles: ['FRONT_OFFICE'], perms: ['FO.RES.NEW', 'PAY.APPROVE'] }).expect(201)).body;
    const r = await tryCreate('ag.hide', { positions: [{ positionId: p.id, propertyId: P }] }).expect(403);
    expect(r.body.message).toContain('Nhân sự, tiền lương');
  });

  it('không gán phạm vi toàn chuỗi, không tạo tài khoản ở cơ sở khác', async () => {
    expect((await tryCreate('ag.chain', byPos('GSA', null)).expect(403)).body.message).toContain('toàn chuỗi');
    expect((await tryCreate('ag.other', byPos('GSA', OTHER)).expect(403)).body.message).toContain('không quản lý');
    // cơ sở thứ hai trong cùng yêu cầu
    await tryCreate('ag.other', { positions: [...byPos('GSA').positions, ...byPos('GSA', OTHER).positions] }).expect(403);
  });

  it('không đụng được tài khoản đặc quyền: vai trò trực tiếp, chức danh, quản trị qua chức danh, quyền thay', async () => {
    await untouchable(await mk('ag.fc', byPos('FC', null)), 'ag.fc');
    await untouchable(await mk('ag.acc', { roles: [{ role: 'ACCOUNTANT', propertyId: P }] }), 'ag.acc');
    await untouchable(await mk('ag.fom', byPos('FOM')), 'ag.fom');
    const np = (await admin.post('/api/positions').send({ code: 'AG-ADM', name: 'Quản trị (thử)', department: 'IT', roles: ['ADMIN'], perms: [] }).expect(201)).body;
    const posAdmin = await mk('ag.posadmin', { positions: [{ positionId: np.id, propertyId: null }] });
    await untouchable(posAdmin, 'ag.posadmin');
    await itm.get(`/api/users/${posAdmin}/sessions`).expect(403);
    const acting = await mk('ag.acting', byPos('GSA'));
    await ctx.prisma.actingDelegation.create({ data: { propertyId: P, positionId: pos.KTT, delegateUserId: acting, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 3_600_000), reason: 'Thay kế toán trưởng', createdBy: 'test' } });
    await untouchable(acting, 'ag.acting');
  });

  it('không đụng được tài khoản ở cơ sở khác, tài khoản làm hai cơ sở, tài khoản toàn chuỗi', async () => {
    await untouchable(await mk('ag.bou', byPos('GSA', OTHER)), 'ag.bou');
    await untouchable(await mk('ag.two', { positions: [...byPos('GSA').positions, ...byPos('RA', OTHER).positions] }), 'ag.two');
    await untouchable(await mk('ag.view', byPos('BOD-VIEW', null)), 'ag.view');
  });

  it('nhân viên thông thường tại cơ sở mình: đặt lại mật khẩu, đổi chức danh, khoá, mở khoá, có nhật ký', async () => {
    const id = await mk('ag.gsa', byPos('GSA'));
    await itm.patch(`/api/users/${id}`).send({ password: NEW_PW }).expect(200);
    await login(ctx.app, 'ag.gsa', NEW_PW);
    await itm.put(`/api/users/${id}/positions`).send(byPos('FO-SUP')).expect(200);
    await itm.put(`/api/users/${id}/positions`).send(byPos('KTT')).expect(403);
    await itm.put(`/api/users/${id}/positions`).send(byPos('FO-SUP', null)).expect(403);
    await itm.patch(`/api/users/${id}`).send({ roles: [{ role: 'MANAGER', propertyId: P }] }).expect(403);
    await itm.post(`/api/users/${id}/lock`).send({ reason: 'Nghỉ phép dài ngày' }).expect(201);
    await itm.post(`/api/users/${id}/unlock`).expect(201);
    const logs = await ctx.prisma.auditLog.findMany({ where: { entity: 'user', entityId: id, actor: 'ag.itm' } });
    expect(logs.map((l) => l.action).sort()).toEqual(['user.lock', 'user.positions', 'user.unlock', 'user.update']);
  });

  it('chức danh dùng chung: chỉ quản trị toàn hệ thống thêm, sửa, nạp mẫu', async () => {
    await itm.post('/api/positions').send({ code: 'AG-NEW', name: 'Chức danh mới', department: 'Thử', roles: ['FRONT_OFFICE'], perms: [] }).expect(403);
    await itm.patch(`/api/positions/${pos.GSA}`).send({ perms: ['PAY.APPROVE'] }).expect(403);
    await itm.post('/api/positions/load-templates').expect(403);
    await admin.patch(`/api/positions/${pos.CONCIERGE}`).send({ note: 'Quản trị vẫn sửa được' }).expect(200);
  });

  it('chính mình: sửa được họ tên, không tự đặt lại mật khẩu hay đổi chức danh', async () => {
    await itm.patch(`/api/users/${itmId}`).send({ fullName: 'Trưởng CNTT Garden' }).expect(200);
    await itm.patch(`/api/users/${itmId}`).send({ password: NEW_PW }).expect(403);
    expect((await itm.put(`/api/users/${itmId}/positions`).send(byPos('GSA')).expect(403)).body.message).toContain('chính mình');
  });

  it('danh sách cho biết tài khoản nào không sửa được; chỉ chọn được nhân viên cơ sở mình', async () => {
    const list = (await itm.get('/api/users').expect(200)).body as { username: string; lockedFor: string | null }[];
    const why = Object.fromEntries(list.map((x) => [x.username, x.lockedFor]));
    expect(why['ag.gsa']).toBeNull();
    expect(why['ag.fc']).toContain('nhóm Quản lý cơ sở và Kế toán, tài chính');
    expect(why['ag.bou']).toContain('không quản lý');
    expect(why['ag.view']).toContain('toàn chuỗi');
    expect(((await admin.get('/api/users').expect(200)).body as { lockedFor: string | null }[]).every((x) => x.lockedFor === null)).toBe(true);
    const emps = (await itm.get('/api/users/linkable-employees').expect(200)).body as { propertyId: string }[];
    expect(emps.every((e) => e.propertyId === P)).toBe(true);
    const e = (await admin.post(`/api/properties/${OTHER}/employees`).send({ code: 'T-AG-01', fullName: 'Nhân viên Boutique', department: 'HK', gradeCode: 'B1', startDate: '2025-01-01' }).expect(201)).body;
    const gsa = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'ag.gsa' } });
    await itm.put(`/api/users/${gsa.id}/employee`).send({ employeeId: e.id }).expect(403);
  });

  it('quyền quản lý tài khoản đến từ chức danh tự đặt cũng bị giới hạn như nhau; quản trị của một cơ sở cũng vậy', async () => {
    const p = (await admin.post('/api/positions').send({ code: 'AG-ACC', name: 'Trợ lý tài khoản', department: 'Thử', roles: ['FRONT_OFFICE'], perms: ['SYS.USER'] }).expect(201)).body;
    await mk('ag.helper', { positions: [{ positionId: p.id, propertyId: P }] });
    await mk('ag.siteadmin', { roles: [{ role: 'ADMIN', propertyId: P }] });
    const fc = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'ag.fc' } });
    for (const who of ['ag.helper', 'ag.siteadmin']) {
      const c = client(ctx.app, await login(ctx.app, who, PW));
      await c.post('/api/users').send({ username: `${who}.gsa`, fullName: 'Lễ tân', password: PW, ...byPos('GSA') }).expect(201);
      await c.post('/api/users').send({ username: `${who}.ktt`, fullName: 'Kế toán', password: PW, ...byPos('KTT') }).expect(403);
      await c.patch(`/api/users/${fc.id}`).send({ password: NEW_PW }).expect(403);
      await c.post(`/api/users/${fc.id}/mfa/reset`).send({ reason: 'Thử gỡ xác thực hai lớp' }).expect(403);
    }
  });

  it('quản trị toàn hệ thống làm được mọi việc như cũ', async () => {
    const id = await mk('ag.acc2', { roles: [{ role: 'ACCOUNTANT', propertyId: null }] });
    await admin.patch(`/api/users/${id}`).send({ password: NEW_PW }).expect(200);
    await admin.put(`/api/users/${id}/positions`).send(byPos('KTT', null)).expect(200);
    await admin.post(`/api/users/${id}/lock`).send({ reason: 'Rà soát tài khoản' }).expect(201);
    await admin.post(`/api/users/${id}/unlock`).expect(201);
  });

  it('yêu cầu bị từ chối không đổi quyền của ai', async () => {
    const before = await snapshot();
    const fc = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'ag.fc' } });
    await untouchable(fc.id, 'ag.fc');
    await itm.get('/api/users').expect(200);
    expect(await snapshot()).toBe(before);
  });
});
