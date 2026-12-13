import { addDays } from '@lc/shared';
import { makeApp } from './helpers';
import { routeFolioTx } from '../src/folio/routing';

type GridRoom = { id: string; number: string; kind: string; nights: { state: string }[] };

/** Bản sửa 4 sau đánh giá kiến trúc: quy tắc định tuyến folio cho đặt phòng lẻ. */
describe('Định tuyến folio theo đặt phòng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  let bd: string;
  beforeAll(async () => {
    ctx = await makeApp();
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const walkIn = async (name: string) => {
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`).expect(200)).body;
    const r = (g.rooms as GridRoom[]).filter((x) => x.kind === 'STANDARD' && x.nights.every((n) => n.state === 'FREE')).reverse()[0];
    await ctx.prisma.room.update({ where: { id: r.id }, data: { hkStatus: 'CLEAN' } });
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, walkIn: true, guest: { fullName: name }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: r.id, ratePerNight: '0' }] }).expect(201)).body;
    return { res, roomId: r.id as string, guestFolio: res.folios[0].id as string };
  };

  it('tiền phòng về folio công ty, minibar vẫn về khách; trùng bộ phận bị chặn; kết thúc thì về lại khách', async () => {
    const { res, roomId, guestFolio } = await walkIn('Khách định tuyến');
    const http = ctx.http();
    // thiếu bộ phận, folio đích là folio chính của khách: báo lỗi
    await http.post(`/api/reservations/${res.id}/folio-routes`).send({ newFolioLabel: 'Công ty' }).expect(400);
    await http.post(`/api/reservations/${res.id}/folio-routes`).send({ targetFolioId: guestFolio, departments: ['ROOM'] }).expect(400);
    await http.post(`/api/reservations/${res.id}/folio-routes`).send({ newFolioLabel: 'Công ty', departments: ['GIFT_VOUCHER'] }).expect(400);

    const rule = (await http.post(`/api/reservations/${res.id}/folio-routes`).send({ newFolioLabel: 'Công ty ABC', departments: ['ROOM', 'EXTRA_BED', 'DAMAGE'], note: 'Công ty trả tiền phòng' }).expect(201)).body;
    const company = rule.targetFolioId as string;
    expect(company).not.toBe(guestFolio);
    await http.post(`/api/reservations/${res.id}/folio-routes`).send({ targetFolioId: company, departments: ['ROOM'] }).expect(409);
    await http.post(`/api/reservations/${res.id}/folio-routes`).send({ targetFolioId: company, allDepartments: true }).expect(409);

    expect((await routeFolioTx(ctx.prisma, res.id, 'ROOM', guestFolio)).folioId).toBe(company);
    expect((await routeFolioTx(ctx.prisma, res.id, 'MINIBAR', guestFolio)).folioId).toBe(guestFolio);

    // minibar + bồi thường qua kiểm phòng trước khi trả: minibar về khách, bồi thường về công ty
    await http.post(`/api/reservations/${res.id}/departure-check`).send({ roomId, minibar: [{ description: 'Nước suối', gross: '30000', quantity: 1 }], damages: [{ description: 'Vỡ cốc', gross: '50000' }] }).expect(201);
    const lines = await ctx.prisma.folioLine.findMany({ where: { folio: { reservationId: res.id } }, select: { folioId: true, department: true } });
    expect(lines.find((l) => l.department === 'MINIBAR')?.folioId).toBe(guestFolio);
    expect(lines.find((l) => l.department === 'DAMAGE')?.folioId).toBe(company);

    const list = (await http.get(`/api/reservations/${res.id}/folio-routes`).expect(200)).body;
    expect(list).toHaveLength(1);
    expect(list[0].departmentNames).toContain('Tiền phòng');

    // không sửa, không xoá trong CSDL
    await expect(ctx.prisma.folioRoutingRule.update({ where: { id: rule.id }, data: { departments: ['MINIBAR'] } })).rejects.toThrow(/APPEND_ONLY/);
    await expect(ctx.prisma.folioRoutingRule.delete({ where: { id: rule.id } })).rejects.toThrow(/APPEND_ONLY/);

    await http.post(`/api/reservations/${res.id}/folio-routes/${rule.id}/end`).send({ reason: 'công ty đổi ý' }).expect(201);
    await http.post(`/api/reservations/${res.id}/folio-routes/${rule.id}/end`).send({}).expect(409);
    expect((await routeFolioTx(ctx.prisma, res.id, 'ROOM', guestFolio)).folioId).toBe(guestFolio);
    expect(await ctx.prisma.auditLog.count({ where: { entityId: res.id, action: { startsWith: 'folio.routing_rule.' } } })).toBe(2);

    // folio đích đóng thì quy tắc không áp, khoản về khách
    const all = (await http.post(`/api/reservations/${res.id}/folio-routes`).send({ targetFolioId: company, allDepartments: true }).expect(201)).body;
    expect((await routeFolioTx(ctx.prisma, res.id, 'SPA', guestFolio)).folioId).toBe(company);
    await ctx.prisma.folio.update({ where: { id: company }, data: { status: 'CLOSED' } });
    expect((await routeFolioTx(ctx.prisma, res.id, 'SPA', guestFolio)).folioId).toBe(guestFolio);
    await ctx.prisma.folio.update({ where: { id: company }, data: { status: 'OPEN' } });
    await http.post(`/api/reservations/${res.id}/folio-routes/${all.id}/end`).send({}).expect(201);
  });

  it('folio đích của đặt phòng khác bị chặn ở API và CSDL', async () => {
    const a = await walkIn('Khách A định tuyến');
    const b = await walkIn('Khách B định tuyến');
    await ctx.http().post(`/api/reservations/${a.res.id}/folio-routes`).send({ targetFolioId: b.guestFolio, departments: ['ROOM'] }).expect(400);
    await expect(ctx.prisma.folioRoutingRule.create({ data: { propertyId: P, reservationId: a.res.id, targetFolioId: b.guestFolio, departments: ['ROOM'], createdBy: 'test' } })).rejects.toThrow(/ROUTING_TARGET/);
    await expect(ctx.prisma.folioRoutingRule.create({ data: { propertyId: P, reservationId: a.res.id, targetFolioId: a.guestFolio, departments: [], createdBy: 'test' } })).rejects.toThrow(/scope_chk/);
  });
});
