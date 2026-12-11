import { client, login, makeApp } from './helpers';

/** Kho và mua hàng theo Smile BO: nhập/xuất bình quân, chuyển kho, kiểm kê, huỷ phiếu, PR → PO → nhận hàng, ghi sổ cái. */
describe('Kho và mua hàng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  const PW = 'MatKhau@123';
  type Wh = { id: string; code: string; propertyId: string };
  let lodge: Wh;
  let jardin: Wh;
  let itemA: string;
  let itemB: string;
  let supplier: string;
  const gl = async (docId: string) => {
    const d = await ctx.prisma.stockDoc.findUniqueOrThrow({ where: { id: docId } });
    const e = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { id: d.glEntryId! }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    return e.lines.map((l) => ({ acc: l.accountCode, dr: l.debit, cr: l.credit, p: l.propertyId }));
  };
  const bal = async (w: string, i: string) => ctx.prisma.stockBalance.findUnique({ where: { warehouseId_itemId: { warehouseId: w, itemId: i } } });

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
    const whs: Wh[] = (await a.get('/api/warehouses').expect(200)).body;
    lodge = whs.find((w) => w.code === 'LODGE-MAIN')!;
    jardin = whs.find((w) => w.code === 'JARDIN-MAIN')!;
    itemA = (await a.post('/api/stock-items').send({ code: 'T-INV-A', name: 'Hàng thử A', unit: 'kg', group: 'FOOD', inventoryAccount: '152', reorderLevel: '5' }).expect(201)).body.id;
    itemB = (await a.post('/api/stock-items').send({ code: 'T-INV-B', name: 'Hàng thử B', unit: 'chai', group: 'BEVERAGE', inventoryAccount: '156' }).expect(201)).body.id;
    await a.post('/api/stock-items').send({ code: 'T-INV-A', name: 'Trùng', unit: 'kg', group: 'FOOD' }).expect(409);
    await a.post('/api/stock-items').send({ code: 'T-INV-X', name: 'Sai TK', unit: 'kg', group: 'FOOD', expenseAccount: '511' }).expect(400);
    supplier = (await a.post('/api/accounting/suppliers').send({ code: 'NCC-KHO', name: 'NCC thử kho', paymentTermDays: 15 }).expect(201)).body.id;
  });
  afterAll(async () => ctx.app.close());

  it('nhập có hoá đơn GTGT: tồn kho, Nợ 152/156 + 1331 / Có 331, hoá đơn đầu vào; xuất theo giá bình quân', async () => {
    const r = (
      await a
        .post('/api/stock-docs')
        .send({ type: 'RECEIPT', warehouseId: lodge.id, description: 'Nhập thử', supplierId: supplier, invoiceSerial: '1c26tkk', invoiceNo: '101', invoiceDate: '2026-01-01', vatRateBp: 800, lines: [{ itemId: itemA, qty: '10', unitPrice: '20000' }, { itemId: itemB, qty: '4', unitPrice: '50000' }] })
        .expect(201)
    ).body;
    expect(r).toMatchObject({ type: 'RECEIPT', net: '400000', vat: '32000', status: 'POSTED' });
    expect(r.docNo).toMatch(/^NK\d{4}-\d{4}$/);
    expect(await gl(r.id)).toEqual([
      { acc: '152', dr: 200000n, cr: 0n, p: 'LE_LODGE' },
      { acc: '156', dr: 200000n, cr: 0n, p: 'LE_LODGE' },
      { acc: '1331', dr: 32000n, cr: 0n, p: 'LE_LODGE' },
      { acc: '331', dr: 0n, cr: 432000n, p: 'LE_LODGE' },
    ]);
    const pi = await ctx.prisma.purchaseInvoice.findUniqueOrThrow({ where: { stockDocId: r.id } });
    expect(pi).toMatchObject({ serial: '1C26TKK', invoiceNo: '101', net: 400000n, vat: 32000n, total: 432000n });
    // hoá đơn trùng; huỷ hoá đơn ở kế toán bị chặn, phải huỷ ở kho
    await a.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: lodge.id, description: 'Trùng', supplierId: supplier, invoiceSerial: '1C26TKK', invoiceNo: '101', invoiceDate: '2026-01-01', lines: [{ itemId: itemA, qty: '1', unitPrice: '1' }] }).expect(409);
    await a.post(`/api/accounting/purchase-invoices/${pi.id}/cancel`).send({ postingDate: r.docDate, reason: 'thử huỷ' }).expect(409);
    // có thuế mà không có hoá đơn; không chọn NCC hay hình thức trả
    await a.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: lodge.id, description: 'Thiếu HĐ', supplierId: supplier, vatRateBp: 800, lines: [{ itemId: itemA, qty: '1', unitPrice: '1000' }] }).expect(400);
    await a.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: lodge.id, description: 'Thiếu NCC', lines: [{ itemId: itemA, qty: '1', unitPrice: '1000' }] }).expect(400);

    // nhập thêm 5 kg giá 26.000 trả tiền mặt: bình quân (200.000 + 130.000) / 15 = 22.000
    const r2 = (await a.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: lodge.id, description: 'Mua chợ', payMethod: 'CASH', lines: [{ itemId: itemA, qty: '5', unitPrice: '26000' }] }).expect(201)).body;
    expect(await gl(r2.id)).toEqual([{ acc: '152', dr: 130000n, cr: 0n, p: 'LE_LODGE' }, { acc: '1111', dr: 0n, cr: 130000n, p: 'LE_LODGE' }]);
    const iss = (await a.post('/api/stock-docs').send({ type: 'ISSUE', warehouseId: lodge.id, description: 'Xuất bếp', usaliDept: 'FB', lines: [{ itemId: itemA, qty: '3.5' }] }).expect(201)).body;
    expect(iss.lines[0]).toMatchObject({ amount: '77000', unitCost: '22000' });
    expect(await gl(iss.id)).toEqual([{ acc: '632', dr: 77000n, cr: 0n, p: 'LE_LODGE' }, { acc: '152', dr: 0n, cr: 77000n, p: 'LE_LODGE' }]);
    expect(await bal(lodge.id, itemA)).toMatchObject({ value: 253000n });
    expect(String((await bal(lodge.id, itemA))!.qty)).toBe('11.5');
    await a.post('/api/stock-docs').send({ type: 'ISSUE', warehouseId: lodge.id, description: 'Quá tồn', lines: [{ itemId: itemA, qty: '12' }] }).expect(409);

    const card = (await a.get(`/api/stock/card?warehouseId=${lodge.id}&itemId=${itemA}&from=2020-01-01&to=2099-12-31`).expect(200)).body;
    expect(card.moves.map((m: { qty: string }) => m.qty)).toEqual(['10', '5', '-3.5']);
    const b = (await a.get(`/api/stock/balances?propertyId=LE_LODGE`).expect(200)).body as { item: { code: string }; avgCost: string; low: boolean }[];
    expect(b.find((x) => x.item.code === 'T-INV-A')).toMatchObject({ avgCost: '22000', low: false });
  });

  it('chuyển kho khác cơ sở ghi sổ theo cơ sở; kiểm kê thiếu/thừa; huỷ phiếu', async () => {
    const t = (await a.post('/api/stock-docs').send({ type: 'TRANSFER', warehouseId: lodge.id, toWarehouseId: jardin.id, description: 'Chuyển Jardin', lines: [{ itemId: itemB, qty: '1' }] }).expect(201)).body;
    expect(await gl(t.id)).toEqual([{ acc: '156', dr: 50000n, cr: 0n, p: 'LE_JARDIN' }, { acc: '156', dr: 0n, cr: 50000n, p: 'LE_LODGE' }]);
    expect(await bal(jardin.id, itemB)).toMatchObject({ value: 50000n });

    // kiểm kê: A sổ 11.5 đếm 10 (thiếu 1.5 × 22.000), B sổ 3 đếm 4 (thừa 1 × 50.000)
    const k = (await a.post('/api/stock-docs').send({ type: 'COUNT', warehouseId: lodge.id, description: 'Kiểm kê cuối tháng', lines: [{ itemId: itemA, qty: '10' }, { itemId: itemB, qty: '4' }] }).expect(201)).body;
    expect(k.lines.map((l: { qty: string; amount: string }) => [l.qty, l.amount])).toEqual([['-1.5', '-33000'], ['1', '50000']]);
    expect(await gl(k.id)).toEqual([
      { acc: '1381', dr: 33000n, cr: 0n, p: 'LE_LODGE' },
      { acc: '152', dr: 0n, cr: 33000n, p: 'LE_LODGE' },
      { acc: '156', dr: 50000n, cr: 0n, p: 'LE_LODGE' },
      { acc: '3388', dr: 0n, cr: 50000n, p: 'LE_LODGE' },
    ]);

    // huỷ phiếu kiểm kê: tồn trở lại, có chứng từ đảo
    const c = (await a.post(`/api/stock-docs/${k.id}/cancel`).send({ reason: 'đếm nhầm kho' }).expect(201)).body;
    expect(c).toMatchObject({ status: 'CANCELLED' });
    expect(c.cancelVoucherNo).toBeTruthy();
    expect(String((await bal(lodge.id, itemA))!.qty)).toBe('11.5');
    await a.post(`/api/stock-docs/${k.id}/cancel`).send({ reason: 'lần hai' }).expect(409);
  });

  it('PR → duyệt → PO → nhận hàng từng phần; phân quyền theo vai trò', async () => {
    await a.post('/api/users').send({ username: 'bep.lodge', fullName: 'Bếp Lodge', password: PW, roles: [{ role: 'FNB', propertyId: 'LE_LODGE' }] }).expect(201);
    await a.post('/api/users').send({ username: 'gm.lodge', fullName: 'GM Lodge', password: PW, roles: [{ role: 'MANAGER', propertyId: 'LE_LODGE' }] }).expect(201);
    await a.post('/api/users').send({ username: 'kho.lodge', fullName: 'Thủ kho Lodge', password: PW, roles: [{ role: 'STOREKEEPER', propertyId: 'LE_LODGE' }] }).expect(201);
    const bep = client(ctx.app, await login(ctx.app, 'bep.lodge', PW));
    const gm = client(ctx.app, await login(ctx.app, 'gm.lodge', PW));
    const kho = client(ctx.app, await login(ctx.app, 'kho.lodge', PW));

    await bep.post('/api/stock-docs').send({ type: 'ISSUE', warehouseId: lodge.id, description: 'Tự xuất', lines: [{ itemId: itemA, qty: '1' }] }).expect(403);
    await bep.post('/api/purchase-requests').send({ propertyId: 'LE_GARDEN', department: 'FB', lines: [{ itemId: itemA, qty: '1' }] }).expect(403);
    const pr = (await bep.post('/api/purchase-requests').send({ propertyId: 'LE_LODGE', department: 'FB', note: 'Cuối tuần đông khách', lines: [{ itemId: itemA, qty: '20', estPrice: '21000' }, { itemId: itemB, qty: '6' }] }).expect(201)).body;
    expect(pr).toMatchObject({ status: 'SUBMITTED', requestedBy: 'bep.lodge' });
    expect(pr.requestNo).toMatch(/^YC\d{4}-\d{4}$/);
    await bep.post(`/api/purchase-requests/${pr.id}/decide`).send({ decision: 'APPROVE' }).expect(403);
    await gm.post(`/api/purchase-requests/${pr.id}/decide`).send({ decision: 'REJECT' }).expect(400);
    expect((await gm.post(`/api/purchase-requests/${pr.id}/decide`).send({ decision: 'APPROVE', note: 'OK' }).expect(201)).body).toMatchObject({ status: 'APPROVED', decidedBy: 'gm.lodge' });

    await kho.post('/api/purchase-orders').send({ supplierId: supplier, warehouseId: lodge.id, lines: [{ itemId: itemA, qty: '1', unitPrice: '1' }] }).expect(403);
    const po = (await gm.post('/api/purchase-orders').send({ supplierId: supplier, warehouseId: lodge.id, requestId: pr.id, vatRateBp: 800, lines: [{ itemId: itemA, qty: '20', unitPrice: '21000' }, { itemId: itemB, qty: '6', unitPrice: '48000' }] }).expect(201)).body;
    expect(po).toMatchObject({ status: 'OPEN', total: String(20 * 21000 + 6 * 48000) });
    expect((await gm.get(`/api/purchase-requests/${pr.id}`).expect(200)).body.status).toBe('ORDERED');
    const lineA = po.lines.find((l: { itemId: string }) => l.itemId === itemA).id;
    const lineB = po.lines.find((l: { itemId: string }) => l.itemId === itemB).id;

    await kho.post(`/api/purchase-orders/${po.id}/receive`).send({ lines: [{ poLineId: lineA, qty: '21' }] }).expect(400);
    const r1 = (await kho.post(`/api/purchase-orders/${po.id}/receive`).send({ invoiceSerial: '1C26TKK', invoiceNo: '202', invoiceDate: '2026-01-02', lines: [{ poLineId: lineA, qty: '12' }] }).expect(201)).body;
    expect(r1.order.status).toBe('PARTIAL');
    expect(r1.doc).toMatchObject({ net: '252000', vat: '20160', supplierId: supplier, purchaseOrderId: po.id });
    await gm.post(`/api/purchase-orders/${po.id}/cancel`).expect(409);
    const r2 = (await kho.post(`/api/purchase-orders/${po.id}/receive`).send({ lines: [{ poLineId: lineA, qty: '8', unitPrice: '21500' }, { poLineId: lineB, qty: '6' }] }).expect(201)).body;
    expect(r2.order.status).toBe('RECEIVED');
    expect(r2.doc).toMatchObject({ net: String(8 * 21500 + 6 * 48000), vat: '0' });
    await kho.post(`/api/purchase-orders/${po.id}/receive`).send({ lines: [{ poLineId: lineB, qty: '1' }] }).expect(409);

    // huỷ một phiếu nhận: đơn quay lại "nhận một phần"
    await kho.post(`/api/stock-docs/${r2.doc.id}/cancel`).send({ reason: 'trả hàng' }).expect(403);
    await gm.post(`/api/stock-docs/${r2.doc.id}/cancel`).send({ reason: 'trả hàng lỗi' }).expect(201);
    expect((await gm.get(`/api/purchase-orders/${po.id}`).expect(200)).body.status).toBe('PARTIAL');

    // người lập không tự duyệt
    const pr2 = (await gm.post('/api/purchase-requests').send({ propertyId: 'LE_LODGE', department: 'AG', lines: [{ itemId: itemB, qty: '1' }] }).expect(201)).body;
    await gm.post(`/api/purchase-requests/${pr2.id}/decide`).send({ decision: 'APPROVE' }).expect(403);
    expect((await gm.post(`/api/purchase-requests/${pr2.id}/cancel`).expect(201)).body.status).toBe('CANCELLED');
  });
});
