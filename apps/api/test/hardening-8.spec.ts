import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { addDays } from '@lc/shared';
import request from 'supertest';
import { ContingencyService } from '../src/contingency/contingency.service';
import { rentAt } from '../src/finance/finance.service';
import { client, login, makeApp, window } from './helpers';

/** Gia cố đợt 8 (Phase 25–28): đồ vải giặt là, CPOR, thuê mặt bằng / điện nước / nội bộ, cổng duyệt AI, bản dự phòng lễ tân */
describe('Gia cố đợt 8', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_JARDIN';
  const Q = 'LE_LODGE';
  const PW = 'MatKhau@123';
  let bd: string;
  let mg: ReturnType<typeof client>;
  let hk: ReturnType<typeof client>;
  let mgToken: string;
  let aiToken: string;

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, roles: { role: string; propertyId: string | null }[]) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201);
    await u('h8.mg', [{ role: 'MANAGER', propertyId: P }]);
    await u('h8.mg2', [{ role: 'MANAGER', propertyId: P }]);
    await u('h8.hk', [{ role: 'HOUSEKEEPING', propertyId: P }]);
    await u('h8.ai', [{ role: 'FRONT_OFFICE', propertyId: P }]);
    await u('h8.kt', [{ role: 'ACCOUNTANT', propertyId: P }]);
    mgToken = await login(ctx.app, 'h8.mg', PW);
    aiToken = await login(ctx.app, 'h8.ai', PW);
    mg = client(ctx.app, mgToken);
    hk = client(ctx.app, await login(ctx.app, 'h8.hk', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRoom = async (ci: string, co: string) =>
    ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(ci + 'T00:00:00Z'), lt: new Date(co + 'T00:00:00Z') } } } }, orderBy: { number: 'desc' } });
  const booking = async (name: string, ci?: string, co?: string) => {
    const w = ci && co ? { checkIn: ci, checkOut: co } : window(1);
    const r = await freeRoom(w.checkIn, w.checkOut);
    return (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: name }, ...w, rooms: [{ roomId: r.id, ratePerNight: '1000000' }] }).expect(201)).body as { id: string; code: string; folios: { id: string }[]; rooms: { roomId: string }[] };
  };

  it('P25: phiếu giao nhận đồ vải: đếm đủ, lệch phải ghi lý do, ghi nhận thiếu', async () => {
    const towel = (await mg.post('/api/linen-items').send({ code: 'H8-TOWEL', name: 'Khăn tắm' }).expect(201)).body;
    const sheet = (await mg.post('/api/linen-items').send({ code: 'H8-SHEET', name: 'Ga giường' }).expect(201)).body;
    const m = (await hk.post(`/api/properties/${P}/linen-manifests`).send({ counterpart: 'Xưởng giặt An Thới', lines: [{ itemId: towel.id, sentQty: 40 }, { itemId: sheet.id, sentQty: 20 }] }).expect(201)).body;
    expect(m.manifestNo).toMatch(/^GD\d{6}-/);
    // thiếu một loại
    await hk.post(`/api/linen-manifests/${m.id}/receive`).send({ lines: [{ itemId: towel.id, receivedCleanQty: 40, damagedQty: 0 }] }).expect(400);
    // lệch mà không ghi lý do
    const lines = [{ itemId: towel.id, receivedCleanQty: 36, damagedQty: 1 }, { itemId: sheet.id, receivedCleanQty: 20, damagedQty: 0 }];
    await hk.post(`/api/linen-manifests/${m.id}/receive`).send({ lines }).expect(400);
    const r = (await hk.post(`/api/linen-manifests/${m.id}/receive`).send({ lines, note: 'Xưởng giữ lại 3 khăn, giao bù chuyến sau' }).expect(201)).body;
    expect(r).toMatchObject({ status: 'RECEIVED_VERIFIED', hasShortage: true });
    const saved = await ctx.prisma.linenManifestLine.findFirstOrThrow({ where: { manifestId: m.id, itemId: towel.id } });
    expect(saved).toMatchObject({ receivedCleanQty: 36, damagedQty: 1, shortageQty: 3 });
    // đã nhận thì không sửa được
    await hk.post(`/api/linen-manifests/${m.id}/receive`).send({ lines, note: 'Nhận lần hai thử xem sao' }).expect(409);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'linen.receive_shortage', entityId: m.id } })).toBe(1);
    const rep = (await mg.get(`/api/reports/linen-variance?propertyId=${P}&from=${addDays(bd, -40)}&to=${addDays(bd, 40)}`).expect(200)).body;
    expect(rep.totals.shortage).toBeGreaterThanOrEqual(3);
    // CHECK ở CSDL: số lượng không âm
    await expect(ctx.prisma.linenManifestLine.update({ where: { id: saved.id }, data: { damagedQty: -1 } })).rejects.toThrow();
  });

  it('P25: CPOR: vật tư xuất dùng chia đêm phòng có khách, so định mức', async () => {
    const a = ctx.http();
    const item = (await a.post('/api/stock-items').send({ code: 'H8-SOAP', name: 'Xà phòng H8', unit: 'bánh', group: 'AMENITY', parPerOccRoom: '0.5' }).expect(201)).body;
    const wh = await ctx.prisma.warehouse.findFirstOrThrow({ where: { propertyId: P } });
    await a.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: wh.id, description: 'Mua xà phòng', payMethod: 'CASH', lines: [{ itemId: item.id, qty: '100', unitPrice: '5000' }] }).expect(201);
    const iss = (await a.post('/api/stock-docs').send({ type: 'ISSUE', warehouseId: wh.id, description: 'Xuất buồng', lines: [{ itemId: item.id, qty: '30' }] }).expect(201)).body;
    const d = iss.docDate.slice(0, 10);
    await booking('Khách CPOR', d, addDays(d, 1));
    const rep = (await mg.get(`/api/reports/cpor?propertyId=${P}&from=${d}&to=${d}`).expect(200)).body;
    const row = rep.rows.find((r: { code: string }) => r.code === 'H8-SOAP');
    expect(row).toBeTruthy();
    expect(row.par).toBe('0.5');
    expect(row.overPct).toBeGreaterThan(0); // 30 bánh cho vài đêm phòng: vượt 0,5 bánh / phòng
  });

  it('P26: tiền thuê tăng theo bậc; chỉ số điện nước theo thứ tự, đồng hồ mới', async () => {
    const l = { startDate: '2026-01-15', monthlyRent: 100_000_000n, escalationBp: 500, escalationEveryMonths: 12 };
    expect(rentAt(l, '2026-12-31')).toMatchObject({ rent: 100_000_000n, steps: 0, nextEscalation: '2027-01-15' });
    expect(rentAt(l, '2027-01-15')).toMatchObject({ rent: 105_000_000n, steps: 1 });
    expect(rentAt(l, '2028-02-01')).toMatchObject({ rent: 110_250_000n, steps: 2, nextEscalation: '2029-01-15' });

    const kt = client(ctx.app, await login(ctx.app, 'h8.kt', PW));
    await kt.post(`/api/properties/${P}/leases`).send({ lessor: 'Ông A', startDate: '2026-02-01', endDate: '2026-01-01', monthlyRent: '1000' }).expect(400);
    await kt.post(`/api/properties/${P}/leases`).send({ lessor: 'Chủ nhà H8', startDate: addDays(bd, -400), endDate: addDays(bd, 100), monthlyRent: '50000000', escalationBp: 1000, escalationEveryMonths: 12 }).expect(201);
    const ls = (await kt.get(`/api/properties/${P}/leases?asOf=${bd}`).expect(200)).body;
    const mine = ls.find((x: { lessor: string }) => x.lessor === 'Chủ nhà H8');
    expect(mine).toMatchObject({ currentRent: '55000000', expiringSoon: true });

    const base = { meter: 'ELECTRIC', meterCode: 'H8' };
    await kt.post(`/api/properties/${P}/utility-readings`).send({ ...base, readingDate: addDays(bd, -2), reading: '1000', unitCost: '3000' }).expect(201);
    const r2 = (await kt.post(`/api/properties/${P}/utility-readings`).send({ ...base, readingDate: addDays(bd, -1), reading: '1150.5', unitCost: '3000' }).expect(201)).body;
    expect(r2).toMatchObject({ usage: '150.5', amount: '451500' });
    await kt.post(`/api/properties/${P}/utility-readings`).send({ ...base, readingDate: addDays(bd, -3), reading: '900' }).expect(400); // ghi lùi ngày
    await kt.post(`/api/properties/${P}/utility-readings`).send({ ...base, readingDate: bd, reading: '10' }).expect(400); // nhỏ hơn kỳ trước
    const r3 = (await kt.post(`/api/properties/${P}/utility-readings`).send({ ...base, readingDate: bd, reading: '10', meterReset: true }).expect(201)).body;
    expect(r3.usage).toBeNull(); // đồng hồ mới: mốc mới, không tính tiêu thụ
  });

  it('P26: phân bổ nội bộ ghi 632 / 5113 và bị loại trừ ở P&L toàn chuỗi', async () => {
    const kt = client(ctx.app, await login(ctx.app, 'h8.kt', PW));
    const body = { fromPropertyId: P, toPropertyId: Q, postingDate: bd, amount: '7000000', description: 'Giặt là cho Lodge tháng này' };
    await kt.post('/api/intercompany-charges').send(body).expect(403); // không có quyền kế toán ở Lodge
    await ctx.http().post('/api/intercompany-charges').send({ ...body, toPropertyId: P }).expect(400);
    const before = (await ctx.http().get(`/api/reports/chain-pnl?from=${bd}&to=${bd}`).expect(200)).body;
    await ctx.http().post('/api/intercompany-charges').send(body).expect(201);
    const after = (await ctx.http().get(`/api/reports/chain-pnl?from=${bd}&to=${bd}`).expect(200)).body;
    const row = (b: { rows: { line: string }[] }, line: string) => b.rows.find((r) => r.line === line) as Record<string, string>;
    const sumBefore = row(before, 'Cộng các cơ sở');
    const sumAfter = row(after, 'Cộng các cơ sở');
    expect(BigInt(sumAfter.icRevenue) - BigInt(sumBefore.icRevenue)).toBe(7_000_000n);
    expect(BigInt(sumAfter.icCost) - BigInt(sumBefore.icCost)).toBe(7_000_000n);
    // toàn chuỗi không đổi: doanh thu và chi phí nội bộ triệt tiêu
    expect(after.totals.revenue).toBe(before.totals.revenue);
    expect(after.totals.direct).toBe(before.totals.direct);
    expect(after.totals.gop).toBe(before.totals.gop);
  });

  it('P27: trợ lý AI: ghi và đọc hàng loạt phải được người khác duyệt, mỗi mã dùng một lần', async () => {
    const ai = (method: 'get' | 'post', url: string, approval?: string) => {
      const t = request(ctx.app.getHttpServer())[method](url).set('Authorization', `Bearer ${aiToken}`).set('X-Actor-Type', 'AI_AGENT');
      return approval ? t.set('X-AI-Approval', approval) : t;
    };
    // đọc thường: cho qua
    await ai('get', `/api/properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`).expect(200);
    // đọc hàng loạt: chờ duyệt
    const bulk = await ai('get', `/api/properties/${P}/contingency`).expect(202);
    expect(bulk.body).toMatchObject({ status: 'PENDING_APPROVAL' });

    const room = await freeRoom(bd, addDays(bd, 1));
    const url = `/api/rooms/${room.id}/hk-status`;
    const body = { status: 'DIRTY' };
    const p = await ai('post', url).send(body).expect(202);
    const id = p.body.approvalId as string;
    // chưa duyệt thì gửi kèm mã cũng không chạy
    await ai('post', url, id).send(body).expect(403);
    // trợ lý không tự duyệt được (kể cả qua API)
    await ai('post', `/api/ai-approvals/${id}/approve`).send({}).expect(403);
    await mg.post(`/api/ai-approvals/${id}/reject`).send({ note: 'x' }).expect(400);
    await mg.post(`/api/ai-approvals/${id}/approve`).send({ note: 'Đồng ý' }).expect(200);
    // nội dung khác với yêu cầu đã duyệt: không dùng được
    await ai('post', url, id).send({ status: 'CLEAN' }).expect(403);
    await ai('post', url, id).send(body).expect(201);
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: room.id } })).hkStatus).toBe('DIRTY');
    // dùng lại: chặn
    await ai('post', url, id).send(body).expect(403);
    expect(await ctx.prisma.aiActionRequest.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'USED', decidedBy: 'h8.mg' });

    // quản lý gửi qua AI thì không tự duyệt được yêu cầu của chính mình
    const own = await request(ctx.app.getHttpServer()).post(url).set('Authorization', `Bearer ${mgToken}`).set('X-Actor-Type', 'AI_AGENT').send({ status: 'CLEAN' }).expect(202);
    await mg.post(`/api/ai-approvals/${own.body.approvalId}/approve`).send({}).expect(403);
    const mg2 = client(ctx.app, await login(ctx.app, 'h8.mg2', PW));
    const list = (await mg2.get('/api/ai-approvals?status=PENDING').expect(200)).body as { id: string }[];
    expect(list.map((x) => x.id)).toContain(own.body.approvalId);
    await mg2.post(`/api/ai-approvals/${own.body.approvalId}/reject`).send({ note: 'Không cần dọn lại' }).expect(200);
    expect(await ctx.prisma.auditLog.count({ where: { action: { in: ['ai.approval_requested', 'ai.approval_granted', 'ai.approval_used', 'ai.approval_rejected'] } } })).toBeGreaterThanOrEqual(5);
  });

  it('P28: bản dự phòng lễ tân: đủ khách ở / đến / đi, số dư, sơ đồ phòng; tệp 0600, xoá bản cũ', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-cont-'));
    process.env.CONTINGENCY_DIR = dir;
    try {
      const r = await booking('<script>Khách dự phòng</script>', bd, addDays(bd, 1));
      await ctx.prisma.room.update({ where: { id: r.rooms[0].roomId }, data: { hkStatus: 'CLEAN' } });
      await ctx.http().post(`/api/reservations/${r.id}/check-in`).send({}).expect(201);
      await ctx.http().post(`/api/folios/${r.folios[0].id}/charges`).send({ description: 'Minibar', amount: '250000', department: 'MINIBAR' });
      const arr = await booking('Khách sắp đến H8', addDays(bd, 1), addDays(bd, 3));

      const svc = ctx.app.get(ContingencyService);
      const s = await svc.build(P);
      const ih = s.inHouse.find((x) => x.code === r.code)!;
      expect(ih).toBeTruthy();
      const folio = (await ctx.http().get(`/api/folios/${r.folios[0].id}`).expect(200)).body;
      expect(ih.balance.toString()).toBe(String(folio.totals?.balance ?? folio.balance));
      expect(s.arrivals.map((x) => x.code)).toContain(arr.code);
      expect(s.departures.map((x) => x.code)).toContain(r.code);
      expect(s.rooms.length).toBeGreaterThan(0);

      const html = svc.render(s);
      expect(html).not.toContain('<script>Khách');
      expect(html).toContain('&lt;script&gt;Khách dự phòng');

      // bản cũ quá hạn giữ bị xoá
      const old = path.join(dir, 'contingency-OLD-20200101T0000.html');
      await fs.writeFile(old, 'x');
      await fs.utimes(old, new Date('2020-01-01'), new Date('2020-01-01'));
      const out = await svc.runAll();
      expect(out.files.length).toBeGreaterThan(0);
      expect(out.removed).toBe(1);
      const st = await fs.stat(out.files[0]);
      expect(st.mode & 0o777).toBe(0o600);

      // tải qua API: lễ tân / quản lý được, buồng phòng không; có ghi nhật ký
      const res = await mg.get(`/api/properties/${P}/contingency`).expect(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.headers['cache-control']).toBe('no-store');
      await hk.get(`/api/properties/${P}/contingency`).expect(403);
      expect(await ctx.prisma.auditLog.count({ where: { action: 'contingency.view', actor: 'h8.mg' } })).toBe(1);
    } finally {
      delete process.env.CONTINGENCY_DIR;
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
