import { addDays, findPii, fromDbDate, leaseMonthAccrual, previousWeek, toDbDate, type LeaseTerms } from '@lc/shared';
import { BiExplorerService } from '../src/bi/explorer.service';
import { LeaseAccrualService } from '../src/finance/lease-accrual.service';
import { FoodCostReviewService } from '../src/kitchen/food-cost.service';
import { BreakfastForecastService } from '../src/kitchen/forecast.service';
import { client, login, makeApp } from './helpers';

const S = 'LE_HARMONY';
const L = 'LE_LODGE';
const G = 'LE_GARDEN';
const PW = 'MatKhau@123';
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const at = (d: string, t: string) => `${d}T${t}:00+07:00`;
const monthOf = (d: string) => d.slice(0, 7);
const prevMonth = (m: string) => {
  const [y, mm] = m.split('-').map(Number);
  return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`;
};

/** Gia cố đợt 33 (Phase 125–128): spa 3 nguồn lực + xoay tua + tip, dự báo ăn sáng + giá vốn tuần, hợp đồng thuê nhiều bậc, BI chỉ đọc */
describe('Gia cố đợt 33', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h33.mgs', 'MANAGER', S);
    await u('h33.spa', 'SPA', S);
    await u('h33.ac', 'ACCOUNTANT', null);
    await u('h33.fog', 'FRONT_OFFICE', G);
    await u('h33.fbl', 'FNB', L);
    await u('h33.fol', 'FRONT_OFFICE', L);
    await u('h33.mgl', 'MANAGER', L);
    await u('h33.trang', 'SPA', S);
  });
  afterAll(async () => ctx.app.close());

  it('P125: kỹ năng, phòng đôi / VIP, liệu trình đôi, xoay tua theo ca, tip và bảng kê hoa hồng + tip', async () => {
    const mg = await as('h33.mgs');
    const spa = await as('h33.spa');
    const cat = (await spa.get(`/api/properties/${S}/spa/catalog`).expect(200)).body as { services: { id: string; code: string }[]; therapists: { id: string; name: string; serviceIds: string[] }[]; resources: { id: string; name: string; capacity: number; isVip: boolean }[] };
    const T = (n: string) => cat.therapists.find((t) => t.name === n)!.id;
    const svc = (c: string) => cat.services.find((s) => s.code === c)!.id;
    expect(cat.resources.filter((r) => r.capacity === 2).map((r) => r.name).sort()).toEqual(['Phòng đôi A', 'Phòng đôi B']);
    expect(cat.therapists.every((t) => t.serviceIds.length === 0)).toBe(true);
    const roomA = cat.resources.find((r) => r.name === 'Phòng đôi A')!;

    // cấu hình: dịch vụ đôi, dịch vụ VIP, phòng VIP; lễ tân spa không sửa được
    const couple = (await mg.post(`/api/properties/${S}/spa/services`).send({ code: 'H33_CP60', name: 'Couple massage 60', durationMin: 60, price: '800000', pax: 2 }).expect(201)).body;
    const vip = (await mg.post(`/api/properties/${S}/spa/services`).send({ code: 'H33_VIP60', name: 'VIP ritual 60', durationMin: 60, price: '1500000', vipOnly: true }).expect(201)).body;
    await spa.patch(`/api/spa/resources/${roomA.id}`).send({ isVip: true }).expect(403);
    await mg.patch(`/api/spa/resources/${roomA.id}`).send({ isVip: true }).expect(200);
    await mg.patch(`/api/spa/resources/${roomA.id}`).send({ capacity: 9 }).expect(400);

    // kỹ năng: Minh chỉ làm massage body 60'
    await spa.put(`/api/spa/therapists/${T('Minh')}/skills`).send({ serviceIds: [svc('B1_60')] }).expect(403);
    await mg.put(`/api/spa/therapists/${T('Minh')}/skills`).send({ serviceIds: ['00000000-0000-4000-8000-000000000000'] }).expect(400);
    expect((await mg.put(`/api/spa/therapists/${T('Minh')}/skills`).send({ serviceIds: [svc('B1_60')] }).expect(200)).body).toMatchObject({ allServices: false });
    const d = addDays(vnToday(), 3);
    const bad = await spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('F1_60'), startsAt: at(d, '09:00'), therapistId: T('Minh'), guestName: 'Khách chân' }).expect(409);
    expect(bad.body.code).toBe('SPA_THERAPIST_UNQUALIFIED');
    // khách yêu cầu KTV nam cho massage chân: người nam duy nhất chưa được giao dịch vụ này
    await spa.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: svc('F1_60'), startsAt: at(d, '09:00'), therapistGender: 'M', guestName: 'Khách chân' }).expect(409);
    // chốt chặn trong CSDL
    const footRoom = cat.resources.find((r) => r.name === 'Khu massage chân')!;
    await expect(ctx.prisma.spaAppointment.create({ data: { propertyId: S, serviceId: svc('F1_60'), therapistId: T('Minh'), resourceId: footRoom.id, startsAt: new Date(at(d, '20:00')), endsAt: new Date(at(d, '21:00')), blockedUntil: new Date(at(d, '21:15')), guestName: 'X', listPrice: 1n, price: 1n } })).rejects.toThrow(/SPA_THERAPIST_UNQUALIFIED/);

    // xoay tua: Trang nghỉ theo lịch phân ca; lịch khách yêu cầu đích danh không tính tua
    const trangUser = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'h33.trang' } });
    await ctx.prisma.spaTherapist.update({ where: { id: T('Trang') }, data: { userId: trangUser.id } });
    const grade = await ctx.prisma.scGrade.findFirstOrThrow();
    const emp = await ctx.prisma.employee.create({ data: { code: 'H33-SPA01', fullName: 'Trang', propertyId: S, department: 'SPA', position: 'Kỹ thuật viên', gradeId: grade.id, startDate: toDbDate('2024-01-01'), userId: trangUser.id } });
    await ctx.prisma.rosterEntry.create({ data: { employeeId: emp.id, date: toDbDate(d), kind: 'OFF' } });
    const book = (body: Record<string, unknown>) => spa.post(`/api/properties/${S}/spa/appointments`).send(body);
    const r1 = (await book({ serviceId: svc('B1_60'), startsAt: at(d, '10:00'), therapistId: T('Linh'), requested: true, guestName: 'Khách quen của Linh' }).expect(201)).body;
    expect(r1).toMatchObject({ therapistName: 'Linh', requested: true, resourceName: 'Phòng đơn 1' });
    const r2 = (await book({ serviceId: svc('B1_60'), startsAt: at(d, '10:00'), guestName: 'Khách tua 1' }).expect(201)).body;
    expect(r2).toMatchObject({ therapistName: 'Hương', requested: false, resourceName: 'Phòng đơn 2' });
    const r3 = (await book({ serviceId: svc('B1_60'), startsAt: at(d, '12:00'), guestName: 'Khách tua 2' }).expect(201)).body;
    expect(r3.therapistName).toBe('Linh'); // Linh chưa có tua thường nào, Trang nghỉ
    const rot = (await spa.get(`/api/properties/${S}/spa/rotation?date=${d}`).expect(200)).body;
    expect(rot.rosterMissing).toBe(false);
    expect(rot.next).toBe(T('Minh'));
    expect(rot.rows.map((r: { name: string; onDuty: boolean; turns: number; requested: number }) => [r.name, r.onDuty, r.turns, r.requested])).toEqual([['Minh', true, 0, 0], ['Hương', true, 1, 0], ['Linh', true, 1, 1], ['Trang', false, 0, 0]]);
    expect(rot.spread).toBe(1);
    // chọn đích danh người đang nghỉ vẫn được (đổi ca), nhưng giờ trống chỉ liệt kê người trong ca
    const av = (await spa.get(`/api/properties/${S}/spa/availability?serviceId=${svc('B1_60')}&date=${d}`).expect(200)).body;
    expect(av.slots.find((s: { time: string }) => s.time === '15:00').therapistIds).not.toContain(T('Trang'));

    // liệu trình đôi: hai KTV, chung một phòng đôi (phòng thường trước phòng VIP)
    await mg.put(`/api/spa/therapists/${T('Minh')}/skills`).send({ serviceIds: [svc('B1_60'), couple.id] }).expect(200);
    const c1 = (await book({ serviceId: couple.id, startsAt: at(d, '14:00'), guestName: 'Anh A', guestName2: 'Chị B' }).expect(201)).body;
    expect(c1.pair).toHaveLength(2);
    expect(c1.resourceName).toBe('Phòng đôi B');
    expect(c1.therapistName).toBe('Minh + Hương'); // theo tua: Minh chưa có tua; Hương, Linh cùng 1 tua, Hương nhận tua sớm hơn
    const pair = await ctx.prisma.spaAppointment.findMany({ where: { pairId: c1.pairId } });
    expect(new Set(pair.map((p) => p.resourceId)).size).toBe(1);
    expect(new Set(pair.map((p) => p.therapistId)).size).toBe(2);
    expect(pair.map((p) => p.guestName).sort()).toEqual(['Anh A', 'Chị B']);
    // chốt chặn CSDL: lịch khác (Trang đang rảnh) không chen vào phòng đôi đang có liệu trình đôi
    await expect(ctx.prisma.spaAppointment.create({ data: { propertyId: S, serviceId: svc('B1_60'), therapistId: T('Trang'), resourceId: pair[0].resourceId, startsAt: new Date(at(d, '14:30')), endsAt: new Date(at(d, '15:30')), blockedUntil: new Date(at(d, '15:45')), guestName: 'Chen', listPrice: 1n, price: 1n } })).rejects.toThrow(/spa_appt_no_overlap_resource/);
    // đôi thứ hai: khách chọn Trang (đang nghỉ theo ca, chọn đích danh vẫn được), người còn lại tự xếp theo tua
    const c2 = (await book({ serviceId: couple.id, startsAt: at(d, '14:00'), therapistId: T('Trang'), guestName: 'Đôi thứ hai' }).expect(201)).body;
    expect(c2.resourceName).toBe('Phòng đôi A');
    expect(c2.therapistName).toBe('Trang + Linh');
    expect((await book({ serviceId: couple.id, startsAt: at(d, '14:00'), guestName: 'Đôi thứ ba' }).expect(409)).body.message).toMatch(/hai kỹ thuật viên/);
    await book({ serviceId: svc('B1_60'), startsAt: at(d, '16:00'), therapistId: T('Linh'), therapistId2: T('Hương'), guestName: 'Sai' }).expect(400);
    // dịch vụ VIP chỉ vào phòng VIP: 16:00 phòng VIP trống nhưng phòng thường không dùng được
    const roomB = cat.resources.find((r) => r.name === 'Phòng đôi B')!;
    expect((await book({ serviceId: vip.id, startsAt: at(d, '16:00'), resourceId: roomB.id, guestName: 'Khách VIP' }).expect(400)).body.message).toMatch(/VIP/);
    expect((await book({ serviceId: vip.id, startsAt: at(d, '17:00'), guestName: 'Khách VIP' }).expect(201)).body.resourceName).toBe('Phòng đôi A');

    // tip: chỉ lịch đã xong; đã ghi thì chỉ quản lý sửa; không vào folio
    await mg.patch(`/api/spa/therapists/${T('Hương')}`).send({ commissionBp: 1000 }).expect(200);
    await spa.post(`/api/spa-appointments/${r2.id}/tip`).send({ amount: '50000', method: 'CASH' }).expect(409);
    await spa.post(`/api/spa-appointments/${r2.id}/status`).send({ status: 'CHECKED_IN' }).expect(201);
    await spa.post(`/api/spa-appointments/${r2.id}/complete`).send({ settlement: 'SPA', tipAmount: '50000' }).expect(400); // thiếu hình thức tip
    const done = (await spa.post(`/api/spa-appointments/${r2.id}/complete`).send({ settlement: 'SPA', tipAmount: '50000', tipMethod: 'CASH' }).expect(201)).body;
    expect(done.appointment).toMatchObject({ tipAmount: '50000', tipMethod: 'CASH' });
    expect(done.line.gross).toBe('540000'); // tip không cộng vào folio
    await spa.post(`/api/spa-appointments/${r2.id}/tip`).send({ amount: '80000', method: 'CARD' }).expect(403);
    await mg.post(`/api/spa-appointments/${r2.id}/tip`).send({ amount: '99999999999', method: 'CARD' }).expect(400);
    await mg.post(`/api/spa-appointments/${r2.id}/tip`).send({ amount: '80000', method: 'CARD' }).expect(201);
    await spa.post(`/api/folios/${done.folioId}/payments`).send({ method: 'CASH', amount: '540000' }).expect(201);

    // bảng kê: hoa hồng đã thu đủ + tip, không tên khách
    await spa.get(`/api/properties/${S}/spa/therapist-statement?from=${d}&to=${d}`).expect(403);
    const st = (await mg.get(`/api/properties/${S}/spa/therapist-statement?from=${d}&to=${d}`).expect(200)).body;
    const huong = st.therapists.find((t: { therapist: string }) => t.therapist === 'Hương');
    expect(huong).toMatchObject({ count: 1, commission: '54000', tips: '80000', tipsByMethod: { CARD: '80000' } });
    expect(huong.lines[0]).toMatchObject({ status: 'ACCRUED', commissionBp: 1000, tip: '80000', tipMethod: 'CARD' });
    expect(st.totals).toMatchObject({ commission: '54000', tips: '80000', payable: '134000' });
    expect(JSON.stringify(st)).not.toMatch(/Khách tua 1/);
    const csv = await mg.get(`/api/properties/${S}/spa/therapist-statement/export?from=${d}&to=${d}&format=csv`).expect(200);
    expect(csv.headers['content-disposition']).toMatch(/attachment/);
    expect(csv.text).toMatch(/Tổng cộng/);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'spa.tip', entityId: r2.id } })).toBe(1);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'spa.therapist.skills' } })).toBe(2);
  });

  it('P126: dự báo suất ăn sáng (đang ở + dự kiến đến, gói bữa, quốc tịch), bản chụp 18:00, rà giá vốn tuần vượt 3% và giải trình', async () => {
    const fo = await as('h33.fog');
    const bd = await bdOf(G);
    const fc = ctx.app.get(BreakfastForecastService);
    const before = (await fo.get(`/api/properties/${G}/breakfast/forecast`).expect(200)).body;
    expect(before.serviceDate).toBe(addDays(bd, 1));
    await ctx.prisma.room.updateMany({ where: { propertyId: G }, data: { hkStatus: 'CLEAN' } });
    const free = await ctx.prisma.room.findMany({ where: { propertyId: G, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: toDbDate(bd), lt: toDbDate(addDays(bd, 3)) } } } }, orderBy: { number: 'asc' }, take: 4 });
    expect(free).toHaveLength(4);
    const mk = async (i: number, guest: Record<string, unknown>, ci: string, co: string, mealPlan: string, adults: number, children: number) =>
      (await fo.post('/api/reservations').send({ propertyId: G, guest, checkIn: ci, checkOut: co, channel: 'DIRECT', mealPlan, adults, children, rooms: [{ roomId: free[i].id, ratePerNight: '1000000' }] }).expect(201)).body as { id: string };
    const inHouse = await mk(0, { fullName: 'Khách Hàn H33', nationality: 'KR' }, bd, addDays(bd, 2), 'BB', 2, 1);
    await fo.post(`/api/reservations/${inHouse.id}/check-in`).send({}).expect(201);
    await mk(1, { fullName: 'Khách Việt H33', nationality: 'VN' }, bd, addDays(bd, 1), 'HB', 2, 0);
    await mk(2, { fullName: 'Khách chỉ phòng H33', nationality: 'VN' }, bd, addDays(bd, 1), 'RO', 2, 0);
    await mk(3, { fullName: 'Khách đến mai H33', nationality: 'FR' }, addDays(bd, 1), addDays(bd, 2), 'BB', 2, 0);
    const now = (await fo.get(`/api/properties/${G}/breakfast/forecast`).expect(200)).body;
    expect(now.snapshot).toBeNull();
    expect(now.live.rooms - before.live.rooms).toBe(2);
    expect(now.live.adults - before.live.adults).toBe(4);
    expect(now.live.children - before.live.children).toBe(1);
    expect(now.live.inHouse.adults - before.live.inHouse.adults).toBe(2);
    expect(now.live.arrivals.adults - before.live.arrivals.adults).toBe(2);
    expect(now.live.byMealPlan.HB.adults - (before.live.byMealPlan.HB?.adults ?? 0)).toBe(2);
    expect(now.live.byNationality.find((n: { code: string }) => n.code === 'KR')).toMatchObject({ label: 'Hàn Quốc' });
    expect(now.live.byNationality.find((n: { code: string }) => n.code === 'FR')).toBeUndefined();
    expect(JSON.stringify(now)).not.toMatch(/H33/); // không tên khách
    // lập dự báo bằng tay, tính lại tăng số lần; không lập cho ngày đã qua
    const s1 = (await fo.post(`/api/properties/${G}/breakfast/forecast`).send({}).expect(201)).body;
    expect(s1).toMatchObject({ serviceDate: addDays(bd, 1), revision: 1, generatedBy: 'h33.fog', adults: now.live.adults });
    expect((await fo.post(`/api/properties/${G}/breakfast/forecast`).send({}).expect(201)).body.revision).toBe(2);
    await fo.post(`/api/properties/${G}/breakfast/forecast`).send({ date: bd }).expect(409);
    await (await as('h33.fol')).get(`/api/properties/${G}/breakfast/forecast`).expect(403);
    expect((await fo.get(`/api/properties/${G}/breakfast/forecast-history?from=${bd}&to=${addDays(bd, 2)}`).expect(200)).body[0]).toMatchObject({ serviceDate: addDays(bd, 1), revision: 2, served: 0, accuracyPct: null });
    // lịch 18:00 (giờ Việt Nam): trước giờ không lập, đến giờ lập cho mọi cơ sở lưu trú chưa có bản chụp, chạy lại không lập trùng
    expect(await fc.runDue(Date.parse(`${vnToday()}T10:00:00Z`))).toEqual({ generated: 0 });
    const g1 = await fc.runDue(Date.parse(`${vnToday()}T11:30:00Z`));
    expect(g1.generated).toBeGreaterThan(0);
    expect(await fc.runDue(Date.parse(`${vnToday()}T11:35:00Z`))).toEqual({ generated: 0 });
    expect(await ctx.prisma.breakfastForecast.count({ where: { propertyId: S } })).toBe(0); // spa độc lập không có ăn sáng

    // giá vốn tuần: bán 10 món × 0,2 kg = 2 kg theo định mức, xuất 2,2 kg → vượt 10%
    const fb = await as('h33.fbl');
    const mgl = await as('h33.mgl');
    const w = previousWeek(vnToday());
    const mid = addDays(w.from, 2);
    const mi = await ctx.prisma.fnbMenuItem.findFirstOrThrow({ where: { outlet: { propertyId: L } }, include: { outlet: true } });
    const item = (await ctx.http().post('/api/stock-items').send({ code: 'T-H33-BEEF', name: 'Thịt bò H33', unit: 'kg', group: 'FOOD', inventoryAccount: '152' }).expect(201)).body.id as string;
    await mgl.put(`/api/fnb-items/${mi.id}/recipe`).send({ lines: [{ itemId: item, qty: '0.2' }] }).expect(200);
    const chk = await ctx.prisma.fnbCheck.create({ data: { number: 'H33-000001', propertyId: L, outletId: mi.outletId, status: 'SETTLED', settledAt: new Date(`${mid}T12:00:00+07:00`) } });
    await ctx.prisma.fnbCheckItem.create({ data: { checkId: chk.id, menuItemId: mi.id, name: mi.name, department: 'FB_FOOD', unitPrice: 100000n, quantity: 10 } });
    const wh = await ctx.prisma.warehouse.findFirstOrThrow({ where: { propertyId: L } });
    const doc = await ctx.prisma.stockDoc.create({ data: { docNo: 'H33-XK-01', type: 'ISSUE', propertyId: L, warehouseId: wh.id, docDate: toDbDate(mid), description: 'Xuất bếp tuần trước', status: 'POSTED', usaliDept: 'FB' } });
    await ctx.prisma.stockDocLine.create({ data: { docId: doc.id, lineNo: 1, itemId: item, qty: '2.2', unitCost: 300000n, amount: 660000n } });
    await (await as('h33.fol')).post(`/api/properties/${L}/food-cost/reviews`).send({ weekFrom: w.from }).expect(403);
    await fb.post(`/api/properties/${L}/food-cost/reviews`).send({ weekFrom: addDays(w.from, 1) }).expect(400);
    await fb.post(`/api/properties/${L}/food-cost/reviews`).send({ weekFrom: addDays(w.from, 7) }).expect(409); // tuần này chưa kết thúc
    const rv = (await fb.post(`/api/properties/${L}/food-cost/reviews`).send({ weekFrom: w.from }).expect(201)).body;
    expect(rv).toMatchObject({ existing: false, flagged: true, theoAmount: '600000', actAmount: '660000', varianceAmount: '60000', variancePct: 10, thresholdPct: 3, weekTo: w.to });
    expect(rv.topItems[0]).toMatchObject({ code: 'T-H33-BEEF', theoQty: '2.000', actQty: '2.200' });
    expect((await fb.post(`/api/properties/${L}/food-cost/reviews`).send({ weekFrom: w.from }).expect(201)).body).toMatchObject({ existing: true, id: rv.id });
    const list = (await fb.get('/api/food-cost/reviews').expect(200)).body;
    expect(list.reviews[0]).toMatchObject({ id: rv.id, needsExplanation: true });
    await fb.post(`/api/food-cost/reviews/${rv.id}/explain`).send({ explanation: 'ngắn' }).expect(400);
    await fb.post(`/api/food-cost/reviews/${rv.id}/explain`).send({ explanation: 'Thịt bò nhập về có mỡ, cắt bỏ 10% khi sơ chế; sẽ sửa định mức' }).expect(201);
    expect((await fb.post(`/api/food-cost/reviews/${rv.id}/explain`).send({ explanation: 'Giải trình lần hai không được' }).expect(409)).body.code).toBe('FOOD_COST_EXPLAINED');
    await expect(ctx.prisma.foodCostReview.update({ where: { id: rv.id }, data: { actAmount: 1n } })).rejects.toThrow(/FOOD_COST_REVIEW_IMMUTABLE/);
    await expect(ctx.prisma.foodCostReview.delete({ where: { id: rv.id } })).rejects.toThrow(/FOOD_COST_REVIEW_IMMUTABLE/);
    // quét tuần tự động: không lập trùng tuần đã rà
    const scan = await ctx.app.get(FoodCostReviewService).runDue(vnToday(), true);
    expect(await ctx.prisma.foodCostReview.count({ where: { propertyId: L, weekFrom: toDbDate(w.from) } })).toBe(1);
    expect(scan.week).toEqual(w);
  });

  it('P127: hợp đồng thuê: miễn tiền thuê, bậc tăng giá, % doanh thu vượt ngưỡng, trích tháng vào sổ (6427/335), dòng tiền 13 tuần', async () => {
    const ac = await as('h33.ac');
    const fo = await as('h33.fol');
    const M = prevMonth(monthOf(vnToday()));
    const start = `${prevMonth(M)}-01`;
    const base = { lessor: 'Chủ nhà H33', contractNo: 'HĐ-H33', startDate: start, endDate: addDays(start, 5 * 365), monthlyRent: '100000000', depositAmount: '300000000', depositPaidOn: start };
    await ac.post(`/api/properties/${L}/leases`).send({ ...base, stepSchedule: [{ afterMonths: 24, increaseBp: 500 }, { afterMonths: 12, increaseBp: 500 }] }).expect(400);
    await ac.post(`/api/properties/${L}/leases`).send({ ...base, rentFreeUntil: addDays(start, -1) }).expect(400);
    await fo.post(`/api/properties/${L}/leases`).send(base).expect(403);
    const lease = (await ac.post(`/api/properties/${L}/leases`).send({ ...base, rentFreeUntil: `${M}-15`, stepSchedule: [{ afterMonths: 12, increaseBp: 500 }, { afterMonths: 36, increaseBp: 700 }], revenueShareBp: 300, revenueShareThreshold: '0' }).expect(201)).body;
    expect(lease).toMatchObject({ revenueShareBp: 300, stepSchedule: [{ afterMonths: 12, increaseBp: 500 }, { afterMonths: 36, increaseBp: 700 }] });

    const svc = ctx.app.get(LeaseAccrualService);
    const revenue = await svc.monthRevenue(ctx.prisma, L, M);
    const terms: LeaseTerms = { startDate: start, endDate: base.endDate, monthlyRent: 100_000_000n, escalationBp: 0, escalationEveryMonths: 12, rentFreeUntil: `${M}-15`, stepSchedule: [{ afterMonths: 12, increaseBp: 500 }, { afterMonths: 36, increaseBp: 700 }], revenueShareBp: 300, revenueShareThreshold: 0n };
    const expected = leaseMonthAccrual(terms, M, revenue);
    expect(expected.rentFreeDays).toBe(15);
    const pv = (await ac.get(`/api/properties/${L}/lease-accruals/preview?month=${M}`).expect(200)).body;
    expect(pv.leases.find((x: { leaseId: string }) => x.leaseId === lease.id)).toMatchObject({ rentFreeDays: 15, baseRent: expected.baseRent.toString(), revenueShare: expected.revenueShare.toString(), accrued: null });
    expect((await ac.post(`/api/properties/${L}/lease-accruals`).send({ month: monthOf(vnToday()) }).expect(409)).body.code).toBe('LEASE_MONTH_OPEN');
    await fo.post(`/api/properties/${L}/lease-accruals`).send({ month: M }).expect(403);
    const res = (await ac.post(`/api/properties/${L}/lease-accruals`).send({ month: M }).expect(201)).body;
    const mine = res.results.find((x: { leaseId: string }) => x.leaseId === lease.id);
    expect(mine.total).toBe(expected.total.toString());
    const row = await ctx.prisma.leaseAccrual.findUniqueOrThrow({ where: { leaseId_month: { leaseId: lease.id, month: M } } });
    const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { id: row.glEntryId! }, include: { lines: true } });
    expect(gl).toMatchObject({ source: 'LEASE_ACCRUAL', sourceRef: `LEASE:${lease.id}:${M}` });
    expect(gl.lines.map((l) => [l.accountCode, l.debit, l.credit, l.propertyId]).sort()).toEqual([['335', 0n, expected.total, L], ['6427', expected.total, 0n, L]]);
    const again = (await ac.post(`/api/properties/${L}/lease-accruals`).send({ month: M }).expect(201)).body;
    expect(again.results.find((x: { leaseId: string }) => x.leaseId === lease.id)).toMatchObject({ skipped: 'Đã trích tháng này' });
    await expect(ctx.prisma.leaseAccrual.update({ where: { id: row.id }, data: { total: 1n } })).rejects.toThrow(/LEASE_ACCRUAL_IMMUTABLE/);
    // P&L chuỗi: tiền thuê trích vào chi phí cố định của cơ sở
    const pnl = (await ac.get(`/api/reports/chain-pnl?from=${M}-01&to=${addDays(`${monthOf(vnToday())}-01`, -1)}`).expect(200)).body;
    const lodgeName = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: L } })).name;
    expect(BigInt(pnl.rows.find((r: { line: string }) => r.line === lodgeName).fixed)).toBeGreaterThanOrEqual(expected.total);

    // phụ lục: sửa điều khoản cần lý do và quyền GL.LEASE; hoàn cọc một lần
    await fo.patch(`/api/leases/${lease.id}/terms`).send({ revenueShareBp: 500, reason: 'Phụ lục số 1' }).expect(403);
    await ac.patch(`/api/leases/${lease.id}/terms`).send({ stepSchedule: [{ afterMonths: 0, increaseBp: 1 }], reason: 'Phụ lục số 1' }).expect(400);
    await ac.patch(`/api/leases/${lease.id}/terms`).send({ revenueShareBp: 500, revenueShareThreshold: '2000000000', reason: 'Phụ lục số 1' }).expect(200);
    await ac.post(`/api/leases/${lease.id}/deposit-refund`).send({ refundedOn: vnToday(), amount: '400000000' }).expect(400);
    await ac.post(`/api/leases/${lease.id}/deposit-refund`).send({ refundedOn: vnToday(), amount: '250000000' }).expect(201);
    await ac.post(`/api/leases/${lease.id}/deposit-refund`).send({ refundedOn: vnToday(), amount: '1' }).expect(409);
    const ls = (await ac.get(`/api/properties/${L}/leases`).expect(200)).body.find((x: { id: string }) => x.id === lease.id);
    expect(ls).toMatchObject({ currentRent: '100000000', rentFreeNow: false, depositHeld: '0', lastAccrual: { month: M }, revenueShareBp: 500 });
    expect(ls.nextEscalation).toBe(`${+start.slice(0, 4) + 1}${start.slice(4)}`); // bậc 12 tháng

    // dòng tiền 13 tuần: tiền thuê theo bậc, cộng % doanh thu của tháng đã trích
    const cf = (await ac.get('/api/finance/cash-forecast').expect(200)).body;
    const items = cf.items.filter((i: { kind: string; label: string; propertyId: string }) => i.kind === 'LEASE' && i.propertyId === L && i.label.startsWith('Thuê Chủ nhà H33'));
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items[0].amount).toBe((-(100_000_000n + expected.revenueShare)).toString());
    expect(await ctx.prisma.auditLog.count({ where: { action: { in: ['lease.accrue', 'lease.terms', 'lease.deposit_refund'] }, entityId: { in: [lease.id, row.id] } } })).toBe(3);
  });

  it('P128: BI nhiều chiều chuỗi → pháp nhân → cơ sở → trung tâm lợi nhuận → kênh, chỉ đọc, giới hạn thời gian, không dữ liệu khách', async () => {
    const ac = await as('h33.ac');
    const mgl = await as('h33.mgl');
    const fo = await as('h33.fog');
    const bdG = await bdOf(G);
    const from = addDays(bdG, -30);
    const to = bdG;
    // doanh thu: ghi thêm ăn uống vào folio khách đang ở Garden (kênh DIRECT) và nước bình nội bộ Lodge → Garden
    const stay = await ctx.prisma.reservation.findFirstOrThrow({ where: { propertyId: G, status: 'CHECKED_IN', guest: { fullName: 'Khách Hàn H33' } }, include: { folios: true } });
    await fo.post(`/api/folios/${stay.folios[0].id}/charges`).send({ department: 'FB_FOOD', gross: '1100000', description: 'Ăn tối H33' }).expect(201);
    const inv = await ctx.prisma.icInvoice.create({ data: { invoiceNo: 'IC-H33-0001', fromPropertyId: L, toPropertyId: G, periodFrom: toDbDate(from), periodTo: toDbDate(to), total: 500000n, createdBy: 'test' } });
    await ctx.prisma.icInvoiceLine.create({ data: { invoiceId: inv.id, service: 'WATER_20L', description: 'Nước bình 20L', quantity: 25, unitPrice: 20000n, amount: 500000n, receiverDept: 'FB' } });
    await ctx.prisma.icInvoice.update({ where: { id: inv.id }, data: { status: 'ISSUED', issuedAt: new Date(), issuedBy: 'test' } });

    await fo.get(`/api/bi/explorer?level=chain&from=${from}&to=${to}`).expect(403);
    await ac.get(`/api/bi/explorer?level=galaxy&from=${from}&to=${to}`).expect(400);
    await ac.get(`/api/bi/explorer?level=chain&from=2020-01-01&to=2026-12-31`).expect(400);
    const q = (c: ReturnType<typeof client>, params: string) => c.get(`/api/bi/explorer?from=${from}&to=${to}&${params}`).expect(200).then((r) => r.body);
    const chain = await q(ac, 'level=chain');
    expect(chain.rows).toHaveLength(1);
    expect(chain).toMatchObject({ readOnly: true, statementTimeoutMs: 15000 });
    expect(BigInt(chain.totals.internalEliminated)).toBeGreaterThanOrEqual(500000n);
    const ent = await q(ac, 'level=entity');
    expect(ent.rows[0].drill).toMatchObject({ level: 'property' });
    const props = await q(ac, `level=property&entityId=${ent.rows[0].key}`);
    const lodge = props.rows.find((r: { key: string }) => r.key === L);
    expect(lodge).toMatchObject({ eliminated: '0' });
    expect(BigInt(lodge.internalRevenue)).toBeGreaterThanOrEqual(500000n);
    const centers = await q(ac, `level=center&propertyId=${L}`);
    expect(centers.rows.find((r: { key: string }) => r.key === 'WATER')).toMatchObject({ label: 'Nhà máy nước', internalRevenue: '500000' });
    const garden = await q(ac, `level=channel&propertyId=${G}&center=FB`);
    expect(BigInt(garden.rows.find((r: { key: string }) => r.key === 'DIRECT').revenue)).toBeGreaterThanOrEqual(900_000n); // doanh thu thuần, trước phí phục vụ và VAT
    expect(garden.breadcrumbs.map((b: { level: string }) => b.level)).toEqual(['chain', 'property', 'center']);
    for (const body of [chain, ent, props, centers, garden]) expect(findPii(body)).toEqual([]);
    expect(JSON.stringify(garden)).not.toMatch(/H33/);
    // quản lý một cơ sở chỉ thấy cơ sở đó
    const own = await q(mgl, 'level=property');
    expect(own.rows.map((r: { key: string }) => r.key)).toEqual([L]);
    expect(own.properties.map((p: { id: string }) => p.id)).toEqual([L]);
    const csv = await ac.get(`/api/bi/explorer/export?level=property&from=${from}&to=${to}&format=csv`).expect(200);
    expect(csv.headers['content-disposition']).toMatch(/BI_DRILLDOWN/);

    // giao dịch chỉ đọc: không ghi được; truy vấn quá giới hạn thời gian tự dừng
    const ex = ctx.app.get(BiExplorerService);
    await expect(ex.readOnly((tx) => tx.$executeRawUnsafe(`update properties set name = name where id = '${L}'`))).rejects.toThrow(/read-only/);
    const prev = process.env.BI_STATEMENT_TIMEOUT_MS;
    process.env.BI_STATEMENT_TIMEOUT_MS = '1000';
    try {
      await expect(ex.readOnly((tx) => tx.$queryRawUnsafe('select pg_sleep(2)'))).rejects.toThrow(/statement timeout/);
    } finally {
      if (prev === undefined) delete process.env.BI_STATEMENT_TIMEOUT_MS;
      else process.env.BI_STATEMENT_TIMEOUT_MS = prev;
    }
  });
});
