import { client, login, makeApp, room, window } from './helpers';

/** Gia cố đợt 2: cách ly cơ sở (IDOR), phiên đăng nhập theo tokenVersion, khoá dòng folio đã chốt ở CSDL, nhật ký trợ lý AI. */
describe('Gia cố đợt 2', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  let resB: { id: string; folios: { id: string }[] };
  let folioB: string;
  const P = 'LE_GARDEN';
  const B = 'LE_BOUTIQUE';

  const mkUser = async (username: string, roles: { role: string; propertyId: string | null }[]) => {
    await a.post('/api/users').send({ username, fullName: username, password: 'MatKhau@123', roles }).expect(201);
    return client(ctx.app, await login(ctx.app, username, 'MatKhau@123'));
  };

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
    const r = await room(ctx.prisma, B, '301');
    resB = (await a.post('/api/reservations').send({ propertyId: B, guest: { fullName: 'Khách cơ sở B' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201)).body;
    const full = (await a.get(`/api/reservations/${resB.id}`).expect(200)).body;
    folioB = full.folios[0].id;
  });
  afterAll(async () => ctx.app.close());

  it('người dùng của cơ sở A không đọc / sửa được dữ liệu của cơ sở B', async () => {
    const u = await mkUser('hd.garden', [{ role: 'MANAGER', propertyId: P }, { role: 'FRONT_OFFICE', propertyId: P }, { role: 'ACCOUNTANT', propertyId: P }]);
    await u.get(`/api/reservations/${resB.id}`).expect(403);
    await u.get(`/api/folios/${folioB}`).expect(403);
    await u.post(`/api/folios/${folioB}/charges`).send({ department: 'MINIBAR', gross: '100000', description: 'x' }).expect(403);
    const rB = await room(ctx.prisma, B, '301');
    await u.post(`/api/rooms/${rB.id}/hk-status`).send({ status: 'CLEAN' }).expect(403);
    await u.get(`/api/properties/${B}/night-audit/preview`).expect(403);
    const na = await ctx.prisma.nightAudit.create({ data: { propertyId: B, businessDate: new Date('2026-11-01T00:00:00Z'), status: 'COMPLETED' } });
    await u.get(`/api/night-audits/${na.id}`).expect(403);
    await u.get(`/api/reports/forecast?propertyId=${B}`).expect(403);
    await u.get(`/api/reports/balances/summary?propertyId=${B}`).expect(403);
    // cùng người dùng, cơ sở của mình vẫn bình thường
    await u.get(`/api/reports/forecast?propertyId=${P}`).expect(200);
  });

  it('đổi mật khẩu làm token cũ hết hiệu lực, token mới dùng được', async () => {
    await a.post('/api/users').send({ username: 'hd.pass', fullName: 'Đổi mật khẩu', password: 'MatKhau@123', roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    const old = await login(ctx.app, 'hd.pass', 'MatKhau@123');
    const other = await login(ctx.app, 'hd.pass', 'MatKhau@123'); // phiên ở máy khác
    const r = await client(ctx.app, old).post('/api/auth/change-password').send({ currentPassword: 'MatKhau@123', newPassword: 'MatKhauMoi@456' }).expect(200);
    expect(typeof r.body.accessToken).toBe('string');
    const e = await client(ctx.app, other).get('/api/auth/me').expect(401);
    expect(e.body.message).toContain('hết hiệu lực');
    await client(ctx.app, old).get('/api/auth/me').expect(401);
    await client(ctx.app, r.body.accessToken).get('/api/auth/me').expect(200);
  });

  it('khoá rồi mở khoá: token phát trước khi khoá không dùng lại được', async () => {
    const u = (await a.post('/api/users').send({ username: 'hd.lock', fullName: 'Khoá', password: 'MatKhau@123', roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201)).body;
    const t = await login(ctx.app, 'hd.lock', 'MatKhau@123');
    await a.post(`/api/users/${u.id}/lock`).send({ reason: 'Nghỉ việc tạm thời' }).expect(201);
    await a.post(`/api/users/${u.id}/unlock`).send({}).expect(201);
    await client(ctx.app, t).get('/api/auth/me').expect(401);
    await client(ctx.app, await login(ctx.app, 'hd.lock', 'MatKhau@123')).get('/api/auth/me').expect(200);
  });

  it('dòng folio / khoản thu đã chốt Night Audit không sửa, không xoá được ở CSDL', async () => {
    const l = (await a.post(`/api/folios/${folioB}/charges`).send({ department: 'MINIBAR', gross: '113400', description: 'Minibar' }).expect(201)).body;
    const open = (await a.post(`/api/folios/${folioB}/charges`).send({ department: 'MINIBAR', gross: '50000', description: 'Nước' }).expect(201)).body;
    const na = await ctx.prisma.nightAudit.create({ data: { propertyId: B, businessDate: new Date('2026-11-02T00:00:00Z'), status: 'COMPLETED' } });
    // Night Audit gắn khoá cho dòng chưa chốt: được phép
    await ctx.prisma.folioLine.update({ where: { id: l.id }, data: { nightAuditId: na.id } });
    await expect(ctx.prisma.folioLine.update({ where: { id: l.id }, data: { gross: 1n } })).rejects.toThrow(/FOLIO_LOCKED/);
    await expect(ctx.prisma.folioLine.update({ where: { id: l.id }, data: { nightAuditId: null } })).rejects.toThrow(/FOLIO_LOCKED/);
    await expect(ctx.prisma.folioLine.delete({ where: { id: l.id } })).rejects.toThrow(/FOLIO_LOCKED/);
    // dòng chưa chốt vẫn sửa được (vd chuyển folio)
    await ctx.prisma.folioLine.update({ where: { id: open.id }, data: { description: 'Nước suối' } });
    // sửa sai sau chốt: ghi dòng điều chỉnh
    const adj = await a.post(`/api/folio-lines/${l.id}/rebate`).send({ reason: 'Ghi nhầm (ghi rõ lý do)' }).expect(201);
    expect(adj.body.type).toBe('ADJUSTMENT');
    const p = await ctx.prisma.payment.create({ data: { folioId: folioB, propertyId: B, businessDate: new Date('2026-11-02T00:00:00Z'), method: 'CASH', amount: 10000n, nightAuditId: na.id } });
    await expect(ctx.prisma.payment.update({ where: { id: p.id }, data: { amount: 1n } })).rejects.toThrow(/FOLIO_LOCKED/);
    await expect(ctx.prisma.payment.delete({ where: { id: p.id } })).rejects.toThrow(/FOLIO_LOCKED/);
  });

  it('yêu cầu từ trợ lý AI (X-Actor-Type: AI_AGENT) được ghi nhật ký riêng', async () => {
    await a.get('/api/auth/me').set('X-Actor-Type', 'AI_AGENT').expect(200);
    const hit = await ctx.prisma.auditLog.findFirst({ where: { action: 'ai.request', entityId: 'GET /api/auth/me' }, orderBy: { at: 'desc' } });
    expect(hit).toMatchObject({ actor: 'admin', actorType: 'AI_AGENT' });
    const r = await room(ctx.prisma, B, '301');
    // Phase 27: thao tác ghi của trợ lý AI phải được người khác duyệt rồi gửi lại kèm X-AI-Approval
    const body = { propertyId: B, guest: { fullName: 'Khách AI' }, ...window(1), rooms: [{ roomId: r.id }] };
    const pending = (await a.post('/api/reservations').set('X-Actor-Type', 'AI_AGENT').send(body).expect(202)).body;
    await a.post('/api/users').send({ username: 'h2.gm', fullName: 'GM duyệt AI', password: 'MatKhau@123', roles: [{ role: 'MANAGER', propertyId: B }] }).expect(201);
    const gm = client(ctx.app, await login(ctx.app, 'h2.gm', 'MatKhau@123'));
    await gm.post(`/api/ai-approvals/${pending.approvalId}/approve`).send({}).expect(200);
    const res = (await a.post('/api/reservations').set('X-Actor-Type', 'AI_AGENT').set('X-AI-Approval', pending.approvalId).send(body).expect(201)).body;
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: 'reservation.create', entityId: res.id } });
    expect(log?.actorType).toBe('AI_AGENT');
    const res2 = (await a.post('/api/reservations').send({ propertyId: B, guest: { fullName: 'Khách thường' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201)).body;
    expect((await ctx.prisma.auditLog.findFirst({ where: { action: 'reservation.create', entityId: res2.id } }))?.actorType).toBe('HUMAN');
  });

  it('5 yêu cầu đồng thời cho phòng cuối cùng của một hạng: đúng 1 thành công, 4 bị từ chối rõ ràng', async () => {
    const ste = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: B, code: 'STE' } });
    const w = window(2);
    const r302 = await room(ctx.prisma, B, '302');
    await a.post('/api/reservations').send({ propertyId: B, guest: { fullName: 'Giữ 302' }, ...w, rooms: [{ roomId: r302.id }] }).expect(201);
    const all = await Promise.all(Array.from({ length: 5 }, () => ctx.anon().post('/api/booking/holds').send({ propertyId: B, roomTypeId: ste.id, ...w })));
    const ok = all.filter((r) => r.status === 201 || r.status === 200);
    expect(ok).toHaveLength(1);
    expect(all.filter((r) => r.status === 409)).toHaveLength(4);
    const r301 = await room(ctx.prisma, B, '301');
    const nights = await ctx.prisma.roomNight.count({ where: { roomId: { in: [r301.id, r302.id] }, night: { gte: new Date(w.checkIn + 'T00:00:00Z'), lt: new Date(w.checkOut + 'T00:00:00Z') } } });
    expect(nights).toBe(4); // 2 phòng x 2 đêm, không phòng nào bị bán hai lần
  });

  it('Night Audit: phòng miễn phí và phòng Nội bộ không kéo ADR xuống; báo rõ từng loại', async () => {
    const L = 'LE_LODGE';
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: L } })).businessDate.toISOString().slice(0, 10);
    const next = new Date(Date.parse(bd) + 864e5).toISOString().slice(0, 10);
    const [t1, t2, t3] = await Promise.all(['T01', 'T02', 'T03'].map((n) => room(ctx.prisma, L, n)));
    await ctx.prisma.room.updateMany({ where: { id: { in: [t1.id, t2.id, t3.id] } }, data: { hkStatus: 'CLEAN' } });
    const mk = async (roomId: string, extra: object) => (await a.post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách ADR' }, checkIn: bd, checkOut: next, rooms: [{ roomId, ...extra }] }).expect(201)).body;
    const paid = await mk(t1.id, { ratePerNight: '1134000' });
    const comp = await mk(t2.id, { ratePerNight: '0' });
    const hu = (await a.post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách nội bộ' }, checkIn: bd, checkOut: next, rooms: [{ roomId: t3.id }], houseUse: true, houseUseReason: 'Khách mời của giám đốc' }).expect(201)).body;
    for (const r of [paid, comp, hu]) await a.post(`/api/reservations/${r.id}/check-in`).expect(201);
    const na = (await a.post(`/api/properties/${L}/night-audit`).send({ markNoShows: true }).expect(201)).body;
    expect(na.summary).toMatchObject({ roomsOccupied: '2', compRooms: '1', paidOccupiedRooms: '1', houseUseRooms: '1', outOfOrderRooms: '0', adr: '1000000' });
  });
});
