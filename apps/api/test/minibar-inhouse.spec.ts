import { randomUUID } from 'node:crypto';
import { addDays } from '@lc/shared';
import { client, login, makeApp } from './helpers';

type GridRoom = { id: string; number: string; kind: string; nights: { state: string }[] };

/** Ghi minibar khi khách đang ở (14/12/2026): đi qua định tuyến folio, chống ghi trùng, món hay ghi, phân quyền. */
describe('Ghi minibar khi khách đang ở', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  let bd: string;
  beforeAll(async () => {
    ctx = await makeApp();
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const mk = (username: string, role: string) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId: P }] }).expect(201);
    await mk('mb.hk', 'HOUSEKEEPING');
    await mk('mb.spa', 'SPA');
  });
  afterAll(async () => ctx.app.close());

  const walkIn = async (name: string) => {
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`).expect(200)).body;
    const r = (g.rooms as GridRoom[]).filter((x) => x.kind === 'STANDARD' && x.nights.every((n) => n.state === 'FREE')).reverse()[0];
    await ctx.prisma.room.update({ where: { id: r.id }, data: { hkStatus: 'CLEAN' } });
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, walkIn: true, guest: { fullName: name }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: r.id, ratePerNight: '0' }] }).expect(201)).body;
    return { res, roomId: r.id as string, number: r.number, guestFolio: res.folios[0].id as string };
  };
  const minibarLines = (folioId: string) => ctx.prisma.folioLine.findMany({ where: { folioId, department: 'MINIBAR' }, orderBy: { createdAt: 'asc' } });

  it('buồng phòng ghi nhiều món vào folio khách; gửi lại cùng mã không ghi trùng; món hay ghi có đơn giá', async () => {
    const { res, roomId, number, guestFolio } = await walkIn('Khách minibar');
    const hk = client(ctx.app, await login(ctx.app, 'mb.hk', PW));
    const board = (await hk.get(`/api/properties/${P}/minibar`).expect(200)).body;
    expect(board.rooms.find((r: { reservationId: string }) => r.reservationId === res.id)).toMatchObject({ roomId, number, hasOpenFolio: true });

    const body = { roomId, requestId: randomUUID(), items: [{ description: 'Bia Tiger', unitPrice: '35000', quantity: 2 }, { description: 'Nước suối', unitPrice: '15000', quantity: 1 }] };
    const out = (await hk.post(`/api/reservations/${res.id}/minibar`).send(body).expect(201)).body;
    expect(out).toMatchObject({ duplicate: false, items: 2, total: '85000', routed: 0 });
    let lines = await minibarLines(guestFolio);
    expect(lines.map((l) => [l.description, l.gross.toString(), l.quantity])).toEqual([[`Minibar phòng ${number}: Bia Tiger`, '70000', 2], [`Minibar phòng ${number}: Nước suối`, '15000', 1]]);

    const again = (await hk.post(`/api/reservations/${res.id}/minibar`).send(body).expect(201)).body;
    expect(again).toMatchObject({ duplicate: true, total: '85000' });
    lines = await minibarLines(guestFolio);
    expect(lines).toHaveLength(2);

    const recent = (await hk.get(`/api/properties/${P}/minibar`).expect(200)).body.recentItems as { description: string; unitPrice: string }[];
    expect(recent).toEqual(expect.arrayContaining([expect.objectContaining({ description: 'Bia Tiger', unitPrice: '35000' }), expect.objectContaining({ description: 'Nước suối', unitPrice: '15000' })]));

    const audit = await ctx.prisma.auditLog.findFirst({ where: { action: 'room.minibar_post', entityId: res.id } });
    expect(audit?.actor).toBe('mb.hk');
  });

  it('quy tắc định tuyến chuyển minibar sang folio công ty thì khoản ghi vào folio đó', async () => {
    const { res, roomId, guestFolio } = await walkIn('Khách công ty trả minibar');
    const rule = (await ctx.http().post(`/api/reservations/${res.id}/folio-routes`).send({ newFolioLabel: 'Công ty XYZ', departments: ['MINIBAR'] }).expect(201)).body;
    const out = (await ctx.http().post(`/api/reservations/${res.id}/minibar`).send({ roomId, requestId: randomUUID(), items: [{ description: 'Snack', unitPrice: '20000', quantity: 3 }] }).expect(201)).body;
    expect(out).toMatchObject({ total: '60000', routed: 1 });
    expect(await minibarLines(guestFolio)).toHaveLength(0);
    expect((await minibarLines(rule.targetFolioId)).map((l) => l.gross.toString())).toEqual(['60000']);
  });

  it('chặn: khách chưa nhận phòng, phòng không thuộc đặt phòng, số tiền 0, bộ phận không liên quan', async () => {
    const { res, roomId } = await walkIn('Khách kiểm chặn');
    const other = await walkIn('Khách khác');
    const http = ctx.http();
    await http.post(`/api/reservations/${res.id}/minibar`).send({ roomId: other.roomId, requestId: randomUUID(), items: [{ description: 'Bia', unitPrice: '30000', quantity: 1 }] }).expect(400);
    await http.post(`/api/reservations/${res.id}/minibar`).send({ roomId, requestId: randomUUID(), items: [{ description: 'Bia', unitPrice: '0', quantity: 1 }] }).expect(400);
    await http.post(`/api/reservations/${res.id}/minibar`).send({ roomId, requestId: randomUUID(), items: [] }).expect(400);
    const spa = client(ctx.app, await login(ctx.app, 'mb.spa', PW));
    await spa.post(`/api/reservations/${res.id}/minibar`).send({ roomId, requestId: randomUUID(), items: [{ description: 'Bia', unitPrice: '30000', quantity: 1 }] }).expect(403);
    await ctx.prisma.reservation.update({ where: { id: res.id }, data: { status: 'CHECKED_OUT' } });
    await http.post(`/api/reservations/${res.id}/minibar`).send({ roomId, requestId: randomUUID(), items: [{ description: 'Bia', unitPrice: '30000', quantity: 1 }] }).expect(409);
    const board = (await http.get(`/api/properties/${P}/minibar`).expect(200)).body;
    expect(board.rooms.some((r: { reservationId: string }) => r.reservationId === res.id)).toBe(false);
  });
});
