import { addDays } from '@lc/shared';
import { client, login, makeApp, room, window } from './helpers';

// Phase 155: bộ này kiểm luồng hợp đồng giá / hạn mức cũ; kiểm soát hợp đồng điện tử được kiểm ở hardening-40
process.env.ECONTRACT_GUARD = 'off';

/** LC-SALES B2B: đối tác, hợp đồng giá, allotment có hạn nhả, đặt phòng theo hợp đồng, hoa hồng. */
describe('Kinh doanh B2B', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let sales: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  let acc: ReturnType<typeof client>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let gdn: string; // hạng GDN, 4 phòng
  let bgl: string;
  let taId: string;
  let toId: string;
  let taContract: string;
  let toContract: string;
  let w: { checkIn: string; checkOut: string };

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'sales.gd', fullName: 'Kinh doanh', password: PW, roles: [{ role: 'SALES', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'le.tan.gd2', fullName: 'Lễ tân', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'ke.toan.gd', fullName: 'Kế toán', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: P }] }).expect(201);
    sales = client(ctx.app, await login(ctx.app, 'sales.gd', PW));
    fo = client(ctx.app, await login(ctx.app, 'le.tan.gd2', PW));
    acc = client(ctx.app, await login(ctx.app, 'ke.toan.gd', PW));
    gdn = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, code: 'GDN' } })).id;
    bgl = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, code: 'BGL' } })).id;
    w = window(3);
  });
  afterAll(async () => ctx.app.close());

  it('đối tác và hợp đồng: kiểm tra mã, giá, net không có hoa hồng, đúng cơ sở', async () => {
    await fo.post('/api/sales/agents').send({ code: 'VIETTRAVEL', name: 'Vietravel', kind: 'TA' }).expect(403);
    taId = (await sales.post('/api/sales/agents').send({ code: 'VTR', name: 'Vietravel Phú Quốc', kind: 'TA', taxCode: '0301234567', paymentTermDays: 30 }).expect(201)).body.id;
    toId = (await sales.post('/api/sales/agents').send({ code: 'HANA', name: 'Hana Tour Korea', kind: 'TO' }).expect(201)).body.id;
    await sales.post('/api/sales/agents').send({ code: 'VTR', name: 'Trùng', kind: 'TA' }).expect(409);

    const base = { validFrom: addDays(w.checkIn, -10), validTo: addDays(w.checkIn, 60), cutoffDays: 7 };
    await sales.post(`/api/properties/${P}/contracts`).send({ ...base, agentId: toId, rateType: 'NET', commissionPct: 10, rates: [{ roomTypeId: gdn, rate: '1200000' }] }).expect(400);
    await sales.post(`/api/properties/LE_BOUTIQUE/contracts`).send({ ...base, agentId: toId, rateType: 'NET', rates: [{ roomTypeId: gdn, rate: '1200000' }] }).expect(403);
    await sales.post(`/api/properties/${P}/contracts`).send({ ...base, agentId: toId, rateType: 'NET', rates: [{ roomTypeId: (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: 'LE_LODGE' } })).id, rate: '1' }] }).expect(400);
    const to = await sales.post(`/api/properties/${P}/contracts`).send({ ...base, agentId: toId, rateType: 'NET', rates: [{ roomTypeId: gdn, rate: '1200000' }] }).expect(201);
    toContract = to.body.id;
    expect(to.body.code).toBe(`HANA-GDN-${base.validFrom.slice(0, 4)}`);
    const ta = await sales.post(`/api/properties/${P}/contracts`).send({ ...base, agentId: taId, rateType: 'COMMISSION', commissionPct: 15, rates: [{ roomTypeId: gdn, rate: '1800000' }, { roomTypeId: bgl, rate: '3200000' }] }).expect(201);
    taContract = ta.body.id;
    expect(ta.body).toMatchObject({ commissionBp: 1500, rateType: 'COMMISSION' });
    expect((await fo.get(`/api/properties/${P}/contracts`).expect(200)).body).toHaveLength(2);
  });

  it('allotment: không vượt số phòng thật, kênh online chừa phòng giữ cho đối tác, tự nhả khi qua cut-off', async () => {
    const last = addDays(w.checkOut, -1);
    await sales.put(`/api/contracts/${toContract}/allotments`).send({ roomTypeId: gdn, from: w.checkIn, to: last, rooms: 3 }).expect(200);
    await sales.put(`/api/contracts/${taContract}/allotments`).send({ roomTypeId: gdn, from: w.checkIn, to: last, rooms: 2 }).expect(409); // 3 + 2 > 4 phòng
    await sales.put(`/api/contracts/${taContract}/allotments`).send({ roomTypeId: gdn, from: w.checkIn, to: last, rooms: 1 }).expect(200);
    await sales.put(`/api/contracts/${toContract}/allotments`).send({ roomTypeId: bgl, from: w.checkIn, to: last, rooms: 1 }).expect(400); // chưa có giá
    await sales.put(`/api/contracts/${toContract}/allotments`).send({ roomTypeId: gdn, from: addDays(w.checkIn, -20), to: last, rooms: 1 }).expect(400); // ngoài hạn hợp đồng

    // Online: 4 phòng GDN đều đang giữ cho đối tác nên không bán
    const av = await ctx.anon().get(`/api/booking/availability?propertyId=${P}&checkIn=${w.checkIn}&checkOut=${w.checkOut}`).expect(200);
    expect(av.body.find((t: { roomTypeId: string }) => t.roomTypeId === gdn)).toBeUndefined();
    await ctx.anon().post('/api/booking/holds').send({ propertyId: P, roomTypeId: gdn, ...w }).expect(409);

    const board = await fo.get(`/api/properties/${P}/allotment-board?from=${w.checkIn}&to=${w.checkOut}`).expect(200);
    const cell = board.body.types.find((t: { roomTypeId: string }) => t.roomTypeId === gdn).nights[0];
    expect(cell).toMatchObject({ free: 4, held: 4, publicSellable: 0, allotted: 4, picked: 0 });

    // Qua hạn cut-off (ngày kinh doanh còn dưới 7 ngày trước đêm ở): tự nhả, online bán lại được
    const prop = await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } });
    await ctx.prisma.property.update({ where: { id: P }, data: { businessDate: new Date(`${addDays(w.checkIn, -3)}T00:00:00Z`) } });
    const av2 = await ctx.anon().get(`/api/booking/availability?propertyId=${P}&checkIn=${w.checkIn}&checkOut=${w.checkOut}`).expect(200);
    expect(av2.body.find((t: { roomTypeId: string }) => t.roomTypeId === gdn).available).toBe(4); // cả hai hợp đồng cut-off 7 ngày đều đã nhả
    await ctx.prisma.property.update({ where: { id: P }, data: { businessDate: prop.businessDate } });
  });

  it('đặt phòng theo hợp đồng: lấy giá hợp đồng, trừ allotment, không lấn phần giữ cho đối tác khác', async () => {
    const [g1, g2, g3, b1] = await Promise.all([room(ctx.prisma, P, 'G01'), room(ctx.prisma, P, 'G02'), room(ctx.prisma, P, 'G03'), room(ctx.prisma, P, 'B01')]);
    await acc.post(`/api/contracts/${toContract}/reservations`).send({ guest: { fullName: 'Đoàn Hana' }, ...w, roomIds: [g1.id] }).expect(403);
    const r = await fo.post(`/api/contracts/${toContract}/reservations`).send({ guest: { fullName: 'KIM JI SOO' }, ...w, roomIds: [g1.id, g2.id], agentRef: 'HN-7781' }).expect(201);
    expect(r.body).toMatchObject({ channel: 'TO', agentRef: 'HN-7781', allotment: { covered: true, overNights: [] } });
    expect(r.body.rooms.map((x: { ratePerNight: string }) => x.ratePerNight)).toEqual(['1200000', '1200000']);
    // Còn 2 phòng GDN trống: 1 giữ cho Hana, 1 giữ cho Vietravel; Hana lấy thêm 1 vẫn trong allotment
    await fo.post(`/api/contracts/${toContract}/reservations`).send({ guest: { fullName: 'PARK' }, ...w, roomIds: [g3.id] }).expect(201);
    // Phòng cuối đang giữ cho Vietravel: Hana không lấy được
    const g4 = await room(ctx.prisma, P, 'G04');
    await fo.post(`/api/contracts/${toContract}/reservations`).send({ guest: { fullName: 'LEE' }, ...w, roomIds: [g4.id] }).expect(409);
    const ta = await fo.post(`/api/contracts/${taContract}/reservations`).send({ guest: { fullName: 'Nguyễn Văn Đại Lý' }, ...w, roomIds: [g4.id, b1.id] }).expect(201);
    expect(ta.body.rooms.map((x: { ratePerNight: string }) => x.ratePerNight).sort()).toEqual(['1800000', '3200000']);
    expect(ta.body.allotment.covered).toBe(false); // bungalow ngoài allotment
    const cells = await sales.get(`/api/contracts/${toContract}/allotments?from=${w.checkIn}&to=${w.checkOut}`).expect(200);
    expect(cells.body.cells.every((c: { picked: number; outstanding: number }) => c.picked === 3 && c.outstanding === 0)).toBe(true);
    await sales.put(`/api/contracts/${toContract}/allotments`).send({ roomTypeId: gdn, from: w.checkIn, to: w.checkIn, rooms: 2 }).expect(409); // đã bán 3
    await fo.post(`/api/contracts/${toContract}/reservations`).send({ guest: { fullName: 'X' }, checkIn: addDays(w.checkIn, 80), checkOut: addDays(w.checkIn, 81), roomIds: [g1.id] }).expect(400); // ngoài hạn
  });

  it('hoa hồng: chỉ ghi nhận khi đã trả phòng và quyết toán, tính trên doanh thu phòng net, chi một lần', async () => {
    const res = await ctx.prisma.reservation.findFirstOrThrow({ where: { contractId: taContract }, include: { folios: true } });
    const toRes = await ctx.prisma.reservation.findFirstOrThrow({ where: { contractId: toContract }, include: { folios: true } });
    await acc.post(`/api/properties/${P}/commissions/accrue`).expect(200).expect((r) => expect(r.body.accrued).toBe(0)); // chưa trả phòng
    const line = (folioId: string, department: string, net: bigint) =>
      ctx.prisma.folioLine.create({ data: { folioId, propertyId: P, businessDate: new Date(`${w.checkIn}T00:00:00Z`), department, usaliDept: 'ROOMS', revenueAccount: '5113', description: 'Test', net, serviceCharge: net / 20n, vat: 0n, gross: net + net / 20n, serviceChargeBp: 500, vatBp: 0 } });
    for (const r of [res, toRes]) {
      await line(r.folios[0].id, 'ROOM', 3_000_000n);
      await line(r.folios[0].id, 'FB_FOOD', 500_000n); // không tính hoa hồng
      await ctx.prisma.reservation.update({ where: { id: r.id }, data: { status: 'CHECKED_OUT' } });
    }
    await acc.post(`/api/properties/${P}/commissions/accrue`).expect(200).expect((r) => expect(r.body.accrued).toBe(0)); // folio còn mở
    await ctx.prisma.folio.updateMany({ where: { reservationId: { in: [res.id, toRes.id] } }, data: { status: 'CLOSED' } });
    await sales.post(`/api/properties/${P}/commissions/accrue`).expect(403);
    const a = await acc.post(`/api/properties/${P}/commissions/accrue`).expect(200);
    expect(a.body).toMatchObject({ accrued: 1, items: [{ reservation: res.code, base: '3000000', amount: '450000' }] }); // hợp đồng net không có hoa hồng
    expect((await acc.post(`/api/properties/${P}/commissions/accrue`).expect(200)).body.accrued).toBe(0);

    const list = await sales.get(`/api/properties/${P}/commissions?status=ACCRUED`).expect(200);
    expect(list.body).toHaveLength(1);
    const id = list.body[0].id;
    await sales.post(`/api/properties/${P}/commissions/pay`).send({ ids: [id], paidRef: 'UNC-001' }).expect(403);
    const paid = await acc.post(`/api/properties/${P}/commissions/pay`).send({ ids: [id], paidRef: 'UNC-001' }).expect(200);
    expect(paid.body).toMatchObject({ paid: 1, total: '450000' });
    await acc.post(`/api/properties/${P}/commissions/pay`).send({ ids: [id], paidRef: 'UNC-002' }).expect(409);
    await ctx.http().post(`/api/commissions/${id}/void`).send({ reason: 'Nhầm lẫn (ghi rõ lý do)' }).expect(409);
    const csv = await acc.get(`/api/properties/${P}/commissions.csv`).expect(200);
    expect(csv.text).toContain('VTR,Vietravel Phú Quốc');
    expect(csv.text).toContain('3000000,15,450000,Đã chi,UNC-001');
  });

  it('hợp đồng mua đứt (hard block): không tự nhả, chỉ quản lý nhả bớt có lý do, phòng không dùng tính tiền đối tác', async () => {
    await ctx.http().post('/api/users').send({ username: 'ql.gd', fullName: 'Quản lý', password: PW, roles: [{ role: 'MANAGER', propertyId: P }] }).expect(201);
    const mgr = client(ctx.app, await login(ctx.app, 'ql.gd', PW));
    const w2 = window(2);
    const hard = await sales.post(`/api/properties/${P}/contracts`).send({ agentId: toId, code: 'HANA-GDN-HARD', rateType: 'NET', allotmentKind: 'HARD', validFrom: addDays(w2.checkIn, -5), validTo: addDays(w2.checkIn, 30), cutoffDays: 7, rates: [{ roomTypeId: bgl, rate: '2500000' }] }).expect(201);
    expect(hard.body.allotmentKind).toBe('HARD');
    const id = hard.body.id;
    await sales.put(`/api/contracts/${id}/allotments`).send({ roomTypeId: bgl, from: w2.checkIn, to: addDays(w2.checkOut, -1), rooms: 2 }).expect(200);
    const sellable = async () => (await ctx.anon().get(`/api/booking/availability?propertyId=${P}&checkIn=${w2.checkIn}&checkOut=${w2.checkOut}`).expect(200)).body.find((t: { roomTypeId: string }) => t.roomTypeId === bgl)?.available ?? 0;
    expect(await sellable()).toBe(0);

    // Qua cut-off vẫn giữ nguyên
    const prop = await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } });
    const setBd = (d: string) => ctx.prisma.property.update({ where: { id: P }, data: { businessDate: new Date(`${d}T00:00:00Z`) } });
    await setBd(addDays(w2.checkIn, -2));
    expect(await sellable()).toBe(0);

    // Nhả bớt: kinh doanh không được, quản lý phải có lý do
    const body = { roomTypeId: bgl, from: w2.checkIn, to: addDays(w2.checkOut, -1), rooms: 1 };
    await sales.put(`/api/contracts/${id}/allotments`).send(body).expect(403);
    await mgr.put(`/api/contracts/${id}/allotments`).send(body).expect(400);
    await mgr.put(`/api/contracts/${id}/allotments`).send({ ...body, reason: 'Đối tác xin nhả, GM đồng ý qua email' }).expect(200);
    expect(await sellable()).toBe(1);

    // Đối tác dùng 1 phòng đêm đầu; sau khi các đêm đã qua: bảng kê tính 1 đêm không dùng (đêm thứ hai)
    const b2 = await room(ctx.prisma, P, 'B02');
    await fo.post(`/api/contracts/${id}/reservations`).send({ guest: { fullName: 'Đoàn Hana' }, checkIn: w2.checkIn, checkOut: addDays(w2.checkIn, 1), roomIds: [b2.id] }).expect(201);
    await setBd(w2.checkOut);
    const st = await acc.get(`/api/contracts/${id}/hard-block-statement?from=${w2.checkIn}&to=${w2.checkOut}`).expect(200);
    expect(st.body).toMatchObject({ unusedNights: 1, total: '2500000', lines: [{ night: addDays(w2.checkIn, 1), rooms: 1, used: 0, unused: 1, amount: '2500000' }] });
    await mgr.put(`/api/contracts/${id}/allotments`).send({ ...body, rooms: 0, reason: 'Nhả đêm đã qua' }).expect(409);
    await acc.get(`/api/contracts/${taContract}/hard-block-statement?from=${w2.checkIn}&to=${w2.checkOut}`).expect(400);
    await ctx.prisma.property.update({ where: { id: P }, data: { businessDate: prop.businessDate } });
  });
});
