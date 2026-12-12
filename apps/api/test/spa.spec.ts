import { addDays, fromDbDate } from '@lc/shared';
import { client, login, makeApp, room, window } from './helpers';

/** Spa Le Harmony: đặt lịch chống trùng kỹ thuật viên/phòng trị liệu, ghi tiền vào phòng khách sạn hoặc thu tại spa. */
describe('Spa: lịch hẹn, chống trùng lịch, ghi tiền', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let spa: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  let cat: { services: { id: string; code: string; price: string }[]; therapists: { id: string; name: string; gender: string }[]; resources: { id: string }[] };
  const S = 'LE_HARMONY';
  const PW = 'MatKhau@123';
  const at = (d: string, t: string) => `${d}T${t}:00+07:00`;
  const svc = (code: string) => cat.services.find((s) => s.code === code)!.id;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'spa.le.tan', fullName: 'Lễ tân spa', password: PW, roles: [{ role: 'SPA', propertyId: S }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'fo.garden.spa', fullName: 'Lễ tân Garden', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: 'LE_GARDEN' }] }).expect(201);
    spa = client(ctx.app, await login(ctx.app, 'spa.le.tan', PW));
    fo = client(ctx.app, await login(ctx.app, 'fo.garden.spa', PW));
    cat = (await spa.get(`/api/properties/${S}/spa/catalog`).expect(200)).body;
  });
  afterAll(async () => ctx.app.close());

  it('danh mục spa mẫu; lễ tân khách sạn khác không xem được', async () => {
    expect(cat.services.length).toBeGreaterThanOrEqual(5);
    expect(cat.therapists).toHaveLength(4);
    expect(cat.resources).toHaveLength(6);
    expect(cat.services.filter((s) => s.code.startsWith('B1_'))).toHaveLength(3); // menu: 60/90/120 phút
    await fo.get(`/api/properties/${S}/spa/catalog`).expect(403);
    await spa.post(`/api/properties/${S}/spa/services`).send({ code: 'X1', name: 'Thử', durationMin: 30, price: '100000' }).expect(403);
  });

  it('tự xếp kỹ thuật viên, chặn trùng giờ kể cả thời gian dọn phòng', async () => {
    const d = window(1).checkIn;
    const t = cat.therapists.find((x) => x.name === 'Linh')!;
    const a = await spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('B1_60'), startsAt: at(d, '10:00'), therapistId: t.id, guestName: 'Khách lẻ A' }).expect(201);
    expect(a.body).toMatchObject({ therapistName: 'Linh', start: '10:00', end: '11:00', status: 'BOOKED', price: '540000' });
    // 11:00 vẫn còn 15 phút dọn phòng nên Linh chưa nhận khách được
    await spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('B1_60'), startsAt: at(d, '11:00'), therapistId: t.id, guestName: 'Khách lẻ B' }).expect(409);
    await spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('B1_60'), startsAt: at(d, '11:15'), therapistId: t.id, guestName: 'Khách lẻ B' }).expect(201);
    const m = await spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('F1_60'), startsAt: at(d, '10:00'), therapistGender: 'M', guestName: 'Khách muốn KTV nam' }).expect(201);
    expect(m.body.therapistName).toBe('Minh');
    expect(m.body.resourceName).toBe('Khu massage chân'); // massage chân chỉ xếp vào khu massage chân
    // ngoài giờ mở cửa
    await spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('B1_60'), startsAt: at(d, '21:30'), guestName: 'Muộn' }).expect(400);
    const av = await spa.get(`/api/properties/${S}/spa/availability?serviceId=${svc('B1_60')}&date=${d}`).expect(200);
    const s10 = av.body.slots.find((s: { time: string }) => s.time === '10:00');
    expect(s10.therapistIds).toHaveLength(2); // Linh, Minh bận
    expect(s10.therapistIds).not.toContain(t.id);
  });

  it('nhiều người đặt cùng lúc: không vượt số kỹ thuật viên (ràng buộc trong CSDL)', async () => {
    const d = window(1).checkIn;
    const rs = await Promise.all(
      Array.from({ length: 6 }, (_, i) => spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('B1_60'), startsAt: at(d, '15:00'), guestName: `Đoàn khách ${i + 1}` })),
    );
    expect(rs.filter((r) => r.status === 201)).toHaveLength(4);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(2);
    const ok = rs.filter((r) => r.status === 201).map((r) => r.body);
    expect(new Set(ok.map((a) => a.therapistId)).size).toBe(4);
    expect(new Set(ok.map((a) => a.resourceId)).size).toBe(4);
    expect(ok.map((a) => a.resourceName)).not.toContain('Khu massage chân'); // massage body không vào ghế massage chân
    // huỷ cần lý do, huỷ xong thì trả chỗ
    await spa.post(`/api/spa-appointments/${ok[0].id}/status`).send({ status: 'CANCELLED' }).expect(400);
    await spa.post(`/api/spa-appointments/${ok[0].id}/status`).send({ status: 'CANCELLED', reason: 'Khách đổi giờ' }).expect(201);
    await spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('B1_60'), startsAt: at(d, '15:00'), guestName: 'Khách thay' }).expect(201);
    // chưa tới giờ thì không đánh dấu không đến
    await spa.post(`/api/spa-appointments/${ok[1].id}/status`).send({ status: 'NO_SHOW' }).expect(409);
  });

  it('khách đang ở khách sạn: tìm theo số phòng, đặt lịch, hoàn tất ghi vào folio phòng đúng một lần', async () => {
    const P = 'LE_BOUTIQUE'; // không dùng LE_GARDEN: test Night Audit đếm khách đang ở đó
    const bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    const r = await room(ctx.prisma, P, '301');
    const res = await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Nguyễn Thị Spa' }, checkIn: bd, checkOut: addDays(bd, 2), rooms: [{ roomId: r.id }] }).expect(201);
    const folioId = res.body.folios[0].id;
    const found = await spa.get(`/api/properties/${S}/spa/in-house?q=301`).expect(200);
    expect(found.body).toHaveLength(0); // chưa nhận phòng
    await ctx.http().post(`/api/reservations/${res.body.id}/check-in`).expect(201);
    const f2 = await spa.get(`/api/properties/${S}/spa/in-house?q=301`).expect(200);
    expect(f2.body[0]).toMatchObject({ reservationId: res.body.id, propertyId: P, rooms: ['301'], guestName: 'Nguyễn T. S.' }); // tên che bớt ở điểm bán
    expect(f2.body[0].phone).toBeUndefined();

    const d = window(1).checkIn;
    const a = await spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('B2_90'), startsAt: at(d, '09:00'), reservationId: res.body.id }).expect(201);
    expect(a.body.guestName).toBe('Nguyễn Thị Spa');
    await spa.post(`/api/spa-appointments/${a.body.id}/complete`).send({ settlement: 'ROOM' }).expect(409); // chưa đón khách
    await spa.post(`/api/spa-appointments/${a.body.id}/status`).send({ status: 'CHECKED_IN' }).expect(201);
    await spa.post(`/api/spa-appointments/${a.body.id}/status`).send({ status: 'IN_PROGRESS' }).expect(201);
    const done = await spa.post(`/api/spa-appointments/${a.body.id}/complete`).send({ settlement: 'ROOM' }).expect(201);
    expect(done.body.folioId).toBe(folioId);
    expect(done.body.line).toMatchObject({ propertyId: P, department: 'SPA', usaliDept: 'SPA', gross: '770000', businessDate: expect.stringContaining(bd) });
    expect(BigInt(done.body.line.net) + BigInt(done.body.line.serviceCharge) + BigInt(done.body.line.vat)).toBe(770000n);
    await spa.post(`/api/spa-appointments/${a.body.id}/complete`).send({ settlement: 'ROOM' }).expect(409);
    // lễ tân spa không xem được folio của khách sạn
    await spa.get(`/api/folios/${folioId}`).expect(403);
    const folio = await ctx.http().get(`/api/folios/${folioId}`).expect(200);
    expect(folio.body.lines.filter((l: { department: string }) => l.department === 'SPA')).toHaveLength(1);
  });

  it('khách vãng lai: thu tại spa trên folio riêng, thu đủ thì đóng folio', async () => {
    const d = window(1).checkIn;
    const a = await spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('H2_60'), startsAt: at(d, '13:00'), guestName: 'Khách vãng lai', guestPhone: '0901234567' }).expect(201);
    await spa.post(`/api/spa-appointments/${a.body.id}/status`).send({ status: 'CHECKED_IN' }).expect(201);
    await spa.post(`/api/spa-appointments/${a.body.id}/complete`).send({ settlement: 'ROOM' }).expect(400); // không có đặt phòng
    const done = await spa.post(`/api/spa-appointments/${a.body.id}/complete`).send({ settlement: 'SPA' }).expect(201);
    expect(done.body.line).toMatchObject({ propertyId: S, department: 'SPA', gross: '450000' });
    const fid = done.body.folioId;
    await spa.post(`/api/folios/${fid}/close`).expect(409); // còn nợ
    await spa.post(`/api/folios/${fid}/payments`).send({ method: 'CASH', amount: '450000' }).expect(201);
    const c = await spa.post(`/api/folios/${fid}/close`).expect(201);
    expect(c.body.status).toBe('CLOSED');
    const day = await spa.get(`/api/properties/${S}/spa/appointments?date=${d}`).expect(200);
    expect(day.body.summary).toMatchObject({ completed: 1, revenue: '450000' });
    expect(day.body.appointments[0]).toMatchObject({ start: '13:00', end: '14:00', status: 'COMPLETED', settlement: 'SPA' });
  });

  it('giảm giá khuyến mãi: lễ tân tối đa 20%, cần tên chương trình, ghi rõ trên folio', async () => {
    const d = window(1).checkIn;
    const base = { serviceId: svc('B1_60'), guestName: 'Khách khuyến mãi' };
    await spa.post(`/api/properties/${S}/spa/appointments`).send({ ...base, startsAt: at(d, '09:00'), discountPct: 20 }).expect(400); // thiếu tên chương trình
    await spa.post(`/api/properties/${S}/spa/appointments`).send({ ...base, startsAt: at(d, '09:00'), discountPct: 30, discountNote: 'Khách quen' }).expect(403);
    const big = await ctx.http().post(`/api/properties/${S}/spa/appointments`).send({ ...base, startsAt: at(d, '12:00'), discountPct: 30, discountNote: 'GM duyệt' }).expect(201);
    expect(big.body).toMatchObject({ listPrice: '540000', discountBp: 3000, price: '378000' });
    const a = await spa.post(`/api/properties/${S}/spa/appointments`).send({ ...base, startsAt: at(d, '09:00'), discountPct: 20, discountNote: 'Christmas & New Year' }).expect(201);
    expect(a.body).toMatchObject({ listPrice: '540000', discountBp: 2000, price: '432000', discountNote: 'Christmas & New Year' });
    await spa.post(`/api/spa-appointments/${a.body.id}/status`).send({ status: 'CHECKED_IN' }).expect(201);
    const done = await spa.post(`/api/spa-appointments/${a.body.id}/complete`).send({ settlement: 'SPA' }).expect(201);
    expect(done.body.line).toMatchObject({ gross: '432000', description: expect.stringContaining('giảm 20% Christmas & New Year') });
  });
});
