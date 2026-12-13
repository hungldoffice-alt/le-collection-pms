import { decryptPii, encryptPii, idBlindIndex, isBlindIndex } from '@lc/db';
import { backfillGuestPii } from '../src/prisma/pii-backfill';
import { makeApp, window } from './helpers';

type GridRoom = { id: string; kind: string; nights: { state: string }[] };

/** Số giấy tờ của khách mã hoá trong CSDL (Nghị định 13/2023): ghi, đọc, tìm, chặn chữ thường, chuyển dữ liệu cũ. */
describe('Mã hoá số giấy tờ khách', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  beforeAll(async () => {
    ctx = await makeApp();
  });
  afterAll(async () => ctx.app.close());

  const rawGuest = async (id: string) =>
    (await ctx.prisma.$queryRawUnsafe<{ id_number: string | null; id_number_norm: string | null; id_verified_at: Date | null }[]>(`SELECT id_number, id_number_norm, id_verified_at FROM guests WHERE id = '${id}'`))[0];

  it('mã hoá / giải mã, chỉ mục mù ổn định theo số đã chuẩn hoá', () => {
    const a = encryptPii('079090001234');
    const b = encryptPii('079090001234');
    expect(a).toMatch(/^pii1:/);
    expect(a).not.toBe(b); // IV ngẫu nhiên
    expect(decryptPii(a)).toBe('079090001234');
    expect(encryptPii(a)).toBe(a); // không mã hoá hai lần
    expect(decryptPii('079090001234')).toBe('079090001234'); // dữ liệu cũ chưa mã hoá
    expect(idBlindIndex(' 079-090.001 234 ')).toBe(idBlindIndex('079090001234'));
    expect(idBlindIndex('b1234567')).toBe(idBlindIndex('B1234567'));
    expect(isBlindIndex(idBlindIndex('079090001234'))).toBe(true);
    expect(idBlindIndex('')).toBeNull();
    const broken = a.slice(0, -4) + (a.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect(() => decryptPii(broken)).toThrow();
  });

  it('đặt phòng có số CCCD: CSDL chỉ có bản mã + chỉ mục, API và Prisma trả số thật, tìm theo số vẫn ra', async () => {
    const id = `0790${Date.now().toString().slice(-8)}`;
    const w = window(2);
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    const room = (g.rooms as GridRoom[]).find((r) => r.nights.every((n) => n.state === 'FREE'))!;
    const r = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Mã Hoá', idType: 'CCCD', idNumber: id }, checkIn: w.checkIn, checkOut: w.checkOut, rooms: [{ roomId: room.id }] }).expect(201)).body;
    const raw = await rawGuest(r.guestId);
    expect(raw.id_number).toMatch(/^pii1:/);
    expect(raw.id_number).not.toContain(id);
    expect(raw.id_number_norm).toBe(idBlindIndex(id));
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: r.guestId } })).idNumber).toBe(id);
    // lồng trong include của bảng khác cũng đã giải mã
    const res = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: r.id }, include: { guest: true } });
    expect(res.guest.idNumber).toBe(id);
    // lọc bằng theo số: đổi sang chỉ mục mù
    expect((await ctx.prisma.guest.findFirst({ where: { idNumber: id } }))?.id).toBe(r.guestId);
    expect((await ctx.prisma.guest.findFirst({ where: { OR: [{ fullName: 'không có' }, { idNumber: id }] } }))?.id).toBe(r.guestId);
    // tìm trên danh sách khách theo số giấy tờ
    const list = (await ctx.http().get(`/api/guests?q=${id}`).expect(200)).body;
    expect(list.rows.map((x: { id: string }) => x.id)).toContain(r.guestId);
    // ghi lại cùng số: bản mã đổi nhưng dấu "đã xác minh" giữ nguyên
    const before = raw.id_verified_at;
    await ctx.prisma.guest.update({ where: { id: r.guestId }, data: { idNumber: id } });
    const again = await rawGuest(r.guestId);
    expect(again.id_number).not.toBe(raw.id_number);
    expect(again.id_verified_at?.getTime()).toBe(before?.getTime());
    // xoá số: xoá luôn chỉ mục
    await ctx.prisma.guest.update({ where: { id: r.guestId }, data: { idNumber: null } });
    expect(await rawGuest(r.guestId)).toMatchObject({ id_number: null, id_number_norm: null });
  });

  it('CSDL từ chối số giấy tờ chữ thường ghi bằng SQL thô', async () => {
    const g = await ctx.prisma.guest.create({ data: { fullName: 'Khách SQL thô' } });
    await expect(ctx.prisma.$executeRawUnsafe(`UPDATE guests SET id_number = '079000000999' WHERE id = '${g.id}'`)).rejects.toThrow(/guests_id_number_encrypted_chk/);
    await expect(ctx.prisma.$executeRawUnsafe(`UPDATE guests SET id_number = '${encryptPii('079000000999')}', id_number_norm = '079000000999' WHERE id = '${g.id}'`)).rejects.toThrow(/guests_id_number_norm_hmac_chk/);
  });

  it('dữ liệu cũ chữ thường: mã hoá lại khi khởi động, chạy lại không đổi gì, không đóng dấu xác minh lại', async () => {
    const g = await ctx.prisma.guest.create({ data: { fullName: 'Khách Dữ Liệu Cũ' } });
    const stamp = new Date('2026-01-02T03:04:05Z');
    // giả lập dòng có từ trước migration (ràng buộc NOT VALID không kiểm dòng cũ)
    await ctx.prisma.$transaction([
      ctx.prisma.$executeRawUnsafe('ALTER TABLE guests DROP CONSTRAINT guests_id_number_encrypted_chk'),
      ctx.prisma.$executeRawUnsafe('ALTER TABLE guests DROP CONSTRAINT guests_id_number_norm_hmac_chk'),
      ctx.prisma.$executeRawUnsafe(`UPDATE guests SET id_number = 'B 7654321', id_number_norm = 'B7654321' WHERE id = '${g.id}'`),
      ctx.prisma.$executeRawUnsafe(`UPDATE guests SET id_verified_at = '${stamp.toISOString()}' WHERE id = '${g.id}'`),
      ctx.prisma.$executeRawUnsafe(`ALTER TABLE guests ADD CONSTRAINT guests_id_number_encrypted_chk CHECK (id_number IS NULL OR id_number LIKE 'pii1:%') NOT VALID`),
      ctx.prisma.$executeRawUnsafe(`ALTER TABLE guests ADD CONSTRAINT guests_id_number_norm_hmac_chk CHECK (id_number_norm IS NULL OR id_number_norm ~ '^[0-9a-f]{64}$') NOT VALID`),
    ]);
    // trước khi chuyển: đọc vẫn ra số (giá trị chưa mã hoá trả nguyên)
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g.id } })).idNumber).toBe('B 7654321');
    const first = await backfillGuestPii(ctx.prisma, 2);
    expect(first.guests).toBeGreaterThanOrEqual(1);
    const raw = await rawGuest(g.id);
    expect(raw.id_number).toMatch(/^pii1:/);
    expect(raw.id_number_norm).toBe(idBlindIndex('B7654321'));
    expect(raw.id_verified_at?.toISOString()).toBe(stamp.toISOString());
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g.id } })).idNumber).toBe('B 7654321');
    expect(await backfillGuestPii(ctx.prisma)).toEqual({ guests: 0, occupants: 0, redemptions: 0 });
    // giờ đã kiểm được toàn bảng
    await ctx.prisma.$executeRawUnsafe('ALTER TABLE guests VALIDATE CONSTRAINT guests_id_number_encrypted_chk');
  });
});
