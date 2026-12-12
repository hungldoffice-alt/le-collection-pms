import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import { client, login, makeApp } from './helpers';
import { InspectionsService } from '../src/inspections/inspections.service';
import { TempCleanupService } from '../src/media/temp-cleanup.service';

const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'lcpms-media-test-'));
process.env.MEDIA_DIR = MEDIA;

function png(w: number, h: number, seed = 0) {
  const p = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) p.data.set([(i + seed) % 256, (i * 3) % 256, 120, 255], i * 4);
  return PNG.sync.write(p);
}

/** Gia cố đợt 22 (Phase 81–84): giám sát sức khoẻ máy chủ, kho ảnh có duyệt, kiểm tra PCCC bằng QR, bản in vi/en */
describe('Gia cố đợt 22', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    const mk = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await mk('h22.mg', 'MANAGER', 'LE_LODGE');
    await mk('h22.sa', 'SALES', 'LE_LODGE');
    await mk('h22.hk', 'HOUSEKEEPING', 'LE_LODGE');
    await mk('h22.hk2', 'HOUSEKEEPING', 'LE_LODGE');
    await mk('h22.hkb', 'HOUSEKEEPING', 'LE_BOUTIQUE');
  });
  afterAll(async () => {
    await ctx.app.close();
    fs.rmSync(MEDIA, { recursive: true, force: true });
  });

  it('P81: /health trả bộ nhớ, ổ đĩa, kết nối CSDL; vượt ngưỡng => 503; dọn tệp tạm cũ', async () => {
    const h = (await ctx.http().get('/api/health').expect(200)).body;
    expect(h.status).toBe('ok');
    expect(h.checks.memory.rssMb).toBeGreaterThan(0);
    expect(h.checks.pool.used).toBeGreaterThan(0);
    expect(h.checks.disks.map((d: { name: string }) => d.name)).toEqual(['app', 'media']);
    expect(JSON.stringify(h)).not.toContain(MEDIA); // không lộ đường dẫn máy chủ
    process.env.HEALTH_DISK_MAX_PCT = '0.001';
    const bad = (await ctx.http().get('/api/health').expect(503)).body;
    expect(bad.alerts).toContain('DISK_FULL');
    delete process.env.HEALTH_DISK_MAX_PCT;

    const tmp = path.join(MEDIA, '.tmp');
    fs.mkdirSync(tmp, { recursive: true });
    fs.writeFileSync(path.join(tmp, 'old.part'), 'x');
    fs.writeFileSync(path.join(tmp, 'new.part'), 'x');
    const old = (Date.now() - 48 * 3600_000) / 1000;
    fs.utimesSync(path.join(tmp, 'old.part'), old, old);
    const r = await ctx.app.get(TempCleanupService).purgeTempExports();
    expect(r.media).toBe(1);
    expect(fs.existsSync(path.join(tmp, 'new.part'))).toBe(true);
  });

  it('P82: chỉ nhận ảnh đúng "magic bytes", có ảnh thu nhỏ; chỉ ảnh đã duyệt ra trang đặt phòng', async () => {
    const sa = client(ctx.app, await login(ctx.app, 'h22.sa', PW));
    const mg = client(ctx.app, await login(ctx.app, 'h22.mg', PW));
    const hk = client(ctx.app, await login(ctx.app, 'h22.hk', PW));
    const rt = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: 'LE_LODGE', isSellable: true, isActive: true } });

    // giả ảnh: tệp HTML đặt tên .jpg
    await sa.post('/api/properties/LE_LODGE/media').field('category', 'ROOM_GALLERY').attach('file', Buffer.from('<html><script>alert(1)</script>'), { filename: 'x.jpg', contentType: 'image/jpeg' }).expect(415);
    await sa.post('/api/properties/LE_LODGE/media').field('category', 'ROOM_GALLERY').attach('file', Buffer.from('%PDF-1.4 test'), { filename: 'menu.pdf' }).expect(415);
    await hk.post('/api/properties/LE_LODGE/media').field('category', 'HERO').attach('file', png(10, 10), 'a.png').expect(403);
    await sa.post('/api/properties/LE_BOUTIQUE/media').field('category', 'HERO').attach('file', png(10, 10), 'a.png').expect(403);

    const up = (await sa.post('/api/properties/LE_LODGE/media').field('category', 'ROOM_GALLERY').field('roomTypeId', rt.id).field('altText', 'Phòng thử').attach('file', png(1200, 800), { filename: 'room.dat' }).expect(201)).body;
    expect(up).toMatchObject({ status: 'PENDING', mime: 'image/png', width: 1200, height: 800, hasThumb: true, publicUrl: null });
    expect(up).not.toHaveProperty('storageKey');
    await sa.post('/api/properties/LE_LODGE/media').field('category', 'ROOM_GALLERY').attach('file', png(1200, 800), 'again.png').expect(409); // trùng

    const pdf = (await sa.post('/api/properties/LE_LODGE/media').field('category', 'SPA_MENU').attach('file', Buffer.from('%PDF-1.4\n%test'), 'menu.pdf').expect(201)).body;
    expect(pdf).toMatchObject({ mime: 'application/pdf', hasThumb: false });

    // chưa duyệt: không ra công khai, không có trong trang đặt phòng
    await ctx.http().get(`/api/public/media/${up.id}`).expect(404);
    const avail = async () => (await ctx.http().get(`/api/booking/availability?propertyId=LE_LODGE&checkIn=2031-03-01&checkOut=2031-03-03`).expect(200)).body as { roomTypeId: string; images: { url: string; thumbUrl: string }[] }[];
    expect((await avail()).find((t) => t.roomTypeId === rt.id)?.images ?? []).toHaveLength(0);

    await sa.post(`/api/properties/LE_LODGE/media/${up.id}/review`).send({ decision: 'APPROVE' }).expect(403);
    await mg.post(`/api/properties/LE_LODGE/media/${up.id}/review`).send({ decision: 'REJECT' }).expect(400); // thiếu lý do
    const ap = (await mg.post(`/api/properties/LE_LODGE/media/${up.id}/review`).send({ decision: 'APPROVE' }).expect(201)).body;
    expect(ap.publicUrl).toBe(`/public/media/${up.id}`);

    const imgs = (await avail()).find((t) => t.roomTypeId === rt.id)?.images ?? [];
    expect(imgs).toEqual([expect.objectContaining({ url: `/public/media/${up.id}`, thumbUrl: `/public/media/${up.id}?thumb=1`, alt: 'Phòng thử' })]);
    const full = await ctx.http().get(`/api/public/media/${up.id}`).expect(200);
    expect(full.headers['content-type']).toBe('image/png');
    expect(full.headers['x-content-type-options']).toBe('nosniff');
    const th = await ctx.http().get(`/api/public/media/${up.id}?thumb=1`).buffer(true).expect(200);
    expect(th.headers['content-type']).toBe('image/jpeg');
    expect((th.body as Buffer).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect((th.body as Buffer).length).toBeLessThan(up.sizeBytes);

    await sa.post(`/api/properties/LE_LODGE/media/${up.id}/archive`).expect(201);
    await ctx.http().get(`/api/public/media/${up.id}`).expect(404);
    expect(await ctx.prisma.auditLog.count({ where: { entity: 'media_asset', entityId: up.id, action: { in: ['media.upload', 'media.approve', 'media.archive'] } } })).toBe(3);
  });

  it('P83: quét QR + ảnh do chính người kiểm chụp; số đo ngoài ngưỡng => bất thường; bỏ sót kỳ => cảnh báo một lần; nhật ký không sửa được', async () => {
    const mg = client(ctx.app, await login(ctx.app, 'h22.mg', PW));
    const hk = client(ctx.app, await login(ctx.app, 'h22.hk', PW));
    const hk2 = client(ctx.app, await login(ctx.app, 'h22.hk2', PW));
    const hkb = client(ctx.app, await login(ctx.app, 'h22.hkb', PW));

    await hk.post('/api/properties/LE_LODGE/inspections/checkpoints').send({ code: 'POOL-1', name: 'Hồ bơi chính', kind: 'POOL' }).expect(403);
    const pool = (await mg.post('/api/properties/LE_LODGE/inspections/checkpoints').send({ code: 'POOL-1', name: 'Hồ bơi chính', kind: 'POOL', frequency: 'SHIFT' }).expect(201)).body;
    const ext = (await mg.post('/api/properties/LE_LODGE/inspections/checkpoints').send({ code: 'BCC-01', name: 'Bình chữa cháy sảnh', kind: 'FIRE_EXTINGUISHER', requiresPhoto: false }).expect(201)).body;
    await mg.post('/api/properties/LE_LODGE/inspections/checkpoints').send({ code: 'POOL-1', name: 'Trùng', kind: 'POOL' }).expect(409);
    expect(pool.qrToken.length).toBeGreaterThanOrEqual(16);
    // người kiểm không xem được mã QR qua danh sách (phải quét tem thật)
    const list = (await hk.get('/api/properties/LE_LODGE/inspections/checkpoints').expect(200)).body;
    expect(list[0].qrToken).toBeUndefined();

    await hk.get('/api/inspections/scan/khongdungmaqr00000000').expect(404);
    await hkb.get(`/api/inspections/scan/${pool.qrToken}`).expect(403); // nhân viên cơ sở khác
    const sc = (await hk.get(`/api/inspections/scan/${pool.qrToken}`).expect(200)).body;
    expect(sc.checklist.length).toBeGreaterThan(0);
    expect(sc.doneThisPeriod).toBeNull();

    await hk.post(`/api/inspections/scan/${pool.qrToken}/log`).send({ result: 'OK', readings: { ph: 7.4, chlorinePpm: 2 } }).expect(400); // thiếu ảnh
    const photo = (await hk2.post(`/api/inspections/scan/${pool.qrToken}/photo`).attach('file', png(64, 48, 7), 'p.png').expect(201)).body;
    await hk.post(`/api/inspections/scan/${pool.qrToken}/log`).send({ result: 'OK', photoAssetId: photo.photoAssetId, readings: { ph: 7.4, chlorinePpm: 2 } }).expect(400); // ảnh người khác
    const my = (await hk.post(`/api/inspections/scan/${pool.qrToken}/photo`).attach('file', png(64, 48, 9), 'p.png').expect(201)).body;
    await ctx.http().get(`/api/public/media/${my.photoAssetId}`).expect(404); // ảnh kiểm tra không bao giờ công khai
    await hk.post(`/api/inspections/scan/${pool.qrToken}/log`).send({ result: 'OK', photoAssetId: my.photoAssetId, readings: { ph: 7.4 } }).expect(400); // thiếu clo
    const l = (await hk.post(`/api/inspections/scan/${pool.qrToken}/log`).send({ result: 'OK', photoAssetId: my.photoAssetId, readings: { ph: 8.2, chlorinePpm: 2 } }).expect(201)).body;
    expect(l).toMatchObject({ result: 'ABNORMAL', qrVerified: true });
    expect(l.issues[0]).toContain('pH 8.2');
    expect(l.alertId).toBeTruthy();
    await hk.post(`/api/inspections/scan/${pool.qrToken}/log`).send({ result: 'OK', photoAssetId: my.photoAssetId, readings: { ph: 7.4, chlorinePpm: 2 } }).expect(409); // ảnh dùng lại

    const ok = (await hk.post(`/api/inspections/scan/${ext.qrToken}/log`).send({ result: 'OK', readings: { pressureOk: true } }).expect(201)).body;
    expect(ok.result).toBe('OK');
    await hk.post(`/api/inspections/scan/${ext.qrToken}/log`).send({ result: 'ABNORMAL' }).expect(400); // bất thường không mô tả

    const board = (await hk.get('/api/properties/LE_LODGE/inspections/board').expect(200)).body;
    expect(board.summary).toMatchObject({ total: 2, done: 2, abnormal: 1, openAlerts: 1 });

    // nhật ký chỉ thêm: không sửa, không xoá
    await expect(ctx.prisma.inspectionLog.update({ where: { id: l.id }, data: { result: 'OK' } })).rejects.toThrow(/INSPECTION_LOG_IMMUTABLE/);
    await expect(ctx.prisma.inspectionLog.delete({ where: { id: l.id } })).rejects.toThrow(/INSPECTION_LOG_IMMUTABLE/);

    // bỏ sót: điểm tạo từ trước, kỳ trước không có lần kiểm => một cảnh báo, quét lại không tạo thêm
    await ctx.prisma.inspectionCheckpoint.update({ where: { id: ext.id }, data: { createdAt: new Date(Date.now() - 10 * 86400_000) } });
    const svc = ctx.app.get(InspectionsService);
    const s1 = await svc.scanMissed(new Date(), 'LE_LODGE');
    expect(s1.created).toBe(1);
    expect((await svc.scanMissed(new Date(), 'LE_LODGE')).created).toBe(0);
    const al = await ctx.prisma.inspectionAlert.findFirstOrThrow({ where: { checkpointId: ext.id, kind: 'MISSED' } });
    await hk.post(`/api/properties/LE_LODGE/inspections/alerts/${al.id}/ack`).send({ note: 'Đã kiểm bù' }).expect(403);
    await mg.post(`/api/properties/LE_LODGE/inspections/alerts/${al.id}/ack`).send({ note: 'Đã kiểm bù ca sau' }).expect(201);
    await mg.post(`/api/properties/LE_LODGE/inspections/alerts/${al.id}/ack`).send({ note: 'Đã kiểm bù ca sau' }).expect(409);

    // đổi tem QR: tem cũ hết tác dụng
    await mg.post(`/api/properties/LE_LODGE/inspections/checkpoints/${ext.id}/rotate-qr`).expect(201);
    await hk.get(`/api/inspections/scan/${ext.qrToken}`).expect(404);

    const x = await mg.get('/api/properties/LE_LODGE/inspections/logs?format=xlsx').buffer(true).expect(200);
    expect(x.headers['content-disposition']).toContain('KIEM_TRA_PCCC');
  });
});
