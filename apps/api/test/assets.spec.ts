import { client, login, makeApp } from './helpers';

/** Tài sản: mua TSCĐ / CCDC, khấu hao theo tháng, huỷ lần chạy, thanh lý, bút toán mẫu, phân bổ chi phí chung cho cơ sở. */
describe('Tài sản và bút toán định kỳ', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  let supplier: string;
  const lines = async (entryId: string) =>
    (await ctx.prisma.glLine.findMany({ where: { entryId }, orderBy: { lineNo: 'asc' } })).map((l) => ({ acc: l.accountCode, dr: l.debit, cr: l.credit, p: l.propertyId }));
  const entryOf = (voucherNo: string) => ctx.prisma.glEntry.findUniqueOrThrow({ where: { voucherNo } });

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
    supplier = (await a.post('/api/accounting/suppliers').send({ code: 'NCC-TS', name: 'NCC thử tài sản', paymentTermDays: 30 }).expect(201)).body.id;
  });
  afterAll(async () => ctx.app.close());

  it('mua TSCĐ ghi nợ NCC có VAT, khấu hao 3 tháng (tháng cuối nhận phần lẻ), huỷ lần chạy, thanh lý có thu tiền', async () => {
    const asset = (
      await a
        .post('/api/assets')
        .send({ code: 'T-TS-01', name: 'Máy giặt công nghiệp', kind: 'FIXED_TANGIBLE', propertyId: 'LE_LODGE', usaliDept: 'ROOMS', expenseAccount: '6424', cost: '1000000', vat: '100000', months: 3, acquiredOn: '2031-01-10', source: 'PAYABLE', supplierId: supplier })
        .expect(201)
    ).body;
    expect(asset).toMatchObject({ assetAccount: '211', accumAccount: '2141', startMonth: '2031-01', status: 'ACTIVE' });
    expect(await lines((await entryOf(asset.voucherNo)).id)).toEqual([
      { acc: '211', dr: 1000000n, cr: 0n, p: 'LE_LODGE' },
      { acc: '1331', dr: 100000n, cr: 0n, p: 'LE_LODGE' },
      { acc: '331', dr: 0n, cr: 1100000n, p: 'LE_LODGE' },
    ]);
    // trùng mã, TK chi phí sai nhóm, PAYABLE thiếu NCC
    await a.post('/api/assets').send({ code: 'T-TS-01', name: 'Trùng', kind: 'TOOL', propertyId: 'LE_LODGE', expenseAccount: '6423', cost: '1', months: 1, acquiredOn: '2031-01-10', source: 'CASH' }).expect(409);
    await a.post('/api/assets').send({ code: 'T-TS-X', name: 'Sai TK', kind: 'TOOL', propertyId: 'LE_LODGE', expenseAccount: '5113', cost: '1', months: 1, acquiredOn: '2031-01-10', source: 'CASH' }).expect(400);
    await a.post('/api/assets').send({ code: 'T-TS-Y', name: 'Thiếu NCC', kind: 'FIXED_TANGIBLE', propertyId: 'LE_LODGE', expenseAccount: '6424', cost: '1', months: 1, acquiredOn: '2031-01-10', source: 'PAYABLE' }).expect(400);

    // chưa chạy tháng 1 thì tháng 2 báo thiếu kỳ trước
    const pv = (await a.get('/api/assets/depreciation/preview?period=2031-02&propertyId=LE_LODGE').expect(200)).body;
    expect(pv.lines.find((l: { code: string }) => l.code === 'T-TS-01')).toMatchObject({ amount: '0', skip: 'chưa ghi kỳ 2031-01' });

    const r1 = (await a.post('/api/assets/depreciation').send({ period: '2031-01', propertyId: 'LE_LODGE' }).expect(201)).body;
    expect(r1.postingDate).toBe('2031-01-31');
    const e1 = await entryOf(r1.runs[0].voucherNo);
    expect(await lines(e1.id)).toEqual([
      { acc: '6424', dr: 333333n, cr: 0n, p: 'LE_LODGE' },
      { acc: '2141', dr: 0n, cr: 333333n, p: 'LE_LODGE' },
    ]);
    // chạy lại cùng kỳ: không còn gì để ghi
    expect((await a.post('/api/assets/depreciation').send({ period: '2031-01', propertyId: 'LE_LODGE' }).expect(201)).body.runs[0].voucherNo).toBeNull();
    // chứng từ khấu hao không được đảo ở màn kế toán chung
    await a.post(`/api/accounting/entries/${e1.id}/reverse`).send({ postingDate: '2031-01-31', reason: 'đảo thử' }).expect(409);

    const r2 = (await a.post('/api/assets/depreciation').send({ period: '2031-02', propertyId: 'LE_LODGE' }).expect(201)).body;
    const e2 = await entryOf(r2.runs[0].voucherNo);
    // không huỷ tháng 1 khi đã ghi tháng 2
    await a.post(`/api/assets/depreciation/runs/${e1.id}/reverse`).send({ date: '2031-02-28', reason: 'thử huỷ' }).expect(409);
    // huỷ tháng 2 rồi chạy lại
    expect((await a.post(`/api/assets/depreciation/runs/${e2.id}/reverse`).send({ date: '2031-02-28', reason: 'sai bộ phận' }).expect(201)).body.assets).toBe(1);
    const runs = (await a.get('/api/assets/depreciation/runs?propertyId=LE_LODGE').expect(200)).body;
    expect(runs.find((x: { id: string }) => x.id === e2.id).reversedBy).toBeTruthy();
    await a.post('/api/assets/depreciation').send({ period: '2031-02', propertyId: 'LE_LODGE' }).expect(201);
    const r3 = (await a.post('/api/assets/depreciation').send({ period: '2031-03', propertyId: 'LE_LODGE' }).expect(201)).body;
    expect(await lines((await entryOf(r3.runs[0].voucherNo)).id)).toEqual([
      { acc: '6424', dr: 333334n, cr: 0n, p: 'LE_LODGE' },
      { acc: '2141', dr: 0n, cr: 333334n, p: 'LE_LODGE' },
    ]);
    const full = (await a.get(`/api/assets/${asset.id}`).expect(200)).body;
    expect(full).toMatchObject({ status: 'FULLY_DEPRECIATED', accumulated: '1000000', bookValue: '0', monthsPosted: 3 });
    expect(full.schedule.map((s: { amount: string }) => s.amount)).toEqual(['333333', '333333', '333334']);

    // thanh lý trước kỳ đã khấu hao bị chặn; thanh lý thu 200.000 tiền mặt
    await a.post(`/api/assets/${asset.id}/dispose`).send({ date: '2031-02-15', reason: 'hỏng' }).expect(409);
    const d = (await a.post(`/api/assets/${asset.id}/dispose`).send({ date: '2031-04-05', reason: 'bán phế liệu', proceeds: '200000', proceedsMethod: 'CASH' }).expect(201)).body;
    expect(await lines((await entryOf(d.voucherNo)).id)).toEqual([
      { acc: '2141', dr: 1000000n, cr: 0n, p: 'LE_LODGE' },
      { acc: '811', dr: 0n, cr: 0n, p: 'LE_LODGE' },
      { acc: '211', dr: 0n, cr: 1000000n, p: 'LE_LODGE' },
      { acc: '1111', dr: 200000n, cr: 0n, p: 'LE_LODGE' },
      { acc: '711', dr: 0n, cr: 200000n, p: 'LE_LODGE' },
    ].filter((l) => l.dr || l.cr));
    await a.post(`/api/assets/${asset.id}/dispose`).send({ date: '2031-04-06', reason: 'lần hai' }).expect(409);
  });

  it('CCDC đưa vào sổ đầu kỳ: phân bổ phần còn lại vào 242, thanh lý giữa chừng ghi 811 phần còn lại', async () => {
    const t = (
      await a
        .post('/api/assets')
        .send({ code: 'T-CC-01', name: 'Bộ chăn ga', kind: 'TOOL', propertyId: 'LE_JARDIN', usaliDept: 'ROOMS', expenseAccount: '6423', cost: '1200000', openingAccum: '200000', months: 4, startMonth: '2031-05', acquiredOn: '2030-12-01', source: 'OPENING' })
        .expect(201)
    ).body;
    expect(t).toMatchObject({ assetAccount: '242', accumAccount: null, voucherNo: null });
    const r = (await a.post('/api/assets/depreciation').send({ period: '2031-05', propertyId: 'LE_JARDIN' }).expect(201)).body;
    expect(await lines((await entryOf(r.runs[0].voucherNo)).id)).toEqual([
      { acc: '6423', dr: 250000n, cr: 0n, p: 'LE_JARDIN' },
      { acc: '242', dr: 0n, cr: 250000n, p: 'LE_JARDIN' },
    ]);
    const d = (await a.post(`/api/assets/${t.id}/dispose`).send({ date: '2031-06-10', reason: 'rách' }).expect(201)).body;
    expect(d.bookValue).toBe('750000');
    expect(await lines((await entryOf(d.voucherNo)).id)).toEqual([
      { acc: '811', dr: 750000n, cr: 0n, p: 'LE_JARDIN' },
      { acc: '242', dr: 0n, cr: 750000n, p: 'LE_JARDIN' },
    ]);
    // tài sản đã thanh lý không khấu hao nữa
    const pv = (await a.get('/api/assets/depreciation/preview?period=2031-06&propertyId=LE_JARDIN').expect(200)).body;
    expect(pv.lines.find((l: { code: string }) => l.code === 'T-CC-01')).toBeUndefined();
  });

  it('bút toán mẫu cấp công ty ghi một lần mỗi tháng; phân bổ chi phí chung theo tỷ lệ và theo số phòng', async () => {
    const tpl = (
      await a
        .post('/api/journal-templates')
        .send({ code: 'T-THUE-VP', name: 'Thuê văn phòng', voucherType: 'BN', description: 'Tiền thuê văn phòng công ty', lines: [{ account: '6427', side: 'D', amount: '10000001' }, { account: '1121', side: 'C', amount: '10000001' }] })
        .expect(201)
    ).body;
    await a.post('/api/journal-templates').send({ code: 'T-LECH', name: 'Lệch', description: 'Không cân', lines: [{ account: '6427', side: 'D', amount: '2' }, { account: '1121', side: 'C', amount: '1' }] }).expect(400);
    const p1 = (await a.post(`/api/journal-templates/${tpl.id}/post`).send({ date: '2031-07-05' }).expect(201)).body;
    expect(p1.voucherNo).toMatch(/^BN/);
    await a.post(`/api/journal-templates/${tpl.id}/post`).send({ date: '2031-07-20' }).expect(409);
    // sai số dòng số tiền; số tiền không cân
    await a.post(`/api/journal-templates/${tpl.id}/post`).send({ date: '2031-08-05', amounts: ['1'] }).expect(400);
    await a.post(`/api/journal-templates/${tpl.id}/post`).send({ date: '2031-08-05', amounts: ['2', '1'] }).expect(400);

    // 60/40 giữa Lodge và Jardin: 10.000.001 → 6.000.001 (phần lẻ cho tỷ lệ lớn) / 4.000.000
    const fixed = (
      await a
        .post('/api/allocation-rules')
        .send({ code: 'T-PB-VP', name: 'Chi phí văn phòng', account: '6427', basis: 'FIXED', targets: ['LE_LODGE', 'LE_JARDIN'], shares: [{ propertyId: 'LE_LODGE', percent: 60 }, { propertyId: 'LE_JARDIN', percent: 40 }] })
        .expect(201)
    ).body;
    await a.post('/api/allocation-rules').send({ code: 'T-PB-SAI', name: 'Sai', account: '6427', basis: 'FIXED', targets: ['LE_LODGE', 'LE_JARDIN'], shares: [{ propertyId: 'LE_LODGE', percent: 60 }, { propertyId: 'LE_JARDIN', percent: 30 }] }).expect(400);
    await a.post('/api/allocation-rules').send({ code: 'T-PB-TK', name: 'Sai TK', account: '1121', basis: 'ROOMS', targets: ['LE_LODGE'] }).expect(400);
    const pv = (await a.get(`/api/allocation-rules/${fixed.id}/preview?period=2031-07`).expect(200)).body;
    expect(pv).toMatchObject({ amount: '10000001', postingDate: '2031-07-31' });
    const run = (await a.post(`/api/allocation-rules/${fixed.id}/run`).send({ period: '2031-07' }).expect(201)).body;
    expect(await lines(run.id)).toEqual([
      { acc: '6427', dr: 0n, cr: 10000001n, p: null },
      { acc: '6427', dr: 6000001n, cr: 0n, p: 'LE_LODGE' },
      { acc: '6427', dr: 4000000n, cr: 0n, p: 'LE_JARDIN' },
    ]);
    await a.post(`/api/allocation-rules/${fixed.id}/run`).send({ period: '2031-07' }).expect(409);
    // đảo bằng màn kế toán rồi phân bổ lại: số gốc không bị đếm hai lần
    // người chạy phân bổ không tự đảo (kiểm soát hai người): kế toán khác đảo
    await a.post(`/api/accounting/entries/${run.id}/reverse`).send({ postingDate: '2031-07-31', reason: 'phân bổ lại' }).expect(403);
    await a.post('/api/users').send({ username: 'kt.doichieu', fullName: 'Kế toán đối chiếu', password: 'MatKhau@123', roles: [{ role: 'ACCOUNTANT', propertyId: null }] }).expect(201);
    const checker = client(ctx.app, await login(ctx.app, 'kt.doichieu', 'MatKhau@123'));
    await checker.post(`/api/accounting/entries/${run.id}/reverse`).send({ postingDate: '2031-07-31', reason: 'phân bổ lại' }).expect(201);
    expect((await a.get(`/api/allocation-rules/${fixed.id}/preview?period=2031-07`).expect(200)).body.amount).toBe('10000001');

    // theo số phòng: phân bổ lại cùng kỳ bằng quy tắc khác
    const rooms = (await a.post('/api/allocation-rules').send({ code: 'T-PB-PH', name: 'Theo phòng', account: '6427', basis: 'ROOMS', targets: ['LE_LODGE', 'LE_JARDIN'] }).expect(201)).body;
    const cnt = async (p: string) => ctx.prisma.room.count({ where: { propertyId: p, isActive: true } });
    const [lo, ja] = [await cnt('LE_LODGE'), await cnt('LE_JARDIN')];
    const rr = (await a.post(`/api/allocation-rules/${rooms.id}/run`).send({ period: '2031-07' }).expect(201)).body;
    const share = rr.shares.map((s: { propertyId: string; amount: string }) => [s.propertyId, BigInt(s.amount)]);
    const total = BigInt(lo + ja);
    const lodgeExp = (10000001n * BigInt(lo)) / total;
    const jardinExp = (10000001n * BigInt(ja)) / total;
    const rest = 10000001n - lodgeExp - jardinExp;
    expect(share).toEqual([
      ['LE_LODGE', lo >= ja ? lodgeExp + rest : lodgeExp],
      ['LE_JARDIN', lo >= ja ? jardinExp : jardinExp + rest],
    ]);

    // người dùng chỉ có quyền kế toán tại một cơ sở không chạy phân bổ cấp công ty
    await a.post('/api/users').send({ username: 'ts.acc', fullName: 'Kế toán Lodge', password: 'MatKhau@123', roles: [{ role: 'ACCOUNTANT', propertyId: 'LE_LODGE' }] }).expect(201);
    const acc = client(ctx.app, await login(ctx.app, 'ts.acc', 'MatKhau@123'));
    await acc.post(`/api/allocation-rules/${fixed.id}/run`).send({ period: '2031-08' }).expect(403);
    await acc.post('/api/assets').send({ code: 'T-TS-J', name: 'Khác cơ sở', kind: 'TOOL', propertyId: 'LE_JARDIN', expenseAccount: '6423', cost: '1', months: 1, acquiredOn: '2031-01-10', source: 'CASH' }).expect(403);
    const list = (await acc.get('/api/assets').expect(200)).body;
    expect(list.every((x: { propertyId: string }) => x.propertyId === 'LE_LODGE')).toBe(true);
  });
});
