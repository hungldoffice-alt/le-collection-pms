import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { BriefingService } from '../src/bi/briefing.service';
import { IdRetentionService } from '../src/guests/id-retention';
import { MaintenanceService } from '../src/maintenance/maintenance.service';
import { makeApp } from './helpers';

process.env.SMTP_URL = 'json'; // gửi thư giả lập, không ra ngoài
const P = 'LE_LODGE';
const DAY = 864e5;

/** Gia cố đợt 26 (Phase 97–100): yêu cầu dữ liệu cá nhân, sức khoẻ thiết bị, bản tin sáng, .env.example */
describe('Gia cố đợt 26', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => {
    ctx = await makeApp();
  });
  afterAll(async () => ctx.app.close());

  it('P97: ghi số giấy tờ tự đóng dấu thời điểm; xoá quá hạn đánh dấu đã xoá', async () => {
    const g = await ctx.prisma.guest.create({ data: { fullName: 'Khách H26 giấy tờ', idType: 'CCCD', idNumber: '079000000126' } });
    expect(g.idVerifiedAt).toBeTruthy();
    const u = await ctx.http().patch(`/api/guests/${g.id}`).send({ idNumber: '079000000127' });
    if (u.status < 300) expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g.id } })).idVerifiedBy).toBeTruthy();
    const r = await ctx.app.get(IdRetentionService).purge({ days: 180, apply: true, actor: 'test', now: new Date(Date.now() + 400 * DAY) });
    expect(r.guests).toBeGreaterThanOrEqual(1);
    const after = await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g.id } });
    expect(after.idNumber).toBeNull();
    expect(after.idPurgedAt).toBeTruthy();
    expect(after.idVerifiedAt).toBeTruthy();
  });

  it('P97: yêu cầu xoá có hạn 72 giờ, hoàn tất thì ẩn danh, đóng rồi không sửa được', async () => {
    const g = await ctx.prisma.guest.create({ data: { fullName: 'Khách H26 xin xoá', phone: '0900000126', email: 'h26@example.com' } });
    const req = (await ctx.http().post('/api/privacy/requests').send({ guestId: g.id, kind: 'ERASURE', channel: 'EMAIL', note: 'Email ngày 12/12' }).expect(201)).body;
    expect(new Date(req.dueAt).getTime() - new Date(req.requestedAt).getTime()).toBe(72 * 3_600_000);
    const list = (await ctx.http().get('/api/privacy/requests?status=OPEN').expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === req.id)).toMatchObject({ overdue: false, guestName: 'Khách H26 xin xoá' });
    await ctx.http().post(`/api/privacy/requests/${req.id}/complete`).send({ resultNote: 'ok' }).expect(400);
    await ctx.http().post(`/api/privacy/requests/${req.id}/complete`).send({ resultNote: 'Đã ẩn danh, báo khách qua email' }).expect(200);
    const after = await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g.id } });
    expect(after.anonymizedAt).toBeTruthy();
    expect(after.phone).toBeNull();
    await ctx.http().post(`/api/privacy/requests/${req.id}/reject`).send({ resultNote: 'Thử từ chối lại' }).expect(409);
    await expect(ctx.prisma.privacyRequest.update({ where: { id: req.id }, data: { resultNote: 'sửa lại kết quả' } })).rejects.toThrow(/PRIVACY_REQUEST_IMMUTABLE/);
    await expect(ctx.prisma.privacyRequest.delete({ where: { id: req.id } })).rejects.toThrow(/PRIVACY_REQUEST_IMMUTABLE/);
    // rút đồng ý: bỏ consentAt; từ chối phải có lý do
    const g2 = await ctx.prisma.guest.create({ data: { fullName: 'Khách H26 rút đồng ý', consentAt: new Date() } });
    const r2 = (await ctx.http().post('/api/privacy/requests').send({ guestId: g2.id, kind: 'WITHDRAW_CONSENT', channel: 'PHONE' }).expect(201)).body;
    await ctx.http().post(`/api/privacy/requests/${r2.id}/complete`).send({ resultNote: 'Đã bỏ đồng ý nhận tin' }).expect(200);
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g2.id } })).consentAt).toBeNull();
  });

  it('P98: thiết bị dưới 60 điểm tự mở một phiếu kiểm tra; hoàn tất cập nhật ngày bảo dưỡng', async () => {
    const now = new Date();
    const a = await ctx.prisma.asset.create({
      data: {
        code: `H26-CH-${Date.now() % 100000}`, name: 'Chiller khu A', kind: 'FIXED_TANGIBLE', propertyId: P, assetAccount: '211', accumAccount: '2141', expenseAccount: '6274',
        cost: 500_000_000n, months: 60, startMonth: '2023-01', acquiredOn: new Date(now.getTime() - 4 * 365 * DAY), source: 'OPENING',
        isCritical: true, equipmentType: 'HVAC_CHILLER', serviceIntervalDays: 90, lastServicedAt: new Date(now.getTime() - 200 * DAY),
      },
    });
    await expect(ctx.prisma.asset.update({ where: { id: a.id }, data: { equipmentType: 'TOASTER' } })).rejects.toThrow();
    // hai lần hỏng gần đây
    for (const t of ['Không mát', 'Kêu to']) await ctx.http().post(`/api/properties/${P}/work-orders`).send({ assetId: a.id, kind: 'CORRECTIVE', title: t }).expect(201);
    const h = (await ctx.http().get(`/api/properties/${P}/equipment-health`).expect(200)).body.find((x: { assetId: string }) => x.assetId === a.id);
    expect(h.faults90).toBe(2);
    expect(h.score).toBeLessThan(60);
    expect(h.serviceOverdue).toBe(true);
    const svc = ctx.app.get(MaintenanceService);
    const s1 = await svc.scan('test', P);
    expect(s1.created).toBeGreaterThanOrEqual(1);
    expect((await svc.scan('test', P)).created).toBe(0);
    const wo = await ctx.prisma.workOrder.findFirstOrThrow({ where: { assetId: a.id, kind: 'PREVENTIVE_INSPECTION', status: 'OPEN' } });
    expect(wo.healthScore).toBe(h.score);
    await expect(ctx.prisma.workOrder.create({ data: { propertyId: P, assetId: a.id, kind: 'PREVENTIVE_INSPECTION', title: 'trùng', openedBy: 'x' } })).rejects.toThrow();
    await ctx.http().post(`/api/properties/${P}/work-orders/${wo.id}/start`).expect(200);
    await ctx.http().post(`/api/properties/${P}/work-orders/${wo.id}/complete`).send({ resultNote: 'Vệ sinh dàn, nạp gas, chạy thử ổn' }).expect(200);
    const after = await ctx.prisma.asset.findUniqueOrThrow({ where: { id: a.id } });
    expect(Date.now() - after.lastServicedAt!.getTime()).toBeLessThan(2 * DAY);
    const h2 = (await ctx.http().get(`/api/properties/${P}/equipment-health`).expect(200)).body.find((x: { assetId: string }) => x.assetId === a.id);
    expect(h2.score).toBeGreaterThan(h.score);
    await ctx.http().post(`/api/properties/${P}/work-orders/${wo.id}/cancel`).send({ resultNote: 'huỷ phiếu đã xong' }).expect(409);
  });

  it('P99: bản tin sáng có chỉ tiêu, cờ đỏ, và chỉ gửi một lần mỗi ngày', async () => {
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    const y = new Date(Date.parse(today) - DAY).toISOString().slice(0, 10);
    await ctx.http().put('/api/bi/revenue-targets').send({ propertyId: P, month: y.slice(0, 7), amount: '310000000' }).expect(200);
    await ctx.http().put('/api/bi/revenue-targets').send({ propertyId: P, month: '2026-13', amount: '1' }).expect(400);
    const room = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true } });
    await ctx.prisma.room.update({ where: { id: room.id }, data: { hkStatus: 'OUT_OF_ORDER', oosReason: 'Hỏng điều hoà', oosUntil: new Date(Date.parse(today) - 3 * DAY) } });
    const b = (await ctx.http().get(`/api/bi/morning-briefing?date=${today}`).expect(200)).body;
    const rev = b.revenue.find((r: { propertyId: string }) => r.propertyId === P);
    expect(BigInt(rev.target)).toBe(310_000_000n / BigInt(new Date(Date.UTC(+y.slice(0, 4), +y.slice(5, 7), 0)).getUTCDate()));
    expect(b.flags.some((f: { kind: string; text: string }) => f.kind === 'OOO_OVERDUE' && f.text.includes(room.number))).toBe(true);
    expect(b.text).toContain('BẢN TIN ĐIỀU HÀNH');
    const svc = ctx.app.get(BriefingService);
    const at = new Date(`${today}T01:00:00Z`); // 08:00 giờ VN
    expect((await svc.sendIfDue(new Date(`${today}T00:00:00Z`))).reason).toBe('not_due');
    expect((await svc.sendIfDue(at)).reason).toBe('not_configured');
    process.env.MORNING_BRIEFING_TO = 'gm@example.com';
    try {
      const r = await svc.sendIfDue(at);
      expect(r.sent).toBe(true);
      expect((await svc.sendIfDue(at)).reason).toBe('already_sent');
    } finally {
      delete process.env.MORNING_BRIEFING_TO;
      await ctx.prisma.room.update({ where: { id: room.id }, data: { hkStatus: 'CLEAN', oosReason: null, oosUntil: null } });
    }
  });

  it('P100: mọi biến môi trường mã nguồn đọc đều có trong deploy/.env.example', () => {
    const out = execFileSync('node', [join(__dirname, '../../../scripts/check-env-example.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    expect(out).toBe('');
  });
});
