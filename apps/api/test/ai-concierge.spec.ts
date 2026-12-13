import { addDays, CONCIERGE_ACTOR, fromDbDate } from '@lc/shared';
import { AiConciergeService } from '../src/ai/concierge';
import { AiGatewayService } from '../src/ai/gateway.service';
import { AiProviderError, type AiAdapter, type AiChatRequest, type AiChatResponse, type AiToolCall } from '../src/ai/providers';
import { client, login, makeApp } from './helpers';

process.env.VIETQR_ACCOUNT_NO = '0123456789';
process.env.VIETQR_ACCOUNT_NAME = 'CONG TY LE COLLECTION';

/** Le Boutique: không đụng số liệu AI của Garden / Lodge (ai-suite) và Harmony (ai-copilot); nhật ký AI chỉ ghi thêm */
const B = 'LE_BOUTIQUE';
const G = 'LE_GARDEN';
const PW = 'MatKhau@123';

class FakeAdapter implements AiAdapter {
  calls: AiChatRequest[] = [];
  script: ((req: AiChatRequest) => AiChatResponse)[] = [];
  fallback: (req: AiChatRequest) => AiChatResponse = () => text('Dạ vâng ạ.');
  async chat(req: AiChatRequest): Promise<AiChatResponse> {
    this.calls.push(JSON.parse(JSON.stringify(req)));
    return (this.script.shift() ?? this.fallback)(req);
  }
}
const usage = { input: 1500, output: 120, cached: 0 };
const text = (t: string): AiChatResponse => ({ text: t, toolCalls: [], stop: 'end', model: 'claude-haiku-5-5', usage, fallback: false, raw: [{ type: 'text', text: t }] });
let n = 0;
const tools = (...calls: [string, Record<string, unknown>][]): AiChatResponse => {
  const tc: AiToolCall[] = calls.map(([name, input]) => ({ id: `tu_${++n}`, name, input }));
  return { text: '', toolCalls: tc, stop: 'tool_use', model: 'claude-haiku-5-5', usage, fallback: false, raw: tc.map((t) => ({ type: 'tool_use', ...t })) };
};
const results = (req: AiChatRequest) => {
  const out: Record<string, { content: string; isError?: boolean }[]> = {};
  for (const m of req.messages) if (m.role === 'user') for (const p of m.content) if (p.type === 'tool_result') (out[p.name] ??= []).push({ content: p.content, isError: p.isError });
  return out;
};

/** Bộ AI phần 4 (13/12/2026): lễ tân AI trên hộp thư khách */
describe('Bộ AI: lễ tân AI trên hộp thư khách', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let svc: AiConciergeService;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const fake = new FakeAdapter();
  const env = { ...process.env };
  let bd = '';
  let ci = '';
  let co = '';
  const holdIds: string[] = [];

  const start = async (body: Record<string, unknown>) => {
    const r = (await ctx.anon().post('/api/webchat/start').send({ propertyId: B, name: 'Chị Mai Test', consent: true, ...body }).expect(201)).body as { token: string; conversationId: string };
    await svc.drain();
    return r;
  };
  const say = async (token: string, t: string) => {
    await ctx.anon().post(`/api/webchat/${token}/messages`).send({ text: t }).expect(201);
    await svc.drain();
  };
  const msgs = (conversationId: string) => ctx.prisma.guestConversationMessage.findMany({ where: { conversationId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const convo = (id: string) => ctx.prisma.guestConversation.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    delete process.env.AI_PROVIDER;
    delete process.env.AI_API_KEY;
    process.env.WEBCHAT_START_LIMIT = '50';
    ctx = await makeApp();
    svc = ctx.app.get(AiConciergeService);
    const u = (username: string, roles: { role: string; propertyId: string }[]) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201);
    await u('cg.mg', [{ role: 'MANAGER', propertyId: B }]);
    await u('cg.fo', [{ role: 'FRONT_OFFICE', propertyId: B }]);
    await u('cg.hk', [{ role: 'HOUSEKEEPING', propertyId: B }]);
    await u('cg.fog', [{ role: 'FRONT_OFFICE', propertyId: G }]);
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: B } })).businessDate);
    ci = addDays(bd, 213);
    co = addDays(ci, 2);
  });
  afterAll(async () => {
    const fo = await as('cg.fo');
    for (const id of holdIds) await fo.post(`/api/soft-holds/${id}/release`).send({ reason: 'Kết thúc kiểm thử lễ tân AI' });
    process.env = env;
    ctx.app.get(AiGatewayService).useAdapter(null);
    await ctx.app.close();
  });

  it('chưa bật: khách nhắn không có AI trả lời; không bật AI tay được', async () => {
    const s = await start({ text: 'Còn phòng không ạ?' });
    expect((await msgs(s.conversationId)).map((m) => m.direction)).toEqual(['IN']);
    const fo = await as('cg.fo');
    expect((await fo.get(`/api/guest-conversations/${s.conversationId}/ai-mode`).expect(200)).body).toMatchObject({ mode: 'HUMAN', available: false, reason: expect.stringMatching(/Chưa cấu hình AI/) });
    expect((await fo.post(`/api/guest-conversations/${s.conversationId}/ai-mode`).send({ mode: 'AI' }).expect(409)).body.code).toBe('AI_CONCIERGE_OFF');
    await fo.post(`/api/guest-conversations/${s.conversationId}/ai-mode`).send({ mode: 'ROBOT' }).expect(400);
    await (await as('cg.hk')).get(`/api/guest-conversations/${s.conversationId}/ai-mode`).expect(403);
    await (await as('cg.fog')).get(`/api/guest-conversations/${s.conversationId}/ai-mode`).expect(404);
    await (await as('cg.fog')).get(`/api/properties/${B}/ai-concierge`).expect(404);
  });

  it('bật ở cơ sở: AI tra phòng trống, trả lời kèm câu giới thiệu là AI; tin khách đã che số điện thoại, không gửi tên khách', async () => {
    process.env.AI_PROVIDER = 'anthropic';
    process.env.AI_API_KEY = 'test-key-not-real';
    ctx.app.get(AiGatewayService).useAdapter(fake);
    const mg = await as('cg.mg');
    await mg.put(`/api/properties/${B}/ai/settings`).send({ enabled: true, ocrMode: 'OFF', copilotEnabled: false, conciergeEnabled: true, dailyTokenCap: null }).expect(200);
    expect((await (await as('cg.fo')).get(`/api/properties/${B}/ai-concierge`).expect(200)).body).toEqual({ on: true, reason: null });
    expect((await mg.get(`/api/properties/${B}/ai/status`).expect(200)).body.concierge).toEqual({ available: true, reason: null });

    fake.calls = [];
    fake.script = [() => tools(['check_availability', { checkIn: ci, checkOut: co, adults: 2 }]), () => text('Dạ, ngày đó còn phòng Deluxe ạ.')];
    const s = await start({ text: `Từ ${ci} ở 2 đêm cho 2 người còn phòng không? Gọi tôi số 0987654321`, phone: '0912000111' });
    const m = await msgs(s.conversationId);
    expect(m.map((x) => [x.direction, x.sentBy])).toEqual([['IN', null], ['OUT', CONCIERGE_ACTOR]]);
    expect(m[1]!.body).toMatch(/^Xin chào, em là trợ lý ảo \(AI\) của .+\n\nDạ, ngày đó còn phòng Deluxe ạ\.$/);

    expect(fake.calls).toHaveLength(2);
    const [first, second] = fake.calls;
    expect(first!.model).toBe('claude-haiku-5-5');
    expect(first!.system).toContain('Hệ thống đã có tên khách');
    expect(first!.tools!.map((t) => t.name)).toEqual(['check_availability', 'hold_room', 'handoff_to_agent']);
    const all = JSON.stringify(fake.calls);
    expect(all).not.toContain('0987654321');
    expect(all).toContain('•••321');
    expect(all).not.toContain('Chị Mai Test');
    const avail = results(second!).check_availability![0]!;
    expect(avail.isError).toBeFalsy();
    const body = JSON.parse(avail.content) as { nights: number; roomTypes: { roomTypeId: string; ratePerNightVnd: string; roomsLeft: string; maxAdults: number }[] };
    expect(body.nights).toBe(2);
    expect(body.roomTypes.length).toBeGreaterThan(0);
    expect(body.roomTypes.every((t) => t.maxAdults >= 2 && /^\d{1,3}(\.\d{3})*$/.test(t.ratePerNightVnd))).toBe(true);
    expect(JSON.stringify(body)).not.toContain('images');

    const c = await convo(s.conversationId);
    expect(c).toMatchObject({ status: 'WAITING', unread: 0, assignedTo: null, aiModeBy: null });
    // lượt đầu ghi số chỗ đã che, lượt sau (sau công cụ) ghi 0
    const logs = await ctx.prisma.aiUsageLog.findMany({ where: { propertyId: B, feature: 'CONCIERGE', actor: `guest:${s.conversationId}` }, orderBy: { createdAt: 'asc' } });
    expect(logs.map((l) => [l.status, l.piiRedacted, l.model])).toEqual([['OK', 1, 'claude-haiku-5-5'], ['OK', 0, 'claude-haiku-5-5']]);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'ai.concierge_reply', entityId: s.conversationId } })).toBe(1);

    // Khách đặt: AI giữ phòng, hệ thống gửi tin mã cọc, AI xác nhận ngắn (không lặp câu giới thiệu)
    const roomTypeId = body.roomTypes[0]!.roomTypeId;
    fake.calls = [];
    fake.script = [() => tools(['hold_room', { roomTypeId, checkIn: ci, checkOut: co, adults: 2 }]), () => text('Em đã giữ phòng cho chị trong 15 phút ạ.')];
    await say(s.token, 'Ok chị đặt phòng đó nhé');
    const m2 = (await msgs(s.conversationId)).slice(2);
    expect(m2.map((x) => [x.direction, x.sentBy])).toEqual([['IN', null], ['OUT', CONCIERGE_ACTOR], ['OUT', CONCIERGE_ACTOR]]);
    expect(m2[1]!.body).toMatch(/đang giữ phòng .+\/pay\//);
    expect(m2[2]!.body).toBe('Em đã giữ phòng cho chị trong 15 phút ạ.');
    const hold = await ctx.prisma.softHold.findFirstOrThrow({ where: { conversationId: s.conversationId }, include: { reservation: { include: { guest: true } } } });
    holdIds.push(hold.id);
    expect(hold).toMatchObject({ status: 'ACTIVE', createdBy: CONCIERGE_ACTOR, propertyId: B });
    expect(hold.reservation).toMatchObject({ status: 'TENTATIVE', adults: 2 });
    expect(hold.reservation.guest?.fullName).toBe('Chị Mai Test');
    const held = JSON.parse(results(fake.calls[1]!).hold_room![0]!.content);
    expect(held).toMatchObject({ held: true, reservationCode: hold.reservation.code, messageSentToGuest: true });

    // Giữ phòng lần hai trong cùng cuộc trò chuyện: công cụ báo lỗi cho AI, không giữ thêm
    fake.calls = [];
    fake.script = [() => tools(['hold_room', { roomTypeId, checkIn: ci, checkOut: co, adults: 2 }]), () => text('Dạ chị đang có một phòng giữ chờ cọc ạ.')];
    await say(s.token, 'Giữ thêm 1 phòng nữa');
    const again = results(fake.calls[1]!).hold_room![0]!;
    expect(again).toMatchObject({ isError: true, content: expect.stringMatching(/đang có một phòng giữ chờ cọc/) });
    expect(await ctx.prisma.softHold.count({ where: { conversationId: s.conversationId } })).toBe(1);

    // Ngày sai, quá số đêm: công cụ báo lỗi, AI không thấy dữ liệu
    fake.calls = [];
    fake.script = [() => tools(['check_availability', { checkIn: addDays(bd, -1), checkOut: bd }], ['check_availability', { checkIn: ci, checkOut: addDays(ci, 40) }], ['check_availability', { checkIn: 'mai', checkOut: 'kia' }]), () => text('Dạ chị cho em ngày khác ạ.')];
    await say(s.token, 'Hôm qua còn phòng không?');
    expect(results(fake.calls[1]!).check_availability!.map((r) => [r.isError, r.content])).toEqual([
      [true, expect.stringMatching(/Ngày đến đã qua/)],
      [true, expect.stringMatching(/Ở trên 30 đêm/)],
      [true, expect.stringMatching(/YYYY-MM-DD/)],
    ]);
  });

  it('khách xin gặp nhân viên: chuyển ngay, không gọi AI; nhân viên bật lại AI thì AI trả lời tin còn chờ; nhân viên trả lời tay thì AI dừng', async () => {
    fake.calls = [];
    fake.script = [() => text('Dạ em chào chị ạ.')];
    const s = await start({ text: 'Chào bạn' });
    expect(fake.calls).toHaveLength(1);
    fake.calls = [];
    await say(s.token, 'Cho tôi gặp nhân viên');
    expect(fake.calls).toHaveLength(0);
    const m = await msgs(s.conversationId);
    expect(m.slice(-2).map((x) => [x.direction, x.body])).toEqual([
      ['OUT', 'Em đã chuyển cho nhân viên lễ tân, nhân viên sẽ trả lời quý khách trong ít phút.'],
      ['NOTE', 'Lễ tân AI chuyển cho nhân viên: Khách xin gặp nhân viên'],
    ]);
    expect(await convo(s.conversationId)).toMatchObject({ aiMode: 'HUMAN', aiModeBy: 'ai-handoff', status: 'OPEN', unread: 1, aiHandoffReason: 'Khách xin gặp nhân viên' });
    const fo = await as('cg.fo');
    expect((await fo.get(`/api/guest-conversations/${s.conversationId}/ai-mode`).expect(200)).body).toMatchObject({ mode: 'HUMAN', explicit: true, by: 'ai-handoff', handoffReason: 'Khách xin gặp nhân viên', available: true });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'ai.concierge_handoff', entityId: s.conversationId } })).toBe(1);

    // Đang ở nhân viên: khách nhắn tiếp, AI im
    await say(s.token, 'Alo?');
    expect(fake.calls).toHaveLength(0);

    // Nhân viên bật lại AI: AI trả lời tin "Alo?" còn chờ
    fake.script = [() => text('Dạ em đây ạ, chị cần gì ạ?')];
    expect((await fo.post(`/api/guest-conversations/${s.conversationId}/ai-mode`).send({ mode: 'AI' }).expect(201)).body).toMatchObject({ mode: 'AI', by: 'cg.fo', handoffReason: null });
    await svc.drain();
    expect(fake.calls).toHaveLength(1);
    expect((await msgs(s.conversationId)).at(-1)).toMatchObject({ direction: 'OUT', sentBy: CONCIERGE_ACTOR, body: 'Dạ em đây ạ, chị cần gì ạ?' });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'ai.concierge_mode', entityId: s.conversationId } })).toBe(1);

    // Nhân viên trả lời tay: chuyển sang nhân viên, AI thôi trả lời
    await fo.post(`/api/guest-conversations/${s.conversationId}/reply`).send({ text: 'Chào chị, em là Hoa ở lễ tân.' }).expect(201);
    expect(await convo(s.conversationId)).toMatchObject({ aiMode: 'HUMAN', aiModeBy: 'cg.fo', assignedTo: 'cg.fo' });
    fake.calls = [];
    await say(s.token, 'Cảm ơn em');
    expect(fake.calls).toHaveLength(0);

    // Đánh dấu xong: lần sau khách nhắn, theo lại công tắc cơ sở (AI)
    await fo.post(`/api/guest-conversations/${s.conversationId}/status`).send({ status: 'CLOSED' }).expect(201);
    expect(await convo(s.conversationId)).toMatchObject({ aiModeBy: null });
    fake.script = [() => text('Dạ em chào chị ạ.')];
    await say(s.token, 'Mình hỏi thêm chút');
    expect(fake.calls).toHaveLength(1);
  });

  it('AI tự chuyển nhân viên (huỷ đặt phòng cũ); AI lỗi hoặc hết giới hạn token: chuyển nhân viên kèm câu cố định', async () => {
    fake.calls = [];
    fake.script = [() => tools(['handoff_to_agent', { reason: 'Khách muốn huỷ đặt phòng cũ, số 0901234567' }]), () => text('Dạ em chuyển chị sang bạn lễ tân ạ.')];
    const s = await start({ text: 'Tôi muốn huỷ đặt phòng tháng sau' });
    const m = await msgs(s.conversationId);
    expect(m.map((x) => x.direction)).toEqual(['IN', 'OUT', 'NOTE']);
    expect(m[1]!.body).toMatch(/Dạ em chuyển chị sang bạn lễ tân ạ\.$/);
    expect(m[2]!.body).toBe('Lễ tân AI chuyển cho nhân viên: Khách muốn huỷ đặt phòng cũ, số •••567');
    expect(await convo(s.conversationId)).toMatchObject({ aiMode: 'HUMAN', aiModeBy: 'ai-handoff', status: 'OPEN' });

    // Nhà cung cấp lỗi
    fake.calls = [];
    fake.script = [() => { throw new AiProviderError('AI_AUTH', 'Sai khoá', false); }];
    const s2 = await start({ text: 'Có đưa đón sân bay không?' });
    expect((await msgs(s2.conversationId)).map((x) => [x.direction, x.body])).toEqual([
      ['IN', 'Có đưa đón sân bay không?'],
      ['OUT', 'Em đã chuyển cho nhân viên lễ tân, nhân viên sẽ trả lời quý khách trong ít phút.'],
      ['NOTE', 'Lễ tân AI chuyển cho nhân viên: AI không trả lời được (AI_AUTH)'],
    ]);

    // Hết giới hạn token trong ngày
    const mg = await as('cg.mg');
    await mg.put(`/api/properties/${B}/ai/settings`).send({ enabled: true, ocrMode: 'OFF', copilotEnabled: false, conciergeEnabled: true, dailyTokenCap: 1000 }).expect(200);
    fake.calls = [];
    const s3 = await start({ text: 'Giờ nhận phòng?' });
    expect(fake.calls).toHaveLength(0);
    expect((await msgs(s3.conversationId)).at(-1)!.body).toBe('Lễ tân AI chuyển cho nhân viên: Cơ sở đã hết giới hạn AI hôm nay');

    // Tắt lễ tân AI ở cơ sở: cuộc đã bật AI tay cũng thôi trả lời
    await mg.put(`/api/properties/${B}/ai/settings`).send({ enabled: true, ocrMode: 'OFF', copilotEnabled: false, conciergeEnabled: false, dailyTokenCap: null }).expect(200);
    const fo = await as('cg.fo');
    await fo.post(`/api/guest-conversations/${s.conversationId}/ai-mode`).send({ mode: 'AI' }).expect(409);
    await say(s.token, 'Alo');
    expect(fake.calls).toHaveLength(0);
    expect((await fo.get(`/api/guest-conversations/${s.conversationId}/ai-mode`).expect(200)).body).toMatchObject({ mode: 'HUMAN', available: false, reason: expect.stringMatching(/Lễ tân AI đang tắt/) });
  });
});
