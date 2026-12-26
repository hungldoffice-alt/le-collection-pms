import { addDays, type IsoDate } from '@lc/shared';
import { randomUUID } from 'node:crypto';
import { postNightAuditTx } from '../src/accounting/accounting.service';
import { LedgerService } from '../src/accounting/ledger.service';
import { client, login, makeApp, window } from './helpers';

// Bộ này kiểm luồng thu công nợ; kiểm soát hợp đồng điện tử được kiểm ở hardening-40
process.env.ECONTRACT_GUARD = 'off';

/**
 * Thu tiền đối tác chỉ còn một đường (phiếu thu ở Công nợ phải thu), huỷ phiếu thu, và các khoản thu đã ghi theo cách cũ.
 * Ba lỗi đã tái hiện ngày 26/12/2026 trước khi sửa:
 *  A. thu ở Kế toán (POST /accounting/settlements, AGENT) chỉ ghi sổ cái: hoá đơn công nợ vẫn mở, hạn mức vẫn bị chiếm;
 *  C. đảo chứng từ phiếu thu ở Kế toán: sổ cái ghi nợ lại nhưng hoá đơn vẫn "đã thu";
 *  và dữ liệu đã ghi theo hai cách đó phải sửa được bằng tay, không tự sửa.
 */
describe('Phiếu thu công nợ: một đường thu, huỷ phiếu thu, khoản thu ghi ở Kế toán theo cách cũ', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  let maker: ReturnType<typeof client>;
  let checker: ReturnType<typeof client>;
  let apOnly: ReturnType<typeof client>;
  let arOnly: ReturnType<typeof client>;
  const P = 'LE_JARDIN';
  const PW = 'MatKhau@123';
  let bd: IsoDate;

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
    for (const username of ['kt.thu1', 'kt.thu2']) await a.post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: null }] }).expect(201);
    // chức danh mặc định: Kế toán công nợ phải trả chỉ có quyền trả nhà cung cấp; Kế toán công nợ phải thu có Thu công nợ, không có Đảo chứng từ
    const pos = (await a.get('/api/positions').expect(200)).body as { id: string; code: string }[];
    const title = (code: string) => pos.find((p) => p.code === code)!.id;
    await a.post('/api/users').send({ username: 'kt.phaitra', fullName: 'Kế toán công nợ phải trả', password: PW, positions: [{ positionId: title('AP'), propertyId: null }] }).expect(201);
    await a.post('/api/users').send({ username: 'kt.phaithu', fullName: 'Kế toán công nợ phải thu', password: PW, positions: [{ positionId: title('AR'), propertyId: null }] }).expect(201);
    maker = client(ctx.app, await login(ctx.app, 'kt.thu1', PW));
    checker = client(ctx.app, await login(ctx.app, 'kt.thu2', PW));
    apOnly = client(ctx.app, await login(ctx.app, 'kt.phaitra', PW));
    arOnly = client(ctx.app, await login(ctx.app, 'kt.phaithu', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10) as IsoDate;
  });
  afterAll(async () => ctx.app.close());

  const freeRoom = async (checkIn: string, checkOut: string) => {
    const g = (await a.get(`/api/properties/${P}/grid?from=${checkIn}&to=${checkOut}`).expect(200)).body;
    const ids = (g.rooms as { id: string; nights: { state: string }[] }[]).filter((r) => r.nights.every((n) => n.state === 'FREE')).map((r) => r.id);
    return ctx.prisma.room.findFirstOrThrow({ where: { id: { in: ids } } });
  };
  /** Chuyển công nợ từ folio (sinh hoá đơn công nợ) và ghi sổ như kiểm toán đêm làm: Nợ 131 đối tác */
  const cityLedger = async (agentId: string, guest: string, amount: string) => {
    const w = window(1);
    const room = await freeRoom(w.checkIn, w.checkOut);
    const r = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: guest }, ...w, rooms: [{ roomId: room.id, ratePerNight: '1000000' }] }).expect(201)).body as { folios: { id: string }[] };
    const res = await a.post(`/api/folios/${r.folios[0].id}/payments`).send({ method: 'CITY_LEDGER', amount, agentId });
    if (res.status === 201) {
      const ledger = ctx.app.get(LedgerService);
      await ctx.prisma.$transaction((tx) => postNightAuditTx(ledger, tx, { id: randomUUID(), propertyId: P, businessDate: bd }, [{ description: 'Doanh thu phòng', debitAccount: '131', creditAccount: '5113', amount: BigInt(amount), usaliDept: 'ROOMS' }], [{ method: 'CITY_LEDGER', amount: BigInt(amount), agentId }]));
    }
    return res;
  };
  /** Số dư Nợ TK 131 của đối tác trên sổ cái */
  const gl131 = async (agentId: string) => {
    const s = await ctx.prisma.glLine.aggregate({ where: { accountCode: { startsWith: '131' }, partnerType: 'AGENT', partnerId: agentId }, _sum: { debit: true, credit: true } });
    return ((s._sum.debit ?? 0n) - (s._sum.credit ?? 0n)).toString();
  };
  /** Số dòng sổ cái của đối tác: không đổi nghĩa là không có bút toán nào được ghi thêm cho đối tác đó */
  const glLines = (agentId: string) => ctx.prisma.glLine.count({ where: { partnerType: 'AGENT', partnerId: agentId } });
  type Acc = { id: string; outstanding: string; openInvoices: number; unapplied: string; available: string | null };
  const account = async (agentId: string) => ((await a.get('/api/ar/accounts').expect(200)).body as Acc[]).find((x) => x.id === agentId)!;
  type Inv = { id: string; invoiceNo: string; status: string; open: string; foreignOpen: string | null };
  const invoices = async (agentId: string) => (await a.get(`/api/ar/invoices?agentId=${agentId}`).expect(200)).body as Inv[];
  type Rec = { id: string; receiptNo: string; glEntryId: string; amount: string; applied: string; unapplied: string; cancelled: { voucherNo: string; date: string; by: string | null } | null; needsUnapply: boolean };
  const receipts = async (agentId: string) => (await a.get(`/api/ar/receipts?agentId=${agentId}`).expect(200)).body as Rec[];
  const company = async (code: string, name: string) => (await a.post('/api/ar/companies').send({ code, name, paymentTermDays: 0, creditLimit: '6000000' }).expect(201)).body as { id: string };

  let agentA: string;
  let receiptA: Rec;

  it('thu tiền đối tác ở Kế toán bị từ chối, sổ cái không đổi; lập phiếu thu thì hoá đơn đóng và hạn mức được trả lại', async () => {
    agentA = (await company('CTY-RC1', 'Công ty RC1')).id;
    await cityLedger(agentA, 'Khách RC1-1', '5000000').then((r) => expect(r.status).toBe(201));
    expect(await gl131(agentA)).toBe('5000000');

    const linesBefore = await glLines(agentA);
    const old = await maker.post('/api/accounting/settlements').send({ partnerType: 'AGENT', partnerId: agentA, method: 'BANK', amount: '5000000', postingDate: bd, propertyId: P }).expect(409);
    expect(old.body.code).toBe('AR_RECEIPT_ONLY');
    expect(old.body.message).toContain('Công nợ phải thu');
    // người chỉ có quyền trả nhà cung cấp trước đây thu được tiền đối tác qua đường này: nay cũng bị từ chối, và không lập được phiếu thu
    await apOnly.post('/api/accounting/settlements').send({ partnerType: 'AGENT', partnerId: agentA, method: 'BANK', amount: '5000000', postingDate: bd }).expect(409);
    await apOnly.post('/api/ar/receipts').send({ agentId: agentA, method: 'BANK', amount: '5000000', date: bd, autoApply: true }).expect(403);
    expect(await glLines(agentA)).toBe(linesBefore);
    expect(await gl131(agentA)).toBe('5000000');

    receiptA = (await maker.post('/api/ar/receipts').send({ agentId: agentA, propertyId: P, method: 'BANK', amount: '5000000', date: bd, autoApply: true }).expect(201)).body;
    expect(receiptA).toMatchObject({ applied: '5000000', unapplied: '0', cancelled: null, needsUnapply: false });
    expect((await invoices(agentA)).map((i) => [i.status, i.open])).toEqual([['PAID', '0']]);
    expect(await account(agentA)).toMatchObject({ outstanding: '0', openInvoices: 0, unapplied: '0', available: '6000000' });
    expect(await gl131(agentA)).toBe('0');
    // trước khi sửa, khoản chuyển thêm này bị chặn "Vượt hạn mức công nợ" vì hoá đơn 5 triệu vẫn mở
    await cityLedger(agentA, 'Khách RC1-2', '2000000').then((r) => expect(r.status).toBe(201));
  });

  it('chứng từ phiếu thu không đảo được ở Kế toán; huỷ phiếu thu cần người thứ hai; huỷ xong hoá đơn mở lại, sổ cái và công nợ theo hoá đơn khớp nhau', async () => {
    const rv = await checker.post(`/api/accounting/entries/${receiptA.glEntryId}/reverse`).send({ postingDate: bd, reason: 'Ghi nhầm phiếu thu' }).expect(409);
    expect(rv.body.message).toContain('Huỷ phiếu thu');
    expect(await ctx.prisma.glEntry.count({ where: { reversalOfId: receiptA.glEntryId } })).toBe(0);

    // kiểm soát hai người như đảo chứng từ sổ cái: người lập phiếu không tự huỷ
    const self = await maker.post(`/api/ar/receipts/${receiptA.id}/cancel`).send({ postingDate: bd, reason: 'Ghi nhầm đối tác' }).expect(403);
    expect(self.body.message).toContain('hai người');
    await checker.post(`/api/ar/receipts/${receiptA.id}/cancel`).send({ postingDate: addDays(bd, -1), reason: 'Ghi nhầm đối tác' }).expect(400);
    await checker.post(`/api/ar/receipts/${receiptA.id}/cancel`).send({ postingDate: bd, reason: 'abc' }).expect(400);
    await apOnly.post(`/api/ar/receipts/${receiptA.id}/cancel`).send({ postingDate: bd, reason: 'Ghi nhầm đối tác' }).expect(403);
    // huỷ phiếu thu ghi bút toán đảo: có quyền Thu công nợ mà không có quyền Đảo chứng từ thì chưa huỷ được (không ai có thêm quyền đảo sổ)
    const noRev = await arOnly.post(`/api/ar/receipts/${receiptA.id}/cancel`).send({ postingDate: bd, reason: 'Ghi nhầm đối tác' }).expect(403);
    expect(noRev.body.message).toContain('Đảo chứng từ');
    expect(await ctx.prisma.glEntry.count({ where: { reversalOfId: receiptA.glEntryId } })).toBe(0);
    expect((await invoices(agentA)).map((i) => i.status)).toEqual(['PAID', 'OPEN']);

    const done = (await checker.post(`/api/ar/receipts/${receiptA.id}/cancel`).send({ postingDate: bd, reason: 'Ghi nhầm đối tác' }).expect(201)).body as Rec;
    expect(done).toMatchObject({ applied: '0', unapplied: '0', needsUnapply: false });
    expect(done.cancelled).toMatchObject({ date: bd, by: 'kt.thu2' });
    expect(done.cancelled!.voucherNo).toMatch(/^TH/);
    const reversal = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { reversalOfId: receiptA.glEntryId }, include: { lines: true } });
    expect(reversal.description).toContain(`huỷ phiếu thu ${receiptA.receiptNo}: Ghi nhầm đối tác`);
    expect(reversal.lines.map((l) => [l.accountCode, l.debit, l.credit]).sort()).toEqual([['1121', 0n, 5000000n], ['131', 5000000n, 0n]]);

    // hoá đơn mở lại; số còn nợ theo hoá đơn bằng đúng số dư 131 trên sổ cái (trước khi sửa: sổ cái 7 triệu, công nợ 2 triệu)
    expect((await invoices(agentA)).map((i) => [i.status, i.open])).toEqual([['OPEN', '5000000'], ['OPEN', '2000000']]);
    expect(await account(agentA)).toMatchObject({ outstanding: '7000000', openInvoices: 2, unapplied: '0', available: '-1000000' });
    expect(await gl131(agentA)).toBe('7000000');
    const st = (await a.get(`/api/ar/statement?agentId=${agentA}&from=${addDays(bd, -1)}&to=${addDays(bd, 400)}`).expect(200)).body as { closing: string; totals: { debit: string; credit: string }; lines: { no: string; description: string; debit: string; credit: string }[] };
    expect(st.closing).toBe('7000000');
    expect(st.totals).toEqual({ debit: '12000000', credit: '5000000' });
    expect(st.lines.find((l) => l.no === done.cancelled!.voucherNo)).toMatchObject({ description: `Huỷ phiếu thu ${receiptA.receiptNo}`, debit: '5000000', credit: '0' });
    // dòng huỷ đứng sau chính phiếu thu nó huỷ
    expect(st.lines.findIndex((l) => l.no === done.cancelled!.voucherNo)).toBeGreaterThan(st.lines.findIndex((l) => l.no === receiptA.receiptNo));
    // dư nợ tín dụng tổng không trừ tiền của phiếu đã huỷ
    expect((await a.get(`/api/ar/accounts/${agentA}/exposure`).expect(200)).body.ar).toBe('7000000');

    // huỷ lần hai, cấn trừ phiếu đã huỷ: từ chối
    await checker.post(`/api/ar/receipts/${receiptA.id}/cancel`).send({ postingDate: bd, reason: 'Huỷ lần hai' }).expect(409);
    const [i1] = await invoices(agentA);
    const ap = await checker.post(`/api/ar/receipts/${receiptA.id}/apply`).send({ allocations: [{ invoiceId: i1.id, amount: '1000000' }] }).expect(409);
    expect(ap.body.message).toContain('đã huỷ');
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'ar.receipt_cancel', entityId: receiptA.id } });
    expect(log).toMatchObject({ actor: 'kt.thu2', sensitive: true });
    expect(log.after).toMatchObject({ reversal: done.cancelled!.voucherNo, reason: 'Ghi nhầm đối tác', maker: 'kt.thu1', checker: 'kt.thu2', alreadyReversedInLedger: false });
  });

  it('khoản thu ghi ở Kế toán theo cách cũ: hiện trong danh sách, kế toán nhận thành phiếu thu để cấn hoá đơn, sổ cái giữ nguyên', async () => {
    const agent = (await company('CTY-RC2', 'Công ty RC2')).id;
    await cityLedger(agent, 'Khách RC2-1', '5000000').then((r) => expect(r.status).toBe(201));
    // ghi như nút "Thu tiền đối tác" cũ đã ghi: chỉ có chứng từ sổ cái, nguồn SETTLEMENT
    const ledger = ctx.app.get(LedgerService);
    const legacy = (amount: bigint, voucherType: 'BC' | 'PT' = 'BC') =>
      ctx.prisma.$transaction((tx) => ledger.postTx(tx, { voucherType, postingDate: bd, propertyId: P, description: 'Thu tiền công nợ Công ty RC2', counterparty: 'Công ty RC2', source: 'SETTLEMENT', actor: 'ke.toan.cu', lines: [{ account: voucherType === 'PT' ? '1111' : '1121', debit: amount, description: 'Thu tiền công nợ' }, { account: '131', credit: amount, description: 'Thu tiền công nợ', partnerType: 'AGENT', partnerId: agent }] }));
    const old = await legacy(5000000n);
    // trạng thái lỗi của dữ liệu cũ: sổ cái về 0, công nợ theo hoá đơn vẫn 5 triệu
    expect(await gl131(agent)).toBe('0');
    expect(await account(agent)).toMatchObject({ outstanding: '5000000', available: '1000000' });

    type Unlinked = { glEntryId: string; voucherNo: string; date: string; method: string; amount: string; createdBy: string | null; agent: { name: string } };
    const list = async () => (await maker.get('/api/ar/unlinked-receipts').expect(200)).body as Unlinked[];
    expect((await list()).find((x) => x.glEntryId === old.id)).toMatchObject({ voucherNo: old.voucherNo, date: bd, method: 'BANK', amount: '5000000', createdBy: 'ke.toan.cu', agent: { name: 'Công ty RC2' } });
    await a.get('/api/ar/unlinked-receipts').expect(200);
    await apOnly.post('/api/ar/unlinked-receipts/adopt').send({ glEntryId: old.id, autoApply: true }).expect(403);

    const linesBefore = await glLines(agent);
    const r = (await maker.post('/api/ar/unlinked-receipts/adopt').send({ glEntryId: old.id, autoApply: true }).expect(201)).body as Rec & { createdBy: string; method: string; date: string };
    expect(r).toMatchObject({ receiptNo: old.voucherNo, glEntryId: old.id, amount: '5000000', applied: '5000000', unapplied: '0', method: 'BANK', createdBy: 'ke.toan.cu', cancelled: null });
    expect(r.date.slice(0, 10)).toBe(bd);
    // không ghi thêm bút toán nào: sổ cái giữ nguyên
    expect(await glLines(agent)).toBe(linesBefore);
    expect(await gl131(agent)).toBe('0');
    expect((await invoices(agent)).map((i) => [i.status, i.open])).toEqual([['PAID', '0']]);
    expect(await account(agent)).toMatchObject({ outstanding: '0', unapplied: '0', available: '6000000' });
    expect((await list()).some((x) => x.glEntryId === old.id)).toBe(false);
    await maker.post('/api/ar/unlinked-receipts/adopt').send({ glEntryId: old.id }).expect(409);
    expect(await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'ar.receipt_adopt', entityId: r.id } })).toMatchObject({ actor: 'kt.thu1', sensitive: true });
    // đã là phiếu thu công nợ: không đảo ở Kế toán được nữa
    await checker.post(`/api/accounting/entries/${old.id}/reverse`).send({ postingDate: bd, reason: 'Thử đảo khoản đã nhận' }).expect(409);

    // nhận không tự cấn: tiền nằm ở "tiền thu chưa cấn trừ" (đối tác trả trước, hoặc nợ đầu kỳ không có hoá đơn công nợ)
    const cash = await legacy(1500000n, 'PT');
    const r2 = (await maker.post('/api/ar/unlinked-receipts/adopt').send({ glEntryId: cash.id }).expect(201)).body as Rec & { method: string };
    expect(r2).toMatchObject({ method: 'CASH', applied: '0', unapplied: '1500000' });
    expect((await account(agent)).unapplied).toBe('1500000');

    // chứng từ cũ đã đảo, chứng từ trả nhà cung cấp, chứng từ không tồn tại: không nằm trong danh sách, không nhận được
    const reversed = await legacy(700000n);
    await ctx.prisma.$transaction((tx) => ledger.reverseTx(tx, reversed.id, bd, 'ghi nhầm', 'ke.toan.cu'));
    const sup = (await a.post('/api/accounting/suppliers').send({ code: 'RC-NCC1', name: 'Nhà cung cấp RC', paymentTermDays: 10 }).expect(201)).body as { id: string };
    const pay = (await maker.post('/api/accounting/settlements').send({ partnerType: 'SUPPLIER', partnerId: sup.id, method: 'BANK', amount: '900000', postingDate: bd, propertyId: P }).expect(201)).body as { id: string };
    const ids = (await list()).map((x) => x.glEntryId);
    expect(ids).not.toContain(reversed.id);
    expect(ids).not.toContain(pay.id);
    for (const glEntryId of [reversed.id, pay.id, randomUUID()]) await maker.post('/api/ar/unlinked-receipts/adopt').send({ glEntryId }).expect(409);
  });

  it('chứng từ phiếu thu đã bị đảo ở Kế toán từ trước: phiếu hiện là đã huỷ và còn cấn hoá đơn, kế toán hoàn tất huỷ thì hoá đơn mở lại, không đảo lần hai', async () => {
    const agent = (await company('CTY-RC3', 'Công ty RC3')).id;
    await cityLedger(agent, 'Khách RC3-1', '5000000').then((r) => expect(r.status).toBe(201));
    const r = (await maker.post('/api/ar/receipts').send({ agentId: agent, propertyId: P, method: 'BANK', amount: '5000000', date: bd, autoApply: true }).expect(201)).body as Rec;
    // đảo thẳng trên sổ cái như màn Kế toán cho phép trước khi sửa
    const ledger = ctx.app.get(LedgerService);
    const rev = await ctx.prisma.$transaction((tx) => ledger.reverseTx(tx, r.glEntryId, bd, 'Ghi nhầm phiếu thu', 'kt.thu2'));
    expect(await gl131(agent)).toBe('5000000');

    const before = (await receipts(agent)).find((x) => x.id === r.id)!;
    expect(before).toMatchObject({ applied: '5000000', unapplied: '0', needsUnapply: true });
    expect(before.cancelled).toMatchObject({ voucherNo: rev.voucherNo, by: 'kt.thu2' });
    // tiền của phiếu đã huỷ không tính là tiền thu chưa cấn trừ; hoá đơn vẫn "đã thu" cho tới khi kế toán hoàn tất
    expect(await account(agent)).toMatchObject({ outstanding: '0', unapplied: '0' });

    // chứng từ đã đảo rồi nên bước này chỉ gỡ cấn trừ (như Huỷ cấn trừ): quyền Thu công nợ là đủ, không đảo sổ cái lần hai
    const done = (await arOnly.post(`/api/ar/receipts/${r.id}/cancel`).send({ postingDate: bd, reason: 'Hoàn tất huỷ phiếu thu đã đảo' }).expect(201)).body as Rec;
    expect(done).toMatchObject({ applied: '0', unapplied: '0', needsUnapply: false });
    expect(done.cancelled!.voucherNo).toBe(rev.voucherNo);
    expect(await ctx.prisma.glEntry.count({ where: { reversalOfId: r.glEntryId } })).toBe(1);
    expect((await invoices(agent)).map((i) => [i.status, i.open])).toEqual([['OPEN', '5000000']]);
    expect(await account(agent)).toMatchObject({ outstanding: '5000000', unapplied: '0', available: '1000000' });
    expect(await gl131(agent)).toBe('5000000');
    expect((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'ar.receipt_cancel', entityId: r.id } })).after).toMatchObject({ alreadyReversedInLedger: true, reversal: rev.voucherNo });
    await arOnly.post(`/api/ar/receipts/${r.id}/cancel`).send({ postingDate: bd, reason: 'Hoàn tất lần hai' }).expect(409);
  });

  it('huỷ phiếu thu ngoại tệ: bút toán chênh lệch tỷ giá của dòng cấn trừ được ghi ngược, chứng từ chênh lệch không đảo tay được ở Kế toán', async () => {
    await a.put('/api/exchange-rates').send({ currency: 'USD', date: bd, rate: '25000' }).expect(200);
    const usd = (await a.post('/api/ar/companies').send({ code: 'CTY-RC4', name: 'Lữ hành RC4', paymentTermDays: 30 }).expect(201)).body as { id: string };
    await a.patch(`/api/ar/accounts/${usd.id}`).send({ billingCurrency: 'USD' }).expect(200);
    await cityLedger(usd.id, 'Khách RC4-1', '10000000').then((r) => expect(r.status).toBe(201));
    // thu 400 USD × 25.500: hoá đơn giảm 10.000.000 theo tỷ giá ghi sổ, phiếu thu dùng 10.200.000, lãi tỷ giá 200.000
    const r = (await maker.post('/api/ar/receipts').send({ agentId: usd.id, propertyId: P, method: 'BANK', currency: 'USD', foreignAmount: '400', settledFxRate: '25500', date: bd, autoApply: true }).expect(201)).body as Rec;
    expect(r).toMatchObject({ amount: '10200000', unapplied: '0' });
    const al = await ctx.prisma.arAllocation.findFirstOrThrow({ where: { receiptId: r.id } });
    expect(al.fxDiff).toBe(200000n);
    expect(await gl131(usd.id)).toBe('0');
    const fx = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `FXR:${al.id}` } });
    const no = await checker.post(`/api/accounting/entries/${fx.id}/reverse`).send({ postingDate: bd, reason: 'Thử đảo chênh lệch tỷ giá' }).expect(409);
    expect(no.body.message).toContain('Huỷ cấn trừ');

    await checker.post(`/api/ar/receipts/${r.id}/cancel`).send({ postingDate: bd, reason: 'Ngân hàng trả lại lệnh chuyển' }).expect(201);
    const back = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `FXRV:${al.id}` }, include: { lines: true } });
    expect(back.lines.map((l) => [l.accountCode, l.debit, l.credit]).sort()).toEqual([['131', 0n, 200000n], ['515', 200000n, 0n]]);
    // bút toán ngược chênh lệch tỷ giá ghi cùng ngày hạch toán với chứng từ đảo của phiếu thu
    expect(back.postingDate.toISOString().slice(0, 10)).toBe(bd);
    expect((await invoices(usd.id)).map((i) => [i.status, i.open, i.foreignOpen])).toEqual([['OPEN', '10000000', '400']]);
    // sổ cái 131 về đúng số hoá đơn 10.000.000; tiền ngoại tệ 1122 về 0
    expect(await gl131(usd.id)).toBe('10000000');
    const bank = await ctx.prisma.glLine.aggregate({ where: { accountCode: '1122', entry: { OR: [{ id: r.glEntryId }, { reversalOfId: r.glEntryId }] } }, _sum: { debit: true, credit: true } });
    expect((bank._sum.debit ?? 0n) - (bank._sum.credit ?? 0n)).toBe(0n);
    // sao kê đối tác (có dòng chênh lệch tỷ giá và dòng huỷ phiếu thu) khép đúng số dư sổ cái
    expect((await a.get(`/api/ar/statement?agentId=${usd.id}&from=${addDays(bd, -1)}&to=${addDays(bd, 400)}`).expect(200)).body.closing).toBe('10000000');
    // phiếu ngoại tệ đã huỷ không còn trong bảng đánh giá lại tỷ giá
    const reval = (await a.get(`/api/ar/fx-revaluation?asOf=${bd}`).expect(200)).body as { rows: { kind: string; id: string; agent: string; openForeign: string }[] };
    expect(reval.rows.filter((x) => x.agent === 'Lữ hành RC4').map((x) => [x.kind, x.openForeign])).toEqual([['INVOICE', '400']]);
  });
});
