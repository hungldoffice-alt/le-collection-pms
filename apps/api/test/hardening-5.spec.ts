import { addDays, fromDbDate } from '@lc/shared';
import { routeFolioTx } from '../src/folio/routing';
import { makeApp } from './helpers';

type GridRoom = { id: string; number: string; kind: string; nights: { state: string }[] };
type Outlet = { id: string; code: string; tables: { id: string }[] };
type Item = { id: string; code: string; price: string };

/** Phase 13-16: OTA thu hộ tách folio, hạn mức ghi nợ vào phòng, tên che ở điểm bán, Idempotency-Key. */
describe('Gia cố 13-16', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_LODGE';
  let bd: string;
  beforeAll(async () => {
    ctx = await makeApp();
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
  });
  afterAll(async () => ctx.app.close());

  /** Đặt phòng hôm nay ở một phòng trống, đánh sạch rồi nhận phòng */
  const inHouse = async (fullName: string, extra: Record<string, unknown> = {}, pid = P) => {
    const g = (await ctx.http().get(`/api/properties/${pid}/grid?from=${bd}&to=${addDays(bd, 1)}`).expect(200)).body;
    const free = (g.rooms as GridRoom[]).find((r) => r.nights.every((n) => n.state === 'FREE'));
    if (!free) throw new Error('Hết phòng trống để test');
    await ctx.prisma.room.update({ where: { id: free.id }, data: { hkStatus: 'CLEAN' } });
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: pid, guest: { fullName }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: free.id, ratePerNight: '800000' }], ...extra }).expect(201)).body;
    await ctx.http().post(`/api/reservations/${res.id}/check-in`).expect(201);
    return res as { id: string; folios: { id: string }[] };
  };

  it('P13: OTA thu hộ: tiền phòng vào folio "OTA thu hộ", dịch vụ khác vẫn vào folio khách', async () => {
    const id = (await inHouse('Khách Expedia Collect', { otaCollect: true }, 'LE_GARDEN')).id;
    const ov = (await ctx.http().get(`/api/reservations/${id}/overview`).expect(200)).body;
    expect(ov.otaCollect).toBe(true);
    const guestFolio = ov.folios[0].id as string;
    const [room, spa] = await ctx.prisma.$transaction(async (tx) => [await routeFolioTx(tx, id, 'ROOM', guestFolio), await routeFolioTx(tx, id, 'SPA', guestFolio)]);
    expect(room.folioId).not.toBe(guestFolio);
    expect(spa.folioId).toBe(guestFolio);
    const f = await ctx.prisma.folio.findUniqueOrThrow({ where: { id: room.folioId } });
    expect(f).toMatchObject({ label: 'OTA thu hộ', reservationId: id, propertyId: 'LE_GARDEN' });
    // lần sau dùng lại đúng folio đó
    const again = await ctx.prisma.$transaction((tx) => routeFolioTx(tx, id, 'EXTRA_BED', guestFolio));
    expect(again.folioId).toBe(room.folioId);
  });

  it('P14: hạn mức ghi nợ vào phòng chặn F&B vượt hạn mức; bỏ hạn mức thì ghi được', async () => {
    const res = await inHouse('Khách Hạn Mức');
    await ctx.http().patch(`/api/reservations/${res.id}`).send({ roomChargeLimit: '50000' }).expect(200);
    expect((await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body.roomChargeLimit).toBe('50000');
    const outlets: Outlet[] = (await ctx.http().get('/api/properties/LE_GARDEN/fnb/outlets').expect(200)).body;
    const pool = outlets.find((o) => o.code === 'POOLBAR')!;
    const menu: Item[] = (await ctx.http().get(`/api/fnb-outlets/${pool.id}/menu`).expect(200)).body;
    const item = menu.find((m) => BigInt(m.price) > 50000n)!;
    const c = (await ctx.http().post(`/api/fnb-outlets/${pool.id}/checks`).send({ reservationId: res.id }).expect(201)).body;
    await ctx.http().post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: item.id, quantity: 1 }] }).expect(201);
    const blocked = await ctx.http().post(`/api/fnb-checks/${c.id}/settle`).send({ settlement: 'ROOM' }).expect(409);
    expect(blocked.body.message).toContain('hạn mức ghi nợ');
    await ctx.http().patch(`/api/reservations/${res.id}`).send({ roomChargeLimit: null }).expect(200);
    await ctx.http().post(`/api/fnb-checks/${c.id}/settle`).send({ settlement: 'ROOM' }).expect(201);
  });

  it('P14: tra cứu khách đang ở tại điểm bán chỉ hiện tên che bớt và cờ No-Post', async () => {
    await inHouse('Trần Minh Khoa', { noPost: true });
    const list = (await ctx.http().get(`/api/properties/LE_GARDEN/fnb/in-house?q=Trần Minh Khoa`).expect(200)).body;
    expect(list[0]).toMatchObject({ guestName: 'Trần M. K.', noPost: true });
    expect(JSON.stringify(list)).not.toContain('Minh Khoa');
  });

  it('P15: Idempotency-Key: gửi lại cùng khoá trả đúng kết quả cũ, không ghi lần hai', async () => {
    const res = await inHouse('Khách Bấm Hai Lần', {}, 'LE_BOUTIQUE');
    const folioId = res.folios[0].id;
    const body = { department: 'MINIBAR', gross: '45000', description: 'Nước ngọt' };
    const key = 'test-idem-' + Date.now();
    const a = await ctx.http().post(`/api/folios/${folioId}/charges`).set('Idempotency-Key', key).send(body).expect(201);
    const b = await ctx.http().post(`/api/folios/${folioId}/charges`).set('Idempotency-Key', key).send(body).expect(201);
    expect(b.headers['idempotent-replayed']).toBe('true');
    expect(b.body.id).toBe(a.body.id);
    expect(await ctx.prisma.folioLine.count({ where: { folioId, department: 'MINIBAR' } })).toBe(1);
    await ctx.http().post(`/api/folios/${folioId}/charges`).set('Idempotency-Key', key + '-2').send(body).expect(201);
    expect(await ctx.prisma.folioLine.count({ where: { folioId, department: 'MINIBAR' } })).toBe(2);
    await ctx.http().post(`/api/folios/${folioId}/charges`).set('Idempotency-Key', 'x').send(body).expect(400);
    // lỗi thì không giữ khoá: sửa lại rồi gửi cùng khoá vẫn chạy
    const k3 = 'test-idem-err-' + Date.now();
    await ctx.http().post(`/api/folios/${folioId}/charges`).set('Idempotency-Key', k3).send({ ...body, department: 'KHONG_CO' }).expect(400);
    await ctx.http().post(`/api/folios/${folioId}/charges`).set('Idempotency-Key', k3).send(body).expect(201);
  });
});
