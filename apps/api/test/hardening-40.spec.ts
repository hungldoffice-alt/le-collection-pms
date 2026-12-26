import { PNG } from 'pngjs';
import { addDays, daysInMonth, fromDbDate } from '@lc/shared';
import { LedgerService } from '../src/accounting/ledger.service';
import { LaundryOrdersService } from '../src/laundry/laundry-orders';
import { client, login, makeApp, window } from './helpers';

const G = 'LE_GARDEN';
const L = 'LE_LODGE';
const PW = 'MatKhau@123';
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
function png(w: number, h: number, seed = 0) {
  const p = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) p.data.set([(i + seed) % 256, (i * 7) % 256, 90, 255], i * 4);
  return PNG.sync.write(p);
}
const sigDict = (m: string) => `\n4 0 obj << /Type /Sig /Filter /Adobe.PPKLite /ByteRange [0 120 360 40] /Contents <3082> /M (D:${m}) >> endobj\n%%EOF\n`;
const pdfDraft = (tag: string) => Buffer.from(`%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n% ${tag} ${'x'.repeat(300)}\n%%EOF\n`);

/** Gia cố đợt 40 (Phase 153–156): hụt phòng đoàn, xưởng giặt 3 luồng, hợp đồng điện tử ký số, vốn lưu động */
describe('Gia cố đợt 40', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);
  /** sửa thẳng dữ liệu bỏ qua trigger (chỉ để dựng tình huống trong kiểm thử) */
  const raw = (sql: string) => ctx.prisma.$transaction([ctx.prisma.$executeRawUnsafe('SET LOCAL session_replication_role = replica'), ctx.prisma.$executeRawUnsafe(sql)]);

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h40.sag', 'SALES', G);
    await u('h40.mgg', 'MANAGER', G);
    await u('h40.fog', 'FRONT_OFFICE', G);
    await u('h40.hkg', 'HOUSEKEEPING', G);
    await u('h40.hkl', 'HOUSEKEEPING', L);
    await u('h40.ac', 'ACCOUNTANT', null);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('P153: điều khoản hụt phòng, soát mốc T-30 ghi phạt vào folio tổng, mốc sau chỉ ghi phần chênh, điều khoản và biên bản khoá', async () => {
    const sa = await as('h40.sag');
    const mg = await as('h40.mgg');
    const fo = await as('h40.fog');
    const bd = await bdOf(G);
    const start = addDays(bd, 20);
    const gdn = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: G, code: 'GDN' } })).id;
    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: G, roomTypeId: gdn, isActive: true }, orderBy: { number: 'asc' } });
    const ev = (await sa.post(`/api/properties/${G}/events`).send({ name: 'Hội nghị H40', kind: 'CONFERENCE', contactName: 'Chị Hoa', pax: 40, startDate: start, endDate: addDays(start, 1) }).expect(201)).body.id as string;
    await sa.put(`/api/events/${ev}/blocks`).send({ roomTypeId: gdn, from: start, to: addDays(start, 1), rooms: 3, rate: '1500000' }).expect(200);
    await sa.post(`/api/events/${ev}/status`).send({ status: 'TENTATIVE' }).expect(201);
    await ctx.http().post(`/api/events/${ev}/reservations`).send({ guest: { fullName: 'Khách đoàn H40' }, checkIn: start, checkOut: addDays(start, 2), roomIds: [rooms[0].id] }).expect(201);

    // chưa có điều khoản / chưa chốt
    expect((await mg.post(`/api/events/${ev}/attrition/review`).expect(409)).body.code).toBe('ATTRITION_NO_TERMS');
    await fo.put(`/api/events/${ev}/attrition`).send({ allowableBp: 2000 }).expect(403);
    const t = (await sa.put(`/api/events/${ev}/attrition`).send({ allowableBp: 2000, contractRef: 'HĐ-H40' }).expect(200)).body;
    expect(t).toMatchObject({ contractedRoomNights: 6, penaltyRate: '1500000', milestoneDays: [30, 14, 7], blockCutoffSet: addDays(start, -7) });
    expect((await mg.post(`/api/events/${ev}/attrition/review`).expect(409)).body.code).toBe('ATTRITION_NOT_DEFINITE');
    let v = (await fo.get(`/api/events/${ev}/attrition`).expect(200)).body;
    expect(v.projection).toMatchObject({ guaranteedRoomNights: 5, shortfallRoomNights: 3, roomPenaltyTotal: '4500000' });
    expect(v.schedule.map((m: { code: string; due: boolean }) => [m.code, m.due])).toEqual([['T30', true], ['T14', false], ['T7', false]]);

    const def = (await sa.post(`/api/events/${ev}/status`).send({ status: 'DEFINITE' }).expect(201)).body;
    await sa.post(`/api/events/${ev}/attrition/review`).expect(403); // chỉ quản lý soát ngay
    const r1 = (await mg.post(`/api/events/${ev}/attrition/review`).expect(200)).body;
    expect(r1).toMatchObject({ reviewed: 1, charged: '4500000' });
    const line = await ctx.prisma.folioLine.findUniqueOrThrow({ where: { sourceKey: `ATTR:${ev}:T30:R` } });
    expect(line).toMatchObject({ folioId: def.folioId, department: 'CANCEL_FEE', gross: 4_500_000n });
    expect((await mg.post(`/api/events/${ev}/attrition/review`).expect(200)).body.message).toMatch(/Chưa có mốc nào đến hạn/);
    // điều khoản bị khoá sau mốc soát đầu tiên (cả ở API và trigger)
    expect((await sa.put(`/api/events/${ev}/attrition`).send({ allowableBp: 3000 }).expect(409)).body.code).toBe('ATTRITION_LOCKED');
    await expect(ctx.prisma.eventAttritionTerms.update({ where: { eventId: ev }, data: { allowableBp: 3000 } })).rejects.toThrow(/ATTRITION_LOCKED/);
    await expect(ctx.prisma.eventAttritionReview.updateMany({ where: { eventId: ev }, data: { roomCharged: 0n } })).rejects.toThrow(/APPEND_ONLY/);

    // mốc T-14: đoàn huỷ bớt không đổi số đã đặt → hụt vẫn 3, đã ghi đủ → không ghi thêm; mốc T-7 trùng hạn nhả khối phòng
    await ctx.prisma.property.update({ where: { id: G }, data: { businessDate: new Date(`${addDays(start, -7)}T00:00:00Z`) } });
    try {
      const r2 = (await mg.post(`/api/events/${ev}/attrition/review`).expect(200)).body;
      expect(r2).toMatchObject({ reviewed: 2, charged: '0' });
      v = (await fo.get(`/api/events/${ev}/attrition`).expect(200)).body;
      expect(v.reviews.map((x: { milestone: string; roomCharged: string; releasesBlock: boolean }) => [x.milestone, x.roomCharged, x.releasesBlock])).toEqual([['T30', '4500000', false], ['T14', '0', false], ['T7', '0', true]]);
      expect(v.charged.room).toBe('4500000');
    } finally {
      await ctx.prisma.property.update({ where: { id: G }, data: { businessDate: new Date(`${bd}T00:00:00Z`) } });
    }
    const audit = await ctx.prisma.auditLog.count({ where: { action: 'event.attrition_review', entityId: ev } });
    expect(audit).toBe(3);
  });

  it('P154: đồ khách kê từng món + ảnh trước giặt + hạn trả, giao ghi folio; khách sỉ ký nhận + khiếu nại; đồ vải nội bộ thành luồng riêng; không trộn mẻ', async () => {
    const fo = await as('h40.fog');
    const hk = await as('h40.hkg');
    const mg = await as('h40.mgg');
    const ac = await as('h40.ac');
    const hkl = await as('h40.hkl');
    const room = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: G, isActive: true }, orderBy: { number: 'desc' } });
    const w = window(2);
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: G, guest: { fullName: 'Khách giặt H40' }, checkIn: w.checkIn, checkOut: w.checkOut, channel: 'DIRECT', rooms: [{ roomId: room.id, ratePerNight: '1000000' }] }).expect(201)).body;
    const items = [{ description: 'Áo sơ mi trắng', service: 'WASH', unitPrice: '50000', conditionCode: 'GOOD' }, { description: 'Quần âu xám', service: 'DRY_CLEAN', unitPrice: '120000', conditionCode: 'STAIN', conditionNote: 'Vết cà phê ở gối' }];
    expect((await fo.post(`/api/properties/${G}/laundry/valet-orders`).send({ reservationId: res.id, items }).expect(409)).body.code).toBe('VALET_NOT_IN_HOUSE');
    await ctx.prisma.reservation.update({ where: { id: res.id }, data: { status: 'CHECKED_IN' } });
    await fo.post(`/api/properties/${G}/laundry/valet-orders`).send({ reservationId: res.id, items: [{ ...items[1], conditionNote: undefined }] }).expect(400);
    const inHouse = (await fo.get(`/api/properties/${G}/laundry/in-house`).expect(200)).body;
    expect(inHouse.some((x: { id: string }) => x.id === res.id)).toBe(true);
    const o = (await fo.post(`/api/properties/${G}/laundry/valet-orders`).send({ reservationId: res.id, express: true, items }).expect(201)).body;
    expect(o).toMatchObject({ stream: 'GUEST_VALET_ITEMIZED', status: 'RECEIVED', roomNumber: room.number, express: true });
    expect(o.items.map((i: { tag: string }) => i.tag)).toEqual([`${o.orderNo}-01`, `${o.orderNo}-02`]);
    expect(Math.abs(new Date(o.dueAt).getTime() - Date.now() - 4 * 3600_000)).toBeLessThan(120_000);

    // món có vết phải có ảnh trước khi giặt
    expect((await hk.post(`/api/laundry/orders/${o.id}/process`).send({}).expect(409)).body.code).toBe('VALET_PHOTO_REQUIRED');
    await fo.post(`/api/laundry/orders/${o.id}/items/${o.items[1].id}/photo`).attach('file', png(40, 30), 'vet.png').expect(201);
    // mẻ giặt đang dùng cho khách sỉ: không trộn đồ khách
    const mk = (no: string, stream: string | null) => ctx.prisma.productionBatch.create({ data: { batchNo: no, propertyId: G, plant: 'LAUNDRY', product: 'Giặt', runDate: new Date(`${todayVN()}T00:00:00Z`), unit: 'kg', outputQty: 10, yieldBp: 10000, targetYieldBp: 9500, belowTarget: false, laundryStream: stream, createdBy: 'test' } });
    const bB2b = await mk('H40-B2B', 'EXTERNAL_B2B_CLIENT');
    const bFree = await mk('H40-FREE', null);
    expect((await hk.post(`/api/laundry/orders/${o.id}/process`).send({ batchId: bB2b.id }).expect(409)).body.code).toBe('LAUNDRY_STREAM_MIXED');
    await hk.post(`/api/laundry/orders/${o.id}/process`).send({ batchId: bFree.id }).expect(200);
    expect((await ctx.prisma.productionBatch.findUniqueOrThrow({ where: { id: bFree.id } })).laundryStream).toBe('GUEST_VALET_ITEMIZED');
    // đồ đã vào giặt: không thay ảnh
    expect((await fo.post(`/api/laundry/orders/${o.id}/items/${o.items[1].id}/photo`).attach('file', png(40, 30, 3), 'vet2.png').expect(409)).body.code).toBe('LAUNDRY_LOCKED');
    await fo.post(`/api/laundry/orders/${o.id}/ready`).expect(403); // lễ tân không thao tác xưởng
    await hk.post(`/api/laundry/orders/${o.id}/ready`).expect(200);
    const d = (await fo.post(`/api/laundry/orders/${o.id}/deliver`).send({}).expect(200)).body;
    expect(d).toMatchObject({ status: 'DELIVERED', posted: '255000' }); // (50.000 + 120.000) × 1,5
    const lines = await ctx.prisma.folioLine.findMany({ where: { sourceKey: { startsWith: 'LDRY:' }, folio: { reservationId: res.id } } });
    expect(lines.map((l) => [l.department, l.gross]).sort()).toEqual([['LAUNDRY', 180_000n], ['LAUNDRY', 75_000n]]);
    await expect(ctx.prisma.laundryOrder.update({ where: { id: o.id }, data: { note: 'sửa' } })).rejects.toThrow(/LAUNDRY_LOCKED/);
    await expect(ctx.prisma.laundryOrder.delete({ where: { id: o.id } })).rejects.toThrow(/LAUNDRY_LOCKED/);
    // ảnh trước giặt là tệp niêm phong: xem qua phiếu, không qua kho ảnh
    const ph = await fo.get(`/api/laundry/orders/${o.id}/files/${(await ctx.prisma.laundryOrderItem.findUniqueOrThrow({ where: { id: o.items[1].id } })).photoMediaId}`).buffer(true).expect(200);
    expect(ph.headers['content-type']).toMatch(/image\/png/);

    // quá hạn trả: quét đánh dấu trễ
    const o2 = (await fo.post(`/api/properties/${G}/laundry/valet-orders`).send({ reservationId: res.id, items: [items[0]] }).expect(201)).body;
    await ctx.prisma.laundryOrder.update({ where: { id: o2.id }, data: { dueAt: new Date(Date.now() - 600_000) } });
    await ctx.app.get(LaundryOrdersService).scanSla();
    expect((await ctx.prisma.laundryOrder.findUniqueOrThrow({ where: { id: o2.id } })).slaBreachedAt).not.toBeNull();
    const list = (await fo.get(`/api/properties/${G}/laundry/orders?stream=GUEST_VALET_ITEMIZED&status=OPEN`).expect(200)).body;
    expect(list.summary.valetLate).toBeGreaterThanOrEqual(1);
    await fo.post(`/api/laundry/orders/${o2.id}/cancel`).send({ reason: 'Khách đổi ý' }).expect(200);

    // khách sỉ: nhận, giặt, giao phải ký; hỏng / thiếu tự mở khiếu nại
    await fo.post(`/api/properties/${G}/laundry/clients`).send({ code: 'SPA_X', name: 'Spa X' }).expect(403);
    const cl = (await hk.post(`/api/properties/${G}/laundry/clients`).send({ code: 'SPA_X', name: 'Spa X', taxCode: '0312345640', claimDays: 3 }).expect(201)).body;
    const b = (await hk.post(`/api/properties/${G}/laundry/b2b-orders`).send({ clientId: cl.id, items: [{ description: 'Khăn tắm', quantity: 100, unitPrice: '8000' }, { description: 'Áo choàng', quantity: 10, unitPrice: '25000' }] }).expect(201)).body;
    expect(b.stream).toBe('EXTERNAL_B2B_CLIENT');
    await hk.post(`/api/laundry/orders/${b.id}/process`).send({ batchId: bB2b.id }).expect(200);
    await hk.post(`/api/laundry/orders/${b.id}/ready`).expect(200);
    const dl = [{ itemId: b.items[0].id, deliveredQty: 95, damagedQty: 3 }, { itemId: b.items[1].id, deliveredQty: 10, damagedQty: 0 }];
    expect((await hk.post(`/api/laundry/orders/${b.id}/deliver`).send({ lines: dl, signoffName: 'Chị Mai' }).expect(400)).body.code).toBe('B2B_SIGNOFF_REQUIRED');
    await hk.post(`/api/laundry/orders/${b.id}/deliver`).send({ lines: [{ ...dl[0], deliveredQty: 99 }, dl[1]], signoffName: 'Chị Mai', signaturePng: `data:image/png;base64,${png(80, 30).toString('base64')}` }).expect(400);
    const bd2 = (await hk.post(`/api/laundry/orders/${b.id}/deliver`).send({ lines: dl, signoffName: 'Chị Mai', signaturePng: `data:image/png;base64,${png(80, 30).toString('base64')}` }).expect(200)).body;
    expect(bd2).toMatchObject({ status: 'DELIVERED', signoffName: 'Chị Mai' });
    expect(bd2.manifestSha256).toMatch(/^[0-9a-f]{64}$/);
    const auto = await ctx.prisma.laundryClaim.findMany({ where: { orderId: b.id } });
    expect(auto.map((c) => [c.kind, c.quantity, c.source])).toEqual([['DAMAGE', 5, 'AUTO']]);
    const man = (await hk.post(`/api/laundry/orders/${b.id}/claims`).send({ itemId: b.items[1].id, kind: 'STAIN', quantity: 1, description: 'Áo choàng còn vết ố', amountClaimed: '25000' }).expect(201)).body;
    await hk.post(`/api/laundry/claims/${man.id}/decide`).send({ decision: 'ACCEPTED', amountAccepted: '25000', note: 'Đồng ý bồi thường' }).expect(403);
    await mg.post(`/api/laundry/claims/${man.id}/decide`).send({ decision: 'ACCEPTED', note: 'Thiếu số tiền' }).expect(400);
    await mg.post(`/api/laundry/claims/${man.id}/decide`).send({ decision: 'ACCEPTED', amountAccepted: '20000', note: 'Đồng ý bồi thường 80%' }).expect(200);
    await ac.post(`/api/laundry/claims/${man.id}/settle`).send({ settlementRef: 'GT-0001' }).expect(200);
    await expect(ctx.prisma.laundryClaim.update({ where: { id: man.id }, data: { amountAccepted: 1n } })).rejects.toThrow(/LAUNDRY_LOCKED/);
    await mg.post(`/api/laundry/claims/${auto[0].id}/decide`).send({ decision: 'REJECTED', note: 'Khăn đã sờn từ trước' }).expect(200);
    // quá hạn khiếu nại
    await raw(`UPDATE laundry_orders SET delivered_at = now() - interval '5 days' WHERE id = '${b.id}'`);
    expect((await hk.post(`/api/laundry/orders/${b.id}/claims`).send({ kind: 'LOSS', quantity: 1, description: 'Thiếu một khăn' }).expect(409)).body.code).toBe('LAUNDRY_CLAIM_LATE');
    const st = (await ac.get(`/api/properties/${G}/laundry/clients/${cl.id}/statement?month=${todayVN().slice(0, 7)}`).expect(200)).body;
    expect(st.orders.length).toBe(1);

    // đồ vải nội bộ: cơ sở L gửi giặt ở xưởng G → phiếu luồng nội bộ ở G, nhận về thì giao xong
    const li = await ctx.prisma.linenItem.create({ data: { code: 'H40-TOWEL', name: 'Khăn H40' } });
    const m = (await hkl.post(`/api/properties/${L}/linen-manifests`).send({ counterpart: 'Xưởng Garden', counterpartPropertyId: G, lines: [{ itemId: li.id, sentQty: 40 }] }).expect(201)).body;
    await hk.post(`/api/linen-manifests/${m.id}/plant-intake`).expect(201);
    const chain = await ctx.prisma.laundryOrder.findUniqueOrThrow({ where: { linenManifestId: m.id }, include: { items: true } });
    expect(chain).toMatchObject({ stream: 'CHAIN_INTERNAL_LINEN', plantPropertyId: G, sourcePropertyId: L, status: 'RECEIVED' });
    expect((await hk.post(`/api/laundry/orders/${chain.id}/process`).send({ batchId: bB2b.id }).expect(409)).body.code).toBe('LAUNDRY_STREAM_MIXED');
    await hk.post(`/api/laundry/orders/${chain.id}/deliver`).send({}).expect(400);
    await hkl.post(`/api/linen-manifests/${m.id}/receive`).send({ lines: [{ itemId: li.id, receivedCleanQty: 38, damagedQty: 2 }] }).expect(201);
    const done = await ctx.prisma.laundryOrder.findUniqueOrThrow({ where: { id: chain.id }, include: { items: true } });
    expect(done.status).toBe('DELIVERED');
    expect(done.items.map((i) => [i.deliveredQty, i.damagedQty])).toEqual([[38, 2]]);
  });

  it('P155: hợp đồng giá mới chờ hợp đồng điện tử ký đủ; ký số kiểm số chữ ký và bản ký tiếp; hạn mức chỉ tăng theo hợp đồng tín dụng đã ký; hết hạn thì ngừng', async () => {
    const sa = await as('h40.sag');
    const mg = await as('h40.mgg');
    const ac = await as('h40.ac');
    const today = todayVN();
    const gdn = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: G, code: 'GDN' } })).id;
    const agent = (await sa.post('/api/sales/agents').send({ code: 'TA-H40', name: 'Đại lý H40', kind: 'TA' }).expect(201)).body;
    const other = (await sa.post('/api/sales/agents').send({ code: 'TA-H40B', name: 'Đại lý H40 B', kind: 'TA' }).expect(201)).body;
    const sc = (await sa.post(`/api/properties/${G}/contracts`).send({ agentId: agent.id, rateType: 'NET', validFrom: today, validTo: addDays(today, 200), cutoffDays: 7, rates: [{ roomTypeId: gdn, rate: '1100000' }] }).expect(201)).body;
    expect(sc.isActive).toBe(false);
    expect(sc.econtractRequiredAt).toBeTruthy();
    expect((await sa.patch(`/api/contracts/${sc.id}`).send({ isActive: true }).expect(409)).body.code).toBe('ECONTRACT_NOT_SIGNED');
    // quỹ phòng của hợp đồng chờ ký: lời từ chối nói đúng lý do (không gọi là "đã ngừng"), trang quỹ phòng biết đang chờ hợp đồng điện tử
    const allot = () => sa.put(`/api/contracts/${sc.id}/allotments`).send({ roomTypeId: gdn, from: today, to: today, rooms: 1 });
    const waiting = async () => (await sa.get(`/api/contracts/${sc.id}/allotment-settlements`).expect(200)).body.contract.awaitingEcontract;
    expect((await allot().expect(409)).body.message).toBe('Hợp đồng chưa hiệu lực: chờ hợp đồng điện tử ký đủ');
    expect(await waiting()).toBe(true);
    // chưa ký mà đã quá hạn hợp đồng: không còn là "chờ ký"
    await raw(`UPDATE sales_contracts SET valid_from = '${addDays(today, -30)}', valid_to = '${addDays(today, -1)}' WHERE id = '${sc.id}'`);
    expect(await waiting()).toBe(false);
    await raw(`UPDATE sales_contracts SET valid_from = '${today}', valid_to = '${addDays(today, 200)}' WHERE id = '${sc.id}'`);

    const body = { kind: 'AGENCY_RATE', agentId: agent.id, salesContractId: sc.id, title: 'Hợp đồng giá đại lý H40 2027', effectiveFrom: today, effectiveTo: addDays(today, 365), caProvider: 'VNPT_CA' };
    await sa.post(`/api/properties/${G}/econtracts`).send({ ...body, agentId: other.id }).expect(400);
    await ac.post(`/api/properties/${G}/econtracts`).send(body).expect(403);
    const ec = (await sa.post(`/api/properties/${G}/econtracts`).send(body).expect(201)).body;
    expect(ec).toMatchObject({ state: 'DRAFT', kind: 'AGENCY_RATE' });
    expect(ec.contractNo).toMatch(/^HD\d{4}-\d{4}$/);
    await sa.post(`/api/properties/${G}/econtracts`).send(body).expect(409); // đã có hợp đồng điện tử đang ký cho hợp đồng giá này
    const draft = pdfDraft('H40-A');
    await sa.post(`/api/econtracts/${ec.id}/draft`).attach('file', Buffer.from('not a pdf at all'), 'x.pdf').expect(400);
    await sa.post(`/api/econtracts/${ec.id}/draft`).attach('file', draft, 'draft.pdf').expect(201);
    await sa.post(`/api/econtracts/${ec.id}/counterparty-signed`).attach('file', draft, 'cp.pdf').expect(409); // chưa gửi
    await sa.post(`/api/econtracts/${ec.id}/send`).expect(200);
    expect((await sa.post(`/api/econtracts/${ec.id}/counterparty-signed`).attach('file', draft, 'cp.pdf').expect(409)).body.code).toBe('ECONTRACT_NOT_SIGNED');
    const alien = Buffer.concat([pdfDraft('KHAC'), Buffer.from(sigDict("20270110090000+07'00'"))]);
    expect((await sa.post(`/api/econtracts/${ec.id}/counterparty-signed`).attach('file', alien, 'cp.pdf').expect(409)).body.code).toBe('ECONTRACT_NOT_INCREMENTAL');
    const cp = Buffer.concat([draft, Buffer.from(sigDict("20270110090000+07'00'"))]);
    const c1 = (await sa.post(`/api/econtracts/${ec.id}/counterparty-signed`).field('signerName', 'Ông Đại Lý').attach('file', cp, 'cp.pdf').expect(200)).body;
    expect(c1).toMatchObject({ state: 'PENDING_INTERNAL_CA_SIGN', counterpartySignatures: 1, counterpartySignerName: 'Ông Đại Lý', counterpartySignedAt: '2027-01-10T02:00:00.000Z' });
    // ký phía công ty: cần quyền ký, đủ chữ ký, ký tiếp đúng bản đối tác
    const full = Buffer.concat([cp, Buffer.from(sigDict("20270111080000+07'00'"))]);
    await sa.post(`/api/econtracts/${ec.id}/internal-signed`).attach('file', full, 'full.pdf').expect(403);
    expect((await mg.post(`/api/econtracts/${ec.id}/internal-signed`).attach('file', cp, 'full.pdf').expect(409)).body.code).toBe('ECONTRACT_NOT_SIGNED');
    const forged = Buffer.concat([Buffer.from(cp.toString('latin1').replace('H40-A', 'H40-B'), 'latin1'), Buffer.from(sigDict("20270111080000+07'00'"))]);
    expect((await mg.post(`/api/econtracts/${ec.id}/internal-signed`).attach('file', forged, 'full.pdf').expect(409)).body.code).toBe('ECONTRACT_NOT_INCREMENTAL');
    const fs1 = (await mg.post(`/api/econtracts/${ec.id}/internal-signed`).field('signerName', 'Giám đốc').field('caProvider', 'VIETTEL_CA').attach('file', full, 'full.pdf').expect(200)).body;
    expect(fs1).toMatchObject({ state: 'FULLY_SIGNED', internalSignatures: 2, caProvider: 'VIETTEL_CA', inForce: true });
    expect(fs1.effects.join(' ')).toMatch(/có hiệu lực/);
    expect((await ctx.prisma.salesContract.findUniqueOrThrow({ where: { id: sc.id } })).isActive).toBe(true);
    expect(await waiting()).toBe(false);
    // đã ký đủ mà đang tắt, không có ngày ngừng (job nhả quỹ tự tắt hợp đồng hết hạn để lại trạng thái này): cũng không phải "chờ ký"
    await raw(`UPDATE sales_contracts SET is_active = false WHERE id = '${sc.id}'`);
    expect(await waiting()).toBe(false);
    expect((await allot().expect(409)).body.message).toBe('Hợp đồng đã ngừng');
    await raw(`UPDATE sales_contracts SET is_active = true WHERE id = '${sc.id}'`);
    // tải tệp đã ký: đúng byte, có ghi nhật ký
    const f = await ac.get(`/api/econtracts/${ec.id}/files/internal`).buffer(true).parse((res, cb) => { const ch: Buffer[] = []; res.on('data', (c: Buffer) => ch.push(c)); res.on('end', () => cb(null, Buffer.concat(ch))); }).expect(200);
    expect(Buffer.compare(f.body as Buffer, full)).toBe(0);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'econtract.file_view', entityId: ec.id } })).toBe(1);
    // trigger: không sửa tệp đã ký, không lùi trạng thái, không xoá
    await expect(ctx.prisma.eContract.update({ where: { id: ec.id }, data: { internalSha256: 'f'.repeat(64) } })).rejects.toThrow(/ECONTRACT_LOCKED/);
    await expect(ctx.prisma.eContract.update({ where: { id: ec.id }, data: { state: 'DRAFT' } })).rejects.toThrow(/ECONTRACT_LOCKED/);
    await expect(ctx.prisma.eContract.update({ where: { id: ec.id }, data: { creditLimit: 1n } })).rejects.toThrow(/ECONTRACT_LOCKED|e_contracts_/);
    await expect(ctx.prisma.eContract.delete({ where: { id: ec.id } })).rejects.toThrow(/ECONTRACT_LOCKED/);

    // hạn mức công nợ
    const co = (await ac.post('/api/ar/companies').send({ code: 'CTY-H40', name: 'Công ty H40', taxCode: '0312345640', paymentTermDays: 15, creditLimit: '6000000' }).expect(201)).body;
    await ac.patch(`/api/ar/accounts/${co.id}`).send({ creditLimit: '5000000' }).expect(200); // giảm luôn được
    expect((await ac.patch(`/api/ar/accounts/${co.id}`).send({ creditLimit: '10000000' }).expect(409)).body.code).toBe('ECONTRACT_CREDIT_UNSIGNED');
    expect((await ac.patch(`/api/ar/accounts/${co.id}`).send({ creditLimit: null }).expect(409)).body.code).toBe('ECONTRACT_UNLIMITED_CREDIT');
    await sa.post(`/api/properties/${G}/econtracts`).send({ kind: 'CORPORATE_CREDIT', agentId: co.id, title: 'Hợp đồng tín dụng H40', effectiveFrom: today, effectiveTo: addDays(today, 90) }).expect(400); // thiếu hạn mức
    const cr = (await sa.post(`/api/properties/${G}/econtracts`).send({ kind: 'CORPORATE_CREDIT', agentId: co.id, title: 'Hợp đồng tín dụng H40', creditLimit: '20000000', paymentTermDays: 30, effectiveFrom: today, effectiveTo: addDays(today, 90) }).expect(201)).body;
    await sa.post(`/api/econtracts/${cr.id}/send`).expect(200);
    const crCp = Buffer.concat([pdfDraft('CR'), Buffer.from(sigDict('20270112090000Z'))]);
    await sa.post(`/api/econtracts/${cr.id}/counterparty-signed`).attach('file', crCp, 'cp.pdf').expect(200);
    const crFull = Buffer.concat([crCp, Buffer.from(sigDict('20270112100000Z'))]);
    const fs2 = (await mg.post(`/api/econtracts/${cr.id}/internal-signed`).attach('file', crFull, 'full.pdf').expect(200)).body;
    expect(fs2.effects.join(' ')).toMatch(/Hạn mức công nợ của Công ty H40 thành 20\.000\.000/);
    expect(await ctx.prisma.salesAgent.findUniqueOrThrow({ where: { id: co.id } })).toMatchObject({ creditLimit: 20_000_000n, paymentTermDays: 30 });
    expect((await ac.patch(`/api/ar/accounts/${co.id}`).send({ creditLimit: '25000000' }).expect(409)).body.code).toBe('ECONTRACT_CREDIT_ABOVE');
    await ac.patch(`/api/ar/accounts/${co.id}`).send({ creditLimit: '15000000' }).expect(200);
    await ac.patch(`/api/ar/accounts/${co.id}`).send({ creditLimit: '20000000' }).expect(200);

    // huỷ khi chưa ký đủ
    const dr = (await sa.post(`/api/properties/${G}/econtracts`).send({ kind: 'AGENCY_RATE', agentId: other.id, title: 'Hợp đồng nháp H40', effectiveFrom: today, effectiveTo: addDays(today, 30) }).expect(201)).body;
    await sa.post(`/api/econtracts/${dr.id}/void`).send({ reason: 'Đối tác không ký nữa' }).expect(403);
    await mg.post(`/api/econtracts/${dr.id}/void`).send({ reason: 'ngắn' }).expect(400);
    expect((await mg.post(`/api/econtracts/${dr.id}/void`).send({ reason: 'Đối tác không ký nữa' }).expect(200)).body.state).toBe('VOID');
    await mg.post(`/api/econtracts/${ec.id}/void`).send({ reason: 'Thử huỷ hợp đồng đã ký' }).expect(409);

    // hết hạn: ngừng hợp đồng giá, hạ hạn mức về 0
    await raw(`UPDATE e_contracts SET effective_from = '${addDays(today, -40)}', effective_to = '${addDays(today, -1)}' WHERE id IN ('${ec.id}', '${cr.id}')`);
    const scan = (await mg.post('/api/econtracts/run-scan').expect(200)).body;
    expect(scan.expired).toBe(2);
    expect((await ctx.prisma.eContract.findUniqueOrThrow({ where: { id: ec.id } })).state).toBe('EXPIRED');
    expect((await ctx.prisma.salesContract.findUniqueOrThrow({ where: { id: sc.id } })).isActive).toBe(false);
    // từng có hiệu lực rồi ngừng theo hợp đồng điện tử hết hạn (có ngày ngừng): là "đã ngừng"
    expect(await waiting()).toBe(false);
    expect((await allot().expect(409)).body.message).toBe('Hợp đồng đã ngừng');
    expect((await ctx.prisma.salesAgent.findUniqueOrThrow({ where: { id: co.id } })).creditLimit).toBe(0n);
    await expect(ctx.prisma.eContract.update({ where: { id: ec.id }, data: { state: 'FULLY_SIGNED' } })).rejects.toThrow(/ECONTRACT_LOCKED/);
    const list = (await ac.get(`/api/econtracts?propertyId=${G}`).expect(200)).body;
    expect(list.summary).toMatchObject({ expired: 2 });
    expect(list.pendingSalesContracts.some((x: { id: string }) => x.id === sc.id)).toBe(true);
  });

  it('P156: DSO, DIO, DPO, CCC từ sổ cái theo pháp nhân, cảnh báo điểm nghẽn', async () => {
    const ac = await as('h40.ac');
    const fo = await as('h40.fog');
    await fo.get('/api/finance/working-capital').expect(403);
    const t = todayVN();
    const pm = (() => { const y = +t.slice(0, 4); const mo = +t.slice(5, 7); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; })();
    const before = (await ac.get('/api/finance/working-capital?months=6').expect(200)).body;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const entOf = (v: { entities: { propertyIds: string[]; months: any[] }[] }) => v.entities.find((e) => e.propertyIds.includes(G))!;
    expect(entOf(before).months.find((m) => m.month === pm)!.revenue).toBe('0');
    const ledger = ctx.app.get(LedgerService);
    const post = (day: string, ref: string, lines: { account: string; debit?: bigint; credit?: bigint }[]) => ctx.prisma.$transaction((tx) => ledger.postTx(tx, { voucherType: 'TH', postingDate: `${pm}-${day}`, propertyId: G, description: `Thử vốn lưu động ${ref}`, source: 'MANUAL', sourceRef: `H40:${ref}`, actor: 'test', lines: lines.map((l) => ({ ...l, propertyId: G })) }));
    await post('01', 'sale', [{ account: '131', debit: 33_000_000n }, { account: '5113', credit: 30_000_000n }, { account: '33311', credit: 3_000_000n }]);
    await post('02', 'buy', [{ account: '152', debit: 20_000_000n }, { account: '331', credit: 20_000_000n }]);
    await post('10', 'use', [{ account: '632', debit: 10_000_000n }, { account: '152', credit: 10_000_000n }]);
    await post('20', 'collect', [{ account: '1121', debit: 11_000_000n }, { account: '131', credit: 11_000_000n }]);
    await post('25', 'pay', [{ account: '331', debit: 5_000_000n }, { account: '1121', credit: 5_000_000n }]);
    const v = (await ac.get('/api/finance/working-capital?months=6').expect(200)).body;
    const m = entOf(v).months.find((x: { month: string }) => x.month === pm)!;
    const D = daysInMonth(pm);
    const r1 = (b: number, f: number) => Math.round(Math.floor((b * D * 100) / f) / 10) / 10;
    expect(m).toMatchObject({ revenue: '33000000', cogs: '10000000', purchases: '20000000', arClose: '22000000', invClose: '10000000', apClose: '15000000' });
    expect(m.dso).toBe(r1(11_000_000, 33_000_000));
    expect(m.dio).toBe(r1(5_000_000, 10_000_000));
    expect(m.dpo).toBe(r1(7_500_000, 20_000_000));
    expect(m.ccc).toBeCloseTo(m.dso + m.dio - m.dpo, 5);
    expect(m.flags.some((f: { metric: string; level: string }) => f.metric === 'DPO' && f.level === 'WARN')).toBe(true); // DPO ~11 ngày < 15
  });
});
