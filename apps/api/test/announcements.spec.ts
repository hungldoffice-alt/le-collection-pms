import { addDays, fromDbDate } from '@lc/shared';
import { io } from 'socket.io-client';
import { AnnouncementsService } from '../src/announcements/announcements.service';
import { client, login, makeApp } from './helpers';

const L = 'LE_LODGE';
const PW = 'MatKhau@123';

/** Chờ việc chạy nền (đọc tự động gọi sau khi giao dịch đã lưu, không chặn nghiệp vụ) */
async function until<T>(fn: () => Promise<T | null | undefined>, ms = 3000): Promise<T | null> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Phát thông báo ra loa: ghép máy loa bằng mã 6 số, gửi theo bộ phận / khu vực, hẹn giờ, nhật ký, đọc tự động việc mới */
describe('Phát thông báo ra loa', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let hkKey = '';
  let lobbyKey = '';
  let hkId = '';
  let lobbyId = '';

  const pairDevice = async (name: string, area: 'STAFF' | 'GUEST', departments: string[]) => {
    const req = (await ctx.anon().post('/api/speakers/pair-requests').send({ userAgent: 'test-box' }).expect(201)).body;
    expect(req.code).toMatch(/^\d{6}$/);
    const before = (await ctx.anon().post(`/api/speakers/pair-requests/${req.requestId}/status`).send({ secret: req.secret }).expect(200)).body;
    expect(before.status).toBe('PENDING');
    const s = (await ctx.http().post(`/api/properties/${L}/speakers`).send({ code: req.code, name, area, departments }).expect(201)).body;
    const after = (await ctx.anon().post(`/api/speakers/pair-requests/${req.requestId}/status`).send({ secret: req.secret }).expect(200)).body;
    expect(after).toEqual({ status: 'PAIRED', speakerId: s.id });
    return { id: s.id as string, key: `${s.id}.${req.secret}`, code: req.code as string, requestId: req.requestId as string };
  };

  const prevRoomQr = process.env.CONCIERGE_ROOM_QR;
  beforeAll(async () => {
    // Phase 116 tắt QR in sẵn trong phòng theo mặc định; bộ này thử đọc tự động khi khách gửi yêu cầu qua QR phòng
    process.env.CONCIERGE_ROOM_QR = 'on';
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'ann.fo', fullName: 'ann.fo', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: L }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'ann.hk', fullName: 'ann.hk', password: PW, roles: [{ role: 'HOUSEKEEPING', propertyId: L }] }).expect(201);
  });
  afterAll(async () => {
    if (prevRoomQr === undefined) delete process.env.CONCIERGE_ROOM_QR;
    else process.env.CONCIERGE_ROOM_QR = prevRoomQr;
    await ctx.app.close();
  });

  it('ghép máy loa bằng mã 6 số; mã sai / đã dùng không ghép được; khoá máy chỉ đọc được cấu hình của chính nó', async () => {
    const hk = await pairDevice('Loa buồng phòng', 'STAFF', ['HOUSEKEEPING']);
    hkKey = hk.key;
    hkId = hk.id;
    const lobby = await pairDevice('Loa sảnh', 'GUEST', ['ALL']);
    lobbyKey = lobby.key;
    lobbyId = lobby.id;
    // mã đã dùng, mã sai
    await ctx.http().post(`/api/properties/${L}/speakers`).send({ code: hk.code, name: 'Lại', area: 'STAFF', departments: ['KITCHEN'] }).expect(404);
    await ctx.http().post(`/api/properties/${L}/speakers`).send({ code: 'abc123', name: 'Sai', area: 'STAFF', departments: ['KITCHEN'] }).expect(400);
    // bí mật sai không hỏi được trạng thái
    await ctx.anon().post(`/api/speakers/pair-requests/${hk.requestId}/status`).send({ secret: 'x'.repeat(43) }).expect(401);
    const me = (await ctx.anon().get('/api/speakers/me').set('X-Speaker-Key', hkKey).expect(200)).body;
    expect(me).toMatchObject({ id: hkId, propertyId: L, area: 'STAFF', departments: ['HOUSEKEEPING'] });
    await ctx.anon().get('/api/speakers/me').set('X-Speaker-Key', `${hkId}.${'y'.repeat(43)}`).expect(401);
    await ctx.anon().get('/api/speakers/me').expect(401);
    // khoá máy loa không mở được API của nhân viên
    await ctx.anon().get(`/api/properties/${L}/announcements`).set('X-Speaker-Key', hkKey).expect(401);
    await ctx.anon().post('/api/speakers/me/heartbeat').set('X-Speaker-Key', hkKey).send({ voiceName: 'Microsoft An', voiceOk: true }).expect(200);
    const list = (await ctx.http().get(`/api/properties/${L}/speakers`).expect(200)).body;
    expect(list.find((s: { id: string }) => s.id === hkId)).toMatchObject({ online: true, voiceOk: true, voiceName: 'Microsoft An' });
  });

  it('gửi theo bộ phận: loa khu khách không nhận câu nội bộ; câu cho khu khách không được có số tiền; nhật ký nhận / đã đọc', async () => {
    const fo = client(ctx.app, await login(ctx.app, 'ann.fo', PW));
    const hk = client(ctx.app, await login(ctx.app, 'ann.hk', PW));
    // buồng phòng mặc định không có quyền phát, lễ tân có; lễ tân không ghép / thu hồi loa
    await hk.post(`/api/properties/${L}/announcements`).send({ department: 'ALL', text: 'Thử' }).expect(403);
    await fo.post(`/api/properties/${L}/speakers`).send({ code: '123456', name: 'X', area: 'STAFF', departments: ['ALL'] }).expect(403);

    // nghe realtime như máy loa thật
    await ctx.app.listen(0);
    const url = (await ctx.app.getUrl()).replace('[::1]', 'localhost');
    const sock = io(`${url}/realtime`, { transports: ['websocket'] });
    const joined = await new Promise<{ ok: boolean }>((ok) => sock.on('connect', () => sock.emit('speaker', { key: hkKey }, ok)));
    expect(joined.ok).toBe(true);
    const bad = io(`${url}/realtime`, { transports: ['websocket'] });
    const rejected = await new Promise<{ ok: boolean; error?: string }>((ok) => bad.on('connect', () => bad.emit('speaker', { key: `${lobbyId}.${'z'.repeat(43)}` }, ok)));
    expect(rejected).toMatchObject({ ok: false, error: 'SPEAKER_KEY_INVALID' });
    bad.disconnect();
    const heard = new Promise<{ id: string; text: string; urgent: boolean; repeatCount: number }>((ok) => sock.on('announce', ok));

    const a = (await fo.post(`/api/properties/${L}/announcements`).send({ department: 'HOUSEKEEPING', text: '  Mời chị Lan buồng phòng   xuống sảnh  ', urgent: true, repeatCount: 2 }).expect(201)).body;
    expect(a).toMatchObject({ status: 'SENT', targets: 1, text: 'Mời chị Lan buồng phòng xuống sảnh', toGuestArea: false });
    const got = await heard;
    sock.disconnect();
    expect(got).toMatchObject({ id: a.id, text: 'Mời chị Lan buồng phòng xuống sảnh', urgent: true, repeatCount: 2 });
    // máy loa nối lại thì thấy thông báo chưa xác nhận; loa sảnh không có gì
    const pend = (await ctx.anon().get('/api/speakers/me/pending').set('X-Speaker-Key', hkKey).expect(200)).body;
    expect(pend.map((p: { id: string }) => p.id)).toContain(a.id);
    expect((await ctx.anon().get('/api/speakers/me/pending').set('X-Speaker-Key', lobbyKey).expect(200)).body).toEqual([]);
    await ctx.anon().post('/api/speakers/me/ack').set('X-Speaker-Key', hkKey).send({ announcementId: a.id, played: true }).expect(200);
    await ctx.anon().post('/api/speakers/me/ack').set('X-Speaker-Key', lobbyKey).send({ announcementId: a.id, played: true }).expect(403);
    expect((await ctx.anon().get('/api/speakers/me/pending').set('X-Speaker-Key', hkKey).expect(200)).body.map((p: { id: string }) => p.id)).not.toContain(a.id);

    // khu khách: không đọc số tiền
    const money = await fo.post(`/api/properties/${L}/announcements`).send({ department: 'ALL', text: 'Khách phòng 203 còn nợ 2.000.000đ', toGuestArea: true }).expect(400);
    expect(money.body.message).toMatch(/số tiền/);
    const pub = (await fo.post(`/api/properties/${L}/announcements`).send({ department: 'ALL', text: 'Nhà hàng sẽ đóng cửa lúc 22 giờ', toGuestArea: true }).expect(201)).body;
    expect(pub.targets).toBe(2);
    const lobbyPend = (await ctx.anon().get('/api/speakers/me/pending').set('X-Speaker-Key', lobbyKey).expect(200)).body;
    expect(lobbyPend).toEqual([expect.objectContaining({ id: pub.id, text: 'Nhà hàng sẽ đóng cửa lúc 22 giờ' })]);

    const log = (await fo.get(`/api/properties/${L}/announcements`).expect(200)).body;
    const row = log.items.find((x: { id: string }) => x.id === a.id);
    expect(row).toMatchObject({ createdBy: 'ann.fo', departmentLabel: 'Buồng phòng', expected: 1, delivered: 1, played: 1, deliveries: [expect.objectContaining({ speaker: 'Loa buồng phòng' })] });
    // nhật ký không sửa, không xoá được
    await expect(ctx.prisma.announcement.update({ where: { id: a.id }, data: { text: 'Sửa lại' } })).rejects.toThrow(/ANNOUNCEMENT_IMMUTABLE/);
    await expect(ctx.prisma.announcement.delete({ where: { id: a.id } })).rejects.toThrow(/ANNOUNCEMENT_IMMUTABLE/);
  });

  it('hẹn giờ: tới giờ mới phát, huỷ được khi chưa phát, quá giờ hẹn lâu (máy chủ tắt) thì bỏ', async () => {
    const svc = ctx.app.get(AnnouncementsService);
    const at = new Date(Date.now() + 3_600_000);
    const s = (await ctx.http().post(`/api/properties/${L}/announcements`).send({ department: 'HOUSEKEEPING', text: 'Họp giao ban buồng phòng sau 15 phút', scheduledAt: at.toISOString() }).expect(201)).body;
    expect(s).toMatchObject({ status: 'SCHEDULED', targets: 1 });
    expect(await ctx.prisma.announcementDelivery.count({ where: { announcementId: s.id } })).toBe(0);
    const c = (await ctx.http().post(`/api/properties/${L}/announcements`).send({ department: 'HOUSEKEEPING', text: 'Huỷ cái này', scheduledAt: at.toISOString() }).expect(201)).body;
    await ctx.http().post(`/api/properties/${L}/announcements/${c.id}/cancel`).expect(200);
    const stale = (await ctx.http().post(`/api/properties/${L}/announcements`).send({ department: 'HOUSEKEEPING', text: 'Cũ quá rồi', scheduledAt: new Date(Date.now() + 120_000).toISOString() }).expect(201)).body;
    await ctx.http().post(`/api/properties/${L}/announcements`).send({ department: 'HOUSEKEEPING', text: 'Xa quá', scheduledAt: new Date(Date.now() + 8 * 86_400_000).toISOString() }).expect(400);

    const r1 = await svc.dispatchDue(new Date(at.getTime() + 1000));
    expect(r1.sent).toBe(1);
    expect(r1.skipped).toBe(1); // stale: hẹn sau 2 phút nhưng đến 1 giờ sau mới chạy
    const sent = await ctx.prisma.announcement.findUniqueOrThrow({ where: { id: s.id } });
    expect(sent.status).toBe('SENT');
    expect(await ctx.prisma.announcementDelivery.count({ where: { announcementId: s.id, speakerId: hkId } })).toBe(1);
    expect((await ctx.prisma.announcement.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('CANCELLED');
    expect((await ctx.prisma.announcement.findUniqueOrThrow({ where: { id: stale.id } })).cancelledBy).toMatch(/quá giờ hẹn/);
    await ctx.http().post(`/api/properties/${L}/announcements/${s.id}/cancel`).expect(409);
    expect((await svc.dispatchDue(new Date(at.getTime() + 2000))).sent).toBe(0);
  });

  it('đọc tự động: mặc định tắt; bật thì trả phòng, yêu cầu khách đọc ra loa buồng phòng; không có loa kỹ thuật thì không ghi', async () => {
    const rules = (await ctx.http().get(`/api/properties/${L}/voice-rules`).expect(200)).body;
    expect(rules).toHaveLength(6);
    expect(rules.every((r: { enabled: boolean }) => !r.enabled)).toBe(true);
    const fo = client(ctx.app, await login(ctx.app, 'ann.fo', PW));
    await fo.put(`/api/properties/${L}/voice-rules`).send({ type: 'HK_CHECKOUT_CLEAN', enabled: true }).expect(403);

    const bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: L } })).businessDate);
    const room = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: L, isActive: true, roomType: { isSellable: true }, kind: { not: 'WHOLE_VILLA' }, nights: { none: { night: { gte: new Date(`${bd}T00:00:00Z`), lt: new Date(`${addDays(bd, 1)}T00:00:00Z`) } } } }, orderBy: { number: 'desc' } });
    await ctx.prisma.room.update({ where: { id: room.id }, data: { hkStatus: 'CLEAN' } });
    const r = (await ctx.http().post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách Loa Tự Động' }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: room.id }] }).expect(201)).body;
    await ctx.http().post(`/api/reservations/${r.id}/check-in`).expect(201);

    // tắt: yêu cầu khách không đọc
    await ctx.anon().post(`/api/concierge/${room.qrToken}/requests`).send({ preset: 'WATER' }).expect(201);
    await new Promise((x) => setTimeout(x, 300));
    expect(await ctx.prisma.announcement.count({ where: { kind: 'AUTO' } })).toBe(0);

    await ctx.http().put(`/api/properties/${L}/voice-rules`).send({ type: 'GUEST_REQUEST', enabled: true }).expect(200);
    await ctx.http().put(`/api/properties/${L}/voice-rules`).send({ type: 'HK_CHECKOUT_CLEAN', enabled: true }).expect(200);
    await ctx.http().put(`/api/properties/${L}/voice-rules`).send({ type: 'ENG_FAULT', enabled: true }).expect(200);

    await ctx.anon().post(`/api/concierge/${room.qrToken}/requests`).send({ preset: 'TOWELS' }).expect(201);
    const req = await until(() => ctx.prisma.announcement.findFirst({ where: { kind: 'AUTO', autoType: 'GUEST_REQUEST' } }));
    expect(req).toMatchObject({ department: 'HOUSEKEEPING', text: `Phòng ${room.number} yêu cầu: Thêm khăn tắm.`, publicText: null, createdBy: null });

    await ctx.http().post(`/api/reservations/${r.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    // thông báo được ghi trước, dòng gửi tới loa ghi ngay sau: chờ có dòng gửi rồi mới kiểm
    const co = await until(async () => {
      const x = await ctx.prisma.announcement.findFirst({ where: { kind: 'AUTO', autoType: 'HK_CHECKOUT_CLEAN' }, include: { deliveries: true } });
      return x?.deliveries.length ? x : null;
    });
    expect(co?.text).toBe(`Phòng ${room.number} vừa trả phòng, cần dọn.`);
    expect(co?.text).not.toContain('Khách Loa');
    expect(co?.deliveries.map((d) => d.speakerId)).toEqual([hkId]); // loa sảnh (khu khách) không nhận câu tự động

    // bật báo hỏng nhưng chưa có loa kỹ thuật: không tạo thông báo
    await ctx.http().post(`/api/properties/${L}/work-orders`).send({ kind: 'CORRECTIVE', title: 'Điều hoà phòng 101 không lạnh' }).expect(201);
    await new Promise((x) => setTimeout(x, 300));
    expect(await ctx.prisma.announcement.count({ where: { autoType: 'ENG_FAULT' } })).toBe(0);
  });

  it('thu hồi máy loa: khoá hết hiệu lực ngay, mã ghép cũ báo đã thu hồi', async () => {
    await ctx.http().post(`/api/properties/${L}/speakers/${lobbyId}/revoke`).expect(200);
    await ctx.anon().get('/api/speakers/me').set('X-Speaker-Key', lobbyKey).expect(401);
    const req = await ctx.prisma.speakerPairRequest.findFirstOrThrow({ where: { speakerId: lobbyId } });
    const secret = lobbyKey.split('.')[1];
    expect((await ctx.anon().post(`/api/speakers/pair-requests/${req.id}/status`).send({ secret }).expect(200)).body).toEqual({ status: 'REVOKED' });
    expect((await ctx.http().get(`/api/properties/${L}/speakers`).expect(200)).body.map((s: { id: string }) => s.id)).not.toContain(lobbyId);
    // máy loa còn lại vẫn nhận; thông báo mới không gửi tới máy đã thu hồi
    const a = (await ctx.http().post(`/api/properties/${L}/announcements`).send({ department: 'ALL', text: 'Kiểm tra sau thu hồi', toGuestArea: true }).expect(201)).body;
    expect(a.targets).toBe(1);
    const audit = await ctx.prisma.auditLog.findMany({ where: { action: { in: ['speaker.pair', 'speaker.revoke', 'announcement.send', 'voice.auto_rule'] } } });
    expect(new Set(audit.map((x) => x.action))).toEqual(new Set(['speaker.pair', 'speaker.revoke', 'announcement.send', 'voice.auto_rule']));
  });
});
