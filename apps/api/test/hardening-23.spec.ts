import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { addDays, evaluateWaterQc, fromDbDate, mealsEnded } from '@lc/shared';
import { client, login, makeApp } from './helpers';
import { FoodSafetyService, vnToday } from '../src/food-safety/food-safety.service';

// Phase 158: bộ này kiểm lô nước theo pH / TDS; kiểm nhật ký xử lý nước (RO / UV / ozone) có bộ riêng (hardening-41)
process.env.WATER_TRACE_GUARD = 'off';
// Phase 163: kịch bản cũ trả đủ hoá đơn sau nghiệm thu, không giữ lại bảo hành
process.env.CAPEX_RETENTION_BP = '0';

const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'lcpms-media-test-'));
process.env.MEDIA_DIR = MEDIA;
const P = 'LE_LODGE';

/** Gia cố đợt 23 (Phase 85–88): dự án cải tạo theo mốc nghiệm thu + vùng thi công, kiểm nước trước khi giao, sổ kiểm thực 3 bước, sổ giao ca */
describe('Gia cố đợt 23', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    const mk = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await mk('h23.mg', 'MANAGER', P);
    await mk('h23.ac', 'ACCOUNTANT', P);
    await mk('h23.st', 'STOREKEEPER', P);
    await mk('h23.fnb', 'FNB', P);
    await mk('h23.fo', 'FRONT_OFFICE', P);
    await mk('h23.fo2', 'FRONT_OFFICE', P);
  });
  afterAll(async () => {
    await ctx.app.close();
    fs.rmSync(MEDIA, { recursive: true, force: true });
  });

  it('P85: vùng thi công không xếp khách, phòng sát công trình không xếp khách cần yên tĩnh; mốc chỉ thanh toán khi đã nghiệm thu có biên bản', async () => {
    const mg = client(ctx.app, await login(ctx.app, 'h23.mg', PW));
    const ac = client(ctx.app, await login(ctx.app, 'h23.ac', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h23.fo', PW));
    const a = ctx.http();
    const bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true, roomType: { isSellable: true } }, orderBy: { number: 'desc' }, take: 3 });
    const [work, buffer, free] = rooms;
    const supplier = (await a.post('/api/accounting/suppliers').send({ code: 'NCC-H23', name: 'Nhà thầu cải tạo', paymentTermDays: 0 }).expect(201)).body.id;

    const body = { code: 'CT-H23', name: 'Cải tạo tầng thử', budget: '50000000', supplierId: supplier, startDate: addDays(bd, 10), endDate: addDays(bd, 20) };
    await fo.post(`/api/properties/${P}/capex`).send(body).expect(403);
    await ac.post(`/api/properties/${P}/capex`).send({ ...body, endDate: addDays(bd, 5) }).expect(400);
    const prj = (await ac.post(`/api/properties/${P}/capex`).send(body).expect(201)).body;
    await mg.put(`/api/properties/${P}/capex/${prj.id}/rooms`).send({ rooms: [{ roomId: work.id, impact: 'WORK_ZONE' }, { roomId: buffer.id, impact: 'NOISE_BUFFER' }] }).expect(200);

    const book = (roomId: string, extra: Record<string, unknown> = {}) => a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách thử thi công' }, checkIn: addDays(bd, 12), checkOut: addDays(bd, 14), rooms: [{ roomId }], ...extra });
    expect((await book(work.id).expect(409)).body.message).toMatch(/vùng thi công dự án CT-H23/);
    expect((await book(buffer.id, { specialRequest: 'Khách cần phòng yên tĩnh, ngủ sớm' }).expect(409)).body.message).toMatch(/sát công trình.*yêu cầu đặc biệt/);
    await book(buffer.id).expect(201); // khách thường vẫn xếp được phòng sát công trình
    await book(work.id, { checkIn: addDays(bd, 21), checkOut: addDays(bd, 22) }).expect(201); // sau thời gian thi công
    await book(free.id, { specialRequest: 'yên tĩnh' }).expect(201);

    // mốc thanh toán: không vượt ngân sách
    const m1 = (await ac.post(`/api/properties/${P}/capex/${prj.id}/milestones`).send({ name: 'Phá dỡ, đi lại điện nước', amount: '30000000' }).expect(201)).body;
    await ac.post(`/api/properties/${P}/capex/${prj.id}/milestones`).send({ name: 'Hoàn thiện', amount: '25000000' }).expect(400);
    const inv = (await a.post('/api/accounting/purchase-invoices').send({ supplierId: supplier, propertyId: P, serial: '1C26TCT', invoiceNo: '2301', invoiceDate: bd, description: 'Thi công mốc 1', expenseAccount: '2413', net: '20000000' }).expect((r) => { if (r.status !== 201) throw new Error(JSON.stringify(r.body)); })).body;
    await ac.post(`/api/properties/${P}/capex/${prj.id}/milestones/${m1.id}/invoice`).send({ purchaseInvoiceId: inv.id }).expect(201);
    const pay = () => a.post('/api/accounting/settlements').send({ partnerType: 'SUPPLIER', partnerId: supplier, method: 'BANK', amount: String(inv.total ?? '22000000'), postingDate: bd, propertyId: P, purchaseInvoiceIds: [inv.id], nonCashPaymentRef: 'FT-H23-0001' });
    expect((await pay().expect(409)).body.message).toMatch(/nghiệm thu/);

    // nghiệm thu: chỉ quản lý, phải có bản scan biên bản ký hai bên
    const cert = { certificateNo: 'BB-01/CT-H23', contractorSignedBy: 'Nguyễn Văn Thầu' };
    await ac.post(`/api/properties/${P}/capex/${prj.id}/milestones/${m1.id}/certify`).send({ ...cert, certificateAssetId: m1.id }).expect(403);
    await mg.post(`/api/properties/${P}/capex/${prj.id}/milestones/${m1.id}/certify`).send({ ...cert, certificateAssetId: m1.id }).expect(400);
    const scan = (await mg.post(`/api/properties/${P}/capex/${prj.id}/milestones/${m1.id}/certificate`).attach('file', Buffer.from('%PDF-1.4\n%bien ban'), 'bb.pdf').expect(201)).body;
    await ctx.http().get(`/api/public/media/${scan.certificateAssetId}`).expect(404); // biên bản không công khai
    const ok = (await mg.post(`/api/properties/${P}/capex/${prj.id}/milestones/${m1.id}/certify`).send({ ...cert, certificateAssetId: scan.certificateAssetId }).expect(201)).body;
    expect(ok).toMatchObject({ status: 'CERTIFIED', certifiedBy: 'h23.mg' });
    await pay().expect(201);

    // bắt đầu thi công: phòng thi công tạm ngừng; hoàn tất: về bẩn để dọn
    await ac.post(`/api/properties/${P}/capex/${prj.id}/status`).send({ status: 'ACTIVE' }).expect(201);
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: work.id } })).hkStatus).toBe('OUT_OF_SERVICE');
    await mg.put(`/api/properties/${P}/capex/${prj.id}/rooms`).send({ rooms: [] }).expect(409);
    await ac.post(`/api/properties/${P}/capex/${prj.id}/status`).send({ status: 'COMPLETED' }).expect(201);
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: work.id } })).hkStatus).toBe('DIRTY');
    await book(work.id, { checkIn: addDays(bd, 15), checkOut: addDays(bd, 16) }).expect(201); // dự án đóng: hết chặn
  });

  it('P86: lô nước chờ kiểm tra không được giao; pH / TDS / tiệt trùng ngoài ngưỡng => loại', async () => {
    expect(evaluateWaterQc({ ph: 7, tdsPpm: 100, sterilization: 'UV', sterilizationOk: true })).toEqual({ passed: true, issues: [] });
    expect(evaluateWaterQc({ ph: 9.1, tdsPpm: 800, sterilization: 'UV', sterilizationOk: false }).issues).toHaveLength(3);
    const st = client(ctx.app, await login(ctx.app, 'h23.st', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h23.fo', PW));
    const body = { plant: 'WATER', product: 'Nước bình 20L', unit: 'bình', outputQty: '50', scrapQty: '0' };
    const b1 = (await st.post(`/api/properties/${P}/production-batches`).send(body).expect(201)).body;
    const b2 = (await st.post(`/api/properties/${P}/production-batches`).send(body).expect(201)).body;
    expect(b1.qcStatus).toBe('QC_PENDING');
    const lau = (await st.post(`/api/properties/${P}/production-batches`).send({ ...body, plant: 'LAUNDRY', product: 'Khăn tắm', unit: 'cái' }).expect(201)).body;
    expect(lau.qcStatus).toBeNull();
    const acc = (await st.post(`/api/properties/${P}/container-accounts`).send({ depositPerUnit: '50000', counterpartyPropertyId: 'LE_BOUTIQUE' }).expect(201)).body;
    const deliver = (batchId: string | undefined, qty = 10) => st.post(`/api/properties/${P}/container-accounts/${acc.id}/moves`).send({ kind: 'DELIVER', qty, batchId });
    await deliver(undefined).expect(400);
    expect((await deliver(b1.id).expect(409)).body.message).toMatch(/chờ kiểm tra chất lượng/);

    const qc = (id: string, v: Record<string, unknown>) => st.post(`/api/properties/${P}/production-batches/${id}/qc`).send(v);
    await fo.post(`/api/properties/${P}/production-batches/${b1.id}/qc`).send({ ph: 7, tdsPpm: 100, sterilization: 'UV', sterilizationOk: true }).expect(403);
    await qc(lau.id, { ph: 7, tdsPpm: 100, sterilization: 'UV', sterilizationOk: true }).expect(400);
    const rej = (await qc(b2.id, { ph: 6.1, tdsPpm: 90, sterilization: 'OZONE', sterilizationOk: true }).expect(201)).body;
    expect(rej).toMatchObject({ qcStatus: 'QC_REJECTED' });
    expect(rej.qcIssues.join(' ')).toMatch(/pH 6.1/);
    await qc(b2.id, { ph: 7, tdsPpm: 90, sterilization: 'OZONE', sterilizationOk: true }).expect(409); // kết luận một lần
    expect((await deliver(b2.id).expect(409)).body.message).toMatch(/không đạt/);

    await qc(b1.id, { ph: 7.4, tdsPpm: 150, sterilization: 'UV_OZONE', sterilizationOk: true }).expect(201);
    await deliver(b1.id, 40).expect(200);
    expect((await deliver(b1.id, 11).expect(400)).body.message).toMatch(/chỉ còn 10/);
    await deliver(b1.id, 10).expect(200);
    // CSDL: không giao vượt sản lượng, không giao lô chưa đạt
    await expect(ctx.prisma.productionBatch.update({ where: { id: b2.id }, data: { dispatchedQty: 1 } })).rejects.toThrow(/check constraint|23514|production_batches/);
    expect((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'production.qc_reject', entityId: b2.id } })).actor).toBe('h23.st');
  });

  it('P86: sổ kiểm thực 3 bước không sửa được; mẫu lưu đủ 24 giờ mới huỷ; thiếu bước / thiếu mẫu sau bữa => cảnh báo', async () => {
    const fnb = client(ctx.app, await login(ctx.app, 'h23.fnb', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h23.fo', PW));
    const mg = client(ctx.app, await login(ctx.app, 'h23.mg', PW));
    const today = vnToday();
    const yday = addDays(today, -1);
    expect(mealsEnded(new Date(`${today}T04:00:00Z`), today)).toEqual(['BREAKFAST']); // 11:00 giờ VN

    const items = [{ item: 'Thịt heo: có hoá đơn, còn hạn', ok: true }, { item: 'Rau: rửa sạch', ok: true }];
    await fo.post(`/api/properties/${P}/food-safety/logs`).send({ meal: 'LUNCH', step: 'RECEIVING', items }).expect(403);
    await fnb.post(`/api/properties/${P}/food-safety/logs`).send({ meal: 'LUNCH', step: 'RECEIVING', items, logDate: addDays(today, 1) }).expect(400);
    await fnb.post(`/api/properties/${P}/food-safety/logs`).send({ meal: 'LUNCH', step: 'RECEIVING', items: [{ item: 'Cá', ok: false }] }).expect(400); // không đạt phải ghi cách xử lý
    const l1 = (await fnb.post(`/api/properties/${P}/food-safety/logs`).send({ meal: 'BREAKFAST', step: 'RECEIVING', items, logDate: yday }).expect(201)).body;
    await expect(ctx.prisma.foodSafetyLog.update({ where: { id: l1.id }, data: { passed: false } })).rejects.toThrow(/FOOD_SAFETY_LOG_IMMUTABLE/);
    await expect(ctx.prisma.foodSafetyLog.delete({ where: { id: l1.id } })).rejects.toThrow(/FOOD_SAFETY_LOG_IMMUTABLE/);

    // bước 2 có mục không đạt => cảnh báo ngay
    await fnb.post(`/api/properties/${P}/food-safety/logs`).send({ meal: 'BREAKFAST', step: 'PROCESSING', items: [{ item: 'Trứng: nhiệt độ lõi', ok: false, note: 'Nấu lại đủ 75°C' }], tempC: 68, logDate: yday }).expect(201);
    const s = (await fnb.post(`/api/properties/${P}/food-safety/samples`).send({ meal: 'BREAKFAST', dishName: 'Phở bò', storageTempC: 3, logDate: yday }).expect(201)).body;
    expect(new Date(s.retainUntil).getTime() - new Date(s.sampledAt).getTime()).toBeGreaterThanOrEqual(24 * 3600_000);
    expect((await fnb.post(`/api/properties/${P}/food-safety/samples/${s.id}/discard`).expect(409)).body.message).toMatch(/Chưa hết thời hạn lưu mẫu/);
    await expect(ctx.prisma.foodSample.update({ where: { id: s.id }, data: { retainUntil: new Date() } })).rejects.toThrow(/food_samples_retain_chk|check constraint/);

    // hôm nay: đã dùng sổ bữa sáng hôm qua; giả định đã qua 23:00 => bữa sáng thiếu bước & thiếu mẫu
    const svc = ctx.app.get(FoodSafetyService);
    const r = await svc.scan(new Date(`${today}T16:00:00Z`), P);
    expect(r.created).toBe(2);
    expect((await svc.scan(new Date(`${today}T16:30:00Z`), P)).created).toBe(0); // mỗi bữa mỗi loại một lần
    const alerts = (await fnb.get(`/api/properties/${P}/food-safety/alerts`).expect(200)).body as { id: string; kind: string; message: string }[];
    expect(alerts.map((x) => x.kind).sort()).toEqual(['FAILED_STEP', 'MISSING_SAMPLE', 'MISSING_STEPS']);
    expect(alerts.find((x) => x.kind === 'MISSING_STEPS')!.message).toMatch(/Bữa sáng.*thiếu Bước 1.*Bước 2.*Bước 3/);
    await fnb.post(`/api/properties/${P}/food-safety/alerts/${alerts[0].id}/ack`).send({ note: 'Đã nhắc bếp' }).expect(403);
    await mg.post(`/api/properties/${P}/food-safety/alerts/${alerts[0].id}/ack`).send({ note: 'Đã nhắc bếp trưởng ghi sổ đủ' }).expect(201);

    const day = (await fnb.get(`/api/properties/${P}/food-safety?date=${yday}`).expect(200)).body;
    const bf = day.meals.find((m: { meal: string }) => m.meal === 'BREAKFAST');
    expect(bf.steps.map((x: { done: boolean; passed: boolean | null }) => [x.done, x.passed])).toEqual([[true, true], [true, false], [false, null]]);
    expect(bf).toMatchObject({ samples: 1, complete: false });
  });

  it('P87: việc bàn giao HIGH / URGENT phải được xác nhận khi mở ca lễ tân', async () => {
    const fo = client(ctx.app, await login(ctx.app, 'h23.fo', PW));
    const fo2 = client(ctx.app, await login(ctx.app, 'h23.fo2', PW));
    const st = client(ctx.app, await login(ctx.app, 'h23.st', PW));
    await st.post(`/api/properties/${P}/shift-log`).send({ category: 'OTHER', title: 'Thử quyền' }).expect(403);
    const vip = (await fo.post(`/api/properties/${P}/shift-log`).send({ category: 'VIP_ARRIVAL', priority: 'URGENT', title: 'Đoàn VIP đến 23:30, chuẩn bị hoa quả phòng', roomNumber: '301' }).expect(201)).body;
    const folio = (await fo.post(`/api/properties/${P}/shift-log`).send({ category: 'UNRESOLVED_FOLIO', priority: 'HIGH', title: 'Folio phòng 205 còn treo 1.200.000 đ minibar' }).expect(201)).body;
    await fo.post(`/api/properties/${P}/shift-log`).send({ category: 'MAINTENANCE', priority: 'NORMAL', title: 'Vòi sen 104 yếu, đã báo kỹ thuật' }).expect(201);
    expect(vip).toMatchObject({ needsAck: true, priorityLabel: 'Khẩn' });

    const pending = (await fo2.get(`/api/properties/${P}/shift-log/pending-ack`).expect(200)).body as { id: string }[];
    expect(pending.map((x) => x.id)).toEqual([vip.id, folio.id]);
    const r = (await fo2.post(`/api/properties/${P}/shifts`).send({ openingFloat: '1000000' }).expect(409)).body;
    expect(r).toMatchObject({ code: 'HANDOVER_ACK_REQUIRED' });
    expect(r.entries).toHaveLength(2);
    await fo2.post(`/api/properties/${P}/shifts`).send({ openingFloat: '1000000', ackLogEntryIds: [vip.id] }).expect(409);
    const sh = (await fo2.post(`/api/properties/${P}/shifts`).send({ openingFloat: '1000000', ackLogEntryIds: [vip.id, folio.id] }).expect(201)).body;
    expect(await ctx.prisma.shiftLogAck.count({ where: { shiftId: sh.id, username: 'h23.fo2' } })).toBe(2);

    await fo2.post(`/api/properties/${P}/shift-log/${folio.id}/resolve`).send({ resolution: 'Khách đã thanh toán tiền mặt' }).expect(201);
    await fo2.post(`/api/properties/${P}/shift-log/${folio.id}/resolve`).send({ resolution: 'Lần hai' }).expect(409);
    const open = (await fo.get(`/api/properties/${P}/shift-log`).expect(200)).body as { id: string }[];
    expect(open.map((x) => x.id)).not.toContain(folio.id);
    await expect(ctx.prisma.shiftLogEntry.update({ where: { id: vip.id }, data: { resolvedAt: new Date() } })).rejects.toThrow(/shift_log_entries_resolved_chk|check constraint/);
  });
});
