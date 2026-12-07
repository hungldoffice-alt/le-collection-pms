import { makeApp, room, window } from './helpers';

describe('Đặt phòng và chống overbooking', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => (ctx = await makeApp()));
  afterAll(async () => ctx.app.close());

  const book = (propertyId: string, roomId: string, w: { checkIn: string; checkOut: string }, name = 'Nguyễn Văn A') =>
    ctx.http().post('/api/reservations').send({ propertyId, guest: { fullName: name }, ...w, rooms: [{ roomId }] });

  it('đặt phòng tạo đủ đêm chiếm dụng, folio và nhật ký', async () => {
    const r = await room(ctx.prisma, 'LE_BOUTIQUE', '101');
    const w = window(3);
    const res = await book('LE_BOUTIQUE', r.id, w).expect(201);
    expect(res.body.code).toMatch(/^BTQ-/);
    expect(res.body.folios).toHaveLength(1);
    expect(await ctx.prisma.roomNight.count({ where: { roomId: r.id, reservationRoom: { reservationId: res.body.id } } })).toBe(3);
    expect(await ctx.prisma.auditLog.count({ where: { entityId: res.body.id, action: 'reservation.create' } })).toBe(1);
  });

  it('20 yêu cầu đồng thời cùng phòng cùng đêm: đúng 1 thành công, còn lại 409', async () => {
    const r = await room(ctx.prisma, 'LE_BOUTIQUE', '102');
    const w = window(2);
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => book('LE_BOUTIQUE', r.id, w, 'Khách ' + i)));
    const codes = results.map((x) => x.status).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(19);
    expect(await ctx.prisma.roomNight.count({ where: { roomId: r.id } })).toBe(2);
    expect(await ctx.prisma.reservation.count({ where: { rooms: { some: { roomId: r.id } } } })).toBe(1);
  });

  it('chồng lấn một phần vẫn bị chặn; liền kề (ngày đi = ngày đến) thì được', async () => {
    const r = await room(ctx.prisma, 'LE_BOUTIQUE', '103');
    const w = window(3);
    await book('LE_BOUTIQUE', r.id, w).expect(201);
    const plus = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
    await book('LE_BOUTIQUE', r.id, { checkIn: plus(w.checkIn, 2), checkOut: plus(w.checkOut, 1) }).expect(409);
    await book('LE_BOUTIQUE', r.id, { checkIn: w.checkOut, checkOut: plus(w.checkOut, 1) }).expect(201);
  });

  it('huỷ đặt phòng nhả đêm, phòng bán lại được', async () => {
    const r = await room(ctx.prisma, 'LE_GARDEN', 'G01');
    const w = window(2);
    const a = await book('LE_GARDEN', r.id, w).expect(201);
    await ctx.http().post(`/api/reservations/${a.body.id}/cancel`).send({ reason: 'Khách đổi lịch' }).expect(201);
    await book('LE_GARDEN', r.id, w).expect(201);
  });

  it('từ chối ngày sai, phòng của cơ sở khác, cơ sở spa', async () => {
    const r = await room(ctx.prisma, 'LE_BOUTIQUE', '201');
    const w = window(1);
    await book('LE_BOUTIQUE', r.id, { checkIn: w.checkOut, checkOut: w.checkIn }).expect(400);
    await book('LE_GARDEN', r.id, w).expect(404);
    await book('LE_HARMONY', r.id, w).expect(400);
    await ctx.http().post('/api/reservations').send({ propertyId: 'LE_BOUTIQUE', guest: { fullName: 'A' }, ...w, rooms: [{ roomId: r.id }], hack: 1 }).expect(400);
  });
});

describe('Linked Room – Le Boutique Villa Jardin', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => (ctx = await makeApp()));
  afterAll(async () => ctx.app.close());
  const book = (roomId: string, w: { checkIn: string; checkOut: string }) =>
    ctx.http().post('/api/reservations').send({ propertyId: 'LE_JARDIN', guest: { fullName: 'Trần Thị B' }, ...w, rooms: [{ roomId }] });

  it('đặt nguyên căn ⇒ VIRTUAL_BLOCK cho 3 phòng con, tồn OTA phòng con = 0', async () => {
    const villa = await room(ctx.prisma, 'LE_JARDIN', 'V1');
    const w = window(2);
    const res = await book(villa.id, w).expect(201);
    const blocks = await ctx.prisma.roomNight.findMany({ where: { reservationRoom: { reservationId: res.body.id }, kind: 'VIRTUAL_BLOCK' } });
    expect(blocks).toHaveLength(3 * 2);
    for (const n of ['V1-R1', 'V1-R2', 'V1-R3']) await book((await room(ctx.prisma, 'LE_JARDIN', n)).id, w).expect(409);
    const inv = await ctx.http().get(`/api/properties/LE_JARDIN/inventory?from=${w.checkIn}&to=${w.checkOut}`).expect(200);
    const byRoom = inv.body.find((x: { code: string }) => x.code === 'VBR');
    // V1 bị khoá, chỉ còn 3 phòng con của V2
    expect(Object.values(byRoom.available)).toEqual([3, 3]);
    const grid = await ctx.http().get(`/api/properties/LE_JARDIN/grid?from=${w.checkIn}&to=${w.checkOut}`).expect(200);
    expect(grid.body.rooms.find((r: { number: string }) => r.number === 'V1-R2').nights[0].state).toBe('VIRTUAL_BLOCK');
  });

  it('đặt một phòng con ⇒ nguyên căn không bán được các đêm đó', async () => {
    const villa = await room(ctx.prisma, 'LE_JARDIN', 'V2');
    const child = await room(ctx.prisma, 'LE_JARDIN', 'V2-R1');
    const w = window(2);
    await book(child.id, w).expect(201);
    await book(villa.id, w).expect(409);
    await book((await room(ctx.prisma, 'LE_JARDIN', 'V2-R2')).id, w).expect(201); // phòng con khác vẫn bán được
    const grid = await ctx.http().get(`/api/properties/LE_JARDIN/grid?from=${w.checkIn}&to=${w.checkOut}`).expect(200);
    expect(grid.body.rooms.find((r: { number: string }) => r.number === 'V2').nights.map((n: { state: string }) => n.state)).toEqual(['LINKED_UNAVAILABLE', 'LINKED_UNAVAILABLE']);
  });

  it('nguyên căn và phòng con đặt cùng lúc: chỉ một bên thắng', async () => {
    const villa = await room(ctx.prisma, 'LE_JARDIN', 'V1');
    const kids = await Promise.all(['V1-R1', 'V1-R2', 'V1-R3'].map((n) => room(ctx.prisma, 'LE_JARDIN', n)));
    for (let round = 0; round < 3; round++) {
      const w = window(2);
      const all = await Promise.all([book(villa.id, w), ...kids.map((k) => book(k.id, w)), book(villa.id, w)]);
      const villaWins = all.filter((r, i) => (i === 0 || i === 4) && r.status === 201).length;
      const kidWins = all.slice(1, 4).filter((r) => r.status === 201).length;
      expect(villaWins + (kidWins > 0 ? 1 : 0)).toBe(1);
      expect(villaWins <= 1).toBe(true);
      expect(all.every((r) => r.status === 201 || r.status === 409)).toBe(true);
    }
  });

  it('huỷ nguyên căn nhả cả VIRTUAL_BLOCK', async () => {
    const villa = await room(ctx.prisma, 'LE_JARDIN', 'V2');
    const w = window(1);
    const a = await book(villa.id, w).expect(201);
    await ctx.http().post(`/api/reservations/${a.body.id}/cancel`).send({ reason: 'Huỷ' }).expect(201);
    await book((await room(ctx.prisma, 'LE_JARDIN', 'V2-R3')).id, w).expect(201);
  });
});
