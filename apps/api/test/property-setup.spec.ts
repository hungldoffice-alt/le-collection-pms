import { expandRooms } from '../src/config/property-setup.service';
import { client, login, makeApp } from './helpers';

// Phase 162: kịch bản cũ kích hoạt cơ sở mới không qua danh mục sẵn sàng khai trương
process.env.READINESS_GATE = 'off';

/** Thêm cơ sở mới cho chuỗi: sao chép thiết lập, tạo phòng hàng loạt, vòng đời cơ sở, quyền quản trị toàn chuỗi */
describe('Thêm cơ sở mới', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
  });
  afterAll(async () => ctx.app.close());

  it('khai triển khoảng số phòng', () => {
    expect(expandRooms('101-103, G01-G03 V1')).toEqual(['101', '102', '103', 'G01', 'G02', 'G03', 'V1']);
    expect(() => expandRooms('101-103, 102')).toThrow();
  });

  it('khách sạn mới: sao chép từ Boutique, tạo phòng, kích hoạt rồi đóng', async () => {
    const r = (await a
      .post('/api/config/properties')
      .send({ id: 'LE_SUNRISE', name: 'Le Sunrise Hotel', kind: 'HOTEL', copyFrom: 'LE_BOUTIQUE', copy: ['SALES', 'FNB', 'HR'], einvoiceSuffix: 'SR', roomTypes: [{ code: 'DLX', name: 'Deluxe', maxAdults: 2, baseRate: '1600000', rooms: '101-105' }, { code: 'STE', name: 'Suite', maxAdults: 3, baseRate: '2900000', rooms: '201-202' }] })
      .expect(201)).body;
    expect(r).toMatchObject({ id: 'LE_SUNRISE', status: 'SETUP', rooms: 7, roomTypes: 2 });
    expect(r.copied.sources).toBeGreaterThan(0);
    expect(r.copied.ratePlans).toBeGreaterThan(0);
    const src = await ctx.prisma.bookingSource.count({ where: { propertyId: 'LE_BOUTIQUE' } });
    expect(await ctx.prisma.bookingSource.count({ where: { propertyId: 'LE_SUNRISE' } })).toBe(src);
    expect(await ctx.prisma.eInvoiceSeries.findUnique({ where: { propertyId: 'LE_SUNRISE' } })).toMatchObject({ suffix: 'SR' });
    await a.post('/api/config/properties').send({ id: 'LE_SUNRISE', name: 'Trùng', kind: 'HOTEL' }).expect(409);

    // Đang thiết lập: lễ tân được gán ở cơ sở mới chưa thấy cơ sở
    await a.post('/api/users').send({ username: 'sunrise.fo', fullName: 'Lễ tân Sunrise', password: 'MatKhau@123', roles: [{ role: 'FRONT_OFFICE', propertyId: 'LE_SUNRISE' }] }).expect(201);
    const fo = client(ctx.app, await login(ctx.app, 'sunrise.fo', 'MatKhau@123'));
    expect((await fo.get('/api/properties').expect(200)).body).toEqual([]);
    expect(((await a.get('/api/properties').expect(200)).body as { id: string }[]).map((p) => p.id)).toContain('LE_SUNRISE');

    await a.post('/api/config/properties/LE_SUNRISE/status').send({ status: 'ACTIVE', reason: 'Khai trương' }).expect(201);
    expect(((await fo.get('/api/properties').expect(200)).body as { id: string }[]).map((p) => p.id)).toEqual(['LE_SUNRISE']);
    // Quản trị theo cơ sở không được đổi trạng thái
    await a.post('/api/users').send({ username: 'sunrise.admin', fullName: 'QT Sunrise', password: 'MatKhau@123', roles: [{ role: 'ADMIN', propertyId: 'LE_SUNRISE' }] }).expect(201);
    const la = client(ctx.app, await login(ctx.app, 'sunrise.admin', 'MatKhau@123'));
    await la.post('/api/config/properties/LE_SUNRISE/status').send({ status: 'SUSPENDED', reason: 'Sửa chữa' }).expect(403);

    await a.post('/api/config/properties/LE_SUNRISE/status').send({ status: 'CLOSED', reason: 'Hết hợp đồng thuê' }).expect(201);
    await a.post('/api/config/properties/LE_SUNRISE/status').send({ status: 'ACTIVE', reason: 'Mở lại' }).expect(400);
    expect((await fo.get('/api/properties').expect(200)).body).toEqual([]);
    const logs = await ctx.prisma.auditLog.findMany({ where: { entity: 'property', entityId: 'LE_SUNRISE' }, orderBy: { id: 'asc' } });
    expect(logs.map((l) => l.action)).toEqual(['property.create', 'property.status.active', 'property.status.closed']);
  });

  it('nhà hàng độc lập: không có phòng, có điểm bán sao chép; chưa có phòng thì khách sạn không kích hoạt được', async () => {
    await a.post('/api/config/properties').send({ id: 'LE_BISTRO', name: 'Le Bistro', kind: 'RESTAURANT', roomTypes: [{ code: 'X', name: 'X', maxAdults: 1, baseRate: '1', rooms: '1' }] }).expect(400);
    const r = (await a.post('/api/config/properties').send({ id: 'LE_BISTRO', name: 'Le Bistro Dương Đông', kind: 'RESTAURANT', copyFrom: 'LE_GARDEN', copy: ['FNB'] }).expect(201)).body;
    expect(r.copied.outlets).toBeGreaterThan(0);
    expect(await ctx.prisma.bookingSource.count({ where: { propertyId: 'LE_BISTRO' } })).toBe(0);
    await a.post('/api/reservations').send({ propertyId: 'LE_BISTRO', guest: { fullName: 'A' }, checkIn: '2030-01-01', checkOut: '2030-01-02', adults: 1, rooms: [] }).expect((res) => expect([400, 403]).toContain(res.status));
    await a.post('/api/config/properties').send({ id: 'LE_EMPTY', name: 'Khách sạn trống', kind: 'HOTEL' }).expect(201);
    const e = await a.post('/api/config/properties/LE_EMPTY/status').send({ status: 'ACTIVE', reason: 'Thử' }).expect(400);
    expect(e.body.message).toContain('chưa có phòng');
    await a.post('/api/config/properties/LE_EMPTY/status').send({ status: 'CLOSED', reason: 'Không thuê nữa' }).expect(201);
  });
});
