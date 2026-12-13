import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { AuditService } from '../src/common/audit.service';
import { MaintenanceWindowService } from '../src/security/maintenance-window';
import { client, login, makeApp, window } from './helpers';

// Phase 155: hợp đồng giá mới chờ hợp đồng điện tử ký đủ; bộ này kiểm hạn mức tín dụng tổng nên tắt kiểm soát đó (kiểm ở hardening-40)
process.env.ECONTRACT_GUARD = 'off';

const L = 'LE_LODGE';
const G = 'LE_GARDEN';
const J = 'LE_JARDIN';
const PW = 'MatKhau@123';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const binary = (res: any, cb: (e: Error | null, b: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

/** Gia cố đợt 38 (Phase 145–148): bảo trì chỉ đọc, dư nợ tín dụng tổng, danh mục quy chuẩn thương hiệu, lợi nhuận góp theo phân khúc */
describe('Gia cố đợt 38', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);
  const freeRooms = async (p: string, checkIn: string, checkOut: string) => {
    const g = (await ctx.http().get(`/api/properties/${p}/grid?from=${checkIn}&to=${checkOut}`).expect(200)).body;
    const ids = (g.rooms as { id: string; nights: { state: string }[] }[]).filter((r) => r.nights.every((n) => n.state === 'FREE')).map((r) => r.id);
    return ctx.prisma.room.findMany({ where: { id: { in: ids }, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true } }, orderBy: { number: 'asc' } });
  };

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h38.ac', 'ACCOUNTANT', null);
    await u('h38.mg', 'MANAGER', null);
    await u('h38.mgl', 'MANAGER', L);
    await u('h38.stl', 'STOREKEEPER', L);
    await u('h38.fol', 'FRONT_OFFICE', L);
    await u('h38.saj', 'SALES', J);
    await u('h38.foj', 'FRONT_OFFICE', J);
    await u('h38.acg', 'ACCOUNTANT', G);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('P146: dư nợ tổng = công nợ chưa thu + khách đang ở + đặt phòng sắp tới; vượt hạn mức chặn đặt phòng trả sau; cọc, nộp trước, quản trị cho vượt mở lại', async () => {
    const a = ctx.http();
    const bd = await bdOf(G);
    const co = (await a.post('/api/ar/companies').send({ code: 'CTY-H38', name: 'Công ty H38', taxCode: '0312345638', paymentTermDays: 30, creditLimit: '3000000' }).expect(201)).body;
    const w = window(2);
    const rooms = await freeRooms(G, w.checkIn, w.checkOut);
    expect(rooms.length).toBeGreaterThanOrEqual(4);
    const contract = (await a.post(`/api/properties/${G}/contracts`).send({ agentId: co.id, rateType: 'NET', validFrom: addDays(w.checkIn, -5), validTo: addDays(w.checkIn, 30), cutoffDays: 0, rates: [...new Set(rooms.map((r) => r.roomTypeId))].map((roomTypeId) => ({ roomTypeId, rate: '1000000' })) }).expect(201)).body;
    const book = (name: string, roomId: string, stay = w) => a.post(`/api/contracts/${contract.id}/reservations`).send({ guest: { fullName: name }, ...stay, roomIds: [roomId] });

    const r1 = (await book('Khách H38 1', rooms[0].id).expect(201)).body;
    const ex1 = (await a.get(`/api/ar/accounts/${co.id}/exposure`).expect(200)).body;
    expect(ex1).toMatchObject({ ar: '0', inHouse: '0', future: '2000000', total: '2000000', available: '1000000', status: 'OK' });
    expect(ex1.reservations).toEqual([expect.objectContaining({ id: r1.id, unpostedNights: 2, future: '2000000' })]);

    // đặt thêm 2 đêm: 4 triệu > hạn mức 3 triệu -> chặn, không tạo đặt phòng
    const over = (await book('Khách H38 2', rooms[1].id).expect(409)).body;
    expect(over.code).toBe('CREDIT_EXPOSURE_EXCEEDED');
    expect(over.message).toMatch(/vượt hạn mức tín dụng/);
    expect(over.exposure).toMatchObject({ total: '4000000', limit: '3000000', future: '4000000' });
    expect(await ctx.prisma.reservation.count({ where: { guest: { fullName: 'Khách H38 2' } } })).toBe(0);

    // thu cọc trên đặt phòng 1: phần sắp tới giảm, đặt được
    await a.post(`/api/folios/${r1.folios[0].id}/payments`).send({ method: 'CASH', amount: '1500000' }).expect(201);
    expect((await a.get(`/api/ar/accounts/${co.id}/exposure`).expect(200)).body).toMatchObject({ future: '500000', total: '500000' });
    await book('Khách H38 2', rooms[1].id).expect(201);
    const list = (await a.get('/api/ar/credit-exposure').expect(200)).body;
    expect(list.items.find((x: { id: string }) => x.id === co.id)).toMatchObject({ total: '2500000', status: 'WARN', usedBp: 8333 });

    // đối tác nộp trước (phiếu thu chưa cấn trừ) bù vào dư nợ
    await book('Khách H38 3', rooms[2].id).expect(409);
    await a.post('/api/ar/receipts').send({ agentId: co.id, propertyId: G, method: 'BANK', amount: '1500000', date: bd }).expect(201);
    expect((await a.get(`/api/ar/accounts/${co.id}/exposure`).expect(200)).body).toMatchObject({ ar: '-1500000', unapplied: '1500000', total: '1000000' });
    await book('Khách H38 3', rooms[2].id).expect(201);
    expect((await a.get(`/api/ar/accounts/${co.id}/exposure`).expect(200)).body).toMatchObject({ total: '3000000', available: '0', status: 'WARN' });

    // quản trị cho vượt có thời hạn: đặt được, gỡ thì chặn lại
    await book('Khách H38 4', rooms[3].id).expect(409);
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    await a.post(`/api/ar/accounts/${co.id}/credit-override`).send({ until: addDays(today, 3), reason: 'Đối tác cam kết chuyển khoản trong tuần' }).expect(201);
    await book('Khách H38 4', rooms[3].id).expect(201);
    await a.delete(`/api/ar/accounts/${co.id}/credit-override`).expect(200);
    expect((await a.get(`/api/ar/accounts/${co.id}/exposure`).expect(200)).body).toMatchObject({ total: '5000000', status: 'OVER' });

    // quyền: kế toán một cơ sở không xem được dư nợ toàn chuỗi; kế toán cấp chuỗi xem được
    await (await as('h38.acg')).get('/api/ar/credit-exposure').expect(403);
    await (await as('h38.ac')).get(`/api/ar/accounts/${co.id}/exposure`).expect(200);
    // đối tác không đặt hạn mức: không chặn
    const free = (await a.post('/api/ar/companies').send({ code: 'CTY-H38B', name: 'Công ty H38 không hạn mức', taxCode: '0312345639', paymentTermDays: 30 }).expect(201)).body;
    expect((await a.get(`/api/ar/accounts/${free.id}/exposure`).expect(200)).body).toMatchObject({ status: 'NO_LIMIT', total: '0' });
  });

  it('P147: danh mục quy chuẩn có phiên bản, không sửa được bản đã lưu; yêu cầu mua cho dự án cải tạo lệch quy chuẩn phải ghi lý do và người có quyền duyệt lệch', async () => {
    const a = ctx.http();
    const mgl = await as('h38.mgl');
    const stl = await as('h38.stl');
    const spec = { code: 'LIN-SHEET-K-T300', category: 'LINEN', name: 'Ga giường King T300', specText: 'Cotton sateen 300 sợi, trắng, 2m4 x 2m6, bo chun 35cm', attributes: [{ key: 'Mật độ sợi', value: 'T300' }, { key: 'Kích thước', value: '240x260' }] };
    await mgl.post('/api/brand-specs').send(spec).expect(403);
    await stl.post('/api/brand-specs').send(spec).expect(403);
    await a.post('/api/brand-specs').send({ ...spec, code: 'lin sheet' }).expect(400);
    await a.post('/api/brand-specs').send({ ...spec, attributes: [{ key: 'A', value: '1' }, { key: 'A', value: '2' }] }).expect(400);
    const v1 = (await a.post('/api/brand-specs').send(spec).expect(201)).body;
    expect(v1).toMatchObject({ code: 'LIN-SHEET-K-T300', version: 1, status: 'ACTIVE' });
    expect((await a.post('/api/brand-specs').send(spec).expect(409)).body.code).toBe('BRAND_SPEC_EXISTS');

    // bản đã lưu không sửa / xoá được (trigger)
    await expect(ctx.prisma.brandSpec.update({ where: { id: v1.id }, data: { specText: 'Cotton thường 200 sợi bất kỳ' } })).rejects.toThrow(/BRAND_SPEC_LOCKED/);
    await expect(ctx.prisma.brandSpec.delete({ where: { id: v1.id } })).rejects.toThrow(/BRAND_SPEC_LOCKED/);

    const item = (code: string, name: string) => a.post('/api/stock-items').send({ code, name, unit: 'cái', group: 'AMENITY', inventoryAccount: '153' }).expect(201).then((r) => r.body.id as string);
    const onSpec = await item('H38-GA-T300', 'Ga King T300 chuẩn');
    const offSpec = await item('H38-GA-T200', 'Ga King T200 hàng chợ');
    const plain = await item('H38-KHAN-LAU', 'Khăn lau bếp');
    await a.put(`/api/stock-items/${onSpec}/spec`).send({ brandSpecCode: 'LIN-NOT-EXIST' }).expect(400);
    expect((await a.put(`/api/stock-items/${onSpec}/spec`).send({ brandSpecCode: 'LIN-SHEET-K-T300' }).expect(200)).body).toMatchObject({ brandSpecCode: 'LIN-SHEET-K-T300', specCategory: 'LINEN' });
    await a.put(`/api/stock-items/${offSpec}/spec`).send({ specCategory: 'LINEN' }).expect(200);
    await mgl.put(`/api/stock-items/${plain}/spec`).send({ specCategory: 'LINEN' }).expect(403);

    const catalog = (await stl.get('/api/brand-specs').expect(200)).body;
    expect(catalog.find((s: { id: string }) => s.id === v1.id).items.map((i: { id: string }) => i.id)).toEqual([onSpec]);

    const bd = await bdOf(L);
    const capex = await ctx.prisma.capexProject.create({ data: { propertyId: L, code: 'H38-RENO', name: 'Cải tạo tầng 2 H38', budget: 500000000n, startDate: toDbDate(bd), endDate: toDbDate(addDays(bd, 60)), status: 'ACTIVE', createdBy: 'admin' } });
    const closed = await ctx.prisma.capexProject.create({ data: { propertyId: L, code: 'H38-DONE', name: 'Dự án đã xong H38', budget: 1000000n, startDate: toDbDate(addDays(bd, -60)), endDate: toDbDate(bd), status: 'COMPLETED', createdBy: 'admin' } });
    const lines = [{ itemId: onSpec, qty: '20', estPrice: '350000' }, { itemId: offSpec, qty: '10', estPrice: '150000' }, { itemId: plain, qty: '5', estPrice: '20000' }];
    const pr = (extra: object) => stl.post('/api/purchase-requests').send({ propertyId: L, department: 'ROOMS', lines, ...extra });

    const blocked = (await pr({ capexProjectId: capex.id }).expect(409)).body;
    expect(blocked.code).toBe('OFF_SPEC_ITEMS');
    expect(blocked.items.map((i: { itemId: string }) => i.itemId)).toEqual([offSpec]);
    expect(blocked.message).toMatch(/H38-GA-T200/);
    expect((await pr({ capexProjectId: closed.id, offSpecReason: 'Hết mẫu chuẩn, nhà cung cấp hẹn tháng sau' }).expect(409)).body.code).toBe('CAPEX_CLOSED');
    await pr({ capexProjectId: capex.id, offSpecReason: 'ngắn' }).expect(400);
    const reno = (await pr({ capexProjectId: capex.id, offSpecReason: 'Hết mẫu T300, dùng tạm 10 bộ T200 cho phòng mẫu' }).expect(201)).body;
    expect(reno).toMatchObject({ capexProjectId: capex.id, offSpecLines: 1, offSpecReason: 'Hết mẫu T300, dùng tạm 10 bộ T200 cho phòng mẫu' });
    const byItem = new Map((reno.lines as { itemId: string; specStatus: string; brandSpecId: string | null }[]).map((l) => [l.itemId, l]));
    expect(byItem.get(onSpec)).toMatchObject({ specStatus: 'ON_SPEC', brandSpecId: v1.id });
    expect(byItem.get(offSpec)).toMatchObject({ specStatus: 'OFF_SPEC', brandSpecId: null });
    expect(byItem.get(plain)).toMatchObject({ specStatus: 'NOT_GOVERNED' });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'purchase_request.off_spec', entityId: reno.id } })).toBe(1);

    // quản lý cơ sở không duyệt được yêu cầu lệch quy chuẩn của dự án cải tạo; quản trị duyệt (ghi người duyệt lệch)
    const denied = (await mgl.post(`/api/purchase-requests/${reno.id}/decide`).send({ decision: 'APPROVE' }).expect(403)).body;
    expect(denied.code).toBe('OFF_SPEC_WAIVER_REQUIRED');
    const ok = (await a.post(`/api/purchase-requests/${reno.id}/decide`).send({ decision: 'APPROVE' }).expect(201)).body;
    expect(ok).toMatchObject({ status: 'APPROVED', offSpecWaivedBy: 'admin' });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'purchase_request.off_spec_waive', entityId: reno.id, sensitive: true } })).toBe(1);
    // mua thường (không thuộc dự án): vẫn đánh dấu lệch quy chuẩn nhưng không chặn, quản lý duyệt bình thường
    const normal = (await pr({}).expect(201)).body;
    expect(normal).toMatchObject({ capexProjectId: null, offSpecLines: 1, offSpecReason: null });
    expect((await mgl.post(`/api/purchase-requests/${normal.id}/decide`).send({ decision: 'APPROVE' }).expect(201)).body).toMatchObject({ status: 'APPROVED', offSpecWaivedBy: null });

    // phiên bản mới: bản cũ ngừng (ghi bản thay thế), mặt hàng vẫn đúng chuẩn theo mã
    await a.post(`/api/brand-specs/${v1.id}/revise`).send({ name: 'Ga giường King T300', specText: 'Cotton sateen 300 sợi, trắng, 2m4 x 2m6, bo chun 40cm', reason: 'ngắn' }).expect(400);
    const v2 = (await a.post(`/api/brand-specs/${v1.id}/revise`).send({ name: 'Ga giường King T300', specText: 'Cotton sateen 300 sợi, trắng, 2m4 x 2m6, bo chun 40cm', reason: 'Nệm mới dày hơn, cần bo chun 40cm' }).expect(201)).body;
    expect(v2).toMatchObject({ version: 2, status: 'ACTIVE', supersedesId: v1.id });
    expect(await ctx.prisma.brandSpec.findUniqueOrThrow({ where: { id: v1.id } })).toMatchObject({ status: 'RETIRED', retiredBy: 'admin' });
    expect((await a.post(`/api/brand-specs/${v1.id}/revise`).send({ name: 'x x x', specText: 'Bản cũ không sửa được nữa', reason: 'Thử sửa bản đã ngừng xem sao' }).expect(409)).body.code).toBe('BRAND_SPEC_LOCKED');
    await expect(ctx.prisma.brandSpec.update({ where: { id: v1.id }, data: { status: 'ACTIVE' } })).rejects.toThrow(/BRAND_SPEC_LOCKED/);
    let comp = (await stl.get('/api/brand-specs/compliance').expect(200)).body;
    expect(comp.items.find((i: { id: string }) => i.id === onSpec).status).toBe('ON_SPEC');
    expect(comp.offSpecLines.filter((l: { itemId: string }) => l.itemId === offSpec)).toHaveLength(2);

    // ngừng quy chuẩn: mặt hàng gắn mã thành lệch chuẩn
    await a.post(`/api/brand-specs/${v2.id}/retire`).send({ reason: 'ngắn' }).expect(400);
    const ret = (await a.post(`/api/brand-specs/${v2.id}/retire`).send({ reason: 'Chuỗi chuyển sang ga T400 từ quý sau' }).expect(200)).body;
    expect(ret).toMatchObject({ status: 'RETIRED', itemsNowOffSpec: 1 });
    comp = (await stl.get('/api/brand-specs/compliance').expect(200)).body;
    expect(comp.items.find((i: { id: string }) => i.id === onSpec).status).toBe('OFF_SPEC');
    // lập lại cùng mã sau khi ngừng: phiên bản 3
    expect((await a.post('/api/brand-specs').send({ ...spec, name: 'Ga giường King T400', specText: 'Cotton sateen 400 sợi, trắng, 2m4 x 2m6' }).expect(201)).body.version).toBe(3);
  });

  it('P148: lợi nhuận góp theo phân khúc = doanh thu theo giá gốc − khuyến mãi − hoa hồng − CPOR × đêm phòng; quyền xem; tải Excel', async () => {
    process.env.SEGMENT_LONG_STAY_NIGHTS = '3';
    const a = ctx.http();
    await ctx.prisma.bookingSource.upsert({ where: { propertyId_name: { propertyId: J, name: 'H38-OTA' } }, create: { propertyId: J, name: 'H38-OTA', kind: 'OTA', commissionBp: 1800 }, update: { kind: 'OTA', commissionBp: 1800 } });
    const wA = window(2);
    const wB = window(2);
    const wC = window(3);
    const wD = window(2);
    const mk = async (name: string, w: { checkIn: string; checkOut: string }, rate: string, channel: string) => {
      const [room] = await freeRooms(J, w.checkIn, w.checkOut);
      return (await a.post('/api/reservations').send({ propertyId: J, guest: { fullName: name }, ...w, channel, rooms: [{ roomId: room.id, ratePerNight: rate }] }).expect(201)).body as { id: string; folios: { id: string }[]; rooms: { id: string }[] };
    };
    const rA = await mk('Khách OTA H38', wA, '1100000', 'H38-OTA');
    const rB = await mk('Khách trực tiếp H38', wB, '880000', 'DIRECT');
    const rC = await mk('Khách dài ngày H38', wC, '550000', 'DIRECT');
    const rD = await mk('Khách đoàn H38', wD, '990000', 'DIRECT');
    await ctx.prisma.reservation.update({ where: { id: rD.id }, data: { segment: 'Group MICE' } });
    // đoàn: đêm đầu miễn phí (giá 0)
    const rrD = await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: rD.id } });
    await ctx.prisma.reservationNightRate.upsert({ where: { reservationRoomId_night: { reservationRoomId: rrD.id, night: toDbDate(wD.checkIn) } }, create: { reservationRoomId: rrD.id, night: toDbDate(wD.checkIn), rate: 0n }, update: { rate: 0n } });

    // tiền phòng đã ghi folio (net / gross) từng đêm
    const post = async (folioId: string, night: string, net: bigint) => {
      const vat = net / 10n;
      await ctx.prisma.folioLine.create({ data: { folioId, propertyId: J, businessDate: toDbDate(night), department: 'ROOM', usaliDept: 'ROOMS', revenueAccount: '5113', description: `Tiền phòng đêm ${night}`, net, serviceCharge: 0n, vat, gross: net + vat, serviceChargeBp: 0, vatBp: 1000 } });
    };
    for (const n of [wA.checkIn, addDays(wA.checkIn, 1)]) await post(rA.folios[0].id, n, 1000000n);
    for (const n of [wB.checkIn, addDays(wB.checkIn, 1)]) await post(rB.folios[0].id, n, 800000n);
    for (const n of [wC.checkIn, addDays(wC.checkIn, 1), addDays(wC.checkIn, 2)]) await post(rC.folios[0].id, n, 500000n);
    await post(rD.folios[0].id, addDays(wD.checkIn, 1), 900000n);
    // khách trực tiếp được giảm 200.000 (đã gồm VAT) khi áp mã khuyến mãi
    await ctx.app.get(AuditService).log(ctx.prisma, { actor: 'admin', propertyId: J, action: 'reservation.promo', entity: 'reservation', entityId: rB.id, after: { code: 'H38', promos: [{ code: 'H38' }], rooms: [{ room: 'x', nights: 2, base: '1960000', rate: '1760000', floorApplied: false }] } });
    // điện nước trong kỳ 1.000.000, 60% cho khối phòng
    await ctx.prisma.utilityReading.create({ data: { propertyId: J, meter: 'ELECTRIC', meterCode: 'H38', readingDate: toDbDate(wB.checkIn), reading: '100', amount: 1000000n } });

    const from = wA.checkIn;
    const to = addDays(wD.checkOut, -1);
    await (await as('h38.foj')).get(`/api/properties/${J}/segment-margin?from=${from}&to=${to}`).expect(403);
    await a.get(`/api/properties/${J}/segment-margin?from=${to}&to=${from}`).expect(400);
    await a.get(`/api/properties/${J}/segment-margin?from=${from}&to=${addDays(from, 400)}`).expect(400);
    const sa = await as('h38.saj');
    const rep = (await sa.get(`/api/properties/${J}/segment-margin?from=${from}&to=${to}`).expect(200)).body;
    expect(rep.cost).toMatchObject({ utilities: '600000', utilityPct: 60, occupiedNights: 9, total: '600000', cpor: '66666' });
    const row = (s: string) => rep.rows.find((r: { segment: string }) => r.segment === s);
    expect(rep.rows.map((r: { segment: string }) => r.segment)).toEqual(['DIRECT', 'OTA_RETAIL', 'CORPORATE', 'MICE_GROUP', 'WHOLESALE', 'LONG_STAY']);
    expect(row('OTA_RETAIL')).toMatchObject({ bookings: 1, roomNights: 2, netRevenue: '2000000', promo: '0', commission: '360000', variableCost: '133332', contribution: '1506668', adr: '1000000', marginBp: 7533 });
    expect(row('DIRECT')).toMatchObject({ bookings: 1, roomNights: 2, netRevenue: '1600000', promo: '181818', gross: '1781818', commission: '0', contribution: '1466668' });
    expect(row('LONG_STAY')).toMatchObject({ bookings: 1, roomNights: 3, netRevenue: '1500000', variableCost: '199998', contribution: '1300002' });
    expect(row('MICE_GROUP')).toMatchObject({ bookings: 1, roomNights: 2, compNights: 1, netRevenue: '900000', compCost: '66666', contribution: '766668', adr: '900000' });
    expect(row('CORPORATE')).toMatchObject({ bookings: 0, contribution: '0', marginBp: null });
    expect(rep.totals).toMatchObject({ bookings: 4, roomNights: 9, contribution: '5040006' });
    expect(rep.commissionBasis).toMatchObject({ CHANNEL: 1, NONE: 3 });

    // toàn chuỗi: người kinh doanh một cơ sở chỉ thấy cơ sở đó
    const chain = (await sa.get(`/api/segment-margin?from=${from}&to=${to}`).expect(200)).body;
    expect(chain.properties.map((p: { id: string }) => p.id)).toEqual([J]);
    expect(chain.totals.contribution).toBe('5040006');
    const all = (await a.get(`/api/segment-margin?from=${from}&to=${to}`).expect(200)).body;
    expect(all.properties.find((p: { id: string }) => p.id === J)).toMatchObject({ contribution: '5040006', cpor: '66666' });

    const x = await sa.get(`/api/properties/${J}/segment-margin/export?from=${from}&to=${to}&format=xlsx`).buffer(true).parse(binary).expect(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml/);
    expect(x.body.length).toBeGreaterThan(2000);
    delete process.env.SEGMENT_LONG_STAY_NIGHTS;
  });

  it('P145: lịch bảo trì báo trước 30 phút; trong giờ bảo trì chỉ xem được (503), đăng nhập vẫn được; kết thúc sớm, gia hạn, huỷ; bản đã kết thúc bị khoá', async () => {
    const a = ctx.http();
    const fo = await as('h38.fol');
    const svc = ctx.app.get(MaintenanceWindowService);
    const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
    expect((await fo.get('/api/system/maintenance/status').expect(200)).body).toMatchObject({ readOnly: false, banner: null, noticeMinutes: 30 });
    const body = { startsAt: at(31), durationMinutes: 60, message: 'Nâng cấp máy chủ cơ sở dữ liệu, dự kiến 1 giờ' };
    await (await as('h38.mgl')).post('/api/system/maintenance').send(body).expect(403);
    await fo.post('/api/system/maintenance').send(body).expect(403);
    await a.post('/api/system/maintenance').send({ ...body, startsAt: at(10) }).expect(400);
    await a.post('/api/system/maintenance').send({ ...body, durationMinutes: 721 }).expect(400);
    await a.post('/api/system/maintenance').send({ ...body, message: 'ngắn' }).expect(400);
    const w1 = (await a.post('/api/system/maintenance').send(body).expect(201)).body;
    expect(w1.phase).toBe('SCHEDULED');
    expect((await a.post('/api/system/maintenance').send({ ...body, startsAt: at(60) }).expect(409)).body.code).toBe('MAINTENANCE_OVERLAP');
    expect((await a.post(`/api/system/maintenance/${w1.id}/end`).expect(409)).body.code).toBe('MAINTENANCE_STATE');
    expect((await a.post(`/api/system/maintenance/${w1.id}/extend`).send({ minutes: 30 }).expect(409)).body.code).toBe('MAINTENANCE_STATE');
    // từ T-30 phút: thông báo đếm ngược một lần
    expect((await svc.tick(new Date(Date.now() + 2 * 60_000))).sent).toBeGreaterThanOrEqual(1);
    expect((await ctx.prisma.maintenanceWindow.findUniqueOrThrow({ where: { id: w1.id } })).announcedAt).not.toBeNull();
    expect((await svc.tick(new Date(Date.now() + 3 * 60_000))).sent).toBe(0);
    await a.post(`/api/system/maintenance/${w1.id}/cancel`).send({ reason: 'ngắn' }).expect(400);
    expect((await a.post(`/api/system/maintenance/${w1.id}/cancel`).send({ reason: 'Nhà cung cấp dời lịch nâng cấp sang tuần sau' }).expect(200)).body.phase).toBe('CANCELLED');
    await expect(ctx.prisma.maintenanceWindow.update({ where: { id: w1.id }, data: { cancelReason: 'đổi lý do sau khi huỷ' } })).rejects.toThrow(/MAINTENANCE_LOCKED/);

    // khẩn cấp: bắt đầu ngay, bắt buộc lý do
    await a.post('/api/system/maintenance').send({ ...body, startsAt: at(0), urgent: true }).expect(400);
    const w2 = (await a.post('/api/system/maintenance').send({ ...body, startsAt: at(0), durationMinutes: 30, urgent: true, urgentReason: 'Khôi phục dữ liệu sau sự cố ổ đĩa máy chủ' }).expect(201)).body;
    try {
      expect(w2.phase).toBe('ACTIVE');
      const st = (await fo.get('/api/system/maintenance/status').expect(200)).body;
      expect(st).toMatchObject({ readOnly: true, banner: expect.objectContaining({ id: w2.id, phase: 'ACTIVE' }) });
      // xem vẫn chạy; ghi bị chặn 503 có mã; đăng nhập vẫn được
      await fo.get(`/api/properties/${L}/grid?from=${await bdOf(L)}&to=${addDays(await bdOf(L), 1)}`).expect(200);
      const blocked = (await fo.post('/api/reservations').send({ propertyId: L }).expect(503)).body;
      expect(blocked).toMatchObject({ code: 'MAINTENANCE_READ_ONLY' });
      expect(blocked.message).toMatch(/đang bảo trì đến .* chỉ xem được/);
      expect((await a.post('/api/stock-items').send({ code: 'H38-BT', name: 'Thử khi bảo trì', unit: 'cái', group: 'OTHER', inventoryAccount: '152' }).expect(503)).body.code).toBe('MAINTENANCE_READ_ONLY');
      await login(ctx.app, 'h38.fol', PW);
      // gia hạn, không quá 12 giờ; sửa nội dung bị trigger chặn
      const ext = (await a.post(`/api/system/maintenance/${w2.id}/extend`).send({ minutes: 30 }).expect(200)).body;
      expect(new Date(ext.endsAt).getTime() - new Date(w2.endsAt).getTime()).toBe(30 * 60_000);
      await expect(ctx.prisma.maintenanceWindow.update({ where: { id: w2.id }, data: { message: 'Đổi nội dung sau khi đã báo cho mọi người' } })).rejects.toThrow(/MAINTENANCE_LOCKED/);
      await expect(ctx.prisma.maintenanceWindow.delete({ where: { id: w2.id } })).rejects.toThrow(/MAINTENANCE_LOCKED/);
      await expect(ctx.prisma.maintenanceWindow.update({ where: { id: w2.id }, data: { endsAt: new Date(Date.now() + 13 * 3600_000) } })).rejects.toThrow();
    } finally {
      await a.post(`/api/system/maintenance/${w2.id}/end`).expect(200);
    }
    expect((await ctx.prisma.maintenanceWindow.findUniqueOrThrow({ where: { id: w2.id } })).endedBy).toBe('admin');
    expect((await fo.get('/api/system/maintenance/status').expect(200)).body).toMatchObject({ readOnly: false, banner: null });
    await a.post('/api/stock-items').send({ code: 'H38-BT', name: 'Thử sau bảo trì', unit: 'cái', group: 'OTHER', inventoryAccount: '152' }).expect(201);
    expect(await ctx.prisma.auditLog.count({ where: { action: { startsWith: 'maintenance.' }, entityId: { in: [w1.id, w2.id] } } })).toBeGreaterThanOrEqual(5);
  });
});
