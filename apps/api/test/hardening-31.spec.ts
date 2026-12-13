import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { MessagingService } from '../src/messaging/messaging.service';
import { NoShowService } from '../src/reservations/noshow.service';
import { QaService } from '../src/qa/qa.service';
import { client, login, makeApp } from './helpers';

const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'lcpms-media-h31-'));
process.env.MEDIA_DIR = MEDIA;
const L = 'LE_LODGE';
const G = 'LE_GARDEN';
const B = 'LE_BOUTIQUE';
const PW = 'MatKhau@123';
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

function png(seed = 1) {
  const p = new PNG({ width: 4, height: 4 });
  for (let i = 0; i < 16; i++) p.data.set([(i * 9 + seed * 31) % 256, 40, 120, 255], i * 4);
  return PNG.sync.write(p);
}

/** Gia cố đợt 31 (Phase 117–120): đóng kênh OTA theo công suất, rủi ro không đến + bán vượt theo dự báo, kiểm định chất lượng + CAPA, thiệt hại gián đoạn */
describe('Gia cố đợt 31', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const prevProb = process.env.NOSHOW_PROB_HIGH_PCT;
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const freeRooms = async (p: string, ci: string, co: string, n: number, roomTypeId?: string) =>
    ctx.prisma.room.findMany({ where: { propertyId: p, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, ...(roomTypeId ? { roomTypeId } : {}), nights: { none: { night: { gte: toDbDate(ci), lt: toDbDate(co) } } } }, orderBy: { number: 'asc' }, take: n });

  beforeAll(async () => {
    process.env.NOSHOW_PROB_HIGH_PCT = '50';
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h31.rm', 'MANAGER', L);
    await u('h31.fol', 'FRONT_OFFICE', L);
    await u('h31.sal', 'SALES', L);
    await u('h31.fog', 'FRONT_OFFICE', G);
    await u('h31.mgg', 'MANAGER', G);
    await u('h31.mgb', 'MANAGER', B);
    await u('h31.mgb2', 'MANAGER', B);
    await u('h31.hkb', 'HOUSEKEEPING', B);
    await u('h31.ac', 'ACCOUNTANT', null);
  });
  afterAll(async () => {
    if (prevProb === undefined) delete process.env.NOSHOW_PROB_HIGH_PCT;
    else process.env.NOSHOW_PROB_HIGH_PCT = prevProb;
    fs.rmSync(MEDIA, { recursive: true, force: true });
    await ctx.app.close();
  });

  it('P117: kênh hoa hồng cao bị đóng / hạn chế khi công suất đạt ngưỡng, lễ tân nhập từ kênh đóng phải ghi lý do, công suất giảm thì mở lại', async () => {
    const rm = await as('h31.rm');
    const fo = await as('h31.fol');
    const sal = await as('h31.sal');
    const bd = await bdOf(L);
    const N = addDays(bd, 40);

    // hoa hồng kênh: chỉ OTA / đại lý, chỉ quản lý / kinh doanh
    await fo.put(`/api/properties/${L}/channels/commission`).send({ name: 'Booking.com', commissionBp: 1800 }).expect(403);
    await rm.put(`/api/properties/${L}/channels/commission`).send({ name: 'Website', commissionBp: 1500 }).expect(400);
    await rm.put(`/api/properties/${L}/channels/commission`).send({ name: 'Booking.com', commissionBp: 1800 }).expect(200);
    await sal.put(`/api/properties/${L}/channels/commission`).send({ name: 'Agoda', commissionBp: 1200 }).expect(200);
    const ch = (await rm.get(`/api/properties/${L}/channels`).expect(200)).body as { name: string; tier: string }[];
    expect(ch.find((c) => c.name === 'Booking.com')?.tier).toBe('HIGH');
    expect(ch.find((c) => c.name === 'Agoda')?.tier).toBe('MEDIUM');

    // quy tắc: ≥ 60% đóng kênh hoa hồng từ 15%, hạn chế ở tối thiểu 3 đêm với kênh từ 10%
    await rm.post(`/api/properties/${L}/channel-throttle/rules`).send({ occupancyPct: 60, minCommissionBp: 1500, action: 'MIN_STAY' }).expect(400);
    await rm.post(`/api/properties/${L}/channel-throttle/rules`).send({ occupancyPct: 60, minCommissionBp: 1500, action: 'CLOSE', horizonDays: 90 }).expect(201);
    await rm.post(`/api/properties/${L}/channel-throttle/rules`).send({ occupancyPct: 60, minCommissionBp: 1000, action: 'MIN_STAY', minStay: 3, horizonDays: 90 }).expect(201);

    // lấp công suất đêm N tới ≥ 60%
    const board0 = (await rm.get(`/api/properties/${L}/channel-throttle?from=${N}&to=${addDays(N, 1)}`).expect(200)).body;
    const rooms = board0.rooms as number;
    const need = Math.ceil((rooms * 60) / 100);
    const base = await freeRooms(L, N, addDays(N, 1), need);
    expect(base).toHaveLength(need);
    const baseRes = (await fo.post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Đoàn lấp phòng' }, checkIn: N, checkOut: addDays(N, 1), channel: 'DIRECT', rooms: base.map((r) => ({ roomId: r.id, ratePerNight: '1500000' })) }).expect(201)).body;
    const scan = (await rm.post(`/api/properties/${L}/channel-throttle/scan`).expect(201)).body;
    expect(scan.opened.map((o: { channel: string; stayDate: string; action: string }) => `${o.channel}|${o.stayDate}|${o.action}`)).toEqual(expect.arrayContaining([`Booking.com|${N}|CLOSE`, `Agoda|${N}|MIN_STAY`]));
    expect(scan.opened.some((o: { channel: string }) => ['Website', 'WEB', 'DIRECT', 'Walk-in'].includes(o.channel))).toBe(false); // kênh trực tiếp không bao giờ bị đóng
    const board = (await rm.get(`/api/properties/${L}/channel-throttle?from=${N}&to=${addDays(N, 1)}`).expect(200)).body;
    const bkg = board.toApply.find((c: { channel: string; stayDate: string }) => c.channel === 'Booking.com' && c.stayDate === N);
    expect(bkg).toMatchObject({ action: 'CLOSE', thresholdPct: 60, commissionBp: 1800 });
    await fo.post(`/api/properties/${L}/channel-throttle/applied`).send({ ids: [bkg.id], kind: 'CLOSE' }).expect(403);
    await rm.post(`/api/properties/${L}/channel-throttle/applied`).send({ ids: [bkg.id], kind: 'CLOSE' }).expect(201);
    await rm.post(`/api/properties/${L}/channel-throttle/applied`).send({ ids: [bkg.id], kind: 'CLOSE' }).expect(409);

    // nhập đặt phòng từ kênh đang đóng / hạn chế
    const [spare] = await freeRooms(L, N, addDays(N, 3), 1);
    const resv = (channel: string, co: string, extra: Record<string, unknown> = {}) => ({ propertyId: L, guest: { fullName: `Khách ${channel}` }, checkIn: N, checkOut: co, channel, rooms: [{ roomId: spare.id, ratePerNight: '1500000' }], ...extra });
    const e1 = await fo.post('/api/reservations').send(resv('Agoda', addDays(N, 1))).expect(409);
    expect(e1.body.code).toBe('CHANNEL_CLOSED');
    const agoda3 = (await fo.post('/api/reservations').send(resv('Agoda', addDays(N, 3))).expect(201)).body; // đủ 3 đêm: không vi phạm
    expect(agoda3.channelLeak).toBe(false);
    await fo.post(`/api/reservations/${agoda3.id}/cancel`).send({ reason: 'Khách đổi kế hoạch' }).expect(201);
    expect((await fo.post('/api/reservations').send(resv('Booking.com', addDays(N, 1))).expect(409)).body.code).toBe('CHANNEL_CLOSED');
    await fo.post('/api/reservations').send(resv('Booking.com', addDays(N, 1), { channelClosureReason: 'abc' })).expect(400);
    const leak = (await fo.post('/api/reservations').send(resv('Booking.com', addDays(N, 1), { channelClosureReason: 'OTA bán trước khi đóng trên kênh' })).expect(201)).body;
    expect(leak.channelLeak).toBe(true);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'reservation.channel_leak', entityId: leak.id } })).toBe(1);
    const b2 = (await rm.get(`/api/properties/${L}/channel-throttle?from=${N}&to=${addDays(N, 1)}`).expect(200)).body;
    expect(b2.leaks.map((r: { id: string }) => r.id)).toContain(leak.id);

    // công suất giảm (dưới ngưỡng trừ khoảng đệm): mở lại; kênh đã đóng trên OneCMS phải mở lại tay
    await fo.post(`/api/reservations/${leak.id}/cancel`).send({ reason: 'Khách huỷ đặt phòng' }).expect(201);
    await fo.post(`/api/reservations/${baseRes.id}/cancel`).send({ reason: 'Đoàn huỷ chuyến đi' }).expect(201);
    const lift = (await rm.post(`/api/properties/${L}/channel-throttle/scan`).expect(201)).body;
    expect(lift.lifted.map((l: { channel: string; stayDate: string }) => `${l.channel}|${l.stayDate}`)).toEqual(expect.arrayContaining([`Booking.com|${N}`, `Agoda|${N}`]));
    const b3 = (await rm.get(`/api/properties/${L}/channel-throttle?from=${N}&to=${addDays(N, 1)}`).expect(200)).body;
    expect(b3.toLift.map((c: { id: string }) => c.id)).toEqual([bkg.id]);
    expect(b3.toApply.filter((c: { stayDate: string }) => c.stayDate === N)).toHaveLength(0);
    await rm.post(`/api/properties/${L}/channel-throttle/applied`).send({ ids: [bkg.id], kind: 'LIFT' }).expect(201);
    // lịch đã mở lại không sửa được nữa
    await expect(ctx.prisma.channelClosure.update({ where: { id: bkg.id }, data: { status: 'OPEN' } })).rejects.toThrow(/CHANNEL_CLOSURE/);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'rm.channel_throttle', propertyId: L } })).toBeGreaterThanOrEqual(2);
  });

  it('P118: điểm rủi ro không đến, gọi xác nhận lại khách rủi ro cao; bán vượt không quá số dự kiến không đến và phải có kế hoạch chuyển khách theo cụm', async () => {
    const fo = await as('h31.fog');
    const mg = await as('h31.mgg');
    const a = ctx.http();
    const bd = await bdOf(G);

    // 1. khách OTA chưa trả gì, đến ngày mai: rủi ro cao
    const [r0] = await freeRooms(G, addDays(bd, 1), addDays(bd, 2), 1);
    const res = (await fo.post('/api/reservations').send({ propertyId: G, guest: { fullName: 'Khách rủi ro', email: 'ruiro.h31@example.com' }, checkIn: addDays(bd, 1), checkOut: addDays(bd, 2), channel: 'Booking.com', rooms: [{ roomId: r0.id, ratePerNight: '1200000' }] }).expect(201)).body;
    const risk = (await fo.get(`/api/reservations/${res.id}/no-show-risk`).expect(200)).body;
    expect(risk).toMatchObject({ applicable: true, guarantee: 'NONE', tier: 'HIGH', reconfirmStatus: null });
    expect(risk.factors.map((f: { key: string }) => f.key)).toEqual(expect.arrayContaining(['guarantee', 'channel', 'lead']));
    const list = (await fo.get(`/api/properties/${G}/arrivals/risk?from=${bd}&to=${addDays(bd, 3)}`).expect(200)).body;
    expect(list.rows[0]).toMatchObject({ id: res.id, tier: 'HIGH' });
    expect(list.summary.high).toBeGreaterThanOrEqual(1);

    // 2. quét: tạo việc gọi xác nhận lại (một lần), tin nhắn mẫu xin xác nhận (mẫu đang tắt thì ghi bỏ qua)
    const noshow = ctx.app.get(NoShowService);
    expect((await noshow.scan(G)).codes).toContain(res.code);
    await noshow.scan(G);
    expect(await ctx.prisma.reservationReconfirmation.count({ where: { reservationId: res.id } })).toBe(1);
    await ctx.app.get(MessagingService).plan(new Date(), G);
    const msg = await ctx.prisma.guestMessage.findFirstOrThrow({ where: { reservationId: res.id, kind: 'RECONFIRM_REQUEST' } });
    expect(msg).toMatchObject({ status: 'SKIPPED', milestone: addDays(bd, 1) });

    // 3. kết quả gọi: không liên lạc được cần ghi chú; xác nhận thì trừ điểm, không đổi lại được
    await fo.post(`/api/reservations/${res.id}/reconfirm`).send({ outcome: 'NO_RESPONSE' }).expect(400);
    await fo.post(`/api/reservations/${res.id}/reconfirm`).send({ outcome: 'NO_RESPONSE', note: 'Gọi 2 lần, email chưa trả lời' }).expect(201);
    const ok = (await fo.post(`/api/reservations/${res.id}/reconfirm`).send({ outcome: 'CONFIRMED', note: 'Khách nghe máy, vẫn đến' }).expect(201)).body;
    expect(ok.risk.score).toBe(risk.score - 30);
    expect(ok.risk.reconfirmStatus).toBe('CONFIRMED');
    await fo.post(`/api/reservations/${res.id}/reconfirm`).send({ outcome: 'NO_RESPONSE', note: 'Gọi lại lần nữa' }).expect(409);
    await expect(ctx.prisma.reservationReconfirmation.update({ where: { reservationId_checkIn: { reservationId: res.id, checkIn: toDbDate(addDays(bd, 1)) } }, data: { status: 'PENDING' } })).rejects.toThrow(/RECONFIRM/);

    // 4. bán vượt: cần kế hoạch chuyển khách trước
    const N = addDays(bd, 20);
    const types = await ctx.prisma.roomType.findMany({ where: { propertyId: G, isSellable: true }, select: { id: true, rooms: { where: { isActive: true, kind: { not: 'WHOLE_VILLA' } }, select: { id: true } } } });
    const t = types.sort((x, y) => y.rooms.length - x.rooms.length)[0];
    expect(t.rooms.length).toBeGreaterThanOrEqual(2);
    const lim = (limit: number) => ({ roomTypeId: t.id, from: N, to: addDays(N, 1), limit, reason: 'Mùa cao điểm' });
    expect((await mg.post(`/api/properties/${G}/overbook-limits`).send(lim(1)).expect(409)).body.code).toBe('WALK_PLAN_REQUIRED');
    // kế hoạch: cơ sở chị em chưa thuộc cụm mà mình không quản lý thì không gán được
    await fo.put(`/api/properties/${G}/walk-plan`).send({ cluster: 'PHU_QUOC', sisters: [{ propertyId: B }] }).expect(403);
    expect((await mg.put(`/api/properties/${G}/walk-plan`).send({ cluster: 'PHU_QUOC', sisters: [{ propertyId: B }] }).expect(409)).body.code).toBe('WALK_CLUSTER_MISMATCH');
    await a.put(`/api/properties/${G}/walk-plan`).send({ cluster: 'PHU_QUOC', sisters: [{ propertyId: G }] }).expect(400);
    await a.put(`/api/properties/${G}/walk-plan`).send({ cluster: 'phu quoc', sisters: [] }).expect(400);
    await a.put(`/api/properties/${G}/walk-plan`).send({ cluster: 'PHU_QUOC', sisters: [{ propertyId: B }, { propertyId: L, note: 'Xa hơn 20 phút' }] }).expect(200);
    const plan = (await fo.get(`/api/properties/${G}/walk-plan`).expect(200)).body;
    expect(plan).toMatchObject({ cluster: 'PHU_QUOC', sisters: [{ propertyId: B, rank: 1 }, { propertyId: L, rank: 2 }] });
    expect((await ctx.prisma.property.findUniqueOrThrow({ where: { id: B } })).cluster).toBe('PHU_QUOC');

    // chưa có khách rủi ro đêm N: dự kiến không đến 0 phòng → không mở bán vượt được
    expect((await mg.post(`/api/properties/${G}/overbook-limits`).send(lim(1)).expect(409)).body.code).toBe('OVERBOOK_ABOVE_NOSHOW_FORECAST');
    const two = t.rooms.slice(0, 2);
    await fo.post('/api/reservations').send({ propertyId: G, guest: { fullName: 'Đoàn OTA chưa cọc' }, checkIn: N, checkOut: addDays(N, 1), channel: 'Booking.com', rooms: two.map((r) => ({ roomId: r.id, ratePerNight: '1000000' })) }).expect(201);
    await mg.post(`/api/properties/${G}/overbook-limits`).send(lim(1)).expect(201);
    const board = (await fo.get(`/api/properties/${G}/overbook?from=${N}&to=${addDays(N, 1)}`).expect(200)).body;
    expect(board.noShowCap).toBe(true);
    const night = board.roomTypes.find((x: { id: string }) => x.id === t.id).nights[0];
    expect(night).toMatchObject({ limit: 1, cushion: 1, effectiveLimit: 1, left: 1 });
    const ob = (name: string) => ({ propertyId: G, guest: { fullName: name }, checkIn: N, checkOut: addDays(N, 1), roomTypeId: t.id, rooms: 1, reason: 'Khách quen, hết phòng' });
    const over = (await a.post('/api/reservations/overbook').send(ob('Khách bán vượt')).expect(201)).body;
    await a.post('/api/reservations/overbook').send(ob('Khách bán vượt 2')).expect(409);

    // 5. chuyển khách theo thứ tự ưu tiên của cụm
    const opts = (await fo.get(`/api/reservations/${over.id}/walk-options`).expect(200)).body;
    expect(opts.options.map((o: { propertyId: string }) => o.propertyId)).toEqual([B, L]);
    expect(opts.firstWithRooms).toBe(B);
    const walk = (extra: Record<string, unknown>) => ({ destination: 'Cơ sở nhận khách', reason: 'Hết phòng thật', compensation: '500000', ...extra });
    expect((await mg.post(`/api/reservations/${over.id}/walk`).send(walk({ destinationPropertyId: 'LE_JARDIN' })).expect(409)).body.code).toBe('WALK_NOT_IN_PLAN');
    expect((await mg.post(`/api/reservations/${over.id}/walk`).send(walk({})).expect(409)).body.code).toBe('WALK_PRIORITY_SKIPPED');
    expect((await mg.post(`/api/reservations/${over.id}/walk`).send(walk({ destinationPropertyId: L, skipReason: 'ngắn' })).expect(409)).body.code).toBe('WALK_PRIORITY_SKIPPED');
    await mg.post(`/api/reservations/${over.id}/walk`).send(walk({ destinationPropertyId: L, skipReason: 'Khách muốn ở gần bến tàu hơn' })).expect(201);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: over.id } })).walkedToPropertyId).toBe(L);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'reservation.walk', entityId: over.id } });
    expect(log.after).toMatchObject({ skipped: [B], skipReason: 'Khách muốn ở gần bến tàu hơn' });
  });

  it('P119: kiểm định chất lượng theo khu có trọng số và ảnh; dưới 85 điểm tự tạo phiếu khắc phục có hạn; người khác kiểm lại; điểm vào KPI quản lý cơ sở', async () => {
    const mg = await as('h31.mgb');
    const mg2 = await as('h31.mgb2');
    const hk = await as('h31.hkb');
    const a = ctx.http();
    const qa = ctx.app.get(QaService);

    const tpls = (await hk.get('/api/qa/templates').expect(200)).body;
    const brand = tpls.find((t: { code: string }) => t.code === 'LC-BRAND');
    expect(brand.items).toHaveLength(21);
    expect(new Set(brand.items.map((i: { zone: string }) => i.zone))).toEqual(new Set(['LOBBY', 'GUESTROOM', 'LANDSCAPE', 'SPA', 'FNB', 'LAUNDRY']));
    const mini = { code: 'QA-H31', name: 'Bộ kiểm thử H31', items: [{ zone: 'LOBBY', code: 'A1', label: 'Sảnh sạch sẽ', weight: 3 }, { zone: 'GUESTROOM', code: 'A2', label: 'Ga gối trắng sạch', weight: 1, photoRequired: true }, { zone: 'SPA', code: 'A3', label: 'Phòng xông hơi sạch', weight: 2 }] };
    await mg.post('/api/qa/templates').send(mini).expect(403);
    await a.post('/api/qa/templates').send({ ...mini, items: [mini.items[0], { ...mini.items[1], code: 'A1' }] }).expect(400);
    await a.post('/api/qa/templates').send({ ...mini, items: [{ ...mini.items[0], zone: 'BAR' }] }).expect(400);
    const tpl = (await a.post('/api/qa/templates').send(mini).expect(201)).body;

    // lượt kiểm: chỉ quản lý; nháp bỏ được
    await hk.post(`/api/properties/${B}/qa/audits`).send({ templateId: tpl.id }).expect(403);
    await mg.post(`/api/properties/${B}/qa/audits`).send({ templateId: tpl.id, auditDate: addDays(vnToday(), 1) }).expect(400);
    const draft = (await mg.post(`/api/properties/${B}/qa/audits`).send({ templateId: tpl.id }).expect(201)).body;
    await mg.post(`/api/qa/audits/${draft.id}/discard`).expect(201);
    await mg.get(`/api/qa/audits/${draft.id}`).expect(404);

    const au = (await mg.post(`/api/properties/${B}/qa/audits`).send({ templateId: tpl.id }).expect(201)).body;
    const d0 = (await mg.get(`/api/qa/audits/${au.id}`).expect(200)).body;
    const item = (code: string) => d0.items.find((i: { code: string }) => i.code === code).id as string;
    // bộ tiêu chuẩn đã dùng thì không sửa tiêu chí
    await expect(ctx.prisma.qaTemplateItem.updateMany({ where: { templateId: tpl.id }, data: { weight: 5 } })).rejects.toThrow(/QA_TEMPLATE_LOCKED/);

    const up = async (u: ReturnType<typeof client>, seed: number) => (await u.post(`/api/properties/${B}/qa/photos`).attach('file', png(seed), 'a.png').expect(201)).body.photoId as string;
    const p1 = await up(mg, 1);
    const p2 = await up(mg, 2);
    await mg.put(`/api/qa/audits/${au.id}/scores`).send({ items: [{ id: item('A1'), score: 95 }, { id: item('A2'), score: 60 }, { id: item('A3'), notApplicable: true }] }).expect(200);
    await mg.put(`/api/qa/audits/${au.id}/scores`).send({ items: [{ id: item('A3'), notApplicable: true, score: 50 }] }).expect(400);
    await mg.put(`/api/qa/audits/${au.id}/scores`).send({ items: [{ id: item('A1'), score: 101 }] }).expect(400);
    expect((await mg.post(`/api/qa/audits/${au.id}/submit`).expect(400)).body.message).toContain('Cần ảnh');
    await mg.put(`/api/qa/audits/${au.id}/scores`).send({ items: [{ id: item('A2'), photoId: p1 }] }).expect(200);
    expect((await mg.post(`/api/qa/audits/${au.id}/submit`).expect(400)).body.message).toContain('ghi phát hiện');
    await mg.put(`/api/qa/audits/${au.id}/scores`).send({ items: [{ id: item('A2'), note: 'Gối phòng 203 ố vàng' }] }).expect(200);
    const sub = (await mg.post(`/api/qa/audits/${au.id}/submit`).expect(201)).body;
    expect(sub).toMatchObject({ score: 86.3, capasCreated: 1 }); // (95×3 + 60×1) / 4, tiêu chí không áp dụng bỏ ra
    await mg.put(`/api/qa/audits/${au.id}/scores`).send({ items: [{ id: item('A1'), score: 100 }] }).expect(409);
    await expect(ctx.prisma.qaAuditItem.update({ where: { id: item('A1') }, data: { score: 100 } })).rejects.toThrow(/QA_AUDIT_IMMUTABLE/);
    // ảnh kiểm tra là riêng tư
    await ctx.http().get(`/api/public/media/${p1}`).expect(404);

    const capas = (await hk.get(`/api/properties/${B}/qa/capas`).expect(200)).body;
    const c = capas.rows.find((x: { auditId: string }) => x.auditId === au.id);
    expect(c).toMatchObject({ zone: 'GUESTROOM', score: 60, severity: 'MAJOR', status: 'OPEN', dueDate: addDays(vnToday(), 7), finding: 'Gối phòng 203 ố vàng' });

    // khắc phục: đủ nguyên nhân, cách sửa, cách phòng ngừa, ảnh sau sửa
    const fix = { rootCause: 'Giặt sai nhiệt độ, hoá chất cũ', correctiveAction: 'Thay toàn bộ vỏ gối phòng 203', preventiveAction: 'Kiểm hoá chất giặt hằng tuần', evidencePhotoId: p2 };
    await hk.post(`/api/qa/capas/${c.id}/resolve`).send({ ...fix, rootCause: 'ngắn' }).expect(400);
    await hk.post(`/api/qa/capas/${c.id}/resolve`).send(fix).expect(201);
    await hk.post(`/api/qa/capas/${c.id}/verify`).expect(403);
    await mg.post(`/api/qa/capas/${c.id}/reopen`).send({ note: 'Còn 2 gối ố ở phòng 204' }).expect(201);
    expect((await ctx.prisma.capaAction.findUniqueOrThrow({ where: { id: c.id } })).reopenCount).toBe(1);
    await mg.post(`/api/qa/capas/${c.id}/resolve`).send({ ...fix, evidencePhotoId: await up(mg, 3) }).expect(201);
    expect((await mg.post(`/api/qa/capas/${c.id}/verify`).expect(409)).body.code).toBe('CAPA_SELF_VERIFY');
    await mg2.post(`/api/qa/capas/${c.id}/verify`).expect(201);
    await mg2.post(`/api/qa/capas/${c.id}/reopen`).send({ note: 'Mở lại sau khi đã đạt' }).expect(409);
    await expect(ctx.prisma.capaAction.update({ where: { id: c.id }, data: { reopenNote: 'x' } })).rejects.toThrow(/CAPA_IMMUTABLE/);

    // phiếu quá hạn: báo một lần
    const au2 = (await mg2.post(`/api/properties/${B}/qa/audits`).send({ templateId: tpl.id }).expect(201)).body;
    const d2 = (await mg2.get(`/api/qa/audits/${au2.id}`).expect(200)).body;
    const p4 = await up(mg2, 4);
    await mg2.put(`/api/qa/audits/${au2.id}/scores`).send({ items: d2.items.map((i: { id: string; code: string }) => (i.code === 'A3' ? { id: i.id, score: 40, note: 'Sàn phòng xông hơi trơn trượt', photoId: p4 } : { id: i.id, score: 90, photoId: p4 })) }).expect(200);
    expect((await mg2.post(`/api/qa/audits/${au2.id}/submit`).expect(201)).body.capasCreated).toBe(1);
    const late = new Date(Date.now() + 5 * 86_400_000);
    await qa.scanOverdue(late);
    await qa.scanOverdue(late);
    const c2 = await ctx.prisma.capaAction.findFirstOrThrow({ where: { auditId: au2.id } });
    expect(c2.severity).toBe('CRITICAL');
    expect(c2.overdueAlertedAt).not.toBeNull();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'qa.capa_overdue', entityId: c2.id } })).toBe(1);

    // toàn chuỗi và KPI quản lý cơ sở
    const ov = (await mg.get('/api/qa/overview').expect(200)).body;
    expect(ov.properties.map((p: { propertyId: string }) => p.propertyId)).toEqual([B]);
    expect(ov.properties[0]).toMatchObject({ audits90: 2, openCapas: 1 });
    const kpi = (await mg.get(`/api/properties/${B}/kpi?month=${vnToday().slice(0, 7)}`).expect(200)).body;
    const gm = kpi.rows.find((r: { username: string; department: string }) => r.username === 'h31.mgb' && r.department === 'GM');
    expect(gm.departmentLabel).toBe('Quản lý cơ sở');
    const avg = Math.round(((86.3 + Number((await ctx.prisma.qaAudit.findUniqueOrThrow({ where: { id: au2.id } })).score)) / 2) * 10) / 10;
    expect(gm.metrics.find((m: { key: string }) => m.key === 'qaScore').value).toBe(avg);
  });

  it('P120: bản tin bão / dừng tàu / mất điện có nguồn, người khác xác minh; báo cáo thiệt hại gián đoạn gom huỷ miễn phí, giá hỗ trợ, chi phí điện tăng; xuất file', async () => {
    const fo = await as('h31.fog');
    const mg = await as('h31.mgg');
    const ac = await as('h31.ac');
    const bd = await bdOf(G);
    const ev = (await mg.post(`/api/properties/${G}/force-majeure`).send({ kind: 'TYPHOON', title: 'Bão số 6 Phú Quốc', startDate: bd, endDate: addDays(bd, 2), distressRate: '300000', creditDays: 180, reason: 'Cảng và sân bay Phú Quốc đóng cửa theo lệnh tỉnh' }).expect(201)).body;
    const [r1] = await freeRooms(G, bd, addDays(bd, 1), 1);
    const resv = (await fo.post('/api/reservations').send({ propertyId: G, guest: { fullName: 'Khách kẹt bão H31' }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: r1.id, ratePerNight: '1000000' }] }).expect(201)).body;
    await fo.post(`/api/reservations/${resv.id}/cancel`).send({ reason: 'Chuyến bay bị huỷ do bão số 6', feeAmount: '0', forceMajeureEventId: ev.id }).expect(201);

    // bản tin
    const start = `${bd}T06:00:00+07:00`;
    const adv = { kind: 'TYPHOON_ALERT', title: 'Tin bão khẩn cấp cơn bão số 6', level: 'Cấp độ rủi ro 4', source: 'Trung tâm Dự báo KTTV quốc gia', reference: 'Tin số 12/KTTV', startsAt: start, endsAt: `${addDays(bd, 2)}T18:00:00+07:00`, forceMajeureEventId: ev.id };
    await ac.post(`/api/properties/${G}/disruptions`).send(adv).expect(403);
    await fo.post(`/api/properties/${G}/disruptions`).send({ ...adv, source: 'x' }).expect(400);
    await fo.post(`/api/properties/${G}/disruptions`).send({ ...adv, endsAt: `${addDays(bd, -1)}T06:00:00+07:00` }).expect(400);
    await fo.post(`/api/properties/${G}/disruptions`).send({ ...adv, outageHours: '3' }).expect(400);
    const a1 = (await fo.post(`/api/properties/${G}/disruptions`).send(adv).expect(201)).body;
    const a2 = (await mg.post(`/api/properties/${G}/disruptions`).send({ kind: 'GRID_OUTAGE', title: 'Mất điện lưới toàn đảo', source: 'Điện lực Phú Quốc', reference: 'TB 45/ĐLPQ', startsAt: `${bd}T10:00:00+07:00`, outageHours: '5.5' }).expect(201)).body;
    const a3 = (await fo.post(`/api/properties/${G}/disruptions`).send({ kind: 'FERRY_SUSPENSION', title: 'Dừng tàu cao tốc Rạch Giá', source: 'Cảng vụ Kiên Giang', reference: 'TB 7/CVKG', startsAt: start }).expect(201)).body;

    // xác minh: quản lý, không tự xác minh bản mình ghi
    await fo.post(`/api/disruptions/${a1.id}/verify`).expect(403);
    expect((await mg.post(`/api/disruptions/${a2.id}/verify`).expect(409)).body.code).toBe('DISRUPTION_SELF_VERIFY');
    await mg.post(`/api/disruptions/${a1.id}/verify`).expect(201);
    await mg.post(`/api/disruptions/${a1.id}/verify`).expect(409);
    expect((await fo.post(`/api/disruptions/${a1.id}/link`).send({ forceMajeureEventId: null }).expect(409)).body.code).toBe('DISRUPTION_VERIFIED');
    await fo.post(`/api/disruptions/${a1.id}/void`).send({ reason: 'Ghi nhầm bản tin khác' }).expect(403); // bản đã xác minh: cần quyền xác minh
    await fo.post(`/api/disruptions/${a3.id}/void`).send({ reason: 'ngắn' }).expect(400);
    await fo.post(`/api/disruptions/${a3.id}/void`).send({ reason: 'Ghi nhầm cảng, sẽ ghi lại' }).expect(201);
    await expect(ctx.prisma.disruptionAdvisory.update({ where: { id: a1.id }, data: { title: 'Sửa sau khi xác minh' } })).rejects.toThrow(/DISRUPTION_IMMUTABLE/);
    await expect(ctx.prisma.disruptionAdvisory.delete({ where: { id: a3.id } })).rejects.toThrow(/DISRUPTION_IMMUTABLE/);

    // điện tăng so với kỳ gốc 28 ngày (bình quân 100.000 đ/ngày)
    await ctx.prisma.utilityReading.createMany({
      data: [
        { propertyId: G, meter: 'ELECTRIC', meterCode: 'H31', readingDate: toDbDate(addDays(bd, -20)), reading: 1000, amount: 2_800_000n },
        { propertyId: G, meter: 'ELECTRIC', meterCode: 'H31', readingDate: toDbDate(addDays(bd, 1)), reading: 1200, amount: 900_000n },
      ],
    });

    await fo.get(`/api/properties/${G}/business-interruption?eventId=${ev.id}`).expect(403);
    await ac.get(`/api/properties/${G}/business-interruption`).expect(400);
    const rep = (await ac.get(`/api/properties/${G}/business-interruption?eventId=${ev.id}`).expect(200)).body;
    expect(rep).toMatchObject({ from: bd, to: addDays(bd, 2), days: 3, outageHours: 5.5, unverifiedAdvisories: 1 });
    expect(rep.events).toEqual([expect.objectContaining({ id: ev.id, verified: true })]);
    expect(rep.advisories.map((x: { id: string }) => x.id).sort()).toEqual([a1.id, a2.id].sort()); // bản đã huỷ không tính
    expect(rep.verified).toMatchObject({ waivedFees: '1000000', lostRoomRevenue: '1000000', reservations: 1 });
    expect(rep.utilities.find((u: { meterCode: string }) => u.meterCode === 'H31')).toMatchObject({ actual: '900000', baseline: '300000', surge: '600000' });
    expect(rep.utilitySurge).toBe('600000');

    const csv = await ac.get(`/api/properties/${G}/business-interruption/export?eventId=${ev.id}&format=csv`).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('Doanh thu phòng mất');
    expect(csv.text).toContain('Tin số 12/KTTV');
    const xlsx = await ac.get(`/api/properties/${G}/business-interruption/export?eventId=${ev.id}&format=xlsx`).buffer(true).expect(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'export.download', entityId: 'THIET_HAI_GIAN_DOAN' } })).toBe(2);
  });
});
