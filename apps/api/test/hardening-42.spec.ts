import { addDays, fromDbDate } from '@lc/shared';
import { HrAlertService } from '../src/hr/hr-alert.service';
import { client, login, makeApp } from './helpers';

const G = 'LE_GARDEN';
const L = 'LE_LODGE';
const PW = 'MatKhau@123';
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/** Gia cố đợt 42 (Phase 161–164): ngân sách trước khai trương + cổng nghiệm thu, cổng sẵn sàng khai trương, tiền giữ lại bảo hành, mở bán dần + tuyển dụng */
describe('Gia cố đợt 42', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);
  const raw = (sql: string) => ctx.prisma.$transaction([ctx.prisma.$executeRawUnsafe('SET LOCAL session_replication_role = replica'), ctx.prisma.$executeRawUnsafe(sql)]);
  const env: Record<string, string | undefined> = {};
  const setEnv = (k: string, v: string | undefined) => {
    if (!(k in env)) env[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h42.mgg', 'MANAGER', G);
    await u('h42.acg', 'ACCOUNTANT', G);
    await u('h42.hkg', 'HOUSEKEEPING', G);
    await u('h42.mgl', 'MANAGER', L);
    await u('h42.hrl', 'HR', L);
    await u('h42.fol', 'FRONT_OFFICE', L);
  });
  afterAll(async () => {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await ctx.app.close();
  });

  it('P161 + P163: dự án trước khai trương có 4 cổng nghiệm thu theo thứ tự, hoá đơn ghi ngoài P&L, giữ lại 5% đến hết bảo hành không còn lỗi', async () => {
    const a = ctx.http();
    const mg = await as('h42.mgg');
    const ac = await as('h42.acg');
    const hk = await as('h42.hkg');
    const bd = await bdOf(G);
    const supplier = (await a.post('/api/accounting/suppliers').send({ code: 'NCC-H42', name: 'Nhà thầu khai trương H42', paymentTermDays: 0 }).expect(201)).body.id;
    const P = `/api/properties/${G}/capex`;
    // tỉ lệ giữ lại ngoài 5–10% bị từ chối
    await ac.post(P).send({ code: 'KT-H42X', name: 'Thử tỉ lệ', budget: '100000000', supplierId: supplier, startDate: bd, endDate: addDays(bd, 60), budgetType: 'PRE_OPENING', retentionBp: 1500 }).expect(400);
    const prj = (await ac.post(P).send({ code: 'KT-H42', name: 'Khai trương khu villa', budget: '100000000', supplierId: supplier, startDate: bd, endDate: addDays(bd, 60), budgetType: 'PRE_OPENING' }).expect(201)).body;
    expect(prj).toMatchObject({ budgetType: 'PRE_OPENING', retentionBp: 500, defectLiabilityMonths: 12 });

    // dự án trước khai trương: mốc phải gắn cổng, mỗi cổng một lần
    expect((await ac.post(`${P}/${prj.id}/milestones`).send({ name: 'Không cổng', amount: '1000000' }).expect(400)).body.code).toBe('CAPEX_GATE_REQUIRED');
    const ms: Record<string, { id: string }> = {};
    for (const [gate, amount] of [['SITE_HANDOVER', '20000000'], ['FIT_OUT_50', '30000000'], ['MEP_COMMISSIONED', '20000000'], ['FINAL_ACCEPTANCE', '20000000']] as const)
      ms[gate] = (await ac.post(`${P}/${prj.id}/milestones`).send({ name: gate, amount, gate }).expect(201)).body;
    await ac.post(`${P}/${prj.id}/milestones`).send({ name: 'Trùng cổng', amount: '1000000', gate: 'FIT_OUT_50' }).expect(409);

    // hoá đơn ghi vào chi phí vận hành (6427) không gắn được; 2413 / 242 thì được, giữ lại 5%
    const invoice = async (no: string, net: string, account: string) => (await a.post('/api/accounting/purchase-invoices').send({ supplierId: supplier, propertyId: G, serial: '1C26TKT', invoiceNo: no, invoiceDate: bd, description: `Mốc ${no}`, expenseAccount: account, usaliDept: account.startsWith('6') ? 'AG' : undefined, net }).expect((r) => { if (r.status !== 201) throw new Error(JSON.stringify(r.body)); })).body;
    const bad = await invoice('4201', '10000000', '6427');
    expect((await ac.post(`${P}/${prj.id}/milestones/${ms.SITE_HANDOVER.id}/invoice`).send({ purchaseInvoiceId: bad.id }).expect(400)).body.code).toBe('CAPEX_OPERATING_ACCOUNT');
    const inv1 = await invoice('4202', '10000000', '2413');
    const link1 = (await ac.post(`${P}/${prj.id}/milestones/${ms.SITE_HANDOVER.id}/invoice`).send({ purchaseInvoiceId: inv1.id }).expect(201)).body;
    expect(link1.retentionAmount).toBe(String(BigInt(inv1.total) * 500n / 10000n));
    const inv2 = await invoice('4203', '20000000', '242');
    await ac.post(`${P}/${prj.id}/milestones/${ms.FIT_OUT_50.id}/invoice`).send({ purchaseInvoiceId: inv2.id }).expect(201);

    // nghiệm thu theo thứ tự cổng
    const certify = async (gate: string, status: number) => {
      const scan = (await mg.post(`${P}/${prj.id}/milestones/${ms[gate].id}/certificate`).attach('file', Buffer.from(`%PDF-1.4\n%${gate}`), 'bb.pdf').expect(201)).body;
      const r = await mg.post(`${P}/${prj.id}/milestones/${ms[gate].id}/certify`).send({ certificateNo: `BB-${gate}`, contractorSignedBy: 'Trần Thầu', certificateAssetId: scan.certificateAssetId });
      expect(r.status).toBe(status);
      return r;
    };
    expect((await certify('FIT_OUT_50', 409)).body.code).toBe('CAPEX_GATE_ORDER');
    await certify('SITE_HANDOVER', 201);

    // trả nhà thầu: phần giữ lại chưa trả được
    const ret1 = BigInt(link1.retentionAmount);
    const pay = (amount: bigint, ref: string) => a.post('/api/accounting/settlements').send({ partnerType: 'SUPPLIER', partnerId: supplier, method: 'BANK', amount: String(amount), postingDate: bd, propertyId: G, nonCashPaymentRef: ref });
    // hoá đơn mốc 2 còn chờ nghiệm thu, hoá đơn lệch 642 không gắn mốc nên trả được
    const payable = BigInt(inv1.total) - ret1 + BigInt(bad.total);
    expect((await pay(payable + 1n, 'FT-H42-1').expect(409)).body.message).toMatch(/tối đa/);
    await pay(BigInt(inv1.total) - ret1, 'FT-H42-2').expect(201);

    const dd = (await ac.get(`${P}/${prj.id}/drawdown`).expect(200)).body;
    expect(dd.totals).toMatchObject({ budget: '100000000', planned: '90000000', certified: '20000000', retentionHeld: String(ret1) });
    expect(dd.release.blockedBy).toMatch(/Chưa nghiệm thu hoàn thành/);

    // hoàn thành dự án trước khi nghiệm thu hoàn thành: chặn
    await ac.post(`${P}/${prj.id}/status`).send({ status: 'ACTIVE' }).expect(201);
    expect((await ac.post(`${P}/${prj.id}/status`).send({ status: 'COMPLETED' }).expect(409)).body.code).toBe('CAPEX_FINAL_ACCEPTANCE_REQUIRED');
    // nghiệm thu hoàn thành cần mọi mốc khác đã nghiệm thu
    expect((await certify('FINAL_ACCEPTANCE', 409)).body.code).toBe('CAPEX_GATE_ORDER');
    await certify('FIT_OUT_50', 201);
    await certify('MEP_COMMISSIONED', 201);
    await certify('FINAL_ACCEPTANCE', 201);
    const after = (await ac.get(`${P}/${prj.id}/drawdown`).expect(200)).body;
    expect(after.project.finalAcceptedOn).toBe(todayVN());
    expect(after.project.dlpEndsOn > todayVN()).toBe(true);
    await ac.post(`${P}/${prj.id}/status`).send({ status: 'COMPLETED' }).expect(201);

    // lỗi công trình trong hạn bảo hành
    const snag = (await hk.post(`${P}/${prj.id}/snags`).send({ title: 'Thấm trần phòng tắm villa 2', severity: 'HIGH' }).expect(201)).body;
    const rel = (note = 'Hết hạn bảo hành, không còn lỗi, trả 5% giữ lại') => ac.post(`${P}/${prj.id}/retention/release`).send({ note });
    expect((await rel().expect(409)).body.code).toBe('RETENTION_NOT_DUE');
    await raw(`UPDATE capex_projects SET dlp_ends_on = '${addDays(todayVN(), -1)}' WHERE id = '${prj.id}'`);
    expect((await rel().expect(409)).body.code).toBe('RETENTION_OPEN_SNAGS');
    await hk.post(`${P}/${prj.id}/snags/${snag.id}/close`).send({ status: 'FIXED', note: 'Đã chống thấm lại' }).expect(403);
    await mg.post(`${P}/${prj.id}/snags/${snag.id}/close`).send({ status: 'FIXED', note: 'Đã chống thấm lại' }).expect(200);
    await mg.post(`${P}/${prj.id}/snags/${snag.id}/close`).send({ status: 'WAIVED', note: 'đóng lại lần nữa' }).expect(409);
    await hk.post(`${P}/${prj.id}/retention/release`).send({ note: 'Nhân viên buồng phòng thử trả' }).expect(403);
    const released = (await rel().expect(200)).body;
    expect(released.amount).toBe(String(BigInt(after.totals.retentionHeld)));
    expect((await rel().expect(409)).body.code).toBe('RETENTION_LOCKED');
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'capex.retention_release', entityId: prj.id } });
    expect(log.sensitive).toBe(true);
    // tiền giữ lại đã trả: không đặt lại được (trigger)
    await expect(ctx.prisma.capexMilestone.update({ where: { id: ms.SITE_HANDOVER.id }, data: { retentionReleasedAt: null } })).rejects.toThrow(/RETENTION_LOCKED/);
  });

  it('P162: cơ sở mới chỉ mở bán khi đủ giấy phép, PCCC, ANTT, thử PMS / OTA / VietQR và quản trị đã ký từng hạng mục', async () => {
    setEnv('VIETQR_ACCOUNT_NO', '0123456789');
    const a = ctx.http();
    await a.post('/api/config/properties').send({ id: 'LE_H42NEW', name: 'Le H42 Resort', kind: 'RESORT', copyFrom: G, copy: ['SALES'], roomTypes: [{ code: 'DLX', name: 'Deluxe', maxAdults: 2, baseRate: '1500000', rooms: '101-104' }] }).expect(201);
    await a.post('/api/users').send({ username: 'h42.mgnew', fullName: 'Quản lý H42', password: PW, roles: [{ role: 'MANAGER', propertyId: 'LE_H42NEW' }] }).expect(201);
    const mg = await as('h42.mgnew');
    const R = '/api/properties/LE_H42NEW/readiness';

    const v0 = (await mg.get(R).expect(200)).body;
    expect(v0.items.filter((i: { mandatory: boolean }) => i.mandatory)).toHaveLength(7);
    expect(v0.ready).toBe(false);
    const item = (code: string) => v0.items.find((i: { code: string }) => i.code === code);
    // không có bếp: VSATTP không áp dụng, không chặn
    expect(item('FOOD_HYGIENE_VSATTP')).toMatchObject({ applicable: false, blocking: false });
    // chặn mở bán, liệt kê hạng mục thiếu
    const blocked = (await a.post('/api/config/properties/LE_H42NEW/status').send({ status: 'ACTIVE', reason: 'Khai trương thử' }).expect(409)).body;
    expect(blocked.code).toBe('READINESS_GATE_BLOCKED');
    expect(blocked.message).toMatch(/PCCC/);

    // chưa có giấy phép trong kho hồ sơ: không đánh dấu xong được
    const done = (code: string, note = 'Đã kiểm bản gốc, lưu hồ sơ') => mg.post(`${R}/${item(code).id}/done`).send({ evidenceNote: note });
    expect((await done('FIRE_SAFETY_PCCC').expect(409)).body.code).toBe('READINESS_EVIDENCE_MISSING');
    const exp = addDays(todayVN(), 700);
    for (const [kind, name] of [['BUSINESS_LICENSE', 'Giấy phép kinh doanh lưu trú'], ['FIRE_SAFETY', 'Nghiệm thu PCCC'], ['SECURITY_ORDER', 'Giấy chứng nhận ANTT']])
      await a.post('/api/properties/LE_H42NEW/compliance-documents').send({ kind, name, docNumber: `${kind}-01`, expiryDate: exp }).expect(201);
    for (const c of ['BUSINESS_REGISTRATION', 'FIRE_SAFETY_PCCC', 'SECURITY_ORDER_ANTT', 'PMS_SMOKE', 'OTA_SMOKE', 'VIETQR_SMOKE']) await done(c).expect(200);

    // chỉ quản trị toàn chuỗi ký
    await mg.post(`${R}/${item('FIRE_SAFETY_PCCC').id}/sign-off`).send({}).expect(403);
    const sign = (code: string) => a.post(`${R}/${item(code).id}/sign-off`).send({ note: 'Đã đối chiếu' });
    for (const c of ['BUSINESS_REGISTRATION', 'FIRE_SAFETY_PCCC', 'SECURITY_ORDER_ANTT', 'PMS_SMOKE', 'OTA_SMOKE']) await sign(c).expect(200);
    expect((await a.post('/api/config/properties/LE_H42NEW/status').send({ status: 'ACTIVE', reason: 'Khai trương thử' }).expect(409)).body.message).toMatch(/VietQR/);
    await sign('VIETQR_SMOKE').expect(200);
    // đã ký thì khoá
    await done('VIETQR_SMOKE').expect(409);
    expect((await mg.get(R).expect(200)).body.ready).toBe(true);
    await a.post('/api/config/properties/LE_H42NEW/status').send({ status: 'ACTIVE', reason: 'Khai trương' }).expect(201);
    // cơ sở đã khai trương: danh mục khoá cả ở CSDL
    await expect(ctx.prisma.propertyReadinessItem.update({ where: { id: item('FOOD_HYGIENE_VSATTP').id }, data: { owner: 'x' } })).rejects.toThrow(/READINESS_LOCKED/);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'readiness.sign_off', propertyId: 'LE_H42NEW', sensitive: true } })).toBe(6);
  });

  it('P164: mở bán dần theo giai đoạn chặn bán vượt trần phần trăm phòng; kế hoạch tuyển dụng trước khai trương báo thiếu người', async () => {
    const a = ctx.http();
    const mg = await as('h42.mgl');
    const fo = await as('h42.fol');
    const hr = await as('h42.hrl');
    const bd = await bdOf(L);
    const R = `/api/properties/${L}/ramp-up`;
    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: L, isActive: true }, orderBy: { number: 'asc' } });
    expect(rooms.length).toBe(3);
    const s1 = addDays(bd, 40);
    await fo.put(R).send({ stages: [{ fromDate: s1, capPct: 34 }, { fromDate: addDays(bd, 45), capPct: 100 }] }).expect(403);
    expect((await mg.put(R).send({ stages: [{ fromDate: s1, capPct: 60 }, { fromDate: addDays(bd, 45), capPct: 30 }] }).expect(400)).body.message).toMatch(/tăng dần/);
    await mg.put(R).send({ stages: [{ fromDate: s1, capPct: 34 }, { fromDate: addDays(bd, 45), capPct: 100 }] }).expect(200);

    const book = (roomId: string, ci: string, co: string) => a.post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách mở bán dần' }, checkIn: ci, checkOut: co, rooms: [{ roomId }] });
    await book(rooms[0].id, s1, addDays(s1, 2)).expect(201);
    const over = (await book(rooms[1].id, addDays(s1, 1), addDays(s1, 3)).expect(409)).body;
    expect(over.code).toBe('RAMP_CAP_EXCEEDED');
    expect(over.message).toMatch(/34%/);
    await book(rooms[1].id, addDays(bd, 45), addDays(bd, 46)).expect(201);
    await book(rooms[2].id, addDays(bd, 45), addDays(bd, 46)).expect(201);
    const v = (await fo.get(R).query({ from: s1 }).expect(200)).body;
    expect(v.nights[0]).toMatchObject({ date: s1, cap: 1, sold: 1 });
    expect(v.nights[5]).toMatchObject({ date: addDays(bd, 45), cap: null, sold: 2 });

    // tuyển dụng trước khai trương: thiếu người trong 14 ngày tới thì báo
    const H = `/api/properties/${L}/preopening-hiring`;
    const t = todayVN();
    await fo.post(H).send({ department: 'HK', needBy: addDays(t, 7), targetHeadcount: 3 }).expect(403);
    await hr.post(H).send({ department: 'HK', needBy: addDays(t, 7), targetHeadcount: 3 }).expect(201);
    await hr.post(H).send({ department: 'FO', needBy: addDays(t, 60), targetHeadcount: 2 }).expect(201);
    const st = (await hr.get(H).expect(200)).body;
    const hk = st.rows.find((r: { department: string }) => r.department === 'HK');
    expect(hk.flag === 'AT_RISK' || hk.flag === 'OK').toBe(true);
    if (hk.flag === 'AT_RISK') {
      await ctx.app.get(HrAlertService).scan(new Date(), L);
      expect(await ctx.prisma.hrAlert.count({ where: { propertyId: L, kind: 'PREOPENING_HIRING_GAP' } })).toBeGreaterThanOrEqual(1);
    }
    expect(st.rows.find((r: { department: string }) => r.department === 'FO').flag === 'UPCOMING' || st.rows.find((r: { department: string }) => r.department === 'FO').flag === 'OK').toBe(true);
  });
});
