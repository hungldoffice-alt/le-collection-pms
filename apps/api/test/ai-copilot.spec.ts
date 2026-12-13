import { addDays, fromDbDate } from '@lc/shared';
import { AiGatewayService } from '../src/ai/gateway.service';
import type { AiAdapter, AiChatRequest, AiChatResponse, AiToolCall } from '../src/ai/providers';
import { client, login, makeApp } from './helpers';

const G = 'LE_GARDEN';
const L = 'LE_LODGE';
/** Cơ sở tính token: Le Harmony, để không đụng số liệu AI của Garden / Lodge mà ai-suite.spec kiểm (nhật ký AI chỉ ghi thêm) */
const H = 'LE_HARMONY';
const PW = 'MatKhau@123';
const GUEST = 'Trần Thị Bích Ngọc';

/** Nhà cung cấp giả lập: ghi lại yêu cầu, trả lời theo kịch bản */
class FakeAdapter implements AiAdapter {
  calls: AiChatRequest[] = [];
  script: ((req: AiChatRequest) => AiChatResponse)[] = [];
  fallback: (req: AiChatRequest) => AiChatResponse = () => text('Xong.');
  async chat(req: AiChatRequest): Promise<AiChatResponse> {
    this.calls.push(JSON.parse(JSON.stringify(req)));
    return (this.script.shift() ?? this.fallback)(req);
  }
}
const usage = { input: 2000, output: 200, cached: 0 };
const text = (t: string): AiChatResponse => ({ text: t, toolCalls: [], stop: 'end', model: 'claude-opus-5-5', usage, fallback: false, raw: [{ type: 'text', text: t }] });
let n = 0;
const tools = (...calls: [string, Record<string, unknown>][]): AiChatResponse => {
  const tc: AiToolCall[] = calls.map(([name, input]) => ({ id: `tu_${++n}`, name, input }));
  return { text: '', toolCalls: tc, stop: 'tool_use', model: 'claude-opus-5-5', usage, fallback: false, raw: tc.map((t) => ({ type: 'tool_use', ...t })) };
};
/** Kết quả công cụ (theo tên) trong yêu cầu gửi AI */
const results = (req: AiChatRequest) => {
  const out: Record<string, { content: string; isError?: boolean }[]> = {};
  for (const m of req.messages) if (m.role === 'user') for (const p of m.content) if (p.type === 'tool_result') (out[p.name] ??= []).push({ content: p.content, isError: p.isError });
  return out;
};

/** Bộ AI phần 3 (13/12/2026): trợ lý điều hành Ctrl+J, công cụ chỉ đọc theo quyền người hỏi */
describe('Bộ AI: trợ lý điều hành', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const fake = new FakeAdapter();
  const env = { ...process.env };
  let resCode = '';
  let resId = '';

  beforeAll(async () => {
    delete process.env.AI_PROVIDER;
    delete process.env.AI_API_KEY;
    ctx = await makeApp();
    const u = (username: string, roles: { role: string; propertyId: string }[]) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201);
    await u('cp.mg', [{ role: 'MANAGER', propertyId: G }, { role: 'MANAGER', propertyId: H }]);
    await u('cp.fo', [{ role: 'FRONT_OFFICE', propertyId: G }]);
    await u('cp.ac', [{ role: 'ACCOUNTANT', propertyId: L }]);
    // Một khách đến hôm nay tại Garden, để báo cáo khách đến có tên khách thật
    const bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: G } })).businessDate);
    const room = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: G, isActive: true, roomType: { isSellable: true }, kind: { not: 'WHOLE_VILLA' }, nights: { none: { night: { gte: new Date(`${bd}T00:00:00Z`), lt: new Date(`${addDays(bd, 2)}T00:00:00Z`) } } } }, orderBy: { number: 'desc' } });
    const r = (await ctx.http().post('/api/reservations').send({ propertyId: G, guest: { fullName: GUEST, phone: '0912345678' }, checkIn: bd, checkOut: addDays(bd, 2), rooms: [{ roomId: room.id }] }).expect(201)).body;
    resCode = r.code;
    resId = r.id;
  });
  afterAll(async () => {
    // trả phòng đã giữ cho các bộ kiểm thử khác
    await ctx.http().post(`/api/reservations/${resId}/cancel`).send({ reason: 'Kết thúc kiểm thử trợ lý' });
    process.env = env;
    ctx.app.get(AiGatewayService).useAdapter(null);
    await ctx.app.close();
  });

  it('chưa cấu hình AI: trợ lý không dùng được, có lý do; lễ tân không gọi được', async () => {
    const mg = await as('cp.mg');
    expect((await mg.get('/api/ai/copilot/status').expect(200)).body).toEqual({ available: false, propertyId: null, reason: expect.stringMatching(/Chưa cấu hình AI/) });
    await mg.post('/api/ai/copilot').send({ messages: [{ role: 'user', text: 'Công suất hôm nay?' }] }).expect(503);
    await (await as('cp.fo')).get('/api/ai/copilot/status').expect(403);
    await (await as('cp.fo')).post('/api/ai/copilot').send({ messages: [{ role: 'user', text: 'Công suất?' }] }).expect(403);
  });

  it('bật theo cơ sở: Harmony bật, Garden và Lodge tắt; kế toán Lodge thấy lý do tắt', async () => {
    process.env.AI_PROVIDER = 'anthropic';
    process.env.AI_API_KEY = 'test-key-not-real';
    ctx.app.get(AiGatewayService).useAdapter(fake);
    const mg = await as('cp.mg');
    expect((await mg.get('/api/ai/copilot/status').expect(200)).body.reason).toMatch(/AI đang tắt/);
    await mg.put(`/api/properties/${H}/ai/settings`).send({ enabled: true, ocrMode: 'OFF', copilotEnabled: true, conciergeEnabled: false, dailyTokenCap: null }).expect(200);
    expect((await mg.get('/api/ai/copilot/status').expect(200)).body).toEqual({ available: true, propertyId: H, reason: null });
    expect((await mg.get(`/api/ai/copilot/status?propertyId=${G}`).expect(200)).body).toMatchObject({ available: false, reason: expect.stringMatching(/AI đang tắt/) });
    await mg.post('/api/ai/copilot').send({ propertyId: G, messages: [{ role: 'user', text: 'Công suất?' }] }).expect(503);
    expect((await mg.get(`/api/ai/copilot/status?propertyId=${L}`).expect(200)).body).toMatchObject({ available: false, reason: 'Tài khoản không làm việc ở cơ sở này' });
    expect((await (await as('cp.ac')).get('/api/ai/copilot/status').expect(200)).body).toMatchObject({ available: false, reason: expect.stringMatching(/AI đang tắt/) });
    expect((await mg.get(`/api/properties/${H}/ai/status`).expect(200)).body.copilot).toEqual({ available: true, reason: null });
  });

  it('hỏi đáp: AI gọi công cụ chỉ đọc, nhận số liệu; tên khách chỉ còn chữ cái đầu, số điện thoại bị che; có nhật ký', async () => {
    fake.calls = [];
    fake.script = [
      () => tools(['list_properties', {}], ['operations_snapshot', { propertyId: G }], ['run_report', { report: 'arrivals', propertyId: G }]),
      () => text('Hôm nay Garden có **1** khách đến. Xem [đặt phòng](/reservations).'),
    ];
    const mg = await as('cp.mg');
    const r = (await mg.post('/api/ai/copilot').send({ messages: [{ role: 'user', text: 'Hôm nay Garden có bao nhiêu khách đến? Gọi lại cho tôi số 0987654321' }] }).expect(200)).body;
    expect(r).toMatchObject({ propertyId: H, rounds: 2, incomplete: false, answer: expect.stringContaining('1** khách đến') });
    expect(r.tools.map((t: { name: string; ok: boolean }) => [t.name, t.ok])).toEqual([['list_properties', true], ['operations_snapshot', true], ['run_report', true]]);

    const [first, second] = fake.calls;
    expect(first!.model).toBe('claude-opus-5-5');
    expect(first!.system).toContain(G);
    expect(first!.tools!.map((t) => t.name)).toEqual(expect.arrayContaining(['list_properties', 'operations_snapshot', 'executive_overview', 'run_report', 'search_records']));
    const q = first!.messages[0]!;
    expect(q.role === 'user' && q.content[0]!.type === 'text' && q.content[0]!.text).toMatch(/•••321/);
    expect(JSON.stringify(first!.messages)).not.toContain('0987654321');

    const res = results(second!);
    const props = JSON.parse(res.list_properties![0]!.content);
    expect(props.map((p: { id: string }) => p.id)).toEqual([G, H]);
    const ops = JSON.parse(res.operations_snapshot![0]!.content);
    expect(ops).toMatchObject({ propertyId: G, arrivals: { expected: expect.any(Number) }, roomDefectsOpen: expect.any(Number) });
    expect(ops.arrivals.expected).toBeGreaterThanOrEqual(1);
    const rep = res.run_report![0]!.content;
    expect(rep).toContain('T. T. B. N.');
    expect(rep).toContain(resCode);
    expect(rep).not.toContain(GUEST);
    expect(rep).not.toContain('0912345678');

    const logs = await ctx.prisma.aiUsageLog.findMany({ where: { propertyId: H, feature: 'COPILOT' } });
    expect(logs).toHaveLength(2);
    expect(logs.every((l) => l.status === 'OK' && l.actor === 'cp.mg')).toBe(true);
    expect(logs.reduce((a, l) => a + l.piiRedacted, 0)).toBeGreaterThanOrEqual(1);
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'ai.copilot_ask', actor: 'cp.mg' }, orderBy: { id: 'desc' } });
    expect(JSON.stringify(audit.after)).toContain('run_report');
    expect(JSON.stringify(audit.after)).not.toContain('Gọi lại');
  });

  it('quyền trong công cụ: cơ sở không làm việc, báo cáo không được xem, kỳ quá dài thành lỗi công cụ, không lộ dữ liệu', async () => {
    fake.calls = [];
    fake.script = [
      () => tools(['operations_snapshot', { propertyId: L }], ['run_report', { report: 'flash', propertyId: L }], ['run_report', { report: 'daily-revenue', propertyId: G, from: '2026-01-01', to: '2026-12-01' }], ['run_report', { report: 'khong-co' }], ['search_records', { query: 'zz', kind: 'ALL', propertyId: L }]),
      () => text('Không xem được Lodge.'),
    ];
    const r = (await (await as('cp.mg')).post('/api/ai/copilot').send({ messages: [{ role: 'user', text: 'So sánh Lodge' }] }).expect(200)).body;
    expect(r.tools.map((t: { ok: boolean }) => t.ok)).toEqual([false, false, false, false, false]);
    const res = results(fake.calls[1]!);
    expect(res.operations_snapshot![0]).toEqual({ content: expect.stringMatching(/không làm việc ở cơ sở LE_LODGE/), isError: true });
    expect(res.run_report!.map((x) => x.content)).toEqual([expect.stringMatching(/không làm việc ở cơ sở LE_LODGE/), expect.stringMatching(/Kỳ tối đa 92 ngày/), expect.stringMatching(/Không có báo cáo này/)]);
    expect(res.search_records![0]!.isError).toBe(true);
  });

  it('giới hạn vòng tra cứu: AI cứ gọi công cụ thì dừng ở vòng 6, báo chưa đầy đủ', async () => {
    fake.calls = [];
    fake.script = [];
    fake.fallback = () => tools(['list_properties', {}]);
    const r = (await (await as('cp.mg')).post('/api/ai/copilot').send({ propertyId: H, messages: [{ role: 'user', text: 'Tra mãi' }] }).expect(200)).body;
    fake.fallback = () => text('Xong.');
    expect(r).toMatchObject({ rounds: 6, incomplete: true, answer: expect.stringMatching(/Chưa tra xong/) });
    expect(fake.calls).toHaveLength(6);
    const last = fake.calls[5]!.messages.at(-1)!;
    expect(last.role === 'user' && last.content.some((p) => p.type === 'text' && /lượt tra cứu cuối/.test(p.text))).toBe(true);
  });

  it('hội thoại: giữ lượt trước, bỏ lượt trợ lý đứng đầu, câu hỏi cuối phải là của người hỏi', async () => {
    fake.calls = [];
    fake.script = [() => text('Tháng này doanh thu …')];
    const mg = await as('cp.mg');
    await mg.post('/api/ai/copilot').send({ messages: [{ role: 'assistant', text: 'Chào anh' }, { role: 'user', text: 'Doanh thu?' }, { role: 'assistant', text: 'Cơ sở nào?' }, { role: 'user', text: 'Garden' }] }).expect(200);
    expect(fake.calls[0]!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    await mg.post('/api/ai/copilot').send({ messages: [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }] }).expect(400);
    await mg.post('/api/ai/copilot').send({ messages: [] }).expect(400);
  });

  it('tìm hồ sơ (dùng chung cho MCP): theo quyền từng loại, tên khách rút gọn', async () => {
    const fo = (await (await as('cp.fo')).get(`/api/ai/copilot/search?q=${encodeURIComponent(resCode)}`).expect(200)).body;
    expect(fo.results).toEqual([expect.objectContaining({ kind: 'RESERVATION', code: resCode, guest: 'T. T. B. N.', href: expect.stringMatching(/^\/reservations\//) })]);
    expect(fo.notAllowed).toEqual(expect.arrayContaining(['Đơn mua hàng', 'Hoá đơn công nợ', 'Phiếu kỹ thuật']));
    expect(JSON.stringify(fo)).not.toContain(GUEST);
    const byName = (await (await as('cp.mg')).get(`/api/ai/copilot/search?q=${encodeURIComponent('Bích Ngọc')}&kind=RESERVATION`).expect(200)).body;
    expect(byName.results.map((x: { code: string }) => x.code)).toContain(resCode);
    expect((await (await as('cp.ac')).get(`/api/ai/copilot/search?q=${encodeURIComponent(resCode)}`).expect(200)).body.results).toEqual([]);
    await (await as('cp.fo')).get('/api/ai/copilot/search?q=a').expect(400);
  });

  it('hết giới hạn token trong ngày: 429, không gọi nhà cung cấp', async () => {
    const mg = await as('cp.mg');
    await mg.put(`/api/properties/${H}/ai/settings`).send({ enabled: true, ocrMode: 'OFF', copilotEnabled: true, conciergeEnabled: false, dailyTokenCap: 100 }).expect(200);
    fake.calls = [];
    const r = await mg.post('/api/ai/copilot').send({ messages: [{ role: 'user', text: 'Công suất?' }] }).expect(429);
    expect(r.body.code).toBe('AI_DAILY_BUDGET_EXCEEDED');
    expect(fake.calls).toHaveLength(0);
  });
});
