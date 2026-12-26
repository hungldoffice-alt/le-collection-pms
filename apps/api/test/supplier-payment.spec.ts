import type { IsoDate } from '@lc/shared';
import { LedgerService } from '../src/accounting/ledger.service';
import { client, login, makeApp } from './helpers';

/**
 * Trả nhà cung cấp theo hoá đơn. Ba lỗi đã tái hiện ngày 26/12/2026 trước khi sửa:
 *  - khung Trả nhà cung cấp không gửi hoá đơn nào, nên quy định 5 triệu không chạy và hoá đơn không bao giờ ghi "đã trả";
 *  - gọi thẳng API: trả 1.000 đ vẫn ghi hoá đơn 10 triệu là đã trả, trả lần hai không bị chặn;
 *  - đảo phiếu chi ở Sổ nhật ký thì hoá đơn vẫn ghi đã trả, bút toán loại thuế vẫn nằm trên sổ.
 */
describe('Trả nhà cung cấp theo hoá đơn: số tiền bằng tổng hoá đơn, không trả trùng, đảo phiếu chi thì hoá đơn mở lại', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  let maker: ReturnType<typeof client>;
  let checker: ReturnType<typeof client>;
  let apOnly: ReturnType<typeof client>;
  let arOnly: ReturnType<typeof client>;
  let garden: ReturnType<typeof client>;
  const P = 'LE_JARDIN';
  const G = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let bd: IsoDate;
  let seq = 0;

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
    for (const username of ['kt.tra1', 'kt.tra2']) await a.post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: null }] }).expect(201);
    await a.post('/api/users').send({ username: 'kt.garden', fullName: 'Kế toán Le Garden', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: G }] }).expect(201);
    // chức danh mặc định: Kế toán công nợ phải trả có Trả nhà cung cấp, không có Đảo chứng từ; Kế toán công nợ phải thu không có Trả nhà cung cấp
    const pos = (await a.get('/api/positions').expect(200)).body as { id: string; code: string }[];
    const title = (code: string) => pos.find((p) => p.code === code)!.id;
    await a.post('/api/users').send({ username: 'kt.phaitra2', fullName: 'Kế toán công nợ phải trả', password: PW, positions: [{ positionId: title('AP'), propertyId: null }] }).expect(201);
    await a.post('/api/users').send({ username: 'kt.phaithu2', fullName: 'Kế toán công nợ phải thu', password: PW, positions: [{ positionId: title('AR'), propertyId: null }] }).expect(201);
    maker = client(ctx.app, await login(ctx.app, 'kt.tra1', PW));
    checker = client(ctx.app, await login(ctx.app, 'kt.tra2', PW));
    apOnly = client(ctx.app, await login(ctx.app, 'kt.phaitra2', PW));
    arOnly = client(ctx.app, await login(ctx.app, 'kt.phaithu2', PW));
    garden = client(ctx.app, await login(ctx.app, 'kt.garden', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10) as IsoDate;
  });
  afterAll(async () => ctx.app.close());

  type Inv = { id: string; serial: string; invoiceNo: string; total: string; taxDeductibility: string };
  const supplier = async (code: string, name: string) => (await a.post('/api/accounting/suppliers').send({ code, name, paymentTermDays: 0 }).expect(201)).body.id as string;
  /** Hoá đơn đầu vào thuế 10%: net 1.000.000 thì tổng 1.100.000 */
  const mk = async (supplierId: string, net: string, propertyId = P) =>
    (await maker.post('/api/accounting/purchase-invoices').send({ supplierId, propertyId, serial: '1C27TTR', invoiceNo: String(2700 + ++seq), invoiceDate: bd, description: 'Vật tư', expenseAccount: '6422', net, vatRateBp: 1000 }).expect(201)).body as Inv;
  const pay = (c: ReturnType<typeof client>, supplierId: string, method: 'CASH' | 'BANK', amount: string, ids?: string[], extra: Record<string, unknown> = {}) =>
    c.post('/api/accounting/settlements').send({ partnerType: 'SUPPLIER', partnerId: supplierId, method, amount, postingDate: bd, propertyId: P, ...(ids ? { purchaseInvoiceIds: ids } : {}), ...extra });
  type Payables = {
    ledgerBalance: string | null; unpaidTotal: string | null; retentionOnPaid: string | null; unbilled: string | null; unlinked: string; threshold: string; invoiceCount: number;
    invoices: { id: string; total: string; payable: string; retention: string; needsNonCash: boolean; blocked: string | null }[];
    payments: { entryId: string; voucherNo: string; method: string; amount: string; remainder: string }[];
  };
  const payables = async (supplierId: string, c = a) => (await c.get(`/api/accounting/suppliers/${supplierId}/payables`).expect(200)).body as Payables;
  const row = (id: string) => ctx.prisma.purchaseInvoice.findUniqueOrThrow({ where: { id } });
  const reverse = (c: ReturnType<typeof client>, entryId: string, reason = 'Ghi nhầm khoản chi') => c.post(`/api/accounting/entries/${entryId}/reverse`).send({ postingDate: bd, reason });
  const attach = (c: ReturnType<typeof client>, entryId: string, ids: string[], extra: Record<string, unknown> = {}) => c.post(`/api/accounting/settlements/${entryId}/attach-invoices`).send({ purchaseInvoiceIds: ids, ...extra });
  /** Số bút toán loại thuế khỏi khấu trừ của một hoá đơn: [tất cả, còn hiệu lực] */
  const ncvat = async (invoiceId: string) => {
    const list = await ctx.prisma.glEntry.findMany({ where: { source: 'NONCASH_VAT', sourceRef: { startsWith: `NCVAT:${invoiceId}` } }, include: { reversedBy: { select: { id: true, postingDate: true } } }, orderBy: { createdAt: 'asc' } });
    return { all: list, live: list.filter((e) => !e.reversedBy) };
  };
  /** Số chứng từ sổ cái có dòng của nhà cung cấp: không đổi nghĩa là không ghi thêm tiền */
  const vouchers = (supplierId: string) => ctx.prisma.glEntry.count({ where: { lines: { some: { partnerType: 'SUPPLIER', partnerId: supplierId } } } });

  it('hoá đơn chưa trả hiện để tích; số tiền phải bằng tổng hoá đơn đã chọn; trả xong thì hoá đơn ghi đã trả và không trả lần hai được', async () => {
    const s = await supplier('NCC-TRA1', 'Nhà cung cấp trả theo hoá đơn');
    const small = await mk(s, '1000000');
    const mid = await mk(s, '2000000');
    const before = await payables(s);
    expect(before).toMatchObject({ ledgerBalance: '3300000', unpaidTotal: '3300000', unlinked: '0', threshold: '5000000', payments: [] });
    expect(before.invoices.map((i) => [i.id, i.payable, i.needsNonCash, i.blocked])).toEqual([[small.id, '1100000', false, null], [mid.id, '2200000', false, null]]);

    // trước khi sửa: trả 1.000 đ vẫn ghi hoá đơn là đã trả
    const less = await pay(maker, s, 'CASH', '1000', [small.id]).expect(400);
    expect(less.body).toMatchObject({ code: 'AMOUNT_MISMATCH', expected: '1100000' });
    expect((await pay(maker, s, 'CASH', '3300001', [small.id, mid.id]).expect(400)).body.code).toBe('AMOUNT_MISMATCH');
    expect((await row(small.id)).paidAt).toBeNull();

    const pc = (await pay(maker, s, 'CASH', '3300000', [small.id, mid.id]).expect(201)).body as { id: string; voucherNo: string; voucherType: string; description: string; paidInvoices: number };
    expect(pc).toMatchObject({ voucherType: 'PC', paidInvoices: 2 });
    expect(pc.description).toContain(`1C27TTR/${small.invoiceNo}`);
    for (const i of [small, mid]) expect(await row(i.id)).toMatchObject({ paidEntryId: pc.id, paidMethod: 'CASH', taxDeductibility: 'NOT_REQUIRED' });
    expect((await row(small.id)).paidAt!.toISOString().slice(0, 10)).toBe(bd);
    expect(await payables(s)).toMatchObject({ ledgerBalance: '0', unpaidTotal: '0', unlinked: '0', invoices: [], payments: [] });

    // trước khi sửa: trả lần hai không bị chặn
    const again = await pay(maker, s, 'CASH', '1100000', [small.id]).expect(409);
    expect(again.body.code).toBe('ALREADY_PAID');
    expect(again.body.message).toContain(pc.voucherNo);
    // danh sách hoá đơn ở thẻ Mua vào có ngày trả, số chứng từ và cơ sở đứng tên chứng từ (để mở đúng chứng từ ở Sổ nhật ký)
    const list = (await a.get(`/api/accounting/purchase-invoices?from=${bd}&to=${bd}&supplierId=${s}`).expect(200)).body as { id: string; paidAt: string | null; paidVoucherNo: string | null; paidVoucherPropertyId: string | null }[];
    expect(list.find((i) => i.id === small.id)).toMatchObject({ paidAt: `${bd}T00:00:00.000Z`, paidVoucherNo: pc.voucherNo, paidVoucherPropertyId: P });
    // người không có quyền Trả nhà cung cấp
    await pay(arOnly, s, 'CASH', '1100000', [small.id]).expect(403);
  });

  it('hoá đơn từ 5 triệu: tiền mặt phải xác nhận, chuyển khoản cần số chứng từ; đảo phiếu chi thì hoá đơn mở lại và bút toán loại thuế được đảo theo', async () => {
    const s = await supplier('NCC-TRA2', 'Nhà cung cấp hoá đơn lớn');
    const big = await mk(s, '6000000');
    expect((await payables(s)).invoices[0]).toMatchObject({ id: big.id, payable: '6600000', needsNonCash: true });

    expect((await pay(maker, s, 'CASH', '6600000', [big.id]).expect(409)).body.code).toBe('CASH_NON_DEDUCTIBLE');
    const pc = (await pay(maker, s, 'CASH', '6600000', [big.id], { acknowledgeCashNonDeductible: true }).expect(201)).body as { id: string; voucherNo: string };
    expect(await row(big.id)).toMatchObject({ taxDeductibility: 'NON_DEDUCTIBLE_TAX_ADJUSTMENT', paidMethod: 'CASH', paidEntryId: pc.id });
    const first = await ncvat(big.id);
    expect(first.live).toHaveLength(1);
    expect(first.live[0].sourceRef).toBe(`NCVAT:${big.id}`);

    // bút toán loại thuế đi theo phiếu chi: không đảo riêng ở Sổ nhật ký
    expect((await reverse(checker, first.live[0].id).expect(409)).body.message).toMatch(/đảo phiếu chi/);
    // người lập không tự đảo; chức danh công nợ phải trả không có quyền Đảo chứng từ
    await reverse(maker, pc.id).expect(403);
    await reverse(apOnly, pc.id).expect(403);
    expect((await row(big.id)).paidEntryId).toBe(pc.id);

    // trước khi sửa: đảo phiếu chi thì hoá đơn vẫn ghi đã trả, bút toán loại thuế vẫn nằm trên sổ
    const rv = (await reverse(checker, pc.id).expect(201)).body as { voucherNo: string; reopenedInvoices: string[] };
    expect(rv.reopenedInvoices).toEqual([`1C27TTR/${big.invoiceNo}`]);
    expect(await row(big.id)).toMatchObject({ paidAt: null, paidEntryId: null, paidMethod: null, nonCashPaymentRef: null, taxDeductibility: 'PENDING_PAYMENT' });
    const afterReverse = await ncvat(big.id);
    expect(afterReverse.live).toHaveLength(0);
    expect(afterReverse.all[0].reversedBy!.postingDate.toISOString().slice(0, 10)).toBe(bd);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'purchase_invoice.unpaid', entityId: big.id } });
    expect(log.after).toMatchObject({ reversedPayment: pc.voucherNo });
    expect(await payables(s)).toMatchObject({ ledgerBalance: '6600000', unpaidTotal: '6600000', unlinked: '0', payments: [] });

    // trả lại bằng chuyển khoản: cần số chứng từ, được khấu trừ, không ghi bút toán loại thuế
    expect((await pay(maker, s, 'BANK', '6600000', [big.id]).expect(400)).body.code).toBe('NON_CASH_REF_REQUIRED');
    const bn = (await pay(maker, s, 'BANK', '6600000', [big.id], { nonCashPaymentRef: 'FT27009' }).expect(201)).body as { id: string; voucherType: string };
    expect(bn.voucherType).toBe('BN');
    expect(await row(big.id)).toMatchObject({ taxDeductibility: 'DEDUCTIBLE', nonCashPaymentRef: 'FT27009', paidEntryId: bn.id });
    expect((await ncvat(big.id)).live).toHaveLength(0);

    // đảo báo nợ rồi trả lại bằng tiền mặt: ghi bút toán loại thuế mới (bút toán cũ đã đảo, không dùng lại)
    await reverse(checker, bn.id, 'Chuyển khoản bị ngân hàng trả lại').expect(201);
    expect(await row(big.id)).toMatchObject({ paidAt: null, nonCashPaymentRef: null, taxDeductibility: 'PENDING_PAYMENT' });
    await pay(maker, s, 'CASH', '6600000', [big.id], { acknowledgeCashNonDeductible: true }).expect(201);
    const second = await ncvat(big.id);
    expect(second.all).toHaveLength(2);
    expect(second.live).toHaveLength(1);
    expect(second.live[0].sourceRef).toBe(`NCVAT:${big.id}:2`);
    // tài khoản 1331 của hoá đơn: ghi nợ một lần khi nhập, ghi có một lần còn hiệu lực
    const vat = await ctx.prisma.glLine.aggregate({ where: { accountCode: '1331', entry: { OR: [{ id: (await row(big.id)).glEntryId! }, { sourceRef: { startsWith: `NCVAT:${big.id}` } }, { reversalOf: { sourceRef: { startsWith: `NCVAT:${big.id}` } } }] } }, _sum: { debit: true, credit: true } });
    expect((vat._sum.debit ?? 0n) - (vat._sum.credit ?? 0n)).toBe(0n);
  });

  it('trả không chọn hoá đơn vẫn được và không đánh dấu hoá đơn nào; có tiền đã trả chưa gắn hoá đơn thì trả theo hoá đơn phải xác nhận; ghi nhận hoá đơn đã trả bằng khoản chi trước đó', async () => {
    const s = await supplier('NCC-TRA3', 'Nhà cung cấp nhận trả trước');
    const x1 = await mk(s, '1000000');
    const x2 = await mk(s, '2000000');
    const bn = (await pay(maker, s, 'BANK', '2500000').expect(201)).body as { id: string; voucherNo: string; paidInvoices: number };
    expect(bn.paidInvoices).toBe(0);
    expect((await row(x1.id)).paidAt).toBeNull();
    expect((await row(x2.id)).paidAt).toBeNull();
    const p1 = await payables(s);
    expect(p1).toMatchObject({ ledgerBalance: '800000', unpaidTotal: '3300000', unlinked: '2500000', unbilled: '0', invoiceCount: 2 });
    expect(p1.invoices).toHaveLength(2);
    expect(p1.payments).toEqual([expect.objectContaining({ entryId: bn.id, voucherNo: bn.voucherNo, method: 'BANK', amount: '2500000', remainder: '2500000' })]);

    // sổ cái cho thấy đã trả 2,5 triệu chưa gắn hoá đơn: trả đủ cả hai hoá đơn nữa là có thể trả trùng
    const warn = await pay(maker, s, 'CASH', '3300000', [x1.id, x2.id]).expect(409);
    expect(warn.body).toMatchObject({ code: 'SUPPLIER_HAS_UNLINKED_PAYMENT', unlinked: '2500000' });
    // kế toán toàn công ty được nói rõ căn cứ: tổng hoá đơn chưa trả và số còn phải trả trên sổ cái
    expect(warn.body.message).toMatch(/tổng hoá đơn chưa trả là 3\.300\.000.*sổ cái chỉ còn phải trả 800\.000/);
    expect((await row(x1.id)).paidAt).toBeNull();

    // ghi nhận vượt số tiền đã trả chưa gắn hoá đơn: từ chối
    const n = await vouchers(s);
    expect((await attach(apOnly, bn.id, [x1.id, x2.id]).expect(409)).body).toMatchObject({ code: 'NOT_ENOUGH_UNLINKED', unlinked: '2500000' });
    await attach(arOnly, bn.id, [x2.id]).expect(403);
    // chức danh công nợ phải trả ghi nhận được; không ghi thêm chứng từ nào
    expect((await attach(apOnly, bn.id, [x2.id]).expect(201)).body).toMatchObject({ voucherNo: bn.voucherNo, attached: 1, unlinked: '300000' });
    expect(await row(x2.id)).toMatchObject({ paidEntryId: bn.id, paidMethod: 'BANK', taxDeductibility: 'NOT_REQUIRED' });
    expect((await row(x2.id)).paidAt!.toISOString().slice(0, 10)).toBe(bd);
    expect(await vouchers(s)).toBe(n);
    expect((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'purchase_invoice.attach_payment', entityId: x2.id } })).after).toMatchObject({ voucherNo: bn.voucherNo });
    expect((await attach(apOnly, bn.id, [x2.id]).expect(409)).body.code).toBe('ALREADY_PAID');
    expect((await attach(apOnly, bn.id, [x1.id]).expect(409)).body).toMatchObject({ code: 'NOT_ENOUGH_UNLINKED', unlinked: '300000' });

    // hoá đơn còn lại 1,1 triệu, đã trả trước 300 nghìn: trả nốt 800 nghìn không chọn hoá đơn, rồi ghi nhận hoá đơn theo khoản chi cuối
    const p2 = await payables(s);
    expect(p2).toMatchObject({ ledgerBalance: '800000', unpaidTotal: '1100000', unlinked: '300000' });
    expect(p2.payments).toEqual([expect.objectContaining({ entryId: bn.id, remainder: '300000' })]);
    const pc = (await pay(maker, s, 'CASH', '800000').expect(201)).body as { id: string };
    expect((await attach(apOnly, pc.id, [x1.id]).expect(201)).body).toMatchObject({ attached: 1, unlinked: '0' });
    expect(await row(x1.id)).toMatchObject({ paidEntryId: pc.id, paidMethod: 'CASH' });
    // báo nợ đầu còn 300 nghìn chưa đứng tên hoá đơn nào, nhưng sổ cái đã hết tiền chưa gắn: không ghi nhận thêm được
    const p3 = await payables(s);
    expect(p3).toMatchObject({ ledgerBalance: '0', unpaidTotal: '0', unlinked: '0', invoices: [] });
    const x3 = await mk(s, '200000');
    expect((await attach(apOnly, bn.id, [x3.id]).expect(409)).body).toMatchObject({ code: 'NOT_ENOUGH_UNLINKED', unlinked: '0' });
    // không còn tiền chưa gắn hoá đơn: trả theo hoá đơn không hỏi lại
    await pay(maker, s, 'CASH', '220000', [x3.id]).expect(201);

    // chứng từ của nhà cung cấp khác, chứng từ không có
    const other = await supplier('NCC-TRA3B', 'Nhà cung cấp khác');
    const y = await mk(other, '100000');
    expect((await attach(apOnly, bn.id, [y.id]).expect(409)).body.code).toBe('PAYMENT_NOT_OPEN');
    expect((await attach(apOnly, '5f0d8a5e-3f0c-4c53-9c5b-4f6f0f1f2a3b', [y.id]).expect(409)).body.code).toBe('PAYMENT_NOT_OPEN');
  });

  it('có khoản trả trước mà vẫn trả đủ hoá đơn: xác nhận thì ghi được; ghi nhận hoá đơn từ 5 triệu vào phiếu chi tiền mặt phải xác nhận và ghi bút toán loại thuế', async () => {
    const s = await supplier('NCC-TRA4', 'Nhà cung cấp trả theo cách cũ');
    const b1 = await mk(s, '6000000');
    const b2 = await mk(s, '10000000');
    const c1 = await mk(s, '300000');
    // trả theo cách cũ: không chọn hoá đơn
    const pc = (await pay(maker, s, 'CASH', '6600000').expect(201)).body as { id: string; voucherNo: string };
    const bn = (await pay(maker, s, 'BANK', '11000000').expect(201)).body as { id: string };
    expect(await payables(s)).toMatchObject({ ledgerBalance: '330000', unpaidTotal: '17930000', unlinked: '17600000' });

    // vẫn trả hoá đơn nhỏ theo hoá đơn: phải xác nhận vì đang có tiền đã trả chưa gắn hoá đơn
    expect((await pay(maker, s, 'CASH', '330000', [c1.id]).expect(409)).body.code).toBe('SUPPLIER_HAS_UNLINKED_PAYMENT');
    await pay(maker, s, 'CASH', '330000', [c1.id], { acknowledgeUnlinkedPayment: true }).expect(201);
    expect((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'gl.settlement', after: { path: ['acknowledgeUnlinkedPayment'], equals: true } } })).actor).toBe('kt.tra1');

    expect((await attach(apOnly, pc.id, [b1.id]).expect(409)).body.code).toBe('CASH_NON_DEDUCTIBLE');
    await attach(apOnly, pc.id, [b1.id], { acknowledgeCashNonDeductible: true }).expect(201);
    expect(await row(b1.id)).toMatchObject({ taxDeductibility: 'NON_DEDUCTIBLE_TAX_ADJUSTMENT', paidMethod: 'CASH', paidEntryId: pc.id });
    expect((await ncvat(b1.id)).live).toHaveLength(1);
    expect((await attach(apOnly, bn.id, [b2.id]).expect(400)).body.code).toBe('NON_CASH_REF_REQUIRED');
    await attach(apOnly, bn.id, [b2.id], { nonCashPaymentRef: 'FT27010' }).expect(201);
    expect(await row(b2.id)).toMatchObject({ taxDeductibility: 'DEDUCTIBLE', nonCashPaymentRef: 'FT27010', paidEntryId: bn.id });
    expect(await payables(s)).toMatchObject({ ledgerBalance: '0', unpaidTotal: '0', unlinked: '0', invoices: [], payments: [] });

    // đảo phiếu chi đã đứng tên hoá đơn: hoá đơn mở lại, bút toán loại thuế được đảo
    expect((await reverse(checker, pc.id).expect(201)).body.reopenedInvoices).toEqual([`1C27TTR/${b1.invoiceNo}`]);
    expect(await row(b1.id)).toMatchObject({ paidAt: null, paidEntryId: null, taxDeductibility: 'PENDING_PAYMENT' });
    expect((await ncvat(b1.id)).live).toHaveLength(0);
    expect(await payables(s)).toMatchObject({ ledgerBalance: '6600000', unpaidTotal: '6600000', unlinked: '0' });
  });

  it('chứng từ ghi sổ của hoá đơn đầu vào không đảo ở Sổ nhật ký; huỷ hoá đơn đã trả thì tiền đã trả gắn được vào hoá đơn thay thế', async () => {
    const s = await supplier('NCC-TRA5', 'Nhà cung cấp xuất hoá đơn sai');
    const c1 = await mk(s, '1000000');
    const gl = (await row(c1.id)).glEntryId!;
    expect((await reverse(checker, gl, 'Nhập nhầm hoá đơn').expect(409)).body.message).toMatch(/bấm Huỷ ở dòng hoá đơn/);
    const pc = (await pay(maker, s, 'CASH', '1100000', [c1.id]).expect(201)).body as { id: string };
    expect((await payables(s)).payments).toEqual([]);

    await maker.post(`/api/accounting/purchase-invoices/${c1.id}/cancel`).send({ postingDate: bd, reason: 'Nhà cung cấp xuất lại hoá đơn' }).expect(201);
    const p = await payables(s);
    expect(p).toMatchObject({ ledgerBalance: '-1100000', unpaidTotal: '0', unlinked: '1100000', invoices: [] });
    expect(p.payments).toEqual([expect.objectContaining({ entryId: pc.id, remainder: '1100000' })]);
    const c2 = await mk(s, '1000000');
    await attach(apOnly, pc.id, [c2.id]).expect(201);
    expect(await payables(s)).toMatchObject({ ledgerBalance: '0', unpaidTotal: '0', unlinked: '0', invoices: [], payments: [] });

    // số liệu cũ: chứng từ ghi sổ của hoá đơn đã bị đảo ở Sổ nhật ký từ trước khi có chặn (ghi thẳng qua sổ cái để dựng lại)
    const old = await mk(s, '400000');
    const ledger = ctx.app.get(LedgerService);
    const oldGl = (await row(old.id)).glEntryId!;
    const tx = await ctx.prisma.$transaction((t) => ledger.reverseTx(t, oldGl, bd, 'đảo ở sổ nhật ký theo cách cũ', 'kt.tra2'));
    const stale = await payables(s);
    expect(stale).toMatchObject({ ledgerBalance: '0', unpaidTotal: '0', unlinked: '0' });
    expect(stale.invoices).toEqual([expect.objectContaining({ id: old.id, blocked: expect.stringContaining(tx.voucherNo) })]);
    expect((await pay(maker, s, 'CASH', '440000', [old.id]).expect(409)).body.code).toBe('INVOICE_VOUCHER_REVERSED');

    // đảo phiếu chi đó: chỉ hoá đơn còn hiệu lực (c2) trở lại chưa trả. Hoá đơn đã huỷ (c1) cũng được gỡ dấu đã trả nhưng không nằm trong câu báo
    expect(await row(c1.id)).toMatchObject({ status: 'CANCELLED', paidEntryId: pc.id });
    const rv = (await reverse(checker, pc.id).expect(201)).body as { reopenedInvoices: string[] };
    expect(rv.reopenedInvoices).toEqual([`1C27TTR/${c2.invoiceNo}`]);
    expect(await row(c1.id)).toMatchObject({ status: 'CANCELLED', paidAt: null, paidEntryId: null });
    expect(await row(c2.id)).toMatchObject({ status: 'POSTED', paidAt: null, paidEntryId: null });
  });

  it('sổ cái có công nợ không có hoá đơn (số dư đầu kỳ nhập bằng chứng từ tay): báo riêng; trả phần đó không gắn hoá đơn', async () => {
    const s = await supplier('NCC-TRA7', 'Nhà cung cấp có số dư đầu kỳ');
    await maker.post('/api/accounting/entries').send({ voucherType: 'TH', postingDate: bd, propertyId: P, description: 'Số dư đầu kỳ phải trả nhà cung cấp', lines: [{ accountCode: '6422', debit: '900000' }, { accountCode: '331', credit: '900000', partnerType: 'SUPPLIER', partnerId: s }] }).expect(201);
    expect(await payables(s)).toMatchObject({ ledgerBalance: '900000', unpaidTotal: '0', unbilled: '900000', unlinked: '0', invoices: [], invoiceCount: 0 });
    // GIỚI HẠN đã ghi trong docs/AP_PAYMENTS.md: không có bảng phân bổ nên phần mềm chỉ so tổng. Công nợ không có hoá đơn che bớt
    // khoản trả kiểu cũ của một hoá đơn: chưa ghi nhận được cho tới khi phần công nợ đó được trả.
    const inv = await mk(s, '1000000');
    const old = (await pay(maker, s, 'BANK', '1100000').expect(201)).body as { id: string };
    expect(await payables(s)).toMatchObject({ ledgerBalance: '900000', unpaidTotal: '1100000', unbilled: '0', unlinked: '200000' });
    expect((await attach(maker, old.id, [inv.id]).expect(409)).body).toMatchObject({ code: 'NOT_ENOUGH_UNLINKED', unlinked: '200000' });
    // trả hết số dư đầu kỳ (không gắn hoá đơn) thì sổ cái đủ căn cứ: ghi nhận được
    await pay(maker, s, 'BANK', '900000').expect(201);
    expect(await payables(s)).toMatchObject({ ledgerBalance: '0', unpaidTotal: '1100000', unbilled: '0', unlinked: '1100000' });
    await attach(maker, old.id, [inv.id]).expect(201);
    expect(await payables(s)).toMatchObject({ ledgerBalance: '0', unpaidTotal: '0', unbilled: '0', unlinked: '0', invoices: [] });
    expect((await row(inv.id)).paidEntryId).toBe(old.id);
  });

  it('đường cũ "Ghi chứng từ CK" đã bỏ: không ghi hoá đơn đã trả khi chưa có khoản chi; chuyển khoản ghi từ trước thì ghi nhận theo chính chứng từ đó', async () => {
    // Tái hiện 26/12/2026 trước khi bỏ: POST purchase-invoices/:id/non-cash-ref với nhà cung cấp chưa có khoản chi nào vẫn ghi hoá đơn
    // 6,6 triệu là đã trả qua ngân hàng, không gắn chứng từ chi; sổ cái TK 331 còn nợ nguyên và hoá đơn rời danh sách chưa trả.
    const s = await supplier('NCC-TRA11', 'Nhà cung cấp thử đường cũ');
    const inv = await mk(s, '6000000');
    await maker.post(`/api/accounting/purchase-invoices/${inv.id}/non-cash-ref`).send({ ref: 'UNC-2612-99', paidAt: bd }).expect(404);
    expect(await row(inv.id)).toMatchObject({ paidAt: null, paidMethod: null, paidEntryId: null, nonCashPaymentRef: null, taxDeductibility: 'PENDING_PAYMENT' });
    expect(await payables(s)).toMatchObject({ ledgerBalance: '6600000', unpaidTotal: '6600000', unbilled: '0', unlinked: '0', invoiceCount: 1 });
    // Việc đường cũ dùng để làm (hoá đơn đã chuyển khoản bằng một khoản chi không chọn hoá đơn) nay đi qua Ghi nhận đã trả:
    // phải có khoản chi thật trên sổ cái, hoá đơn gắn với chứng từ đó và vẫn cần số chứng từ chuyển khoản
    const old = (await pay(maker, s, 'BANK', '6600000').expect(201)).body as { id: string };
    expect((await attach(maker, old.id, [inv.id]).expect(400)).body.code).toBe('NON_CASH_REF_REQUIRED');
    await attach(maker, old.id, [inv.id], { nonCashPaymentRef: 'UNC-2612-99' }).expect(201);
    expect(await row(inv.id)).toMatchObject({ paidEntryId: old.id, paidMethod: 'BANK', nonCashPaymentRef: 'UNC-2612-99', taxDeductibility: 'DEDUCTIBLE' });
    expect(await payables(s)).toMatchObject({ ledgerBalance: '0', unpaidTotal: '0', unbilled: '0', unlinked: '0', invoices: [] });
  });

  it('khoản chi lập tay ở Sổ nhật ký (báo nợ, Nợ 331 đúng nhà cung cấp) cũng đứng tên được; đảo thì hoá đơn mở lại', async () => {
    const s = await supplier('NCC-TRA8', 'Nhà cung cấp trả bằng chứng từ tay');
    const inv = await mk(s, '700000');
    const manual = (await maker.post('/api/accounting/entries').send({ voucherType: 'BN', postingDate: bd, propertyId: P, description: 'Trả tiền hàng theo uỷ nhiệm chi', lines: [{ accountCode: '331', debit: '770000', partnerType: 'SUPPLIER', partnerId: s }, { accountCode: '1121', credit: '770000' }] }).expect(201)).body as { id: string; voucherNo: string };
    const p = await payables(s);
    expect(p).toMatchObject({ ledgerBalance: '0', unpaidTotal: '770000', unlinked: '770000' });
    expect(p.payments).toEqual([expect.objectContaining({ entryId: manual.id, voucherNo: manual.voucherNo, method: 'BANK', amount: '770000', remainder: '770000' })]);
    await attach(apOnly, manual.id, [inv.id]).expect(201);
    expect((await row(inv.id)).paidEntryId).toBe(manual.id);
    expect((await payables(s)).payments).toEqual([]);
    const rev = (await reverse(checker, manual.id).expect(201)).body as { reopenedInvoices: string[] };
    expect(rev.reopenedInvoices).toEqual([`${inv.serial}/${inv.invoiceNo}`]);
    expect(await row(inv.id)).toMatchObject({ paidAt: null, paidEntryId: null });
  });

  it('huỷ hoá đơn từ 5 triệu đã trả tiền mặt: bút toán loại thuế được đảo theo, tiền đã trả thành tiền chưa gắn hoá đơn và gắn được vào hoá đơn thay thế', async () => {
    const s = await supplier('NCC-TRA9', 'Nhà cung cấp xuất lại hoá đơn lớn');
    /** Số dư Nợ trừ Có của một tài khoản trên toàn sổ cái */
    const net = async (code: string) => {
      const r = await ctx.prisma.glLine.aggregate({ where: { accountCode: code }, _sum: { debit: true, credit: true } });
      return (r._sum.debit ?? 0n) - (r._sum.credit ?? 0n);
    };
    const [vat0, exp0] = [await net('1331'), await net('6422')];
    const big = await mk(s, '6000000');
    const pc = (await pay(maker, s, 'CASH', '6600000', [big.id], { acknowledgeCashNonDeductible: true }).expect(201)).body as { id: string; voucherNo: string };
    expect((await ncvat(big.id)).live).toHaveLength(1);
    // đã loại thuế: 600.000 chuyển từ 1331 sang chi phí
    expect([await net('1331'), await net('6422')]).toEqual([vat0, exp0 + 6_600_000n]);

    // trước khi sửa: huỷ hoá đơn thì bút toán loại thuế vẫn nằm trên sổ (1331 âm 600.000, chi phí thừa 600.000)
    const cancelled = (await maker.post(`/api/accounting/purchase-invoices/${big.id}/cancel`).send({ postingDate: bd, reason: 'Nhà cung cấp xuất lại hoá đơn' }).expect(201)).body as { status: string; taxDeductibility: string; vatAdjustmentReversal: string | null; paidVoucherNo: string | null };
    expect(cancelled).toMatchObject({ status: 'CANCELLED', taxDeductibility: 'PENDING_PAYMENT', paidVoucherNo: pc.voucherNo });
    expect(cancelled.vatAdjustmentReversal).toMatch(/^TH\d{4}-\d{4}$/);
    const afterCancel = await ncvat(big.id);
    expect([afterCancel.all.length, afterCancel.live.length]).toEqual([1, 0]);
    expect(afterCancel.all[0].reversedBy!.postingDate.toISOString().slice(0, 10)).toBe(bd);
    expect([await net('1331'), await net('6422')]).toEqual([vat0, exp0]);
    // dấu đã trả giữ nguyên trên hoá đơn đã huỷ; tiền đã trả thành tiền chưa gắn hoá đơn
    expect(await row(big.id)).toMatchObject({ status: 'CANCELLED', paidEntryId: pc.id, paidMethod: 'CASH' });
    const p = await payables(s);
    expect(p).toMatchObject({ ledgerBalance: '-6600000', unpaidTotal: '0', unlinked: '6600000', invoices: [] });
    expect(p.payments).toEqual([expect.objectContaining({ entryId: pc.id, remainder: '6600000' })]);
    expect((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'purchase_invoice.cancel', entityId: big.id } })).after).toMatchObject({ vatAdjustmentReversal: cancelled.vatAdjustmentReversal });

    // hoá đơn thay thế ghi nhận vào chính phiếu chi tiền mặt đó: phải xác nhận, thuế của hoá đơn thay thế bị loại một lần
    const again = await mk(s, '6000000');
    expect((await attach(apOnly, pc.id, [again.id]).expect(409)).body.code).toBe('CASH_NON_DEDUCTIBLE');
    await attach(apOnly, pc.id, [again.id], { acknowledgeCashNonDeductible: true }).expect(201);
    expect((await ncvat(again.id)).live).toHaveLength(1);
    expect([await net('1331'), await net('6422')]).toEqual([vat0, exp0 + 6_600_000n]);

    // đảo phiếu chi: hoá đơn thay thế mở lại và thuế của nó được khấu trừ trở lại; hoá đơn đã huỷ không còn bút toán nào để đảo
    const rv = (await reverse(checker, pc.id).expect(201)).body as { reopenedInvoices: string[] };
    expect(rv.reopenedInvoices).toEqual([`1C27TTR/${again.invoiceNo}`]);
    expect((await ncvat(again.id)).live).toHaveLength(0);
    expect((await ncvat(big.id)).all).toHaveLength(1);
    expect([await net('1331'), await net('6422')]).toEqual([vat0 + 600_000n, exp0 + 6_000_000n]);
    expect(await row(big.id)).toMatchObject({ status: 'CANCELLED', paidAt: null, paidEntryId: null, taxDeductibility: 'PENDING_PAYMENT' });
  });

  it('huỷ phiếu nhập kho có hoá đơn từ 5 triệu đã trả tiền mặt: bút toán loại thuế cũng được đảo theo', async () => {
    const s = await supplier('NCC-TRA10', 'Nhà cung cấp hàng nhập kho');
    const net = async (code: string) => {
      const r = await ctx.prisma.glLine.aggregate({ where: { accountCode: code }, _sum: { debit: true, credit: true } });
      return (r._sum.debit ?? 0n) - (r._sum.credit ?? 0n);
    };
    const wh = ((await a.get('/api/warehouses').expect(200)).body as { id: string; propertyId: string }[]).find((w) => w.propertyId === P)!;
    const item = (await a.post('/api/stock-items').send({ code: 'T-TRA10-GAO', name: 'Gạo thử trả tiền mặt', unit: 'kg', group: 'FOOD', inventoryAccount: '152' }).expect(201)).body.id as string;
    const [vat0, stock0] = [await net('1331'), await net('152')];
    const doc = (await a.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: wh.id, description: 'Nhập gạo', supplierId: s, invoiceSerial: '1C27TTR', invoiceNo: '2790', invoiceDate: bd, vatRateBp: 1000, lines: [{ itemId: item, qty: '10', unitPrice: '600000' }] }).expect(201)).body as { id: string };
    const inv = await ctx.prisma.purchaseInvoice.findFirstOrThrow({ where: { stockDocId: doc.id } });
    expect(inv).toMatchObject({ total: 6_600_000n, vat: 600_000n, taxDeductibility: 'PENDING_PAYMENT' });
    const pc = (await pay(maker, s, 'CASH', '6600000', [inv.id], { acknowledgeCashNonDeductible: true }).expect(201)).body as { id: string; voucherNo: string };
    expect((await ncvat(inv.id)).live).toHaveLength(1);
    expect(await net('1331')).toBe(vat0);

    // hoá đơn ghi từ phiếu nhập: huỷ ở Kho. Trước khi sửa, bút toán loại thuế vẫn nằm trên sổ sau khi phiếu nhập bị huỷ
    await maker.post(`/api/accounting/purchase-invoices/${inv.id}/cancel`).send({ postingDate: bd, reason: 'Trả hàng cho nhà cung cấp' }).expect(409);
    const cancelled = (await a.post(`/api/stock-docs/${doc.id}/cancel`).send({ reason: 'Trả hàng cho nhà cung cấp' }).expect(201)).body as { status: string; vatAdjustmentReversals: string[]; paidVoucherNos: string[] };
    expect(cancelled).toMatchObject({ status: 'CANCELLED', paidVoucherNos: [pc.voucherNo] });
    expect(cancelled.vatAdjustmentReversals).toHaveLength(1);
    const v = await ncvat(inv.id);
    expect([v.all.length, v.live.length]).toEqual([1, 0]);
    expect([await net('1331'), await net('152')]).toEqual([vat0, stock0]);
    expect(await row(inv.id)).toMatchObject({ status: 'CANCELLED', taxDeductibility: 'PENDING_PAYMENT', paidEntryId: pc.id });
    expect(((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'stock_doc.cancel', entityId: doc.id } })).after as { vatAdjustmentReversals: string[] }).vatAdjustmentReversals).toHaveLength(1);
    // tiền đã trả thành tiền chưa gắn hoá đơn, phiếu chi đứng tên được cho lần nhập lại
    const p = await payables(s);
    expect(p).toMatchObject({ ledgerBalance: '-6600000', unpaidTotal: '0', unlinked: '6600000', invoices: [] });
    expect(p.payments).toEqual([expect.objectContaining({ entryId: pc.id, remainder: '6600000' })]);
  });

  it('phạm vi cơ sở: kế toán của cơ sở khác không xem, không trả, không ghi nhận được hoá đơn của cơ sở này', async () => {
    const s = await supplier('NCC-TRA6', 'Nhà cung cấp hai cơ sở');
    const j = await mk(s, '500000');
    const bn = (await pay(maker, s, 'BANK', '550000').expect(201)).body as { id: string };
    // kế toán Le Garden: xem theo cơ sở mình thì được (không có hoá đơn nào), xem toàn công ty hoặc cơ sở khác thì không
    await garden.get(`/api/accounting/suppliers/${s}/payables`).expect(403);
    await garden.get(`/api/accounting/suppliers/${s}/payables?propertyId=${P}`).expect(403);
    const mine = (await garden.get(`/api/accounting/suppliers/${s}/payables?propertyId=${G}`).expect(200)).body as Payables;
    expect(mine.invoices).toEqual([]);
    expect(mine.payments).toEqual([]);
    // số dư sổ cái và tổng hoá đơn chưa trả tính toàn công ty: người chỉ có quyền ở một cơ sở không thấy.
    // Họ chỉ thấy một con số để khỏi trả trùng: tiền đã trả chưa gắn hoá đơn
    expect(mine).toMatchObject({ ledgerBalance: null, unpaidTotal: null, retentionOnPaid: null, unbilled: null, unlinked: '550000', invoiceCount: 0 });
    expect(await payables(s)).toMatchObject({ ledgerBalance: '0', unpaidTotal: '550000', unbilled: '0', unlinked: '550000', invoiceCount: 1 });
    // trả hoá đơn của cơ sở mình khi nhà cung cấp có tiền đã trả chưa gắn hoá đơn ở cơ sở khác: vẫn bị hỏi lại, lời báo không lộ số dư toàn công ty
    const own = await mk(s, '200000', G);
    const mineNow = (await garden.get(`/api/accounting/suppliers/${s}/payables?propertyId=${G}`).expect(200)).body as Payables;
    expect(mineNow).toMatchObject({ ledgerBalance: null, unlinked: '550000', invoiceCount: 1 });
    expect(mineNow.invoices.map((i) => i.id)).toEqual([own.id]);
    const ask = await garden.post('/api/accounting/settlements').send({ partnerType: 'SUPPLIER', partnerId: s, method: 'CASH', amount: '220000', postingDate: bd, propertyId: G, purchaseInvoiceIds: [own.id] }).expect(409);
    expect(ask.body).toMatchObject({ code: 'SUPPLIER_HAS_UNLINKED_PAYMENT', unlinked: '550000' });
    expect(ask.body.balance).toBeUndefined();
    expect(ask.body.message).not.toMatch(/sổ cái chỉ còn phải trả|tổng hoá đơn chưa trả/);
    expect((await row(own.id)).paidAt).toBeNull();
    await garden.post('/api/accounting/settlements').send({ partnerType: 'SUPPLIER', partnerId: s, method: 'CASH', amount: '550000', postingDate: bd, propertyId: G, purchaseInvoiceIds: [j.id], acknowledgeUnlinkedPayment: true }).expect(403);
    await attach(garden, bn.id, [j.id]).expect(403);
    expect((await row(j.id)).paidAt).toBeNull();
    await attach(apOnly, bn.id, [j.id]).expect(201);
    expect((await row(j.id)).paidEntryId).toBe(bn.id);
  });
});
