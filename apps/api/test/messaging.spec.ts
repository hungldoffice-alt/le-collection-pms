import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { MessagingService, inSendingWindow } from '../src/messaging/messaging.service';
import { WhatsAppProvider, ZnsProvider } from '../src/messaging/providers';
import { e164, vnMobile } from '../src/messaging/render';
import { client, login, makeApp, room, window } from './helpers';

/** Tin nhắn khách: lập lịch trước khi đến / sau khi đi, chọn kênh ZNS-WhatsApp-email, đồng ý nhận tin, khảo sát. */
describe('Tin nhắn khách và khảo sát sau lưu trú', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let svc: MessagingService;
  let fo: ReturnType<typeof client>;
  let mgrGarden: ReturnType<typeof client>;
  let foBoutique: ReturnType<typeof client>;
  let bd: string;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
  let znsReply: (n: number) => object = () => ({ error: 0, message: 'Success', data: { msg_id: 'zns-1' } });

  const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, body: String(init?.body ?? ''), headers: (init?.headers ?? {}) as Record<string, string> });
    const json = (b: object, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (u.includes('oauth.zaloapp.com')) return json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: '90000' });
    if (u.includes('business.openapi.zalo.me')) return json(znsReply(calls.filter((c) => c.url.includes('business.openapi')).length));
    if (u.includes('graph.facebook.com')) return json({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.ABC' }] });
    return json({}, 404);
  }) as typeof fetch;

  /** Đặt phòng rồi đặt lại ngày/trạng thái trực tiếp để rơi vào cửa sổ gửi tin mà không chiếm phòng ngày kinh doanh */
  async function stay(guest: object, status: 'CONFIRMED' | 'CHECKED_OUT', checkIn: string, checkOut: string, roomNo = 'B02') {
    const r = await room(ctx.prisma, P, roomNo);
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest, ...window(1), rooms: [{ roomId: r.id }] }).expect(201)).body;
    await ctx.prisma.reservation.update({ where: { id: res.id }, data: { status, checkIn: toDbDate(checkIn), checkOut: toDbDate(checkOut) } });
    return res as { id: string; guestId: string; code: string };
  }
  // Xác nhận đặt phòng / nhắc cọc (Phase 42) kiểm ở hardening-12
  const msgs = (reservationId: string) => ctx.prisma.guestMessage.findMany({ where: { reservationId, kind: { in: ['PRE_ARRIVAL', 'POST_STAY'] } }, orderBy: { channel: 'asc' } });

  beforeAll(async () => {
    process.env.ZALO_APP_ID = 'app';
    process.env.ZALO_APP_SECRET = 'secret';
    process.env.ZALO_REFRESH_TOKEN = 'first-refresh';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
    process.env.WHATSAPP_TOKEN = 'wa-token';
    ctx = await makeApp();
    svc = ctx.app.get(MessagingService);
    svc.zns = new ZnsProvider(ctx.prisma, fakeFetch);
    svc.whatsapp = new WhatsAppProvider(fakeFetch);
    const mk = async (username: string, roles: object[]) => {
      await ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201);
      return client(ctx.app, await login(ctx.app, username, PW));
    };
    fo = await mk('fo.msg', [{ role: 'FRONT_OFFICE', propertyId: P }]);
    mgrGarden = await mk('mgr.msg', [{ role: 'MANAGER', propertyId: P }]);
    foBoutique = await mk('fo.btq.msg', [{ role: 'FRONT_OFFICE', propertyId: 'LE_BOUTIQUE' }]);
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
  });
  afterAll(async () => ctx.app.close());

  it('chuẩn hoá số điện thoại và giờ gửi tin chat', () => {
    expect(vnMobile('0912 345 678')).toBe('84912345678');
    expect(vnMobile('+84 912345678')).toBe('84912345678');
    expect(vnMobile('0281234567')).toBeNull(); // máy bàn
    expect(e164('+49 151 2345 6789')).toBe('4915123456789');
    expect(e164('151 2345 6789')).toBeNull(); // thiếu mã nước
    // 22:30 giờ VN → 8:00 sáng hôm sau; 10:00 giờ VN gửi ngay; email luôn gửi ngay
    expect(inSendingWindow('ZNS', new Date('2026-12-10T15:30:00Z')).toISOString()).toBe('2026-12-11T01:00:00.000Z');
    expect(inSendingWindow('WHATSAPP', new Date('2026-12-10T03:00:00Z')).toISOString()).toBe('2026-12-10T03:00:00.000Z');
    expect(inSendingWindow('EMAIL', new Date('2026-12-10T15:30:00Z')).toISOString()).toBe('2026-12-10T15:30:00.000Z');
  });

  it('trước ngày đến: khách Việt nhận ZNS + email; ZNS chưa bật mẫu thì bỏ qua, bật rồi gửi lại được', async () => {
    const r = await stay({ fullName: 'Ngô Thanh Vân', nationality: 'VN', phone: '0912 345 678', email: 'van@example.com' }, 'CONFIRMED', addDays(bd, 1), addDays(bd, 3));
    const noon = new Date(`${bd}T05:00:00Z`); // 12:00 giờ VN
    await svc.plan(noon, P);
    let m = await msgs(r.id);
    expect(m.map((x) => [x.channel, x.status, x.recipient])).toEqual([
      ['ZNS', 'SKIPPED', '84912345678'],
      ['EMAIL', 'QUEUED', 'van@example.com'],
    ]);
    expect(m[0].error).toMatch(/Chưa bật mẫu/);
    await svc.plan(noon, P); // chạy lại không tạo trùng
    expect(await ctx.prisma.guestMessage.count({ where: { reservationId: r.id, kind: 'PRE_ARRIVAL' } })).toBe(2);

    const sent = await svc.dispatch(noon, P);
    expect(sent.sent).toBeGreaterThanOrEqual(1);
    expect((await msgs(r.id)).find((x) => x.channel === 'EMAIL')).toMatchObject({ status: 'SENT', attempts: 1 });

    // Bật mẫu ZNS chung: quản lý một cơ sở không sửa được, admin sửa được; biến lạ bị từ chối
    const tpl = (await ctx.http().get('/api/message-templates').expect(200)).body.find((t: { kind: string; channel: string }) => t.kind === 'PRE_ARRIVAL' && t.channel === 'ZNS');
    await mgrGarden.patch(`/api/message-templates/${tpl.id}`).send({ providerTemplate: '312345', isActive: true }).expect(403);
    await ctx.http().patch(`/api/message-templates/${tpl.id}`).send({ isActive: true }).expect(400);
    await ctx.http().patch(`/api/message-templates/${tpl.id}`).send({ providerTemplate: '312345', isActive: true }).expect(200);
    await ctx.http().post('/api/message-templates').send({ kind: 'PRE_ARRIVAL', channel: 'EMAIL', language: 'vi', propertyId: P, subject: 'Chào {{ten_khach}}', body: 'x' }).expect(400);

    // Token Zalo hết hạn (-216) → tự làm mới bằng refresh token rồi gửi lại
    znsReply = (n) => (n === 1 ? { error: -216, message: 'Access token is invalid' } : { error: 0, message: 'Success', data: { msg_id: 'zns-1' } });
    await foBoutique.post(`/api/guest-messages/${m[0].id}/retry`).expect(403);
    const retried = (await fo.post(`/api/guest-messages/${m[0].id}/retry`).expect(200)).body;
    expect(retried.status).toBe(inSendingWindow('ZNS', new Date()).getTime() > Date.now() ? 'QUEUED' : 'SENT');
    if (retried.status === 'QUEUED') await svc.dispatch(new Date(Date.now() + 86_400_000), P);
    m = await msgs(r.id);
    expect(m[0]).toMatchObject({ channel: 'ZNS', status: 'SENT', providerId: 'zns-1' });
    const zns = calls.filter((c) => c.url.includes('business.openapi'));
    expect(JSON.parse(zns.at(-1)!.body)).toMatchObject({ phone: '84912345678', template_id: '312345', template_data: { guest_name: 'Ngô Thanh Vân', reservation_code: r.code } });
    expect(zns.at(-1)!.headers.access_token).toBe('new-access');
    expect(await ctx.prisma.zaloToken.findUniqueOrThrow({ where: { id: 'oa' } })).toMatchObject({ refreshToken: 'new-refresh' });
  });

  it('khách quốc tế: WhatsApp với tham số đặt tên, email tiếng Anh', async () => {
    const tpl = (await ctx.http().get('/api/message-templates').expect(200)).body.find((t: { kind: string; channel: string }) => t.kind === 'PRE_ARRIVAL' && t.channel === 'WHATSAPP');
    await ctx.http().patch(`/api/message-templates/${tpl.id}`).send({ providerTemplate: 'pre_arrival_en', isActive: true }).expect(200);
    const spy = jest.spyOn(svc.email, 'send');
    const r = await stay({ fullName: 'Lena Fischer', nationality: 'DE', phone: '+49 151 2345 6789', email: 'lena@example.de' }, 'CONFIRMED', addDays(bd, 2), addDays(bd, 5), 'G03');
    await svc.run(new Date(`${bd}T05:00:00Z`), P);
    const m = await msgs(r.id);
    expect(m.map((x) => [x.channel, x.status, x.language])).toEqual([['WHATSAPP', 'SENT', 'en'], ['EMAIL', 'SENT', 'en']]);
    const wa = JSON.parse(calls.filter((c) => c.url.includes('graph.facebook.com')).at(-1)!.body);
    expect(wa).toMatchObject({ to: '4915123456789', type: 'template', template: { name: 'pre_arrival_en', language: { code: 'en' } } });
    expect(wa.template.components[0].parameters).toEqual(expect.arrayContaining([{ type: 'text', parameter_name: 'guest_name', text: 'Lena Fischer' }]));
    const mail = spy.mock.calls.find((c) => c[0] === 'lena@example.de')!;
    expect(mail[1]).toBe(`We look forward to welcoming you on ${addDays(bd, 2).split('-').reverse().join('/')}`);
    spy.mockRestore();
  });

  it('sau khi đi: chưa đồng ý thì không gửi; đồng ý thì gửi email kèm link khảo sát', async () => {
    const no = await stay({ fullName: 'Khách Không Đồng Ý', email: 'no@example.com' }, 'CHECKED_OUT', addDays(bd, -2), bd, 'G04');
    const yes = await stay({ fullName: 'Trần Minh Châu', email: 'chau@example.com' }, 'CHECKED_OUT', addDays(bd, -3), addDays(bd, -1), 'G04');
    await ctx.prisma.guest.update({ where: { id: yes.guestId }, data: { consentAt: new Date() } });
    const spy = jest.spyOn(svc.email, 'send');
    await svc.run(new Date(), P);
    expect(await msgs(no.id)).toMatchObject([{ channel: 'EMAIL', status: 'SKIPPED', error: expect.stringMatching(/đồng ý/) }]);
    await fo.post(`/api/guest-messages/${(await msgs(no.id))[0].id}/retry`).expect(409);
    expect(await msgs(yes.id)).toMatchObject([{ channel: 'EMAIL', status: 'SENT', kind: 'POST_STAY' }]);
    const survey = await ctx.prisma.staySurvey.findUniqueOrThrow({ where: { reservationId: yes.id } });
    expect(spy.mock.calls.find((c) => c[0] === 'chau@example.com')![2]).toContain(`https://stay.lecollection.test/survey/${survey.token}`);
    spy.mockRestore();

    // Khảo sát công khai
    const v = await ctx.anon().get(`/api/survey/${survey.token}`).expect(200);
    expect(v.body).toMatchObject({ property: { id: P }, submitted: false, expired: false });
    expect(JSON.stringify(v.body)).not.toContain('Châu');
    await ctx.anon().post(`/api/survey/${survey.token}`).send({ rating: 0 }).expect(400);
    const s = await ctx.anon().post(`/api/survey/${survey.token}`).send({ rating: 3, recommend: 5, comment: 'Phòng ồn, ăn sáng ngon' }).expect(200);
    expect(s.body).toMatchObject({ thanks: true, needsAttention: true });
    await ctx.anon().post(`/api/survey/${survey.token}`).send({ rating: 5 }).expect(409);
    await ctx.anon().get('/api/survey/khong-hop-le').expect(404);

    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const list = (await fo.get(`/api/properties/${P}/surveys?from=${addDays(today, -1)}&to=${addDays(today, 1)}`).expect(200)).body;
    expect(list.summary).toMatchObject({ responses: 1, average: 3, nps: -100, unhandled: 1 });
    await foBoutique.get(`/api/properties/${P}/surveys?from=${today}&to=${today}`).expect(403);
    await fo.post(`/api/surveys/${list.items[0].id}/handle`).send({ note: 'Đã gọi xin lỗi, tặng voucher' }).expect(200);
    await fo.post(`/api/surveys/${list.items[0].id}/handle`).send({ note: 'lần hai' }).expect(409);

    // Hết hạn
    await ctx.prisma.staySurvey.update({ where: { id: survey.id }, data: { submittedAt: null, expiresAt: new Date(Date.now() - 1000) } });
    await ctx.anon().post(`/api/survey/${survey.token}`).send({ rating: 5 }).expect(410);
  });

  it('hộp thư đi che bớt số điện thoại/email; lễ tân cơ sở khác không xem được', async () => {
    const ob = (await fo.get(`/api/properties/${P}/guest-messages`).expect(200)).body;
    expect(ob.channels).toEqual({ ZNS: true, WHATSAPP: true, EMAIL: true });
    expect(ob.summary.SENT).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(ob.items)).not.toContain('van@example.com');
    expect(ob.items.find((i: { channel: string; guest: string }) => i.channel === 'ZNS' && i.guest === 'Ngô Thanh Vân').recipient).toBe('8491****678');
    await foBoutique.get(`/api/properties/${P}/guest-messages`).expect(403);
    await fo.post(`/api/properties/${P}/messaging/run`).expect(403);
    await mgrGarden.post(`/api/properties/${P}/messaging/run`).expect(200);
  });
});
