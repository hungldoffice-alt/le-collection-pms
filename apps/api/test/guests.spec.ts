import { client, login, makeApp, window } from './helpers';

type GridRoom = { id: string; kind: string; nights: { state: string }[] };

/** Hồ sơ khách (CRM): tra cứu, VIP, blacklist, tìm và gộp hồ sơ trùng. */
describe('Hồ sơ khách và gộp trùng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  beforeAll(async () => {
    ctx = await makeApp();
  });
  afterAll(async () => ctx.app.close());

  const book = async (guest: Record<string, string>, extra: Record<string, unknown> = {}) => {
    const w = window(1);
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    const room = (g.rooms as GridRoom[]).find((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE'))!;
    return (await ctx.http().post('/api/reservations').send({ propertyId: P, guest, checkIn: w.checkIn, checkOut: w.checkOut, rooms: [{ roomId: room.id }], ...extra }).expect(201)).body as { id: string; code: string; guestId: string };
  };

  it('tìm tên không dấu: "dang thi huong" ra "Đặng Thị Hương" ở danh sách khách và đặt phòng', async () => {
    const tag = Date.now().toString().slice(-6);
    const r = await book({ fullName: `Đặng Thị Hương ${tag}` });
    const g = (await ctx.http().get(`/api/guests?q=${encodeURIComponent(`dang thi huong ${tag}`)}`).expect(200)).body;
    expect(g.rows.map((x: { id: string }) => x.id)).toContain(r.guestId);
    const l = (await ctx.http().get(`/api/properties/${P}/reservations?q=${encodeURIComponent(`DANG THI HUONG ${tag}`)}`).expect(200)).body;
    expect(l.rows.map((x: { id: string }) => x.id)).toEqual([r.id]);
    // ký tự đặc biệt của LIKE không làm khớp tất cả
    const none = (await ctx.http().get(`/api/guests?q=${encodeURIComponent('%_%')}`).expect(200)).body;
    expect(none.rows.length).toBe(0);
  });

  it('sort=recent: khách nhận phòng gần đây nhất đứng đầu, khách chưa ở xếp sau; size chia trang', async () => {
    const tag = `Gần${Date.now().toString().slice(-6)}`;
    const a = await book({ fullName: `${tag} Chưa Ở` });
    const b = await book({ fullName: `${tag} Đã Ở` });
    const c = await book({ fullName: `${tag} Mới Tạo` });
    await ctx.prisma.reservation.update({ where: { id: b.id }, data: { status: 'CHECKED_OUT' } });
    const q = encodeURIComponent(tag);
    const byNew = (await ctx.http().get(`/api/guests?q=${q}`).expect(200)).body;
    expect(byNew.rows.map((x: { id: string }) => x.id)).toEqual([c.guestId, b.guestId, a.guestId]);
    const recent = (await ctx.http().get(`/api/guests?q=${q}&sort=recent`).expect(200)).body;
    expect(recent.total).toBe(3);
    expect(recent.rows.map((x: { id: string }) => x.id)).toEqual([b.guestId, c.guestId, a.guestId]);
    await ctx.http().get(`/api/guests?q=${q}&sort=name`).expect(400);
    await ctx.http().get(`/api/guests?q=${q}&size=5`).expect(400);
    const p2 = (await ctx.http().get(`/api/guests?sort=recent&size=10&page=2`).expect(200)).body;
    expect(p2.rows.length).toBeLessThanOrEqual(10);
  });

  it('phát hiện trùng theo số điện thoại, gộp chuyển đặt phòng và giữ thông tin', async () => {
    const phone = `09${Date.now().toString().slice(-8)}`;
    const a = await book({ fullName: 'Phạm Minh Châu', phone, email: `chau${phone}@example.com` });
    // Phase 112: cùng số và gần như cùng họ tên thì tự dùng lại hồ sơ; người khác dùng chung số (người nhà đặt hộ) thì tạo hồ sơ riêng, báo nghi trùng
    const same = await book({ fullName: 'Pham Minh Chau', phone: `+84 ${phone.slice(1)}` });
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: same.id } })).guestId).toBe((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: a.id } })).guestId);
    await ctx.http().post(`/api/reservations/${same.id}/cancel`).send({ reason: 'dọn dữ liệu thử' }).expect(201);
    const b = await book({ fullName: 'Phạm Thu Trang', phone: `+84 ${phone.slice(1)}`, nationality: 'VN' });
    const ra = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: a.id } });
    const rb = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: b.id } });

    const detail = (await ctx.http().get(`/api/guests/${ra.guestId}`).expect(200)).body;
    expect(detail.duplicates.find((d: { id: string }) => d.id === rb.guestId)?.reasons).toContain('PHONE');
    const groups = (await ctx.http().get('/api/guests/duplicates').expect(200)).body as { guests: { id: string }[] }[];
    expect(groups.some((gr) => gr.guests.some((x) => x.id === ra.guestId) && gr.guests.some((x) => x.id === rb.guestId))).toBe(true);

    await ctx.http().patch(`/api/guests/${rb.guestId}`).send({ blacklisted: true }).expect(400);
    await ctx.http().patch(`/api/guests/${rb.guestId}`).send({ vip: 'VIP2', tags: ['Trăng mật', 'Trăng mật'], preferences: 'Tầng cao, gối mềm' }).expect(200);
    await ctx.http().patch(`/api/guests/${ra.guestId}`).send({ vip: 'VIP1', notes: 'Khách quen' }).expect(200);

    const m = (await ctx.http().post(`/api/guests/${ra.guestId}/merge`).send({ fromIds: [rb.guestId] }).expect(201)).body;
    expect(m).toMatchObject({ merged: 1, reservationsMoved: 1 });
    const kept = (await ctx.http().get(`/api/guests/${ra.guestId}`).expect(200)).body;
    expect(kept).toMatchObject({ vip: 'VIP2', tags: ['Trăng mật'], preferences: 'Tầng cao, gối mềm', nationality: 'VN', notes: 'Khách quen' });
    expect(kept.reservations.map((r: { code: string }) => r.code).sort()).toEqual([a.code, same.code, b.code].sort());
    expect(kept.mergedFrom.map((x: { id: string }) => x.id)).toEqual([rb.guestId]);
    expect(kept.duplicates).toEqual([]);

    const gone = await ctx.prisma.guest.findUniqueOrThrow({ where: { id: rb.guestId } });
    expect(gone.mergedIntoId).toBe(ra.guestId);
    const list = (await ctx.http().get(`/api/guests?q=${phone.slice(-6)}`).expect(200)).body;
    expect(list.rows.map((x: { id: string }) => x.id)).toEqual([ra.guestId]);
    expect(list.rows[0].phone).toMatch(/•/);
    // gộp lại lần nữa: báo đã gộp
    await ctx.http().post(`/api/guests/${ra.guestId}/merge`).send({ fromIds: [rb.guestId] }).expect(409);

    // đặt phòng mới bằng hồ sơ đã gộp: tự dùng hồ sơ giữ lại; overview hiện VIP và sở thích
    const c = await book({ fullName: 'bỏ qua' }, { guestId: rb.guestId });
    const ov = (await ctx.http().get(`/api/reservations/${c.id}/overview`).expect(200)).body;
    expect(ov.guest).toMatchObject({ id: ra.guestId, fullName: 'Phạm Minh Châu', vip: 'VIP2', preferences: 'Tầng cao, gối mềm', blacklisted: false });

    await ctx.http().patch(`/api/guests/${ra.guestId}`).send({ blacklisted: true, blacklistReason: 'Gây mất trật tự' }).expect(200);
    expect((await ctx.http().get(`/api/guests?blacklisted=true`).expect(200)).body.rows.some((x: { id: string }) => x.id === ra.guestId)).toBe(true);
    for (const r of [a, b, c]) await ctx.http().post(`/api/reservations/${r.id}/cancel`).send({ reason: 'dọn dữ liệu thử' }).expect(201);
  });

  it('số CCCD: lễ tân chỉ thấy 4 số cuối, quản lý (FO.GUEST.PII) bấm xem đủ có lý do và ghi nhật ký; không ghi đè bằng số đã che', async () => {
    const id = `0790${Date.now().toString().slice(-8)}`;
    const r = await book({ fullName: 'Lý Thu Hà', nationality: 'VN' });
    await ctx.http().patch(`/api/guests/${r.guestId}`).send({ idType: 'CCCD', idNumber: id }).expect(200);
    const uname = `pii.fo${Date.now().toString().slice(-6)}`;
    await ctx.http().post('/api/users').send({ username: uname, fullName: 'Lễ tân', password: 'MatKhau@123', roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    const fo = client(ctx.app, await login(ctx.app, uname, 'MatKhau@123'));
    const masked = (await fo.get(`/api/guests/${r.guestId}`).expect(200)).body;
    expect(masked.idNumber).toBe('•'.repeat(8) + id.slice(-4));
    expect(masked.idMasked).toBe(true);
    await fo.patch(`/api/guests/${r.guestId}`).send({ idNumber: masked.idNumber }).expect(400);
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: r.guestId } })).idNumber).toBe(id);
    // Phase 62: mở hồ sơ luôn che, kể cả quản lý; xem đầy đủ phải bấm riêng có lý do, ghi nhật ký guest.pii_access
    const detail = (await ctx.http().get(`/api/guests/${r.guestId}`).expect(200)).body;
    expect(detail).toMatchObject({ idMasked: true, canRevealPii: true });
    expect(detail.idNumber).not.toBe(id);
    await fo.post(`/api/guests/${r.guestId}/pii`).send({ reason: 'Đối chiếu giấy tờ' }).expect(403);
    await ctx.http().post(`/api/guests/${r.guestId}/pii`).send({}).expect(400);
    const full = (await ctx.http().post(`/api/guests/${r.guestId}/pii`).send({ reason: 'Đối chiếu khai báo lưu trú' }).expect(200)).body;
    expect(full).toMatchObject({ idNumber: id, idType: 'CCCD' });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'guest.pii_access', entityId: r.guestId, actor: 'admin', sensitive: true } })).toBe(1);
  });

  it('quét giấy tờ khi đặt phòng: lưu số giấy tờ vào hồ sơ mới, lần sau cùng số thì dùng lại hồ sơ cũ', async () => {
    const id = `0791${Date.now().toString().slice(-8)}`;
    const a = await book({ fullName: 'Trịnh Văn Nam', nationality: 'vn', idType: 'CCCD', idNumber: id, dateOfBirth: '1990-05-17', gender: 'MALE' } as never);
    const g = await ctx.prisma.guest.findUniqueOrThrow({ where: { id: a.guestId } });
    expect(g).toMatchObject({ idType: 'CCCD', idNumber: id, gender: 'MALE', nationality: 'VN' });
    expect(g.dateOfBirth?.toISOString().slice(0, 10)).toBe('1990-05-17');
    // lần sau quét lại cùng CCCD, gõ tên không dấu: không sinh hồ sơ trùng, điền thêm số điện thoại còn trống
    const b = await book({ fullName: 'Trinh Van Nam', phone: '0909000111', idType: 'CCCD', idNumber: id } as never);
    expect(b.guestId).toBe(a.guestId);
    const g2 = await ctx.prisma.guest.findUniqueOrThrow({ where: { id: a.guestId } });
    expect(g2).toMatchObject({ fullName: 'Trịnh Văn Nam', phone: '0909000111' });
    // CCCD sai độ dài
    const w = window(1);
    const grid = (await ctx.http().get(`/api/properties/${P}/grid?from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    const room = (grid.rooms as GridRoom[]).find((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE'))!;
    const bad = await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Sai số', idType: 'CCCD', idNumber: '12345' }, checkIn: w.checkIn, checkOut: w.checkOut, rooms: [{ roomId: room.id }] }).expect(400);
    expect(bad.body.message).toMatch(/12 chữ số/);
  });

  it('số giấy tờ quét khác hồ sơ đã chọn thì báo lỗi, không ghép nhầm khách', async () => {
    const other = await book({ fullName: 'Đỗ Minh Khoa', idType: 'PASSPORT', idNumber: `P${Date.now().toString().slice(-8)}` } as never);
    const w = window(1);
    const grid = (await ctx.http().get(`/api/properties/${P}/grid?from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    const room = (grid.rooms as GridRoom[]).find((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE'))!;
    const r = await ctx.http().post('/api/reservations').send({ propertyId: P, guestId: other.guestId, guest: { fullName: 'Đỗ Minh Khoa', idType: 'PASSPORT', idNumber: 'X1234567' }, checkIn: w.checkIn, checkOut: w.checkOut, rooms: [{ roomId: room.id }] }).expect(409);
    expect(r.body.message).toMatch(/khác số trên hồ sơ/);
  });
});
