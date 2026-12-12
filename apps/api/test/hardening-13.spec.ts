import { addDays } from '@lc/shared';
import { LicensesService, stageFor } from '../src/licenses/licenses.service';
import { SpaService } from '../src/spa/spa.service';
import { client, login, makeApp, window } from './helpers';

/** Gia cố đợt 13 (Phase 45–48): đưa đón, hoa hồng kỹ thuật viên spa, giấy phép sắp hết hạn, bảng điều hành chuỗi */
describe('Gia cố đợt 13', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_JARDIN';
  const PW = 'MatKhau@123';
  let bd: string;
  let mg: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  let ac: ReturnType<typeof client>;

  beforeAll(async () => {
    ctx = await makeApp();
    const u = async (username: string, roles: { role: string; propertyId: string | null }[]) => (await ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201)).body as { id: string };
    await u('h13.mg', [{ role: 'MANAGER', propertyId: P }]);
    await u('h13.fo', [{ role: 'FRONT_OFFICE', propertyId: P }]);
    await u('h13.ac', [{ role: 'ACCOUNTANT', propertyId: P }]);
    mg = client(ctx.app, await login(ctx.app, 'h13.mg', PW));
    fo = client(ctx.app, await login(ctx.app, 'h13.fo', PW));
    ac = client(ctx.app, await login(ctx.app, 'h13.ac', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRoom = async (ci: string, co: string) =>
    ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(ci + 'T00:00:00Z'), lt: new Date(co + 'T00:00:00Z') } } } }, orderBy: { number: 'asc' } });

  it('P45: xe / tài xế không trùng giờ, không quá chỗ; hoàn tất ghi folio một lần; gói giá có đưa đón thì miễn phí', async () => {
    await fo.post(`/api/properties/${P}/vehicles`).send({ code: 'XE-07', name: 'Ford Transit', seats: 7, luggage: 6 }).expect(403);
    const van = (await mg.post(`/api/properties/${P}/vehicles`).send({ code: 'XE-07', name: 'Ford Transit', plate: '68a-123.45', seats: 7, luggage: 6 }).expect(201)).body;
    const car = (await mg.post(`/api/properties/${P}/vehicles`).send({ code: 'XE-04', name: 'Toyota Vios', seats: 4 }).expect(201)).body;
    const drv = (await ctx.http().post(`/api/properties/${P}/employees`).send({ code: 'T-H13-DRV', fullName: 'Tài Xế Thử', department: 'FO', position: 'Lái xe', gradeCode: 'B1', startDate: '2024-01-01' }).expect(201)).body;

    const ci = addDays(bd, 3);
    const r = await freeRoom(ci, addDays(ci, 2));
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Đưa Đón' }, checkIn: ci, checkOut: addDays(ci, 2), rooms: [{ roomId: r.id }] }).expect(201)).body;
    const base = { direction: 'PICKUP', location: 'AIRPORT', place: 'Sân bay Phú Quốc', flightNumber: 'vn 1825', passengerCount: 5, luggageCount: 4, price: '350000' };
    const j1 = (await fo.post(`/api/properties/${P}/transfers`).send({ ...base, reservationCode: res.code, scheduledAt: `${ci}T10:00:00+07:00`, durationMin: 90 }).expect(201)).body;
    expect(j1).toMatchObject({ reservationId: res.id, guestName: 'Khách Đưa Đón', flightNumber: 'VN1825', status: 'REQUESTED', complimentary: false });
    expect((await fo.post(`/api/transfers/${j1.id}/assign`).send({ vehicleId: car.id }).expect(409)).body.message).toMatch(/chỉ chở 4 khách/);
    await fo.post(`/api/transfers/${j1.id}/assign`).send({ vehicleId: van.id, driverId: drv.id }).expect(200);

    // chuyến khác chồng giờ: cùng xe bị chặn, cùng tài xế bị chặn, xe khác + không tài xế thì được
    const j2 = (await fo.post(`/api/properties/${P}/transfers`).send({ ...base, guestName: 'Khách lẻ', passengerCount: 2, luggageCount: 1, scheduledAt: `${ci}T11:00:00+07:00` }).expect(201)).body;
    expect((await fo.post(`/api/transfers/${j2.id}/assign`).send({ vehicleId: van.id }).expect(409)).body.message).toMatch(/Xe XE-07 đã có chuyến/);
    expect((await fo.post(`/api/transfers/${j2.id}/assign`).send({ vehicleId: car.id, driverId: drv.id }).expect(409)).body.message).toMatch(/Tài xế đã có chuyến/);
    await fo.post(`/api/transfers/${j2.id}/assign`).send({ vehicleId: car.id }).expect(200);
    // CSDL là chốt cuối: ghi thẳng trùng giờ cũng bị chặn
    await expect(ctx.prisma.transferJob.create({ data: { propertyId: P, direction: 'DROPOFF', scheduledAt: new Date(`${ci}T10:30:00+07:00`), endsAt: new Date(`${ci}T11:00:00+07:00`), passengerCount: 1, guestName: 'Trùng', vehicleId: van.id, status: 'ASSIGNED' } })).rejects.toThrow(/transfer_jobs_vehicle_no_overlap|23P01|exclusion/);
    // chuyến sau giờ xe rảnh thì được
    const j3 = (await fo.post(`/api/properties/${P}/transfers`).send({ ...base, guestName: 'Khách sau', passengerCount: 3, scheduledAt: `${ci}T11:30:00+07:00`, vehicleId: van.id }).expect(201)).body;
    expect(j3.status).toBe('ASSIGNED');

    // hoàn tất: ghi folio đặt phòng, bộ phận TRANSFER, một lần
    // Phase 114: xe có ghi công tơ thì phải nhập công tơ đầu / cuối chuyến
    expect((await fo.post(`/api/transfers/${j1.id}/status`).send({ status: 'DONE' }).expect(400)).body.code).toBe('ODOMETER_REQUIRED');
    const done = (await fo.post(`/api/transfers/${j1.id}/status`).send({ status: 'DONE', odometerStart: 1000, odometerEnd: 1036 }).expect(200)).body;
    expect(done.line).toMatchObject({ department: 'TRANSFER', gross: '350000' });
    expect(done.folioId).toBe(res.folios[0].id);
    await fo.post(`/api/transfers/${j1.id}/status`).send({ status: 'DONE', odometerStart: 1036, odometerEnd: 1070 }).expect(409);
    expect(await ctx.prisma.folioLine.count({ where: { sourceKey: `TRANSFER:${j1.id}` } })).toBe(1);
    await fo.post(`/api/transfers/${j2.id}/status`).send({ status: 'CANCELLED' }).expect(400); // cần lý do
    await fo.post(`/api/transfers/${j2.id}/status`).send({ status: 'CANCELLED', reason: 'Khách tự đi taxi' }).expect(200);

    // miễn phí ngoài gói: lễ tân không được, quản lý được (có lý do, nhật ký nhạy cảm)
    await fo.post(`/api/properties/${P}/transfers`).send({ ...base, guestName: 'Khách VIP', scheduledAt: `${ci}T15:00:00+07:00`, complimentary: true, compReason: 'Khách VIP của GM' }).expect(403);
    const comp = (await mg.post(`/api/properties/${P}/transfers`).send({ ...base, guestName: 'Khách VIP', scheduledAt: `${ci}T15:00:00+07:00`, complimentary: true, compReason: 'Khách VIP của GM' }).expect(201)).body;
    expect(comp).toMatchObject({ complimentary: true, price: '0' });
    expect((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'transfer.create', entityId: comp.id } })).sensitive).toBe(true);

    // gói giá có đưa đón: tự miễn phí
    const plan = (await mg.post(`/api/properties/${P}/rate-plans`).send({ code: `TRF${Date.now() % 100000}`, name: 'Gói có đón sân bay', mealPlan: 'BB' }).expect(201)).body;
    await mg.put(`/api/rate-plans/${plan.id}/packages`).send({ packages: [{ department: 'TRANSFER', name: 'Đón sân bay', adultAmount: '200000', perStay: true }] }).expect(200);
    await ctx.prisma.reservation.update({ where: { id: res.id }, data: { ratePlanId: plan.id } });
    const pk = (await fo.post(`/api/properties/${P}/transfers`).send({ ...base, direction: 'DROPOFF', reservationId: res.id, scheduledAt: `${addDays(ci, 2)}T09:00:00+07:00` }).expect(201)).body;
    expect(pk).toMatchObject({ complimentary: true, price: '0', compReason: expect.stringMatching(/Đón sân bay/) });

    const list = (await ac.get(`/api/properties/${P}/transfers?from=${ci}&to=${ci}`).expect(200)).body;
    expect(list.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([j1.id, j2.id, j3.id, comp.id]));
  });

  it('P46: hoa hồng kỹ thuật viên chỉ ghi khi hoàn tất và đã thu đủ / ghi phòng khách đang ở', async () => {
    const S = 'LE_HARMONY';
    const cat = (await ctx.http().get(`/api/properties/${S}/spa/catalog`).expect(200)).body;
    expect(cat.therapists[0].commissionBp).toBeUndefined(); // màn hình đặt lịch không thấy tỷ lệ
    const t = cat.therapists[0];
    await fo.patch(`/api/spa/therapists/${t.id}`).send({ commissionBp: 1000 }).expect(403);
    await ctx.http().patch(`/api/spa/therapists/${t.id}`).send({ commissionBp: 1000 }).expect(200);
    const svc = cat.services[0];
    const d = window(1).checkIn;
    const a = (await ctx.http().post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc.id, startsAt: `${d}T09:00:00+07:00`, therapistId: t.id, guestName: 'Khách hoa hồng' }).expect(201)).body;
    for (const s of ['CHECKED_IN', 'IN_PROGRESS']) await ctx.http().post(`/api/spa-appointments/${a.id}/status`).send({ status: s }).expect(201);
    const done = (await ctx.http().post(`/api/spa-appointments/${a.id}/complete`).send({ settlement: 'SPA' }).expect(201)).body;
    const spa = ctx.app.get(SpaService);
    await spa.accruePendingCommissions(S);
    expect((await ctx.prisma.spaAppointment.findUniqueOrThrow({ where: { id: a.id } })).commissionAccruedAt).toBeNull(); // chưa thu tiền
    await ctx.http().post(`/api/folios/${done.folioId}/payments`).send({ method: 'CASH', amount: done.line.gross }).expect(201);
    await spa.accruePendingCommissions(S);
    const after = await ctx.prisma.spaAppointment.findUniqueOrThrow({ where: { id: a.id } });
    expect(after).toMatchObject({ commissionBp: 1000, commissionBasis: 'PAID', commissionAmount: (BigInt(done.line.gross) * 1000n + 5000n) / 10000n });
    await spa.accruePendingCommissions(S); // chạy lại không đổi
    expect((await ctx.prisma.spaAppointment.findUniqueOrThrow({ where: { id: a.id } })).commissionAccruedAt).toEqual(after.commissionAccruedAt);
    // CSDL: lịch chưa hoàn tất không có hoa hồng
    const other = (await ctx.http().post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc.id, startsAt: `${d}T13:00:00+07:00`, therapistId: t.id, guestName: 'Khách khác' }).expect(201)).body;
    await expect(ctx.prisma.spaAppointment.update({ where: { id: other.id }, data: { commissionAmount: 1000n } })).rejects.toThrow(/spa_appointments_commission_chk|23514|check constraint/);
    const rep = (await ctx.http().get(`/api/reports/spa-commission?propertyId=${S}&from=${addDays(new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), -1)}&to=${addDays(new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), 1)}`).expect(200)).body;
    const row = rep.rows.find((r: { therapist: string }) => r.therapist === t.name);
    expect(BigInt(row.commission)).toBeGreaterThanOrEqual(after.commissionAmount!);
  });

  it('P47: giấy phép báo trước 60 / 30 / 7 ngày và khi hết hạn, mỗi mốc một lần; gia hạn đóng cảnh báo', async () => {
    expect([stageFor(90, 60), stageFor(60, 60), stageFor(45, 60), stageFor(30, 60), stageFor(8, 60), stageFor(7, 60), stageFor(0, 60), stageFor(-3, 60), stageFor(85, 90)]).toEqual([null, 60, 60, 30, 30, 7, 0, 0, 90]);
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    await fo.post(`/api/properties/${P}/compliance-documents`).send({ kind: 'FIRE_SAFETY', name: 'Thẩm duyệt PCCC', expiryDate: addDays(today, 25) }).expect(403);
    await ac.post(`/api/properties/${P}/compliance-documents`).send({ kind: 'FIRE_SAFETY', name: 'Sai ngày', issueDate: addDays(today, 5), expiryDate: today }).expect(400);
    const fire = (await ac.post(`/api/properties/${P}/compliance-documents`).send({ kind: 'FIRE_SAFETY', name: 'Thẩm duyệt PCCC', docNumber: 'PC-01', issueDate: addDays(today, -700), expiryDate: addDays(today, 25) }).expect(201)).body;
    const ins = (await mg.post(`/api/properties/${P}/compliance-documents`).send({ kind: 'INSURANCE', name: 'Bảo hiểm cháy nổ bắt buộc', expiryDate: addDays(today, -1) }).expect(201)).body;
    const far = (await mg.post(`/api/properties/${P}/compliance-documents`).send({ kind: 'WATER_QUALITY', name: 'Xét nghiệm nước', expiryDate: addDays(today, 200) }).expect(201)).body;
    const svc = ctx.app.get(LicensesService);
    await svc.runCheck();
    await svc.runCheck(); // chạy lại không báo trùng
    const alerts = async (id: string) => (await ctx.prisma.complianceAlert.findMany({ where: { documentId: id } })).map((a) => a.stage);
    expect(await alerts(fire.id)).toEqual([30]);
    expect(await alerts(ins.id)).toEqual([0]);
    expect(await alerts(far.id)).toEqual([]);
    // sang mốc 7 ngày: báo thêm một lần
    await svc.runCheck(new Date(Date.now() + 20 * 86_400_000));
    expect((await alerts(fire.id)).sort()).toEqual([30, 7].sort());
    // gia hạn: bản cũ ngừng, cảnh báo cũ đóng; hạn mới phải sau hạn cũ
    await ac.post(`/api/compliance-documents/${fire.id}/renew`).send({ expiryDate: addDays(today, 10) }).expect(400);
    const nu = (await ac.post(`/api/compliance-documents/${fire.id}/renew`).send({ docNumber: 'PC-02', expiryDate: addDays(today, 25 + 365 * 3) }).expect(201)).body;
    expect(await ctx.prisma.complianceDocument.findUniqueOrThrow({ where: { id: fire.id } })).toMatchObject({ isActive: false, renewedById: nu.id });
    expect(await ctx.prisma.complianceAlert.count({ where: { documentId: fire.id, ackAt: null } })).toBe(0);
    const list = (await ac.get('/api/compliance-documents').expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === ins.id)).toMatchObject({ daysLeft: -1 });
    expect(list.every((x: { propertyId: string }) => x.propertyId === P)).toBe(true); // kế toán một cơ sở chỉ thấy cơ sở mình
  });

  it('P48: bảng điều hành: OTB 30/60/90, TRevPAR theo nhóm doanh thu, tiền thu theo hình thức; chỉ cơ sở được giao', async () => {
    await fo.get('/api/bi/executive').expect(403);
    const ci = addDays(bd, 10);
    const r = await freeRoom(ci, addDays(ci, 3));
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách OTB' }, checkIn: ci, checkOut: addDays(ci, 3), rooms: [{ roomId: r.id, ratePerNight: '1000000' }] }).expect(201)).body;
    await ctx.http().post(`/api/folios/${res.folios[0].id}/payments`).send({ method: 'VIETQR', amount: '777000' }).expect(201);
    const before = (await mg.get(`/api/bi/executive?asOf=${bd}`).expect(200)).body;
    expect(before.properties.map((p: { id: string }) => p.id)).toEqual([P]);
    expect(before.otb.map((o: { days: number }) => o.days)).toEqual([30, 60, 90]);
    const o30 = before.otb[0];
    expect(o30.byProperty[0].propertyId).toBe(P);
    expect(o30.roomNights).toBeGreaterThanOrEqual(3);
    expect(BigInt(o30.revenue)).toBeGreaterThanOrEqual(3000000n);
    expect(before.otb[2].roomNights).toBeGreaterThanOrEqual(o30.roomNights);
    expect(before.trevpar.byStream.map((s: { stream: string }) => s.stream)).toEqual(['Phòng', 'Ăn uống', 'Spa', 'Đưa đón', 'Giặt là', 'Khác']);
    const vq = before.cash.byMethod.find((m: { method: string }) => m.method === 'VIETQR');
    expect(BigInt(vq.amount)).toBeGreaterThanOrEqual(777000n);
    // huỷ đặt phòng thì đêm phòng rời khỏi sổ
    await ctx.http().post(`/api/reservations/${res.id}/cancel`).send({ reason: 'Khách huỷ thử OTB' });
    const after = (await mg.get(`/api/bi/executive?asOf=${bd}`).expect(200)).body;
    const st = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: res.id } });
    if (st.status === 'CANCELLED') expect(after.otb[0].roomNights).toBe(o30.roomNights - 3);
    const chain = (await ctx.http().get(`/api/bi/executive?asOf=${bd}`).expect(200)).body;
    expect(chain.properties.length).toBeGreaterThan(1);
  });
});
