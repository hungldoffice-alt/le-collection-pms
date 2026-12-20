import { addDays } from '@lc/shared';
import { BookingService } from '../src/booking/booking.service';
import { AuditChainService } from '../src/security/audit-chain.service';
import { client, login, makeApp, window } from './helpers';

process.env.VIETQR_ACCOUNT_NO = process.env.VIETQR_ACCOUNT_NO || '0123456789';

/** Gia cố đợt 11 (Phase 37–39): hạn chờ chuyển khoản online, chặn vi phạm giới hạn bán, phiếu quà tặng, chuỗi băm nhật ký, kiểm toán độc lập */
describe('Gia cố đợt 11', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_JARDIN';
  const PW = 'MatKhau@123';
  let bd: string;
  let mg: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  let aud: ReturnType<typeof client>;

  beforeAll(async () => {
    ctx = await makeApp();
    const u = async (username: string, roles: { role: string; propertyId: string | null }[]) => (await ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201)).body as { id: string };
    await u('h11.mg', [{ role: 'MANAGER', propertyId: P }]);
    await u('h11.fo', [{ role: 'FRONT_OFFICE', propertyId: P }]);
    await u('h11.aud', [{ role: 'EXTERNAL_AUDITOR', propertyId: null }]);
    mg = client(ctx.app, await login(ctx.app, 'h11.mg', PW));
    fo = client(ctx.app, await login(ctx.app, 'h11.fo', PW));
    aud = client(ctx.app, await login(ctx.app, 'h11.aud', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRoom = async (ci: string, co: string, not: string[] = []) =>
    ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true, id: { notIn: not }, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(ci + 'T00:00:00Z'), lt: new Date(co + 'T00:00:00Z') } } } }, orderBy: { number: 'asc' }, include: { roomType: true } });

  it('P37: đặt online chờ chuyển khoản quá hạn thì tự huỷ, trả phòng; đã nhận tiền thì giữ', async () => {
    const L = 'LE_LODGE';
    const tnt = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: L, code: 'TNT' } })).id;
    const book = async (w: { checkIn: string; checkOut: string }) => {
      const h = (await ctx.anon().post('/api/booking/holds').send({ propertyId: L, roomTypeId: tnt, ...w }).expect(201)).body;
      const c = (await ctx.anon().post(`/api/booking/holds/${h.holdToken}/confirm`).send({ guest: { fullName: 'Khách Online', phone: '0901111222' }, consent: true }).expect(200)).body;
      expect(new Date(c.payBy).getTime() - Date.now()).toBeGreaterThan(14 * 60_000); // mặc định 15 phút (20/12/2026)
      return ctx.prisma.reservation.findFirstOrThrow({ where: { code: h.reservationCode }, include: { folios: true } });
    };
    const w = window(1);
    const unpaid = await book(w);
    const paid = await book(w);
    await ctx.http().post(`/api/folios/${paid.folios[0].id}/payments`).send({ method: 'CASH', amount: '100000' }).expect(201);
    const sweeper = ctx.app.get(BookingService);
    await sweeper.releaseExpiredBookingHolds(new Date(Date.now() + 10 * 60_000)); // chưa tới hạn (bộ dọn chạy cho mọi cơ sở: chỉ xét đặt phòng của test này)
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: unpaid.id } })).status).toBe('CONFIRMED');
    await sweeper.releaseExpiredBookingHolds(new Date(Date.now() + 21 * 60_000));
    const u = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: unpaid.id }, include: { rooms: { include: { nights: true } } } });
    expect(u).toMatchObject({ status: 'CANCELLED', cancelledBy: 'booking-engine', holdExpiresAt: null });
    expect(u.rooms.flatMap((r) => r.nights)).toHaveLength(0);
    expect(await ctx.prisma.paymentRequest.count({ where: { folioId: unpaid.folios[0].id, status: 'PENDING' } })).toBe(0);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: paid.id } })).status).toBe('CONFIRMED');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'reservation.hold_released', entityId: unpaid.id } })).toBe(1);
  });

  it('P37: vi phạm giới hạn bán bị chặn; quản lý vượt được khi nhập lý do, có nhật ký', async () => {
    const ci = addDays(bd, 60);
    const r = await freeRoom(ci, addDays(ci, 1));
    await mg.put(`/api/properties/${P}/restrictions`).send({ roomTypeIds: [r.roomTypeId], from: ci, to: ci, minStay: 2 }).expect(200);
    const body = { propertyId: P, guest: { fullName: 'Khách Giới Hạn' }, checkIn: ci, checkOut: addDays(ci, 1), rooms: [{ roomId: r.id }] };
    const blocked = await fo.post('/api/reservations').send(body).expect(409);
    expect(blocked.body.message).toMatch(/giới hạn bán/);
    await fo.post('/api/reservations').send({ ...body, restrictionOverrideReason: 'Khách quen GM đồng ý' }).expect(409); // lễ tân không có quyền vượt
    await mg.post('/api/reservations').send(body).expect(400); // quản lý: phải có lý do
    const ok = (await mg.post('/api/reservations').send({ ...body, restrictionOverrideReason: 'Khách quen GM đồng ý' }).expect(201)).body;
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'reservation.restriction_override', entityId: ok.id } });
    expect(log.sensitive).toBe(true);
    // đặt đủ 2 đêm thì không vướng
    const r2 = await freeRoom(ci, addDays(ci, 2), [r.id]);
    if (r2.roomTypeId === r.roomTypeId) await fo.post('/api/reservations').send({ ...body, checkOut: addDays(ci, 2), rooms: [{ roomId: r2.id }] }).expect(201);
  });

  it('P38: hai lần dùng cùng phiếu đồng thời không tiêu quá số dư; báo cáo nợ phiếu khớp; CSDL chặn số dư âm', async () => {
    const v = (await ctx.http().post(`/api/properties/${P}/gift-vouchers`).send({ faceValue: '500000', payments: [{ method: 'CASH', amount: '500000' }] }).expect(201)).body;
    const folios: string[] = [];
    for (const k of [70, 72]) {
      const r = await freeRoom(addDays(bd, k), addDays(bd, k + 1));
      const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: `Khách phiếu ${k}` }, checkIn: addDays(bd, k), checkOut: addDays(bd, k + 1), rooms: [{ roomId: r.id }] }).expect(201)).body;
      folios.push((await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: res.id } })).id);
    }
    const rs = await Promise.all(folios.map((f) => ctx.http().post(`/api/folios/${f}/payments`).send({ method: 'GIFT_VOUCHER', amount: '300000', voucherCode: v.code })));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    const after = await ctx.prisma.giftVoucher.findUniqueOrThrow({ where: { id: v.id } });
    expect(after.balance).toBe(200_000n);
    await expect(ctx.prisma.giftVoucher.update({ where: { id: v.id }, data: { balance: -1n } })).rejects.toThrow(/gift_vouchers_balance_chk/);
    const rep = (await ctx.http().get('/api/reports/voucher-liability').expect(200)).body;
    const row = rep.rows.find((x: { code: string }) => x.code === v.code);
    expect(row).toMatchObject({ face: '500000', used: '300000', balance: '200000', state: 'Còn hạn' });
    expect(rep.subtitle).toMatch(/Sổ cái TK 3387/);
    await fo.get('/api/reports/voucher-liability').expect(403);
  });

  it('P39: chuỗi băm niêm phong nhật ký, phát hiện sửa; không sửa / xoá được dòng nhật ký', async () => {
    const chain = ctx.app.get(AuditChainService);
    const s = await chain.seal(50); // nhiều lượt nhỏ vẫn nối đúng
    expect(s.sealed).toBeGreaterThan(0);
    let st = (await mg.get('/api/security/audit-chain').expect(200)).body;
    expect(st).toMatchObject({ ok: true, unsealed: 0 });
    expect(st.headHash).toMatch(/^[0-9a-f]{64}$/);
    const row = await ctx.prisma.auditLog.findFirstOrThrow({ where: { chainSeq: 3n } });
    await expect(ctx.prisma.auditLog.update({ where: { id: row.id }, data: { actor: 'ke-gian' } })).rejects.toThrow(/AUDIT_SEALED/);
    await expect(ctx.prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/AUDIT_IMMUTABLE/);
    // người có quyền quản trị CSDL tắt trigger để sửa: verify phát hiện
    await ctx.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`);
      await tx.$executeRawUnsafe(`UPDATE audit_logs SET actor = 'ke-gian' WHERE id = ${row.id}`);
    });
    st = await chain.verify();
    expect(st).toMatchObject({ ok: false, badSeq: 3, reason: 'nội dung đã bị sửa' });
    await ctx.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`);
      await tx.$executeRawUnsafe(`UPDATE audit_logs SET actor = ${row.actor === null ? 'NULL' : `'${row.actor}'`} WHERE id = ${row.id}`);
    });
    expect((await chain.verify()).ok).toBe(true);
    // dòng mới chưa niêm phong: chỉ được gán số chuỗi, không sửa nội dung
    const fresh = await ctx.prisma.auditLog.create({ data: { action: 'test.h11', entity: 'report' } });
    await expect(ctx.prisma.auditLog.update({ where: { id: fresh.id }, data: { action: 'test.sua' } })).rejects.toThrow(/AUDIT_IMMUTABLE/);
    await chain.seal();
    expect((await ctx.prisma.auditLog.findUniqueOrThrow({ where: { id: fresh.id } })).entryHash).toMatch(/^[0-9a-f]{64}$/);
    await fo.get('/api/security/audit-chain').expect(403);
  });

  it('P39: kiểm toán độc lập chỉ đọc sổ sách, không ghi, không xem hồ sơ khách', async () => {
    await aud.get('/api/reports/tax-summary').query({ propertyId: P }).expect(200);
    await aud.get('/api/accounting/accounts').expect(200);
    await aud.get('/api/security/audit-chain').expect(200);
    const logs = (await aud.get('/api/audit-logs').expect(200)).body;
    expect(logs.rows.every((r: { entity: string }) => r.entity !== 'guest' && r.entity !== 'user' && r.entity !== 'employee')).toBe(true);
    const f = await ctx.prisma.folio.findFirstOrThrow({ where: { propertyId: P, reservationId: { not: null } } });
    await aud.get(`/api/folios/${f.id}`).expect(200);
    await aud.post(`/api/folios/${f.id}/payments`).send({ method: 'CASH', amount: '1000' }).expect(403);
    await aud.get('/api/guests').query({ propertyId: P }).expect(403);
    await aud.get(`/api/properties/${P}/residence`).expect(403);
    await aud.get('/api/payroll/runs').expect(403);
    await aud.post('/api/reservations').send({ propertyId: P }).expect(403);
    await aud.get('/api/auth/me').expect(200);
    await aud.post('/api/auth/me/release').send({ id: '2026-12-12-2' }).expect(200);
    expect((await aud.get('/api/auth/me/release').expect(200)).body).toEqual({ lastSeen: '2026-12-12-2' });
    await aud.post('/api/auth/me/release').send({ id: '2026-12-12-1' }).expect(200); // không lùi
    expect((await aud.get('/api/auth/me/release').expect(200)).body).toEqual({ lastSeen: '2026-12-12-2' });
    // so theo số thứ tự, không so chữ: '-33' mới hơn '-7'
    await aud.post('/api/auth/me/release').send({ id: '2026-12-12-33' }).expect(200);
    expect((await aud.get('/api/auth/me/release').expect(200)).body).toEqual({ lastSeen: '2026-12-12-33' });
    await aud.post('/api/auth/me/release').send({ id: '2026-12-12-7' }).expect(200);
    expect((await aud.get('/api/auth/me/release').expect(200)).body).toEqual({ lastSeen: '2026-12-12-33' });
  });
});
