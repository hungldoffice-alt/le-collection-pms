import { createHash, createHmac } from 'crypto';
import { addDays, fromDbDate } from '@lc/shared';
import { SoftHoldService } from '../src/omnichannel/soft-hold';
import { client, login, makeApp } from './helpers';

process.env.VIETQR_ACCOUNT_NO = '0123456789';
process.env.VIETQR_ACCOUNT_NAME = 'CONG TY LE COLLECTION';
process.env.SEPAY_WEBHOOK_API_KEY = 'sepay-test-key';

const G = 'LE_GARDEN';
const PW = 'MatKhau@123';
let txnSeq = 943000;
const sepayBody = (ref: string, amount: bigint | number) => ({
  id: ++txnSeq, gateway: 'MBBank', transactionDate: '2026-12-13 10:15:00', accountNumber: '0123456789', subAccount: '', code: null,
  content: `MBVCB.1234.${ref} coc giu phong`, transferType: 'in', description: '', transferAmount: Number(amount), accumulated: 0, referenceCode: 'FT' + txnSeq,
});

/** Gia cố đợt 43 (Phase 165–168): hộp thư khách đa kênh, giữ phòng 15 phút kèm cọc VietQR, nhận phòng trước, mời khách cũ quay lại */
describe('Gia cố đợt 43', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let bd: string;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const raw = (sql: string) => ctx.prisma.$transaction([ctx.prisma.$executeRawUnsafe('SET LOCAL session_replication_role = replica'), ctx.prisma.$executeRawUnsafe(sql)]);
  const env: Record<string, string | undefined> = {};
  const setEnv = (k: string, v: string | undefined) => {
    if (!(k in env)) env[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };
  /** Phòng trống cả kỳ */
  const freeRoom = async (from: string, to: string) => {
    const busy = new Set((await ctx.prisma.roomNight.findMany({ where: { propertyId: G, night: { gte: new Date(from + 'T00:00:00Z'), lt: new Date(to + 'T00:00:00Z') } }, select: { roomId: true } })).map((n) => n.roomId));
    const room = (await ctx.prisma.room.findMany({ where: { propertyId: G, isActive: true, kind: 'STANDARD' }, orderBy: { number: 'desc' } })).find((x) => !busy.has(x.id));
    if (!room) throw new Error('Hết phòng trống cho bộ test');
    return room;
  };
  const book = async (body: Record<string, unknown>, from: string, nights = 2, status = 201) => {
    const room = await freeRoom(from, addDays(from, nights));
    // mã khuyến mãi không áp cho giá nhập tay: có mã thì lấy giá theo mã giá
    const line = body.promoCodes ? { roomId: room.id } : { roomId: room.id, ratePerNight: '1200000' };
    const res = await ctx.http().post('/api/reservations').send({ propertyId: G, checkIn: from, checkOut: addDays(from, nights), adults: 1, rooms: [line], ...body });
    if (res.status !== status) throw new Error(`Đặt phòng: mong ${status}, nhận ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  };
  const zaloSign = (raw: string, ts: string) => 'mac=' + createHash('sha256').update('zalo-app-h43' + raw + ts + 'zalo-secret-h43').digest('hex');
  const zalo = (body: Record<string, unknown>, sig?: string) => {
    const raw = JSON.stringify(body);
    return ctx.http().post('/api/webhooks/zalo-oa').set('Content-Type', 'application/json').set('X-ZEvent-Signature', sig ?? zaloSign(raw, String(body.timestamp))).send(raw);
  };
  const wa = (body: Record<string, unknown>, secret = 'wa-secret-h43') => {
    const raw = JSON.stringify(body);
    return ctx.http().post('/api/webhooks/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')).send(raw);
  };
  const waMsg = (from: string, id: string, text: string, name = 'Anna Smith') => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }] });

  beforeAll(async () => {
    ctx = await makeApp();
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: G } })).businessDate);
    const u = (username: string, role: string) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId: G }] }).expect(201);
    await u('h43.fo', 'FRONT_OFFICE');
    await u('h43.sa', 'SALES');
    await u('h43.mg', 'MANAGER');
    await u('h43.hk', 'HOUSEKEEPING');
  });
  afterAll(async () => {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await ctx.app.close();
  });

  it('P165: webhook Zalo OA / WhatsApp có chữ ký, tin trùng bỏ qua, tự gắn hồ sơ theo số điện thoại, STOP ngừng nhận tin, quá 48 giờ không nhắn tự do', async () => {
    const fo = await as('h43.fo');
    const ts = String(Date.now());
    const zbody = { app_id: 'zalo-app-h43', event_name: 'user_send_text', timestamp: ts, sender: { id: 'zl-user-1' }, recipient: { id: 'oa-1' }, message: { msg_id: 'zmsg-1', text: 'Cho em hỏi villa cuối tuần này còn không ạ' } };
    setEnv('ZALO_APP_ID', undefined);
    setEnv('ZALO_OA_SECRET_KEY', undefined);
    await zalo(zbody).expect(503);
    setEnv('ZALO_APP_ID', 'zalo-app-h43');
    setEnv('ZALO_OA_SECRET_KEY', 'zalo-secret-h43');
    await zalo(zbody, 'mac=' + '0'.repeat(64)).expect(401);
    expect((await zalo(zbody).expect(200)).body).toEqual({ ok: true, duplicate: false });
    expect((await zalo(zbody).expect(200)).body).toEqual({ ok: true, duplicate: true });
    // chữ ký đúng nhưng quá 10 phút: từ chối (chống gửi lại)
    const old = { ...zbody, timestamp: String(Date.now() - 20 * 60_000), message: { msg_id: 'zmsg-old', text: 'cũ' } };
    await zalo(old).expect(401);
    const zc = await ctx.prisma.guestConversation.findUniqueOrThrow({ where: { channel_externalId: { channel: 'ZALO', externalId: 'zl-user-1' } } });
    expect(zc).toMatchObject({ status: 'OPEN', unread: 1, propertyId: null });

    // nhân viên không có quyền hộp thư: chặn
    await (await as('h43.hk')).get('/api/guest-conversations').expect(403);
    const list = (await fo.get('/api/guest-conversations').query({ propertyId: G }).expect(200)).body;
    expect(list.conversations.some((c: { id: string }) => c.id === zc.id)).toBe(true);
    const view = (await fo.get(`/api/guest-conversations/${zc.id}`).expect(200)).body;
    expect(view.messages).toHaveLength(1);
    expect(view.conversation.window.open).toBe(true);
    expect((await ctx.prisma.guestConversation.findUniqueOrThrow({ where: { id: zc.id } })).unread).toBe(0);
    // quá 48 giờ từ tin cuối của khách: chặn trước khi gọi Zalo
    await ctx.prisma.guestConversation.update({ where: { id: zc.id }, data: { lastInboundAt: new Date(Date.now() - 49 * 3600_000) } });
    expect((await fo.post(`/api/guest-conversations/${zc.id}/reply`).send({ text: 'Dạ còn ạ' }).expect(409)).body.code).toBe('INBOX_WINDOW_CLOSED');
    // phân về cơ sở, ghi chú nội bộ
    await fo.post(`/api/guest-conversations/${zc.id}/assign`).send({ propertyId: G, toMe: true }).expect(201);
    await fo.post(`/api/guest-conversations/${zc.id}/note`).send({ text: 'Khách hỏi villa, gọi lại sau 17h' }).expect(201);

    // WhatsApp: xác minh URL, chữ ký HMAC, tự gắn hồ sơ khi số điện thoại khớp đúng một hồ sơ
    setEnv('WHATSAPP_VERIFY_TOKEN', 'verify-h43');
    setEnv('WHATSAPP_APP_SECRET', 'wa-secret-h43');
    expect((await ctx.http().get('/api/webhooks/whatsapp').query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'verify-h43', 'hub.challenge': '12345' }).expect(200)).text).toBe('12345');
    await ctx.http().get('/api/webhooks/whatsapp').query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'sai', 'hub.challenge': '1' }).expect(401);
    const guest = await ctx.prisma.guest.create({ data: { fullName: 'Anna Smith', phone: '+447700900123', phoneE164: '+447700900123', nationality: 'GB', consentAt: new Date() } });
    await wa(waMsg('447700900123', 'wamid.h43.1', 'Hi, do you have a room for 2 nights?'), 'wrong').expect(401);
    expect((await wa(waMsg('447700900123', 'wamid.h43.1', 'Hi, do you have a room for 2 nights?')).expect(200)).body).toEqual({ ok: true, received: 1 });
    const wc = await ctx.prisma.guestConversation.findUniqueOrThrow({ where: { channel_externalId: { channel: 'WHATSAPP', externalId: '447700900123' } } });
    expect(wc).toMatchObject({ guestId: guest.id, linkedBy: 'auto', language: 'en', phoneE164: '+447700900123', displayName: 'Anna Smith' });
    const wview = (await fo.get(`/api/guest-conversations/${wc.id}`).expect(200)).body;
    expect(wview.guest).toMatchObject({ id: guest.id, fullName: 'Anna Smith' });
    // khách nhắn STOP: hồ sơ ngừng nhận tin quảng bá
    await wa(waMsg('447700900123', 'wamid.h43.2', 'STOP')).expect(200);
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: guest.id } })).marketingOptOutAt).not.toBeNull();
    expect((await ctx.prisma.guestConversation.findUniqueOrThrow({ where: { id: wc.id } })).optOutAt).not.toBeNull();
  });

  it('P165 + P166: chat web, trả lời trong PMS, giữ phòng 15 phút gửi mã cọc, tiền về thì xác nhận; nhả tay và hết giờ thì trả phòng', async () => {
    const fo = await as('h43.fo');
    const sa = await as('h43.sa');
    await ctx.http().post('/api/webchat/start').send({ propertyId: G, name: 'Chị Lan', phone: '0912345678', text: 'Em muốn đặt 1 phòng', consent: false }).expect(400);
    const start = (await ctx.http().post('/api/webchat/start').send({ propertyId: G, name: 'Chị Lan', phone: '0912345678', text: 'Em muốn đặt 1 phòng tuần sau', consent: true }).expect(201)).body;
    expect(start.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    await ctx.http().get('/api/webchat/khong-hop-le').expect(404);
    await ctx.http().post(`/api/webchat/${start.token}/messages`).send({ text: 'Phòng có ban công nhé' }).expect(201);
    const cid = start.conversationId as string;
    const reply = (await fo.post(`/api/guest-conversations/${cid}/reply`).send({ text: 'Dạ chị, bên em còn phòng ban công ạ' }).expect(201)).body;
    expect(reply).toMatchObject({ direction: 'OUT', status: 'SENT', sentBy: 'h43.fo' });
    const guestView = (await ctx.http().get(`/api/webchat/${start.token}`).expect(200)).body;
    expect(guestView.messages.map((m: { mine: boolean }) => m.mine)).toEqual([true, true, false]);
    // ghi chú nội bộ không lộ ra cho khách
    await fo.post(`/api/guest-conversations/${cid}/note`).send({ text: 'Khách quen của sales' }).expect(201);
    expect((await ctx.http().get(`/api/webchat/${start.token}`).expect(200)).body.messages).toHaveLength(3);

    // phòng trống cho khoảng ngày khách hỏi
    const from = addDays(bd, 21);
    const room = await freeRoom(from, addDays(from, 2));
    const avail = (await fo.get(`/api/guest-conversations/${cid}/availability`).query({ propertyId: G, checkIn: from, checkOut: addDays(from, 2) }).expect(200)).body as { roomTypeId: string }[];
    expect(avail.some((t) => t.roomTypeId === room.roomTypeId)).toBe(true);

    // giữ phòng 15 phút kèm mã cọc, gửi luôn vào cuộc trò chuyện
    const hold = (await sa.post('/api/soft-holds').send({ propertyId: G, roomTypeId: room.roomTypeId, checkIn: from, checkOut: addDays(from, 2), conversationId: cid }).expect(201)).body;
    expect(hold).toMatchObject({ minutes: 15, sent: true });
    expect(hold.payUrl).toContain(`/pay/${hold.paymentRef}`);
    const res = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: hold.reservationId }, include: { rooms: true } });
    expect(res.status).toBe('TENTATIVE');
    expect(await ctx.prisma.roomNight.count({ where: { reservationRoomId: { in: res.rooms.map((r) => r.id) } } })).toBe(2);
    const msgs = await ctx.prisma.guestConversationMessage.findMany({ where: { conversationId: cid, direction: 'OUT' }, orderBy: { createdAt: 'asc' } });
    expect(msgs.at(-1)!.body).toContain(hold.paymentRef);
    // mỗi khách chỉ một phòng giữ chờ cọc
    expect((await sa.post('/api/soft-holds').send({ propertyId: G, roomTypeId: room.roomTypeId, checkIn: from, checkOut: addDays(from, 2), conversationId: cid }).expect(409)).body.code).toBe('SOFTHOLD_ACTIVE_EXISTS');
    // bộ quét giữ phòng online không đụng phòng giữ chờ cọc
    await ctx.prisma.reservation.update({ where: { id: hold.reservationId }, data: { holdExpiresAt: new Date(Date.now() - 60_000) } });
    await ctx.app.get(SoftHoldService).sweep(new Date(Date.now() - 120_000));
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: hold.reservationId } })).status).toBe('TENTATIVE');
    // tiền cọc về qua webhook ngân hàng: đặt phòng xác nhận, lượt giữ CONVERTED
    await ctx.http().post('/api/webhooks/sepay').set('Authorization', 'Apikey sepay-test-key').send(sepayBody(hold.paymentRef, BigInt(hold.deposit))).expect(200);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: hold.reservationId } })).status).toBe('CONFIRMED');
    expect((await ctx.prisma.softHold.findUniqueOrThrow({ where: { id: hold.id } })).status).toBe('CONVERTED');

    // giữ tay rồi nhả: đặt phòng huỷ, trả đêm phòng, mã cọc huỷ
    const from2 = addDays(bd, 25);
    const room2 = await freeRoom(from2, addDays(from2, 1));
    const h2 = (await fo.post('/api/soft-holds').send({ propertyId: G, roomTypeId: room2.roomTypeId, checkIn: from2, checkOut: addDays(from2, 1), guestName: 'Khách gọi điện', phone: '0987000111' }).expect(201)).body;
    expect(h2.sent).toBeNull();
    await fo.post(`/api/soft-holds/${h2.id}/release`).send({ reason: 'x' }).expect(400);
    expect((await fo.post(`/api/soft-holds/${h2.id}/release`).send({ reason: 'Khách đổi ý' }).expect(201)).body.status).toBe('RELEASED');
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: h2.reservationId } })).status).toBe('CANCELLED');
    expect(await ctx.prisma.roomNight.count({ where: { reservationRoom: { reservationId: h2.reservationId } } })).toBe(0);
    expect((await ctx.prisma.paymentRequest.findFirstOrThrow({ where: { paymentRef: h2.paymentRef } })).status).toBe('CANCELLED');
    await fo.post(`/api/soft-holds/${h2.id}/release`).send({ reason: 'Nhả lại' }).expect(409);

    // hết 15 phút chưa có tiền: bộ quét nhả phòng
    const h3 = (await fo.post('/api/soft-holds').send({ propertyId: G, roomTypeId: room2.roomTypeId, checkIn: from2, checkOut: addDays(from2, 1), guestName: 'Khách hết giờ', deposit: '500000' }).expect(201)).body;
    expect(h3.deposit).toBe('500000');
    await ctx.prisma.softHold.update({ where: { id: h3.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await ctx.app.get(SoftHoldService).sweep()).toBeGreaterThanOrEqual(1);
    expect((await ctx.prisma.softHold.findUniqueOrThrow({ where: { id: h3.id } })).status).toBe('EXPIRED');
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: h3.reservationId } })).status).toBe('CANCELLED');
    const board = (await fo.get(`/api/properties/${G}/soft-holds`).expect(200)).body;
    expect(board.summary).toMatchObject({ converted: 1, released: 1, expired: 1 });
  });

  it('P167: liên kết nhận phòng trước: khách tự khai giấy tờ, giờ đến, xin xe đón; lễ tân xem rồi đánh dấu; không khai quá số người', async () => {
    const fo = await as('h43.fo');
    const r = (await book({ guest: { fullName: 'Nguyễn Văn Bình', nationality: 'VN' }, adults: 2 }, addDays(bd, 2))) as { id: string; code: string };
    const link = (await fo.post(`/api/reservations/${r.id}/prearrival-link`).expect(201)).body;
    const token = (link.url as string).split('/checkin/')[1];
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    // gọi lại không đổi liên kết
    expect((await fo.post(`/api/reservations/${r.id}/prearrival-link`).expect(201)).body.url).toBe(link.url);
    await ctx.http().get('/api/prearrival/khong-hop-le').expect(404);
    const view = (await ctx.http().get(`/api/prearrival/${token}`).expect(200)).body;
    expect(view).toMatchObject({ closed: null, language: 'vi', reservation: { code: r.code, adults: 2 } });
    expect(JSON.stringify(view)).not.toContain('idNumber');

    const person = (fullName: string, idNumber: string) => ({ fullName, nationality: 'VN', idType: 'CCCD', idNumber, gender: 'MALE', dateOfBirth: '1990-05-01' });
    await ctx.http().post(`/api/prearrival/${token}`).send({ occupants: [person('Nguyễn Văn Bình', '001090001234')], consent: false }).expect(400);
    await ctx.http().post(`/api/prearrival/${token}`).send({ occupants: [person('A', '001090001234'), person('B', '001090001235'), person('C', '001090001236')], consent: true }).expect(400);
    await ctx.http().post(`/api/prearrival/${token}`).send({ arrivalFlight: 'khong-dung', consent: true }).expect(400);
    await ctx.http().post(`/api/prearrival/${token}`).send({ occupants: [person('Nguyễn Văn Bình', '001090001234'), person('Trần Thị Cúc', '001090001234')], consent: true }).expect(400);
    const ok = (await ctx.http().post(`/api/prearrival/${token}`).send({ occupants: [person('Nguyễn Văn Bình', '001090001234'), person('Trần Thị Cúc', '001190005678')], eta: '14:30', arrivalFlight: 'vn 1823', pickup: true, note: 'Phòng tầng cao', consent: true }).expect(201)).body;
    expect(ok.ok).toBe(true);
    const occ = await ctx.prisma.stayOccupant.findMany({ where: { reservationId: r.id }, orderBy: { createdAt: 'asc' } });
    expect(occ.map((o) => [o.fullName, o.selfReported, o.isPrimary])).toEqual([['Nguyễn Văn Bình', true, true], ['Trần Thị Cúc', true, false]]);
    const res = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: r.id } });
    expect(res).toMatchObject({ eta: '14:30', arrivalFlight: 'VN 1823', pickup: true });
    expect(await ctx.prisma.transferJob.count({ where: { reservationId: r.id, direction: 'PICKUP', status: 'REQUESTED' } })).toBe(1);
    // gửi lại: thay danh sách tự khai, không tạo xe trùng
    await ctx.http().post(`/api/prearrival/${token}`).send({ occupants: [person('Nguyễn Văn Bình', '001090001234')], pickup: true, consent: true }).expect(201);
    expect(await ctx.prisma.stayOccupant.count({ where: { reservationId: r.id } })).toBe(1);
    expect(await ctx.prisma.transferJob.count({ where: { reservationId: r.id, direction: 'PICKUP' } })).toBe(1);

    const board = (await fo.get(`/api/properties/${G}/prearrival`).expect(200)).body;
    const item = board.items.find((i: { reservationId: string }) => i.reservationId === r.id);
    expect(item).toMatchObject({ state: 'SUBMITTED', selfReported: 1, pickup: true });
    await fo.post(`/api/prearrival/${item.id}/review`).expect(201);
    expect((await fo.get(`/api/properties/${G}/prearrival`).expect(200)).body.items.find((i: { reservationId: string }) => i.reservationId === r.id).state).toBe('REVIEWED');

    // lễ tân đã nhập người ở thật: khách không sửa được nữa
    await ctx.prisma.stayOccupant.updateMany({ where: { reservationId: r.id }, data: { selfReported: false } });
    expect((await ctx.http().post(`/api/prearrival/${token}`).send({ occupants: [person('Nguyễn Văn Bình', '001090001234')], consent: true }).expect(409)).body.code).toBe('PREARRIVAL_LOCKED');
  });

  it('P168: mời khách cũ quay lại sau 90 ngày, mã chỉ dùng kênh trực tiếp, đo tỉ lệ đổi mã; ẩn danh khách xoá tin nhắn và huỷ mã', async () => {
    const sa = await as('h43.sa');
    const mg = await as('h43.mg');
    await (await as('h43.fo')).get(`/api/properties/${G}/winback-settings`).expect(403);
    const promo = await ctx.prisma.ratePromotion.create({ data: { propertyId: G, code: 'QUAYLAI10', name: 'Khách quay lại giảm 10%', kind: 'PERCENT', valueBp: 1000 } });
    await sa.put(`/api/properties/${G}/winback-settings`).send({ enabled: true, validDays: 60 }).expect(400);
    await sa.put(`/api/properties/${G}/winback-settings`).send({ enabled: true, promotionId: promo.id, validDays: 60 }).expect(200);

    // khách đã ở, trả phòng cách đây đúng 90 ngày, đã đồng ý nhận tin
    const mk = async (fullName: string, phone: string) => {
      const r = (await book({ guest: { fullName, phone, nationality: 'VN' } }, addDays(bd, 60), 1)) as { id: string; guest: { id: string } };
      await raw(`UPDATE reservations SET status = 'CHECKED_OUT', check_in = '${addDays(bd, -91)}', check_out = '${addDays(bd, -90)}' WHERE id = '${r.id}'`);
      await raw(`DELETE FROM room_nights WHERE reservation_room_id IN (SELECT id FROM reservation_rooms WHERE reservation_id = '${r.id}')`);
      await raw(`UPDATE folios SET status = 'CLOSED' WHERE reservation_id = '${r.id}'`);
      const res = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: r.id } });
      await ctx.prisma.guest.update({ where: { id: res.guestId }, data: { consentAt: new Date() } });
      return res.guestId;
    };
    const g1 = await mk('Lê Hoàng Minh', '0903000111');
    const g2 = await mk('Phạm Thu Trang', '0903000222');
    await ctx.prisma.guest.update({ where: { id: g2 }, data: { marketingOptOutAt: new Date() } });
    const run = (await sa.post(`/api/properties/${G}/winback/run`).expect(201)).body;
    expect(run.issued).toBe(1);
    expect((await sa.post(`/api/properties/${G}/winback/run`).expect(201)).body.issued).toBe(0); // không phát trùng
    const offers = (await sa.get(`/api/properties/${G}/winback-offers`).expect(200)).body as { id: string; code: string; window: string; guest: string; status: string }[];
    const offer = offers.find((o) => o.guest === 'Lê Hoàng Minh')!;
    expect(offer).toMatchObject({ window: 'D90', status: 'ISSUED' });
    expect(offer.code).toMatch(/^WB[2-9A-HJ-NP-Z]{6}$/);
    expect(offers.some((o) => o.guest === 'Phạm Thu Trang')).toBe(false);

    // kênh OTA không dùng được mã; khách khác không dùng được mã riêng
    const from = addDays(bd, 30);
    expect((await book({ guest: { fullName: 'Lê Hoàng Minh' }, guestId: g1, channel: 'Booking.com', promoCodes: [offer.code] }, from, 2, 400)).code).toBe('WINBACK_DIRECT_ONLY');
    expect((await book({ guest: { fullName: 'Phạm Thu Trang' }, guestId: g2, promoCodes: [offer.code] }, from, 2, 409)).code).toBe('WINBACK_GUEST_MISMATCH');
    const r = (await book({ guest: { fullName: 'Lê Hoàng Minh' }, guestId: g1, promoCodes: [offer.code] }, from)) as { id: string };
    const o = await ctx.prisma.winbackOffer.findUniqueOrThrow({ where: { id: offer.id } });
    expect(o).toMatchObject({ status: 'REDEEMED', redeemedReservationId: r.id });
    expect((await book({ guest: { fullName: 'Lê Hoàng Minh' }, guestId: g1, promoCodes: [offer.code] }, addDays(bd, 40), 2, 409)).code).toBe('WINBACK_USED');
    const rep = (await mg.get(`/api/properties/${G}/winback`).query({ from: addDays(bd, -1), to: addDays(bd, 1) }).expect(200)).body;
    expect(rep.windows.find((w: { window: string }) => w.window === 'D90')).toMatchObject({ issued: 1, redeemed: 1, conversionPct: 100 });
    expect(rep.repeat.direct).toBeGreaterThanOrEqual(1);
    // đặt phòng dùng mã bị huỷ: mở lại mã
    await ctx.http().post(`/api/reservations/${r.id}/cancel`).send({ reason: 'Khách đổi lịch' }).expect(201);
    await sa.post(`/api/winback-offers/${offer.id}/reopen`).expect(201);
    expect((await ctx.prisma.winbackOffer.findUniqueOrThrow({ where: { id: offer.id } })).status).toBe('ISSUED');

    // ẩn danh (Luật BVDLCN): tin nhắn hộp thư bị xoá nội dung, mã chưa dùng bị huỷ
    // cuộc trò chuyện WhatsApp gắn tay vào hồ sơ khách g1 (khách đã nhắn STOP: hồ sơ cũng ngừng nhận tin)
    const fo = await as('h43.fo');
    const wc = await ctx.prisma.guestConversation.findUniqueOrThrow({ where: { channel_externalId: { channel: 'WHATSAPP', externalId: '447700900123' } } });
    await fo.post(`/api/guest-conversations/${wc.id}/unlink`).expect(201);
    await fo.post(`/api/guest-conversations/${wc.id}/link`).send({ guestId: g1 }).expect(201);
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g1 } })).marketingOptOutAt).not.toBeNull();
    await raw(`UPDATE folios SET status = 'CLOSED' WHERE reservation_id IN (SELECT id FROM reservations WHERE guest_id = '${g1}')`);
    await ctx.http().post(`/api/privacy/guests/${g1}/anonymize`).send({ reason: 'Khách yêu cầu xoá dữ liệu' }).expect(200);
    expect((await ctx.prisma.winbackOffer.findUniqueOrThrow({ where: { id: offer.id } })).status).toBe('VOID');
    const convo = await ctx.prisma.guestConversation.findUniqueOrThrow({ where: { id: wc.id }, include: { messages: true } });
    expect(convo).toMatchObject({ phoneE164: null, displayName: null, status: 'CLOSED', externalId: `anon:${wc.id}` });
    expect(convo.messages.every((m) => m.body === '[đã ẩn danh]')).toBe(true);
  });
});
