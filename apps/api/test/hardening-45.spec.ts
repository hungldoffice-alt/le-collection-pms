import { PNG } from 'pngjs';
import { addDays, fromDbDate } from '@lc/shared';
import { packagingOverdueCount } from '../src/freight/packaging';
import { FreightTransitService } from '../src/freight/transit';
import { client, login, makeApp } from './helpers';

const G = 'LE_GARDEN';
const L = 'LE_LODGE';
const PW = 'MatKhau@123';
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
function png(w: number, h: number, seed = 0) {
  const p = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) p.data.set([(i + seed) % 256, (i * 11) % 256, 120, 255], i * 4);
  return PNG.sync.write(p);
}

/** Gia cố đợt 45 (Phase 173–176): gom đơn thành lô hàng ra đảo, hàng đi đường TK 151, hàng thiếu / hỏng khi dỡ, vỏ bao bì ký quỹ */
describe('Gia cố đợt 45', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const ids: Record<string, string> = {};
  let po1: { id: string; lines: { id: string; itemId: string }[] };
  let po2: { id: string; lines: { id: string; itemId: string }[] };
  let shipmentId = '';
  let gPhoto = '';
  const bdOf = async (pid: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: pid } })).businessDate);
  const glSum = async (where: Record<string, unknown>) => {
    const r = await ctx.prisma.glLine.aggregate({ where, _sum: { debit: true, credit: true } });
    return (r._sum.debit ?? 0n) - (r._sum.credit ?? 0n);
  };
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
    const u = (username: string, role: string, propertyId = G) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h45.ac', 'ACCOUNTANT');
    await u('h45.st', 'STOREKEEPER');
    await u('h45.fo', 'FRONT_OFFICE');
    await u('h45.acl', 'ACCOUNTANT', L);
    const item = async (code: string, name: string) => (ids[code] = (await ctx.http().post('/api/stock-items').send({ code, name, unit: 'thùng', group: 'FOOD', inventoryAccount: '152' }).expect(201)).body.id);
    await item('H45-NUOC', 'Nước khoáng thùng 24 chai H45');
    await item('H45-GAO', 'Gạo thơm bao 25kg H45');
    const sup = async (code: string, name: string) => (ids[code] = (await ctx.http().post('/api/accounting/suppliers').send({ code, name, paymentTermDays: 30 }).expect(201)).body.id);
    await sup('NCC-H45A', 'NCC thực phẩm Sài Gòn H45');
    await sup('NCC-H45B', 'NCC nước uống Rạch Giá H45');
    await sup('NX-H45', 'Nhà xe, tàu hàng Phú Quốc H45');
    const whs = (await ctx.http().get('/api/warehouses').expect(200)).body as { id: string; propertyId: string }[];
    ids.whG = whs.find((w) => w.propertyId === G)!.id;
    ids.whL = whs.find((w) => w.propertyId === L)!.id;
    const ac = await as('h45.ac');
    po1 = (await ac.post('/api/purchase-orders').send({ supplierId: ids['NCC-H45A'], warehouseId: ids.whG, lines: [{ itemId: ids['H45-NUOC'], qty: '10', unitPrice: '100000' }, { itemId: ids['H45-GAO'], qty: '20', unitPrice: '50000' }] }).expect(201)).body;
    po2 = (await ctx.http().post('/api/purchase-orders').send({ supplierId: ids['NCC-H45B'], warehouseId: ids.whL, lines: [{ itemId: ids['H45-NUOC'], qty: '5', unitPrice: '120000' }] }).expect(201)).body;
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('P173–174: gom 2 đơn của 2 cơ sở vào một lô, chia cước theo khối lượng; tàu chạy ghi Nợ 151 / Có 331 từng nhà cung cấp và nhà xe; đơn đang đi đường không nhận trực tiếp', async () => {
    const ac = await as('h45.ac');
    await (await as('h45.fo')).get('/api/freight/shipments').expect(403);
    await ac.post('/api/freight/shipments').send({ propertyId: G, originHub: 'HCM', mode: 'CARGO_SHIP', allocationMethod: 'WEIGHT', carrierId: ids['NCC-H45A'] }).expect(201);
    const s = (await ac.post('/api/freight/shipments').send({ propertyId: G, originHub: 'RACH_GIA', mode: 'CARGO_SHIP', allocationMethod: 'WEIGHT', carrierId: ids['NX-H45'], vesselRef: 'Tàu hàng PQ-H45' }).expect(201)).body;
    shipmentId = s.id;
    expect(s.code).toMatch(/^LH\d{4}-\d{4}$/);
    expect(s.status).toBe('DRAFT');
    // bỏ lô nháp thừa
    const extra = (await ac.get('/api/freight/shipments').expect(200)).body.find((x: { id: string; status: string }) => x.id !== s.id && x.status === 'DRAFT');
    await ac.post(`/api/freight/shipments/${extra.id}/cancel`).send({ reason: 'x' }).expect(400);
    await ac.post(`/api/freight/shipments/${extra.id}/cancel`).send({ reason: 'Tạo trùng' }).expect(201);

    // đơn cơ sở khác: kế toán Garden không xếp được, quản trị xếp 4 / 5
    const cand = (await ac.get(`/api/freight/shipments/${s.id}/candidates`).expect(200)).body as { orderId: string }[];
    expect(cand.map((c) => c.orderId)).toContain(po1.id);
    expect(cand.map((c) => c.orderId)).not.toContain(po2.id);
    await ac.post(`/api/freight/shipments/${s.id}/orders`).send({ orderId: po1.id }).expect(201);
    await ctx.http().post(`/api/freight/shipments/${s.id}/orders`).send({ orderId: po2.id, lines: [{ poLineId: po2.lines[0].id, loadedQty: '6' }] }).expect(400);
    await ctx.http().post(`/api/freight/shipments/${s.id}/orders`).send({ orderId: po2.id, lines: [{ poLineId: po2.lines[0].id, loadedQty: '4' }] }).expect(201);

    // cước có thuế cần số hoá đơn
    await ac.put(`/api/freight/shipments/${s.id}`).send({ freightFee: '3000000', portFee: '600000', feeVat: '288000' }).expect(400);
    const bd = await bdOf(G);
    await ac.put(`/api/freight/shipments/${s.id}`).send({ freightFee: '3000000', portFee: '600000', feeVat: '288000', feeInvoiceSerial: '1C27TNX', feeInvoiceNo: '4501', feeInvoiceDate: bd }).expect(200);
    await ac.post(`/api/freight/shipments/${s.id}/depart`).send({ departedOn: bd }).expect(400); // chưa khai khối lượng
    let d = (await ac.get(`/api/freight/shipments/${s.id}`).expect(200)).body;
    const lineOf = (poLineId: string) => d.lines.find((l: { poLineId: string }) => l.poLineId === poLineId);
    ids.lNuoc = lineOf(po1.lines[0].id).id;
    ids.lGao = lineOf(po1.lines[1].id).id;
    ids.lL = lineOf(po2.lines[0].id).id;
    await ac.put(`/api/freight/lines/${ids.lNuoc}`).send({ weightKg: '200' }).expect(200);
    await ac.put(`/api/freight/lines/${ids.lGao}`).send({ weightKg: '400' }).expect(200);
    await ac.put(`/api/freight/lines/${ids.lL}`).send({ weightKg: '100' }).expect(200);
    await ac.post(`/api/freight/shipments/${s.id}/depart`).send({ departedOn: addDays(bd, 1) }).expect(400);
    d = (await ac.post(`/api/freight/shipments/${s.id}/depart`).send({ departedOn: bd }).expect(201)).body;
    expect(d.status).toBe('DEPARTED');
    // 3.600.000 chia theo 200 / 400 / 100 kg, phần dư lớn nhất
    expect([lineOf(po1.lines[0].id).freightAlloc, lineOf(po1.lines[1].id).freightAlloc, lineOf(po2.lines[0].id).freightAlloc]).toEqual(['1028571', '2057143', '514286']);

    const entry = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `FREIGHT:DEPART:${s.id}` }, include: { lines: true } });
    const sum = (f: (l: (typeof entry.lines)[number]) => boolean, side: 'debit' | 'credit') => entry.lines.filter(f).reduce((a, l) => a + l[side], 0n);
    expect(sum((l) => l.accountCode === '151' && l.propertyId === G, 'debit')).toBe(2_000_000n + 3_085_714n);
    expect(sum((l) => l.accountCode === '151' && l.propertyId === L, 'debit')).toBe(480_000n + 514_286n);
    expect(sum((l) => l.accountCode === '1331', 'debit')).toBe(288_000n);
    expect(sum((l) => l.accountCode === '331' && l.partnerId === ids['NCC-H45A'], 'credit')).toBe(2_000_000n);
    expect(sum((l) => l.accountCode === '331' && l.partnerId === ids['NCC-H45B'], 'credit')).toBe(480_000n);
    expect(sum((l) => l.accountCode === '331' && l.partnerId === ids['NX-H45'], 'credit')).toBe(3_888_000n);
    const inv = await ctx.prisma.purchaseInvoice.findFirstOrThrow({ where: { supplierId: ids['NX-H45'], invoiceNo: '4501' } });
    expect(inv.glEntryId).toBe(entry.id);
    expect(inv.expenseAccount).toBe('151');

    // sau khi chạy: không sửa lô, không nhận trực tiếp theo đơn, không huỷ đơn
    expect((await ac.put(`/api/freight/shipments/${s.id}`).send({ portFee: '1' }).expect(409)).body.code).toBe('FREIGHT_LOCKED');
    expect((await ac.post(`/api/purchase-orders/${po1.id}/receive`).send({ lines: [{ poLineId: po1.lines[0].id, qty: '10' }] }).expect(409)).body.code).toBe('FREIGHT_IN_TRANSIT');
    expect((await ac.post(`/api/purchase-orders/${po1.id}/cancel`).send({ reason: 'Thử huỷ đơn đang đi đường' }).expect(409)).body.code).toBe('FREIGHT_ORDER_ON_SHIPMENT');
    expect(await dbError(`UPDATE freight_shipments SET freight_fee = 1 WHERE id = '${s.id}'`)).toContain('FREIGHT_LOCKED');
    expect(await dbError(`DELETE FROM freight_shipments WHERE id = '${s.id}'`)).toContain('FREIGHT_LOCKED');
    expect(await dbError(`UPDATE freight_shipment_lines SET goods_value = 1 WHERE id = '${ids.lNuoc}'`)).toContain('FREIGHT_LOCKED');

    // sổ hàng đi đường khớp TK 151
    const led = (await ac.get(`/api/freight/in-transit?propertyId=${G}`).expect(200)).body;
    const pg = led.properties.find((p: { propertyId: string }) => p.propertyId === G);
    expect(pg.subledger).toBe('5085714');
    expect(pg.gl151).toBe('5085714');
    expect(pg.difference).toBe('0');
    expect(led.properties.find((p: { propertyId: string }) => p.propertyId === L)).toBeUndefined();
  });

  it('P174: lô quá giờ đến báo một lần lên chuông, dời giờ đến cần lý do và báo lại từ giờ mới', async () => {
    const ac = await as('h45.ac');
    const scanner = ctx.app.get(FreightTransitService);
    expect((await scanner.scan(new Date())).delayed).toBe(0);
    const later = new Date(Date.now() + 10 * 86_400_000);
    expect((await scanner.scan(later)).delayed).toBe(1);
    expect((await scanner.scan(later)).delayed).toBe(0);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'freight.delayed', entityId: shipmentId } })).toBe(1);
    const inbox = (await ac.get(`/api/properties/${G}/inbox`).expect(200)).body.items as { key: string; count: number }[];
    expect(inbox.find((i) => i.key === 'freight-delayed')?.count).toBe(1);
    // kế toán Lodge cũng thấy vì lô có hàng của Lodge
    expect(((await (await as('h45.acl')).get(`/api/properties/${L}/inbox`).expect(200)).body.items as { key: string }[]).some((i) => i.key === 'freight-delayed')).toBe(true);

    const eta = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await ac.post(`/api/freight/shipments/${shipmentId}/eta`).send({ etaAt: eta }).expect(400);
    await ac.post(`/api/freight/shipments/${shipmentId}/eta`).send({ etaAt: eta, reason: 'Biển động, tàu nghỉ một ngày' }).expect(201);
    const s = await ctx.prisma.freightShipment.findUniqueOrThrow({ where: { id: shipmentId } });
    expect(s.etaRevisions).toBe(1);
    expect(s.delayAlertedAt).toBeNull();
    await ac.post(`/api/freight/shipments/${shipmentId}/arrive`).send({}).expect(201);
    await ac.post(`/api/freight/shipments/${shipmentId}/arrive`).send({}).expect(409);
  });

  it('P175: dỡ hàng đếm đủ / thiếu / hỏng, hàng hỏng cần ảnh; phần đủ vào kho gồm cước, phần thiếu / hỏng thành phiếu đòi tiền Nợ 1388 / Có 151; TK 151 về 0', async () => {
    const st = await as('h45.st');
    const ac = await as('h45.ac');
    gPhoto = (await st.post(`/api/properties/${G}/freight/photo`).attach('file', png(40, 30), 'thung-uot.png').expect(201)).body.photoId;
    const base = { propertyId: G, lines: [{ lineId: ids.lNuoc, goodQty: '8', shortQty: '1', damagedQty: '1', shortLiable: 'SUPPLIER', note: 'Thiếu 1 thùng, 1 thùng ướt rách' }, { lineId: ids.lGao, goodQty: '20', shortQty: '0', damagedQty: '0' }] };
    await st.post(`/api/freight/shipments/${shipmentId}/unload`).send({ ...base, lines: [{ ...base.lines[0], goodQty: '9' }, base.lines[1]] }).expect(400); // tổng không bằng số xếp
    await st.post(`/api/freight/shipments/${shipmentId}/unload`).send({ ...base, lines: [{ ...base.lines[0], note: '' }, base.lines[1]] }).expect(400); // thiếu mô tả
    await st.post(`/api/freight/shipments/${shipmentId}/unload`).send(base).expect(400); // hàng hỏng chưa có ảnh
    await st.post(`/api/freight/shipments/${shipmentId}/unload`).send({ propertyId: G, lines: [{ lineId: ids.lL, goodQty: '4', shortQty: '0', damagedQty: '0' }] }).expect(400); // dòng của Lodge
    await (await as('h45.fo')).post(`/api/freight/shipments/${shipmentId}/unload`).send(base).expect(403);
    const r = (await st.post(`/api/freight/shipments/${shipmentId}/unload`).send({ ...base, lines: [{ ...base.lines[0], photoIds: [gPhoto] }, base.lines[1]] }).expect(201)).body;
    expect(r.docs).toHaveLength(1);
    expect(r.claims).toHaveLength(2);

    // phiếu nhập: tiền hàng theo đơn giá đơn mua, cước phân bổ ghi riêng; Có 151 toàn bộ, không ghi thêm công nợ
    const doc = await ctx.prisma.stockDoc.findUniqueOrThrow({ where: { id: r.docs[0] }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    expect(doc.net).toBe(1_800_000n);
    expect(doc.lines.map((l) => [l.amount, l.freightValue]).sort((a, b) => (a[0] < b[0] ? -1 : 1))).toEqual([
      [800_000n, 822_857n],
      [1_000_000n, 2_057_143n],
    ]);
    const docLines = await ctx.prisma.glLine.findMany({ where: { entryId: doc.glEntryId! } });
    expect(docLines.filter((l) => l.accountCode === '151').reduce((a, l) => a + l.credit, 0n)).toBe(4_680_000n);
    expect(docLines.filter((l) => l.accountCode === '331').reduce((a, l) => a + l.credit, 0n)).toBe(0n);
    // giá vốn kho gồm cước
    const moves = await ctx.prisma.stockMove.findMany({ where: { docId: doc.id } });
    expect(moves.reduce((a, m) => a + m.value, 0n)).toBe(4_680_000n);

    const claims = await ctx.prisma.freightClaim.findMany({ where: { shipmentId }, include: { lines: true } });
    const sup = claims.find((c) => c.supplierId === ids['NCC-H45A'])!;
    const car = claims.find((c) => c.supplierId === ids['NX-H45'])!;
    expect(sup.partyType).toBe('SUPPLIER');
    expect(sup.amount).toBe(202_857n);
    expect(car.partyType).toBe('CARRIER');
    expect(car.amount).toBe(202_857n);
    expect(car.lines[0].photoIds).toEqual([gPhoto]);
    expect(await glSum({ accountCode: '151', propertyId: G })).toBe(0n);
    expect(await glSum({ accountCode: '1388', propertyId: G, partnerId: ids['NX-H45'] })).toBe(202_857n);
    // đơn mua: nhận 8 / 10 nước, 20 / 20 gạo; chấm điểm nhà cung cấp chỉ tính phần thiếu do nhà cung cấp
    const pl = await ctx.prisma.purchaseOrderLine.findUniqueOrThrow({ where: { id: po1.lines[0].id } });
    expect(pl.receivedQty.toString()).toBe('8');
    const chk = await ctx.prisma.poReceiptCheck.findFirstOrThrow({ where: { orderId: po1.id } });
    expect(chk.qtyRejected.toString()).toBe('1');

    // dỡ lại, huỷ phiếu nhập, sửa CSDL: đều bị chặn
    expect((await st.post(`/api/freight/shipments/${shipmentId}/unload`).send({ propertyId: G, lines: [base.lines[1]] }).expect(409)).body.code).toBe('FREIGHT_LINE_UNLOADED');
    expect((await ac.post(`/api/stock-docs/${doc.id}/cancel`).send({ reason: 'Thử huỷ phiếu nhập từ lô hàng' }).expect(409)).body.code).toBe('FREIGHT_RECEIPT_LOCKED');
    expect(await dbError(`UPDATE freight_shipment_lines SET good_qty = 10 WHERE id = '${ids.lNuoc}'`)).toContain('FREIGHT_LOCKED');
    expect(await dbError(`UPDATE freight_claim_lines SET value = 1 WHERE claim_id = '${car.id}'`)).toContain('APPEND_ONLY');
    expect(await dbError(`UPDATE freight_claims SET amount = 1 WHERE id = '${car.id}'`)).toContain('CLAIM_LOCKED');

    // Lodge: ảnh của Garden không dùng được; dỡ đủ thì lô đóng
    const acl = await as('h45.acl');
    await acl.post(`/api/freight/shipments/${shipmentId}/unload`).send({ propertyId: L, lines: [{ lineId: ids.lL, goodQty: '3', shortQty: '0', damagedQty: '1', note: 'Một thùng móp', photoIds: [gPhoto] }] }).expect(400);
    await acl.post(`/api/freight/shipments/${shipmentId}/unload`).send({ propertyId: L, lines: [{ lineId: ids.lL, goodQty: '4', shortQty: '0', damagedQty: '0' }], invoices: [{ orderId: po2.id, invoiceSerial: '1C27TBB', invoiceNo: '889', invoiceDate: await bdOf(L), vatRateBp: 800, vat: '38400' }] }).expect(201);
    expect((await ctx.prisma.freightShipment.findUniqueOrThrow({ where: { id: shipmentId } })).status).toBe('CLOSED');
    expect(await glSum({ accountCode: '151', propertyId: L })).toBe(0n);
    // hoá đơn nhận ở đảo: chỉ thuế GTGT ghi thêm công nợ (tiền hàng đã ghi lúc tàu chạy)
    expect(await glSum({ accountCode: '331', partnerId: ids['NCC-H45B'] })).toBe(-(480_000n + 38_400n));
    // lô đã đóng thì 151 trên sổ hàng đi đường về 0
    const led = (await ac.get(`/api/freight/in-transit?propertyId=${G}`).expect(200)).body;
    expect(led.properties.find((p: { propertyId: string }) => p.propertyId === G)?.difference ?? '0').toBe('0');
  });

  it('P175: tất toán phiếu đòi tiền: trừ công nợ, thu tiền, xoá vào 811 cần lý do; chỉ kế toán / quản lý', async () => {
    const ac = await as('h45.ac');
    const st = await as('h45.st');
    const list = (await ac.get(`/api/freight/claims?propertyId=${G}`).expect(200)).body as { id: string; supplierId: string; outstanding: string; status: string }[];
    expect(list).toHaveLength(2);
    const sup = list.find((c) => c.supplierId === ids['NCC-H45A'])!;
    const car = list.find((c) => c.supplierId === ids['NX-H45'])!;
    await st.post(`/api/freight/claims/${sup.id}/settle`).send({ kind: 'OFFSET', amount: '202857' }).expect(403);
    await ac.post(`/api/freight/claims/${sup.id}/settle`).send({ kind: 'OFFSET', amount: '202858' }).expect(400);
    await ac.post(`/api/freight/claims/${sup.id}/settle`).send({ kind: 'OFFSET', amount: '202857' }).expect(201);
    expect(await glSum({ accountCode: '331', partnerId: ids['NCC-H45A'] })).toBe(-(2_000_000n - 202_857n));
    await ac.post(`/api/freight/claims/${car.id}/settle`).send({ kind: 'WRITE_OFF', amount: '2857', reason: 'Bỏ qua' }).expect(400);
    await ac.post(`/api/freight/claims/${car.id}/settle`).send({ kind: 'WRITE_OFF', amount: '2857', reason: 'Nhà xe chỉ đền tròn 200 nghìn' }).expect(201);
    await ac.post(`/api/freight/claims/${car.id}/settle`).send({ kind: 'CASH', amount: '200000' }).expect(201);
    const after = (await ac.get(`/api/freight/claims?propertyId=${G}&view=all`).expect(200)).body as { id: string; status: string; outstanding: string }[];
    expect(after.every((c) => c.status === 'CLOSED' && c.outstanding === '0')).toBe(true);
    expect(await glSum({ accountCode: '1388', propertyId: G })).toBe(0n);
    expect(await glSum({ accountCode: '811', propertyId: G })).toBe(2_857n);
    await ac.post(`/api/freight/claims/${car.id}/settle`).send({ kind: 'CASH', amount: '1' }).expect(409);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'freight.claim_settle', sensitive: true } })).toBe(1);
    expect(await dbError(`DELETE FROM freight_claim_settlements WHERE claim_id = '${car.id}'`)).toContain('APPEND_ONLY');
  });

  it('P176: vỏ bao bì ký quỹ: nhận Nợ 244 / Có 331, gửi trả, nhà cung cấp hoàn (trừ công nợ) và từ chối (811), mất vỏ cần lý do; nhắc vỏ giữ quá hạn', async () => {
    const st = await as('h45.st');
    const ac = await as('h45.ac');
    await (await as('h45.fo')).post('/api/freight/packaging/types').send({ code: 'PALLET-H45', name: 'Pallet gỗ H45', kind: 'PALLET', supplierId: ids['NCC-H45A'], depositPerUnit: '150000' }).expect(403);
    const t = (await st.post('/api/freight/packaging/types').send({ code: 'PALLET-H45', name: 'Pallet gỗ H45', kind: 'PALLET', supplierId: ids['NCC-H45A'], depositPerUnit: '150000' }).expect(201)).body;
    await st.post('/api/freight/packaging/types').send({ code: 'PALLET-H45', name: 'Pallet trùng', kind: 'PALLET', supplierId: ids['NCC-H45A'], depositPerUnit: '1' }).expect(409);
    const before331 = await glSum({ accountCode: '331', partnerId: ids['NCC-H45A'] });
    await st.post(`/api/properties/${G}/packaging/receive`).send({ typeId: t.id, qty: 10, shipmentId, ref: 'Theo lô hàng' }).expect(201);
    expect(await glSum({ accountCode: '244', propertyId: G })).toBe(1_500_000n);
    expect(await glSum({ accountCode: '331', partnerId: ids['NCC-H45A'] })).toBe(before331 - 1_500_000n);

    expect((await st.post(`/api/properties/${G}/packaging/returns`).send({ typeId: t.id, qty: 12 }).expect(409)).body.code).toBe('PACKAGING_NOT_ENOUGH');
    const ret = (await st.post(`/api/properties/${G}/packaging/returns`).send({ typeId: t.id, qty: 6, carrierName: 'Nhà xe H45', waybill: 'VD-001' }).expect(201)).body;
    expect(ret.returnNo).toMatch(/^TV\d{4}-\d{4}$/);
    let pos = (await st.get(`/api/properties/${G}/packaging`).expect(200)).body.types.find((x: { typeId: string }) => x.typeId === t.id);
    expect(pos).toMatchObject({ onHand: 4, inReturn: 6, carrying: '600000', deposit: '1500000' });

    await st.post(`/api/freight/packaging/returns/${ret.id}/settle`).send({ creditedQty: 5, rejectedQty: 1, kind: 'OFFSET' }).expect(403);
    await ac.post(`/api/freight/packaging/returns/${ret.id}/settle`).send({ creditedQty: 5, rejectedQty: 0, kind: 'OFFSET' }).expect(400);
    await ac.post(`/api/freight/packaging/returns/${ret.id}/settle`).send({ creditedQty: 5, rejectedQty: 1, kind: 'OFFSET' }).expect(201);
    expect(await glSum({ accountCode: '244', propertyId: G })).toBe(600_000n);
    expect(await glSum({ accountCode: '811', propertyId: G })).toBe(2_857n + 150_000n);
    expect((await ac.post(`/api/freight/packaging/returns/${ret.id}/settle`).send({ creditedQty: 6, rejectedQty: 0, kind: 'BANK' }).expect(409)).body.code).toBe('PACKAGING_LOCKED');

    await st.post(`/api/properties/${G}/packaging/loss`).send({ typeId: t.id, qty: 1, reason: 'Pallet gãy khi bốc xếp' }).expect(403);
    await ac.post(`/api/properties/${G}/packaging/loss`).send({ typeId: t.id, qty: 1, reason: 'Gãy' }).expect(400);
    await ac.post(`/api/properties/${G}/packaging/loss`).send({ typeId: t.id, qty: 1, reason: 'Pallet gãy khi bốc xếp' }).expect(201);
    pos = (await st.get(`/api/properties/${G}/packaging`).expect(200)).body.types.find((x: { typeId: string }) => x.typeId === t.id);
    expect(pos).toMatchObject({ onHand: 3, inReturn: 0, lost: 1, deposit: '450000' });
    expect(await glSum({ accountCode: '244', propertyId: G })).toBe(450_000n);

    // nhắc: vỏ giữ quá PACKAGING_RETURN_DAYS, chuyến gửi trả quá PACKAGING_CREDIT_DAYS chưa hoàn
    const today = todayVN();
    expect(await packagingOverdueCount(ctx.prisma, G, today)).toBe(0);
    expect(await packagingOverdueCount(ctx.prisma, G, addDays(today, 100))).toBe(1);
    await st.post(`/api/properties/${G}/packaging/returns`).send({ typeId: t.id, qty: 1 }).expect(201);
    expect((await ctx.app.get(FreightTransitService).scan(new Date(Date.now() + 40 * 86_400_000))).packagingOverdue).toBe(1);
    const mv = await ctx.prisma.packagingMove.findFirstOrThrow({ where: { typeId: t.id } });
    expect(await dbError(`UPDATE packaging_moves SET qty = 99 WHERE id = '${mv.id}'`)).toContain('APPEND_ONLY');
  });
});
