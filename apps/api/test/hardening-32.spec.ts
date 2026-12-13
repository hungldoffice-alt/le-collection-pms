import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { AutomationService } from '../src/automation/automation.service';
import { client, login, makeApp } from './helpers';

const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'lcpms-media-h32-'));
process.env.MEDIA_DIR = MEDIA;
const L = 'LE_LODGE';
const G = 'LE_GARDEN';
const B = 'LE_BOUTIQUE';
const PW = 'MatKhau@123';
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => Promise<boolean>, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(100);
  }
  return false;
}

function png(seed = 1) {
  const p = new PNG({ width: 4, height: 4 });
  for (let i = 0; i < 16; i++) p.data.set([(i * 7 + seed * 37) % 256, 90, 30, 255], i * 4);
  return PNG.sync.write(p);
}

/** Gia cố đợt 32 (Phase 121–124): điểm công buồng phòng + chia việc cân bằng, mua hàng không hoá đơn 02/TNDN, phát hiện ở chui, quy tắc tự động */
describe('Gia cố đợt 32', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const freeRooms = async (p: string, ci: string, co: string, n: number) =>
    ctx.prisma.room.findMany({ where: { propertyId: p, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: toDbDate(ci), lt: toDbDate(co) } } } }, orderBy: { number: 'asc' }, take: n });

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h32.mgb', 'MANAGER', B);
    await u('h32.fob', 'FRONT_OFFICE', B);
    await u('h32.hk1', 'HOUSEKEEPING', B);
    await u('h32.hk2', 'HOUSEKEEPING', B);
    await u('h32.stl', 'STOREKEEPER', L);
    await u('h32.fol', 'FRONT_OFFICE', L);
    await u('h32.mgl', 'MANAGER', L);
    await u('h32.ac', 'ACCOUNTANT', null);
    await u('h32.mgg', 'MANAGER', G);
    await u('h32.mgg2', 'MANAGER', G);
    await u('h32.hkg', 'HOUSEKEEPING', G);
    await u('h32.fog', 'FRONT_OFFICE', G);
  });
  afterAll(async () => {
    fs.rmSync(MEDIA, { recursive: true, force: true });
    await ctx.app.close();
  });

  it('P121: điểm công theo loại việc, chia phòng cân bằng cho người trong ca (±10%), khách xin nhận sớm được dọn trước, tổng vệ sinh', async () => {
    const mg = await as('h32.mgb');
    const fo = await as('h32.fob');
    const hk = await as('h32.hk1');
    const bd = await bdOf(B);

    // điểm công mặc định; chỉ quản lý đổi được
    const w0 = (await hk.get(`/api/properties/${B}/housekeeping/credits`).expect(200)).body as { taskType: string; credits: number }[];
    expect(Object.fromEntries(w0.map((w) => [w.taskType, w.credits]))).toEqual({ CHECKOUT_DIRTY: 100, STAY_OVER: 50, DEEP_CLEAN: 200, VILLA_TURNOVER: 150 });
    await hk.put(`/api/properties/${B}/housekeeping/credits`).send({ items: [{ taskType: 'STAY_OVER', credits: 60 }] }).expect(403);
    await mg.put(`/api/properties/${B}/housekeeping/credits`).send({ items: [{ taskType: 'STAY_OVER', credits: 5 }] }).expect(400);
    await mg.put(`/api/properties/${B}/housekeeping/credits`).send({ items: [{ taskType: 'STAY_OVER', credits: 60 }, { taskType: 'STAY_OVER', credits: 70 }] }).expect(400);
    const w1 = (await mg.put(`/api/properties/${B}/housekeeping/credits`).send({ items: [{ taskType: 'STAY_OVER', credits: 60 }] }).expect(200)).body as { taskType: string; credits: number }[];
    expect(w1.find((w) => w.taskType === 'STAY_OVER')?.credits).toBe(60);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'hk.credit_weights', propertyId: B } })).toBe(1);

    // dựng hiện trạng: mọi phòng sạch, 4 phòng bẩn (2 phòng có khách đến hôm nay), 1 phòng cần tổng vệ sinh
    await ctx.prisma.room.updateMany({ where: { propertyId: B }, data: { hkStatus: 'CLEAN', deepCleanDueAt: null, turnoverAt: null } });
    const rooms = (await freeRooms(B, bd, addDays(bd, 1), 20)).filter((r) => r.kind === 'STANDARD').slice(0, 5);
    expect(rooms).toHaveLength(5);
    await ctx.prisma.room.updateMany({ where: { id: { in: rooms.slice(0, 4).map((r) => r.id) } }, data: { hkStatus: 'DIRTY' } });
    const book = async (i: number, name: string) =>
      (await fo.post('/api/reservations').send({ propertyId: B, guest: { fullName: name }, checkIn: bd, checkOut: addDays(bd, 1), channel: 'DIRECT', rooms: [{ roomId: rooms[i].id, ratePerNight: '1500000' }] }).expect(201)).body as { id: string };
    const resA = await book(0, 'Khách đến chiều');
    const resB = await book(1, 'Khách xin nhận sớm');
    await fo.patch(`/api/reservations/${resA.id}`).send({ eta: '14:00' }).expect(200);
    await fo.patch(`/api/reservations/${resB.id}`).send({ eta: '18:00', earlyCheckIn: true }).expect(200);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: resB.id } })).earlyCheckIn).toBe(true);

    // tổng vệ sinh: buồng phòng không có quyền phân công; phòng sạch được yêu cầu thì chuyển bẩn
    await hk.post(`/api/rooms/${rooms[4].id}/deep-clean`).send({ due: true }).expect(403);
    const dc = (await mg.post(`/api/rooms/${rooms[4].id}/deep-clean`).send({ due: true }).expect(201)).body;
    expect(dc).toMatchObject({ number: rooms[4].number, deepCleanDue: true });
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: rooms[4].id } })).hkStatus).toBe('DIRTY');

    const board = (await mg.get(`/api/properties/${B}/housekeeping`).expect(200)).body as { rooms: { id: string; number: string; taskType: string | null; credits: number; priority: number; arrival: { earlyCheckIn: boolean; eta: string | null } | null; deepCleanDue: boolean }[] };
    const byId = (id: string) => board.rooms.find((r) => r.id === id)!;
    expect(byId(rooms[4].id)).toMatchObject({ taskType: 'DEEP_CLEAN', credits: 200, deepCleanDue: true });
    expect(byId(rooms[2].id)).toMatchObject({ taskType: 'CHECKOUT_DIRTY', credits: 100 });
    expect(byId(rooms[1].id)).toMatchObject({ priority: 1, arrival: { earlyCheckIn: true, eta: '18:00' } });
    // cùng nhóm "khách đến hôm nay chưa sạch": khách xin nhận sớm lên trước dù giờ đến muộn hơn
    const idx = (id: string) => board.rooms.findIndex((r) => r.id === id);
    expect(idx(rooms[1].id)).toBeLessThan(idx(rooms[0].id));
    expect(board.rooms.filter((r) => r.taskType)).toHaveLength(5);

    // chia cân bằng: 4 × 100 + 200 = 600 điểm cho 2 người trong ca (chưa có lịch phân ca: lấy mọi nhân viên buồng phòng)
    const prev = (await hk.post(`/api/properties/${B}/housekeeping/auto-assign`).send({ apply: false }).expect(201)).body;
    expect(prev).toMatchObject({ applied: false, rosterMissing: true, corridorPct: 10, mean: 300, withinCorridor: true });
    expect(prev.attendants.map((a: { credits: number }) => a.credits).sort()).toEqual([300, 300]);
    expect(prev.attendants.flatMap((a: { rooms: { id: string }[] }) => a.rooms.map((r) => r.id)).sort()).toEqual(rooms.map((r) => r.id).sort());
    expect(await ctx.prisma.hkAssignment.count({ where: { propertyId: B } })).toBe(0); // xem trước không ghi
    await hk.post(`/api/properties/${B}/housekeeping/auto-assign`).send({ apply: true }).expect(403);
    const app = (await mg.post(`/api/properties/${B}/housekeeping/auto-assign`).send({ apply: true }).expect(201)).body;
    expect(app.applied).toBe(true);
    const asg = await ctx.prisma.hkAssignment.findMany({ where: { propertyId: B, businessDate: toDbDate(bd) } });
    expect(asg).toHaveLength(5);
    expect(asg.every((a) => a.autoAssigned && a.taskType && (a.credits ?? 0) > 0)).toBe(true);
    const loads = new Map<string, number>();
    for (const a of asg) loads.set(a.userId, (loads.get(a.userId) ?? 0) + (a.credits ?? 0));
    expect([...loads.values()].sort()).toEqual([300, 300]);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'hk.auto_assign', propertyId: B } })).toBe(1);

    // dọn xong phòng tổng vệ sinh: hết yêu cầu, ghi lần tổng vệ sinh gần nhất
    await mg.post(`/api/rooms/${rooms[4].id}/hk-status`).send({ status: 'CLEAN' }).expect(201);
    const r4 = await ctx.prisma.room.findUniqueOrThrow({ where: { id: rooms[4].id } });
    expect(r4.deepCleanDueAt).toBeNull();
    expect(r4.lastDeepCleanAt).not.toBeNull();
  });

  it('P122: mua hàng không hoá đơn: có ảnh nhận hàng, người bán + căn cước, chứng từ trả tiền; tiền mặt cùng người bán cùng ngày từ 5 triệu phải xác nhận không được trừ; bảng kê 02/TNDN theo pháp nhân', async () => {
    const st = await as('h32.stl');
    const fo = await as('h32.fol');
    const ac = await as('h32.ac');
    const a = ctx.http();
    const bd = await bdOf(L);
    const wh = ((await a.get('/api/warehouses').expect(200)).body as { id: string; code: string }[]).find((w) => w.code === 'LODGE-MAIN')!;
    const fish = (await a.post('/api/stock-items').send({ code: 'T-H32-FISH', name: 'Cá thu tươi', unit: 'kg', group: 'FOOD', inventoryAccount: '152' }).expect(201)).body.id as string;
    const veg = (await a.post('/api/stock-items').send({ code: 'T-H32-VEG', name: 'Rau muống', unit: 'kg', group: 'FOOD', inventoryAccount: '152' }).expect(201)).body.id as string;

    const photo = async (seed: number) => (await st.post(`/api/properties/${L}/local-purchases/photo`).attach('file', png(seed), 'nhan-hang.png').expect(201)).body.photoId as string;
    await fo.post(`/api/properties/${L}/local-purchases/photo`).attach('file', png(9), 'x.png').expect(403);
    const SELLER = '079123456789';
    const body = (photoId: string, extra: Record<string, unknown> = {}) => ({
      warehouseId: wh.id, category: 'AGRI_FISHERY_PRODUCER', sellerName: 'Nguyễn Văn Biển', sellerAddress: 'Ấp Rạch Vẹm, Gành Dầu, Phú Quốc', sellerIdNumber: SELLER,
      purchasePlace: 'Bến cá Gành Dầu', buyerName: 'Thủ kho Lodge', payMethod: 'CASH', photoId, lines: [{ itemId: fish, qty: '2', unitPrice: '1500000' }], ...extra,
    });

    // thiếu ảnh / căn cước sai / chuyển khoản thiếu mã giao dịch
    const p1 = await photo(1);
    await st.post(`/api/properties/${L}/local-purchases`).send(body('6f1d4c1e-2b7a-4c55-9e0e-1a2b3c4d5e6f')).expect(400);
    await st.post(`/api/properties/${L}/local-purchases`).send(body(p1, { sellerIdNumber: '12345' })).expect(400);
    await st.post(`/api/properties/${L}/local-purchases`).send(body(p1, { payMethod: 'BANK' })).expect(400);
    await fo.post(`/api/properties/${L}/local-purchases`).send(body(p1)).expect(403);

    // 1. tiền mặt 3 triệu: phiếu nhập kho + phiếu chi tự sinh
    const c1 = (await st.post(`/api/properties/${L}/local-purchases`).send(body(p1)).expect(201)).body;
    expect(c1).toMatchObject({ total: '3000000', deductible: true });
    expect(c1.purchaseNo).toMatch(new RegExp(`^${L}-MK\\d{6}-001$`));
    expect(c1.paymentRef).toBeTruthy();
    const lp1 = await ctx.prisma.localPurchase.findUniqueOrThrow({ where: { id: c1.id } });
    const doc1 = await ctx.prisma.stockDoc.findUniqueOrThrow({ where: { id: lp1.stockDocId } });
    expect(doc1).toMatchObject({ type: 'RECEIPT', status: 'POSTED', warehouseId: wh.id });
    expect(doc1.glEntryId).not.toBeNull();
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'local_purchase.create', entityId: c1.id } });
    expect(JSON.stringify(audit.after)).not.toContain(SELLER); // nhật ký chỉ giữ số căn cước đã che
    await st.post(`/api/properties/${L}/local-purchases`).send(body(p1)).expect(409); // một ảnh cho một phiếu

    // 2. cùng người bán cùng ngày thêm 2,5 triệu tiền mặt: tổng 5,5 triệu từ ngưỡng -> phải xác nhận không được trừ
    const p2 = await photo(2);
    const b2 = body(p2, { lines: [{ itemId: veg, qty: '50', unitPrice: '50000' }] });
    const e2 = await st.post(`/api/properties/${L}/local-purchases`).send(b2).expect(409);
    expect(e2.body.code).toBe('CASH_NOT_DEDUCTIBLE');
    expect(e2.body.message).toMatch(/được trừ khi tính thuế TNDN/);
    const c2 = (await st.post(`/api/properties/${L}/local-purchases`).send({ ...b2, acknowledgeCashNotDeductible: true }).expect(201)).body;
    expect(c2).toMatchObject({ total: '2500000', deductible: false });

    // 3. người bán khác, chuyển khoản 6 triệu: được trừ
    const p3 = await photo(3);
    const c3 = (await st.post(`/api/properties/${L}/local-purchases`).send(body(p3, { sellerName: 'Trần Thị Vườn', sellerIdNumber: '079987654321', payMethod: 'BANK', bankRef: 'FT26346123456', category: 'AGRI_FISHERY_PRODUCER', lines: [{ itemId: veg, qty: '120', unitPrice: '50000' }] })).expect(201)).body;
    expect(c3).toMatchObject({ total: '6000000', deductible: true, paymentRef: 'FT26346123456' });

    // danh sách: căn cước che, có ảnh và số phiếu kho
    const list = (await st.get(`/api/properties/${L}/local-purchases`).expect(200)).body;
    expect(list.rows).toHaveLength(3);
    const row1 = list.rows.find((r: { id: string }) => r.id === c1.id);
    expect(row1.sellerIdNumber).not.toContain(SELLER);
    expect(row1.sellerIdNumber).toMatch(/6789$/);
    expect(row1).toMatchObject({ photoId: p1, docNo: doc1.docNo, status: 'POSTED' });

    // bảng kê 02/TNDN: chỉ kế toán / quản lý; đủ căn cước, có ghi nhật ký; tiền mặt của người bán chạm ngưỡng không được trừ (cả phiếu trước)
    const month = bd.slice(0, 7);
    await st.get(`/api/local-purchases/tndn?month=${month}`).expect(403);
    const ents = (await ac.get('/api/local-purchases/entities').expect(200)).body as { org: string }[];
    expect(ents.map((e) => e.org)).toContain('default');
    const t = (await ac.get(`/api/local-purchases/tndn?month=${month}&org=default`).expect(200)).body;
    expect(t.partial).toBe(false);
    expect(t.lines).toHaveLength(3);
    expect(t.lines.map((l: { sellerIdNumber: string }) => l.sellerIdNumber)).toEqual(expect.arrayContaining([SELLER, '079987654321']));
    expect(t).toMatchObject({ total: '11500000', nonDeductible: '5500000', deductible: '6000000' });
    expect(t.purchasePlaces).toEqual(['Bến cá Gành Dầu']);
    expect(t.lines.find((l: { purchaseNo: string }) => l.purchaseNo === c1.purchaseNo).deductible).toBe(false);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'local_purchase.tndn_view', actor: 'h32.ac' } })).toBe(1);
    const csv = await ac.get(`/api/local-purchases/tndn/export?month=${month}&org=default&format=csv`).expect(200);
    expect(csv.headers['content-type']).toMatch(/csv/);
    expect(csv.text).toContain(SELLER);
    expect(csv.text).toContain('Tổng cộng');
    await ac.get('/api/local-purchases/tndn?month=2026-13').expect(400);

    // huỷ: thủ kho không huỷ được; kế toán huỷ có lý do -> phiếu kho huỷ (đảo bút toán), bảng kê bỏ phiếu đó
    await st.post(`/api/local-purchases/${c3.id}/void`).send({ reason: 'Nhập nhầm số lượng rau' }).expect(403);
    await ac.post(`/api/local-purchases/${c3.id}/void`).send({ reason: 'ngắn' }).expect(400);
    await ac.post(`/api/local-purchases/${c3.id}/void`).send({ reason: 'Nhập nhầm số lượng rau' }).expect(201);
    await ac.post(`/api/local-purchases/${c3.id}/void`).send({ reason: 'Nhập nhầm số lượng rau' }).expect(409);
    const lp3 = await ctx.prisma.localPurchase.findUniqueOrThrow({ where: { id: c3.id } });
    expect(lp3).toMatchObject({ status: 'VOIDED', voidedBy: 'h32.ac' });
    expect((await ctx.prisma.stockDoc.findUniqueOrThrow({ where: { id: lp3.stockDocId } })).status).toBe('CANCELLED');
    const t2 = (await ac.get(`/api/local-purchases/tndn?month=${month}`).expect(200)).body;
    expect(t2).toMatchObject({ total: '5500000', nonDeductible: '5500000' });

    // không sửa / xoá được
    await expect(ctx.prisma.localPurchase.update({ where: { id: c1.id }, data: { total: 1n } })).rejects.toThrow(/LOCAL_PURCHASE_IMMUTABLE/);
    await expect(ctx.prisma.localPurchase.update({ where: { id: c3.id }, data: { voidReason: 'Sửa lý do huỷ sau khi huỷ' } })).rejects.toThrow(/LOCAL_PURCHASE_IMMUTABLE/);
    await expect(ctx.prisma.localPurchaseLine.updateMany({ where: { purchaseId: c1.id }, data: { qty: '9' } })).rejects.toThrow(/LOCAL_PURCHASE_IMMUTABLE/);
    await expect(ctx.prisma.localPurchase.delete({ where: { id: c1.id } })).rejects.toThrow();
  });

  it('P123: thẻ khách mở phòng trống / thẻ nhân viên ban đêm / buồng phòng thấy đã có người ở / thẻ chưa thu hồi -> cảnh báo nghiêm trọng; giải trình bởi người khác', async () => {
    const mg = await as('h32.mgg');
    const mg2 = await as('h32.mgg2');
    const hk = await as('h32.hkg');
    const fo = await as('h32.fog');
    let bd = await bdOf(G);
    expect(bd <= vnToday()).toBe(true);
    // Lượt mở khoá dưới đây lúc 00:30 và 01:10 của ngày bd. Dữ liệu mẫu đặt ngày kinh doanh = hôm nay, nên chạy ngay sau nửa đêm
    // thì các giờ đó còn ở tương lai và bị từ chối đúng luật. Lùi ngày kinh doanh một ngày, như khách sạn thật chưa chạy Kiểm toán đêm.
    if (Date.now() < new Date(`${bd}T01:30:00+07:00`).getTime()) {
      bd = addDays(bd, -1);
      await ctx.prisma.property.update({ where: { id: G }, data: { businessDate: toDbDate(bd) } });
    }
    const y = addDays(bd, -1);
    await ctx.prisma.room.updateMany({ where: { propertyId: G }, data: { hkStatus: 'CLEAN' } });
    const rooms = await freeRooms(G, addDays(bd, -2), addDays(bd, 1), 6);
    expect(rooms).toHaveLength(6);
    const [vac, vac2, inh, found, found2, util] = rooms;

    // khách đang ở phòng inh (đêm bd)
    const stay = (await fo.post('/api/reservations').send({ propertyId: G, guest: { fullName: 'Khách đang ở' }, checkIn: bd, checkOut: addDays(bd, 1), channel: 'DIRECT', rooms: [{ roomId: inh.id, ratePerNight: '1000000' }] }).expect(201)).body;
    await fo.post(`/api/reservations/${stay.id}/check-in`).send({}).expect(201);

    // nhập lượt mở khoá: chỉ quản lý
    const events = [
      { roomNumber: vac.number, occurredAt: `${bd}T01:10:00+07:00`, cardKind: 'GUEST', credentialRef: 'CARD-0091' }, // thẻ khách mở phòng trống
      { roomNumber: vac2.number, occurredAt: `${y}T10:00:00+07:00`, cardKind: 'STAFF', credentialRef: 'HK-07' }, // nhân viên ban ngày: bình thường
      { roomNumber: vac2.number, occurredAt: `${y}T23:40:00+07:00`, cardKind: 'MASTER', credentialRef: 'MASTER-1' }, // thẻ tổng ban đêm
      { roomNumber: inh.number, occurredAt: `${bd}T00:30:00+07:00`, cardKind: 'GUEST', credentialRef: 'CARD-0100' }, // khách đang ở: bình thường
      { roomNumber: 'ZZ999', occurredAt: `${y}T12:00:00+07:00`, cardKind: 'GUEST' },
    ];
    await hk.post(`/api/properties/${G}/lock-events`).send({ source: 'CSV', events }).expect(403);
    await mg.post(`/api/properties/${G}/lock-events`).send({ source: 'CSV', events: [{ roomNumber: vac.number, occurredAt: new Date(Date.now() + 3_600_000).toISOString(), cardKind: 'GUEST' }] }).expect(400);
    const imp = (await mg.post(`/api/properties/${G}/lock-events`).send({ source: 'CSV', events }).expect(201)).body;
    expect(imp).toEqual({ imported: 4, duplicates: 0, unknownRooms: ['ZZ999'], signals: 2 });
    const again = (await mg.post(`/api/properties/${G}/lock-events`).send({ source: 'CSV', events }).expect(201)).body;
    expect(again).toMatchObject({ imported: 0, duplicates: 4, signals: 0 });

    const sigs = await ctx.prisma.occupancySignal.findMany({ where: { propertyId: G }, orderBy: { occurredAt: 'asc' } });
    expect(sigs.map((s) => `${s.roomNumber}|${s.kind}|${s.severity}|${s.pmsState}`).sort()).toEqual([`${vac.number}|LOCK_GUEST|CRITICAL|VACANT`, `${vac2.number}|LOCK_STAFF_NIGHT|CRITICAL|VACANT`].sort());
    expect(sigs.every((s) => s.securityAlertId)).toBe(true);
    const alerts = await ctx.prisma.securityAlert.findMany({ where: { propertyId: G, kind: 'CRITICAL_UNBILLED_OCCUPANCY' } });
    expect(alerts).toHaveLength(2);
    expect(alerts[0].severity).toBe('CRITICAL');

    // buồng phòng: phòng trống mà đã có người dùng
    await hk.post(`/api/rooms/${found.id}/found-used`).send({ note: 'ngắn' }).expect(400);
    await hk.post(`/api/rooms/${inh.id}/found-used`).send({ note: 'Giường đã nằm, khăn đã dùng' }).expect(409); // phòng đang có khách
    const fu = (await hk.post(`/api/rooms/${found.id}/found-used`).send({ note: 'Giường đã nằm, khăn tắm đã dùng, có rác' }).expect(201)).body;
    expect(fu).toMatchObject({ room: found.number, pmsState: 'VACANT' });
    expect(await ctx.prisma.securityAlert.count({ where: { propertyId: G, kind: 'CRITICAL_UNBILLED_OCCUPANCY' } })).toBe(3);
    const fu2 = (await mg.post(`/api/rooms/${found2.id}/found-used`).send({ note: 'Minibar mất 2 lon bia, giường đã nằm' }).expect(201)).body;

    // thẻ chưa thu hồi của đặt phòng đã huỷ + điện phòng trống tăng vọt -> quét sau Night Audit
    const cx = (await fo.post('/api/reservations').send({ propertyId: G, guest: { fullName: 'Khách huỷ' }, checkIn: addDays(bd, 3), checkOut: addDays(bd, 4), channel: 'DIRECT', rooms: [{ roomId: vac.id, ratePerNight: '1000000' }] }).expect(201)).body;
    await fo.post(`/api/reservations/${cx.id}/cancel`).send({ reason: 'Khách đổi kế hoạch đi' }).expect(201);
    const key = await ctx.prisma.keyCredential.create({ data: { propertyId: G, reservationId: cx.id, roomId: vac.id, roomNumber: vac.number, provider: 'NONE', validFrom: new Date(), validUntil: new Date(Date.now() + 86_400_000) } });
    for (let i = 1; i <= 7; i++) {
      await ctx.prisma.utilityReading.create({ data: { propertyId: G, meter: 'ELECTRIC', meterCode: util.number, readingDate: toDbDate(addDays(y, -i)), reading: String(1000 + (8 - i) * 2), usage: '2' } });
    }
    await ctx.prisma.utilityReading.create({ data: { propertyId: G, meter: 'ELECTRIC', meterCode: util.number, readingDate: toDbDate(y), reading: '1030', usage: '14' } });
    await hk.post(`/api/properties/${G}/occupancy-integrity/scan`).expect(403);
    const scan = (await mg.post(`/api/properties/${G}/occupancy-integrity/scan`).expect(201)).body;
    expect(scan).toMatchObject({ businessDate: y, raised: 2 });
    expect((await mg.post(`/api/properties/${G}/occupancy-integrity/scan`).expect(201)).body.raised).toBe(0); // không báo trùng

    const list = (await mg.get(`/api/properties/${G}/occupancy-integrity`).expect(200)).body;
    const kn = list.rows.find((r: { kind: string }) => r.kind === 'KEY_NOT_REVOKED');
    expect(kn).toMatchObject({ room: vac.number, pmsState: 'CANCELLED', reservationCode: cx.code, severity: 'CRITICAL', alerted: true });
    expect((kn.detail as { credentialId: string }).credentialId).toBe(key.id);
    const us = list.rows.find((r: { kind: string }) => r.kind === 'UTILITY_SPIKE');
    expect(us).toMatchObject({ room: util.number, severity: 'MEDIUM', alerted: false }); // dấu hiệu yếu một mình: chỉ giải trình
    expect(list.lockEvents).toBeGreaterThanOrEqual(4);
    await hk.get(`/api/properties/${G}/occupancy-integrity`).expect(403);

    // giải trình: người báo không tự giải trình; giải trình hết dấu hiệu thì đóng cảnh báo
    await mg.post(`/api/occupancy-signals/${fu2.signalId}/clear`).send({ note: 'Đã kiểm tra lại, là phòng mẫu' }).expect(403);
    await mg2.post(`/api/occupancy-signals/${fu2.signalId}/clear`).send({ note: 'ngắn' }).expect(400);
    await mg2.post(`/api/occupancy-signals/${fu2.signalId}/clear`).send({ note: 'Kỹ thuật vào thay bóng đèn, có phiếu công việc' }).expect(201);
    await mg2.post(`/api/occupancy-signals/${fu2.signalId}/clear`).send({ note: 'Kỹ thuật vào thay bóng đèn, có phiếu công việc' }).expect(409);
    const a2 = await ctx.prisma.securityAlert.findFirstOrThrow({ where: { propertyId: G, dedupeKey: { contains: found2.id } } });
    expect(a2.ackAt).not.toBeNull();
    expect(a2.ackBy).toBe('h32.mgg2');
    await mg.post(`/api/occupancy-signals/${fu.signalId}/clear`).send({ note: 'Phòng dùng cho khách xem phòng buổi chiều' }).expect(201); // hk báo, quản lý giải trình

    // nhật ký không sửa / xoá được; dấu hiệu chỉ đổi trạng thái giải trình
    const ev = await ctx.prisma.lockAccessEvent.findFirstOrThrow({ where: { propertyId: G } });
    await expect(ctx.prisma.lockAccessEvent.update({ where: { id: ev.id }, data: { cardKind: 'STAFF' } })).rejects.toThrow(/LOCK_EVENT_IMMUTABLE/);
    await expect(ctx.prisma.occupancySignal.update({ where: { id: sigs[0].id }, data: { roomNumber: '000' } })).rejects.toThrow(/OCCUPANCY_SIGNAL_IMMUTABLE/);
    await expect(ctx.prisma.occupancySignal.update({ where: { id: fu.signalId }, data: { status: 'OPEN' } })).rejects.toThrow(/OCCUPANCY_SIGNAL_IMMUTABLE/);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'integrity.lock_import', propertyId: G } })).toBe(2);
  });

  it('P124: quy tắc tự động "khi … nếu … thì …" chỉ có hành động duyệt sẵn, chạy một lần mỗi sự kiện, có trần mỗi ngày, sửa là phiên bản mới, thử trước với đặt phòng có sẵn', async () => {
    const mg = await as('h32.mgl');
    const fo = await as('h32.fol');
    const bd = await bdOf(L);
    const auto = ctx.app.get(AutomationService);

    await fo.get(`/api/properties/${L}/automation-rules`).expect(403);
    const rule = {
      name: 'Khách ở dài ngày',
      trigger: 'RESERVATION_CREATED',
      match: 'ALL',
      conditions: [{ field: 'nights', op: 'gte', value: 3 }],
      actions: [
        { kind: 'ADD_GUEST_TAG', params: { tag: 'Khách dài ngày' } },
        { kind: 'NOTIFY', params: { department: 'FO', message: 'Đặt phòng {code} ở {nights} đêm, chuẩn bị chào đón' } },
        { kind: 'AMENITY_REQUEST', params: { amenity: 'WELCOME_FRUIT' } },
        { kind: 'HK_PRIORITY' },
      ],
    };
    // không có hành động về tiền / giá; trường, phép so sánh, biến phải đúng danh sách
    const bad1 = await mg.post(`/api/properties/${L}/automation-rules`).send({ ...rule, actions: [{ kind: 'DISCOUNT', params: { pct: 50 } }] }).expect(400);
    expect(JSON.stringify(bad1.body.message)).toMatch(/duyệt sẵn/);
    await mg.post(`/api/properties/${L}/automation-rules`).send({ ...rule, conditions: [{ field: 'ratePerNight', op: 'lt', value: 1 }] }).expect(400);
    await mg.post(`/api/properties/${L}/automation-rules`).send({ ...rule, conditions: [{ field: 'nights', op: 'contains', value: 3 }] }).expect(400);
    await mg.post(`/api/properties/${L}/automation-rules`).send({ ...rule, actions: [{ kind: 'NOTIFY', params: { department: 'FO', message: 'Thẻ {cardNumber}' } }] }).expect(400);
    await mg.post(`/api/properties/${L}/automation-rules`).send({ ...rule, trigger: 'PAYMENT_RECEIVED' }).expect(400); // gắn nhãn khách không dùng với thu tiền
    const saved = (await mg.post(`/api/properties/${L}/automation-rules`).send(rule).expect(201)).body;
    expect(saved).toMatchObject({ code: 'QT001', version: 1 });

    const rooms = await freeRooms(L, addDays(bd, 20), addDays(bd, 24), 3);
    const book = async (i: number, name: string, nights: number) =>
      (await fo.post('/api/reservations').send({ propertyId: L, guest: { fullName: name }, checkIn: addDays(bd, 20), checkOut: addDays(bd, 20 + nights), channel: 'DIRECT', rooms: [{ roomId: rooms[i].id, ratePerNight: '1200000' }] }).expect(201)).body as { id: string; code: string; guestId: string };

    // 2 đêm: không khớp
    const short = await book(0, 'Khách hai đêm', 2);
    expect(await auto.run('RESERVATION_CREATED', L, short.id)).toEqual([{ rule: 'QT001', matched: false }]);
    // 4 đêm: khớp, chạy sau khi lưu đặt phòng
    const long = await book(1, 'Khách bốn đêm', 4);
    expect(await until(async () => (await ctx.prisma.automationRun.count({ where: { entityId: long.id } })) === 1)).toBe(true);
    const run = await ctx.prisma.automationRun.findFirstOrThrow({ where: { entityId: long.id } });
    expect(run.ok).toBe(true);
    expect((run.results as { kind: string; ok: boolean }[]).map((r) => r.kind)).toEqual(['ADD_GUEST_TAG', 'NOTIFY', 'AMENITY_REQUEST', 'HK_PRIORITY']);
    const longRes = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: long.id }, include: { guest: true } });
    expect(longRes.guest.tags).toContain('Khách dài ngày');
    expect(longRes.earlyCheckIn).toBe(true);
    const req = await ctx.prisma.guestRequest.findFirstOrThrow({ where: { reservationId: long.id, preset: 'AMENITY_WELCOME_FRUIT' } });
    expect(req).toMatchObject({ kind: 'FNB', roomId: rooms[1].id });
    expect(req.message).toMatch(/không tính tiền/);
    // một lần cho mỗi sự kiện, đối tượng
    await auto.run('RESERVATION_CREATED', L, long.id);
    expect(await ctx.prisma.automationRun.count({ where: { entityId: long.id } })).toBe(1);
    expect(await ctx.prisma.guestRequest.count({ where: { reservationId: long.id } })).toBe(1);
    expect(await ctx.prisma.automationRun.count({ where: { entityId: short.id } })).toBe(0);

    // thử trước với đặt phòng có sẵn: không thực hiện gì
    const pv1 = (await mg.post(`/api/properties/${L}/automation-rules/preview`).send({ ...rule, reservationCode: short.code }).expect(201)).body;
    expect(pv1).toMatchObject({ errors: [], matched: false });
    expect(pv1.facts).toMatchObject({ nights: 2, channel: 'DIRECT' });
    expect(pv1.facts.guest).toBeUndefined();
    const pv2 = (await mg.post(`/api/properties/${L}/automation-rules/preview`).send({ ...rule, conditions: [{ field: 'nights', op: 'gte', value: 2 }], reservationCode: short.code }).expect(201)).body;
    expect(pv2.matched).toBe(true);
    expect(await ctx.prisma.automationRun.count({ where: { entityId: short.id } })).toBe(0);
    await mg.post(`/api/properties/${L}/automation-rules/preview`).send({ ...rule, reservationCode: 'KHONGCO' }).expect(404);

    // sửa = phiên bản mới, bản cũ ngừng; không sửa thẳng, không bật lại bản cũ
    const v2 = (await mg.post(`/api/properties/${L}/automation-rules`).send({ ...rule, code: 'QT001', conditions: [{ field: 'nights', op: 'gte', value: 5 }] }).expect(201)).body;
    expect(v2).toMatchObject({ code: 'QT001', version: 2 });
    await mg.post(`/api/properties/${L}/automation-rules`).send({ ...rule, code: 'QT999' }).expect(404);
    const lst = (await mg.get(`/api/properties/${L}/automation-rules`).expect(200)).body;
    expect(lst.rules.map((r: { code: string; version: number; isActive: boolean }) => `${r.code}v${r.version}:${r.isActive}`)).toEqual(['QT001v2:true', 'QT001v1:false']);
    expect(lst.runs.length).toBeGreaterThanOrEqual(1);
    await expect(ctx.prisma.automationRule.update({ where: { id: saved.id }, data: { isActive: true } })).rejects.toThrow(/AUTOMATION_RULE_IMMUTABLE/);
    await expect(ctx.prisma.automationRule.update({ where: { id: v2.id }, data: { name: 'Đổi tên thẳng' } })).rejects.toThrow(/AUTOMATION_RULE_IMMUTABLE/);
    await expect(ctx.prisma.automationRun.update({ where: { id: run.id }, data: { ok: false } })).rejects.toThrow(/AUTOMATION_RUN_IMMUTABLE/);
    await fo.post(`/api/automation-rules/${v2.id}/deactivate`).expect(403);
    await mg.post(`/api/automation-rules/${v2.id}/deactivate`).expect(201);
    await mg.post(`/api/automation-rules/${v2.id}/deactivate`).expect(409);
    expect(await ctx.prisma.auditLog.count({ where: { propertyId: L, action: { in: ['automation.create', 'automation.new_version', 'automation.deactivate'] } } })).toBe(3);

    // trần số lần mỗi ngày + sự kiện buồng phòng đổi trạng thái
    const cap = (await mg.post(`/api/properties/${L}/automation-rules`).send({ name: 'Báo lễ tân mọi đặt phòng', trigger: 'RESERVATION_CREATED', conditions: [], actions: [{ kind: 'NOTIFY', params: { department: 'FO', message: 'Có đặt phòng mới {code}' } }], maxRunsPerDay: 1 }).expect(201)).body;
    expect(cap.code).toBe('QT002');
    const r1 = await book(2, 'Khách thứ nhất', 1);
    expect(await until(async () => (await ctx.prisma.automationRun.count({ where: { ruleId: cap.id } })) === 1)).toBe(true);
    const [r2room] = await freeRooms(L, addDays(bd, 30), addDays(bd, 31), 1);
    await fo.post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách thứ hai' }, checkIn: addDays(bd, 30), checkOut: addDays(bd, 31), channel: 'DIRECT', rooms: [{ roomId: r2room.id, ratePerNight: '1200000' }] }).expect(201);
    await sleep(800);
    expect(await ctx.prisma.automationRun.count({ where: { ruleId: cap.id } })).toBe(1);
    expect((await ctx.prisma.automationRun.findFirstOrThrow({ where: { ruleId: cap.id } })).entityId).toBe(r1.id);

    const clean = (await mg.post(`/api/properties/${L}/automation-rules`).send({ name: 'Phòng sạch báo lễ tân', trigger: 'ROOM_STATUS_CHANGED', conditions: [{ field: 'toStatus', op: 'eq', value: 'CLEAN' }], actions: [{ kind: 'NOTIFY', params: { department: 'FO', message: 'Phòng {room} đã sạch' } }] }).expect(201)).body;
    const [hr] = await freeRooms(L, bd, addDays(bd, 1), 1);
    await ctx.prisma.room.update({ where: { id: hr.id }, data: { hkStatus: 'DIRTY' } });
    await mg.post(`/api/rooms/${hr.id}/hk-status`).send({ status: 'CLEAN' }).expect(201);
    expect(await until(async () => (await ctx.prisma.automationRun.count({ where: { ruleId: clean.id, entityId: hr.id } })) === 1)).toBe(true);
    const cr = await ctx.prisma.automationRun.findFirstOrThrow({ where: { ruleId: clean.id } });
    expect(JSON.stringify(cr.results)).toContain(`Phòng ${hr.number} đã sạch`);

    // tắt toàn hệ thống bằng AUTOMATION_ENABLED=off
    const all = (await mg.post(`/api/properties/${L}/automation-rules`).send({ name: 'Báo quản lý đặt phòng mới', trigger: 'RESERVATION_CREATED', conditions: [], actions: [{ kind: 'NOTIFY', params: { department: 'MG', message: 'Đặt phòng mới {code}' } }] }).expect(201)).body;
    process.env.AUTOMATION_ENABLED = 'off';
    try {
      const [offRoom] = await freeRooms(L, addDays(bd, 40), addDays(bd, 41), 1);
      await fo.post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách khi tắt quy tắc' }, checkIn: addDays(bd, 40), checkOut: addDays(bd, 41), channel: 'DIRECT', rooms: [{ roomId: offRoom.id, ratePerNight: '1200000' }] }).expect(201);
      await sleep(600);
      expect(await ctx.prisma.automationRun.count({ where: { ruleId: all.id } })).toBe(0);
      expect((await mg.get(`/api/properties/${L}/automation-rules`).expect(200)).body.enabled).toBe(false);
    } finally {
      delete process.env.AUTOMATION_ENABLED;
    }
  });
});
