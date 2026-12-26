import { randomUUID } from 'crypto';
import { addDays } from '@lc/shared';
import { makeApp } from './helpers';

type GridRoom = { id: string; number: string; kind: string; nights: { state: string }[] };

/** Thu ngân: huỷ dòng / khoản thu trong ngày, chuyển giữa folio, đặt cọc, trả phòng một bước, huỷ trả phòng. */
describe('Thu ngân', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  let bd: string;
  beforeAll(async () => {
    ctx = await makeApp();
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRooms = async (from: string, to: string) => {
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${from}&to=${to}`).expect(200)).body;
    return (g.rooms as GridRoom[]).filter((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE')).reverse();
  };
  const folio = async (id: string) => (await ctx.http().get(`/api/folios/${id}`).expect(200)).body;

  it('huỷ dòng và khoản thu trong ngày; chuyển dòng giữa folio; trả phòng một bước nhiều hình thức; huỷ trả phòng', async () => {
    const [a] = await freeRooms(bd, addDays(bd, 3));
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, walkIn: true, guest: { fullName: 'Khách Thu Ngân' }, checkIn: bd, checkOut: addDays(bd, 3), rooms: [{ roomId: a.id }] }).expect(201)).body;
    const main = res.folios[0].id as string;
    const company = (await ctx.prisma.folio.create({ data: { propertyId: P, reservationId: res.id, label: 'Công ty' } })).id;

    const l1 = (await ctx.http().post(`/api/folios/${main}/charges`).send({ department: 'MINIBAR', gross: '100000', description: 'Bia' }).expect(201)).body;
    const l2 = (await ctx.http().post(`/api/folios/${main}/charges`).send({ department: 'LAUNDRY', gross: '200000', description: 'Giặt' }).expect(201)).body;
    const l3 = (await ctx.http().post(`/api/folios/${main}/charges`).send({ department: 'MISC', gross: '50000', description: 'Ghi nhầm' }).expect(201)).body;

    // huỷ dòng ghi nhầm: dòng âm, dòng gốc đánh dấu đã huỷ; huỷ lần hai báo lỗi
    await ctx.http().post(`/api/folio-lines/${l3.id}/void`).send({ reason: 'thu ngân bấm nhầm' }).expect(201);
    await ctx.http().post(`/api/folio-lines/${l3.id}/void`).send({ reason: 'lần hai (ghi rõ lý do)' }).expect(400);
    let f = await folio(main);
    expect(f.lines.find((l: { id: string }) => l.id === l3.id).cancelled).toBe(true);
    expect(f.totals.balance).toBe('300000');

    // khoản thu ghi nhầm rồi huỷ
    const p1 = (await ctx.http().post(`/api/folios/${main}/payments`).send({ method: 'CARD', amount: '999000' }).expect(201)).body;
    await ctx.http().post(`/api/folios/${main}/payments/${p1.id}/void`).send({ reason: 'sai số tiền' }).expect(201);
    await ctx.http().post(`/api/folios/${main}/payments/${p1.id}/void`).send({ reason: 'lần hai (ghi rõ lý do)' }).expect(409);
    f = await folio(main);
    expect(f.payments.find((p: { id: string }) => p.id === p1.id).cancelled).toBe(true);
    expect(f.totals.balance).toBe('300000');

    // chuyển: dòng chưa chốt đổi folio; dòng đã chốt Night Audit thì dòng âm + dòng dương
    await ctx.prisma.folioLine.update({ where: { id: l2.id }, data: { nightAuditId: randomUUID() } });
    const tr = (await ctx.http().post(`/api/folios/${main}/transfer`).send({ toFolioId: company, lineIds: [l1.id, l2.id], reason: 'công ty trả' }).expect(201)).body;
    expect(tr).toEqual({ moved: 1, reposted: 1 });
    f = await folio(main);
    const c = await folio(company);
    expect(f.totals.balance).toBe('0');
    expect(c.totals.balance).toBe('300000');
    expect(f.lines.find((l: { type: string }) => l.type === 'TRANSFER')).toMatchObject({ gross: '-200000', reversalOfId: l2.id });
    expect(c.lines.map((l: { id: string }) => l.id)).toContain(l1.id);
    await ctx.http().post(`/api/folios/${main}/transfer`).send({ toFolioId: company, lineIds: [l2.id] }).expect(409); // đã chuyển hết

    // còn nợ thì trả phòng báo lỗi và không ghi khoản thu nào
    await ctx.http().post(`/api/reservations/${res.id}/check-out`).send({ payments: [{ folioId: company, method: 'CASH', amount: '100000' }], waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(409);
    expect(await ctx.prisma.payment.count({ where: { folioId: company } })).toBe(0);
    await ctx.http().post(`/api/reservations/${res.id}/check-out`).send({ payments: [{ folioId: company, method: 'CASH', amount: '100000' }, { folioId: company, method: 'BANK_TRANSFER', amount: '200000', reference: 'CK123' }], waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    let ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov.status).toBe('CHECKED_OUT');
    expect(ov.actions.undoCheckOut).toBe(true);
    expect(await ctx.prisma.roomNight.count({ where: { reservationRoom: { reservationId: res.id } } })).toBe(0);

    // huỷ trả phòng: mở lại folio, giữ lại các đêm còn lại
    await ctx.http().post(`/api/reservations/${res.id}/undo-check-out`).expect(201);
    ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov.status).toBe('CHECKED_IN');
    expect(ov.folios.every((x: { status: string }) => x.status === 'OPEN')).toBe(true);
    expect(await ctx.prisma.roomNight.count({ where: { reservationRoom: { reservationId: res.id } } })).toBe(3);
    await ctx.http().post(`/api/reservations/${res.id}/undo-check-out`).expect(409);
    await ctx.http().post(`/api/reservations/${res.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
  });

  it('đặt cọc trước ngày đến; huỷ đặt phòng thì danh sách cọc nhắc hoàn', async () => {
    const ci = addDays(bd, 185);
    const [a] = await freeRooms(ci, addDays(ci, 2));
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Đặt Cọc' }, checkIn: ci, checkOut: addDays(ci, 2), rooms: [{ roomId: a.id }] }).expect(201)).body;
    const fid = res.folios[0].id;
    await ctx.http().post(`/api/folios/${fid}/payments`).send({ method: 'VIETQR', amount: '1000000', isDeposit: true }).expect(201);
    await ctx.http().post(`/api/folios/${fid}/payments`).send({ method: 'CASH', amount: '-5', isDeposit: true }).expect(400);
    let ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov.deposit).toBe('1000000');
    let dep = (await ctx.http().get(`/api/properties/${P}/deposits`).expect(200)).body;
    expect(dep.find((d: { id: string }) => d.id === res.id)).toMatchObject({ held: '1000000', refundDue: false });

    await ctx.http().post(`/api/reservations/${res.id}/cancel`).send({ reason: 'khách huỷ, hoàn cọc' }).expect(201);
    dep = (await ctx.http().get(`/api/properties/${P}/deposits`).expect(200)).body;
    expect(dep.find((d: { id: string }) => d.id === res.id)).toMatchObject({ refundDue: true });
    await ctx.http().post(`/api/folios/${fid}/payments`).send({ method: 'VIETQR', amount: '-1000000', reference: 'Hoàn cọc', reason: 'Khách huỷ, hoàn lại tiền cọc' }).expect(201);
    dep = (await ctx.http().get(`/api/properties/${P}/deposits`).expect(200)).body;
    expect(dep.some((d: { id: string }) => d.id === res.id)).toBe(false);
    ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov.balance).toBe('0');
  });
});
