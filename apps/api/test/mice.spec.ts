import { addDays, fromDbDate } from '@lc/shared';
import { routeFolioTx } from '../src/folio/routing';
import { client, login, makeApp, room, window } from './helpers';

/** MICE / BEO: không gian, pipeline sự kiện, chống trùng giờ, khối phòng đoàn, folio tổng, phát hành BEO, Night Audit ghi doanh thu. */
describe('MICE và BEO', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let sales: ReturnType<typeof client>;
  let fnb: ReturnType<typeof client>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let ball: string;
  let lawn: string;
  let gdn: string;
  let w: { checkIn: string; checkOut: string };
  let ev: string;
  let dinner: string;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'sales.mice', fullName: 'Kinh doanh MICE', password: PW, roles: [{ role: 'SALES', propertyId: P }, { role: 'SALES', propertyId: 'LE_JARDIN' }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'fnb.mice', fullName: 'Banquet', password: PW, roles: [{ role: 'FNB', propertyId: P }] }).expect(201);
    sales = client(ctx.app, await login(ctx.app, 'sales.mice', PW));
    fnb = client(ctx.app, await login(ctx.app, 'fnb.mice', PW));
    const spaces = (await fnb.get(`/api/properties/${P}/function-spaces`).expect(200)).body as { id: string; code: string }[];
    ball = spaces.find((s) => s.code === 'BALL')!.id;
    lawn = spaces.find((s) => s.code === 'LAWN')!.id;
    gdn = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, code: 'GDN' } })).id;
    w = window(3);
  });
  afterAll(async () => ctx.app.close());

  it('tạo sự kiện, buổi đúng sức chứa và trong thời gian sự kiện', async () => {
    await fnb.post(`/api/properties/${P}/events`).send({ name: 'X', contactName: 'A', pax: 10, startDate: w.checkIn, endDate: w.checkIn }).expect(403);
    await sales.post(`/api/properties/${P}/events`).send({ name: 'Hội nghị', contactName: 'Chị Lan', pax: 120, startDate: w.checkOut, endDate: w.checkIn }).expect(400);
    const e = await sales.post(`/api/properties/${P}/events`).send({ name: 'Hội nghị khách hàng ABC', kind: 'CONFERENCE', contactName: 'Chị Lan', contactPhone: '0901234567', pax: 120, startDate: w.checkIn, endDate: addDays(w.checkIn, 1), depositRequired: '50000000' }).expect(201);
    ev = e.body.id;
    expect(e.body).toMatchObject({ status: 'INQUIRY', code: `EV-GDN-${w.checkIn.slice(2, 4)}${w.checkIn.slice(5, 7)}-${e.body.code.slice(-2)}` });

    const s = (b: object) => ({ spaceId: ball, title: 'Phiên toàn thể', date: w.checkIn, start: '08:00', end: '12:00', setup: 'THEATRE', pax: 120, ...b });
    await sales.post(`/api/events/${ev}/sessions`).send(s({ setup: 'BANQUET', pax: 160 })).expect(400); // bàn tròn tối đa 150
    await sales.post(`/api/events/${ev}/sessions`).send(s({ setup: 'BOARDROOM' })).expect(400); // sảnh không bố trí bàn họp
    await sales.post(`/api/events/${ev}/sessions`).send(s({ date: addDays(w.checkIn, 5) })).expect(400);
    const am = await sales.post(`/api/events/${ev}/sessions`).send(s({})).expect(201);
    expect(am.body.holdsSpace).toBe(false); // mới hỏi: chưa giữ chỗ
    const gala = await sales.post(`/api/events/${ev}/sessions`).send(s({ spaceId: lawn, title: 'Gala dinner', start: '18:30', end: '00:30', setup: 'BANQUET', pax: 120 })).expect(201);
    dinner = gala.body.id;
    expect(new Date(gala.body.endsAt).getTime() - new Date(gala.body.startsAt).getTime()).toBe(6 * 3600_000); // qua nửa đêm

    await sales.post(`/api/event-sessions/${am.body.id}/items`).send({ category: 'ROOM_RENTAL', description: 'Thuê sảnh nửa ngày', quantity: 1, unitPrice: '12000000' }).expect(201);
    await sales.post(`/api/event-sessions/${am.body.id}/items`).send({ category: 'FOOD', description: 'Tea break', quantity: 120, unitPrice: '150000', note: 'Bánh ngọt, trái cây, 10:00' }).expect(201);
    await sales.post(`/api/event-sessions/${dinner}/items`).send({ category: 'FOOD', description: 'Set menu Gala', quantity: 120, unitPrice: '850000', note: '8 suất chay' }).expect(201);
    await sales.post(`/api/event-sessions/${dinner}/items`).send({ category: 'ALCOHOL', description: 'Rượu vang đỏ', quantity: 24, unitPrice: '1200000' }).expect(201);
    await sales.post(`/api/event-sessions/${dinner}/items`).send({ category: 'AV', description: 'Âm thanh, ánh sáng sân khấu', quantity: 1, unitPrice: '15000000' }).expect(201);
    await sales.post(`/api/event-sessions/${dinner}/items`).send({ category: 'DECOR', description: 'Cổng hoa chào mừng', quantity: 1, unitPrice: '0' }).expect(201);

    const d = (await fnb.get(`/api/events/${ev}`).expect(200)).body;
    expect(d.estimate).toMatchObject({ beo: String(12_000_000 + 18_000_000 + 102_000_000 + 28_800_000 + 15_000_000), byCategory: { FOOD: '120000000', ALCOHOL: '28800000' } });
    expect(d.sessions.map((x: { start: string; end: string }) => `${x.start}-${x.end}`)).toEqual(['08:00-12:00', '18:30-00:30']);
    expect(d.nextStatuses).toEqual(['TENTATIVE', 'DEFINITE', 'LOST']);
  });

  it('giữ chỗ: không gian không được trùng giờ với sự kiện khác đang giữ chỗ', async () => {
    const other = (await sales.post(`/api/properties/${P}/events`).send({ name: 'Tiệc cưới', kind: 'WEDDING', contactName: 'Anh Minh', pax: 150, startDate: w.checkIn, endDate: w.checkIn }).expect(201)).body.id;
    const wed = await sales.post(`/api/events/${other}/sessions`).send({ spaceId: lawn, title: 'Tiệc cưới', date: w.checkIn, start: '17:00', end: '22:00', setup: 'BANQUET', pax: 150 }).expect(201); // mới hỏi: ghi được
    await sales.post(`/api/events/${other}/status`).send({ status: 'TENTATIVE' }).expect(201);
    // Sự kiện ABC muốn giữ chỗ: gala trùng giờ bãi cỏ
    const r = await sales.post(`/api/events/${ev}/status`).send({ status: 'TENTATIVE' }).expect(409);
    expect(r.body.message).toContain('trùng giờ');
    // Dời tiệc cưới sang sảnh: hết trùng
    await sales.put(`/api/event-sessions/${wed.body.id}`).send({ spaceId: ball, title: 'Tiệc cưới', date: w.checkIn, start: '17:00', end: '22:00', setup: 'BANQUET', pax: 150 }).expect(200);
    const t = await sales.post(`/api/events/${ev}/status`).send({ status: 'TENTATIVE' }).expect(201);
    expect(t.body.optionDate).toBeTruthy();
    // Thêm buổi trùng giờ khi đã giữ chỗ: CSDL chặn
    await sales.post(`/api/events/${ev}/sessions`).send({ spaceId: ball, title: 'Họp chiều', date: w.checkIn, start: '18:00', end: '19:00', setup: 'THEATRE', pax: 100 }).expect(409);
    await sales.post(`/api/events/${other}/status`).send({ status: 'LOST' }).expect(400); // cần lý do
    await sales.post(`/api/events/${other}/status`).send({ status: 'LOST', reason: 'Khách chọn nơi khác' }).expect(201);
    await sales.post(`/api/events/${ev}/sessions`).send({ spaceId: ball, title: 'Họp chiều', date: w.checkIn, start: '18:00', end: '19:00', setup: 'THEATRE', pax: 100 }).expect(201); // sảnh đã trống
    const diary = (await fnb.get(`/api/properties/${P}/function-diary?from=${w.checkIn}&to=${w.checkIn}`).expect(200)).body;
    expect(diary.sessions.filter((s: { event: { id: string } }) => s.event.id === ev)).toHaveLength(3);
    expect(diary.sessions.some((s: { event: { id: string } }) => s.event.id === other)).toBe(false);
  });

  it('khối phòng đoàn: không vượt phòng bán được, chừa khỏi kênh online, đặt phòng theo giá đoàn', async () => {
    const last = addDays(w.checkOut, -1);
    await sales.put(`/api/events/${ev}/blocks`).send({ roomTypeId: gdn, from: w.checkIn, to: last, rooms: 9, rate: '1500000' }).expect(409); // 4 phòng GDN
    const b = await sales.put(`/api/events/${ev}/blocks`).send({ roomTypeId: gdn, from: w.checkIn, to: last, rooms: 3, rate: '1500000' }).expect(200);
    expect(b.body).toHaveLength(3);
    expect(b.body[0]).toMatchObject({ rooms: 3, picked: 0, outstanding: 3 });

    const avail = (await ctx.anon().get(`/api/booking/availability?propertyId=${P}&checkIn=${w.checkIn}&checkOut=${w.checkOut}`)).body;
    expect(avail.find((t: { code: string }) => t.code === 'GDN')).toMatchObject({ available: 1 }); // 4 phòng, 3 giữ cho đoàn

    const r1 = await room(ctx.prisma, P, 'G01');
    const bk = await sales.post(`/api/events/${ev}/reservations`).send({ guest: { fullName: 'Trần Văn Đoàn' }, checkIn: w.checkIn, checkOut: w.checkOut, roomIds: [r1.id] }).expect(201);
    expect(bk.body.block.overNights).toEqual([]);
    const res = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: bk.body.id }, include: { rooms: true } });
    expect(res).toMatchObject({ eventId: ev, channel: 'GROUP' });
    expect(res.rooms[0].ratePerNight).toBe(1500000n);
    const after = (await fnb.get(`/api/events/${ev}/blocks`).expect(200)).body;
    expect(after[0]).toMatchObject({ picked: 1, outstanding: 2 });
  });

  it('chốt sự kiện mở folio tổng, BEO có phiên bản và báo thay đổi sau phát hành', async () => {
    await sales.post(`/api/events/${ev}/status`).send({ status: 'COMPLETED' }).expect(409);
    const d = await sales.post(`/api/events/${ev}/status`).send({ status: 'DEFINITE' }).expect(201);
    expect(d.body.folioId).toBeTruthy();
    const folio = await ctx.prisma.folio.findUniqueOrThrow({ where: { id: d.body.folioId } });
    expect(folio).toMatchObject({ propertyId: P, label: expect.stringContaining('EV-GDN') });

    await fnb.post(`/api/events/${ev}/beo`).expect(403);
    const v1 = await sales.post(`/api/events/${ev}/beo`).expect(201);
    expect(v1.body.version).toBe(1);
    expect((await fnb.get(`/api/events/${ev}`).expect(200)).body.changedSinceIssue).toBe(false);
    const it = await sales.post(`/api/event-sessions/${dinner}/items`).send({ category: 'BEVERAGE', description: 'Nước suối', quantity: 120, unitPrice: '20000' }).expect(201);
    expect((await fnb.get(`/api/events/${ev}`).expect(200)).body.changedSinceIssue).toBe(true);
    const v2 = await sales.post(`/api/events/${ev}/beo`).expect(201);
    expect(v2.body.version).toBe(2);
    const old = (await fnb.get(`/api/events/${ev}/beo/1`).expect(200)).body;
    expect(old.data.sessions.find((s: { title: string }) => s.title === 'Gala dinner').items).toHaveLength(4);
    expect((await fnb.get(`/api/events/${ev}/beo/2`).expect(200)).body.data.sessions.find((s: { title: string }) => s.title === 'Gala dinner').items).toHaveLength(5);
    await sales.delete(`/api/event-items/${it.body.id}`).expect(200);
  });

  it('Night Audit ghi doanh thu BEO của buổi hôm nay vào folio tổng, tách VAT rượu 10%, không ghi trùng', async () => {
    const J = 'LE_JARDIN';
    const prop = await ctx.prisma.property.findUniqueOrThrow({ where: { id: J } });
    const bd = fromDbDate(prop.businessDate);
    const gard = (await ctx.prisma.functionSpace.findFirstOrThrow({ where: { propertyId: J, code: 'GARD' } })).id;
    const e = (await sales.post(`/api/properties/${J}/events`).send({ name: 'Tiệc sinh nhật', kind: 'GALA', contactName: 'Chị Hoa', pax: 40, startDate: bd, endDate: bd }).expect(201)).body.id;
    const s = (await sales.post(`/api/events/${e}/sessions`).send({ spaceId: gard, title: 'Tiệc tối', date: bd, start: '18:00', end: '21:00', setup: 'BANQUET', pax: 40 }).expect(201)).body.id;
    await sales.post(`/api/event-sessions/${s}/items`).send({ category: 'FOOD', description: 'BBQ hải sản', quantity: 40, unitPrice: '650000' }).expect(201);
    await sales.post(`/api/event-sessions/${s}/items`).send({ category: 'ALCOHOL', description: 'Bia Heineken', quantity: 48, unitPrice: '55000' }).expect(201);
    const def = (await sales.post(`/api/events/${e}/status`).send({ status: 'DEFINITE' }).expect(201)).body;

    // Phòng đoàn: A chuyển tiền phòng vào folio tổng, B khách tự trả
    const mk = async (num: string, name: string) => {
      const r = await ctx.http().post('/api/reservations').send({ propertyId: J, guest: { fullName: name }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: (await room(ctx.prisma, J, num)).id, ratePerNight: '2000000' }] }).expect(201);
      return { id: r.body.id as string, folioId: r.body.folios[0].id as string };
    };
    const A = await mk('V1-R1', 'Trưởng đoàn Hoa');
    const B = await mk('V1-R3', 'Khách đoàn Bình');
    await sales.put(`/api/reservations/${A.id}/billing`).send({ billingRoute: 'ROOM' }).expect(409); // chưa thuộc sự kiện
    await expect(ctx.prisma.reservation.update({ where: { id: A.id }, data: { billingRoute: 'ALL' } })).rejects.toThrow(); // CHECK trong CSDL
    await ctx.prisma.reservation.updateMany({ where: { id: { in: [A.id, B.id] } }, data: { eventId: e, status: 'CHECKED_IN' } });
    const bill = await sales.put(`/api/events/${e}/billing`).send({ roomBilling: 'ROOM', applyToExisting: true }).expect(200);
    expect(bill.body).toMatchObject({ roomBilling: 'ROOM', reservationsChanged: 2 });
    await sales.put(`/api/reservations/${B.id}/billing`).send({ billingRoute: 'GUEST' }).expect(200);
    await fnb.put(`/api/reservations/${B.id}/billing`).send({ billingRoute: 'ALL' }).expect(403);
    const ev2 = (await sales.get(`/api/events/${e}`).expect(200)).body;
    expect(ev2.roomBilling).toBe('ROOM');
    expect(Object.fromEntries(ev2.reservations.map((r: { id: string; billingRoute: string }) => [r.id, r.billingRoute]))).toEqual({ [A.id]: 'ROOM', [B.id]: 'GUEST' });
    // ROOM: chỉ tiền phòng đi folio tổng; ALL: cả spa
    const route = (id: string, dept: string, f: string) => ctx.prisma.$transaction((tx) => routeFolioTx(tx, id, dept, f));
    expect(await route(A.id, 'SPA', A.folioId)).toMatchObject({ folioId: A.folioId, routed: false });
    expect(await route(A.id, 'LATE_CHECKOUT', A.folioId)).toMatchObject({ folioId: def.folioId, routed: true, prefix: 'P.V1-R1 Trưởng đoàn Hoa: ' });

    const na = await ctx.http().post(`/api/properties/${J}/night-audit`).send({ markNoShows: true }).expect(201);
    expect(na.body.summary).toMatchObject({ eventChargesPosted: 2, eventRevenue: String(26_000_000 + 2_640_000) });
    const roomLines = await ctx.prisma.folioLine.findMany({ where: { department: 'ROOM', folioId: { in: [A.folioId, B.folioId, def.folioId] } } });
    expect(roomLines.map((l) => [l.folioId, l.gross])).toEqual(expect.arrayContaining([[def.folioId, 2_000_000n], [B.folioId, 2_000_000n]]));
    expect(roomLines.find((l) => l.folioId === def.folioId)!.description).toMatch(/^Trưởng đoàn Hoa: Tiền phòng V1-R1/);
    expect(roomLines.some((l) => l.folioId === A.folioId)).toBe(false);
    await ctx.prisma.reservation.updateMany({ where: { id: { in: [A.id, B.id] } }, data: { billingRoute: 'ALL' } });
    expect(await route(B.id, 'SPA', B.folioId)).toMatchObject({ folioId: def.folioId, routed: true });
    const lines = await ctx.prisma.folioLine.findMany({ where: { folioId: def.folioId, department: { not: 'ROOM' } }, orderBy: { department: 'asc' } });
    expect(lines.map((l) => [l.department, l.usaliDept, l.vatBp, l.gross])).toEqual([
      ['BANQUET', 'FB', prop.defaultVatBp, 26_000_000n],
      ['BANQUET_ALCOHOL', 'FB', 1000, 2_640_000n],
    ]);
    expect(lines.every((l) => l.nightAuditId === na.body.id)).toBe(true);
    // Dòng đã ghi không sửa được ở BEO; ghi lại không trùng
    const item = await ctx.prisma.eventItem.findFirstOrThrow({ where: { sessionId: s, category: 'FOOD' } });
    await sales.put(`/api/event-items/${item.id}`).send({ category: 'FOOD', description: 'BBQ', quantity: 30, unitPrice: '650000' }).expect(409);
    expect((await sales.post(`/api/events/${e}/post`).expect(201)).body.lines).toBe(0);
    // Qua ngày kết thúc, mọi dòng đã ghi: hoàn tất được
    await sales.post(`/api/events/${e}/status`).send({ status: 'COMPLETED' }).expect(201);
  });
});
