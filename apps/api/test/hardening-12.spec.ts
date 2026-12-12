import { addDays } from '@lc/shared';
import { MessagingService } from '../src/messaging/messaging.service';
import { e164, stripDeepLinks, toE164 } from '../src/messaging/render';
import { toRating10, triageReview } from '../src/reputation/triage';
import { client, login, makeApp } from './helpers';

/** Gia cố đợt 12 (Phase 41–44): hợp đồng chủ sở hữu, tin nhắn xác nhận / nhắc cọc, đánh giá khách, lô hàng FEFO và định mức món */
describe('Gia cố đợt 12', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_JARDIN';
  const PW = 'MatKhau@123';
  let bd: string;
  let mg: ReturnType<typeof client>;
  let mg2: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  let ac: ReturnType<typeof client>;

  beforeAll(async () => {
    ctx = await makeApp();
    const u = async (username: string, roles: { role: string; propertyId: string | null }[]) => (await ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201)).body as { id: string };
    await u('h12.mg', [{ role: 'MANAGER', propertyId: P }]);
    await u('h12.mg2', [{ role: 'MANAGER', propertyId: P }]);
    await u('h12.fo', [{ role: 'FRONT_OFFICE', propertyId: P }]);
    await u('h12.ac', [{ role: 'ACCOUNTANT', propertyId: P }]);
    mg = client(ctx.app, await login(ctx.app, 'h12.mg', PW));
    mg2 = client(ctx.app, await login(ctx.app, 'h12.mg2', PW));
    fo = client(ctx.app, await login(ctx.app, 'h12.fo', PW));
    ac = client(ctx.app, await login(ctx.app, 'h12.ac', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRooms = async (ci: string, co: string) =>
    ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(ci + 'T00:00:00Z'), lt: new Date(co + 'T00:00:00Z') } } } }, orderBy: { number: 'asc' }, take: 2 });

  it('P41: chủ tự ở chỉ đúng phòng của mình, không vào ngày cấm, không vượt số đêm miễn phí; quyết toán không có dữ liệu khách', async () => {
    const ci = addDays(bd, 120);
    const [own, other] = await freeRooms(ci, addDays(ci, 12));
    const body = { ownerName: 'Chủ căn thử', contractNo: 'OC-01', startDate: bd, roomNumbers: [own.number], mgmtFeeBp: 2000, ffeReserveBp: 300, annualFreeNights: 3, turnoverFee: '150000', blackoutDates: [{ from: addDays(ci, 8), to: addDays(ci, 10) }] };
    await fo.post(`/api/properties/${P}/owner-contracts`).send(body).expect(403); // lễ tân không lập hợp đồng
    await ac.post(`/api/properties/${P}/owner-contracts`).send({ ...body, roomNumbers: ['KHONG-CO'] }).expect(400);
    await ac.post(`/api/properties/${P}/owner-contracts`).send({ ...body, mgmtFeeBp: 9000, ffeReserveBp: 2000 }).expect(400);
    const c = (await ac.post(`/api/properties/${P}/owner-contracts`).send(body).expect(201)).body;
    expect(c.roomIds).toEqual([own.id]);
    const list = (await fo.get(`/api/properties/${P}/owner-contracts`).expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === c.id).roomNumbers).toEqual([own.number]);

    const stay = (from: string, n: number, roomId = own.id) => ({ propertyId: P, guest: { fullName: 'Chủ căn thử' }, checkIn: from, checkOut: addDays(from, n), rooms: [{ roomId }], houseUse: true, houseUseReason: 'Chủ sở hữu tự ở theo hợp đồng', ownerContractId: c.id });
    await mg.post('/api/reservations').send({ ...stay(ci, 2), houseUse: undefined, houseUseReason: undefined }).expect(400); // phải là Nội bộ
    expect((await mg.post('/api/reservations').send(stay(ci, 2, other.id)).expect(409)).body.message).toMatch(/phòng thuộc hợp đồng/);
    expect((await mg.post('/api/reservations').send(stay(addDays(ci, 7), 2)).expect(409)).body.message).toMatch(/cấm tự ở/);
    const ok = (await mg.post('/api/reservations').send(stay(ci, 2)).expect(201)).body;
    expect(await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: ok.id } })).toMatchObject({ ownerContractId: c.id, houseUse: true, channel: 'Chủ sở hữu' });
    expect((await mg.post('/api/reservations').send(stay(addDays(ci, 3), 2)).expect(409)).body.message).toMatch(/Vượt hạn mức tự ở/);
    await mg.post('/api/reservations').send(stay(addDays(ci, 3), 1)).expect(201); // đủ 3/3 đêm

    const month = ci.slice(0, 7);
    await fo.get(`/api/owner-contracts/${c.id}/settlement?month=${month}`).expect(403);
    const st = (await ac.get(`/api/owner-contracts/${c.id}/settlement?month=${month}`).expect(200)).body;
    const sum = st.lines.reduce((a: bigint, l: { amount: string }) => a + BigInt(l.amount), 0n);
    expect(BigInt(st.ownerNet)).toBe(sum);
    expect(st.stats).toMatchObject({ annualFreeNights: 3 });
    expect(JSON.stringify(st)).not.toMatch(/Chủ căn thử.*Chủ căn thử|guest|phone|email/i);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'owner.settlement.view', entityId: c.id } })).toBe(1);
  });

  it('P42: số điện thoại E.164, gỡ liên kết nội bộ khỏi email', () => {
    expect(toE164('0901 234 567')).toBe('+84901234567');
    expect(e164('0901234567')).toBe('84901234567');
    const base = 'https://pms.lecollection.vn';
    const out = stripDeepLinks(`Khảo sát ${base}/survey/a1b2c3d4e5f6a7b8c9d0e1f2 · đặt lại ${base}/book · lỡ tay ${base}/reservations/xyz/folio`, base);
    expect(out).toContain(`${base}/survey/a1b2c3d4e5f6a7b8c9d0e1f2`);
    expect(out).toContain(`${base}/book`);
    expect(out).not.toContain('/reservations/xyz');
    expect(out).toContain('[liên kết nội bộ đã gỡ]');
  });

  it('P42: xác nhận đặt phòng và nhắc cọc chỉ lên lịch một lần cho mỗi mốc; đã có tiền cọc thì không nhắc', async () => {
    const ci = addDays(bd, 5);
    const rooms = await freeRooms(ci, addDays(ci, 1));
    const mk = async (roomId: string, name: string) => (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: name, email: `${name.replace(/\s/g, '').toLowerCase()}@example.com` }, checkIn: ci, checkOut: addDays(ci, 1), rooms: [{ roomId }] }).expect(201)).body;
    const unpaid = await mk(rooms[0].id, 'Khach Nhac Coc');
    const paid = await mk(rooms[1].id, 'Khach Da Coc');
    const folio = await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: paid.id } });
    await ctx.http().post(`/api/folios/${folio.id}/payments`).send({ method: 'CASH', amount: '500000' }).expect(201);
    const svc = ctx.app.get(MessagingService);
    await svc.plan(new Date(), P);
    await svc.plan(new Date(), P); // chạy lại không tạo trùng
    const msgs = await ctx.prisma.guestMessage.findMany({ where: { reservationId: { in: [unpaid.id, paid.id] } } });
    const of = (rid: string, kind: string) => msgs.filter((m) => m.reservationId === rid && m.kind === kind);
    expect(of(unpaid.id, 'BOOKING_CONFIRMED')).toHaveLength(1);
    expect(of(paid.id, 'BOOKING_CONFIRMED')).toHaveLength(1);
    expect(of(unpaid.id, 'DEPOSIT_REMINDER')).toHaveLength(1);
    expect(of(unpaid.id, 'DEPOSIT_REMINDER')[0].milestone).toBe(ci);
    expect(of(paid.id, 'DEPOSIT_REMINDER')).toHaveLength(0);
    // mẫu tin mới mặc định tắt: tin được ghi nhận là bỏ qua, không gửi
    expect(of(unpaid.id, 'DEPOSIT_REMINDER')[0].status).toBe('SKIPPED');
  });

  it('P43: phân loại đánh giá; điểm thấp / an toàn cần quản lý khác người soạn duyệt; không tự đăng', async () => {
    expect(toRating10(8, 10)).toBe(40);
    expect(triageReview(30, null, 'Phòng bẩn, có gián, nhân viên thái độ').tags).toEqual(expect.arrayContaining(['HYGIENE', 'STAFF']));
    expect(triageReview(50, 'Tuyệt vời', 'Great stay, friendly staff').needsApproval).toBe(false);
    const good = (await fo.post(`/api/properties/${P}/reviews`).send({ source: 'GOOGLE', externalId: 'g-h12-1', rating: 5, scale: 5, body: 'Tuyệt vời, nhân viên thân thiện', reviewedAt: `${bd}T08:00:00Z` }).expect(201)).body;
    await fo.post(`/api/properties/${P}/reviews`).send({ source: 'GOOGLE', externalId: 'g-h12-1', rating: 5, scale: 5, body: 'trùng', reviewedAt: `${bd}T08:00:00Z` }).expect(409);
    const bad = (await fo.post(`/api/properties/${P}/reviews`).send({ source: 'BOOKING', externalId: 'b-h12-1', rating: 5.5, scale: 10, body: 'The bathroom was dirty and the balcony railing felt unsafe', reviewedAt: `${bd}T09:00:00Z` }).expect(201)).body;
    expect(bad).toMatchObject({ needsApproval: true, rating10: 28 });
    expect(bad.tags).toEqual(expect.arrayContaining(['HYGIENE', 'SAFETY']));

    await fo.put(`/api/reviews/${good.id}/response`).send({ draft: 'Cảm ơn anh chị đã ghé, hẹn gặp lại!' }).expect(200);
    await fo.post(`/api/reviews/${good.id}/published`).expect(200); // không cần duyệt

    await mg.put(`/api/reviews/${bad.id}/response`).send({ draft: 'We are sorry, we have fixed the railing and retrained housekeeping.' }).expect(200);
    expect((await ctx.prisma.guestReview.findUniqueOrThrow({ where: { id: bad.id } })).responseStatus).toBe('PENDING_MANAGER_APPROVAL');
    await fo.post(`/api/reviews/${bad.id}/published`).expect(409); // chưa duyệt thì chưa đăng
    await fo.post(`/api/reviews/${bad.id}/approve`).expect(403);
    await mg.post(`/api/reviews/${bad.id}/approve`).expect(403); // người soạn không tự duyệt
    await mg2.post(`/api/reviews/${bad.id}/approve`).expect(200);
    await fo.post(`/api/reviews/${bad.id}/published`).expect(200);
    const list = (await fo.get(`/api/properties/${P}/reviews`).expect(200)).body;
    expect(list.rows.find((r: { id: string }) => r.id === bad.id)).toMatchObject({ responseStatus: 'PUBLISHED', approvedBy: 'h12.mg2', publishedBy: 'h12.fo' });
  });

  it('P44: hàng có hạn dùng: nhập phải có hạn, xuất theo FEFO, chặn xuất lô hết hạn, kiểm kê huỷ lô hết hạn, huỷ phiếu trả lô', async () => {
    const a = ctx.http();
    const wh = ((await a.get('/api/warehouses').expect(200)).body as { id: string; code: string }[]).find((w) => w.code === 'LODGE-MAIN')!;
    const item = (await a.post('/api/stock-items').send({ code: 'T-H12-MILK', name: 'Sữa tươi thử', unit: 'lít', group: 'FOOD', inventoryAccount: '152', perishable: true }).expect(201)).body.id;
    const lbd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: 'LE_LODGE' } })).businessDate.toISOString().slice(0, 10);
    const rc = (lines: Record<string, string>[]) => a.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: wh.id, description: 'Nhập sữa', payMethod: 'CASH', lines: lines.map((l) => ({ itemId: item, unitPrice: '30000', ...l })) });
    await rc([{ qty: '5' }]).expect(400); // thiếu hạn dùng
    await rc([{ qty: '5', expiryDate: addDays(lbd, -1) }]).expect(400); // lô đã hết hạn
    await rc([{ qty: '4', lotNo: 'L-LATE', expiryDate: addDays(lbd, 20) }]).expect(201);
    const early = (await rc([{ qty: '3', lotNo: 'L-EARLY', expiryDate: addDays(lbd, 5) }]).expect(201)).body;
    const lots = async () => Object.fromEntries((await ctx.prisma.stockLot.findMany({ where: { itemId: item } })).map((l) => [l.lotNo, Number(l.remainingQty)]));

    const iss = (await a.post('/api/stock-docs').send({ type: 'ISSUE', warehouseId: wh.id, description: 'Xuất bếp', usaliDept: 'FB', lines: [{ itemId: item, qty: '4' }] }).expect(201)).body;
    expect(await lots()).toEqual({ 'L-EARLY': 0, 'L-LATE': 3 }); // hết hạn sớm xuất trước
    await a.post(`/api/stock-docs/${early.id}/cancel`).send({ reason: 'Nhập nhầm phiếu sữa' }).expect(409); // lô đã xuất một phần
    await a.post(`/api/stock-docs/${iss.id}/cancel`).send({ reason: 'Xuất nhầm cho bếp' }).expect(201);
    expect(await lots()).toEqual({ 'L-EARLY': 3, 'L-LATE': 4 });

    // lô sớm coi như đã hết hạn: không xuất dùng được, kiểm kê thiếu thì huỷ lô hết hạn trước
    await ctx.prisma.stockLot.updateMany({ where: { itemId: item, lotNo: 'L-EARLY' }, data: { expiryDate: new Date(addDays(lbd, -2) + 'T00:00:00Z') } });
    expect((await a.post('/api/stock-docs').send({ type: 'ISSUE', warehouseId: wh.id, description: 'Xuất quá', lines: [{ itemId: item, qty: '5' }] }).expect(409)).body.message).toMatch(/hết hạn/);
    const exp = (await a.get(`/api/reports/stock-expiry?propertyId=LE_LODGE&asOf=${lbd}`).expect(200)).body;
    expect(exp.rows.filter((r: { code: string }) => r.code === 'T-H12-MILK').map((r: { lotNo: string; status: string }) => [r.lotNo, r.status])).toEqual([['L-EARLY', 'Đã hết hạn']]); // lô còn 20 ngày nằm ngoài cửa sổ cảnh báo 15 ngày
    await a.post('/api/stock-docs').send({ type: 'COUNT', warehouseId: wh.id, description: 'Kiểm kê, huỷ sữa hết hạn', lines: [{ itemId: item, qty: '4' }] }).expect(201);
    expect(await lots()).toEqual({ 'L-EARLY': 0, 'L-LATE': 4 });
  });

  it('P44: định mức món chỉ quản lý sửa; báo cáo food cost chạy được', async () => {
    const mi = await ctx.prisma.fnbMenuItem.findFirstOrThrow({ where: { outlet: { propertyId: P } } });
    const item = (await ctx.http().post('/api/stock-items').send({ code: 'T-H12-BEEF', name: 'Thịt bò thử', unit: 'kg', group: 'FOOD', inventoryAccount: '152' }).expect(201)).body.id;
    await fo.put(`/api/fnb-items/${mi.id}/recipe`).send({ lines: [{ itemId: item, qty: '0.2' }] }).expect(403);
    await mg.put(`/api/fnb-items/${mi.id}/recipe`).send({ lines: [{ itemId: item, qty: '0' }] }).expect(400);
    await mg.put(`/api/fnb-items/${mi.id}/recipe`).send({ lines: [{ itemId: item, qty: '0.2' }, { itemId: item, qty: '0.1' }] }).expect(400);
    await mg.put(`/api/fnb-items/${mi.id}/recipe`).send({ lines: [{ itemId: item, qty: '0.2' }] }).expect(200);
    expect((await mg.get(`/api/fnb-items/${mi.id}/recipe`).expect(200)).body.lines).toMatchObject([{ itemId: item, qty: '0.2' }]);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'fnb.recipe.update', entityId: mi.id } })).toBe(1);
    const r = (await ac.get(`/api/reports/food-cost-variance?propertyId=${P}&from=${addDays(bd, -30)}&to=${bd}`).expect(200)).body;
    expect(Array.isArray(r.rows)).toBe(true);
    await ac.get(`/api/reports/owner-settlement?propertyId=${P}&from=${bd}&to=${bd}`).expect(200);
  });
});
