import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import { client, login, makeApp, room } from './helpers';
import { HkMediaPurgeService } from '../src/housekeeping/room-checks';

const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'lcpms-media-hk-'));
process.env.MEDIA_DIR = MEDIA;

function png(seed = 1) {
  const p = new PNG({ width: 8, height: 6 });
  for (let i = 0; i < 48; i++) p.data.set([(i * 9 + seed * 31) % 256, 40, 120, 255], i * 4);
  return PNG.sync.write(p);
}
/** Tệp MP4 giả (đủ chữ ký "ftyp" để nhận diện), không phải video thật */
function mp4(seed = 1, size = 4096) {
  const b = Buffer.alloc(size, seed);
  b.writeUInt32BE(24, 0);
  b.write('ftypisom', 4, 'latin1');
  return b;
}

/** 13/12/2026: buồng phòng chụp ảnh, quay video kiểm tra phòng trước khi dọn, báo lỗi phòng bằng ảnh (mở phiếu kỹ thuật) */
describe('Ảnh, video kiểm tra phòng và báo lỗi phòng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let hk: ReturnType<typeof client>;
  let hk2: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  const up = async (u: ReturnType<typeof client>, roomId: string, data: Buffer, name: string, kind: 'CHECK' | 'DEFECT' = 'CHECK') =>
    (await u.post(`/api/properties/${P}/hk/media?roomId=${roomId}&kind=${kind}`).attach('file', data, name).expect(201)).body as { id: string; video: boolean; hasThumb: boolean };

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'hk.rc1', fullName: 'Chị Mai buồng phòng', password: PW, roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'hk.rc2', fullName: 'Anh Tú buồng phòng', password: PW, roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'fo.rc', fullName: 'Lễ tân', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    hk = client(ctx.app, await login(ctx.app, 'hk.rc1', PW));
    hk2 = client(ctx.app, await login(ctx.app, 'hk.rc2', PW));
    fo = client(ctx.app, await login(ctx.app, 'fo.rc', PW));
  });
  afterAll(async () => {
    await ctx.app.close();
    fs.rmSync(MEDIA, { recursive: true, force: true });
  });

  it('tải ảnh, video lên ngay khi chụp: kiểm theo nội dung tệp, lễ tân và cơ sở khác không tải được', async () => {
    const r = await room(ctx.prisma, P, '101');
    const ph = await up(hk, r.id, png(1), 'a.png');
    expect(ph).toMatchObject({ video: false, hasThumb: true });
    const vd = await up(hk, r.id, mp4(1), 'a.mp4');
    expect(vd).toMatchObject({ video: true, hasThumb: false });
    const row = await ctx.prisma.mediaAsset.findUniqueOrThrow({ where: { id: vd.id } });
    expect(row).toMatchObject({ category: 'HK_CHECK', mime: 'video/mp4', status: 'APPROVED', width: null, uploadedBy: 'hk.rc1' });
    // video không nhận ở kho ảnh chung; tệp lạ bị từ chối
    await ctx.http().post(`/api/properties/${P}/media`).field('category', 'ROOM_GALLERY').attach('file', mp4(2), 'b.mp4').expect(415);
    await hk.post(`/api/properties/${P}/hk/media?roomId=${r.id}&kind=CHECK`).attach('file', Buffer.from('<svg onload=alert(1)>'), 'x.svg').expect(415);
    await fo.post(`/api/properties/${P}/hk/media?roomId=${r.id}&kind=CHECK`).attach('file', png(3), 'c.png').expect(403);
    const g = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: 'LE_GARDEN' } });
    await hk.post(`/api/properties/LE_GARDEN/hk/media?roomId=${g.id}&kind=CHECK`).attach('file', png(4), 'd.png').expect(403);
    await hk.post(`/api/properties/${P}/hk/media?roomId=${g.id}&kind=CHECK`).attach('file', png(5), 'e.png').expect(404);
    // tệp niêm phong: không mở qua đường kho ảnh chung
    await ctx.http().get(`/api/properties/${P}/media/${ph.id}/file`).expect(404);
  });

  it('kiểm tra phòng: chỉ ảnh của chính mình, chưa dùng, tối đa 2 video; chỉ ghi thêm', async () => {
    const r = await room(ctx.prisma, P, '102');
    const a = await up(hk, r.id, png(11), 'a.png');
    const b = await up(hk, r.id, mp4(11), 'b.mp4');
    const other = await up(hk2, r.id, png(12), 'c.png');
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'OK', mediaIds: [] }).expect(400);
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'OK', mediaIds: [a.id, other.id] }).expect(400);
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'ISSUES', mediaIds: [a.id] }).expect(400); // có vấn đề phải ghi rõ
    const v2 = await up(hk, r.id, mp4(13), 'd.mp4');
    const v3 = await up(hk, r.id, mp4(14), 'e.mp4');
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'OK', mediaIds: [a.id, b.id, v2.id, v3.id] }).expect(400);
    const ok = (await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'OK', note: 'Phòng gọn, không có đồ khách để lại', mediaIds: [a.id, b.id] }).expect(201)).body;
    expect(ok).toMatchObject({ result: 'OK', defects: [] });
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'OK', mediaIds: [a.id] }).expect(409); // ảnh đã dùng
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'hk.room_check', entityId: r.id }, orderBy: { id: 'desc' } });
    expect(log.after).toMatchObject({ result: 'OK', photos: 1, videos: 1 });
    await expect(ctx.prisma.roomCheck.update({ where: { id: ok.id }, data: { note: 'sửa' } })).rejects.toThrow(/APPEND_ONLY/);
    await expect(ctx.prisma.roomCheck.delete({ where: { id: ok.id } })).rejects.toThrow(/APPEND_ONLY/);
    // ảnh quá 12 giờ phải chụp lại
    await ctx.prisma.mediaAsset.update({ where: { id: v2.id }, data: { createdAt: new Date(Date.now() - 13 * 3_600_000) } });
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'OK', mediaIds: [v2.id] }).expect(400);
  });

  it('bắt buộc kiểm trước khi dọn: phòng khách vừa trả chưa kiểm thì không bấm Bắt đầu dọn được', async () => {
    const r = await room(ctx.prisma, P, '103');
    await ctx.prisma.room.update({ where: { id: r.id }, data: { hkStatus: 'DIRTY', turnoverAt: new Date(Date.now() - 10 * 60_000) } });
    await hk.put(`/api/properties/${P}/hk/settings`).send({ precleanMode: 'REQUIRED', videoRetentionDays: 30 }).expect(403);
    await ctx.http().put(`/api/properties/${P}/hk/settings`).send({ precleanMode: 'REQUIRED', videoRetentionDays: 3 }).expect(400);
    expect((await ctx.http().put(`/api/properties/${P}/hk/settings`).send({ precleanMode: 'REQUIRED', videoRetentionDays: 30 }).expect(200)).body).toMatchObject({ precleanMode: 'REQUIRED', videoRetentionDays: 30 });
    let card = (await hk.get(`/api/properties/${P}/housekeeping`).expect(200)).body;
    expect(card.precleanMode).toBe('REQUIRED');
    expect(card.rooms.find((x: { id: string }) => x.id === r.id)).toMatchObject({ turnover: true, precleanRequired: true, precleanDone: false });
    const no = await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEANING' }).expect(409);
    expect(no.body.code).toBe('PRECLEAN_CHECK_REQUIRED');
    // phòng khách ở tiếp (không có cờ vừa trả) không bị chặn
    const stay = await room(ctx.prisma, P, '201');
    await ctx.prisma.room.update({ where: { id: stay.id }, data: { hkStatus: 'DIRTY', turnoverAt: null } });
    await hk.post(`/api/rooms/${stay.id}/hk-status`).send({ status: 'CLEANING' }).expect(201);
    const a = await up(hk, r.id, png(21), 'a.png');
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'OK', mediaIds: [a.id] }).expect(201);
    card = (await hk.get(`/api/properties/${P}/housekeeping`).expect(200)).body;
    expect(card.rooms.find((x: { id: string }) => x.id === r.id)).toMatchObject({ precleanRequired: false, precleanDone: true });
    await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEANING' }).expect(201);
    await ctx.http().put(`/api/properties/${P}/hk/settings`).send({ precleanMode: 'OPTIONAL', videoRetentionDays: 30 }).expect(200);
    expect((await fo.get(`/api/properties/${P}/hk/settings`).expect(200)).body.precleanMode).toBe('OPTIONAL');
  });

  it('báo lỗi phòng bằng ảnh: mở phiếu kỹ thuật theo mức lỗi, thẻ phòng hiện số lỗi đang sửa, lịch sử có ảnh', async () => {
    const r = await room(ctx.prisma, P, '202');
    const a = await up(hk, r.id, png(31), 'a.png', 'DEFECT');
    await hk.post(`/api/properties/${P}/hk/room-defects`).send({ roomId: r.id, category: 'PLUMBING', severity: 'HIGH', note: 'Vòi sen rỉ nước liên tục', mediaIds: [] }).expect(400);
    await hk.post(`/api/properties/${P}/hk/room-defects`).send({ roomId: r.id, category: 'NOPE', severity: 'HIGH', note: 'Vòi sen rỉ nước', mediaIds: [a.id] }).expect(400);
    const d = (await hk.post(`/api/properties/${P}/hk/room-defects`).send({ roomId: r.id, category: 'PLUMBING', severity: 'HIGH', location: 'Phòng tắm', note: 'Vòi sen rỉ nước liên tục', mediaIds: [a.id] }).expect(201)).body;
    expect(d).toMatchObject({ priority: 'HIGH', title: 'Phòng 202 · Nước, bồn cầu, vòi sen: Vòi sen rỉ nước liên tục' });
    const wo = await ctx.prisma.workOrder.findUniqueOrThrow({ where: { id: d.workOrderId } });
    expect(wo).toMatchObject({ kind: 'CORRECTIVE', status: 'OPEN', openedBy: 'hk.rc1' });
    expect(wo.description).toContain('vị trí: Phòng tắm');
    // lỗi thấy lúc kiểm phòng: ảnh lấy trong ảnh vừa chụp
    const c1 = await up(hk, r.id, png(32), 'b.png');
    const c2 = await up(hk, r.id, mp4(32), 'b.mp4');
    const x = await up(hk, r.id, png(33), 'x.png');
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'ISSUES', mediaIds: [c1.id], defects: [{ category: 'LINEN', severity: 'LOW', note: 'Ga giường ố', mediaIds: [x.id] }] }).expect(400);
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'OK', mediaIds: [c1.id], defects: [{ category: 'LINEN', severity: 'LOW', note: 'Ga giường ố', mediaIds: [c1.id] }] }).expect(400);
    const chk = (await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'ISSUES', mediaIds: [c1.id, c2.id], defects: [{ category: 'LINEN', severity: 'LOW', note: 'Ga giường ố góc phải', mediaIds: [c1.id] }] }).expect(201)).body;
    expect(chk.defects).toHaveLength(1);
    expect(chk.defects[0].priority).toBe('NORMAL');
    const card = (await hk.get(`/api/properties/${P}/housekeeping?mine=0`).expect(200)).body.rooms.find((y: { id: string }) => y.id === r.id);
    expect(card.openDefects).toBe(2);
    const h = (await hk.get(`/api/properties/${P}/hk/rooms/${r.id}/history`).expect(200)).body;
    expect(h.room.number).toBe('202');
    expect(h.checks[0]).toMatchObject({ result: 'ISSUES', checkedBy: 'Chị Mai buồng phòng' });
    expect(h.checks[0].media.map((m: { video: boolean }) => m.video)).toEqual([false, true]);
    expect(h.defects.map((y: { category: string; open: boolean }) => [y.category, y.open])).toEqual([['LINEN', true], ['PLUMBING', true]]);
    await fo.get(`/api/properties/${P}/hk/rooms/${r.id}/history`).expect(403);
    // kỹ thuật sửa xong: hết đếm trên thẻ phòng
    await ctx.prisma.workOrder.update({ where: { id: d.workOrderId }, data: { status: 'DONE', doneAt: new Date(), doneBy: 'admin' } });
    const after = (await hk.get(`/api/properties/${P}/housekeeping?mine=0`).expect(200)).body.rooms.find((y: { id: string }) => y.id === r.id);
    expect(after.openDefects).toBe(1);
    await expect(ctx.prisma.roomDefect.update({ where: { id: d.id }, data: { note: 'x' } })).rejects.toThrow(/APPEND_ONLY/);
  });

  it('mở ảnh, video: có quyền, ghi nhật ký, video trả từng đoạn (Range)', async () => {
    const r = await room(ctx.prisma, P, '203');
    const a = await up(hk, r.id, png(41), 'a.png');
    const v = await up(hk, r.id, mp4(41, 10_000), 'v.mp4');
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'OK', mediaIds: [a.id, v.id] }).expect(201);
    const full = await hk.get(`/api/properties/${P}/hk/media/${v.id}`).expect(200);
    expect(full.headers['content-type']).toBe('video/mp4');
    expect(full.headers['accept-ranges']).toBe('bytes');
    expect(Number(full.headers['content-length'])).toBe(10_000);
    const part = await hk.get(`/api/properties/${P}/hk/media/${v.id}`).set('Range', 'bytes=100-199').expect(206);
    expect(part.headers['content-range']).toBe('bytes 100-199/10000');
    expect(Number(part.headers['content-length'])).toBe(100);
    await hk.get(`/api/properties/${P}/hk/media/${v.id}`).set('Range', 'bytes=20000-').expect(416);
    const th = await hk.get(`/api/properties/${P}/hk/media/${a.id}?thumb=1`).expect(200);
    expect(th.headers['content-type']).toBe('image/jpeg');
    expect(th.headers['cache-control']).toBe('private, no-store');
    await fo.get(`/api/properties/${P}/hk/media/${a.id}`).expect(403);
    const views = await ctx.prisma.auditLog.count({ where: { action: 'hk.media_view', entityId: v.id } });
    expect(views).toBe(1); // lần đầu đủ tệp; đoạn giữa và ảnh thu nhỏ không ghi thêm
  });

  it('tự xoá video hết hạn giữ (trừ video lỗi phòng còn đang sửa) và tệp tải lên không dùng sau 48 giờ', async () => {
    const r = await room(ctx.prisma, P, '301');
    const photo = await up(hk, r.id, png(51), 'p.png');
    const vid = await up(hk, r.id, mp4(51), 'v.mp4');
    await hk.post(`/api/properties/${P}/hk/room-checks`).send({ roomId: r.id, result: 'OK', mediaIds: [photo.id, vid.id] }).expect(201);
    const dv = await up(hk, r.id, mp4(52), 'd.mp4', 'DEFECT');
    await hk.post(`/api/properties/${P}/hk/room-defects`).send({ roomId: r.id, category: 'AIRCON', severity: 'MEDIUM', note: 'Điều hoà kêu to', mediaIds: [dv.id] }).expect(201);
    const orphan = await up(hk, r.id, png(53), 'o.png');
    const fresh = await up(hk, r.id, png(54), 'f.png');
    const old = new Date(Date.now() - 31 * 86_400_000);
    await ctx.prisma.mediaAsset.updateMany({ where: { id: { in: [photo.id, vid.id, dv.id, orphan.id] } }, data: { createdAt: old } });
    const purge = ctx.app.get(HkMediaPurgeService);
    const res = await purge.run();
    expect(res).toMatchObject({ videos: 1, orphans: 1 });
    const rows = new Map((await ctx.prisma.mediaAsset.findMany({ where: { id: { in: [photo.id, vid.id, dv.id, orphan.id, fresh.id] } } })).map((m) => [m.id, m]));
    expect(rows.get(vid.id)!.purgedAt).not.toBeNull();
    expect(fs.existsSync(path.join(MEDIA, rows.get(vid.id)!.storageKey))).toBe(false);
    expect(rows.get(photo.id)!.purgedAt).toBeNull(); // ảnh giữ lại
    expect(rows.get(dv.id)!.purgedAt).toBeNull(); // lỗi phòng còn đang sửa
    expect(rows.get(orphan.id)).toMatchObject({ status: 'ARCHIVED' });
    expect(rows.get(orphan.id)!.purgedAt).not.toBeNull();
    expect(rows.get(fresh.id)!.purgedAt).toBeNull();
    await hk.get(`/api/properties/${P}/hk/media/${vid.id}`).expect(410);
    const h = (await hk.get(`/api/properties/${P}/hk/rooms/${r.id}/history`).expect(200)).body;
    expect(h.checks[0].media.find((m: { id: string }) => m.id === vid.id).purged).toBe(true);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'hk.media_purge', propertyId: P } })).toBeGreaterThan(0);
    // chạy lại không xoá thêm
    expect(await purge.run()).toMatchObject({ videos: 0, orphans: 0 });
  });
});
