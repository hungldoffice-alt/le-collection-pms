import { client, login, makeApp } from './helpers';

type WS = { module: string; businessDate: string; stats: { key: string; value: string }[]; tasks: { key: string; count: number; href: string }[] };
const MODULES = ['FO', 'HK', 'CASHIER', 'SM', 'POS', 'BO', 'HR'];

/** Trang chủ phân hệ: số liệu và việc cần làm theo vai trò */
describe('Trang chủ phân hệ (workspace)', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_GARDEN';
  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'ws.hr', fullName: 'Nhân sự Garden', password: 'MatKhau@123', roles: [{ role: 'HR', propertyId: P }] }).expect(201);
  });
  afterAll(async () => ctx.app.close());

  it('quản trị mở được mọi phân hệ; việc cần làm luôn có đường dẫn kèm cơ sở', async () => {
    for (const m of MODULES) {
      const r = (await ctx.http().get(`/api/properties/${P}/workspace/${m.toLowerCase()}`).expect(200)).body as WS;
      expect(r.module).toBe(m);
      expect(r.businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.stats.length).toBeGreaterThan(0);
      for (const t of r.tasks) {
        expect(t.count).toBeGreaterThan(0);
        expect(t.href).toContain(`property=${P}`);
      }
    }
    await ctx.http().get(`/api/properties/${P}/workspace/xyz`).expect(400);
  });

  it('nhân sự chỉ mở phân hệ Nhân sự tại cơ sở của mình', async () => {
    const hr = client(ctx.app, await login(ctx.app, 'ws.hr', 'MatKhau@123'));
    const r = (await hr.get(`/api/properties/${P}/workspace/hr`).expect(200)).body as WS;
    expect(r.stats.map((s) => s.key)).toContain('present');
    await hr.get(`/api/properties/${P}/workspace/cashier`).expect(403);
    await hr.get('/api/properties/LE_BOUTIQUE/workspace/hr').expect(403);
  });
});
