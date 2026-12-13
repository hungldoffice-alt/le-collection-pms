import { idBlindIndex } from '@lc/db';
import { addDays, fromDbDate } from '@lc/shared';
import { HrAlertService } from '../src/hr/hr-alert.service';
import { ActingService } from '../src/hr/key-roles';
import { LoyaltyService } from '../src/loyalty/loyalty.service';
import { recheckPromoAtCheckInTx } from '../src/rates/promo-identity';
import { AnomalyService } from '../src/security/anomaly.service';
import { client, login, makeApp, window } from './helpers';

const B = 'LE_BOUTIQUE';
const G = 'LE_GARDEN';
const L = 'LE_LODGE';
const H = 'LE_HARMONY';
const PW = 'MatKhau@123';

/** Gia cố đợt 41 (Phase 157–160): chống lạm dụng khuyến mãi, trần điểm thưởng, truy xuất + thu hồi lô nước, người dự phòng + quyền thay, sổ rủi ro */
describe('Gia cố đợt 41', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);
  /** sửa thẳng dữ liệu bỏ qua trigger (chỉ để dựng tình huống trong kiểm thử) */
  const raw = (sql: string) => ctx.prisma.$transaction([ctx.prisma.$executeRawUnsafe('SET LOCAL session_replication_role = replica'), ctx.prisma.$executeRawUnsafe(sql)]);
  const env: Record<string, string | undefined> = {};
  const setEnv = (k: string, v: string | undefined) => {
    if (!(k in env)) env[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h41.mgg', 'MANAGER', G);
    await u('h41.fog', 'FRONT_OFFICE', G);
    await u('h41.fog2', 'FRONT_OFFICE', G);
    await u('h41.hrg', 'HR', G);
    await u('h41.mgb', 'MANAGER', B);
    await u('h41.fbb', 'FNB', B);
    await u('h41.stl', 'STOREKEEPER', L);
    await u('h41.mgl', 'MANAGER', L);
    await u('h41.fol', 'FRONT_OFFICE', L);
  });
  afterAll(async () => {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await ctx.app.close();
  });

  it('P157: mã khuyến mãi giới hạn đối chiếu số điện thoại / giấy tờ trên mọi lần ở; nhận phòng kiểm lại bằng giấy tờ; tỷ lệ giảm giá tay trong ca', async () => {
    const a = ctx.http();
    const r = (n: number) => ctx.prisma.room.findFirstOrThrow({ where: { propertyId: G, isActive: true }, orderBy: { number: 'asc' }, skip: n });
    await a.post(`/api/properties/${G}/promotions`).send({ code: 'ONCE10', name: 'Giảm 10% mỗi khách một lần', kind: 'PERCENT', valueBp: 1000, redemptionRule: 'BOGUS' }).expect(400);
    const once = (await a.post(`/api/properties/${G}/promotions`).send({ code: 'ONCE10', name: 'Giảm 10% mỗi khách một lần', kind: 'PERCENT', valueBp: 1000, redemptionRule: 'ONCE_PER_GUEST' }).expect(201)).body;
    expect(once.redemptionRule).toBe('ONCE_PER_GUEST');
    await a.post(`/api/properties/${G}/promotions`).send({ code: 'NEW1', name: 'Lần ở đầu tiên', kind: 'AMOUNT', amount: '100000', redemptionRule: 'FIRST_STAY', stackable: true }).expect(201);
    const book = async (guest: Record<string, string>, codes: string[], room: number, status: number) => {
      const w = window(1);
      const roomId = (await r(room)).id;
      return a.post('/api/reservations').send({ propertyId: G, guest, checkIn: w.checkIn, checkOut: w.checkOut, channel: 'DIRECT', rooms: [{ roomId }], promoCodes: codes }).expect(status);
    };
    const r1 = (await book({ fullName: 'Nguyễn Khuyến Mãi', phone: '0901 157 001' }, ['ONCE10'], 0, 201)).body;
    const red = await ctx.prisma.promoRedemption.findFirstOrThrow({ where: { reservationId: r1.id } });
    expect(red).toMatchObject({ code: 'ONCE10', rule: 'ONCE_PER_GUEST', phoneE164: '+84901157001' });
    // hồ sơ khác tên, cùng số điện thoại (viết khác): bị chặn
    const reused = await book({ fullName: 'Nguyen Khuyen Mai B', phone: '+84 901157001' }, ['ONCE10'], 1, 409);
    expect(reused.body.code).toBe('PROMO_IDENTITY_REUSED');
    expect(reused.body.message).toContain(r1.code);
    expect((await book({ fullName: 'Khách không số' }, ['ONCE10'], 1, 400)).body.code).toBe('PROMO_IDENTITY_REQUIRED');
    // lần ở đầu tiên: đã từng ở (trả phòng) với cùng số điện thoại
    const old = (await book({ fullName: 'Khách Cũ', phone: '0901 157 002' }, [], 2, 201)).body;
    await raw(`UPDATE reservations SET status = 'CHECKED_OUT' WHERE id = '${old.id}'`);
    expect((await book({ fullName: 'Khách Cũ Đổi Tên', phone: '0901157002' }, ['NEW1'], 3, 409)).body.code).toBe('PROMO_NOT_FIRST_STAY');
    await book({ fullName: 'Khách Mới Thật', phone: '0901157003' }, ['NEW1'], 3, 201);
    // tắt kiểm soát: chỉ ghi lượt áp
    setEnv('PROMO_IDENTITY_GUARD', 'off');
    const r2 = (await book({ fullName: 'Khách Dùng Lại', phone: '0901157001' }, ['ONCE10'], 1, 201)).body;
    setEnv('PROMO_IDENTITY_GUARD', undefined);
    // nhận phòng: giấy tờ đã xác minh trùng với lượt dùng trước => đánh dấu (không chặn), báo quản lý qua cảnh báo an ninh
    // số giấy tờ mã hoá trong CSDL: lượt áp lưu chỉ mục mù, hồ sơ khách ghi qua Prisma (tự mã hoá)
    await raw(`UPDATE promo_redemptions SET id_number_norm = '${idBlindIndex('079157000001')}' WHERE reservation_id = '${r1.id}'`);
    const g2 = (await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: r2.id } })).guestId;
    await ctx.prisma.guest.update({ where: { id: g2 }, data: { idNumber: '079157000001' } });
    await ctx.prisma.$executeRawUnsafe(`UPDATE guests SET id_verified_at = now() WHERE id = '${g2}'`);
    const flags = await ctx.prisma.$transaction((tx) => recheckPromoAtCheckInTx(tx, r2.id));
    expect(flags).toHaveLength(1);
    expect(flags[0].reason).toContain(r1.code);
    expect((await ctx.prisma.promoRedemption.findFirstOrThrow({ where: { reservationId: r2.id } })).flaggedAt).toBeTruthy();
    expect(await ctx.prisma.$transaction((tx) => recheckPromoAtCheckInTx(tx, r2.id))).toHaveLength(0); // một lần
    await expect(ctx.prisma.promoRedemption.delete({ where: { id: red.id } })).rejects.toThrow(/APPEND_ONLY/);

    // tỷ lệ giảm giá tay của thu ngân trong ca
    setEnv('PROMO_CONCENTRATION_MIN_SETTLED', '4');
    const anomaly = ctx.app.get(AnomalyService);
    await anomaly.scan(5000);
    const opened = new Date(Date.now() - 3600_000);
    const sh = await ctx.prisma.cashierShift.create({ data: { propertyId: G, username: 'h41.fog', openedAt: opened, businessDate: new Date(`${await bdOf(G)}T00:00:00Z`) } });
    const at = new Date(Date.now() - 1800_000);
    const logs = [
      ...['f1', 'f2', 'f3', 'f4'].map((x) => ({ actor: 'h41.fog', propertyId: G, action: 'fnb.check.settle', entity: 'fnb_check', entityId: `00000000-0000-4000-8000-0000000000${x === 'f1' ? '01' : x === 'f2' ? '02' : x === 'f3' ? '03' : '04'}`, at })),
      { actor: 'h41.fog', propertyId: G, action: 'fnb.check.discount', entity: 'fnb_check', entityId: '00000000-0000-4000-8000-000000000001', at },
    ];
    for (const l of logs) await ctx.prisma.auditLog.create({ data: l });
    await ctx.prisma.cashierShift.update({ where: { id: sh.id }, data: { closedAt: new Date() } });
    await ctx.prisma.auditLog.create({ data: { actor: 'h41.fog', propertyId: G, action: 'shift.close', entity: 'cashier_shift', entityId: sh.id } });
    await anomaly.scan(5000);
    const al = await ctx.prisma.securityAlert.findFirstOrThrow({ where: { kind: 'CASHIER_PROMO_CONCENTRATION_ALERT', dedupeKey: `promo_conc:${sh.id}` } });
    expect(al).toMatchObject({ severity: 'HIGH', actor: 'h41.fog', propertyId: G });
    expect(al.detail).toMatchObject({ settled: 4, discounted: 1, ratioPct: 25 });
    setEnv('PROMO_CONCENTRATION_MIN_SETTLED', undefined);
  });

  it('P157: trần tích điểm / ngày giữ điểm chờ duyệt; trần dùng điểm / ngày chặn, quản lý cho phép kèm lý do', async () => {
    setEnv('LOYALTY_ENABLED', 'on');
    setEnv('LOYALTY_DAILY_EARN_MAX_FOLIOS', '1');
    setEnv('LOYALTY_DAILY_BURN_MAX_COUNT', '1');
    const a = ctx.http();
    const mgb = await as('h41.mgb');
    const fbb = await as('h41.fbb');
    const guest = await ctx.prisma.guest.create({ data: { fullName: 'Khách Điểm H41', phone: '0912 341 157' } });
    const outlet = ((await a.get(`/api/properties/${B}/fnb/outlets`).expect(200)).body as { id: string; code: string; tables: { id: string }[] }[]).find((o) => o.code === 'BISTRO')!;
    const menu = (await a.get(`/api/fnb-outlets/${outlet.id}/menu`).expect(200)).body as { id: string; code: string }[];
    let table = 10;
    const bill = async (qty: number, pay: boolean) => {
      const chk = (await a.post(`/api/fnb-outlets/${outlet.id}/checks`).send({ tableId: outlet.tables[table++ % outlet.tables.length].id, covers: 2 }).expect(201)).body;
      await a.post(`/api/fnb-checks/${chk.id}/items`).send({ items: [{ menuItemId: menu.find((m) => m.code === 'MAIN01')!.id, quantity: qty }] }).expect(201);
      const st = (await a.post(`/api/fnb-checks/${chk.id}/settle`).send({ settlement: 'DIRECT', memberPhone: '0912341157' }).expect(201)).body;
      if (pay) {
        const f = await ctx.prisma.folio.findUniqueOrThrow({ where: { id: st.folioId }, include: { lines: true } });
        await a.post(`/api/folios/${st.folioId}/payments`).send({ method: 'CASH', amount: f.lines.reduce((s, l) => s + l.gross, 0n).toString() }).expect(201);
        await a.post(`/api/folios/${st.folioId}/close`).expect(201);
      }
      return st.folioId as string;
    };
    const svc = ctx.app.get(LoyaltyService);
    const f1 = await bill(20, true);
    expect(await svc.earnFolio(f1)).toBeTruthy();
    const f2 = await bill(20, true);
    expect(await svc.earnFolio(f2)).toBeNull();
    const h2 = await ctx.prisma.loyaltyVelocityHold.findUniqueOrThrow({ where: { folioId: f2 } });
    expect(h2).toMatchObject({ status: 'HELD', guestId: guest.id, propertyId: B });
    expect(h2.reason).toMatch(/trần 1 lần/);
    expect(await svc.earnFolio(f2)).toBeNull(); // quét lại không tạo giữ thứ hai, không tích
    await fbb.get(`/api/loyalty/velocity-holds?propertyId=${B}`).expect(403);
    const list = (await mgb.get(`/api/loyalty/velocity-holds?propertyId=${B}`).expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === h2.id)).toMatchObject({ guestName: 'Khách Điểm H41', points: h2.points.toString() });
    await mgb.post(`/api/loyalty/velocity-holds/${h2.id}/release`).send({ note: 'ok' }).expect(400);
    const rel = (await mgb.post(`/api/loyalty/velocity-holds/${h2.id}/release`).send({ note: 'Khách đoàn trả nhiều bill, đã kiểm' }).expect(200)).body;
    expect(rel.status).toBe('RELEASED');
    expect((await ctx.prisma.loyaltyLot.findUniqueOrThrow({ where: { folioId: f2 } })).id).toBe(rel.lotId);
    await mgb.post(`/api/loyalty/velocity-holds/${h2.id}/reject`).send({ note: 'Đổi ý từ chối' }).expect(409);
    const f3 = await bill(10, true);
    await svc.earnFolio(f3);
    const h3 = await ctx.prisma.loyaltyVelocityHold.findUniqueOrThrow({ where: { folioId: f3 } });
    await mgb.post(`/api/loyalty/velocity-holds/${h3.id}/reject`).send({ note: 'Nghi tách bill để tích điểm' }).expect(200);
    expect(await ctx.prisma.loyaltyLot.findUnique({ where: { folioId: f3 } })).toBeNull();
    await expect(ctx.prisma.loyaltyVelocityHold.update({ where: { id: h3.id }, data: { status: 'HELD' } })).rejects.toThrow(/LOYALTY_HOLD_LOCKED/);
    const audits = await ctx.prisma.auditLog.findMany({ where: { action: { in: ['loyalty.velocity_hold', 'loyalty.velocity_release', 'loyalty.velocity_reject'] }, entityId: { in: [h2.id, h3.id] } } });
    expect(audits.map((x) => x.action).sort()).toEqual(['loyalty.velocity_hold', 'loyalty.velocity_hold', 'loyalty.velocity_reject', 'loyalty.velocity_release']);

    // dùng điểm: lần thứ hai trong ngày bị chặn
    const o1 = await bill(1, false);
    const o2 = await bill(1, false);
    await a.post(`/api/folios/${o1}/payments`).send({ method: 'LOYALTY', amount: '1000' }).expect(201);
    const cap = await a.post(`/api/folios/${o2}/payments`).send({ method: 'LOYALTY', amount: '1000' }).expect(409);
    expect(cap.body.code).toBe('LOYALTY_VELOCITY_CAP');
    await a.post(`/api/folios/${o2}/payments`).send({ method: 'LOYALTY', amount: '1000', loyaltyVelocityOverride: true }).expect(400); // thiếu lý do
    await fbb.post(`/api/folios/${o2}/payments`).send({ method: 'LOYALTY', amount: '1000', loyaltyVelocityOverride: true, reason: 'Khách quen của quản lý' }).expect(403);
    const ok = (await mgb.post(`/api/folios/${o2}/payments`).send({ method: 'LOYALTY', amount: '1000', loyaltyVelocityOverride: true, reason: 'Khách dùng điểm cho hai bill cùng bàn' }).expect(201)).body;
    const ov = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'loyalty.velocity_override', entityId: ok.id } });
    expect(ov.sensitive).toBe(true);
    setEnv('LOYALTY_DAILY_EARN_MAX_FOLIOS', undefined);
    setEnv('LOYALTY_DAILY_BURN_MAX_COUNT', undefined);
  });

  it('P158: lô nước gắn nhật ký RO / UV / ozone, truy xuôi nơi nhận, tra ngược lô vật tư, thu hồi một lần bấm khoá số còn lại', async () => {
    const st = await as('h41.stl');
    const mg = await as('h41.mgl');
    const fo = await as('h41.fol');
    const mgb = await as('h41.mgb');
    const bd = await bdOf(L);
    const b1 = (await st.post(`/api/properties/${L}/production-batches`).send({ plant: 'WATER', product: 'Nước bình 20L', unit: 'bình', outputQty: '50', scrapQty: '0', inputs: [{ name: 'Nắp bình', qty: '50', unit: 'cái', lotNo: 'CAP-2611-07' }] }).expect(201)).body;
    const qc = () => st.post(`/api/properties/${L}/production-batches/${b1.id}/qc`).send({ ph: 7.1, tdsPpm: 30, sterilization: 'UV_OZONE', sterilizationOk: true });
    expect((await qc().expect(409)).body.code).toBe('WATER_NO_TREATMENT_LOG');
    const log = (v: Record<string, unknown>) => st.post(`/api/properties/${L}/water/treatment-logs`).send({ logDate: bd, shift: 'MORNING', operator: 'Anh Tâm', roFeedTds: 400, roPermeateTds: 20, uvOk: true, uvLampHours: 3000, ozonePpm: '0.2', ...v });
    await fo.post(`/api/properties/${L}/water/treatment-logs`).send({ logDate: bd, shift: 'MORNING', operator: 'X', roFeedTds: 400, roPermeateTds: 20, uvOk: true, ozonePpm: '0.2' }).expect(403);
    const bad = (await log({ roPermeateTds: 80, ozonePpm: '0.05' }).expect(201)).body;
    expect(bad.ok).toBe(false);
    expect(bad.issues.length).toBeGreaterThanOrEqual(2);
    expect((await qc().expect(409)).body.code).toBe('WATER_TREATMENT_FAILED');
    await log({ shift: 'AFTERNOON' }).expect(201);
    await qc().expect(201);
    expect((await ctx.prisma.productionBatch.findUniqueOrThrow({ where: { id: b1.id } })).treatmentLogIds).toHaveLength(2);
    await expect(ctx.prisma.waterTreatmentLog.update({ where: { id: bad.id }, data: { roPermeateTds: 10 } })).rejects.toThrow(/APPEND_ONLY/);

    const accB = (await st.post(`/api/properties/${L}/container-accounts`).send({ depositPerUnit: '50000', counterpartyPropertyId: B }).expect(201)).body;
    const accC = (await st.post(`/api/properties/${L}/container-accounts`).send({ depositPerUnit: '50000', customerName: 'Spa An Nhiên' }).expect(201)).body;
    const deliver = (acc: string, qty: number) => st.post(`/api/properties/${L}/container-accounts/${acc}/moves`).send({ kind: 'DELIVER', qty, batchId: b1.id });
    await deliver(accB.id, 10).expect(200);
    await deliver(accC.id, 3).expect(200);
    await deliver(accC.id, 2).expect(200);
    await fo.get(`/api/properties/${L}/water/batches/${b1.id}/trace`).expect(403);
    const tr = (await mg.get(`/api/properties/${L}/water/batches/${b1.id}/trace`).expect(200)).body;
    expect(tr.batch).toMatchObject({ outputQty: 50, dispatchedQty: 15, remainingQty: 35 });
    expect(tr.upstream.treatment).toHaveLength(2);
    expect(tr.upstream.inputs[0].lotNo).toBe('CAP-2611-07');
    expect(tr.downstream.recipients.map((x: { deliveredQty: number }) => x.deliveredQty).sort()).toEqual([10, 5]);
    const back = (await st.get(`/api/properties/${L}/water/material-lot?lotNo=CAP-2611-07`).expect(200)).body;
    expect(back.batches.map((x: { id: string }) => x.id)).toEqual([b1.id]);

    await st.post(`/api/properties/${L}/water/batches/${b1.id}/recall`).send({ recallClass: 'CLASS_II', reason: 'Khách báo nước có mùi lạ ở bình' }).expect(403);
    await mg.post(`/api/properties/${L}/water/batches/${b1.id}/recall`).send({ recallClass: 'CLASS_II', reason: 'ngắn' }).expect(400);
    const rc = (await mg.post(`/api/properties/${L}/water/batches/${b1.id}/recall`).send({ recallClass: 'CLASS_II', reason: 'Khách báo nước có mùi lạ ở bình' }).expect(201)).body;
    expect(rc.recallNo).toMatch(/^TH\d{4}-001$/);
    expect(rc).toMatchObject({ quarantinedQty: 35, dispatchedQty: 15, status: 'OPEN', open: 2 });
    expect(rc.manifestSha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await deliver(accB.id, 1).expect(409)).body.code).toBe('BATCH_RECALLED');
    expect((await mg.post(`/api/properties/${L}/water/batches/${b1.id}/recall`).send({ recallClass: 'CLASS_I', reason: 'Bấm thu hồi lần hai' }).expect(409)).body.code).toBe('BATCH_RECALLED');
    expect((await mg.post(`/api/properties/${L}/water/recalls/${rc.id}/close`).send({ note: 'Đóng sớm thử' }).expect(409)).body.code).toBe('RECALL_OPEN_LINES');
    // cơ sở nhận thấy đợt thu hồi và tự ghi kết quả
    const atB = (await mgb.get(`/api/properties/${B}/water/recalls`).expect(200)).body;
    const lineB = atB[0].lines.find((l: { counterpartyPropertyId: string }) => l.counterpartyPropertyId === B);
    expect(atB[0].isPlant).toBe(false);
    await mgb.post(`/api/water/recall-lines/${lineB.id}`).send({ status: 'RETRIEVED', retrievedQty: 11 }).expect(400);
    await mgb.post(`/api/water/recall-lines/${lineB.id}`).send({ status: 'RETRIEVED', retrievedQty: 10 }).expect(200);
    const lineC = rc.lines.find((l: { customerName: string }) => l.customerName === 'Spa An Nhiên');
    await mgb.post(`/api/water/recall-lines/${lineC.id}`).send({ status: 'NOTIFIED' }).expect(403);
    await mg.post(`/api/water/recall-lines/${lineC.id}`).send({ status: 'DESTROYED' }).expect(400);
    await mg.post(`/api/water/recall-lines/${lineC.id}`).send({ status: 'DESTROYED', note: 'Spa huỷ tại chỗ, có biên bản' }).expect(200);
    expect((await mg.post(`/api/properties/${L}/water/recalls/${rc.id}/close`).send({ note: 'Đã thu về đủ, lô còn lại huỷ' }).expect(200)).body).toMatchObject({ ok: true, retrieved: 10 });
    expect((await mg.post(`/api/water/recall-lines/${lineC.id}`).send({ status: 'DESTROYED', note: 'sửa sau khi đóng' }).expect(409)).body.code).toBe('RECALL_LOCKED');
    await expect(ctx.prisma.batchRecall.update({ where: { id: rc.id }, data: { reason: 'đổi lý do' } })).rejects.toThrow(/RECALL_LOCKED/);
    await expect(ctx.prisma.productionBatch.update({ where: { id: b1.id }, data: { recalledAt: null } })).rejects.toThrow(/BATCH_RECALLED/);
  });

  it('P159: vị trí then chốt cần người chính + người dự phòng có chứng nhận; quyền thay có thời hạn, tự hết, thu hồi', async () => {
    const mg = await as('h41.mgg');
    const hr = await as('h41.hrg');
    const fo = await as('h41.fog');
    const delegate = await as('h41.fog2');
    const admin = ctx.http();
    const grade = await ctx.prisma.scGrade.findFirstOrThrow();
    const emp = (code: string) => ctx.prisma.employee.create({ data: { code, fullName: `NV ${code}`, propertyId: G, department: 'FO', position: 'Lễ tân', gradeId: grade.id, startDate: new Date('2025-01-01T00:00:00Z') } });
    const e1 = await emp('H41-01');
    const e2 = await emp('H41-02');
    const adminUser = await ctx.prisma.user.findFirstOrThrow({ where: { username: 'admin' } });
    const cert = (employeeId: string) => ctx.prisma.sopCertification.create({ data: { employeeId, sopCode: 'SOP_NIGHT_AUDIT', certifiedAt: new Date(Date.now() - 86_400_000), certifiedByUserId: adminUser.id, certifiedBy: 'admin' } });
    const cell = async (role: string, c = mg) => ((await c.get(`/api/hr/key-roles?propertyId=${G}`).expect(200)).body.properties[0].roles as { roleCode: string; flag: string; people: { employeeId: string; live: boolean; why: string | null }[] }[]).find((x) => x.roleCode === role)!;
    await fo.get('/api/hr/key-roles').expect(403);
    expect((await cell('NIGHT_AUDITOR')).flag).toBe('NO_PRIMARY');
    const assign = (c: typeof mg, b: Record<string, unknown>) => c.post('/api/hr/key-roles').send({ propertyId: G, roleCode: 'NIGHT_AUDITOR', ...b });
    expect((await assign(mg, { employeeId: e1.id, kind: 'PRIMARY' }).expect(409)).body.code).toBe('KEYROLE_NOT_CERTIFIED');
    await cert(e1.id);
    await assign(hr, { employeeId: e1.id, kind: 'PRIMARY' }).expect(201);
    expect((await cell('NIGHT_AUDITOR')).flag).toBe('ZERO_BACKUP_COVERAGE');
    expect((await assign(mg, { employeeId: e2.id, kind: 'BACKUP' }).expect(400)).body.code).toBe('KEYROLE_BACKUP_CERT');
    expect((await assign(mg, { employeeId: e1.id, kind: 'BACKUP', certificationRef: 'QĐ-12/2026', certifiedOn: '2026-11-01' }).expect(409)).body.code).toBe('KEYROLE_SAME_PERSON');
    expect((await assign(mg, { employeeId: e2.id, kind: 'BACKUP', certificationRef: 'QĐ-12/2026', certifiedOn: '2026-11-01' }).expect(409)).body.code).toBe('KEYROLE_NOT_CERTIFIED');
    const c2 = await cert(e2.id);
    const bk = (await assign(mg, { employeeId: e2.id, kind: 'BACKUP', certificationRef: 'QĐ-12/2026', certifiedOn: '2026-11-01' }).expect(201)).body;
    expect((await assign(mg, { employeeId: e2.id, kind: 'BACKUP', certificationRef: 'QĐ-12/2026', certifiedOn: '2026-11-01' }).expect(409)).body.code).toBe('KEYROLE_DUPLICATE');
    expect((await cell('NIGHT_AUDITOR')).flag).toBe('OK');
    // chứng chỉ Night Audit của người dự phòng bị thu hồi: mất độ phủ
    await ctx.prisma.sopCertification.update({ where: { id: c2.id }, data: { revokedAt: new Date(), revokedBy: 'admin', revokeReason: 'Không đạt kiểm tra lại' } });
    const na = await cell('NIGHT_AUDITOR');
    expect(na.flag).toBe('ZERO_BACKUP_COVERAGE');
    expect(na.people.find((p) => p.employeeId === e2.id)).toMatchObject({ live: false, why: 'Chứng chỉ Night Audit không còn hiệu lực' });
    // kế toán trưởng toàn chuỗi: chỉ vai trò toàn chuỗi
    await mg.post('/api/hr/key-roles').send({ propertyId: null, roleCode: 'CHIEF_ACCOUNTANT', employeeId: e1.id, kind: 'PRIMARY' }).expect(403);
    await admin.post('/api/hr/key-roles').send({ propertyId: null, roleCode: 'NIGHT_AUDITOR', employeeId: e1.id, kind: 'PRIMARY' }).expect(400);
    await admin.post('/api/hr/key-roles').send({ propertyId: null, roleCode: 'CHIEF_ACCOUNTANT', employeeId: e1.id, kind: 'PRIMARY' }).expect(201);
    expect((await cell('CHIEF_ACCOUNTANT')).people[0]).toMatchObject({ employeeId: e1.id });
    expect((await admin.post('/api/hr/key-roles').send({ propertyId: H, roleCode: 'NIGHT_AUDITOR', employeeId: e1.id, kind: 'PRIMARY' }).expect(400)).body.code).toBe('KEYROLE_NOT_APPLICABLE');
    await mg.post(`/api/hr/key-roles/${bk.id}/revoke`).send({ reason: 'x' }).expect(400);
    await mg.post(`/api/hr/key-roles/${bk.id}/revoke`).send({ reason: 'Nghỉ việc cuối tháng' }).expect(200);
    await mg.post(`/api/hr/key-roles/${bk.id}/revoke`).send({ reason: 'Nghỉ việc cuối tháng' }).expect(409);
    await expect(ctx.prisma.keyRoleAssignment.update({ where: { id: bk.id }, data: { note: 'sửa' } })).rejects.toThrow(/KEYROLE_LOCKED/);
    await ctx.app.get(HrAlertService).scan(new Date(), G);
    expect(await ctx.prisma.hrAlert.count({ where: { propertyId: G, kind: 'KEY_ROLE_COVERAGE' } })).toBeGreaterThanOrEqual(1);

    // quyền thay
    const night = await ctx.prisma.position.findFirstOrThrow({ where: { code: 'NIGHT-AUDIT' } });
    const gm = await ctx.prisma.position.findFirstOrThrow({ where: { code: 'GM' } });
    const du = await ctx.prisma.user.findFirstOrThrow({ where: { username: 'h41.fog2' } });
    const me = await ctx.prisma.user.findFirstOrThrow({ where: { username: 'h41.mgg' } });
    const now = Date.now();
    const iso = (ms: number) => new Date(now + ms).toISOString();
    const body = { propertyId: G, positionId: night.id, delegateUserId: du.id, startsAt: iso(-60_000), endsAt: iso(2 * 86_400_000), reason: 'Thay kiểm toán đêm nghỉ phép 2 ngày', keyRole: 'NIGHT_AUDITOR' };
    await hr.post('/api/hr/acting').send(body).expect(403);
    await mg.post('/api/hr/acting').send({ ...body, reason: 'ngắn' }).expect(400);
    expect((await mg.post('/api/hr/acting').send({ ...body, delegateUserId: me.id }).expect(403)).body.code).toBe('ACTING_SELF');
    expect((await mg.post('/api/hr/acting').send({ ...body, endsAt: iso(40 * 86_400_000) }).expect(400)).body.code).toBe('ACTING_WINDOW');
    expect((await mg.post('/api/hr/acting').send({ ...body, positionId: gm.id }).expect(403)).body.code).toBe('ACTING_ADMIN_REQUIRED');
    await mg.post('/api/hr/acting').send({ ...body, propertyId: null }).expect(403);
    const before = (await delegate.get('/api/auth/me').expect(200)).body;
    expect(before.acting).toBeUndefined();
    const ad = (await mg.post('/api/hr/acting').send(body).expect(201)).body;
    const after = (await delegate.get('/api/auth/me').expect(200)).body;
    expect(after.acting).toEqual([expect.objectContaining({ id: ad.id, positionCode: 'NIGHT-AUDIT', propertyId: G })]);
    expect(after.perms).toContainEqual({ propertyId: G, codes: night.perms });
    expect((await mg.post('/api/hr/acting').send({ ...body, startsAt: iso(86_400_000), endsAt: iso(3 * 86_400_000) }).expect(409)).body.code).toBe('ACTING_OVERLAP');
    const lst = (await hr.get(`/api/hr/acting?propertyId=${G}`).expect(200)).body;
    expect(lst.rows.find((x: { id: string }) => x.id === ad.id)).toMatchObject({ state: 'ACTIVE', canRevoke: false });
    await expect(ctx.prisma.actingDelegation.update({ where: { id: ad.id }, data: { endsAt: new Date(now + 9 * 86_400_000) } })).rejects.toThrow(/ACTING_LOCKED/);
    await mg.post(`/api/hr/acting/${ad.id}/revoke`).send({ reason: 'Người nghỉ đã đi làm lại' }).expect(200);
    expect((await delegate.get('/api/auth/me').expect(200)).body.acting).toBeUndefined();
    // giao trước, chưa đến giờ: chưa có quyền
    const later = (await mg.post('/api/hr/acting').send({ ...body, startsAt: iso(3600_000), endsAt: iso(86_400_000) }).expect(201)).body;
    expect((await delegate.get('/api/auth/me').expect(200)).body.acting).toBeUndefined();
    // hết hạn: quét đánh dấu và ghi nhật ký
    await raw(`UPDATE acting_delegations SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 hour' WHERE id = '${later.id}'`);
    expect((await ctx.app.get(ActingService).scan()).expired).toBeGreaterThanOrEqual(1);
    expect((await ctx.prisma.actingDelegation.findUniqueOrThrow({ where: { id: later.id } })).expiredAt).toBeTruthy();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'hr.acting_expire', entityId: later.id } })).toBe(1);
    expect(await ctx.prisma.auditLog.count({ where: { action: { in: ['hr.acting_grant', 'hr.acting_revoke'] }, sensitive: true, entityId: { in: [ad.id, later.id] } } })).toBe(3);
  });

  it('P160: sổ rủi ro: chỉ báo sống theo cơ sở / pháp nhân, bản đồ nhiệt khả năng × ảnh hưởng, rủi ro nhập tay có lịch sử rà soát', async () => {
    const mg = await as('h41.mgg');
    const fo = await as('h41.fog');
    const admin = ctx.http();
    const today = await bdOf(G);
    await fo.get('/api/governance/risk').expect(403);
    const entry = { propertyId: G, title: 'Mất điện kéo dài mùa mưa', domain: 'OPERATIONAL_QA', likelihood: 3, impact: 4, owner: 'Trưởng kỹ thuật', mitigation: 'Kiểm máy phát hàng tuần, hợp đồng dầu dự phòng', reviewDue: addDays(today, 30) };
    await fo.post('/api/governance/risk-entries').send(entry).expect(403);
    const e = (await mg.post('/api/governance/risk-entries').send(entry).expect(201)).body;
    expect(e.code).toMatch(/^RR-\d{4}$/);
    await mg.post('/api/governance/risk-entries').send({ ...entry, propertyId: null }).expect(403);
    const chain = (await admin.post('/api/governance/risk-entries').send({ ...entry, propertyId: null, title: 'Rò rỉ dữ liệu khách toàn chuỗi', domain: 'CYBER_PII', likelihood: 2, impact: 5 }).expect(201)).body;
    const v = (await mg.get('/api/governance/risk').expect(200)).body;
    const pg = v.properties.find((p: { propertyId: string }) => p.propertyId === G);
    expect(pg.indicators.find((x: { code: string }) => x.code === e.code)).toMatchObject({ source: 'MANUAL', score: 12, level: 'HIGH' });
    expect(pg.indicators.some((x: { code: string }) => x.code === 'KEY_ROLE_GAPS')).toBe(true);
    expect(pg.grid[3][2]).toBeGreaterThanOrEqual(1); // ảnh hưởng 4, khả năng 3
    expect(v.chain).toBeNull(); // quản lý một cơ sở không xem rủi ro toàn chuỗi
    expect(v.entries.some((x: { id: string }) => x.id === chain.id)).toBe(false);
    await mg.get(`/api/governance/risk-entries/${chain.id}`).expect(403);
    const va = (await admin.get('/api/governance/risk').expect(200)).body;
    expect(va.chain.indicators[0]).toMatchObject({ code: chain.code, score: 10 });
    expect(va.entities.length).toBeGreaterThanOrEqual(1);
    await mg.post(`/api/governance/risk-entries/${e.id}/review`).send({ likelihood: 2, impact: 4, status: 'MITIGATING', note: 'Đã lắp máy phát mới' }).expect(200);
    await mg.post(`/api/governance/risk-entries/${e.id}/review`).send({ likelihood: 1, impact: 4, status: 'CLOSED', note: 'Qua mùa mưa không sự cố' }).expect(200);
    expect((await mg.post(`/api/governance/risk-entries/${e.id}/review`).send({ likelihood: 1, impact: 4, status: 'OPEN', note: 'Mở lại' }).expect(409)).body.code).toBe('RISK_LOCKED');
    const h = (await mg.get(`/api/governance/risk-entries/${e.id}`).expect(200)).body;
    expect(h.reviews.map((r: { status: string }) => r.status)).toEqual(['OPEN', 'MITIGATING', 'CLOSED']);
    await expect(ctx.prisma.riskRegisterReview.update({ where: { id: h.reviews[0].id }, data: { note: 'sửa' } })).rejects.toThrow(/APPEND_ONLY/);
    await expect(ctx.prisma.riskRegisterEntry.delete({ where: { id: e.id } })).rejects.toThrow(/RISK_LOCKED/);
  });
});
