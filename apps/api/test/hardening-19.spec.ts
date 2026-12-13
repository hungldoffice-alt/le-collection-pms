import request from 'supertest';
import { roi } from '@lc/shared';
import { checkpointCode, clockAllowed, verifyCheckpoint } from '../src/hr/labor';
import { containerBalance, yieldBp } from '../src/production/yield';
import { client, login, makeApp, window } from './helpers';

// Phase 158: bộ này kiểm lô nước theo pH / TDS; kiểm nhật ký xử lý nước (RO / UV / ozone) có bộ riêng (hardening-41)
process.env.WATER_TRACE_GUARD = 'off';

/** Gia cố đợt 19 (Phase 69–72): xưởng sản xuất + vỏ bình, chấm công chống giả vị trí + phiên thiết bị, UTM + ROI */
describe('Gia cố đợt 19', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';
  const P = 'LE_LODGE';

  beforeAll(async () => {
    ctx = await makeApp();
    const mk = (username: string, role: string) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId: P }] }).expect(201);
    await mk('h19.st', 'STOREKEEPER');
    await mk('h19.fo', 'FRONT_OFFICE');
    await mk('h19.mg', 'MANAGER');
    await mk('h19.sa', 'SALES');
  });
  afterAll(async () => ctx.app.close());

  it('P69: hiệu suất mẻ, mẻ dưới mục tiêu, xuất nguyên liệu khỏi kho cùng mẻ; sổ vỏ bình không nhận vượt số đang giữ', async () => {
    expect(yieldBp('980', '30')).toBe(9702);
    expect(yieldBp(0, 0)).toBe(0);
    expect(containerBalance([{ kind: 'DELIVER', qty: 10, depositAmount: 500n }, { kind: 'RETURN', qty: 3, depositAmount: 150n }, { kind: 'LOSS', qty: 1, depositAmount: 50n }])).toEqual({ delivered: 10, returned: 3, lost: 1, outstanding: 6, depositHeld: 300n, forfeited: 50n });

    const st = client(ctx.app, await login(ctx.app, 'h19.st', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h19.fo', PW));
    const a = ctx.http();
    const wh = ((await a.get('/api/warehouses').expect(200)).body as { id: string; code: string }[]).find((w) => w.code === 'LODGE-MAIN')!;
    const preform = (await a.post('/api/stock-items').send({ code: 'T-H19-PET', name: 'Phôi PET 20L', unit: 'cái', group: 'OTHER', inventoryAccount: '152' }).expect(201)).body.id;
    await a.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: wh.id, description: 'Nhập phôi', payMethod: 'CASH', lines: [{ itemId: preform, qty: '100', unitPrice: '12000' }] }).expect(201);

    const body = { plant: 'WATER', product: 'Nước bình 20L', unit: 'bình', outputQty: '980', scrapQty: '30' };
    await fo.post(`/api/properties/${P}/production-batches`).send(body).expect(403);
    const b1 = (await st.post(`/api/properties/${P}/production-batches`).send(body).expect(201)).body;
    expect(b1).toMatchObject({ yieldBp: 9702, targetYieldBp: 9800, belowTarget: true, stockDocId: null });
    expect(b1.batchNo).toMatch(/^SXN\d{6}-\d{3}$/);
    // nguyên liệu lấy từ kho phải chọn kho; có kho thì lập phiếu xuất kho cùng mẻ
    await st.post(`/api/properties/${P}/production-batches`).send({ ...body, outputQty: '40', scrapQty: '0', inputs: [{ itemId: preform, name: 'Phôi', qty: '40', unit: 'cái' }] }).expect(400);
    const b2 = (await st.post(`/api/properties/${P}/production-batches`).send({ ...body, outputQty: '40', scrapQty: '0', warehouseId: wh.id, inputs: [{ itemId: preform, name: 'Phôi', qty: '40', unit: 'cái' }, { name: 'Nhãn in sẵn', qty: '40', unit: 'cái' }] }).expect(201)).body;
    expect(b2).toMatchObject({ yieldBp: 10000, belowTarget: false });
    const doc = await ctx.prisma.stockDoc.findUniqueOrThrow({ where: { id: b2.stockDocId } });
    expect(doc).toMatchObject({ type: 'ISSUE', expenseAccount: '632' });
    const bal = await ctx.prisma.stockBalance.findFirstOrThrow({ where: { warehouseId: wh.id, itemId: preform } });
    expect(bal.qty.toString()).toBe('60');
    // xuất quá tồn: cả mẻ không ghi
    const before = await ctx.prisma.productionBatch.count({ where: { propertyId: P } });
    await st.post(`/api/properties/${P}/production-batches`).send({ ...body, outputQty: '100', warehouseId: wh.id, inputs: [{ itemId: preform, name: 'Phôi', qty: '100', unit: 'cái' }] }).expect(409);
    expect(await ctx.prisma.productionBatch.count({ where: { propertyId: P } })).toBe(before);
    const rep = (await st.get(`/api/properties/${P}/production-yield?from=2000-01-01&to=2100-01-01`).expect(200)).body;
    expect(rep.rows[0]).toMatchObject({ plant: 'WATER', batches: 2, output: '1020', scrap: '30', below: 1, yieldBp: 9714 });

    // sổ vỏ bình: giao cho Le Garden, ký quỹ 50.000 / vỏ
    await st.post(`/api/properties/${P}/container-accounts`).send({ depositPerUnit: '50000', counterpartyPropertyId: 'LE_GARDEN', customerName: 'Cả hai' }).expect(400);
    const acc = (await st.post(`/api/properties/${P}/container-accounts`).send({ depositPerUnit: '50000', counterpartyPropertyId: 'LE_GARDEN' }).expect(201)).body;
    await st.post(`/api/properties/${P}/container-accounts`).send({ depositPerUnit: '40000', counterpartyPropertyId: 'LE_GARDEN' }).expect(409);
    // Phase 86: bình đầy chỉ giao từ lô nước đã đạt kiểm tra chất lượng
    await st.post(`/api/properties/${P}/production-batches/${b2.id}/qc`).send({ ph: 7.2, tdsPpm: 120, sterilization: 'UV', sterilizationOk: true }).expect(201);
    const mv = (kind: string, qty: number, note?: string) => st.post(`/api/properties/${P}/container-accounts/${acc.id}/moves`).send({ kind, qty, note, batchId: kind === 'DELIVER' ? b2.id : undefined });
    await mv('DELIVER', 10).expect(200);
    await mv('RETURN', 4).expect(200);
    expect((await mv('RETURN', 7).expect(400)).body.message).toMatch(/chỉ còn giữ 6 vỏ/);
    await mv('LOSS', 2).expect(400); // cần lý do
    await mv('LOSS', 2, 'Vỡ khi vận chuyển lên tầng 3').expect(200);
    await fo.post(`/api/properties/${P}/container-accounts/${acc.id}/moves`).send({ kind: 'DELIVER', qty: 1 }).expect(403);
    await st.post(`/api/properties/LE_GARDEN/container-accounts/${acc.id}/moves`).send({ kind: 'DELIVER', qty: 1 }).expect(403); // thủ kho không có quyền ở Garden
    const dep = (await st.get(`/api/properties/${P}/container-deposits`).expect(200)).body;
    expect(dep.rows[0]).toMatchObject({ delivered: 10, returned: 4, lost: 2, outstanding: 4, depositHeld: '200000', forfeited: '100000' });
    // ngừng sổ: không giao thêm nhưng vẫn nhận vỏ về
    await st.patch(`/api/properties/${P}/container-accounts/${acc.id}`).send({ isActive: false }).expect(200);
    await mv('DELIVER', 1).expect(400);
    await mv('RETURN', 4).expect(200);
    expect((await st.get(`/api/properties/${P}/container-deposits`).expect(200)).body.totals).toMatchObject({ outstanding: 0, depositHeld: '0', forfeited: '100000' });
  });

  it('P70: vị trí giả lập luôn bị từ chối; BSSID / mã điểm chấm công đổi mỗi phút; sai số định vị lớn không tính trong vùng', async () => {
    const env = { CLOCK_CHECKPOINT_SECRET: 'bi-mat-thu-nghiem-0123456789abcdef' } as NodeJS.ProcessEnv;
    const t = Date.UTC(2027, 0, 1, 1, 0, 30);
    const code = checkpointCode('LE_LODGE', t, env);
    expect(code).toMatch(/^\d{6}$/);
    expect(checkpointCode('LE_GARDEN', t, env)).not.toBe(code);
    expect(verifyCheckpoint('LE_LODGE', code, t + 60_000, env)).toBe(true); // phút kế tiếp vẫn nhận
    expect(verifyCheckpoint('LE_LODGE', code, t + 120_000, env)).toBe(false); // sau 2 phút hết hạn
    expect(verifyCheckpoint('LE_GARDEN', code, t, env)).toBe(false);

    const base = { enforce: true, allowedCidrs: ['10.0.0.0/8'], lat: '10.0', lng: '104.0', radiusM: 200, allowedBssids: ['AA:BB:CC:DD:EE:01'], requireCheckpoint: false, maxAccuracyM: 50 };
    expect(clockAllowed(base, { ip: '10.1.2.3', mocked: true })).toMatch(/giả lập/);
    expect(clockAllowed(base, { ip: '1.1.1.1', bssid: 'aa-bb-cc-dd-ee-01' })).toBeNull();
    expect(clockAllowed(base, { ip: '1.1.1.1', lat: 10.0001, lng: 104.0001, accuracy: 20 })).toBeNull();
    expect(clockAllowed(base, { ip: '1.1.1.1', lat: 10.0001, lng: 104.0001, accuracy: 900 })).toMatch(/chưa đủ chính xác/);
    expect(clockAllowed(base, { ip: '1.1.1.1', lat: 10.0001, lng: 104.0001, accuracy: 0 })).toMatch(/sai số 0/);
    const strict = { ...base, requireCheckpoint: true };
    expect(clockAllowed(strict, { ip: '10.1.2.3' })).toMatch(/mã điểm chấm công/); // mạng cơ sở chưa đủ
    expect(clockAllowed(strict, { ip: '1.1.1.1', checkpointOk: true })).toBeNull();
    expect(clockAllowed(strict, { ip: '1.1.1.1', bssid: 'aa:bb:cc:dd:ee:01' })).toBeNull();
    expect(clockAllowed({ ...base, enforce: false }, { ip: '1.1.1.1', mocked: true })).toBeNull();
    // hàm cũ (chuỗi IP) vẫn dùng được
    expect(clockAllowed(base, '10.9.9.9')).toBeNull();

    const mg = client(ctx.app, await login(ctx.app, 'h19.mg', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h19.fo', PW));
    await fo.get(`/api/properties/${P}/clock-checkpoint`).expect(403);
    const cp = (await mg.get(`/api/properties/${P}/clock-checkpoint`).expect(200)).body;
    expect(cp.code).toMatch(/^\d{6}$/);
    await mg.put(`/api/properties/${P}/clock-policy`).send({ enforce: true, allowedCidrs: [], requireCheckpoint: true, allowedBssids: ['zz:bb'] }).expect(400);
    const pol = (await mg.put(`/api/properties/${P}/clock-policy`).send({ enforce: true, allowedCidrs: [], requireCheckpoint: true, allowedBssids: ['AA-BB-CC-DD-EE-02'], maxAccuracyM: 80 }).expect(200)).body;
    expect(pol).toMatchObject({ requireCheckpoint: true, allowedBssids: ['aa:bb:cc:dd:ee:02'], maxAccuracyM: 80 });
    await mg.put(`/api/properties/${P}/clock-policy`).send({ enforce: false, allowedCidrs: [] }).expect(200);
  });

  it('P70: phiên theo thiết bị: thu hồi một máy không đăng xuất máy khác; khoá tài khoản thu hồi mọi phiên; quản lý không thu hồi phiên quản trị', async () => {
    const loginOn = async (u: string, device: string) => (await request(ctx.app.getHttpServer()).post('/api/auth/login').set('X-Device-Id', device).set('User-Agent', `Mozilla/5.0 (${device}) Chrome/120`).send({ username: u, password: PW }).expect(200)).body.accessToken as string;
    const t1 = await loginOn('h19.fo', 'quayletan01');
    const t2 = await loginOn('h19.fo', 'dienthoai02');
    const pc = client(ctx.app, t1);
    const phone = client(ctx.app, t2);
    const list = (await pc.get('/api/auth/me/sessions').expect(200)).body as { id: string; current: boolean; status: string; deviceId: string }[];
    expect(list.filter((s) => s.status === 'ACTIVE' && s.deviceId)).toHaveLength(2);
    expect(list.find((s) => s.current)!.deviceId).toBe('…etan01');
    const phoneSid = list.find((s) => s.deviceId === '…hoai02')!.id;
    await pc.post(`/api/auth/me/sessions/${phoneSid}/revoke`).send({ reason: 'ab' }).expect(400);
    await pc.post(`/api/auth/me/sessions/${phoneSid}/revoke`).send({ reason: 'Mất điện thoại' }).expect(200);
    expect((await phone.get('/api/auth/me').expect(401)).body.message).toMatch(/thu hồi/);
    await pc.get('/api/auth/me').expect(200);

    // quản lý xem và thu hồi phiên của nhân viên; không đụng được quản trị
    const mg = client(ctx.app, await login(ctx.app, 'h19.mg', PW));
    const foUser = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'h19.fo' } });
    const admin = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    const fs = (await mg.get(`/api/users/${foUser.id}/sessions`).expect(200)).body as { id: string; status: string }[];
    expect(fs.filter((s) => s.status === 'ACTIVE').length).toBeGreaterThanOrEqual(1);
    await mg.get(`/api/users/${admin.id}/sessions`).expect(403);
    const st = client(ctx.app, await login(ctx.app, 'h19.st', PW));
    await st.get(`/api/users/${foUser.id}/sessions`).expect(403);

    // đăng xuất máy khác của chính mình
    const t3 = await loginOn('h19.fo', 'maytinhbang3');
    expect((await pc.post('/api/auth/me/sessions/revoke-others').expect(200)).body.revoked).toBeGreaterThanOrEqual(1);
    await client(ctx.app, t3).get('/api/auth/me').expect(401);
    await pc.get('/api/auth/me').expect(200);

    // khoá tài khoản: mọi phiên đánh dấu thu hồi
    await ctx.http().post(`/api/users/${foUser.id}/lock`).send({ reason: 'Nghỉ việc thử' }).expect(201);
    expect(await ctx.prisma.userSession.count({ where: { userId: foUser.id, revokedAt: null } })).toBe(0);
    await ctx.http().post(`/api/users/${foUser.id}/unlock`).expect(201);
  });

  it('P71: đặt phòng mang UTM (chuẩn hoá, bỏ giá trị rác); chiến dịch + chi phí; lợi nhuận ròng theo kênh / chiến dịch', async () => {
    expect(roi({ gross: 100n, commission: 10n, promoDiscount: 0n, adSpend: 40n })).toMatchObject({ net: 50n, roiBp: 10000 });
    const sa = client(ctx.app, await login(ctx.app, 'h19.sa', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h19.fo', PW));
    await fo.post('/api/marketing/campaigns').send({ code: 'tet-2027', name: 'Tết 2027', propertyId: P }).expect(403);
    await sa.post('/api/marketing/campaigns').send({ code: 'tet-2027', name: 'Tết 2027' }).expect(403); // không phải tài khoản toàn chuỗi
    const c = (await sa.post('/api/marketing/campaigns').send({ code: 'Tet-2027', name: 'Tết 2027', propertyId: P, channel: 'facebook' }).expect(201)).body;
    expect(c.code).toBe('tet-2027');
    await sa.post('/api/marketing/campaigns').send({ code: 'tet-2027', name: 'Trùng', propertyId: P }).expect(409);
    const w = window(2);
    await sa.post(`/api/marketing/campaigns/${c.id}/spends`).send({ spendDate: w.checkIn, amount: '300000' }).expect(200);
    await sa.post(`/api/marketing/campaigns/${c.id}/spends`).send({ spendDate: w.checkIn, amount: '0' }).expect(400);

    const type = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, code: 'TNT' } });
    const h = (await ctx.anon().post('/api/booking/holds').send({ propertyId: P, roomTypeId: type.id, ...w, utmSource: 'Facebook', utmMedium: 'cpc', utmCampaign: 'TET-2027', referralCode: '<script>' }).expect(201)).body;
    const res = await ctx.prisma.reservation.findFirstOrThrow({ where: { code: h.reservationCode } });
    expect(res).toMatchObject({ utmSource: 'facebook', utmMedium: 'cpc', utmCampaign: 'tet-2027', referralCode: null });
    await ctx.anon().post(`/api/booking/holds/${h.holdToken}/confirm`).send({ guest: { fullName: 'Khách Facebook', phone: '0901234567' }, consent: true }).expect(200);

    const rep = (await sa.get(`/api/marketing/roi?from=${w.checkIn}&to=${w.checkIn}&propertyId=${P}`).expect(200)).body;
    const camp = rep.campaigns.find((r: { key: string }) => r.key === 'tet-2027');
    const gross = BigInt(h.total);
    expect(camp).toMatchObject({ bookings: 1, roomNights: 2, gross: gross.toString(), adSpend: '300000', net: (gross - 300000n).toString() });
    expect(rep.channels.find((r: { key: string }) => r.key === 'ads:facebook')).toMatchObject({ adSpend: '300000' });
    expect(BigInt(rep.total.net)).toBe(BigInt(rep.total.gross) - BigInt(rep.total.commission) - 300000n);
    await fo.get('/api/marketing/roi?from=2027-01-01&to=2027-01-31').expect(403);
  });
});
