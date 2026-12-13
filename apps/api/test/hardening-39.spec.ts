import { randomUUID } from 'node:crypto';
import { PNG } from 'pngjs';
import { addDays, fiscalYearOf, fromDbDate, statutoryDue, toDbDate } from '@lc/shared';
import { AuditService } from '../src/common/audit.service';
import { LedgerService } from '../src/accounting/ledger.service';
import { TaxProvisionService } from '../src/finance/tax-provision';
import { LockHealthService } from '../src/smart-lock/lock-health';
import { StatutoryService } from '../src/statutory/statutory.service';
import { voucherNightTx } from '../src/vouchers/breakage';
import { checkVoucherTx } from '../src/vouchers/redeem';
import { client, login, makeApp, window } from './helpers';

const G = 'LE_GARDEN';
const L = 'LE_LODGE';
const J = 'LE_JARDIN';
const PW = 'MatKhau@123';
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
function png(w: number, h: number, seed = 0) {
  const p = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) p.data.set([(i + seed) % 256, (i * 7) % 256, 90, 255], i * 4);
  return PNG.sync.write(p);
}

/** Gia cố đợt 39 (Phase 149–152): đồ thất lạc có chuỗi giao nhận, phiếu quà tặng hết hạn, pin / kết nối khoá cửa, dự phòng thuế */
describe('Gia cố đợt 39', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h39.fog', 'FRONT_OFFICE', G);
    await u('h39.hkg', 'HOUSEKEEPING', G);
    await u('h39.mgg', 'MANAGER', G);
    await u('h39.hkl', 'HOUSEKEEPING', L);
    await u('h39.fol', 'FRONT_OFFICE', L);
    await u('h39.ac', 'ACCOUNTANT', null);
    await u('h39.foj', 'FRONT_OFFICE', J);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('P149: đồ giá trị cao: tự tra khách trả phòng gần nhất, ảnh trước khi niêm phong, két cần quyền riêng, trả khách đối chiếu giấy tờ, chuỗi giao nhận không sửa được', async () => {
    const fo = await as('h39.fog');
    const mg = await as('h39.mgg');
    const hk = await as('h39.hkg');
    const room = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: G, isActive: true }, orderBy: { number: 'desc' } });
    const w = window(1);
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: G, guest: { fullName: 'Khách H39 để quên' }, checkIn: w.checkIn, checkOut: w.checkOut, channel: 'DIRECT', rooms: [{ roomId: room.id, ratePerNight: '1000000' }] }).expect(201)).body;
    await ctx.prisma.reservation.update({ where: { id: res.id }, data: { status: 'CHECKED_OUT', checkedOutAt: new Date(Date.now() - 3600_000) } });

    const it1 = (await fo.post('/api/lost-items').send({ propertyId: G, location: 'Két phòng', roomNumber: room.number, description: 'Nhẫn vàng trắng đính đá', category: 'JEWELRY' }).expect(201)).body;
    expect(it1).toMatchObject({ highValue: true, status: 'HELD', reservationId: res.id, matchKind: 'LAST_CHECKOUT' });
    // buồng phòng (không có HK.LOSTFOUND.SAFE) không niêm phong; người có quyền két cũng phải có ảnh lúc tìm thấy trước
    await hk.post(`/api/lost-items/${it1.id}/seal`).send({ sealNo: 'NP-0001', storedAt: 'Két lễ tân' }).expect(403);
    expect((await mg.post(`/api/lost-items/${it1.id}/seal`).send({ sealNo: 'NP-0001', storedAt: 'Két lễ tân' }).expect(409)).body.code).toBe('LOST_PHOTO_REQUIRED');
    await hk.post(`/api/lost-items/${it1.id}/photos?stage=SEALED`).attach('file', png(40, 30), 'seal.png').expect(403);
    const ph = (await hk.post(`/api/lost-items/${it1.id}/photos?stage=FOUND`).attach('file', png(40, 30), 'found.png').expect(201)).body;
    await fo.post(`/api/lost-items/${it1.id}/seal`).send({ sealNo: 'np-0001', storedAt: 'Két lễ tân' }).expect(201);
    await fo.post(`/api/lost-items/${it1.id}/seal`).send({ sealNo: 'NP-0002', storedAt: 'Két lễ tân' }).expect(409);
    const sealed = (await hk.get(`/api/lost-items/${it1.id}`).expect(200)).body;
    expect(sealed).toMatchObject({ status: 'SEALED_IN_SAFE', sealNo: 'NP-0001' });

    // ảnh niêm phong: mở qua sổ đồ thất lạc (ghi nhật ký), không mở được ở kho ảnh chung
    const img = await fo.get(`/api/lost-items/${it1.id}/photos/${ph.mediaId}`).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on('data', (d: Buffer) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect(img.headers['content-type']).toMatch(/^image\//);
    expect(img.headers['cache-control']).toContain('no-store');
    const media = await ctx.prisma.mediaAsset.findUniqueOrThrow({ where: { id: ph.mediaId } });
    expect(media.category).toBe('LOST_FOUND');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'lost_item.photo_view', entityId: it1.id } })).toBe(1);

    // trả khách: thiếu giấy tờ / ảnh biên bản thì chặn; ghi cả số giấy tờ bị chặn (chỉ 4 ký tự cuối)
    await mg.post(`/api/lost-items/${it1.id}/unseal`).send({ reason: 'ngắn' }).expect(400);
    const rel = { outcome: 'RETURNED', recipientName: 'Khách H39 để quên', note: 'Khách quay lại nhận, đã đối chiếu mô tả' };
    expect((await mg.post(`/api/lost-items/${it1.id}/release`).send(rel).expect(400)).body.code).toBe('LOST_RELEASE_INCOMPLETE');
    await mg.post(`/api/lost-items/${it1.id}/release`).send({ ...rel, idType: 'CCCD', idLast4: '079201001234' }).expect(400);
    expect((await mg.post(`/api/lost-items/${it1.id}/release`).send({ ...rel, idType: 'CCCD', idLast4: '1234' }).expect(400)).body.message).toMatch(/biên bản/);
    await mg.post(`/api/lost-items/${it1.id}/photos?stage=RELEASE`).attach('file', png(40, 30, 5), 'release.png').expect(201);
    await hk.post(`/api/lost-items/${it1.id}/release`).send({ ...rel, idType: 'CCCD', idLast4: '1234' }).expect(403);
    const done = (await mg.post(`/api/lost-items/${it1.id}/release`).send({ ...rel, idType: 'CCCD', idLast4: '1234' }).expect(201)).body;
    expect(done).toMatchObject({ status: 'RETURNED', recipientIdType: 'CCCD', recipientIdLast4: '1234', returnedTo: 'Khách H39 để quên' });
    await mg.post(`/api/lost-items/${it1.id}/note`).send({ note: 'ghi thêm sau khi đóng' }).expect(409);

    const view = (await fo.get(`/api/lost-items/${it1.id}`).expect(200)).body;
    expect(view.events.map((e: { kind: string }) => e.kind)).toEqual(['FOUND', 'PHOTO', 'SEALED', 'PHOTO', 'RELEASED']);
    expect(view.match).toMatchObject({ code: res.code, kind: 'LAST_CHECKOUT' });
    const ev = await ctx.prisma.lostItemEvent.findFirstOrThrow({ where: { itemId: it1.id } });
    await expect(ctx.prisma.lostItemEvent.update({ where: { id: ev.id }, data: { note: 'sửa' } })).rejects.toThrow(/APPEND_ONLY/);
    await expect(ctx.prisma.lostItem.update({ where: { id: it1.id }, data: { status: 'HELD' } })).rejects.toThrow(/LOST_ITEM_LOCKED/);

    // đồ thường: chưa đủ ngày giữ thì không thanh lý; lễ tân không thanh lý; cách đóng cũ vẫn chạy
    const it2 = (await fo.post('/api/lost-items').send({ propertyId: G, location: 'Hồ bơi', description: 'Kính bơi xanh', category: 'OTHER', estimatedValue: '150000' }).expect(201)).body;
    expect(it2.highValue).toBe(false);
    await fo.post(`/api/lost-items/${it2.id}/dispose`).send({ method: 'DONATED', note: 'Quá hạn giữ, chuyển từ thiện' }).expect(403);
    expect((await mg.post(`/api/lost-items/${it2.id}/dispose`).send({ method: 'DONATED', note: 'Quá hạn giữ, chuyển từ thiện' }).expect(400)).body.message).toMatch(/Mới giữ/);
    // giờ tìm thấy không sửa được (ghi sổ bù đồ nhặt từ trước thì khai giờ tìm thấy lúc ghi)
    await expect(ctx.prisma.$executeRaw`UPDATE lost_items SET found_at = now() - interval '120 days' WHERE id = ${it2.id}::uuid`).rejects.toThrow(/LOST_ITEM_LOCKED/);
    const old = (await fo.post('/api/lost-items').send({ propertyId: G, location: 'Hồ bơi', description: 'Kính bơi đỏ', foundAt: new Date(Date.now() - 120 * 86400_000).toISOString() }).expect(201)).body;
    expect((await mg.post(`/api/lost-items/${old.id}/dispose`).send({ method: 'DONATED', note: 'Quá hạn giữ, chuyển từ thiện' }).expect(201)).body).toMatchObject({ status: 'DISPOSED', disposalMethod: 'DONATED' });
    const it3 = (await fo.post('/api/lost-items').send({ propertyId: G, location: 'Sảnh', description: 'Ô đen gấp' }).expect(201)).body;
    expect((await fo.post(`/api/lost-items/${it3.id}/close`).send({ status: 'RETURNED', returnedTo: 'Anh C', note: 'khách nhận tại quầy' }).expect(201)).body.status).toBe('RETURNED');

    // tìm đồ còn giữ qua các cơ sở được xem
    await fo.post('/api/lost-items').send({ propertyId: G, location: 'Nhà hàng', description: 'Sạc dự phòng Anker trắng', category: 'ELECTRONICS' }).expect(201);
    const found = (await fo.get('/api/lost-items/search?q=anker').expect(200)).body;
    expect(found).toHaveLength(1);
    expect((await (await as('h39.foj')).get('/api/lost-items/search?q=anker').expect(200)).body).toHaveLength(0);
  });

  it('P150: phiếu gói dịch vụ, cơ sở áp dụng; hết hạn Night Audit ghi Nợ 3387 / Có 711; khôi phục đảo bút toán (FIN.VOUCHER)', async () => {
    const a = ctx.http();
    await a.post(`/api/properties/${G}/gift-vouchers`).send({ faceValue: '800000', kind: 'SERVICE_PACKAGE', payments: [{ method: 'CASH', amount: '800000' }] }).expect(400);
    const pkg = (await a.post(`/api/properties/${G}/gift-vouchers`).send({ faceValue: '800000', kind: 'SERVICE_PACKAGE', serviceName: 'Massage đá nóng 90 phút', payments: [{ method: 'CASH', amount: '800000' }] }).expect(201)).body;
    expect(pkg).toMatchObject({ kind: 'SERVICE_PACKAGE', serviceName: 'Massage đá nóng 90 phút' });
    const v = (await a.post(`/api/properties/${G}/gift-vouchers`).send({ faceValue: '500000', participatingPropertyIds: [G], payments: [{ method: 'CARD', amount: '500000' }] }).expect(201)).body;
    expect(v.participatingPropertyIds).toEqual([G]);
    const bdG = await bdOf(G);
    const bdJ = await bdOf(J);
    const check = (pid: string, amount: bigint, code: string, bd: string) => ctx.prisma.$transaction((tx) => checkVoucherTx(tx, { amount, voucherCode: code, businessDate: new Date(`${bd}T00:00:00Z`), propertyId: pid }));
    await expect(check(J, 100_000n, v.code, bdJ)).rejects.toMatchObject({ response: { code: 'VOUCHER_NOT_PARTICIPATING' } });
    await expect(check(G, 100_000n, pkg.code, bdG)).rejects.toMatchObject({ response: { code: 'VOUCHER_SINGLE_USE' } });
    expect(await check(G, 800_000n, pkg.code, bdG)).toBe(pkg.id);

    // hết hạn: Night Audit ngày kinh doanh sau ngày hết hạn ghi nhận số dư vào thu nhập
    await ctx.prisma.giftVoucher.update({ where: { id: v.id }, data: { expiresOn: new Date(`${addDays(bdG, -1)}T00:00:00Z`) } });
    const ledger = ctx.app.get(LedgerService);
    const audit = ctx.app.get(AuditService);
    const r = await ctx.prisma.$transaction((tx) => voucherNightTx(ledger, audit, tx, { propertyId: G, businessDate: bdG, nightAuditId: randomUUID() }));
    expect(r).toMatchObject({ expired: 1, breakage: 500000n });
    const exp = await ctx.prisma.giftVoucher.findUniqueOrThrow({ where: { id: v.id } });
    expect(exp).toMatchObject({ status: 'EXPIRED', balance: 0n, breakageAmount: 500000n });
    const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { id: exp.breakageEntryId! }, include: { lines: true } });
    expect(gl.source).toBe('VOUCHER_BREAKAGE');
    expect(gl.lines.map((l) => [l.accountCode, l.debit, l.credit]).sort()).toEqual([['3387', 500000n, 0n], ['711', 0n, 500000n]]);
    // chạy lại không ghi trùng
    expect((await ctx.prisma.$transaction((tx) => voucherNightTx(ledger, audit, tx, { propertyId: G, businessDate: bdG, nightAuditId: randomUUID() }))).expired).toBe(0);
    await expect(check(G, 100_000n, v.code, bdG)).rejects.toMatchObject({ response: { code: 'VOUCHER_EXPIRED' } });
    // đảo thẳng chứng từ ở sổ cái bị chặn
    await a.post(`/api/accounting/entries/${gl.id}/reverse`).send({ postingDate: bdG, reason: 'đảo thử chứng từ' }).expect(409);

    const ac = await as('h39.ac');
    const fo = await as('h39.fog');
    const rep = (await ac.get(`/api/properties/${G}/gift-vouchers/breakage`).expect(200)).body;
    expect(rep.expired).toEqual([expect.objectContaining({ code: v.code, breakage: '500000' })]);
    expect(rep.account).toBe('711');
    await fo.get(`/api/properties/${G}/gift-vouchers/breakage`).expect(403);
    await fo.post(`/api/properties/${G}/gift-vouchers/${v.id}/reinstate`).send({ expiresOn: addDays(bdG, 30), reason: 'Khách xin gia hạn, quản lý đồng ý' }).expect(403);
    await ac.post(`/api/properties/${G}/gift-vouchers/${v.id}/reinstate`).send({ expiresOn: bdG, reason: 'Khách xin gia hạn, quản lý đồng ý' }).expect(400);
    const back = (await ac.post(`/api/properties/${G}/gift-vouchers/${v.id}/reinstate`).send({ expiresOn: addDays(bdG, 30), reason: 'Khách xin gia hạn, quản lý đồng ý' }).expect(201)).body;
    expect(back).toMatchObject({ status: 'ACTIVE', balance: '500000', breakageAmount: '0' });
    expect(await ctx.prisma.glEntry.count({ where: { reversalOfId: gl.id } })).toBe(1);
    expect(await check(G, 100_000n, v.code, bdG)).toBe(v.id);
    const sum = (await ac.get(`/api/properties/${G}/gift-vouchers`).expect(200)).body.summary;
    expect(sum.expiredCount).toBe(0);
  });

  it('P151: pin yếu mở phiếu kỹ thuật ưu tiên cao; mất kết nối sát giờ khách đến nâng ưu tiên, phòng không được tự xếp tới khi kỹ thuật xử lý xong', async () => {
    const hk = await as('h39.hkl');
    const fo = await as('h39.fol');
    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: L, isActive: true }, orderBy: { number: 'asc' } });
    expect(rooms.length).toBeGreaterThanOrEqual(2);
    await fo.put(`/api/properties/${L}/locks/${rooms[0].id}`).send({ deviceId: 'LK-H39-1' }).expect(403);
    await hk.put(`/api/properties/${L}/locks/${rooms[0].id}`).send({ deviceId: 'LK-H39-1', vendor: 'Hune' }).expect(200);
    await hk.put(`/api/properties/${L}/locks/${rooms[1].id}`).send({ deviceId: 'LK-H39-2' }).expect(200);
    expect((await hk.put(`/api/properties/${L}/locks/${rooms[1].id}`).send({ deviceId: 'LK-H39-1' }).expect(409)).body.code).toBe('LOCK_DEVICE_TAKEN');

    // pin 15%: lỗi pin yếu + phiếu kỹ thuật ưu tiên cao
    const r1 = (await hk.post(`/api/properties/${L}/locks/readings`).send({ roomNumber: rooms[0].number, batteryPct: 15 }).expect(200)).body;
    expect(r1).toMatchObject({ saved: 1, opened: 1 });
    const f1 = await ctx.prisma.roomLockFault.findFirstOrThrow({ where: { roomId: rooms[0].id, clearedAt: null } });
    expect(f1).toMatchObject({ kind: 'LOW_BATTERY', priority: 'HIGH' });
    expect(await ctx.prisma.workOrder.findUniqueOrThrow({ where: { id: f1.workOrderId! } })).toMatchObject({ kind: 'CORRECTIVE', priority: 'HIGH', status: 'OPEN' });
    // tín hiệu cũ hơn không làm lùi trạng thái; đóng khi pin vẫn yếu bị chặn
    await hk.post(`/api/properties/${L}/locks/readings`).send({ roomNumber: rooms[0].number, batteryPct: 90, at: new Date(Date.now() - 3600_000).toISOString() }).expect(200);
    expect((await hk.post(`/api/lock-faults/${f1.id}/clear`).send({ note: 'Đã thay pin mới' }).expect(409)).body.code).toBe('LOCK_STILL_FAULTY');
    await hk.post(`/api/properties/${L}/locks/readings`).send({ roomNumber: rooms[0].number, batteryPct: 95 }).expect(200);
    await hk.post(`/api/lock-faults/${f1.id}/clear`).send({ note: 'Đã thay pin mới' }).expect(200);
    expect((await ctx.prisma.workOrder.findUniqueOrThrow({ where: { id: f1.workOrderId! } })).status).toBe('DONE');

    // phòng 2: khoá mất tín hiệu; khách đến sau hơn 4 giờ: ưu tiên thường; khi giờ đến vào trong 4 giờ: nâng ưu tiên cao
    let bd = await bdOf(L);
    // Hai lần quét giả lập lúc 09:00 và 12:00 ngày bd; khoá phòng 1 vừa gửi tín hiệu lúc chạy test. Chạy trước trưa (dữ liệu mẫu đặt
    // ngày kinh doanh = hôm nay) thì giờ quét nằm sau tín hiệu thật của phòng 1 quá 30 phút, phòng 1 cũng thành mất kết nối.
    // Lùi ngày kinh doanh một ngày để giờ quét luôn ở quá khứ.
    if (Date.now() < new Date(`${bd}T15:00:00+07:00`).getTime()) {
      bd = addDays(bd, -1);
      await ctx.prisma.property.update({ where: { id: L }, data: { businessDate: toDbDate(bd) } });
    }
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách H39 khoá' }, checkIn: bd, checkOut: addDays(bd, 1), channel: 'DIRECT', eta: '15:00', rooms: [{ roomId: rooms[1].id, ratePerNight: '900000' }] }).expect(201)).body;
    const arrival = new Date(`${bd}T15:00:00+07:00`);
    const lock2 = await ctx.prisma.roomLock.findUniqueOrThrow({ where: { roomId: rooms[1].id } });
    await ctx.prisma.roomLock.update({ where: { id: lock2.id }, data: { lastHeartbeatAt: new Date(Math.min(arrival.getTime() - 20 * 3600_000, Date.now() - 3600_000)), batteryPct: 70 } });
    const svc = ctx.app.get(LockHealthService);
    expect(await svc.scanProperty(L, new Date(arrival.getTime() - 6 * 3600_000))).toMatchObject({ opened: 1, escalated: 0 });
    const f2 = await ctx.prisma.roomLockFault.findFirstOrThrow({ where: { roomId: rooms[1].id, clearedAt: null } });
    expect(f2).toMatchObject({ kind: 'OFFLINE', priority: 'NORMAL' });
    expect(await svc.scanProperty(L, new Date(arrival.getTime() - 3 * 3600_000))).toMatchObject({ opened: 0, escalated: 1 });
    expect(await ctx.prisma.roomLockFault.findUniqueOrThrow({ where: { id: f2.id } })).toMatchObject({ priority: 'HIGH', arrivalReservationId: res.id });
    expect((await ctx.prisma.workOrder.findUniqueOrThrow({ where: { id: f2.workOrderId! } })).priority).toBe('HIGH');

    // danh sách: phòng 2 bị chặn tự xếp, lễ tân xem được
    const list = (await fo.get(`/api/properties/${L}/locks`).expect(200)).body;
    const row2 = list.rooms.find((x: { roomId: string }) => x.roomId === rooms[1].id);
    expect(row2).toMatchObject({ blocked: true, nextArrival: expect.objectContaining({ code: res.code }) });
    expect(row2.lock.health).toBe('OFFLINE');

    // webhook hãng khoá: sai / thiếu token bị từ chối
    process.env.LOCK_TELEMETRY_TOKEN = 'h39-lock-telemetry-token-0123456789';
    await ctx.http().post('/api/integrations/lock-telemetry').send({ propertyId: L, readings: [{ deviceId: 'LK-H39-2', batteryPct: 70 }] }).expect(401);
    await ctx.http().post('/api/integrations/lock-telemetry').set('X-Lock-Token', 'sai-token-sai-token-sai-token-00').send({ propertyId: L, readings: [{ deviceId: 'LK-H39-2', batteryPct: 70 }] }).expect(401);
    expect((await ctx.http().post('/api/integrations/lock-telemetry').set('X-Lock-Token', process.env.LOCK_TELEMETRY_TOKEN).send({ propertyId: L, readings: [{ deviceId: 'LK-H39-2', batteryPct: 70 }] }).expect(200)).body).toMatchObject({ saved: 1 });
    delete process.env.LOCK_TELEMETRY_TOKEN;
    await hk.post(`/api/lock-faults/${f2.id}/clear`).send({ note: 'Cắm lại bộ thu phát tầng 1' }).expect(200);
    expect((await fo.get(`/api/properties/${L}/locks`).expect(200)).body.rooms.find((x: { roomId: string }) => x.roomId === rooms[1].id).blocked).toBe(false);
    await expect(ctx.prisma.roomLockFault.delete({ where: { id: f2.id } })).rejects.toThrow(/LOCK_FAULT_LOCKED/);
  });

  it('P152: GTGT phải nộp theo kỳ, TNDN tạm tính luỹ kế có chi phí không được trừ; giữ tiền trong dòng tiền 13 tuần; nhắc T−10 một lần', async () => {
    const ac = await as('h39.ac');
    await (await as('h39.fog')).get('/api/finance/tax-provision').expect(403);
    const today = todayVN();
    const v0 = (await ac.get('/api/finance/tax-provision').expect(200)).body;
    expect(v0.entityKey).toBe('COMPANY');
    expect(v0.vat).toHaveLength(12);
    expect(v0.cit.quarters).toHaveLength(4);
    const curV = (v: { vat: { from: string; to: string }[] }) => v.vat.findIndex((r) => r.from <= today && today <= r.to);
    const i = curV(v0);
    expect(i).toBeGreaterThanOrEqual(0);

    // bán hàng thu tiền: đầu ra +10 triệu, lợi nhuận +100 triệu
    const ledger = ctx.app.get(LedgerService);
    const post = (ref: string, lines: { account: string; debit?: bigint; credit?: bigint }[]) => ctx.prisma.$transaction((tx) => ledger.postTx(tx, { voucherType: 'TH', postingDate: today, propertyId: G, description: `Thử dự phòng thuế ${ref}`, source: 'MANUAL', sourceRef: `H39:${ref}`, actor: 'test', lines: lines.map((l) => ({ ...l, propertyId: G })) }));
    await post('sale', [{ account: '1111', debit: 110_000_000n }, { account: '5113', credit: 100_000_000n }, { account: '33311', credit: 10_000_000n }]);
    const v1 = (await ac.get('/api/finance/tax-provision').expect(200)).body;
    expect(BigInt(v1.vat[i].output) - BigInt(v0.vat[i].output)).toBe(10_000_000n);
    expect(BigInt(v1.cit.ytd.profit) - BigInt(v0.cit.ytd.profit)).toBe(100_000_000n);

    // nộp thuế GTGT bằng chuyển khoản: không làm giảm số đầu ra của kỳ, tính vào "đã nộp"
    await post('vatpay', [{ account: '33311', debit: 3_000_000n }, { account: '1121', credit: 3_000_000n }]);
    const v2 = (await ac.get('/api/finance/tax-provision').expect(200)).body;
    expect(v2.vat[i].output).toBe(v1.vat[i].output);
    const svc = ctx.app.get(TaxProvisionService);
    const ent = (await ctx.app.get(StatutoryService).entities()).find((e) => e.entityKey === 'COMPANY')!;
    const y = fiscalYearOf(today, 12);
    const both = [...(await svc.compute(ent, y - 1, today)).vat, ...v2.vat];
    const hit = both.find((r: { dueDate: string }) => r.dueDate >= today) as { period: string } | undefined;
    if (hit) {
      const before = [...(await svc.compute(ent, y - 1, today)).vat, ...v1.vat].find((r: { period: string }) => r.period === hit.period) as { paid: string };
      const after = both.find((r: { period: string }) => r.period === hit.period) as { paid: string };
      expect(BigInt(after.paid) - BigInt(before.paid)).toBe(3_000_000n);
    }

    // chi phí không được trừ: điều chỉnh tay cộng / huỷ; không xoá, không sửa
    await ac.post('/api/finance/tax-provision/adjustments').send({ entityKey: 'COMPANY', fiscalYear: v2.fiscalYear, kind: 'ADD_BACK', amount: '2000000', reason: 'ngắn' }).expect(400);
    const adj = (await ac.post('/api/finance/tax-provision/adjustments').send({ entityKey: 'COMPANY', fiscalYear: v2.fiscalYear, kind: 'ADD_BACK', amount: '2000000', reason: 'Tiền phạt chậm nộp BHXH (không được trừ)' }).expect(201)).body;
    const v3 = (await ac.get('/api/finance/tax-provision').expect(200)).body;
    expect(BigInt(v3.cit.ytd.adjustments) - BigInt(v2.cit.ytd.adjustments)).toBe(2_000_000n);
    expect(BigInt(v3.cit.ytd.taxable) - BigInt(v2.cit.ytd.taxable)).toBe(2_000_000n);
    await expect(ctx.prisma.taxProvisionAdjustment.delete({ where: { id: adj.id } })).rejects.toThrow(/TAX_ADJUSTMENT_LOCKED/);
    await expect(ctx.prisma.taxProvisionAdjustment.update({ where: { id: adj.id }, data: { amount: 1n } })).rejects.toThrow(/TAX_ADJUSTMENT_LOCKED/);
    await ac.post(`/api/finance/tax-provision/adjustments/${adj.id}/void`).send({ reason: 'Nhập nhầm khoản phạt' }).expect(200);
    await ac.post(`/api/finance/tax-provision/adjustments/${adj.id}/void`).send({ reason: 'Nhập nhầm khoản phạt' }).expect(409);
    expect((await ac.get('/api/finance/tax-provision').expect(200)).body.cit.ytd.adjustments).toBe(v2.cit.ytd.adjustments);

    // giữ tiền trong dòng tiền: kỳ đang chạy còn phải nộp thì có khoản thuế đúng hạn kỳ, chia theo cơ sở phát sinh
    const end = addDays(today, 13 * 7);
    const marks = await svc.earmarks(today, end);
    const cur = v2.vat[i];
    if (BigInt(cur.outstanding) > 0n && cur.dueDate <= end && !cur.obligation) {
      const m = marks.find((x) => x.kind === 'VAT' && x.period === cur.period)!;
      expect(m).toMatchObject({ amount: BigInt(cur.outstanding), dueDate: cur.dueDate, estimated: true });
      expect([...m.byProperty.values()].reduce((s, x) => s + x, 0n)).toBe(m.amount);
      const cf = (await ac.get('/api/finance/cash-forecast').expect(200)).body;
      expect(cf.items.some((x: { kind: string; label: string; date: string }) => x.kind === 'TAX' && x.label.includes('GTGT') && x.date === cur.dueDate)).toBe(true);
    }

    // nhắc T−10: chạy ở 5 ngày trước hạn kỳ hiện tại: tạo nhắc một lần, có số tiền hiện có và số thiếu
    const due = statutoryDue('VAT', cur.period, 12);
    const at = new Date(`${addDays(due, -5)}T03:00:00Z`);
    const r1 = await svc.runFundingCheck(at);
    expect(r1.alerted).toBeGreaterThanOrEqual(1);
    const al = await ctx.prisma.taxFundingAlert.findFirstOrThrow({ where: { entityKey: 'COMPANY', kind: 'VAT', period: cur.period } });
    expect(al.amount).toBeGreaterThan(0n);
    expect(al.shortfall).toBe(al.projectedCash! < 0n ? -al.projectedCash! : 0n);
    expect(al.severity).toBe(al.shortfall > 0n ? 'HIGH' : 'INFO');
    expect((await svc.runFundingCheck(at)).alerted).toBe(0);
    await ac.post(`/api/finance/tax-funding-alerts/${al.id}/ack`).expect(200);
    expect((await ctx.prisma.taxFundingAlert.findUniqueOrThrow({ where: { id: al.id } })).ackBy).toBe('h39.ac');

    // thuế suất đặt tay trên hồ sơ kê khai
    await ac.put('/api/statutory/profiles/COMPANY').send({ vatPeriod: 'MONTHLY', pitPeriod: 'MONTHLY', fctEnabled: false, siEnabled: true, fiscalYearEndMonth: 12, citRateBp: 1700 }).expect(200);
    expect((await ac.get('/api/finance/tax-provision').expect(200)).body.rate).toMatchObject({ bp: 1700, source: 'OVERRIDE' });
    await ac.put('/api/statutory/profiles/COMPANY').send({ vatPeriod: 'MONTHLY', pitPeriod: 'MONTHLY', fctEnabled: false, siEnabled: true, fiscalYearEndMonth: 12, citRateBp: 9000 }).expect(400);
  });
});
