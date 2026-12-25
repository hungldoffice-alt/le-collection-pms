import { randomBytes } from 'node:crypto';
import { addDays } from '@lc/shared';
import { WorkforceService } from '../src/hr/workforce.service';
import { clockAllowed, ipInCidr, nightMinutesBetween, overtimeRequested } from '../src/hr/labor';
import { computeLine, DEFAULT_CONFIG } from '../src/payroll/calc';
import { client, login, makeApp, window } from './helpers';

/** Gia cố đợt 9 (Phase 29–31): chấm công điều động + duyệt tăng ca, sự cố trong kỳ ở, thẻ phòng */
describe('Gia cố đợt 9', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_JARDIN';
  const Q = 'LE_LODGE';
  const PW = 'MatKhau@123';
  let bd: string;
  let mg: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  let hr: ReturnType<typeof client>;
  let mgUser: { id: string };

  beforeAll(async () => {
    ctx = await makeApp();
    const u = async (username: string, roles: { role: string; propertyId: string | null }[]) => (await ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201)).body as { id: string };
    mgUser = await u('h9.mg', [{ role: 'MANAGER', propertyId: P }]);
    await u('h9.fo', [{ role: 'FRONT_OFFICE', propertyId: P }]);
    await u('h9.hr', [{ role: 'HR', propertyId: P }]);
    mg = client(ctx.app, await login(ctx.app, 'h9.mg', PW));
    fo = client(ctx.app, await login(ctx.app, 'h9.fo', PW));
    hr = client(ctx.app, await login(ctx.app, 'h9.hr', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRoom = async (ci: string, co: string, not: string[] = []) =>
    ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true, id: { notIn: not }, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(ci + 'T00:00:00Z'), lt: new Date(co + 'T00:00:00Z') } } } }, orderBy: { number: 'desc' } });
  const inHouse = async (name: string) => {
    const r0 = await freeRoom(bd, addDays(bd, 2));
    await ctx.prisma.room.update({ where: { id: r0.id }, data: { hkStatus: 'CLEAN' } });
    const r = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: name }, checkIn: bd, checkOut: addDays(bd, 2), rooms: [{ roomId: r0.id, ratePerNight: '1000000' }] }).expect(201)).body as { id: string; code: string; folios: { id: string }[]; rooms: { id: string; roomId: string }[] };
    await fo.post(`/api/reservations/${r.id}/check-in`).send({}).expect(201);
    return r;
  };

  it('P29: tính giờ làm đêm, quá ca, kiểm tra mạng / vùng chấm công', () => {
    const t = (s: string) => new Date(s + '+07:00');
    expect(nightMinutesBetween(t('2032-01-05T20:00:00'), t('2032-01-06T07:00:00'))).toBe(480);
    expect(nightMinutesBetween(t('2032-01-05T06:00:00'), t('2032-01-05T14:00:00'))).toBe(0);
    expect(nightMinutesBetween(t('2032-01-05T05:00:00'), t('2032-01-05T23:30:00'))).toBe(150);
    expect(overtimeRequested(t('2032-01-05T14:00:00'), t('2032-01-05T06:00:00'), t('2032-01-05T14:10:00'), 470)).toBe(0); // dưới 15 phút
    expect(overtimeRequested(t('2032-01-05T14:00:00'), t('2032-01-05T06:00:00'), t('2032-01-05T15:30:00'), 540)).toBe(90);
    expect(ipInCidr('::ffff:113.161.20.7', '113.161.20.0/24')).toBe(true);
    expect(ipInCidr('113.161.21.7', '113.161.20.0/24')).toBe(false);
    const pol = { enforce: true, allowedCidrs: ['192.168.1.0/24'], lat: { toString: () => '10.2240' }, lng: { toString: () => '103.9580' }, radiusM: 200 };
    expect(clockAllowed(pol, '192.168.1.50')).toBeNull();
    expect(clockAllowed(pol, '8.8.8.8', 10.2241, 103.9581)).toBeNull();
    expect(clockAllowed(pol, '8.8.8.8', 10.25, 103.98)).toMatch(/cách cơ sở/);
    expect(clockAllowed(pol, '8.8.8.8')).toMatch(/mạng của cơ sở/);
    expect(clockAllowed({ ...pol, enforce: false }, '8.8.8.8')).toBeNull();
    // phụ cấp làm đêm 30% lương giờ, miễn thuế
    const base = { contractType: 'INDEFINITE' as const, baseSalary: 26_000_000n, insuranceSalary: 0n, stdDays: 26, workDays: 26, paidLeave: 0, otHours: 0, allowances: [], bonus: 0n, scAmount: 0n, dependents: 0, region: 'II' };
    const a = computeLine(base, DEFAULT_CONFIG);
    const b = computeLine({ ...base, nightHours: 10 }, DEFAULT_CONFIG);
    expect(b.nightPay).toBe(375_000n); // 26tr / 26 / 8 = 125.000đ/giờ × 10 giờ × 30%
    expect(b.gross - a.gross).toBe(375_000n);
    expect(b.taxableIncome).toBe(a.taxableIncome);
  });

  it('P29: điều động sang cơ sở khác, tăng ca chờ quản lý duyệt, bảng công không khoá khi còn đề nghị, phân bổ chi phí', async () => {
    const a = ctx.http();
    const staffUser = (await a.post('/api/users').send({ username: 'h9.nv', fullName: 'NV điều động', password: PW, roles: [{ role: 'HOUSEKEEPING', propertyId: P }, { role: 'HOUSEKEEPING', propertyId: Q }] }).expect(201)).body;
    const emp = (await hr.post(`/api/properties/${P}/employees`).send({ code: 'T-H9-01', fullName: 'Nhân viên điều động', department: 'HK', position: 'Nhân viên buồng', gradeCode: 'B1', startDate: '2030-01-01', userId: staffUser.id }).expect(201)).body;
    const wf = ctx.app.get(WorkforceService);
    const u = { id: staffUser.id, username: 'h9.nv', fullName: '', roles: [{ role: 'HOUSEKEEPING' as never, propertyId: P }, { role: 'HOUSEKEEPING' as never, propertyId: Q }] };

    // Lodge bật kiểm tra mạng: chấm ngoài mạng bị từ chối, có nhật ký
    await mg.put(`/api/properties/${P}/clock-policy`).send({ enforce: true, allowedCidrs: [] }).expect(400);
    await ctx.http().put(`/api/properties/${Q}/clock-policy`).send({ enforce: true, allowedCidrs: ['10.20.0.0/16'] }).expect(200);
    await expect(wf.clock(u, 'IN', new Date('2032-02-03T07:58:00+07:00'), { ip: '1.2.3.4', propertyId: Q })).rejects.toThrow('Không chấm công được');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'hr.clock_rejected', propertyId: Q } })).toBe(1);
    // không có quyền ở cơ sở khác thì không chọn được
    await expect(wf.clock({ ...u, roles: [u.roles[0]] }, 'IN', new Date('2032-02-03T07:58:00+07:00'), { ip: '10.20.1.5', propertyId: Q })).rejects.toThrow('không được xếp ca');
    // làm ở Lodge 08:00–20:30, không có ca: quá 8 giờ thành đề nghị tăng ca; 22:00 trở đi mới là làm đêm
    expect(await wf.clock(u, 'IN', new Date('2032-02-03T08:00:00+07:00'), { ip: '10.20.1.5', propertyId: Q })).toMatchObject({ propertyId: Q });
    const out = await wf.clock(u, 'OUT', new Date('2032-02-03T23:00:00+07:00'), { ip: '10.20.1.5' });
    expect(out.otRequestedMinutes).toBeGreaterThan(0);
    expect(out.nightRequestedMinutes).toBe(60);
    const att = await ctx.prisma.attendance.findFirstOrThrow({ where: { employeeId: emp.id } });
    expect(att).toMatchObject({ propertyId: P, workedPropertyId: Q, otMinutes: 0, nightMinutes: 0 });

    // nhân sự nhập tay tăng ca: chỉ là đề nghị
    await hr.put(`/api/properties/${P}/attendance`).send({ employeeId: emp.id, date: '2032-02-04', status: 'PRESENT', checkIn: '08:00', checkOut: '17:00', otMinutes: 60 }).expect(200);
    const pend = (await mg.get(`/api/properties/${P}/overtime-pending`).expect(200)).body as { id: string; date: string }[];
    expect(pend.map((x) => x.date)).toEqual(expect.arrayContaining(['2032-02-03', '2032-02-04']));
    // Lodge cũng thấy (nơi làm thực tế)
    expect(((await a.get(`/api/properties/${Q}/overtime-pending`).expect(200)).body as { id: string }[]).some((x) => x.id === att.id)).toBe(true);
    // khoá bảng công bị chặn
    const lock = await hr.post(`/api/properties/${P}/timesheet/lock`).send({ month: '2032-02' }).expect(409);
    expect(lock.body.message).toContain('tăng ca');
    // nhân sự không duyệt được; quản lý không tự duyệt cho mình
    await hr.post(`/api/attendance/${att.id}/decide-ot`).send({ otMinutes: 60, nightMinutes: 60 }).expect(403);
    await ctx.prisma.employee.update({ where: { id: emp.id }, data: { userId: mgUser.id } });
    await mg.post(`/api/attendance/${att.id}/decide-ot`).send({ otMinutes: 60, nightMinutes: 60 }).expect(403);
    await ctx.prisma.employee.update({ where: { id: emp.id }, data: { userId: staffUser.id } });
    await mg.post(`/api/attendance/${att.id}/decide-ot`).send({ otMinutes: 9999, nightMinutes: 0 }).expect(400);
    await mg.post(`/api/attendance/${att.id}/decide-ot`).send({ otMinutes: 120, nightMinutes: 60, note: 'Dọn gấp đoàn khách' }).expect(200);
    const p2 = pend.find((x) => x.date === '2032-02-04')!;
    await mg.post(`/api/attendance/${p2.id}/decide-ot`).send({ otMinutes: 0, nightMinutes: 0, note: 'Không giao tăng ca' }).expect(200);
    const ts = (await hr.get(`/api/properties/${P}/timesheet?month=2032-02`).expect(200)).body;
    expect(ts.rows.find((r: { employee: { id: string } }) => r.employee.id === emp.id)).toMatchObject({ otHours: 2, nightHours: 1, pendingOt: 0 });
    await hr.post(`/api/properties/${P}/timesheet/lock`).send({ month: '2032-02' }).expect(201);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'hr.ot.decide' } })).toBe(2);

    // phân bổ chi phí: bảng lương giả lập đã duyệt; 1 ngày ở Lodge, 1 ngày ở Jardin
    const run = await ctx.prisma.payrollRun.create({ data: { propertyId: P, month: '2032-02', status: 'APPROVED', config: {}, createdBy: 'test' } });
    await ctx.prisma.payrollLine.create({ data: { runId: run.id, employeeId: emp.id, department: 'HK', expenseAccount: '6421', stdDays: 26, workDays: 2, paidLeave: 0, otHours: 0, gross: 10_000_000n, net: 10_000_000n, erSi: 0n, erHi: 0n, erUi: 0n, erUnion: 0n } });
    const rep = (await a.get('/api/reports/labor-allocation?from=2032-02-01&to=2032-02-29').expect(200)).body;
    const row = (name: string) => rep.rows.find((r: { property: string }) => r.property === name);
    const names = Object.fromEntries((await ctx.prisma.property.findMany({ where: { id: { in: [P, Q] } } })).map((p) => [p.id, p.name]));
    const att2 = await ctx.prisma.attendance.findMany({ where: { employeeId: emp.id } });
    const minQ = att2.filter((x) => x.workedPropertyId === Q).reduce((s, x) => s + x.workedMinutes, 0);
    const minAll = att2.reduce((s, x) => s + x.workedMinutes, 0);
    const share = (10_000_000n * BigInt(minQ)) / BigInt(minAll);
    expect(row(names[Q])).toMatchObject({ borrowedIn: share.toString() });
    expect(row(names[P])).toMatchObject({ home: '10000000', lentOut: share.toString(), allocated: (10_000_000n - share).toString() });
  });

  it('P30: sự cố trong kỳ ở chặn trả phòng tới khi xác nhận; đóng sự cố cần ghi cách bù đắp', async () => {
    const r = await inHouse('Khách sự cố H9');
    const i = (await fo.post(`/api/reservations/${r.id}/incidents`).send({ category: 'ROOM', severity: 'HIGH', description: 'Điều hoà không mát, khách phàn nàn' }).expect(201)).body;
    expect(i.roomNumber).toBeTruthy();
    const open = (await fo.get(`/api/properties/${P}/incidents`).expect(200)).body as { id: string }[];
    expect(open.map((x) => x.id)).toContain(i.id);
    // tất toán folio rồi thử trả phòng
    const bal = BigInt((await fo.get(`/api/folios/${r.folios[0].id}`).expect(200)).body.totals.balance);
    if (bal > 0n) await ctx.http().post(`/api/folios/${r.folios[0].id}/payments`).send({ method: 'CASH', amount: bal.toString() }).expect(201);
    const blocked = await fo.post(`/api/reservations/${r.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(409);
    expect(blocked.body.message).toContain('sự cố chưa xử lý');
    await fo.patch(`/api/incidents/${i.id}`).send({ status: 'RESOLVED', recoveryNote: 'ok' }).expect(400);
    await fo.patch(`/api/incidents/${i.id}`).send({ status: 'IN_PROGRESS' }).expect(200);
    // lễ tân xác nhận đã trao đổi với khách: cho trả phòng, nhật ký ghi lại
    await fo.post(`/api/reservations/${r.id}/check-out`).send({ ackOpenIncidents: true, waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'reservation.check_out', entityId: r.id } });
    expect(log.after).toMatchObject({ openIncidentsAcknowledged: 1 });
    await mg.patch(`/api/incidents/${i.id}`).send({ status: 'RESOLVED', recoveryNote: 'Đổi phòng, tặng bữa tối, xin lỗi khách', compensation: '500000' }).expect(200);
    expect(await ctx.prisma.stayIncident.findUniqueOrThrow({ where: { id: i.id } })).toMatchObject({ status: 'RESOLVED', resolvedBy: 'h9.mg', compensation: 500000n });
  });

  it('P30: khảo sát điểm cao mời đánh giá công khai, điểm thấp chỉ báo quản lý', async () => {
    await fo.put(`/api/properties/${P}/review-links`).send({ google: 'https://g.page/r/x' }).expect(403);
    await mg.put(`/api/properties/${P}/review-links`).send({ google: 'http://insecure' }).expect(400);
    await mg.put(`/api/properties/${P}/review-links`).send({ google: 'https://g.page/r/le-jardin/review', tripadvisor: 'https://www.tripadvisor.com/le-jardin' }).expect(200);
    const mk = async () => {
      const w = window(1);
      const room = await freeRoom(w.checkIn, w.checkOut);
      const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách khảo sát' }, ...w, rooms: [{ roomId: room.id, ratePerNight: '1000000' }] }).expect(201)).body;
      const token = randomBytes(12).toString('hex');
      await ctx.prisma.staySurvey.create({ data: { propertyId: P, reservationId: res.id, token, expiresAt: new Date(Date.now() + 86400_000) } });
      return token;
    };
    const hi = (await ctx.anon().post(`/api/survey/${await mk()}`).send({ rating: 5, recommend: 10 }).expect(200)).body;
    expect(hi).toMatchObject({ needsAttention: false });
    expect(hi.reviewLinks.map((l: { name: string }) => l.name).sort()).toEqual(['google', 'tripadvisor']);
    const lo = (await ctx.anon().post(`/api/survey/${await mk()}`).send({ rating: 2, comment: 'Phòng ồn' }).expect(200)).body;
    expect(lo).toMatchObject({ needsAttention: true });
    expect(lo.reviewLinks).toBeUndefined();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'survey.escalated', propertyId: P } })).toBe(1);
    // giữa: 4 sao nhưng không muốn giới thiệu (7) → không mời, không báo
    const mid = (await ctx.anon().post(`/api/survey/${await mk()}`).send({ rating: 4, recommend: 7 }).expect(200)).body;
    expect(mid).toMatchObject({ needsAttention: false, reviewLinks: [] });
  });

  it('P31: thẻ phòng cấp khi nhận phòng, thu hồi khi đổi phòng / trả phòng, cấp lại khi mất thẻ', async () => {
    const r = await inHouse('Khách thẻ phòng H9');
    let keys = (await fo.get(`/api/reservations/${r.id}/keys`).expect(200)).body as { id: string; roomId: string; status: string; validUntil: string; provider: string }[];
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatchObject({ status: 'ACTIVE', provider: 'NONE', roomId: r.rooms[0].roomId });
    expect(new Date(keys[0].validUntil).toISOString()).toBe(new Date(`${addDays(bd, 2)}T13:00:00+07:00`).toISOString()); // 12:00 + 60 phút
    // đổi phòng giữa kỳ: thẻ phòng cũ thu hồi ngay, thẻ phòng mới cấp
    const target = await freeRoom(bd, addDays(bd, 2), [r.rooms[0].roomId]);
    await ctx.prisma.room.update({ where: { id: target.id }, data: { hkStatus: 'CLEAN' } }); // khách đang ở chỉ vào phòng sạch
    await fo.post(`/api/reservations/${r.id}/move-room`).send({ reservationRoomId: r.rooms[0].id, roomId: target.id, reason: 'Khách đổi phòng' }).expect(201);
    keys = (await fo.get(`/api/reservations/${r.id}/keys`).expect(200)).body;
    expect(keys.filter((k) => k.status === 'ACTIVE').map((k) => k.roomId)).toEqual([target.id]);
    expect(keys.find((k) => k.roomId === r.rooms[0].roomId)).toMatchObject({ status: 'REVOKED' });
    // mất thẻ
    await fo.post(`/api/reservations/${r.id}/keys/reissue`).send({ reason: 'ok' }).expect(400);
    expect((await fo.post(`/api/reservations/${r.id}/keys/reissue`).send({ reason: 'Khách làm mất thẻ' }).expect(201)).body).toMatchObject({ revoked: 1, issued: 1 });
    // CSDL: mỗi phòng một thẻ hiệu lực
    const act = await ctx.prisma.keyCredential.findFirstOrThrow({ where: { reservationId: r.id, status: 'ACTIVE' } });
    await expect(ctx.prisma.keyCredential.create({ data: { ...act, id: undefined, issuedAt: undefined } })).rejects.toThrow();
    // trả phòng: thu hồi hết
    const bal = BigInt((await fo.get(`/api/folios/${r.folios[0].id}`).expect(200)).body.totals.balance);
    if (bal > 0n) await ctx.http().post(`/api/folios/${r.folios[0].id}/payments`).send({ method: 'CASH', amount: bal.toString() }).expect(201);
    await fo.post(`/api/reservations/${r.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    expect(await ctx.prisma.keyCredential.count({ where: { reservationId: r.id, status: 'ACTIVE' } })).toBe(0);
    const actions = (await ctx.prisma.auditLog.findMany({ where: { action: { in: ['key.issue', 'key.revoke'] }, propertyId: P }, orderBy: { id: 'asc' } })).map((x) => x.action);
    expect(actions.filter((x) => x === 'key.issue').length).toBeGreaterThanOrEqual(3);
    expect(actions.filter((x) => x === 'key.revoke').length).toBeGreaterThanOrEqual(3);
  });
});
