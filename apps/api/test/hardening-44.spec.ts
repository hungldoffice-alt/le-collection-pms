import { addDays, toDbDate } from '@lc/shared';
import { HrAlertService } from '../src/hr/hr-alert.service';
import { client, login, makeApp } from './helpers';

const G = 'LE_GARDEN';
const L = 'LE_LODGE';
const PW = 'MatKhau@123';
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/** Gia cố đợt 44 (Phase 169–172): giấy sức khoẻ / ATTP, người trực an toàn theo ca, phiếu an toàn hoá chất + đồ bảo hộ, sổ tai nạn lao động */
describe('Gia cố đợt 44', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let today: string;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const emps: Record<string, string> = {};
  const scan = () => ctx.app.get(HrAlertService).scan(new Date(), G);
  const alerts = (kind: string) => ctx.prisma.hrAlert.findMany({ where: { propertyId: G, kind } });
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
    today = todayVN();
    const u = (username: string, role: string, propertyId = G) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h44.hr', 'HR');
    await u('h44.hr2', 'HR');
    await u('h44.mg', 'MANAGER');
    await u('h44.fo', 'FRONT_OFFICE');
    await u('h44.hk', 'HOUSEKEEPING');
    await u('h44.st', 'STOREKEEPER');
    const grade = await ctx.prisma.scGrade.findFirstOrThrow();
    const emp = async (code: string, department: string, propertyId = G) =>
      (emps[code] = (await ctx.prisma.employee.create({ data: { code, fullName: `NV ${code}`, propertyId, department, position: department, gradeId: grade.id, startDate: new Date('2025-01-01T00:00:00Z') } })).id);
    await emp('H44K1', 'KITCHEN');
    await emp('H44K2', 'KITCHEN');
    await emp('H44S1', 'SPA');
    await emp('H44F1', 'FO');
    await emp('H44E1', 'ENG');
    await emp('H44E2', 'SEC');
    await emp('H44E3', 'SEC');
    await emp('H44L1', 'LAUNDRY');
    await emp('H44X1', 'ENG', L);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('P169: giấy khám sức khoẻ / tập huấn ATTP theo bộ phận, hạn mặc định, chưa đủ sức khoẻ, thu hồi có lý do, cảnh báo trước 30 ngày', async () => {
    const hr = await as('h44.hr');
    const before = (await hr.get(`/api/properties/${G}/hse/certificates`).expect(200)).body;
    const row = (code: string, body = before) => body.rows.find((r: { code: string }) => r.code === code);
    expect(row('H44K1').required).toEqual(['HEALTH_CHECK', 'FOOD_SAFETY']);
    expect(row('H44K1').problems).toEqual(['HEALTH_CHECK', 'FOOD_SAFETY']);
    expect(row('H44S1').required).toEqual(['HEALTH_CHECK']);
    expect(row('H44F1').required).toEqual([]);
    await (await as('h44.hk')).get(`/api/properties/${G}/hse/certificates`).expect(403);
    await (await as('h44.fo')).post('/api/hse/certificates').send({ employeeId: emps.H44K1, kind: 'FOOD_SAFETY', issuedOn: today }).expect(403);

    const issued = addDays(today, -10);
    await hr.post('/api/hse/certificates').send({ employeeId: emps.H44K1, kind: 'HEALTH_CHECK', issuedOn: issued }).expect(400);
    await hr.post('/api/hse/certificates').send({ employeeId: emps.H44K1, kind: 'HEALTH_CHECK', issuedOn: addDays(today, 1), result: 'FIT' }).expect(400);
    await hr.post('/api/hse/certificates').send({ employeeId: emps.H44E1, kind: 'FIRE_WARDEN', issuedOn: issued }).expect(400);
    const hc = (await hr.post('/api/hse/certificates').send({ employeeId: emps.H44K1, kind: 'HEALTH_CHECK', issuedOn: issued, result: 'FIT', issuer: 'Phòng khám đa khoa' }).expect(201)).body;
    // khám sức khoẻ không ghi hạn: mặc định 12 tháng
    const y = Number(issued.slice(0, 4)) + 1;
    expect(hc.expiresOn).toBe(addDays(`${y}${issued.slice(4)}`, -1));
    await hr.post('/api/hse/certificates').send({ employeeId: emps.H44K1, kind: 'FOOD_SAFETY', issuedOn: addDays(today, -1000), expiresOn: addDays(today, 20), certificateNo: 'ATTP-01' }).expect(201);
    const unfit = (await hr.post('/api/hse/certificates').send({ employeeId: emps.H44K2, kind: 'HEALTH_CHECK', issuedOn: issued, result: 'UNFIT' }).expect(201)).body;
    expect(unfit.warning).toContain('chưa đủ sức khoẻ');

    const after = (await hr.get(`/api/properties/${G}/hse/certificates`).expect(200)).body;
    expect(row('H44K1', after).cells.HEALTH_CHECK.status).toBe('VALID');
    expect(row('H44K1', after).cells.FOOD_SAFETY.status).toBe('EXPIRING');
    expect(row('H44K1', after).problems).toEqual([]);
    expect(row('H44K2', after).cells.HEALTH_CHECK.status).toBe('UNFIT');

    // thu hồi giấy ghi nhầm: cần lý do; đã thu hồi thì giấy cũ không tính
    await hr.post(`/api/hse/certificates/${unfit.id}/revoke`).send({ reason: 'x' }).expect(400);
    await hr.post(`/api/hse/certificates/${unfit.id}/revoke`).send({ reason: 'Ghi nhầm người, khám lại tuần sau' }).expect(201);
    expect(row('H44K2', (await hr.get(`/api/properties/${G}/hse/certificates`).expect(200)).body).cells.HEALTH_CHECK.status).toBe('MISSING');
    expect(await dbError(`UPDATE hse_certificates SET expires_on = expires_on + 365 WHERE id = '${hc.id}'`)).toContain('HSE_LOCKED');
    expect(await dbError(`DELETE FROM hse_certificates WHERE id = '${hc.id}'`)).toContain('APPEND_ONLY');
    const hist = (await hr.get(`/api/hse/employees/${emps.H44K2}/certificates`).expect(200)).body;
    expect(hist.rows).toHaveLength(1);
    expect(hist.rows[0].revokeReason).toContain('Ghi nhầm');

    await scan();
    expect((await alerts('HSE_CERT_EXPIRING')).some((a) => a.employeeId === emps.H44K1 && a.title.includes('an toàn thực phẩm'))).toBe(true);
    const missing = await alerts('HSE_CERT_MISSING');
    expect(missing.some((a) => a.employeeId === emps.H44K2)).toBe(true);
    expect(missing.some((a) => a.employeeId === emps.H44S1)).toBe(true);
    expect(missing.some((a) => a.employeeId === emps.H44F1)).toBe(false);
    // quét lại không tạo trùng
    const n = await ctx.prisma.hrAlert.count({ where: { propertyId: G } });
    await scan();
    expect(await ctx.prisma.hrAlert.count({ where: { propertyId: G } })).toBe(n);
  });

  it('P170: ca đã xếp người thiếu người có chứng chỉ trực PCCC / cứu hộ (theo khung giờ), chứng chỉ hết hạn không tính, sổ diễn tập chỉ thêm, cảnh báo quản lý', async () => {
    const hr = await as('h44.hr');
    const mg = await as('h44.mg');
    const d = addDays(today, 1);
    const morning = await ctx.prisma.shift.create({ data: { code: 'H44M', propertyId: G, name: 'Ca sáng H44', startTime: '06:00', endTime: '14:00' } });
    const night = await ctx.prisma.shift.create({ data: { code: 'H44N', propertyId: G, name: 'Ca đêm H44', startTime: '22:00', endTime: '06:00' } });
    for (const [code, shiftId] of [['H44E1', morning.id], ['H44E2', morning.id], ['H44E3', night.id]] as const) {
      await ctx.prisma.rosterEntry.create({ data: { employeeId: emps[code], date: toDbDate(d), kind: 'SHIFT', shiftId } });
    }
    await hr.post('/api/hse/certificates').send({ employeeId: emps.H44E1, kind: 'FIRE_WARDEN', issuedOn: addDays(today, -100), expiresOn: addDays(today, 900), certificateNo: 'PCCC-7' }).expect(201);
    // chứng chỉ cứu hộ đã hết hạn hôm qua: không tính cho ca ngày mai
    await hr.post('/api/hse/certificates').send({ employeeId: emps.H44E2, kind: 'LIFEGUARD', issuedOn: addDays(today, -700), expiresOn: addDays(today, -1) }).expect(201);

    await hr.post(`/api/properties/${G}/hse/coverage-rules`).send({ role: 'LIFEGUARD', minPerShift: 1, windowStart: '06:00', isActive: true }).expect(400);
    await (await as('h44.fo')).post(`/api/properties/${G}/hse/coverage-rules`).send({ role: 'FIRE_WARDEN', minPerShift: 1, isActive: true }).expect(403);
    await hr.post(`/api/properties/${G}/hse/coverage-rules`).send({ role: 'FIRE_WARDEN', minPerShift: 1, windowStart: null, windowEnd: null, isActive: true }).expect(201);
    await hr.post(`/api/properties/${G}/hse/coverage-rules`).send({ role: 'LIFEGUARD', minPerShift: 1, windowStart: '06:00', windowEnd: '19:00', isActive: true }).expect(201);

    const board = (await mg.get(`/api/properties/${G}/hse/coverage?from=${today}&days=3`).expect(200)).body;
    const cell = (shiftId: string, role: string) => board.cells.find((c: { date: string; shiftId: string; role: string }) => c.date === d && c.shiftId === shiftId && c.role === role);
    expect(cell(morning.id, 'FIRE_WARDEN')).toMatchObject({ required: 1, covered: 1, rostered: 2 });
    expect(cell(morning.id, 'LIFEGUARD')).toMatchObject({ required: 1, covered: 0 });
    expect(cell(night.id, 'FIRE_WARDEN')).toMatchObject({ required: 1, covered: 0 });
    expect(cell(night.id, 'LIFEGUARD')).toBeUndefined();
    expect(board.people.some((p: { code: string; role: string }) => p.code === 'H44E1' && p.role === 'FIRE_WARDEN')).toBe(true);
    expect(board.people.some((p: { code: string }) => p.code === 'H44E2')).toBe(false);

    // diễn tập: ít nhất 2 người, không ghi ngày tương lai; sổ chỉ thêm
    const drill = { kind: 'FIRE_EVACUATION', heldOn: addDays(today, -3), durationMin: 45, participantIds: [emps.H44E1, emps.H44E2, emps.H44E3], scenario: 'Cháy kho vải tầng trệt, sơ tán khách khu villa', authorityPresent: true };
    await hr.post(`/api/properties/${G}/hse/drills`).send({ ...drill, participantIds: [emps.H44E1] }).expect(400);
    await hr.post(`/api/properties/${G}/hse/drills`).send({ ...drill, heldOn: addDays(today, 2) }).expect(400);
    const dr = (await hr.post(`/api/properties/${G}/hse/drills`).send(drill).expect(201)).body;
    expect(await dbError(`UPDATE safety_drills SET duration_min = 10 WHERE id = '${dr.id}'`)).toContain('APPEND_ONLY');
    const drills = (await mg.get(`/api/properties/${G}/hse/coverage`).expect(200)).body.drills;
    expect(drills.find((x: { kind: string }) => x.kind === 'FIRE_EVACUATION').state).toBe('OK');
    expect(drills.find((x: { kind: string }) => x.kind === 'WATER_RESCUE').state).toBe('NEVER');

    await scan();
    const gaps = await alerts('SAFETY_COVERAGE_GAP');
    expect(gaps.filter((a) => (a.detail as { shiftId: string }).shiftId === morning.id && (a.detail as { role: string }).role === 'LIFEGUARD')).toHaveLength(1);
    expect(gaps.filter((a) => (a.detail as { shiftId: string }).shiftId === night.id)).toHaveLength(1);
    expect((await alerts('SAFETY_DRILL_DUE')).some((a) => (a.detail as { kind: string }).kind === 'WATER_RESCUE')).toBe(true);
    const bell = (await mg.get(`/api/properties/${G}/inbox`).expect(200)).body.items;
    const gapItem = bell.find((i: { key: string }) => i.key === 'hse-gap');
    expect(gapItem.category).toBe('URGENT');
    expect(gapItem.count).toBeGreaterThanOrEqual(2);
  });

  it('P171: phiếu SDS cho hoá chất trong kho, ăn mòn phải có đồ bảo hộ, bảng đồ bảo hộ theo bộ phận, sổ cấp phát, ngừng phiếu có lý do', async () => {
    const hk = await as('h44.hk');
    const item = await ctx.prisma.stockItem.create({ data: { code: 'H44-CHLORINE', name: 'Clo viên hồ bơi H44', unit: 'kg', group: 'CLEANING' } });
    const wh = await ctx.prisma.warehouse.findFirstOrThrow({ where: { propertyId: G } });
    await ctx.prisma.stockBalance.upsert({ where: { warehouseId_itemId: { warehouseId: wh.id, itemId: item.id } }, update: { qty: 25 }, create: { warehouseId: wh.id, itemId: item.id, qty: 25 } });
    const b0 = (await hk.get(`/api/properties/${G}/hse/chemicals`).expect(200)).body;
    expect(b0.unlisted.some((x: { code: string }) => x.code === 'H44-CHLORINE')).toBe(true);

    const sds = { stockItemId: item.id, name: 'Clo viên TCCA 90%', supplier: 'NCC hoá chất', hazards: ['CORROSIVE', 'OXIDIZER', 'ENVIRONMENT'], areas: ['POOL', 'LAUNDRY'], ppe: ['CHEMICAL_GLOVES', 'GOGGLES'], sdsRef: 'Tủ hồ sơ kỹ thuật, SDS-CLO-2024', revisionDate: addDays(today, -1300), firstAid: 'Rửa mắt bằng nước sạch 15 phút' };
    await hk.post(`/api/properties/${G}/hse/sds`).send({ ...sds, ppe: [] }).expect(400);
    await hk.post(`/api/properties/${G}/hse/sds`).send({ ...sds, areas: [] }).expect(400);
    await (await as('h44.fo')).post(`/api/properties/${G}/hse/sds`).send(sds).expect(403);
    const s = (await hk.post(`/api/properties/${G}/hse/sds`).send(sds).expect(201)).body;
    expect((await hk.post(`/api/properties/${G}/hse/sds`).send(sds).expect(400)).body.code).toBe('HSE_SDS_EXISTS');

    const b1 = (await hk.get(`/api/properties/${G}/hse/chemicals`).expect(200)).body;
    expect(b1.unlisted.some((x: { code: string }) => x.code === 'H44-CHLORINE')).toBe(false);
    expect(b1.sheets.find((x: { id: string }) => x.id === s.id).review.due).toBe(true);
    const ppe = (code: string, body = b1) => body.ppe.find((r: { code: string }) => r.code === code);
    expect(ppe('H44E1').items.map((i: { type: string; state: string }) => `${i.type}:${i.state}`)).toEqual(['CHEMICAL_GLOVES:NEVER', 'GOGGLES:NEVER']);
    expect(ppe('H44L1').missing).toBe(2);
    expect(ppe('H44F1')).toBeUndefined();

    const issue = { employeeId: emps.H44E1, issuedOn: today, items: [{ ppeType: 'CHEMICAL_GLOVES', qty: 2, size: 'L' }], signed: true };
    await hk.post(`/api/properties/${G}/hse/ppe`).send({ ...issue, items: [issue.items[0], issue.items[0]] }).expect(400);
    await hk.post(`/api/properties/${G}/hse/ppe`).send({ ...issue, employeeId: emps.H44X1 }).expect(400);
    await (await as('h44.fo')).post(`/api/properties/${G}/hse/ppe`).send(issue).expect(403);
    await (await as('h44.st')).post(`/api/properties/${G}/hse/ppe`).send(issue).expect(201);
    const b2 = (await hk.get(`/api/properties/${G}/hse/chemicals`).expect(200)).body;
    expect(ppe('H44E1', b2).items.find((i: { type: string }) => i.type === 'CHEMICAL_GLOVES').state).toBe('OK');
    expect(ppe('H44E1', b2).missing).toBe(1);
    const row = await ctx.prisma.ppeIssue.findFirstOrThrow({ where: { employeeId: emps.H44E1 } });
    expect(await dbError(`DELETE FROM ppe_issues WHERE id = '${row.id}'`)).toContain('APPEND_ONLY');

    await scan();
    expect((await alerts('SDS_REVIEW_DUE')).some((a) => a.title.includes('Clo viên'))).toBe(true);
    expect((await alerts('PPE_DUE')).length).toBe(1);

    await hk.post(`/api/hse/sds/${s.id}/withdraw`).send({ reason: 'x' }).expect(400);
    await hk.post(`/api/hse/sds/${s.id}/withdraw`).send({ reason: 'Nhà cung cấp gửi bản 2026' }).expect(201);
    expect(await dbError(`UPDATE chemical_sds SET name = 'Đổi tên' WHERE id = '${s.id}'`)).toContain('HSE_LOCKED');
    const b3 = (await hk.get(`/api/properties/${G}/hse/chemicals`).expect(200)).body;
    expect(b3.unlisted.some((x: { code: string }) => x.code === 'H44-CHLORINE')).toBe(true);
  });

  it('P172: mọi nhân viên báo sự cố, chỉ xem báo cáo của mình; điều tra nguyên nhân gốc, hành động có người khác xác nhận, việc theo mức độ, đóng sổ khoá; thống kê kỳ', async () => {
    const fo = await as('h44.fo');
    const mg = await as('h44.mg');
    const hr = await as('h44.hr2');
    const at = new Date(Date.now() - 2 * 3600_000).toISOString();
    const year = today.slice(0, 4);
    const nm = (await fo.post('/api/hse/incidents').send({ propertyId: G, kind: 'NEAR_MISS', occurredAt: at, location: 'Hành lang khu bếp', description: 'Sàn ướt không có biển cảnh báo, suýt trượt ngã', anonymous: true }).expect(201)).body;
    expect(nm.code).toMatch(new RegExp(`^AT-${year}-\\d{4}$`));
    await fo.post('/api/hse/incidents').send({ propertyId: G, kind: 'INJURY', occurredAt: at, location: 'Bếp', description: 'Bỏng tay khi bê nồi nước dùng' }).expect(400);
    await fo.post('/api/hse/incidents').send({ propertyId: G, kind: 'INJURY', severity: 'MINOR', occurredAt: at, location: 'Bếp', description: 'Bỏng tay khi bê nồi nước dùng', anonymous: true }).expect(400);
    const inj = (await (await as('h44.hk')).post('/api/hse/incidents').send({ propertyId: G, kind: 'INJURY', severity: 'SERIOUS', occurredAt: at, location: 'Phòng giặt', description: 'Hai nhân viên bị bỏng hoá chất khi pha nước tẩy', injuredCount: 2, injuredEmployeeIds: [emps.H44L1] }).expect(201)).body;
    // nhân viên thường không ghi được tên người bị nạn
    const raw = await ctx.prisma.safetyIncident.findUniqueOrThrow({ where: { id: inj.id } });
    expect(raw).toMatchObject({ injuredCount: 2, injuredEmployeeIds: [], daysLost: 0, status: 'OPEN' });
    expect((await alerts('SAFETY_INCIDENT_SERIOUS')).some((a) => a.title.startsWith(inj.code))).toBe(true);

    const mine = (await fo.get(`/api/properties/${G}/hse/incidents`).expect(200)).body;
    expect(mine.canManage).toBe(false);
    expect(mine.rows.map((r: { id: string }) => r.id)).toEqual([nm.id]);
    await fo.get(`/api/hse/incidents/${inj.id}`).expect(403);
    expect((await fo.get(`/api/hse/incidents/${nm.id}`).expect(200)).body.rootCause).toBeUndefined();
    await fo.post(`/api/hse/incidents/${inj.id}/investigate`).send({ rootCause: 'x'.repeat(30), rootCauseCategory: 'PROCESS' }).expect(403);

    await mg.post(`/api/hse/incidents/${inj.id}/investigate`).send({ rootCause: 'ngắn', rootCauseCategory: 'PROCESS' }).expect(400);
    const v = (await mg.post(`/api/hse/incidents/${inj.id}/investigate`).send({ rootCause: 'Pha hoá chất tẩy đậm đặc không đeo kính, không có bảng hướng dẫn tỉ lệ pha', rootCauseCategory: 'PROCESS', daysLost: 5, injuredEmployeeIds: [emps.H44L1, emps.H44E1] }).expect(201)).body;
    expect(v.status).toBe('INVESTIGATING');
    expect(v.duties.map((x: { item: string }) => x.item)).toEqual(['FIRST_AID', 'MEDICAL_COSTS', 'SALARY_DURING_TREATMENT', 'INVESTIGATION_MINUTES', 'AUTHORITY_NOTIFIED', 'SI_CLAIM', 'COMPENSATION']);
    expect(v.injured).toEqual(['H44L1 NV H44L1', 'H44E1 NV H44E1']);
    expect((await mg.post(`/api/hse/incidents/${inj.id}/close`).send({ closeNote: 'Đã xử lý xong toàn bộ' }).expect(409)).body.code).toBe('HSE_CLOSE_BLOCKED');

    await mg.post(`/api/hse/incidents/${inj.id}/actions`).send({ kind: 'CORRECTIVE', description: 'Dán bảng tỉ lệ pha hoá chất tại phòng giặt', owner: 'Trưởng xưởng giặt', dueDate: addDays(today, -1) }).expect(400);
    const a = (await mg.post(`/api/hse/incidents/${inj.id}/actions`).send({ kind: 'CORRECTIVE', description: 'Dán bảng tỉ lệ pha hoá chất tại phòng giặt', owner: 'Trưởng xưởng giặt', dueDate: addDays(today, 3) }).expect(201)).body;
    await mg.post(`/api/hse/incident-actions/${a.id}/verify`).expect(409);
    await mg.post(`/api/hse/incident-actions/${a.id}/done`).send({ note: 'Đã dán bảng, ảnh lưu hồ sơ' }).expect(201);
    expect((await mg.post(`/api/hse/incident-actions/${a.id}/verify`).expect(403)).body.code).toBe('HSE_SELF_VERIFY');
    await hr.post(`/api/hse/incident-actions/${a.id}/verify`).expect(201);
    await mg.post(`/api/hse/incidents/${nm.id}/duties`).send({ item: 'FIRST_AID' }).expect(400);
    for (const item of v.duties.map((x: { item: string }) => x.item)) await hr.post(`/api/hse/incidents/${inj.id}/duties`).send({ item, note: 'Có hồ sơ' }).expect(201);
    const closed = (await mg.post(`/api/hse/incidents/${inj.id}/close`).send({ closeNote: 'Đủ hồ sơ, đã khắc phục và huấn luyện lại' }).expect(201)).body;
    expect(closed).toMatchObject({ status: 'CLOSED', blockers: [] });
    expect((await mg.post(`/api/hse/incidents/${inj.id}/actions`).send({ kind: 'PREVENTIVE', description: 'Huấn luyện lại định kỳ', owner: 'HR', dueDate: addDays(today, 30) }).expect(409)).body.code).toBe('HSE_LOCKED');
    expect(await dbError(`UPDATE safety_incidents SET days_lost = 0 WHERE id = '${inj.id}'`)).toContain('HSE_LOCKED');

    // suýt xảy ra: không có hành động thì phải ghi lý do
    await mg.post(`/api/hse/incidents/${nm.id}/investigate`).send({ rootCause: 'Lau sàn giờ cao điểm, chưa có biển cảnh báo sàn ướt', rootCauseCategory: 'ENVIRONMENT' }).expect(201);
    await mg.post(`/api/hse/incidents/${nm.id}/close`).send({ closeNote: 'Đã nhắc ca lau sàn' }).expect(409);
    await mg.post(`/api/hse/incidents/${nm.id}/close`).send({ closeNote: 'Đã nhắc ca lau sàn', noActionReason: 'Đã có sẵn biển cảnh báo, chỉ nhắc nhân viên dùng' }).expect(201);

    // hành động quá hạn: cảnh báo một lần
    const open = (await fo.post('/api/hse/incidents').send({ propertyId: G, kind: 'UNSAFE_CONDITION', occurredAt: at, location: 'Cầu thang kỹ thuật', description: 'Tay vịn cầu thang lỏng, có thể gãy' }).expect(201)).body;
    const late = (await mg.post(`/api/hse/incidents/${open.id}/actions`).send({ kind: 'CORRECTIVE', description: 'Hàn lại tay vịn cầu thang', owner: 'Kỹ thuật', dueDate: today }).expect(201)).body;
    await ctx.prisma.$executeRawUnsafe(`UPDATE safety_incident_actions SET due_date = due_date - 2 WHERE id = '${late.id}'`);
    await scan();
    expect((await alerts('HSE_ACTION_OVERDUE')).filter((x) => x.refKey === `HSE_ACTION_OVERDUE:${late.id}`)).toHaveLength(1);
    const bell = (await mg.get(`/api/properties/${G}/inbox`).expect(200)).body.items;
    expect(bell.find((i: { key: string }) => i.key === 'hse-incidents')).toMatchObject({ count: 1 });

    const rep = (await hr.get(`/api/properties/${G}/hse/incident-report?year=${year}&half=FY`).expect(200)).body;
    expect(rep).toMatchObject({ lti: 1, injured: 2, daysLost: 5 });
    expect(rep.byKind).toMatchObject({ INJURY: 1, NEAR_MISS: 1, UNSAFE_CONDITION: 1 });
    expect(rep.bySeverity.SERIOUS).toBe(1);
    expect(rep.period.dueOn).toBe(`${Number(year) + 1}-01-10`);
    await fo.get(`/api/properties/${G}/hse/incident-report?year=${year}&half=FY`).expect(403);
  });
});
