import { client, login, makeApp } from './helpers';

/** Sổ kế toán pháp lý TT99: tài khoản, chứng từ cân Nợ/Có, bất biến, sổ cái, cân đối số phát sinh, kết chuyển và khoá sổ. */
describe('Sổ kế toán TT99', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let chief: ReturnType<typeof client>; // kế toán trưởng toàn chuỗi
  let acc: ReturnType<typeof client>; // kế toán một cơ sở
  const PW = 'MatKhau@123';
  const M = '2025-10'; // tháng cũ: mọi cơ sở đã qua ngày kinh doanh
  const d = (day: number) => `${M}-${String(day).padStart(2, '0')}`;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'ktt', fullName: 'Kế toán trưởng', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: null }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'kt.btq', fullName: 'Kế toán Boutique', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: 'LE_BOUTIQUE' }] }).expect(201);
    chief = client(ctx.app, await login(ctx.app, 'ktt', PW));
    acc = client(ctx.app, await login(ctx.app, 'kt.btq', PW));
  });
  afterAll(async () => ctx.app.close());

  const entry = (body: Record<string, unknown>) => ({ voucherType: 'TH', postingDate: d(5), description: 'Test', ...body });

  it('danh mục TT99: tài khoản tổng hợp không hạch toán, mở được tài khoản chi tiết', async () => {
    const list = (await chief.get('/api/accounting/accounts').expect(200)).body as { code: string; isPostable: boolean }[];
    const by = Object.fromEntries(list.map((a) => [a.code, a.isPostable]));
    expect(by).toMatchObject({ '111': false, '1111': true, '131': true, '333': false, '33311': true, '911': true });
    await acc.post('/api/accounting/accounts').send({ code: '12811', parentCode: '1281', name: 'Tiền gửi kỳ hạn MB' }).expect(403);
    await chief.post('/api/accounting/accounts').send({ code: '6427', parentCode: '642', name: 'Trùng' }).expect(409);
    await chief.post('/api/accounting/accounts').send({ code: '13101', parentCode: '1281', name: 'Sai đầu số' }).expect(400);
    await chief.post('/api/accounting/accounts').send({ code: '12811', parentCode: '1281', name: 'Tiền gửi kỳ hạn MB Bank' }).expect(201);
    await chief.post('/api/accounting/accounts').send({ code: '12812', parentCode: '1281', name: 'Tiền gửi kỳ hạn Vietcombank' }).expect(201);
    expect((await chief.get('/api/accounting/accounts').expect(200)).body.find((a: { code: string }) => a.code === '1281').isPostable).toBe(false);
  });

  it('chứng từ tay: cân Nợ/Có, đúng loại phiếu, đúng quyền cơ sở; ghi rồi không sửa được, sai thì đảo', async () => {
    // Góp vốn, mua công cụ, thu tiền mặt
    await chief.post('/api/accounting/entries').send(entry({ voucherType: 'BC', postingDate: d(1), description: 'Nhận vốn góp', lines: [{ accountCode: '1121', debit: '500000000' }, { accountCode: '4111', credit: '500000000' }] })).expect(201);
    await chief.post('/api/accounting/entries').send(entry({ lines: [{ accountCode: '153', debit: '100' }, { accountCode: '331', credit: '99' }] })).expect(400); // lệch
    await chief.post('/api/accounting/entries').send(entry({ lines: [{ accountCode: '111', debit: '100' }, { accountCode: '4111', credit: '100' }] })).expect(400); // TK tổng hợp
    await chief.post('/api/accounting/entries').send(entry({ voucherType: 'PT', lines: [{ accountCode: '6428', debit: '100' }, { accountCode: '1111', credit: '100' }] })).expect(400); // phiếu thu phải Nợ 111
    await acc.post('/api/accounting/entries').send(entry({ propertyId: 'LE_GARDEN', lines: [{ accountCode: '6428', debit: '100' }, { accountCode: '1111', credit: '100' }] })).expect(403);
    await acc.post('/api/accounting/entries').send(entry({ lines: [{ accountCode: '6428', debit: '100' }, { accountCode: '1111', credit: '100' }] })).expect(403); // không ghi cơ sở = toàn công ty
    const pc = await acc.post('/api/accounting/entries').send(entry({ voucherType: 'PC', postingDate: d(10), propertyId: 'LE_BOUTIQUE', counterparty: 'Cửa hàng ABC', description: 'Mua văn phòng phẩm', lines: [{ accountCode: '6423', debit: '2000000' }, { accountCode: '1331', debit: '200000' }, { accountCode: '1111', credit: '2200000' }] })).expect(201);
    expect(pc.body.voucherNo).toBe('PC2510-0001');
    await chief.post('/api/accounting/entries').send(entry({ voucherType: 'PT', postingDate: d(3), description: 'Rút tiền gửi nhập quỹ', lines: [{ accountCode: '1111', debit: '50000000' }, { accountCode: '1121', credit: '50000000' }] })).expect(201);
    await chief.post('/api/accounting/entries').send(entry({ postingDate: d(20), propertyId: 'LE_BOUTIQUE', description: 'Doanh thu dịch vụ', lines: [{ accountCode: '131', debit: '11000000' }, { accountCode: '5113', credit: '10000000' }, { accountCode: '33311', credit: '1000000' }] })).expect(201);

    // CSDL chặn sửa / xoá trực tiếp
    await expect(ctx.prisma.glLine.updateMany({ where: { entryId: pc.body.id }, data: { debit: 1n } })).rejects.toThrow(/GL_IMMUTABLE/);
    await expect(ctx.prisma.$executeRawUnsafe(`DELETE FROM gl_entries WHERE id = '${pc.body.id}'`)).rejects.toThrow(/GL_IMMUTABLE/);
    // CSDL chặn chứng từ tổng bằng 0 và dòng ghi cả hai bên, kể cả khi ghi thẳng không qua API
    await expect(ctx.prisma.$transaction(async (tx) => {
      const e = await tx.glEntry.create({ data: { voucherNo: `TEST0-${Date.now()}`, voucherType: 'TH', postingDate: new Date(pc.body.postingDate), docDate: new Date(pc.body.postingDate), description: 'thử tổng 0', lines: { create: [{ lineNo: 1, accountCode: '1111', debit: 0n, credit: 0n, postingDate: new Date(pc.body.postingDate) }, { lineNo: 2, accountCode: '1121', debit: 0n, credit: 0n, postingDate: new Date(pc.body.postingDate) }] } } });
      return e;
    })).rejects.toThrow(/gl_lines_amount_chk/);
    await expect(ctx.prisma.$transaction(async (tx) =>
      tx.glEntry.create({ data: { voucherNo: `TEST2-${Date.now()}`, voucherType: 'TH', postingDate: new Date(pc.body.postingDate), docDate: new Date(pc.body.postingDate), description: 'thử hai bên', lines: { create: [{ lineNo: 1, accountCode: '1111', debit: 5n, credit: 5n, postingDate: new Date(pc.body.postingDate) }, { lineNo: 2, accountCode: '1121', debit: 0n, credit: 0n, postingDate: new Date(pc.body.postingDate) }] } } }),
    )).rejects.toThrow(/gl_lines_amount_chk/);
    // và chặn chứng từ lệch dù ghi thẳng vào CSDL
    await expect(ctx.prisma.glEntry.create({ data: { voucherNo: 'X-1', voucherType: 'TH', postingDate: new Date(`${d(6)}T00:00:00Z`), docDate: new Date(`${d(6)}T00:00:00Z`), description: 'lệch', lines: { create: [{ lineNo: 1, accountCode: '6428', debit: 5n, postingDate: new Date() }, { lineNo: 2, accountCode: '1111', credit: 4n, postingDate: new Date() }] } } })).rejects.toThrow(/gl_lines_amount_chk/);

    // Kiểm soát hai người: người lập không tự đảo chứng từ của mình, kế toán trưởng đảo được
    const self = await acc.post(`/api/accounting/entries/${pc.body.id}/reverse`).send({ postingDate: d(11), reason: 'Ghi nhầm số tiền' }).expect(403);
    expect(self.body.message).toMatch(/cần hai người/);
    const rv = await chief.post(`/api/accounting/entries/${pc.body.id}/reverse`).send({ postingDate: d(11), reason: 'Ghi nhầm số tiền' }).expect(201);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'gl.entry.reverse', entityId: pc.body.id } });
    expect(log.after).toMatchObject({ maker: 'kt.btq', checker: 'ktt' });
    expect(rv.body.lines.map((l: { accountCode: string; debit: string; credit: string }) => [l.accountCode, l.debit, l.credit])).toEqual([['6423', '0', '2000000'], ['1331', '0', '200000'], ['1111', '2200000', '0']]);
    await chief.post(`/api/accounting/entries/${pc.body.id}/reverse`).send({ postingDate: d(11), reason: 'Lần hai' }).expect(409);
    await acc.post('/api/accounting/entries').send(entry({ voucherType: 'PC', postingDate: d(11), propertyId: 'LE_BOUTIQUE', description: 'Mua văn phòng phẩm (ghi lại)', lines: [{ accountCode: '6423', debit: '1000000' }, { accountCode: '1331', debit: '100000' }, { accountCode: '1111', credit: '1100000' }] })).expect(201);
  });

  it('sổ cái, sổ quỹ, cân đối số phát sinh: số dư đúng, tổng Nợ = tổng Có', async () => {
    const cash = await chief.get(`/api/accounting/ledger?account=111&from=${d(1)}&to=${d(31)}`).expect(200);
    expect(cash.body).toMatchObject({ opening: '0', closing: String(50000000 - 1100000), totals: { debit: String(50000000 + 2200000), credit: String(2200000 + 1100000) } });
    expect(cash.body.rows[0]).toMatchObject({ voucherNo: 'PT2510-0001', contra: ['1121'], balance: '50000000' });
    await acc.get(`/api/accounting/ledger?account=111&from=${d(1)}&to=${d(31)}`).expect(403); // sổ toàn công ty
    const own = await acc.get(`/api/accounting/ledger?account=111&from=${d(1)}&to=${d(31)}&propertyId=LE_BOUTIQUE`).expect(200);
    expect(own.body.closing).toBe('-1100000');

    const tb = await chief.get(`/api/accounting/trial-balance?from=${d(1)}&to=${d(31)}`).expect(200);
    expect(tb.body.totals.period.debit).toBe(tb.body.totals.period.credit);
    expect(tb.body.totals.closing.debit).toBe(tb.body.totals.closing.credit);
    const line = (c: string) => tb.body.lines.find((l: { code: string }) => l.code === c);
    expect(line('112').closing).toEqual({ debit: '450000000', credit: '0' }); // cộng dồn lên TK tổng hợp 112
    expect(line('5113').period).toEqual({ debit: '0', credit: '10000000' });
    const csv = await chief.get(`/api/accounting/trial-balance.csv?from=${d(1)}&to=${d(31)}`).expect(200);
    expect(csv.text).toContain('Số hiệu TK,Tên tài khoản,Dư Nợ đầu kỳ');
  });

  it('khoá sổ: kết chuyển doanh thu, chi phí sang 911 và lãi sang 4212; kỳ đã khoá thì CSDL chặn ghi; mở lại chỉ quản trị', async () => {
    await acc.post(`/api/accounting/periods/${M}/close`).expect(403);
    // tháng chưa tới: lời từ chối nêu cơ sở bằng tên và ngày dd/mm/yyyy (trước là mã LE_GARDEN và ngày 2026-12-26)
    const ahead = await chief.post('/api/accounting/periods/2099-12/close').expect(409);
    expect(ahead.body.message).toMatch(/^Chưa chạy Night Audit hết tháng: .*Le Garden \(đang ở ngày \d{2}\/\d{2}\/\d{4}\)/);
    expect(ahead.body.message).not.toMatch(/LE_[A-Z]+|\d{4}-\d{2}-\d{2}/);
    const c = await chief.post(`/api/accounting/periods/${M}/close`).expect(200);
    const kc = await chief.get(`/api/accounting/entries/${c.body.closingEntryId}`).expect(200);
    expect(kc.body.voucherType).toBe('KC');
    const tb = await chief.get(`/api/accounting/trial-balance?from=${d(1)}&to=${d(31)}`).expect(200);
    const line = (code: string) => tb.body.lines.find((l: { code: string }) => l.code === code);
    expect(line('5113').closing).toEqual({ debit: '0', credit: '0' });
    expect(line('642').closing).toEqual({ debit: '0', credit: '0' });
    expect(line('911').closing).toEqual({ debit: '0', credit: '0' });
    expect(line('4212').closing).toEqual({ debit: '0', credit: String(10000000 - 1000000) }); // lãi = 10tr doanh thu - 1tr chi phí

    await chief.post('/api/accounting/entries').send(entry({ postingDate: d(15), lines: [{ accountCode: '6428', debit: '100' }, { accountCode: '1111', credit: '100' }] })).expect(409);
    await expect(ctx.prisma.glEntry.create({ data: { voucherNo: 'X-2', voucherType: 'TH', postingDate: new Date(`${d(15)}T00:00:00Z`), docDate: new Date(`${d(15)}T00:00:00Z`), description: 'lén' } })).rejects.toThrow(/GL_PERIOD_CLOSED/);
    await chief.post(`/api/accounting/periods/${M}/close`).expect(409);
    expect((await chief.get('/api/accounting/periods').expect(200)).body.find((p: { month: string }) => p.month === M).status).toBe('CLOSED');

    await chief.post(`/api/accounting/periods/${M}/reopen`).send({ reason: 'Bổ sung hoá đơn điện' }).expect(403);
    await ctx.http().post(`/api/accounting/periods/${M}/reopen`).send({ reason: 'Bổ sung hoá đơn điện' }).expect(200);
    await chief.post('/api/accounting/entries').send(entry({ voucherType: 'PC', postingDate: d(30), description: 'Tiền điện tháng 10', lines: [{ accountCode: '6427', debit: '3000000' }, { accountCode: '1111', credit: '3000000' }] })).expect(201);
    await chief.post(`/api/accounting/periods/${M}/close`).expect(200);
    const tb2 = await chief.get(`/api/accounting/trial-balance?from=${d(1)}&to=${d(31)}`).expect(200);
    expect(tb2.body.lines.find((l: { code: string }) => l.code === '4212').closing).toEqual({ debit: '0', credit: String(10000000 - 1000000 - 3000000) });
    expect(tb2.body.lines.find((l: { code: string }) => l.code === '6427').closing).toEqual({ debit: '0', credit: '0' });
  });

  it('Night Audit cũ ghi bổ sung vào sổ cái một lần', async () => {
    const na = await ctx.prisma.nightAudit.create({ data: { propertyId: 'LE_JARDIN', businessDate: new Date('2025-11-03T00:00:00Z'), status: 'COMPLETED' } });
    await ctx.prisma.journalLine.createMany({ data: [
      { nightAuditId: na.id, propertyId: 'LE_JARDIN', businessDate: new Date('2025-11-03T00:00:00Z'), voucherNo: 'NA-JRD-20251103', lineNo: 1, description: 'Doanh thu Phòng', debitAccount: '131', creditAccount: '5113', amount: 3000000n, usaliDept: 'ROOMS' },
      { nightAuditId: na.id, propertyId: 'LE_JARDIN', businessDate: new Date('2025-11-03T00:00:00Z'), voucherNo: 'NA-JRD-20251103', lineNo: 2, description: 'Thu tiền', debitAccount: '1111', creditAccount: '131', amount: 3000000n, usaliDept: null },
    ] });
    await chief.post('/api/accounting/backfill-night-audits').expect(403);
    const r = await ctx.http().post('/api/accounting/backfill-night-audits').expect(200);
    expect(r.body.posted).toBeGreaterThanOrEqual(1);
    expect((await ctx.http().post('/api/accounting/backfill-night-audits').expect(200)).body.posted).toBe(0);
    expect(await ctx.prisma.glLine.count({ where: { entry: { sourceRef: `NA:${na.id}` } } })).toBe(4);
  });
});
