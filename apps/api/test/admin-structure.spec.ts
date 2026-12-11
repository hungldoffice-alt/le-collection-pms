import { client, login, makeApp } from './helpers';

/** Quản trị hệ thống: tách quyền cấu hình theo nhóm (SYS.CONFIG gộp tất cả), danh mục cơ sở, phí phục vụ, thuế mặc định */
describe('Quản trị hệ thống: cơ sở và quyền cấu hình theo nhóm', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  let pos: Record<string, string>;
  const P = 'LE_LODGE';

  const mkUser = async (username: string, positions: { code: string; propertyId?: string | null }[]) => {
    await a.post('/api/users').send({ username, fullName: username, password: 'MatKhau@123', positions: positions.map((p) => ({ positionId: pos[p.code], propertyId: p.propertyId === undefined ? P : p.propertyId })) }).expect(201);
    return client(ctx.app, await login(ctx.app, username, 'MatKhau@123'));
  };

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
    const list = (await a.get('/api/positions').expect(200)).body as { id: string; code: string }[];
    pos = Object.fromEntries(list.map((p) => [p.code, p.id]));
  });
  afterAll(async () => ctx.app.close());

  it('danh mục cơ sở và sửa phí phục vụ, thuế mặc định có ghi nhật ký', async () => {
    const list = (await a.get('/api/config/properties').expect(200)).body as { id: string; serviceChargeBp: number; defaultVatBp: number }[];
    expect(list.map((p) => p.id)).toEqual(expect.arrayContaining(['LE_BOUTIQUE', 'LE_GARDEN', 'LE_LODGE', 'LE_JARDIN', 'LE_HARMONY']));
    const before = list.find((p) => p.id === P)!;
    await a.patch(`/api/properties/${P}/settings`).send({ defaultVatBp: 700 }).expect(400);
    await a.patch(`/api/properties/${P}/settings`).send({ address: 'Cây Sao, Hàm Ninh, Phú Quốc', serviceChargeBp: before.serviceChargeBp, defaultVatBp: before.defaultVatBp }).expect(200);
    const logs = (await a.get(`/api/audit-logs?action=config.property.update&propertyId=${P}`).expect(200)).body;
    expect(logs.total).toBeGreaterThanOrEqual(1);
  });

  it('quyền cấu hình tách nhóm: kế toán trưởng sửa cơ sở, không sửa nguồn khách; giám đốc kinh doanh ngược lại', async () => {
    const fc = await mkUser('cfg.fc', [{ code: 'FC', propertyId: null }]);
    const dos = await mkUser('cfg.dos', [{ code: 'DOS', propertyId: null }]);
    await fc.patch(`/api/properties/${P}/settings`).send({ address: 'Cây Sao, Phú Quốc' }).expect(200);
    await dos.patch(`/api/properties/${P}/settings`).send({ address: 'x' }).expect(403);
    await fc.post(`/api/properties/${P}/market-segments`).send({ name: 'CFG-TEST-FC' }).expect(403);
    await dos.post(`/api/properties/${P}/market-segments`).send({ name: 'CFG-TEST-DOS' }).expect(201);
  });

  it('chức danh có SYS.CONFIG (gộp) vẫn có mọi nhóm SYS.CONFIG.*', async () => {
    const created = (await a.post('/api/positions').send({ code: 'CFG-ALL', name: 'Cấu hình toàn bộ', department: 'Thử', roles: ['MANAGER'], perms: ['SYS.CONFIG'] }).expect(201)).body;
    pos['CFG-ALL'] = created.id;
    const u = await mkUser('cfg.all', [{ code: 'CFG-ALL' }]);
    await u.patch(`/api/properties/${P}/settings`).send({ address: 'Cây Sao' }).expect(200);
    await u.post(`/api/properties/${P}/market-segments`).send({ name: 'CFG-TEST-ALL' }).expect(201);
  });
});
