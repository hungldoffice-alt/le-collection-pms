import { addDays, fromDbDate } from '@lc/shared';
import { client, login, makeApp, room } from './helpers';

/** Khai báo lưu trú cho công an và quyền của khách theo Luật Bảo vệ dữ liệu cá nhân. */
describe('Khai báo lưu trú và bảo vệ dữ liệu khách', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let fo: ReturnType<typeof client>;
  let mgr: ReturnType<typeof client>;
  let otherMgr: ReturnType<typeof client>;
  const P = 'LE_LODGE';
  const PW = 'MatKhau@123';
  let bd: string;
  let resId: string;
  let guestId: string;
  let roomId: string;

  const primary = { isPrimary: true, fullName: 'Trần Văn  Lưu', gender: 'MALE', dateOfBirth: '1985-04-12', nationality: 'VN', idType: 'CCCD', idNumber: '079085001234', address: 'Q.1, TP.HCM' };
  const child = { fullName: 'Trần Bé Na', nationality: 'VN', idType: 'OTHER' };
  const korean = { fullName: 'KIM MIN JUN', gender: 'MALE', dateOfBirth: '1990-01-02', nationality: 'KR', idNumber: 'm1234567', visaType: 'Miễn thị thực', entryDate: '', entryPort: 'Sân bay Phú Quốc' };

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'le.tan.lodge', fullName: 'Lễ tân', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'ql.lodge', fullName: 'Quản lý', password: PW, roles: [{ role: 'MANAGER', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'ql.garden', fullName: 'Quản lý khác', password: PW, roles: [{ role: 'MANAGER', propertyId: 'LE_GARDEN' }] }).expect(201);
    fo = client(ctx.app, await login(ctx.app, 'le.tan.lodge', PW));
    mgr = client(ctx.app, await login(ctx.app, 'ql.lodge', PW));
    otherMgr = client(ctx.app, await login(ctx.app, 'ql.garden', PW));
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    roomId = (await room(ctx.prisma, P, 'T03')).id;
    const res = await fo.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Trần Văn Lưu', phone: '0903123456', email: 'luu@example.com' }, checkIn: bd, checkOut: addDays(bd, 2), adults: 2, children: 1, rooms: [{ roomId }] }).expect(201);
    resId = res.body.id;
    guestId = res.body.guest.id;
    await fo.post(`/api/reservations/${resId}/check-in`).expect(201);
  });
  afterAll(async () => ctx.app.close());

  it('nhập người lưu trú: gợi ý khách chính, kiểm tra CCCD/hộ chiếu, đúng cơ sở', async () => {
    const g = await fo.get(`/api/reservations/${resId}/occupants`).expect(200);
    expect(g.body.occupants).toHaveLength(0);
    expect(g.body.suggested[0]).toMatchObject({ fullName: 'Trần Văn Lưu', isPrimary: true, roomId });
    await otherMgr.get(`/api/reservations/${resId}/occupants`).expect(403);
    await fo.put(`/api/reservations/${resId}/occupants`).send({ occupants: [{ ...primary, idNumber: '12345' }] }).expect(400);
    await fo.put(`/api/reservations/${resId}/occupants`).send({ occupants: [{ ...primary, nationality: 'Vietnam' }] }).expect(400);
    await fo.put(`/api/reservations/${resId}/occupants`).send({ occupants: [primary, { ...primary, isPrimary: false, fullName: 'Người khác' }] }).expect(400); // trùng số giấy tờ
    const r = await fo.put(`/api/reservations/${resId}/occupants`).send({ occupants: [primary, child, { ...korean, entryDate: undefined }] }).expect(200);
    expect(r.body).toHaveLength(3);
    expect(r.body[0]).toMatchObject({ fullName: 'Trần Văn Lưu', room: 'T03', kind: 'VN', missing: [] });
    expect(r.body[1].missing).toEqual(['giới tính', 'ngày sinh', 'số CCCD/giấy tờ']);
    expect(r.body[2]).toMatchObject({ kind: 'FOREIGN', idType: 'PASSPORT', idNumber: 'M1234567', missing: ['ngày nhập cảnh'] });
    // hồ sơ khách được bổ sung từ khách chính
    const guest = await ctx.prisma.guest.findUniqueOrThrow({ where: { id: guestId } });
    expect(guest).toMatchObject({ idNumber: '079085001234', gender: 'MALE', nationality: 'VN' });
  });

  it('danh sách theo ngày, xuất file khai báo, đánh dấu đã khai; sửa thông tin thì phải khai lại', async () => {
    await fo.put(`/api/reservations/${resId}/occupants`).send({ occupants: [primary, child, { ...korean, entryDate: addDays(bd, -1) }] }).expect(200);
    const rep = await fo.get(`/api/properties/${P}/residence?date=${bd}`).expect(200);
    const stay = rep.body.stays.find((s: { id: string }) => s.id === resId);
    expect(stay).toMatchObject({ headcount: 3, short: 0, rooms: ['T03'] });
    expect(rep.body.summary).toMatchObject({ people: 3, declared: 0, ready: 2, incomplete: 1, foreign: 1 });
    await otherMgr.get(`/api/properties/${P}/residence?date=${bd}`).expect(403);

    const vn = await fo.get(`/api/properties/${P}/residence.csv?date=${bd}&kind=VN`).expect(200);
    expect(vn.headers['x-skipped']).toBe('1');
    expect(vn.text.charCodeAt(0)).toBe(0xfeff);
    expect(vn.text).toContain('Trần Văn Lưu,12/04/1985,Nam,CCCD/Định danh,079085001234,Việt Nam');
    expect(vn.text).not.toContain('Trần Bé Na');
    const na17 = await fo.get(`/api/properties/${P}/residence.csv?date=${bd}&kind=FOREIGN`).expect(200);
    expect(na17.text).toContain('KIM MIN JUN,Nam,02/01/1990,KR,M1234567,Miễn thị thực');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'residence.export', propertyId: P } })).toBe(2);

    const ids = stay.occupants.map((o: { id: string }) => o.id);
    await fo.post(`/api/properties/${P}/residence/declare`).send({ occupantIds: ids }).expect(409); // bé chưa đủ thông tin
    await fo.post(`/api/properties/LE_GARDEN/residence/declare`).send({ occupantIds: [ids[0]] }).expect(403);
    const d = await fo.post(`/api/properties/${P}/residence/declare`).send({ occupantIds: [ids[0], ids[2]] }).expect(200);
    expect(d.body.marked).toBe(2);
    const pending = await fo.get(`/api/properties/${P}/residence.csv?date=${bd}&kind=VN&pending=1`).expect(200);
    expect(pending.text).not.toContain('Trần Văn Lưu');

    // bổ sung cho bé, đổi số hộ chiếu của khách Hàn: khách chính giữ trạng thái đã khai, khách Hàn phải khai lại
    const r = await fo.put(`/api/reservations/${resId}/occupants`).send({ occupants: [primary, { ...child, gender: 'FEMALE', dateOfBirth: '2018-06-01', idNumber: 'KS-2018-55' }, { ...korean, idNumber: 'M7654321', entryDate: addDays(bd, -1) }] }).expect(200);
    expect(r.body.map((o: { declaredAt: string | null }) => !!o.declaredAt)).toEqual([true, false, false]);
    const rep2 = await fo.get(`/api/properties/${P}/residence?date=${bd}`).expect(200);
    expect(rep2.body.summary).toMatchObject({ declared: 1, ready: 2, incomplete: 0 });
  });

  it('lễ tân không có quyền khai báo lưu trú (FO.RESIDENCE) chỉ thấy 4 số cuối; lưu lại không ghi đè số thật', async () => {
    const a = ctx.http();
    const pos = (await a.post('/api/positions').send({ code: 'FO-NO-RES', name: 'Lễ tân không khai báo', department: 'Thử', roles: ['FRONT_OFFICE'], perms: ['FO.RES.EDIT'] }).expect(201)).body;
    await a.post('/api/users').send({ username: 'lt.nores', fullName: 'Lễ tân thử', password: PW, positions: [{ positionId: pos.id, propertyId: P }] }).expect(201);
    const lt = client(ctx.app, await login(ctx.app, 'lt.nores', PW));
    const full = (await fo.get(`/api/reservations/${resId}/occupants`).expect(200)).body.occupants;
    const g = (await lt.get(`/api/reservations/${resId}/occupants`).expect(200)).body.occupants;
    const withId = g.filter((o: { idNumber: string | null }) => o.idNumber);
    expect(withId.length).toBeGreaterThan(0);
    for (const o of withId) {
      expect(o.idMasked).toBe(true);
      expect(o.idNumber).toMatch(/^•+[^•]{4}$/);
    }
    const rep = (await lt.get(`/api/properties/${P}/residence?date=${bd}`).expect(200)).body;
    expect(JSON.stringify(rep)).not.toContain('079085001234');
    await lt.get(`/api/properties/${P}/residence.csv?date=${bd}&kind=VN`).expect(403);
    // gửi lại nguyên danh sách đang che: máy chủ lấy lại đúng số thật của từng người
    const back = g.map((o: Record<string, unknown>) => ({ roomId: o.roomId, isPrimary: o.isPrimary, fullName: o.fullName, gender: o.genderCode ?? undefined, dateOfBirth: o.dateOfBirthIso ?? undefined, nationality: o.nationality, idType: o.idType ?? undefined, idNumber: o.idNumber ?? undefined, address: o.address ?? undefined, visaType: o.visaType ?? undefined, entryDate: o.entryDateIso ?? undefined, entryPort: o.entryPort ?? undefined }));
    await lt.put(`/api/reservations/${resId}/occupants`).send({ occupants: back }).expect(200);
    const after = (await fo.get(`/api/reservations/${resId}/occupants`).expect(200)).body.occupants;
    expect(after.map((o: { idNumber: string | null }) => o.idNumber)).toEqual(full.map((o: { idNumber: string | null }) => o.idNumber));
    expect(after.map((o: { declaredAt: string | null }) => o.declaredAt)).toEqual(full.map((o: { declaredAt: string | null }) => o.declaredAt));
    const bad = back.map((o: { idNumber?: string }, i: number) => (i === 0 ? { ...o, idNumber: '••••••••9999' } : o));
    await lt.put(`/api/reservations/${resId}/occupants`).send({ occupants: bad }).expect(400);
  });

  it('quyền của khách: tra cứu che bớt, xuất dữ liệu, chỉ ẩn danh sau khi trả phòng, chứng từ vẫn còn', async () => {
    await fo.get('/api/privacy/guests?q=0903123456').expect(403);
    const s = await mgr.get('/api/privacy/guests?q=0903123456').expect(200);
    expect(s.body).toHaveLength(1);
    expect(s.body[0]).toMatchObject({ id: guestId, phone: '•••••••456', email: 'l•••@example.com', idNumber: '••••••••1234', active: true });
    expect((await otherMgr.get('/api/privacy/guests?q=0903123456').expect(200)).body).toHaveLength(0); // ngoài cơ sở mình quản lý

    const ex = await mgr.get(`/api/privacy/guests/${guestId}/export`).expect(200);
    expect(ex.body.profile).toMatchObject({ fullName: 'Trần Văn Lưu', phone: '0903123456' });
    expect(ex.body.stays[0].occupants).toHaveLength(3);

    await fo.put(`/api/privacy/guests/${guestId}/consent`).send({ consent: true }).expect(200);
    await otherMgr.post(`/api/privacy/guests/${guestId}/anonymize`).send({ reason: 'Khách gửi email yêu cầu xoá' }).expect(403);
    await mgr.post(`/api/privacy/guests/${guestId}/anonymize`).send({ reason: 'Khách gửi email yêu cầu xoá' }).expect(409); // đang ở

    await fo.post(`/api/reservations/${resId}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    const a = await mgr.post(`/api/privacy/guests/${guestId}/anonymize`).send({ reason: 'Khách gửi email yêu cầu xoá' }).expect(200);
    expect(a.body).toMatchObject({ reservations: 1, occupants: 3 });
    await mgr.post(`/api/privacy/guests/${guestId}/anonymize`).send({ reason: 'Lần hai' }).expect(409);

    const g = await ctx.prisma.guest.findUniqueOrThrow({ where: { id: guestId } });
    expect(g).toMatchObject({ phone: null, email: null, idNumber: null, dateOfBirth: null, consentAt: null, nationality: 'VN' });
    expect(g.fullName).toMatch(/^Khách ẩn danh [0-9A-F]{8}$/);
    const occ = await ctx.prisma.stayOccupant.findMany({ where: { reservationId: resId } });
    expect(occ.every((o) => o.fullName === 'Ẩn danh' && o.idNumber === null && o.anonymizedAt)).toBe(true);
    expect(occ.map((o) => o.nationality).sort()).toEqual(['KR', 'VN', 'VN']); // giữ để thống kê
    expect(await ctx.prisma.reservation.count({ where: { id: resId } })).toBe(1);
    expect((await mgr.get('/api/privacy/guests?q=0903123456').expect(200)).body).toHaveLength(0);
    await fo.put(`/api/reservations/${resId}/occupants`).send({ occupants: [primary] }).expect(409);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'privacy.anonymize', entityId: guestId } });
    expect(JSON.stringify(log)).not.toContain('Lưu');
    expect(log.actor).toBe('ql.lodge');
  });

  it('hết thời hạn lưu trữ: quản trị viên ẩn danh hàng loạt, có chế độ chạy thử', async () => {
    const old = new Date(Date.now() - 4 * 365 * 86400_000);
    const g = await ctx.prisma.guest.create({ data: { fullName: 'Khách Cũ 2022', phone: '0911000111', createdAt: old } });
    await ctx.prisma.reservation.create({ data: { code: 'OLD-0001', propertyId: P, guestId: g.id, status: 'CHECKED_OUT', checkIn: old, checkOut: new Date(old.getTime() + 2 * 86400_000), createdAt: old } });
    await mgr.post('/api/privacy/retention').send({ dryRun: true }).expect(403);
    const dry = await ctx.http().post('/api/privacy/retention').send({ dryRun: true }).expect(200);
    expect(dry.body.candidates).toBeGreaterThanOrEqual(1);
    expect(dry.body.anonymized).toBe(0);
    const run = await ctx.http().post('/api/privacy/retention').send({ months: 36 }).expect(200);
    expect(run.body.anonymized).toBe(dry.body.candidates);
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g.id } })).anonymizedAt).not.toBeNull();
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: guestId } })).anonymizedAt).not.toBeNull();
  });
});
