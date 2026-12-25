import { addDays } from '@lc/shared';
import { client, login, makeApp } from './helpers';

/** Lịch giá và giới hạn bán */
describe('Quản lý doanh thu: lịch giá, giới hạn bán', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  let bd: string;
  let typeId: string;
  let typeCode: string;
  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'rev.fo', fullName: 'Lễ tân Boutique', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const t = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, rooms: { some: { isActive: true } } }, orderBy: { code: 'asc' } });
    typeId = t.id;
    typeCode = t.code;
  });
  afterAll(async () => ctx.app.close());

  it('đặt giới hạn theo thứ, xem trên lịch, kiểm tra kỳ lưu trú, bỏ giới hạn', async () => {
    const a = ctx.http();
    const from = addDays(bd, 200);
    const to = addDays(from, 13);
    // chỉ thứ bảy: ở tối thiểu 2 đêm và không trả phòng
    const r = (await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from, to, weekdays: [6], minStay: 2, ctd: true }).expect(200)).body;
    expect(r.days).toBe(2);
    const cal = (await a.get(`/api/properties/${P}/rate-calendar?from=${from}&days=14`).expect(200)).body;
    expect(cal.dates).toHaveLength(14);
    const row = cal.roomTypes.find((t: { id: string }) => t.id === typeId);
    const sat = row.days.filter((d: { date: string }) => new Date(d.date + 'T00:00:00Z').getUTCDay() === 6);
    expect(sat).toHaveLength(2);
    expect(sat[0].restriction).toMatchObject({ minStay: 2, ctd: true, cta: false, closed: false });
    expect(row.days.filter((d: { restriction: unknown }) => d.restriction)).toHaveLength(2);
    expect(row.days[0].available).toBeGreaterThan(0);

    const s = sat[0].date as string;
    const chk = (await a.get(`/api/properties/${P}/restriction-check?roomTypeId=${typeId}&checkIn=${s}&checkOut=${addDays(s, 1)}`).expect(200)).body;
    expect(chk.warnings.map((w: { code: string }) => w.code)).toEqual(['MIN_STAY']);
    const chk2 = (await a.get(`/api/properties/${P}/restriction-check?roomTypeId=${typeId}&checkIn=${addDays(s, -1)}&checkOut=${s}`).expect(200)).body;
    expect(chk2.warnings.map((w: { code: string }) => w.code)).toEqual(['CTD']);

    // ngừng bán thêm (giữ nguyên min stay), rồi bỏ hết
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: s, to: s, closed: true }).expect(200);
    const one = await ctx.prisma.sellRestriction.findFirstOrThrow({ where: { roomTypeId: typeId, date: new Date(s + 'T00:00:00Z') } });
    expect(one).toMatchObject({ closed: true, minStay: 2, ctd: true });
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from, to, clear: true }).expect(200);
    expect(await ctx.prisma.sellRestriction.count({ where: { roomTypeId: typeId, date: { gte: new Date(from + 'T00:00:00Z'), lte: new Date(to + 'T00:00:00Z') } } })).toBe(0);
    // gỡ hết cờ thì dòng tự xoá
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: s, to: s, cta: true }).expect(200);
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: s, to: s, cta: false }).expect(200);
    expect(await ctx.prisma.sellRestriction.count({ where: { roomTypeId: typeId, date: new Date(s + 'T00:00:00Z') } })).toBe(0);

    const logs = (await a.get(`/api/audit-logs?propertyId=${P}&action=revenue.`).expect(200)).body;
    expect(logs.rows.map((l: { action: string }) => l.action)).toEqual(expect.arrayContaining(['revenue.restrictions_set', 'revenue.restrictions_clear']));
  });

  it('kiểm tra dữ liệu: hạng phòng cơ sở khác, khoảng ngày ngược, không chọn giới hạn', async () => {
    const a = ctx.http();
    const other = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: 'LE_LODGE' } });
    const d = addDays(bd, 210);
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [other.id], from: d, to: d, closed: true }).expect(400);
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: d, to: addDays(d, -1), closed: true }).expect(400);
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: d, to: d }).expect(400);
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: d, to: d, minStay: 3, maxStay: 2 }).expect(400);
    // chỉ gửi tối đa: không được nhỏ hơn tối thiểu đang có, và không ghi gì khi bị chặn
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: d, to: d, minStay: 3, closed: true }).expect(200);
    const bad = await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: d, to: addDays(d, 1), maxStay: 2 }).expect(400);
    expect(bad.body.message).toContain('tối đa 2 nhỏ hơn tối thiểu 3');
    // đặt tối thiểu 2 đêm cho cả khoảng: đêm đang đóng vẫn đóng
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: d, to: addDays(d, 1), minStay: 2 }).expect(200);
    const rows = await ctx.prisma.sellRestriction.findMany({ where: { roomTypeId: typeId, date: { gte: new Date(d + 'T00:00:00Z'), lte: new Date(addDays(d, 1) + 'T00:00:00Z') } }, orderBy: { date: 'asc' } });
    expect(rows.map((x) => [x.closed, x.minStay, x.maxStay])).toEqual([[true, 2, null], [false, 2, null]]);
    await a.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: d, to: addDays(d, 1), clear: true }).expect(200);
  });

  it('giá theo ngày cắt khoảng giá theo mùa đang có, lịch hiện đúng giá', async () => {
    const a = ctx.http();
    const plan = (await a.post(`/api/properties/${P}/rate-plans`).send({ code: `RV${Date.now() % 100000}`, name: 'Giá thử lịch', mealPlan: 'RO', refundable: true }).expect(201)).body;
    const from = addDays(bd, 220);
    await a.post(`/api/rate-plans/${plan.id}/prices`).send({ roomTypeId: typeId, fromDate: from, toDate: addDays(from, 9), price: '2000000' }).expect(201);
    await a.put(`/api/rate-plans/${plan.id}/daily-prices`).send({ roomTypeId: typeId, from: addDays(from, 3), to: addDays(from, 4), price: '2500000' }).expect(200);
    const rows = await ctx.prisma.ratePlanPrice.findMany({ where: { ratePlanId: plan.id }, orderBy: { fromDate: 'asc' } });
    expect(rows.map((r) => [r.fromDate.toISOString().slice(0, 10), r.toDate.toISOString().slice(0, 10), r.price.toString()])).toEqual([
      [from, addDays(from, 2), '2000000'],
      [addDays(from, 3), addDays(from, 4), '2500000'],
      [addDays(from, 5), addDays(from, 9), '2000000'],
    ]);
    const cal = (await a.get(`/api/properties/${P}/rate-calendar?from=${addDays(from, 2)}&days=4&ratePlanId=${plan.id}`).expect(200)).body;
    const row = cal.roomTypes.find((t: { id: string }) => t.id === typeId);
    expect(row.days.map((d: { price: string }) => d.price)).toEqual(['2000000', '2500000', '2500000', '2000000']);
    expect(row.days.every((d: { seasonal: boolean }) => d.seasonal)).toBe(true);
    // ghi đè cả khoảng
    await a.put(`/api/rate-plans/${plan.id}/daily-prices`).send({ roomTypeId: typeId, from: addDays(from, -1), to: addDays(from, 10), price: '1900000' }).expect(200);
    expect(await ctx.prisma.ratePlanPrice.count({ where: { ratePlanId: plan.id } })).toBe(1);
  });

  it('lễ tân xem được lịch nhưng không sửa; đặt online bị chặn khi ngừng bán', async () => {
    const fo = client(ctx.app, await login(ctx.app, 'rev.fo', PW));
    const d = addDays(bd, 230);
    await fo.get(`/api/properties/${P}/rate-calendar?from=${d}`).expect(200);
    await fo.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: d, to: d, closed: true }).expect(403);

    const av = (await ctx.anon().get(`/api/booking/availability?propertyId=${P}&checkIn=${d}&checkOut=${addDays(d, 1)}`).expect(200)).body;
    expect(av.some((t: { code: string }) => t.code === typeCode)).toBe(true);
    await ctx.http().put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [typeId], from: d, to: d, closed: true }).expect(200);
    const av2 = (await ctx.anon().get(`/api/booking/availability?propertyId=${P}&checkIn=${d}&checkOut=${addDays(d, 1)}`).expect(200)).body;
    expect(av2.some((t: { code: string }) => t.code === typeCode)).toBe(false);
    await ctx.anon().post('/api/booking/holds').send({ propertyId: P, roomTypeId: typeId, checkIn: d, checkOut: addDays(d, 1) }).expect(409);
  });
});
