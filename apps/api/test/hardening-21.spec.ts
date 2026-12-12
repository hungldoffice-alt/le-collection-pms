import { simulateFeasibility } from '@lc/shared';
import { client, login, makeApp } from './helpers';
import { LedgerService } from '../src/accounting/ledger.service';
import { computeBrandFees, generateBrandFeeStatementsTx } from '../src/accounting/brand-fees';
import { ShutdownService } from '../src/common/shutdown.service';

/** Gia cố đợt 21 (Phase 77–80): mô phỏng mở cơ sở mới, phí thương hiệu / quản lý, tắt máy êm */
describe('Gia cố đợt 21', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    const mk = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await mk('h21.ac', 'ACCOUNTANT', null);
    await mk('h21.mg', 'MANAGER', 'LE_LODGE');
    await mk('h21.fo', 'FRONT_OFFICE', 'LE_LODGE');
  });
  afterAll(async () => ctx.app.close());

  it('P77: mô phỏng dùng số liệu chuẩn của chuỗi khi bỏ trống, có hoà vốn, thu hồi vốn, ma trận độ nhạy', async () => {
    const ac = client(ctx.app, await login(ctx.app, 'h21.ac', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h21.fo', PW));
    await fo.get('/api/strategy/benchmarks').expect(403);
    const b = (await ac.get('/api/strategy/benchmarks').expect(200)).body;
    expect(b.properties.length).toBeGreaterThan(0);
    expect(b.properties[0]).toHaveProperty('rooms');
    const r = (await ac.post('/api/strategy/feasibility').send({ rooms: 20, adr: '1000000', occupancy: 0.7, rampMonths: 0, otherRevenuePct: 0, directCostPct: 0.2, commissionPct: 0, fixedMonthly: '160000000', capex: '1000000000' }).expect(200)).body;
    expect(r.months).toHaveLength(36);
    expect(r.breakEvenOccupancy).toBeCloseTo(160_000_000 / (20 * 30.4 * 800_000), 3);
    expect(r.paybackMonth).toBe(simulateFeasibility(r.input).paybackMonth);
    expect(r.sensitivity).toHaveLength(5);
    expect(r.sensitivity[0].cells).toHaveLength(5);
    expect(r.sources).toMatchObject({ adr: 'input', occupancy: 'input' });
    const d = (await ac.post('/api/strategy/feasibility').send({ rooms: 10, capex: '500000000' }).expect(200)).body;
    expect(['chain', 'default']).toContain(d.sources.adr);
    await ac.post('/api/strategy/feasibility').send({ rooms: 0, capex: '1' }).expect(400);
  });

  it('P78: phí thương hiệu theo doanh thu phòng thuần + theo phòng; bảng kê lập một lần, không sửa được; chỉ tài khoản toàn chuỗi', async () => {
    const ac = client(ctx.app, await login(ctx.app, 'h21.ac', PW));
    const mg = client(ctx.app, await login(ctx.app, 'h21.mg', PW));
    const rule = { royaltyBp: 500, marketingBp: 200, marketingPerKey: '100000', techPerKey: '50000', mgmtBp: 300, effectiveFrom: '2031-01-01' };
    await mg.put('/api/brand-fees/rules/LE_LODGE').send(rule).expect(403); // quản lý một cơ sở
    await ac.put('/api/brand-fees/rules/LE_LODGE').send({ ...rule, royaltyBp: 5000 }).expect(400);
    await ac.put('/api/brand-fees/rules/LE_LODGE').send(rule).expect(200);
    // doanh thu phòng 100 triệu + doanh thu khác 20 triệu, giảm trừ phòng 10 triệu, tháng 05/2031
    const ledger = ctx.app.get(LedgerService);
    await ctx.prisma.$transaction((tx) => ledger.postTx(tx, { voucherType: 'TH', postingDate: '2031-05-10', description: 'Doanh thu thử', source: 'MANUAL', actor: 'test', lines: [
      { account: '131', debit: 110_000_000n, propertyId: 'LE_LODGE', description: 'Phải thu' },
      { account: '5113', credit: 100_000_000n, propertyId: 'LE_LODGE', usaliDept: 'ROOMS', description: 'Phòng' },
      { account: '5113', credit: 20_000_000n, propertyId: 'LE_LODGE', usaliDept: 'FB', description: 'Ăn uống' },
      { account: '521', debit: 10_000_000n, propertyId: 'LE_LODGE', usaliDept: 'ROOMS', description: 'Giảm giá phòng' },
    ] } as never));
    const keys = await ctx.prisma.room.count({ where: { propertyId: 'LE_LODGE', isActive: true, roomType: { isSellable: true }, kind: { not: 'WHOLE_VILLA' } } });
    const pv = (await ac.get('/api/brand-fees/preview?month=2031-05').expect(200)).body as { propertyId: string; royalty: string; marketing: string; tech: string; mgmt: string; total: string; roomRevenue: string }[];
    const row = pv.find((x) => x.propertyId === 'LE_LODGE')!;
    expect(row.roomRevenue).toBe('90000000');
    expect(row.royalty).toBe('4500000'); // 5% × 90tr
    expect(row.marketing).toBe(String(1_800_000 + keys * 100_000));
    expect(row.tech).toBe(String(keys * 50_000));
    expect(row.mgmt).toBe('3300000'); // 3% × 110tr
    // trước tháng hiệu lực thì không tính
    expect(((await ac.get('/api/brand-fees/preview?month=2030-12').expect(200)).body as unknown[]).length).toBe(0);

    const n = await ctx.prisma.$transaction((tx) => generateBrandFeeStatementsTx(tx, '2031-05', 'h21.ac'));
    expect(n).toBe(1);
    expect(await ctx.prisma.$transaction((tx) => generateBrandFeeStatementsTx(tx, '2031-05', 'h21.ac'))).toBe(0);
    const st = (await ac.get('/api/brand-fees/statements?month=2031-05').expect(200)).body;
    expect(st[0]).toMatchObject({ propertyId: 'LE_LODGE', total: String(4_500_000 + 1_800_000 + keys * 150_000 + 3_300_000) });
    await expect(ctx.prisma.brandFeeStatement.updateMany({ where: { month: '2031-05' }, data: { total: 0n } })).rejects.toThrow(/BRAND_FEE_STATEMENT_IMMUTABLE|CHECK|violates/);
    await expect(ctx.prisma.brandFeeStatement.deleteMany({ where: { month: '2031-05' } })).rejects.toThrow(/BRAND_FEE_STATEMENT_IMMUTABLE/);
    // không lùi ngày hiệu lực về tháng đã lập bảng kê
    await ac.put('/api/brand-fees/rules/LE_LODGE').send({ ...rule, effectiveFrom: '2032-01-01' }).expect(200);
    await ac.put('/api/brand-fees/rules/LE_LODGE').send({ ...rule, effectiveFrom: '2031-01-01' }).expect(400);
    const rows = await ctx.prisma.$transaction((tx) => computeBrandFees(tx, '2031-05'));
    expect(rows).toHaveLength(0);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'brand_fee.rule' } })).toBe(2);
  });

  it('P79: nhận SIGTERM thì /health trả 503 draining để cân bằng tải ngừng gửi request', async () => {
    await ctx.anon().get('/api/health').expect(200);
    const prev = process.env.SHUTDOWN_DRAIN_MS;
    process.env.SHUTDOWN_DRAIN_MS = '0';
    await ctx.app.get(ShutdownService).beforeApplicationShutdown('SIGTERM');
    try {
      const h = await ctx.anon().get('/api/health').expect(503);
      expect(h.body.status).toBe('draining');
    } finally {
      (ShutdownService as unknown as { flag: boolean }).flag = false;
      process.env.SHUTDOWN_DRAIN_MS = prev;
    }
  });
});
