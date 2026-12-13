import { LedgerService } from '../src/accounting/ledger.service';
import { client, login, makeApp } from './helpers';

const G = 'LE_GARDEN';
const L = 'LE_LODGE';
const PW = 'MatKhau@123';
const NEW = 'LE_H46';
const SPA = 'LE_H46S';

/** Gia cố đợt 46 (Phase 177–178): nhân bản thiết lập cơ sở mới từ cơ sở mẫu; chia lợi nhuận BCC / liên doanh theo thác chia */
describe('Gia cố đợt 46', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const dbError = async (sql: string) => {
    try {
      await ctx.prisma.$executeRawUnsafe(sql);
      return 'no error';
    } catch (e) {
      return String((e as Error).message);
    }
  };

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null = G) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h46.ac', 'ACCOUNTANT', null);
    await u('h46.acg', 'ACCOUNTANT', G);
    await u('h46.mg', 'MANAGER', G);
    await u('h46.fo', 'FRONT_OFFICE', G);
    // thiết lập mẫu của Garden: kho phụ, khai trương, tuần tra, trực an toàn, thuế riêng, bút toán mẫu, tự động, chấm công
    const p = ctx.prisma;
    await p.warehouse.create({ data: { propertyId: G, code: 'GARDEN-BAR46', name: 'Kho quầy bar H46', usaliDept: 'FB' } });
    await p.propertyReadinessItem.createMany({ data: [{ propertyId: G, code: 'H46_TRAIN_FO', title: 'Đào tạo lễ tân 3 ngày', mandatory: false, owner: 'Quản lý tiền sảnh', status: 'DONE', doneBy: 'admin', doneAt: new Date(), createdBy: 'admin' }], skipDuplicates: true });
    await p.inspectionCheckpoint.create({ data: { propertyId: G, code: 'H46-PCCC', name: 'Tủ PCCC sảnh H46', kind: 'FIRE_EXTINGUISHER', qrToken: 'h46-source-token-1234', lastResult: 'OK', lastCheckedAt: new Date(), createdBy: 'admin' } });
    await p.safetyCoverageRule.upsert({ where: { propertyId_role: { propertyId: G, role: 'FIRST_AID' } }, create: { propertyId: G, role: 'FIRST_AID', minPerShift: 1, updatedBy: 'admin' }, update: {} });
    await p.chargeTaxRule.create({ data: { propertyId: G, department: 'H46_MASSAGE', effectiveFrom: new Date('2020-01-01T00:00:00Z'), scMode: 'NONE', exciseBp: 3000, createdBy: 'admin' } });
    await p.journalTemplate.create({ data: { code: 'GARDEN-RENT46', name: 'Tiền thuê đất H46', propertyId: G, description: 'Phân bổ tiền thuê đất', lines: [{ account: '6427', side: 'D', amount: '1000000', propertyId: G }, { account: '242', side: 'C', amount: '1000000' }], createdBy: 'admin' } });
    await p.automationRule.create({ data: { propertyId: G, code: 'H46_VIP', version: 1, name: 'Báo VIP đến', trigger: 'RESERVATION_CHECKED_IN', actions: [{ type: 'NOTIFY', role: 'MANAGER' }], isActive: true, createdBy: 'admin' } });
    await p.clockPolicy.upsert({ where: { propertyId: G }, create: { propertyId: G, enforce: true, allowedCidrs: ['113.161.0.0/16'], allowedBssids: ['aa:bb:cc:dd:ee:ff'], radiusM: 200, updatedBy: 'admin' }, update: { enforce: true, allowedCidrs: ['113.161.0.0/16'] } });
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('P177: xem trước mẫu; tạo cơ sở mới chép đủ 7 nhóm, đổi mã kho / bút toán mẫu, mã QR mới, khai trương làm lại từ đầu, tự động chép ở trạng thái tắt, chấm công bỏ vị trí cũ; không có sổ sách', async () => {
    await (await as('h46.mg')).get(`/api/config/properties/${G}/blueprint`).expect(403);
    const bp = (await ctx.http().get(`/api/config/properties/${G}/blueprint`).expect(200)).body;
    expect(bp.groups.map((g: { group: string }) => g.group)).toEqual(['SALES', 'FNB', 'SPA', 'HR', 'FINANCE', 'QA', 'OPS']);
    const by = (k: string) => bp.groups.find((g: { group: string }) => g.group === k);
    expect(by('OPS').items.warehouses).toBeGreaterThanOrEqual(1);
    expect(by('QA').items.checkpoints).toBeGreaterThanOrEqual(1);
    expect(by('FINANCE').items.templates).toBeGreaterThanOrEqual(1);
    expect(bp.isolated).toContain('Sổ cái, chứng từ kế toán');
    const before = await ctx.prisma.glLine.count({ where: { propertyId: G } });

    const r = (await ctx.http().post('/api/config/properties').send({ id: NEW, name: 'Le Sunrise H46', kind: 'HOTEL', copyFrom: G, copy: ['SALES', 'FNB', 'SPA', 'HR', 'FINANCE', 'QA', 'OPS'], businessDate: '2031-01-01', roomTypes: [{ code: 'DLX', name: 'Deluxe', maxAdults: 2, baseRate: '1500000', rooms: '101-103' }] }).expect(201)).body;
    expect(r.status).toBe('SETUP');
    expect(r.copied).toMatchObject({ warehouses: expect.any(Number), automations: expect.any(Number), clockPolicy: 1 });
    expect(r.copied.checkpoints).toBeGreaterThanOrEqual(1);
    expect(r.copied.templates).toBeGreaterThanOrEqual(1);
    expect(r.copied.taxRules).toBeGreaterThanOrEqual(1);
    expect(r.copied.readiness).toBeGreaterThanOrEqual(1);

    const p = ctx.prisma;
    expect(await p.warehouse.findUnique({ where: { code: 'H46-BAR46' } })).toMatchObject({ propertyId: NEW });
    expect(await p.warehouse.findUnique({ where: { code: 'H46-MAIN' } })).toMatchObject({ propertyId: NEW });
    const cp = await p.inspectionCheckpoint.findFirstOrThrow({ where: { propertyId: NEW, code: 'H46-PCCC' } });
    expect(cp.qrToken).not.toBe('h46-source-token-1234');
    expect(cp.lastResult).toBeNull();
    expect(await p.propertyReadinessItem.findFirstOrThrow({ where: { propertyId: NEW, code: 'H46_TRAIN_FO' } })).toMatchObject({ status: 'OPEN', doneBy: null, signedOffBy: null });
    expect(await p.automationRule.findFirstOrThrow({ where: { propertyId: NEW, code: 'H46_VIP' } })).toMatchObject({ version: 1, isActive: false });
    expect(await p.clockPolicy.findUniqueOrThrow({ where: { propertyId: NEW } })).toMatchObject({ enforce: false, allowedCidrs: [], allowedBssids: [], radiusM: null });
    const tax = await p.chargeTaxRule.findFirstOrThrow({ where: { propertyId: NEW, department: 'H46_MASSAGE' } });
    expect(tax.effectiveFrom.toISOString().slice(0, 10)).toBe('2031-01-01');
    expect(tax.exciseBp).toBe(3000);
    const tpl = await p.journalTemplate.findUniqueOrThrow({ where: { code: 'H46-RENT46' } });
    expect(tpl.propertyId).toBe(NEW);
    expect((tpl.lines as { propertyId?: string }[])[0].propertyId).toBe(NEW);
    expect(await p.safetyCoverageRule.count({ where: { propertyId: NEW, role: 'FIRST_AID' } })).toBe(1);

    // sổ sách vận hành không chép; cơ sở mẫu không đổi
    for (const n of await Promise.all([p.glLine.count({ where: { propertyId: NEW } }), p.folio.count({ where: { propertyId: NEW } }), p.reservation.count({ where: { propertyId: NEW } }), p.stockDoc.count({ where: { propertyId: NEW } }), p.payment.count({ where: { propertyId: NEW } })])) expect(n).toBe(0);
    expect(await p.glLine.count({ where: { propertyId: G } })).toBe(before);
    expect(await p.inspectionCheckpoint.findFirstOrThrow({ where: { propertyId: G, code: 'H46-PCCC' } })).toMatchObject({ qrToken: 'h46-source-token-1234', lastResult: 'OK' });
    const audit = await p.auditLog.findFirst({ where: { action: 'property.create', entityId: NEW } });
    expect(audit).toBeTruthy();
  });

  it('P177: áp mẫu cho cơ sở spa đã tạo: nhóm không hợp loại bị bỏ, chỉ thêm mục còn thiếu (áp lần hai không trùng); có sổ sách hoặc đã kích hoạt thì không áp', async () => {
    await ctx.http().post('/api/config/properties').send({ id: SPA, name: 'Le Spa H46', kind: 'SPA' }).expect(201);
    await (await as('h46.ac')).post(`/api/config/properties/${SPA}/blueprint`).send({ copyFrom: G, copy: ['SPA'] }).expect(403);
    await ctx.http().post(`/api/config/properties/${SPA}/blueprint`).send({ copyFrom: SPA, copy: ['SPA'] }).expect(400);
    await ctx.http().post(`/api/config/properties/${SPA}/blueprint`).send({ copyFrom: G, copy: [] }).expect(400);
    await ctx.http().post(`/api/config/properties/${SPA}/blueprint`).send({ copyFrom: G, copy: ['SALES'] }).expect(400);
    const a = (await ctx.http().post(`/api/config/properties/${SPA}/blueprint`).send({ copyFrom: G, copy: ['SALES', 'SPA', 'HR', 'QA', 'OPS'] }).expect(201)).body;
    expect(a.groups).toEqual(['SPA', 'HR', 'QA', 'OPS']);
    expect(a.copied.checkpoints).toBeGreaterThanOrEqual(1);
    const shifts = await ctx.prisma.shift.count({ where: { propertyId: SPA } });
    const b = (await ctx.http().post(`/api/config/properties/${SPA}/blueprint`).send({ copyFrom: G, copy: ['HR', 'QA', 'OPS'] }).expect(201)).body;
    expect(b.copied.checkpoints).toBe(0);
    expect(b.copied.shifts ?? 0).toBe(0);
    expect(b.skipped.checkpoints).toBe(a.copied.checkpoints);
    expect(b.skipped.clockPolicy).toBe(1);
    expect(await ctx.prisma.shift.count({ where: { propertyId: SPA } })).toBe(shifts);
    expect(await ctx.prisma.inspectionCheckpoint.count({ where: { propertyId: SPA, code: 'H46-PCCC' } })).toBe(1);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'property.blueprint', entityId: SPA } })).toBe(2);

    // có folio (sổ sách) thì không áp nữa
    const f = await ctx.prisma.folio.create({ data: { propertyId: SPA, label: 'Khách lẻ' } });
    const e = await ctx.http().post(`/api/config/properties/${SPA}/blueprint`).send({ copyFrom: G, copy: ['HR'] }).expect(409);
    expect(e.body.code).toBe('BLUEPRINT_TARGET_HAS_LEDGER');
    await ctx.prisma.folio.delete({ where: { id: f.id } });
    // cơ sở đang hoạt động thì không áp
    const e2 = await ctx.http().post(`/api/config/properties/${G}/blueprint`).send({ copyFrom: L, copy: ['HR'] }).expect(409);
    expect(e2.body.code).toBe('BLUEPRINT_TARGET_ACTIVE');
  });

  it('P178: hợp đồng BCC: tỉ lệ phải đủ 100%, không trùng thời gian; chốt kỳ đã khoá sổ, thác chia GOP → phí quản lý → FF&E → các bên; lỗ mang sang bù kỳ sau; chốt theo thứ tự tháng', async () => {
    const ac = await as('h46.ac');
    await (await as('h46.fo')).get('/api/profit-share/contracts').expect(403);
    const body = {
      code: 'BCC-H46', propertyId: NEW, kind: 'BCC', name: 'BCC khách sạn Sunrise H46', startDate: '2031-01-01',
      baseFeeBp: 300, baseFeeOn: 'REVENUE', incentiveFeeBp: 1000, incentiveHurdleBp: 2000, ffeReserveBp: 300, includeCorporateAlloc: false, lossCarryForward: true,
      partners: [{ name: 'Le Collection', role: 'OPERATOR', shareBp: 3000 }, { name: 'Nhà đầu tư H46', role: 'INVESTOR', shareBp: 6000 }],
    };
    await ac.post('/api/profit-share/contracts').send(body).expect(400);
    body.partners[1].shareBp = 7000;
    const c = (await ac.post('/api/profit-share/contracts').send(body).expect(201)).body;
    const dup = await ac.post('/api/profit-share/contracts').send({ ...body, code: 'BCC-H46B', startDate: '2031-06-01' }).expect(409);
    expect(dup.body.code).toBe('PROFIT_SHARE_OVERLAP');
    expect((await (await as('h46.acg')).get('/api/profit-share/contracts').expect(200)).body.find((x: { id: string }) => x.id === c.id)).toBeUndefined();

    // sổ cái của cơ sở mới: tháng 1 lãi, tháng 2 lỗ, tháng 3 lãi
    const ledger = ctx.app.get(LedgerService);
    const post = (date: string, rev: bigint, direct: bigint, fixed: bigint) =>
      ctx.prisma.$transaction((tx) => ledger.postTx(tx, {
        voucherType: 'TH', postingDate: date as never, propertyId: NEW, description: `Doanh thu, chi phí H46 ${date}`, source: 'MANUAL', actor: 'admin',
        lines: [
          { account: '1111', debit: rev, propertyId: NEW }, { account: '5113', credit: rev, propertyId: NEW },
          { account: '632', debit: direct, propertyId: NEW }, { account: '6427', debit: fixed, propertyId: NEW }, { account: '331', credit: direct + fixed, propertyId: NEW },
        ],
      }));
    await post('2031-01-15', 1_000_000_000n, 400_000_000n, 200_000_000n);
    await post('2031-02-15', 200_000_000n, 200_000_000n, 100_000_000n);
    await post('2031-03-15', 1_000_000_000n, 400_000_000n, 200_000_000n);

    const pv = (await ac.get(`/api/profit-share/contracts/${c.id}/preview?period=2031-01`).expect(200)).body;
    expect(pv.waterfall).toMatchObject({ revenue: '1000000000', gop: '400000000', baseFee: '30000000', incentiveFee: '37000000', ffeReserve: '30000000', ndp: '303000000', distributable: '303000000' });
    expect(pv.blockers.join(' ')).toMatch(/chưa khoá sổ/);
    expect((await ac.post(`/api/profit-share/contracts/${c.id}/statements`).send({ period: '2031-01' }).expect(409)).body.code).toBe('PROFIT_SHARE_BLOCKED');
    const close = (m: string) => ctx.prisma.accountingPeriod.upsert({ where: { month: m }, create: { month: m, status: 'CLOSED', closedAt: new Date(), closedBy: 'admin' }, update: { status: 'CLOSED' } });
    await close('2031-01');
    await close('2031-02');
    await close('2031-03');
    await (await as('h46.mg')).post(`/api/profit-share/contracts/${c.id}/statements`).send({ period: '2031-01' }).expect(403);
    // tháng 3 trước tháng 2: chặn (bù lỗ theo thứ tự)
    expect((await ac.post(`/api/profit-share/contracts/${c.id}/statements`).send({ period: '2031-03' }).expect(409)).body.message).toMatch(/kỳ trước/);
    const s1 = (await ac.post(`/api/profit-share/contracts/${c.id}/statements`).send({ period: '2031-01' }).expect(201)).body;
    expect(s1.statementNo).toBe('CLN3101-0001');
    const amt = (s: { allocations: { partnerName: string; amount: string }[] }, n: string) => s.allocations.find((a) => a.partnerName === n)!.amount;
    expect(amt(s1, 'Le Collection')).toBe('90900000');
    expect(amt(s1, 'Nhà đầu tư H46')).toBe('212100000');
    await ac.post(`/api/profit-share/contracts/${c.id}/statements`).send({ period: '2031-01' }).expect(409);

    const s2 = (await ac.post(`/api/profit-share/contracts/${c.id}/statements`).send({ period: '2031-02' }).expect(201)).body;
    // GOP −100tr, phí cơ bản 6tr (3% doanh thu), không phí khuyến khích, FF&E 6tr → lỗ 112tr mang sang
    expect(s2).toMatchObject({ gop: '-100000000', baseFee: '6000000', incentiveFee: '0', ffeReserve: '6000000', ndp: '-112000000', lossOut: '112000000', distributable: '0' });
    const s3 = (await ac.post(`/api/profit-share/contracts/${c.id}/statements`).send({ period: '2031-03' }).expect(201)).body;
    expect(s3).toMatchObject({ ndp: '303000000', lossIn: '112000000', lossUsed: '112000000', lossOut: '0', distributable: '191000000' });
    expect(BigInt(amt(s3, 'Le Collection')) + BigInt(amt(s3, 'Nhà đầu tư H46'))).toBe(191000000n);
  });

  it('P178: bảng chia đã chốt không sửa, không xoá (CSDL); điều khoản, các bên bị khoá; huỷ từ kỳ mới nhất, có lý do, rồi chốt lại', async () => {
    const ac = await as('h46.ac');
    const c = (await ac.get(`/api/profit-share/contracts?propertyId=${NEW}`).expect(200)).body[0];
    expect(c.lastIssued.period).toBe('2031-03');
    const list = (await ac.get(`/api/profit-share/statements?contractId=${c.id}`).expect(200)).body as { id: string; period: string; status: string }[];
    const s2 = list.find((s) => s.period === '2031-02')!;
    const s3 = list.find((s) => s.period === '2031-03')!;
    expect(await dbError(`UPDATE profit_share_statements SET distributable = 1 WHERE id = '${s3.id}'`)).toMatch(/PROFIT_SHARE_LOCKED/);
    expect(await dbError(`DELETE FROM profit_share_statements WHERE id = '${s3.id}'`)).toMatch(/PROFIT_SHARE_LOCKED/);
    expect(await dbError(`UPDATE profit_share_allocations SET amount = 1 WHERE statement_id = '${s3.id}'`)).toMatch(/PROFIT_SHARE_LOCKED/);
    expect(await dbError(`UPDATE profit_share_contracts SET base_fee_bp = 500 WHERE id = '${c.id}'`)).toMatch(/PROFIT_SHARE_LOCKED/);
    expect(await dbError(`UPDATE profit_share_partners SET share_bp = 5000 WHERE contract_id = '${c.id}'`)).toMatch(/PROFIT_SHARE_LOCKED/);
    expect(await dbError(`UPDATE profit_share_contracts SET end_date = '2031-02-28' WHERE id = '${c.id}'`)).toMatch(/PROFIT_SHARE_LOCKED/);
    const e = await ac.patch(`/api/profit-share/contracts/${c.id}`).send({ terms: { baseFeeBp: 500, baseFeeOn: 'REVENUE', incentiveFeeBp: 0, incentiveHurdleBp: 0, ffeReserveBp: 0, includeCorporateAlloc: false, lossCarryForward: true } }).expect(409);
    expect(e.body.code).toBe('PROFIT_SHARE_LOCKED');
    await ac.patch(`/api/profit-share/contracts/${c.id}`).send({ endDate: '2031-12-31', note: 'Phụ lục 1 từ 2032' }).expect(200);

    await ac.post(`/api/profit-share/statements/${s2.id}/void`).send({ reason: 'Sai số liệu kỳ hai' }).expect(409);
    await ac.post(`/api/profit-share/statements/${s3.id}/void`).send({ reason: 'ngắn' }).expect(400);
    const v = (await ac.post(`/api/profit-share/statements/${s3.id}/void`).send({ reason: 'Kế toán điều chỉnh chi phí tháng 3' }).expect(200)).body;
    expect(v).toMatchObject({ status: 'VOID', voidedBy: 'h46.ac' });
    const again = (await ac.post(`/api/profit-share/contracts/${c.id}/statements`).send({ period: '2031-03' }).expect(201)).body;
    expect(again.statementNo).toBe('CLN3103-0002');
    expect(again.distributable).toBe('191000000');
    expect(await ctx.prisma.auditLog.count({ where: { action: { in: ['profit_share.issue', 'profit_share.void'] }, propertyId: NEW } })).toBe(5);
  });
});
