import { randomUUID } from 'node:crypto';
import { LedgerService } from '../src/accounting/ledger.service';
import { postNightAuditTx } from '../src/accounting/accounting.service';
import { client, login, makeApp, room, window } from './helpers';

/** Công nợ theo đối tượng: city ledger sang đối tác, nhà cung cấp, hoá đơn đầu vào, thu/trả công nợ, tuổi nợ. */
describe('Công nợ phải thu, phải trả', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let chief: ReturnType<typeof client>;
  let acc: ReturnType<typeof client>;
  let agentId: string;
  let supplierId: string;
  const PW = 'MatKhau@123';
  const M = '2025-11';
  const d = (day: number) => `${M}-${String(day).padStart(2, '0')}`;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'ktt.cn', fullName: 'Kế toán trưởng', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: null }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'kt.lodge', fullName: 'Kế toán Lodge', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: 'LE_LODGE' }] }).expect(201);
    chief = client(ctx.app, await login(ctx.app, 'ktt.cn', PW));
    acc = client(ctx.app, await login(ctx.app, 'kt.lodge', PW));
    agentId = (await ctx.prisma.salesAgent.create({ data: { code: 'CN-TA1', name: 'Đại lý Công Nợ', kind: 'TA', paymentTermDays: 15 } })).id;
  });
  afterAll(async () => ctx.app.close());

  it('chuyển công nợ (city ledger): bắt buộc đối tác; Night Audit chuyển 131 khách sang 131 đối tác', async () => {
    const r = await room(ctx.prisma, 'LE_LODGE', 'T01');
    const res = await ctx.http().post('/api/reservations').send({ propertyId: 'LE_LODGE', guest: { fullName: 'Khách đoàn' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201);
    const folioId = res.body.folios[0].id;
    await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CITY_LEDGER', amount: '5000000' }).expect(400);
    await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CASH', amount: '100', agentId }).expect(400);
    const p = await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CITY_LEDGER', amount: '5000000', agentId }).expect(201);
    expect(p.body.agentId).toBe(agentId);

    // Ghi sổ như Night Audit làm (ngày cũ để không ảnh hưởng ngày kinh doanh của các test khác)
    const ledger = ctx.app.get(LedgerService);
    const e = await ctx.prisma.$transaction((tx) =>
      postNightAuditTx(ledger, tx, { id: randomUUID(), propertyId: 'LE_LODGE', businessDate: d(2) }, [{ description: 'Doanh thu phòng', debitAccount: '131', creditAccount: '5113', amount: 5000000n, usaliDept: 'ROOMS' }], [{ method: 'CITY_LEDGER', amount: 5000000n, agentId }]),
    );
    expect(e!.lines.filter((l) => l.partnerType === 'AGENT')).toMatchObject([{ accountCode: '131', debit: 5000000n, partnerId: agentId }]);

    const bal = await chief.get(`/api/accounting/partners?account=131&from=${d(1)}&to=${d(30)}`).expect(200);
    expect(bal.body.lines.find((l: { partnerId: string }) => l.partnerId === agentId)).toMatchObject({ name: 'Đại lý Công Nợ', closing: { debit: '5000000', credit: '0' } });
  });

  it('nhà cung cấp và hoá đơn đầu vào: Nợ chi phí + 1331, Có 331 theo NCC; chống nhập trùng; huỷ bằng bút toán đảo', async () => {
    await chief.post('/api/accounting/suppliers').send({ code: 'HAISAN', name: 'Hải sản', taxCode: '123' }).expect(400);
    supplierId = (await acc.post('/api/accounting/suppliers').send({ code: 'HAISAN-PQ', name: 'Công ty Hải sản Phú Quốc', taxCode: '1701234567', paymentTermDays: 10 }).expect(201)).body.id;
    await acc.post('/api/accounting/suppliers').send({ code: 'HAISAN-PQ', name: 'Trùng' }).expect(409);

    const base = { supplierId, propertyId: 'LE_LODGE', serial: '1c25tyy', invoiceDate: d(5), description: 'Hải sản nhà hàng', expenseAccount: '152', usaliDept: 'FB' };
    await acc.post('/api/accounting/purchase-invoices').send({ ...base, propertyId: 'LE_GARDEN', invoiceNo: '1', net: '100' }).expect(403);
    await acc.post('/api/accounting/purchase-invoices').send({ ...base, invoiceNo: '1', net: '100', expenseAccount: '5113' }).expect(400);
    await acc.post('/api/accounting/purchase-invoices').send({ ...base, invoiceNo: '1', net: '10000000', vatRateBp: 800, vat: '900000' }).expect(400); // lệch thuế
    const inv = await acc.post('/api/accounting/purchase-invoices').send({ ...base, invoiceNo: '123', net: '10000000', vatRateBp: 800 }).expect(201);
    expect(inv.body).toMatchObject({ serial: '1C25TYY', vat: '800000', total: '10800000', dueDate: `${d(15)}T00:00:00.000Z`, status: 'POSTED' });
    await acc.post('/api/accounting/purchase-invoices').send({ ...base, serial: '1C25TYY', invoiceNo: '123', net: '1' }).expect(409);
    const gl = await chief.get(`/api/accounting/entries/${inv.body.glEntryId}`).expect(200);
    expect(gl.body.lines.map((l: { accountCode: string; debit: string; credit: string; partnerType: string | null }) => [l.accountCode, l.debit, l.credit, l.partnerType])).toEqual([
      ['152', '10000000', '0', null],
      ['1331', '800000', '0', null],
      ['331', '0', '10800000', 'SUPPLIER'],
    ]);

    // hoá đơn thứ hai không chịu thuế, rồi huỷ
    const kct = await acc.post('/api/accounting/purchase-invoices').send({ ...base, invoiceNo: '124', net: '2000000', expenseAccount: '6427', description: 'Phí vận chuyển' }).expect(201);
    expect(kct.body).toMatchObject({ vatRateBp: null, vat: '0', total: '2000000' });
    const c = await acc.post(`/api/accounting/purchase-invoices/${kct.body.id}/cancel`).send({ postingDate: d(6), reason: 'Nhập nhầm nhà cung cấp' }).expect(201);
    expect(c.body.status).toBe('CANCELLED');
    await acc.post(`/api/accounting/purchase-invoices/${kct.body.id}/cancel`).send({ postingDate: d(6), reason: 'Lần hai nữa' }).expect(409);

    const list = await acc.get(`/api/accounting/purchase-invoices?from=${d(1)}&to=${d(30)}&propertyId=LE_LODGE`).expect(200);
    expect(list.body).toHaveLength(2);
    const csv = await acc.get(`/api/accounting/purchase-invoices.csv?from=${d(1)}&to=${d(30)}&propertyId=LE_LODGE`).expect(200);
    expect(csv.text).toContain('1C25TYY,123');
  });

  it('thu tiền đối tác bằng phiếu thu công nợ, trả nhà cung cấp; sổ chi tiết công nợ và tuổi nợ', async () => {
    // Thu tiền đối tác không còn ghi qua khung Kế toán (trước đây chỉ ghi sổ cái, hoá đơn công nợ vẫn mở):
    // máy chủ từ chối và chỉ sang phiếu thu ở Công nợ phải thu, phiếu thu ghi cùng bút toán Nợ 112, Có 131 và cấn hoá đơn
    const old = await chief.post('/api/accounting/settlements').send({ partnerType: 'AGENT', partnerId: agentId, method: 'BANK', amount: '3000000', postingDate: d(20), propertyId: 'LE_LODGE' }).expect(409);
    expect(old.body.code).toBe('AR_RECEIPT_ONLY');
    const rc = await chief.post('/api/ar/receipts').send({ agentId, propertyId: 'LE_LODGE', method: 'BANK', amount: '3000000', date: d(20), autoApply: true }).expect(201);
    expect(rc.body.receiptNo).toMatch(/^BC2511-/);
    // số còn nợ theo hoá đơn công nợ bằng đúng số dư 131 của đối tác trên sổ cái (2 triệu, xem tuổi nợ bên dưới)
    const open = (await chief.get(`/api/ar/invoices?agentId=${agentId}`).expect(200)).body as { status: string; open: string }[];
    expect(open.map((i) => [i.status, i.open])).toEqual([['OPEN', '2000000']]);
    const pc = await acc.post('/api/accounting/settlements').send({ partnerType: 'SUPPLIER', partnerId: supplierId, method: 'CASH', amount: '4000000', postingDate: d(21), propertyId: 'LE_LODGE' }).expect(201);
    expect(pc.body.voucherNo).toMatch(/^PC2511-/);
    await acc.post('/api/accounting/settlements').send({ partnerType: 'SUPPLIER', partnerId: randomUUID(), method: 'CASH', amount: '1', postingDate: d(21), propertyId: 'LE_LODGE' }).expect(400);

    const led = await acc.get(`/api/accounting/partner-ledger?account=331&from=${d(1)}&to=${d(30)}&partnerType=SUPPLIER&partnerId=${supplierId}&propertyId=LE_LODGE`).expect(200);
    expect(led.body.partner.name).toBe('Công ty Hải sản Phú Quốc');
    expect(led.body.rows.map((r: { balance: string }) => r.balance)).toEqual(['10800000', '12800000', '10800000', '6800000']);
    expect(led.body.closing).toBe('6800000');

    const ag = await chief.get(`/api/accounting/aging?account=331&asOf=2026-01-10`).expect(200);
    const s = ag.body.rows.find((r: { partnerId: string }) => r.partnerId === supplierId);
    expect(s).toMatchObject({ termDays: 10, balance: '6800000', over90: '0', d31_60: '6800000' }); // hạn 15/11, đến 10/01 quá 56 ngày
    const ar = await chief.get(`/api/accounting/aging?account=131&asOf=${d(30)}`).expect(200);
    expect(ar.body.rows.find((r: { partnerId: string }) => r.partnerId === agentId)).toMatchObject({ balance: '2000000', d1_30: '2000000' });

    const csv = await chief.get(`/api/accounting/partners.csv?account=331&from=${d(1)}&to=${d(30)}`).expect(200);
    expect(csv.text).toContain('Công ty Hải sản Phú Quốc');
  });
});
