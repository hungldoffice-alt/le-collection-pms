import { addDays, buildJournal } from '@lc/shared';
import { client, login, makeApp } from './helpers';

/** Gia cố đợt 10 (Phase 33–35): khuyến mãi + giá sàn, tách gói theo kỳ ở, ngoại tệ + chênh lệch tỷ giá, lưu trữ danh mục */
describe('Gia cố đợt 10', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_JARDIN';
  const PW = 'MatKhau@123';
  let bd: string;
  let mg: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;

  beforeAll(async () => {
    ctx = await makeApp();
    const u = async (username: string, roles: { role: string; propertyId: string | null }[]) => (await ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201)).body as { id: string };
    await u('h10.mg', [{ role: 'MANAGER', propertyId: P }]);
    await u('h10.fo', [{ role: 'FRONT_OFFICE', propertyId: P }]);
    mg = client(ctx.app, await login(ctx.app, 'h10.mg', PW));
    fo = client(ctx.app, await login(ctx.app, 'h10.fo', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRoom = async (ci: string, co: string, not: string[] = []) =>
    ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true, id: { notIn: not }, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(ci + 'T00:00:00Z'), lt: new Date(co + 'T00:00:00Z') } } } }, orderBy: { number: 'asc' }, include: { roomType: true } });

  it('P33: mã không cộng dồn không dùng chung, cộng dồn theo thứ tự ưu tiên, không phá giá sàn', async () => {
    const r0 = await freeRoom(addDays(bd, 40), addDays(bd, 42));
    await ctx.prisma.roomType.update({ where: { id: r0.roomTypeId }, data: { baseRate: 2_000_000n, minRate: 1_500_000n } });
    await mg.post(`/api/properties/${P}/promotions`).send({ code: 'EARLY20', name: 'Đặt sớm 20%', kind: 'PERCENT', valueBp: 2000, stackable: false }).expect(201);
    await mg.post(`/api/properties/${P}/promotions`).send({ code: 'MEM10', name: 'Thành viên 10%', kind: 'PERCENT', valueBp: 1000, stackable: true, priority: 10 }).expect(201);
    await mg.post(`/api/properties/${P}/promotions`).send({ code: 'LOYAL', name: 'Khách quen 300k', kind: 'AMOUNT', amount: '300000', stackable: true, priority: 20 }).expect(201);
    await mg.post(`/api/properties/${P}/promotions`).send({ code: 'mem10', name: 'x', kind: 'PERCENT', valueBp: 1000 }).expect(400); // mã phải in hoa
    await mg.post(`/api/properties/${P}/promotions`).send({ code: 'MEM10', name: 'Trùng', kind: 'PERCENT', valueBp: 500 }).expect(409);
    await fo.post(`/api/properties/${P}/promotions`).send({ code: 'FO1', name: 'Lễ tân tự tạo', kind: 'PERCENT', valueBp: 500 }).expect(403);

    const q = (promo: string) => fo.get(`/api/properties/${P}/rate-quote`).query({ roomTypeId: r0.roomTypeId, checkIn: addDays(bd, 40), checkOut: addDays(bd, 42), promo });
    const bad = await q('EARLY20,MEM10').expect(400);
    expect(bad.body.message).toMatch(/EARLY20 không dùng chung/);
    const one = (await q('EARLY20').expect(200)).body;
    expect(one.nights.map((n: { rate: string }) => n.rate)).toEqual(['1600000', '1600000']);
    // 2.000.000 −10% = 1.800.000, −300.000 = 1.500.000 (đúng sàn)
    const two = (await q('LOYAL,MEM10').expect(200)).body;
    expect(two.nights[0]).toMatchObject({ rate: '1500000', baseRate: '2000000', floorApplied: false });
    await mg.patch(`/api/promotions/${(await ctx.prisma.ratePromotion.findFirstOrThrow({ where: { propertyId: P, code: 'LOYAL' } })).id}`).send({ amount: '600000' }).expect(200);
    const clamp = (await q('MEM10,LOYAL').expect(200)).body;
    expect(clamp.nights[0]).toMatchObject({ rate: '1500000', floorApplied: true }); // 1.200.000 bị kéo lên sàn 1.500.000

    // Đặt phòng có mã: giá từng đêm sau khuyến mãi, lưu mã, nhật ký
    const res = (await fo.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách KM' }, checkIn: addDays(bd, 40), checkOut: addDays(bd, 42), rooms: [{ roomId: r0.id }], promoCodes: ['mem10', 'LOYAL'] }).expect(201)).body;
    const db = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: res.id }, include: { rooms: { include: { nightRates: true } } } });
    expect(db.promoCodes).toEqual(['MEM10', 'LOYAL']);
    expect(db.rooms[0].nightRates.map((n) => n.rate)).toEqual([1_500_000n, 1_500_000n]);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'reservation.promo', entityId: res.id } })).toBe(1);
    // Giá tay + mã: từ chối; mã ngừng: từ chối
    const r1 = await freeRoom(addDays(bd, 40), addDays(bd, 42), [r0.id]);
    await fo.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách KM2' }, checkIn: addDays(bd, 40), checkOut: addDays(bd, 42), rooms: [{ roomId: r1.id, ratePerNight: '2500000' }], promoCodes: ['MEM10'] }).expect(400);
    const early = await ctx.prisma.ratePromotion.findFirstOrThrow({ where: { propertyId: P, code: 'EARLY20' } });
    await mg.patch(`/api/promotions/${early.id}`).send({ isActive: false }).expect(200);
    expect((await ctx.prisma.ratePromotion.findUniqueOrThrow({ where: { id: early.id } })).archivedAt).not.toBeNull();
    await q('EARLY20').expect(400);
  });

  it('P33: gói tách theo bộ phận khi Night Audit; gói theo kỳ ở chỉ ghi đêm đầu', async () => {
    const plan = (await mg.post(`/api/properties/${P}/rate-plans`).send({ code: 'H10PKG', name: 'Combo đưa đón', mealPlan: 'BB' }).expect(201)).body;
    await mg.put(`/api/rate-plans/${plan.id}/packages`).send({ packages: [{ department: 'FB_FOOD', name: 'Ăn sáng', adultAmount: '150000' }, { department: 'TRANSFER', name: 'Đón sân bay', adultAmount: '200000', perStay: true }] }).expect(200);
    await mg.put(`/api/rate-plans/${plan.id}/packages`).send({ packages: [{ department: 'FX_GAIN_LOSS', name: 'x', adultAmount: '1' }] }).expect(400);
    const r0 = await freeRoom(bd, addDays(bd, 2));
    await ctx.prisma.room.update({ where: { id: r0.id }, data: { hkStatus: 'CLEAN' } });
    const res = (await fo.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách gói' }, checkIn: bd, checkOut: addDays(bd, 2), adults: 2, rooms: [{ roomId: r0.id }], ratePlanId: plan.id }).expect(201)).body;
    await fo.post(`/api/reservations/${res.id}/check-in`).send({}).expect(201);
    const na = await ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true });
    expect(na.status).toBe(201);
    const lines = await ctx.prisma.folioLine.findMany({ where: { folio: { reservationId: res.id } }, orderBy: { department: 'asc' } });
    const by = (d: string) => lines.filter((l) => l.department === d);
    expect(by('FB_FOOD').map((l) => l.gross)).toEqual([300_000n]);
    expect(by('TRANSFER').map((l) => l.gross)).toEqual([400_000n]);
    expect(by('ROOM')[0].gross + by('FB_FOOD')[0].gross + by('TRANSFER')[0].gross).toBe(r0.roomType.baseRate); // tổng đúng giá trọn gói
    bd = addDays(bd, 1);
  });

  it('P34: đặt phòng ngoại tệ, tỷ giá ngân hàng, khép chênh lệch tỷ giá 515 / 635', async () => {
    await ctx.http().put('/api/exchange-rates').send({ currency: 'USD', date: bd, rate: '25400' }).expect(200);
    const r0 = await freeRoom(bd, addDays(bd, 1));
    const res = (await fo.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Guest USD' }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: r0.id, ratePerNight: '2540000' }], sourceCurrency: 'USD', sourceAmount: '100' }).expect(201)).body;
    const db = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: res.id }, include: { folios: true } });
    expect([db.sourceCurrency, db.sourceAmount?.toString(), db.sourceExchangeRate?.toString(), db.sourceVndAmount]).toEqual(['USD', '100', '25400', 2_540_000n]);
    await fo.patch(`/api/reservations/${res.id}`).send({ sourceAmount: '100' }).expect(400); // thiếu tiền tệ
    const folioId = db.folios[0].id;
    await fo.post(`/api/folios/${folioId}/charges`).send({ department: 'ROOM', gross: '2540000', description: 'Tiền phòng' }).expect(201);
    await fo.post(`/api/folios/${folioId}/charges`).send({ department: 'FX_GAIN_LOSS', gross: '1000', description: 'x' }).expect(400);
    // Thẻ USD: ngân hàng ghi có 2.535.000 (tỷ giá 25.350) → thiếu 5.000
    await fo.post(`/api/folios/${folioId}/payments`).send({ method: 'CARD', currency: 'USD', foreignAmount: '100', vndAmount: '1000000' }).expect(400); // lệch > 5%
    await fo.post(`/api/folios/${folioId}/payments`).send({ method: 'CASH', currency: 'USD', foreignAmount: '100', vndAmount: '2535000' }).expect(400);
    const pay = (await fo.post(`/api/folios/${folioId}/payments`).send({ method: 'CARD', currency: 'USD', foreignAmount: '100', vndAmount: '2535000' }).expect(201)).body;
    expect([pay.amount, pay.exchangeRate]).toEqual(['2535000', '25350']);
    await fo.post(`/api/folios/${folioId}/fx-adjust`).send({ reason: 'ngắn' }).expect(400);
    const adj = (await fo.post(`/api/folios/${folioId}/fx-adjust`).send({ reason: 'Chênh tỷ giá thẻ Visa ngày thanh toán' }).expect(201)).body;
    expect(adj.line).toMatchObject({ department: 'FX_GAIN_LOSS', revenueAccount: '635', gross: '-5000', vat: '0', serviceCharge: '0', type: 'ADJUSTMENT' });
    expect((await ctx.http().get(`/api/folios/${folioId}`).expect(200)).body.totals.balance).toBe("0");
    await fo.post(`/api/folios/${folioId}/fx-adjust`).send({ reason: 'Chạy lại lần hai cho chắc' }).expect(400); // đã cân

    // Khách trả thừa → lãi 515; vượt ngưỡng → 409; folio không ngoại tệ → 400
    const other = (await fo.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Guest VND' }, checkIn: addDays(bd, 50), checkOut: addDays(bd, 51), rooms: [{ roomId: (await freeRoom(addDays(bd, 50), addDays(bd, 51))).id, ratePerNight: '2000000' }] }).expect(201)).body;
    await fo.post(`/api/folios/${other.folios[0].id}/payments`).send({ method: 'CASH', amount: '1000' }).expect(201);
    await fo.post(`/api/folios/${other.folios[0].id}/fx-adjust`).send({ reason: 'Không phải ngoại tệ đâu' }).expect(400);
    await fo.patch(`/api/reservations/${other.id}`).send({ sourceCurrency: 'USD', sourceAmount: '40', sourceExchangeRate: '25000' }).expect(200);
    const gain = (await fo.post(`/api/folios/${other.folios[0].id}/fx-adjust`).send({ reason: 'Khách chuyển dư do tỷ giá OTA' }).expect(201)).body;
    expect(gain.line).toMatchObject({ revenueAccount: '515', gross: '1000' });
    await fo.post(`/api/folios/${other.folios[0].id}/payments`).send({ method: 'BANK_TRANSFER', currency: 'USD', foreignAmount: '20', vndAmount: '500000' }).expect(201);
    await fo.post(`/api/folios/${other.folios[0].id}/fx-adjust`).send({ reason: 'Số dư quá lớn không khép' }).expect(409);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'folio.fx_adjust' } })).toBe(2);

    // Bút toán: lỗ Nợ 635 / Có 131, lãi Nợ 131 / Có 515
    const j = buildJournal([{ usaliDept: 'NONOP', revenueAccount: '635', net: -5000n, serviceCharge: 0n, vat: 0n }, { usaliDept: 'NONOP', revenueAccount: '515', net: 3000n, serviceCharge: 0n, vat: 0n }], []);
    expect(j.map((x) => [x.debitAccount, x.creditAccount, x.amount])).toEqual([['131', '515', 3000n], ['635', '131', 5000n]]);
  });

  it('P35: ngừng mã giá phải chuyển đặt phòng trước; lưu trữ hạng phòng; mã danh mục in hoa; không xoá được dữ liệu đã dùng', async () => {
    const a = (await mg.post(`/api/properties/${P}/rate-plans`).send({ code: 'H10OLD', name: 'Mã cũ' }).expect(201)).body;
    const b = (await mg.post(`/api/properties/${P}/rate-plans`).send({ code: 'H10NEW', name: 'Mã mới' }).expect(201)).body;
    const r0 = await freeRoom(addDays(bd, 60), addDays(bd, 61));
    const res = (await fo.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách mã cũ' }, checkIn: addDays(bd, 60), checkOut: addDays(bd, 61), rooms: [{ roomId: r0.id }], ratePlanId: a.id }).expect(201)).body;
    const before = await ctx.prisma.reservationNightRate.findMany({ where: { reservationRoom: { reservationId: res.id } } });
    const blocked = await mg.patch(`/api/rate-plans/${a.id}`).send({ isActive: false }).expect(409);
    expect(blocked.body.message).toMatch(new RegExp(res.code));
    await mg.patch(`/api/rate-plans/${a.id}`).send({ isActive: false, migrateToRatePlanId: b.id }).expect(200);
    const moved = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: res.id } });
    expect(moved.ratePlanId).toBe(b.id);
    expect(await ctx.prisma.reservationNightRate.findMany({ where: { reservationRoom: { reservationId: res.id } } })).toEqual(before); // giá đã báo giữ nguyên
    const archived = await ctx.prisma.ratePlan.findUniqueOrThrow({ where: { id: a.id } });
    expect([archived.isActive, archived.archivedAt !== null]).toEqual([false, true]);
    await fo.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'x' }, checkIn: addDays(bd, 62), checkOut: addDays(bd, 63), rooms: [{ roomId: r0.id }], ratePlanId: a.id }).expect(400);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'rate_plan.migrate', entityId: a.id } })).toBe(1);

    // Hạng phòng: còn phòng thì không lưu trữ; hạng trống thì lưu trữ, không thêm phòng vào, mở lại được
    const busy = await ctx.http().patch(`/api/room-types/${r0.roomTypeId}`).send({ isActive: false }).expect(409);
    expect(busy.body.message).toMatch(/phòng đang dùng/);
    const t = (await ctx.http().post(`/api/properties/${P}/room-types`).send({ code: 'H10X', name: 'Hạng thử', maxAdults: 2, baseRate: '1000000' }).expect(201)).body;
    await ctx.http().patch(`/api/room-types/${t.id}`).send({ isActive: false }).expect(200);
    expect((await ctx.prisma.roomType.findUniqueOrThrow({ where: { id: t.id } })).archivedAt).not.toBeNull();
    await ctx.http().post(`/api/properties/${P}/rooms`).send({ number: 'H10-1', roomTypeId: t.id }).expect(400);
    await ctx.http().patch(`/api/room-types/${t.id}`).send({ isActive: true }).expect(200);
    expect((await ctx.prisma.roomType.findUniqueOrThrow({ where: { id: t.id } })).archivedAt).toBeNull();

    // Ràng buộc cơ sở dữ liệu
    await expect(ctx.prisma.roomType.create({ data: { propertyId: P, code: 'lower', name: 'x', baseRate: 1n } })).rejects.toThrow(/room_types_code_upper_chk/);
    await expect(ctx.prisma.ratePlan.update({ where: { id: b.id }, data: { isActive: false } })).rejects.toThrow(/rate_plans_archived_chk/);
    await expect(ctx.prisma.roomType.delete({ where: { id: r0.roomTypeId } })).rejects.toThrow(); // khoá ngoại: hạng đã có phòng, đặt phòng
    await expect(ctx.prisma.ratePlan.delete({ where: { id: b.id } })).rejects.toThrow(); // trước đây SET NULL xoá trắng mã giá trên đặt phòng
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: res.id } })).ratePlanId).toBe(b.id);
  });
});
