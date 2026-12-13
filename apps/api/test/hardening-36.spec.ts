import { addDays, fromDbDate } from '@lc/shared';
import { client, login, makeApp } from './helpers';

const L = 'LE_LODGE';
const G = 'LE_GARDEN';
const J = 'LE_JARDIN';
const PW = 'MatKhau@123';
const PDF = (s: string) => Buffer.from(`%PDF-1.4\n%${s}\n`);

/** Gia cố đợt 36 (Phase 137–140): nước thải + chất thải nguy hại, quỹ tip + chia theo giờ công, điều chuyển kho trong cụm, tỉ trọng kênh */
describe('Gia cố đợt 36', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let pos: Record<string, string> = {};
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    const byPos = (username: string, code: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, positions: [{ positionId: pos[code], propertyId }] }).expect(201);
    pos = Object.fromEntries(((await ctx.http().get('/api/positions').expect(200)).body as { id: string; code: string }[]).map((p) => [p.code, p.id]));
    await u('h36.mgl', 'MANAGER', L);
    await u('h36.hkl', 'HOUSEKEEPING', L);
    await u('h36.fol', 'FRONT_OFFICE', L);
    await u('h36.sal', 'SALES', L);
    await u('h36.sag', 'SALES', G);
    await u('h36.stl', 'STOREKEEPER', L);
    await u('h36.stg', 'STOREKEEPER', G);
    await u('h36.ac', 'ACCOUNTANT', null);
    await u('h36.acj', 'ACCOUNTANT', J);
    await u('h36.fnbj', 'FNB', J);
    await byPos('h36.eng', 'ENG', L);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('P137: trạm nước thải theo QCVN 14:2025, nhật ký ngày chỉ ghi thêm, vượt chuẩn mở phiếu sửa chữa; CTNH lưu tối đa 1 năm, chứng từ chuyển giao', async () => {
    const mg = await as('h36.mgl');
    const eng = await as('h36.eng');
    const hk = await as('h36.hkl');
    const bd = await bdOf(L);

    await hk.get(`/api/properties/${L}/environment`).expect(403);
    const plantBody = { code: 'HTXL-01', name: 'Trạm xử lý nước thải khu villa', kind: 'DOMESTIC', standard: 'QCVN14_2025', column: 'B', designCapacityM3: 50 };
    await eng.post(`/api/properties/${L}/wastewater-plants`).send(plantBody).expect(403);
    expect((await mg.post(`/api/properties/${L}/wastewater-plants`).send({ ...plantBody, code: 'HTXL-02', standard: 'CUSTOM', column: null, bod5Max: 20 }).expect(400)).body.message).toMatch(/giấy phép/);
    const plant = (await mg.post(`/api/properties/${L}/wastewater-plants`).send(plantBody).expect(201)).body;
    expect(plant.limits).toMatchObject({ phMin: 5, phMax: 9, bod5: 35, cod: 90, coliform: 5000 });
    await mg.post(`/api/properties/${L}/wastewater-plants`).send(plantBody).expect(409);

    // hôm qua: chỉ đo tại chỗ, không vượt
    const y = (await eng.post(`/api/wastewater-plants/${plant.id}/logs`).send({ logDate: addDays(bd, -1), dischargeM3: 30, influentPh: 7.4, effluentPh: 7.1, chemicals: [{ name: 'Chlorine', qty: 1.5, unit: 'kg' }] }).expect(201)).body;
    expect(y.exceeded).toEqual([]);
    expect((await eng.post(`/api/wastewater-plants/${plant.id}/logs`).send({ logDate: addDays(bd, -1), dischargeM3: 31 }).expect(409)).body.message).toMatch(/bản sửa/);
    await eng.post(`/api/wastewater-plants/${plant.id}/logs`).send({ logDate: addDays(bd, 1), dischargeM3: 31 }).expect(400);
    // hôm nay: có số phòng thí nghiệm thì phải có số phiếu; BOD5 vượt và lưu lượng vượt công suất
    expect((await eng.post(`/api/wastewater-plants/${plant.id}/logs`).send({ logDate: bd, dischargeM3: 60, effluentPh: 7, bod5: 52 }).expect(400)).body.code).toBe('LAB_REF_REQUIRED');
    const t = (await eng.post(`/api/wastewater-plants/${plant.id}/logs`).send({ logDate: bd, dischargeM3: 60, effluentPh: 7, bod5: 52, cod: 70, labRef: 'PKQ-2026/118' }).expect(201)).body;
    expect(t.exceeded.map((x: { parameter: string }) => x.parameter)).toEqual(['bod5', 'flow']);
    const wo = await ctx.prisma.workOrder.findUniqueOrThrow({ where: { id: t.workOrderId } });
    expect(wo).toMatchObject({ propertyId: L, kind: 'CORRECTIVE' });
    expect(wo.title).toMatch(/HTXL-01/);

    // sửa nhật ký: ghi bản sửa có lý do, bản gốc giữ nguyên
    await eng.post(`/api/wastewater-plants/${plant.id}/logs`).send({ logDate: addDays(bd, -1), dischargeM3: 32, correctsId: y.id }).expect(400);
    const fix = (await eng.post(`/api/wastewater-plants/${plant.id}/logs`).send({ logDate: addDays(bd, -1), dischargeM3: 32, effluentPh: 7.1, correctsId: y.id, correctionReason: 'Đọc nhầm đồng hồ lưu lượng ca sáng' }).expect(201)).body;
    await eng.post(`/api/wastewater-plants/${plant.id}/logs`).send({ logDate: addDays(bd, -1), dischargeM3: 33, correctsId: y.id, correctionReason: 'Sửa lần hai cho bản gốc' }).expect(409);
    await eng.post(`/api/wastewater-plants/${plant.id}/logs`).send({ logDate: addDays(bd, -1), dischargeM3: 33, correctsId: fix.id, correctionReason: 'Sửa của bản sửa thì không' }).expect(400);
    await expect(ctx.prisma.wastewaterLog.update({ where: { id: y.id }, data: { note: 'sửa lén' } })).rejects.toThrow(/APPEND_ONLY/);
    await expect(ctx.prisma.wastewaterLog.delete({ where: { id: t.id } })).rejects.toThrow(/APPEND_ONLY/);

    const ov = (await eng.get(`/api/properties/${L}/environment`).expect(200)).body;
    expect(ov.plants[0]).toMatchObject({ code: 'HTXL-01', loggedToday: true, loggedYesterday: true, openExceedances: 2 });
    expect(ov.logs.find((l: { id: string }) => l.id === y.id).superseded).toBe(true);
    const ex = ov.exceedances.find((e: { parameter: string }) => e.parameter === 'bod5');
    await eng.post(`/api/env-exceedances/${ex.id}/resolve`).send({ correctiveAction: 'ngắn' }).expect(400);
    expect((await eng.post(`/api/env-exceedances/${ex.id}/resolve`).send({ correctiveAction: 'Tăng sục khí bể hiếu khí, bổ sung vi sinh, lấy mẫu lại sau 3 ngày' }).expect(200)).body.status).toBe('RESOLVED');
    await eng.post(`/api/env-exceedances/${ex.id}/resolve`).send({ correctiveAction: 'Ghi lại lần nữa cho chắc' }).expect(409);
    await expect(ctx.prisma.envExceedance.update({ where: { id: ex.id }, data: { correctiveAction: 'sửa lén sau khi đóng' } })).rejects.toThrow(/ENV_EXCEEDANCE_LOCKED/);

    const csv = await eng.get(`/api/properties/${L}/wastewater-logs/export?month=${bd.slice(0, 7)}&format=csv`).expect(200);
    expect(csv.text).toContain('HTXL-01');
    expect(csv.text).toContain('PKQ-2026/118');

    // chất thải nguy hại
    await eng.post(`/api/properties/${L}/hazardous-waste`).send({ category: 'FLUORESCENT', wasteCode: '160106', description: 'Bóng đèn huỳnh quang hỏng', quantityKg: 12, storedFrom: addDays(bd, -340) }).expect(400);
    const m = (await eng.post(`/api/properties/${L}/hazardous-waste`).send({ category: 'FLUORESCENT', wasteCode: '16 01 06', description: 'Bóng đèn huỳnh quang hỏng thay ở khu villa', quantityKg: 12.5, unitCount: 80, storedFrom: addDays(bd, -340), storageLocation: 'Kho CTNH sau bếp' }).expect(201)).body;
    expect(m.code).toMatch(/^CTNH\d{4}-\d{4}$/);
    expect(m.state).toMatchObject({ code: 'STORED_WARN', daysLeft: 25 });
    const chk = (await mg.post(`/api/properties/${L}/environment/check`).expect(200)).body;
    expect(chk.alerts).toBeGreaterThanOrEqual(1);
    expect((await mg.post(`/api/properties/${L}/environment/check`).expect(200)).body.alerts).toBe(0);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'env.haz_alert', entityId: `${m.id}:STORED_WARN` } })).toBe(1);

    await eng.post(`/api/hazardous-waste/${m.id}/transfer`).send({ transferDate: bd, collectorName: 'Công ty môi trường X' }).expect(400);
    const tr = (await eng.post(`/api/hazardous-waste/${m.id}/transfer`).send({ transferDate: bd, collectorName: 'Công ty môi trường X', collectorLicenseNo: '1-2-3-4.056.VX', manifestNo: 'CT-2026-0042' }).expect(200)).body;
    expect(tr).toMatchObject({ status: 'TRANSFERRED', state: { code: 'COPY_PENDING' } });
    await eng.post(`/api/hazardous-waste/${m.id}/transfer`).send({ transferDate: bd, collectorName: 'Công ty khác', collectorLicenseNo: 'ABC', manifestNo: 'CT2' }).expect(409);
    await expect(ctx.prisma.hazardousWasteManifest.update({ where: { id: m.id }, data: { quantityKg: 1 } })).rejects.toThrow(/HAZWASTE_LOCKED/);
    await eng.post(`/api/hazardous-waste/${m.id}/scan`).attach('file', PDF('ctnh'), 'ctnh.pdf').expect(201);
    await eng.post(`/api/hazardous-waste/${m.id}/scan`).attach('file', PDF('ctnh lan 2'), 'ctnh2.pdf').expect(409);
    const scan = await eng.get(`/api/hazardous-waste/${m.id}/scan`).expect(200);
    expect(Buffer.from(scan.body).toString()).toContain('ctnh');
    expect((await eng.post(`/api/hazardous-waste/${m.id}/returned`).send({ returnedCopyAt: bd }).expect(200)).body.state.code).toBe('TRANSFERRED');
    await eng.post(`/api/hazardous-waste/${m.id}/returned`).send({ returnedCopyAt: bd }).expect(409);

    const m2 = (await eng.post(`/api/properties/${L}/hazardous-waste`).send({ category: 'BATTERY', wasteCode: '16 01 12', description: 'Pin khoá cửa đã thay', quantityKg: 0.8, storedFrom: bd }).expect(201)).body;
    await eng.post(`/api/hazardous-waste/${m2.id}/void`).send({ reason: 'Ghi nhầm cơ sở khác' }).expect(403);
    expect((await mg.post(`/api/hazardous-waste/${m2.id}/void`).send({ reason: 'Ghi nhầm, pin đã gộp vào lô khác' }).expect(200)).body.status).toBe('VOID');
    await expect(ctx.prisma.hazardousWasteManifest.delete({ where: { id: m2.id } })).rejects.toThrow(/HAZWASTE_LOCKED/);
  });

  it('P138: tip điện tử ghi Nợ 1121 / Có 3388; kỳ chia theo giờ công đã chấm × trọng số bộ phận, cần bảng công đã khoá; tip đích danh trả thẳng', async () => {
    const acj = await as('h36.acj');
    const fnb = await as('h36.fnbj');
    const emp = async (code: string, gradeCode: string, department: string) =>
      (await ctx.http().post(`/api/properties/${J}/employees`).send({ code, fullName: `Nhân viên ${code}`, department, position: 'Nhân viên', gradeCode, startDate: '2025-01-01' }).expect(201)).body.id as string;
    const e1 = await emp('H36-01', 'B2', 'FO');
    const e2 = await emp('H36-02', 'B4', 'HK');

    // trọng số bộ phận: lễ tân 1,5; buồng phòng 1,0
    await acj.put(`/api/properties/${J}/sc-dept-weights`).send({ weights: [{ department: 'FO', weightBp: 15000 }] }).expect(403);
    await ctx.http().put(`/api/properties/${J}/sc-dept-weights`).send({ weights: [{ department: 'FO', weightBp: 500 }] }).expect(400);
    const w = (await ctx.http().put(`/api/properties/${J}/sc-dept-weights`).send({ weights: [{ department: 'FO', weightBp: 15000 }, { department: 'HK', weightBp: 10000 }] }).expect(200)).body;
    expect(w).toEqual(expect.arrayContaining([expect.objectContaining({ department: 'FO', weightBp: 15000, configured: true })]));

    // tháng 10/2025: phí phục vụ đã chốt sổ 1.000.000; giờ công: H36-01 hai ngày 480 phút + 1 ngày vắng; H36-02 một ngày chấm tay 1 công
    const na = await ctx.prisma.nightAudit.create({ data: { propertyId: J, businessDate: new Date('2025-10-20T00:00:00Z'), status: 'COMPLETED' } });
    const folio = await ctx.prisma.folio.create({ data: { propertyId: J, label: 'Test SC H36' } });
    await ctx.prisma.folioLine.create({ data: { folioId: folio.id, propertyId: J, businessDate: new Date('2025-10-10T00:00:00Z'), department: 'ROOM', usaliDept: 'ROOMS', revenueAccount: '5113', description: 'Test', net: 20_000_000n, serviceCharge: 1_000_000n, vat: 0n, gross: 21_000_000n, serviceChargeBp: 500, vatBp: 0, nightAuditId: na.id } });
    const att = (employeeId: string, date: string, status: 'PRESENT' | 'ABSENT', workedMinutes: number, workDays: number) =>
      ctx.prisma.attendance.create({ data: { employeeId, propertyId: J, date: new Date(`${date}T00:00:00Z`), status, workedMinutes, workDays } });
    await att(e1, '2025-10-06', 'PRESENT', 480, 1);
    await att(e1, '2025-10-07', 'PRESENT', 480, 1);
    await att(e1, '2025-10-08', 'ABSENT', 0, 0);
    await att(e2, '2025-10-06', 'PRESENT', 0, 1);
    // tip điện tử tháng 10 (đã ghi sổ lúc thu): 300.000 đích danh H36-01, 200.001 không ghi người nhận
    const t1 = await ctx.prisma.guestTip.create({ data: { propertyId: J, businessDate: new Date('2025-10-12T00:00:00Z'), source: 'FNB', method: 'CARD', amount: 300_000n, employeeId: e1, recordedBy: 'test' } });
    await ctx.prisma.guestTip.create({ data: { propertyId: J, businessDate: new Date('2025-10-13T00:00:00Z'), source: 'FOLIO', method: 'VIETQR', amount: 200_001n, recordedBy: 'test' } });

    const p = (await ctx.http().post(`/api/properties/${J}/sc-periods`).send({ month: '2025-10', basis: 'HOURS' }).expect(201)).body;
    expect(p).toMatchObject({ basis: 'HOURS', pool: '1000000', tipCollected: '500001', tipPool: '200001', tipDirect: '300000' });
    const by = Object.fromEntries(p.entries.map((e: { employee: { code: string } }) => [e.employee.code, e]));
    expect(by['H36-01']).toMatchObject({ workMinutes: 960, absentDays: 1, deptWeightBp: 15000 });
    expect(by['H36-02']).toMatchObject({ workMinutes: 480, absentDays: 0, deptWeightBp: 10000 });
    // điểm 1,0 × 1,5 × 960 = 1440; 1,5 × 1,0 × 480 = 720
    expect(by['H36-01']).toMatchObject({ amount: '666667', tipAmount: '433334', tipDirect: '300000' });
    expect(by['H36-02']).toMatchObject({ amount: '333333', tipAmount: '66667', tipDirect: '0' });

    const csv = await ctx.http().get(`/api/sc-periods/${p.id}/export.csv`).expect(200);
    expect(csv.text).toContain('Giờ công');
    expect(csv.text).toContain('Tổng chịu thuế TNCN');

    expect((await ctx.http().post(`/api/sc-periods/${p.id}/approve`).expect(409)).body.code).toBe('TIMESHEET_NOT_LOCKED');
    await ctx.prisma.timesheetPeriod.create({ data: { propertyId: J, month: '2025-10', lockedAt: new Date(), lockedBy: 'test' } });
    expect((await ctx.http().post(`/api/sc-periods/${p.id}/approve`).expect(201)).body.status).toBe('APPROVED');
    const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `SC:${p.id}` }, include: { lines: true } });
    const dr = gl.lines.filter((l) => l.accountCode === '3388').reduce((a, l) => a + l.debit, 0n);
    const cr = gl.lines.filter((l) => l.accountCode === '334').reduce((a, l) => a + l.credit, 0n);
    expect(dr).toBe(1_500_001n);
    expect(cr).toBe(1_500_001n);
    expect((await ctx.prisma.guestTip.findUniqueOrThrow({ where: { id: t1.id } })).periodId).toBe(p.id);
    // tip đã chia: không huỷ, không sửa
    await ctx.http().post(`/api/guest-tips/${t1.id}/void`).send({ reason: 'Khách đòi lại tiền tip' }).expect(409);
    await expect(ctx.prisma.guestTip.update({ where: { id: t1.id }, data: { amount: 1n } })).rejects.toThrow(/TIP_LOCKED/);
    await expect(ctx.prisma.guestTip.update({ where: { id: t1.id }, data: { periodId: null } })).rejects.toThrow(/TIP_LOCKED/);

    // ghi tip hôm nay: kế toán cơ sở được, phục vụ không
    await fnb.post(`/api/properties/${J}/guest-tips`).send({ source: 'FNB', method: 'CARD', amount: '100000' }).expect(403);
    await acj.post(`/api/properties/${J}/guest-tips`).send({ source: 'FNB', method: 'CASH', amount: '100000' }).expect(400);
    await acj.post(`/api/properties/${J}/guest-tips`).send({ source: 'FNB', method: 'CARD', amount: '100000', employeeId: e1 }).expect(201);
    const tip = (await acj.post(`/api/properties/${J}/guest-tips`).send({ source: 'SPA', method: 'BANK_TRANSFER', amount: '250000', ref: 'FT2612' }).expect(201)).body;
    const tgl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `TIP:${tip.id}` }, include: { lines: true } });
    expect(tgl.lines.find((l) => l.accountCode === '1121')?.debit).toBe(250_000n);
    expect(tgl.lines.find((l) => l.accountCode === '3388')?.credit).toBe(250_000n);
    const list = (await acj.get(`/api/properties/${J}/guest-tips`).expect(200)).body;
    expect(list).toMatchObject({ total: '350000', direct: '100000' });
    await acj.post(`/api/guest-tips/${tip.id}/void`).send({ reason: 'ngắn' }).expect(400);
    await acj.post(`/api/guest-tips/${tip.id}/void`).send({ reason: 'Ghi trùng giao dịch chuyển khoản' }).expect(200);
    await acj.post(`/api/guest-tips/${tip.id}/void`).send({ reason: 'Ghi trùng giao dịch chuyển khoản' }).expect(409);
    const vgl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `TIPV:${tip.id}` }, include: { lines: true } });
    expect(vgl.lines.find((l) => l.accountCode === '3388')?.debit).toBe(250_000n);
    await expect(ctx.prisma.guestTip.delete({ where: { id: tip.id } })).rejects.toThrow(/TIP_LOCKED/);

    // kỳ chia theo ngày công giữ cách tính cũ, vẫn cộng tip của tháng
    const bd = await bdOf(J);
    const cur = (await ctx.http().post(`/api/properties/${J}/sc-periods`).send({ month: bd.slice(0, 7) }).expect(201)).body;
    expect(cur).toMatchObject({ basis: 'DAYS', tipCollected: '100000', tipDirect: '100000' });
  });

  it('P139: cơ sở cùng cụm còn hàng dư thì gợi ý điều chuyển; lập PR mua ngoài bị chặn trừ khi ghi lý do; cơ sở cho xác nhận thì lập phiếu chuyển kho', async () => {
    const ac = await as('h36.ac');
    const stl = await as('h36.stl');
    const stg = await as('h36.stg');
    const whs = (await ctx.http().get('/api/warehouses').expect(200)).body as { id: string; propertyId: string }[];
    const whL = whs.find((w) => w.propertyId === L)!;
    const whG = whs.find((w) => w.propertyId === G)!;
    const item = (await ctx.http().post('/api/stock-items').send({ code: 'H36-KEM', name: 'Kem đánh răng mini H36', unit: 'tuýp', group: 'AMENITY', inventoryAccount: '152', reorderLevel: '10' }).expect(201)).body.id as string;
    const sup = (await ctx.http().post('/api/accounting/suppliers').send({ code: 'NCC-H36', name: 'NCC đồ dùng phòng H36' }).expect(201)).body.id as string;
    const receive = (wh: string, qty: string) => ac.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: wh, description: 'Nhập kem đánh răng', payMethod: 'SUPPLIER', supplierId: sup, lines: [{ itemId: item, qty, unitPrice: '10000' }] }).expect(201);
    await receive(whG.id, '40');
    await receive(whL.id, '2');
    const pr = (qty: string, extra: object = {}) => ctx.http().post('/api/purchase-requests').send({ propertyId: L, department: 'ROOMS', lines: [{ itemId: item, qty, estPrice: '10000' }], ...extra });

    // chưa khai cụm: không gợi ý, PR không bị chặn
    expect((await stl.get(`/api/properties/${L}/stock/rebalance`).expect(200)).body.cluster).toBeNull();
    await pr('8').expect(201);

    await ctx.prisma.property.updateMany({ where: { id: { in: [L, G] } }, data: { cluster: 'CUM-H36' } });
    const sug = (await stl.get(`/api/properties/${L}/stock/rebalance`).expect(200)).body;
    expect(sug.cluster).toBe('CUM-H36');
    const row = sug.items.find((i: { item: { id: string } }) => i.item.id === item);
    expect(row).toMatchObject({ onHand: 2, reorderPoint: 10, need: 8 });
    expect(row.proposals).toEqual([expect.objectContaining({ fromPropertyId: G, fromWarehouseId: whG.id, qty: 8, reason: 'EXCESS' })]);
    expect(row.proposals[0].donor).toMatchObject({ excess: 25 });

    const blocked = (await pr('8').expect(409)).body;
    expect(blocked.code).toBe('TRANSFER_AVAILABLE');
    expect(blocked.items[0]).toMatchObject({ itemId: item, transferable: 8 });
    await pr('8', { transferOverrideReason: 'ngắn' }).expect(400);
    const ok = (await pr('8', { transferOverrideReason: 'Cần hàng gấp trong ngày, xe chuyển kho chiều mai mới chạy' }).expect(201)).body;
    const saved = await ctx.prisma.purchaseRequest.findUniqueOrThrow({ where: { id: ok.id } });
    expect(saved.transferOverrideBy).toBe('admin');
    expect(saved.transferCheck).toEqual([expect.objectContaining({ itemId: item, transferable: 8 })]);

    const body = { toPropertyId: L, toWarehouseId: whL.id, fromWarehouseId: whG.id, itemId: item, qty: '8', reason: 'EXCESS' };
    await stg.post('/api/stock-transfer-proposals').send(body).expect(403);
    expect((await stl.post('/api/stock-transfer-proposals').send({ ...body, qty: '30' }).expect(409)).body.code).toBe('OVER_TRANSFERABLE');
    expect((await stl.post('/api/stock-transfer-proposals').send({ ...body, reason: 'NEAR_EXPIRY' }).expect(409)).body.code).toBe('OVER_TRANSFERABLE');
    const prop = (await stl.post('/api/stock-transfer-proposals').send(body).expect(201)).body;
    expect(prop.code).toMatch(/^DC\d{4}-\d{4}$/);
    // đã có đề xuất chờ: gợi ý không lặp lại phần đó
    expect((await stl.get(`/api/properties/${L}/stock/rebalance`).expect(200)).body.items.find((i: { item: { id: string } }) => i.item.id === item)).toMatchObject({ pendingTransfer: 8, need: 0, proposals: [] });

    await stl.post(`/api/stock-transfer-proposals/${prop.id}/accept`).expect(403);
    const acc = (await stg.post(`/api/stock-transfer-proposals/${prop.id}/accept`).expect(200)).body;
    expect(acc.status).toBe('ACCEPTED');
    await stg.post(`/api/stock-transfer-proposals/${prop.id}/accept`).expect(409);
    const doc = await ctx.prisma.stockDoc.findUniqueOrThrow({ where: { id: acc.stockDocId } });
    expect(doc).toMatchObject({ type: 'TRANSFER', warehouseId: whG.id, toWarehouseId: whL.id, propertyId: G });
    const bal = async (wh: string) => Number((await ctx.prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_itemId: { warehouseId: wh, itemId: item } } })).qty);
    expect(await bal(whG.id)).toBe(32);
    expect(await bal(whL.id)).toBe(10);
    await expect(ctx.prisma.stockTransferProposal.update({ where: { id: prop.id }, data: { qty: 1 } })).rejects.toThrow(/TRANSFER_PROPOSAL_LOCKED/);

    // từ chối có lý do; huỷ đề xuất của chính mình
    const p2 = (await stl.post('/api/stock-transfer-proposals').send({ ...body, qty: '1' }).expect(201)).body;
    await stg.post(`/api/stock-transfer-proposals/${p2.id}/decline`).send({ reason: 'x' }).expect(400);
    expect((await stg.post(`/api/stock-transfer-proposals/${p2.id}/decline`).send({ reason: 'Đang giữ cho đoàn tuần sau' }).expect(200)).body.status).toBe('DECLINED');
    const p3 = (await stl.post('/api/stock-transfer-proposals').send({ ...body, qty: '1' }).expect(201)).body;
    await stg.post(`/api/stock-transfer-proposals/${p3.id}/cancel`).expect(403);
    expect((await stl.post(`/api/stock-transfer-proposals/${p3.id}/cancel`).expect(200)).body.status).toBe('CANCELLED');
    const list = (await stg.get(`/api/properties/${G}/stock-transfer-proposals?status=ALL`).expect(200)).body;
    expect(list.map((r: { status: string }) => r.status).sort()).toEqual(['ACCEPTED', 'CANCELLED', 'DECLINED']);
  });

  it('P140: một OTA vượt 40% hoặc trực tiếp + doanh nghiệp dưới 25% doanh thu phòng thì mở cảnh báo; quản lý ghi kế hoạch; hết vượt thì tự đóng', async () => {
    process.env.CHANNEL_MIX_MIN_ROOM_NIGHTS = '5';
    const fo = await as('h36.fol');
    const mg = await as('h36.mgl');
    const sal = await as('h36.sal');
    const sag = await as('h36.sag');
    const bd = await bdOf(L);
    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: L, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true } }, orderBy: { number: 'asc' }, take: 3 });
    expect(rooms.length).toBe(3);
    const book = (i: number, channel: string, from: number, nights: number, rate: string, segment?: string) =>
      fo.post('/api/reservations').send({ propertyId: L, guest: { fullName: `Khách kênh ${i}` }, checkIn: addDays(bd, from), checkOut: addDays(bd, from + nights), channel, ...(segment ? { segment } : {}), rooms: [{ roomId: rooms[i].id, ratePerNight: rate }] }).expect(201);
    await book(0, 'Booking.com', 40, 5, '2000000'); // 10 triệu
    await book(1, 'Agoda', 40, 2, '1000000'); // 2 triệu
    await book(2, 'DIRECT', 40, 2, '1000000'); // 2 triệu (ngoài 60 ngày tới: không tính)
    await book(2, 'Agoda', 61, 3, '5000000');

    await fo.get(`/api/properties/${L}/channel-mix`).expect(403);
    await sag.get(`/api/properties/${L}/channel-mix`).expect(403);
    const r1 = (await sal.post(`/api/properties/${L}/channel-mix/run`).expect(201)).body;
    expect(r1.opened).toBe(2);
    const board = (await mg.get(`/api/properties/${L}/channel-mix`).expect(200)).body;
    expect(board.thresholds).toEqual({ otaMaxBp: 4000, directMinBp: 2500, minRoomNights: 5 });
    const fwd = board.windows.find((w: { window: string }) => w.window === 'FORWARD_60');
    expect(fwd).toMatchObject({ total: '14000000', roomNights: 9, evaluated: true, directBp: 1428, topOta: { channel: 'Booking.com', bp: 7142 } });
    expect(board.windows.find((w: { window: string }) => w.window === 'TRAILING_30').evaluated).toBe(false);
    expect(board.alerts.map((a: { key: string }) => a.key).sort()).toEqual(['FORWARD_60:DIRECT_LOW:-', 'FORWARD_60:OTA_CONCENTRATION:Booking.com']);
    expect(board.history).toEqual(expect.arrayContaining([expect.objectContaining({ snapshotDate: bd, window: 'FORWARD_60', directBp: 1428, topOta: 'Booking.com' })]));

    // chạy lại cùng ngày: không mở trùng
    expect((await sal.post(`/api/properties/${L}/channel-mix/run`).expect(201)).body).toMatchObject({ opened: 0, resolved: 0 });
    const ota = board.alerts.find((a: { kind: string }) => a.kind === 'OTA_CONCENTRATION');
    await sal.post(`/api/channel-concentration-alerts/${ota.id}/ack`).send({ note: 'ngắn' }).expect(400);
    await sag.post(`/api/channel-concentration-alerts/${ota.id}/ack`).send({ note: 'Không phải cơ sở của tôi nhưng thử ghi' }).expect(403);
    expect((await mg.post(`/api/channel-concentration-alerts/${ota.id}/ack`).send({ note: 'Mở ưu đãi web trực tiếp 10%, gửi báo giá cho 3 công ty' }).expect(201)).body).toMatchObject({ status: 'ACKNOWLEDGED', ackBy: 'h36.mgl' });
    await mg.post(`/api/channel-concentration-alerts/${ota.id}/ack`).send({ note: 'Ghi lại lần hai cho chắc chắn' }).expect(409);

    // thêm khách doanh nghiệp 20 triệu: Booking.com còn 29%, trực tiếp + doanh nghiệp 65% → hai cảnh báo tự đóng
    await book(1, 'CORPORATE', 45, 10, '2000000', 'Corporate');
    const r2 = (await sal.post(`/api/properties/${L}/channel-mix/run`).expect(201)).body;
    expect(r2).toMatchObject({ opened: 0, resolved: 2 });
    const after = (await mg.get(`/api/properties/${L}/channel-mix`).expect(200)).body;
    const fwd2 = after.windows.find((w: { window: string }) => w.window === 'FORWARD_60');
    expect(fwd2.breaches).toEqual([]);
    expect(fwd2.rows.find((r: { group: string }) => r.group === 'CORPORATE')).toMatchObject({ channel: 'Doanh nghiệp', revenue: '20000000' });
    expect(after.alerts.every((a: { status: string }) => a.status === 'RESOLVED')).toBe(true);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'rm.channel_mix_scan', propertyId: L } })).toBe(2);
    expect(await ctx.prisma.channelMixSnapshot.count({ where: { propertyId: L } })).toBe(2);
    delete process.env.CHANNEL_MIX_MIN_ROOM_NIGHTS;
  });
});
