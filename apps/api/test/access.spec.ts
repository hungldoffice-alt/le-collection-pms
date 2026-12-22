import { client, login, makeApp, room, window } from './helpers';

/** Chức danh và quyền chi tiết (theo quy định phân quyền Smile): cấp theo cơ sở, kiêm nhiệm, thao tác nhạy cảm, khoá tài khoản. */
describe('Phân quyền theo chức danh', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  let pos: Record<string, string>;
  const P = 'LE_GARDEN';

  const mkUser = async (username: string, positions: { code: string; propertyId?: string | null }[]) => {
    const u = (await a.post('/api/users').send({ username, fullName: username, password: 'MatKhau@123', positions: positions.map((p) => ({ positionId: pos[p.code], propertyId: p.propertyId === undefined ? P : p.propertyId })) }).expect(201)).body;
    return { id: u.id as string, c: client(ctx.app, await login(ctx.app, username, 'MatKhau@123')) };
  };

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
    const list = (await a.get('/api/positions').expect(200)).body as { id: string; code: string }[];
    pos = Object.fromEntries(list.map((p) => [p.code, p.id]));
  });
  afterAll(async () => ctx.app.close());

  it('nạp sẵn chức danh mẫu; danh mục quyền theo phân hệ', async () => {
    expect(Object.keys(pos)).toEqual(expect.arrayContaining(['GM', 'FOM', 'GSA', 'FC', 'GA', 'STORE', 'ITM', 'WAITER']));
    const cat = (await a.get('/api/permissions').expect(200)).body;
    expect(cat.modules.map((m: { key: string }) => m.key)).toEqual(['FO', 'CH', 'HK', 'SM', 'POS', 'BO', 'HR', 'SYS']);
    expect(cat.permissions.length).toBeGreaterThan(60);
  });

  it('quyền của tôi: chức danh theo cơ sở và mã quyền hiệu lực, không lộ dữ liệu khác', async () => {
    const u = await mkUser('pq.toi', [{ code: 'GSA' }, { code: 'RA', propertyId: 'LE_BOUTIQUE' }]);
    const me = (await u.c.get('/api/auth/me/access').expect(200)).body;
    expect(me.username).toBe('pq.toi');
    expect(me.positions.map((p: { code: string; propertyId: string }) => `${p.code}@${p.propertyId}`).sort()).toEqual(['GSA@LE_GARDEN', 'RA@LE_BOUTIQUE']);
    expect(me.perms.find((p: { propertyId: string }) => p.propertyId === P).codes).toContain('FO.RES.NEW');
    expect(Object.keys(me).sort()).toEqual(['fullName', 'perms', 'positions', 'roles', 'username']);
    await ctx.anon().get('/api/auth/me/access').expect(401);
  });

  it('lễ tân tạo được đặt phòng nhưng không huỷ, không đổi giá; trưởng lễ tân thì được; chỉ trong cơ sở được cấp', async () => {
    const gsa = await mkUser('pq.gsa', [{ code: 'GSA' }]);
    const fom = await mkUser('pq.fom', [{ code: 'FOM' }]);
    const r = await room(ctx.prisma, P, 'G02');
    const res = (await gsa.c.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách phân quyền' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201)).body;
    const cancel = await gsa.c.post(`/api/reservations/${res.id}/cancel`).send({ reason: 'Khách đổi lịch' }).expect(403);
    expect(cancel.body.message).toContain('Huỷ đặt phòng');
    await gsa.c.post(`/api/reservations/${res.id}/rate`).send({ reservationRoomId: res.rooms[0].id, ratePerNight: '100000' , reason: 'Khách quen, giám đốc duyệt' }).expect(403);
    // cơ sở khác: không có vai trò
    const b = await room(ctx.prisma, 'LE_BOUTIQUE', '302');
    await gsa.c.post('/api/reservations').send({ propertyId: 'LE_BOUTIQUE', guest: { fullName: 'Khách khác' }, ...window(1), rooms: [{ roomId: b.id }] }).expect(403);
    await fom.c.post(`/api/reservations/${res.id}/cancel`).send({ reason: 'Khách đổi lịch' }).expect(201);
    // quyền hiệu lực
    const acc = (await a.get(`/api/users/${gsa.id}/access`).expect(200)).body as { propertyId: string; roles: string[]; perms: string[] }[];
    expect(acc.find((x) => x.propertyId === P)!.perms).toContain('FO.CHECKIN');
    expect(acc.find((x) => x.propertyId === P)!.perms).not.toContain('FO.RES.CANCEL');
    expect(acc.find((x) => x.propertyId === 'LE_BOUTIQUE')!.roles).toEqual([]);
  });

  it('kiêm nhiệm cộng quyền; chức danh sửa được; tài khoản cũ theo vai trò giữ nguyên quyền', async () => {
    const both = await mkUser('pq.kiem', [{ code: 'GSA' }, { code: 'SALES-ONLINE' }]);
    const me = (await both.c.get('/api/auth/me').expect(200)).body;
    expect(me.roles.map((r: { role: string }) => r.role).sort()).toEqual(['FRONT_OFFICE', 'SALES']);
    const r = await room(ctx.prisma, P, 'G03');
    const res = (await both.c.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách kiêm nhiệm' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201)).body;
    await both.c.post(`/api/reservations/${res.id}/cancel`).send({ reason: 'Kiểm tra kiêm nhiệm' }).expect(201); // quyền huỷ từ Kinh doanh online

    // tài khoản theo vai trò trực tiếp: lễ tân vẫn huỷ được như trước
    await a.post('/api/users').send({ username: 'pq.role', fullName: 'Vai trò cũ', password: 'MatKhau@123', roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    const old = client(ctx.app, await login(ctx.app, 'pq.role', 'MatKhau@123'));
    const res2 = (await old.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách cũ' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201)).body;
    await old.post(`/api/reservations/${res2.id}/cancel`).send({ reason: 'Vai trò cũ' }).expect(201);
    await a.post('/api/users').send({ username: 'pq.none', fullName: 'Không quyền', password: 'MatKhau@123' }).expect(400);
    await a.patch(`/api/positions/${pos.GSA}`).send({ perms: ['NOT.A.PERM'] }).expect(400);
  });

  it('kế toán trưởng mở lại kỳ được, kế toán tổng hợp thì không', async () => {
    const fc = await mkUser('pq.fc', [{ code: 'FC', propertyId: null }]);
    const ga = await mkUser('pq.ga', [{ code: 'GA', propertyId: null }]);
    const month = '2031-07';
    await ctx.prisma.accountingPeriod.upsert({ where: { month }, create: { month, status: 'CLOSED', closedAt: new Date(), closedBy: 'test' }, update: { status: 'CLOSED' } });
    const g = await ga.c.post(`/api/accounting/periods/${month}/reopen`).send({ reason: 'Điều chỉnh số liệu' }).expect(403);
    expect(g.body.message).toContain('Mở lại kỳ');
    await fc.c.post(`/api/accounting/periods/${month}/reopen`).send({ reason: 'Điều chỉnh số liệu' }).expect(200);
  });

  it('trưởng CNTT tạo tài khoản, gán chức danh, khoá / mở; không cấp được quyền quản trị', async () => {
    const it = await mkUser('pq.itm', [{ code: 'ITM', propertyId: null }]);
    const u = (await it.c.post('/api/users').send({ username: 'pq.new', fullName: 'Nhân viên mới', password: 'MatKhau@123', positions: [{ positionId: pos.RA, propertyId: P }] }).expect(201)).body;
    await it.c.post('/api/users').send({ username: 'pq.adm', fullName: 'Leo quyền', password: 'MatKhau@123', roles: [{ role: 'ADMIN', propertyId: null }] }).expect(403);
    const admin = (await a.get('/api/users').expect(200)).body.find((x: { username: string }) => x.username === 'admin');
    await it.c.post(`/api/users/${admin.id}/lock`).send({ reason: 'thử' }).expect(403);
    // kiểm toán 14/12/2026: không tự cấp thêm vai trò / chức danh cho chính mình, không sửa quyền chức danh mình đang giữ
    const self = await it.c.put(`/api/users/${it.id}/positions`).send({ positions: [{ positionId: pos.ITM, propertyId: null }, { positionId: pos.FC, propertyId: null }] }).expect(403);
    expect(self.body.message).toContain('chính mình');
    await it.c.patch(`/api/users/${it.id}`).send({ roles: [{ role: 'ACCOUNTANT', propertyId: null }] }).expect(403);
    await it.c.patch(`/api/positions/${pos.ITM}`).send({ perms: ['SYS.USER', 'SYS.SESSION', 'PAY.APPROVE'] }).expect(403);
    await it.c.patch(`/api/users/${it.id}`).send({ fullName: 'Trưởng CNTT' }).expect(200);
    await it.c.put(`/api/users/${u.id}/positions`).send({ positions: [{ positionId: pos['HK-SUP'], propertyId: P }, { positionId: pos.RA, propertyId: 'LE_BOUTIQUE' }] }).expect(200);

    await it.c.post(`/api/users/${u.id}/lock`).send({ reason: 'Rà soát theo yêu cầu GM' }).expect(201);
    const fail = await ctx.anon().post('/api/auth/login').send({ username: 'pq.new', password: 'MatKhau@123' }).expect(401);
    expect(fail.body.message).toContain('Rà soát theo yêu cầu GM');
    const wrong = await ctx.anon().post('/api/auth/login').send({ username: 'pq.new', password: 'sai-mat-khau' }).expect(401);
    expect(wrong.body.message).not.toContain('khoá');
    await it.c.post(`/api/users/${u.id}/unlock`).expect(201);
    await login(ctx.app, 'pq.new', 'MatKhau@123');
    const list = (await it.c.get('/api/users').expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === u.id).positions.map((p: { position: { code: string } }) => p.position.code).sort()).toEqual(['HK-SUP', 'RA']);
    // lễ tân không xem được danh sách tài khoản
    const gsa = client(ctx.app, await login(ctx.app, 'pq.gsa', 'MatKhau@123'));
    await gsa.get('/api/users').expect(403);
  });

  it('nhân viên nghỉ việc: tài khoản gắn hồ sơ bị khoá vĩnh viễn', async () => {
    const acc = await mkUser('pq.nghi', [{ code: 'RA' }]);
    const e = (await a.post(`/api/properties/${P}/employees`).send({ code: 'T-PQ-01', fullName: 'Nhân viên nghỉ', department: 'HK', position: 'Buồng', gradeCode: 'B1', startDate: '2025-01-01', userId: acc.id }).expect(201)).body;
    await a.patch(`/api/employees/${e.id}`).send({ status: 'TERMINATED', endDate: '2026-12-01' }).expect(200);
    const u = await ctx.prisma.user.findUniqueOrThrow({ where: { id: acc.id } });
    expect(u).toMatchObject({ isActive: false, lockReason: 'Nghỉ việc (T-PQ-01)' });
    await acc.c.get('/api/auth/me').expect(401);
    await a.post(`/api/users/${acc.id}/unlock`).expect(409);
  });
  it('gắn tài khoản với hồ sơ nhân viên: một tài khoản một người, đổi / bỏ gắn có nhật ký, nghỉ việc thì khoá', async () => {
    const acc = await mkUser('pq.gan', [{ code: 'RA' }]);
    const other = await mkUser('pq.gan2', [{ code: 'RA' }]);
    const e1 = (await a.post(`/api/properties/${P}/employees`).send({ code: 'T-PQ-11', fullName: 'Nhân viên gắn 1', department: 'HK', gradeCode: 'B1', startDate: '2025-01-01' }).expect(201)).body;
    const e2 = (await a.post(`/api/properties/${P}/employees`).send({ code: 'T-PQ-12', fullName: 'Nhân viên gắn 2', department: 'HK', gradeCode: 'B1', startDate: '2025-01-01' }).expect(201)).body;
    const cand = (await a.get('/api/users/linkable-employees').expect(200)).body as { id: string; userId: string | null }[];
    expect(cand.find((x) => x.id === e1.id)).toMatchObject({ userId: null });
    // người không có quyền quản lý tài khoản không gắn được
    await acc.c.put(`/api/users/${acc.id}/employee`).send({ employeeId: e1.id }).expect(403);
    expect((await a.put(`/api/users/${acc.id}/employee`).send({ employeeId: e1.id }).expect(200)).body).toMatchObject({ changed: true, employee: { code: 'T-PQ-11' } });
    expect((await a.put(`/api/users/${acc.id}/employee`).send({ employeeId: e1.id }).expect(200)).body).toMatchObject({ changed: false });
    // nhân viên đã gắn tài khoản khác thì không gắn chồng
    await a.put(`/api/users/${other.id}/employee`).send({ employeeId: e1.id }).expect(409);
    // đổi sang nhân viên khác: hồ sơ cũ được nhả ra
    await a.put(`/api/users/${acc.id}/employee`).send({ employeeId: e2.id }).expect(200);
    expect((await ctx.prisma.employee.findUniqueOrThrow({ where: { id: e1.id } })).userId).toBeNull();
    const list = (await a.get('/api/users').expect(200)).body as { id: string; employee: { code: string } | null }[];
    expect(list.find((x) => x.id === acc.id)?.employee?.code).toBe('T-PQ-12');
    const logs = await ctx.prisma.auditLog.findMany({ where: { action: 'user.employee_link', entityId: acc.id } });
    expect(logs).toHaveLength(2);
    // gắn qua màn hình rồi nghỉ việc vẫn khoá tài khoản như gắn lúc tạo
    await a.patch(`/api/employees/${e2.id}`).send({ status: 'TERMINATED', endDate: '2026-12-01' }).expect(200);
    expect(await ctx.prisma.user.findUniqueOrThrow({ where: { id: acc.id } })).toMatchObject({ isActive: false });
    // nhân viên đã nghỉ không gắn được, bỏ gắn thì được
    await a.put(`/api/users/${other.id}/employee`).send({ employeeId: e2.id }).expect(409);
    await a.put(`/api/users/${acc.id}/employee`).send({ employeeId: null }).expect(200);
    expect((await ctx.prisma.employee.findUniqueOrThrow({ where: { id: e2.id } })).userId).toBeNull();
  });
});
