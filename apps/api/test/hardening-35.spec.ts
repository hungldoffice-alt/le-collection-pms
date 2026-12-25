import { addDays, fromDbDate, pitConfig } from '@lc/shared';
import { LedgerService } from '../src/accounting/ledger.service';
import { AffiliatesService } from '../src/affiliates/affiliates.service';
import { client, login, makeApp } from './helpers';

const B = 'LE_BOUTIQUE';
const G = 'LE_GARDEN';
const L = 'LE_LODGE';
const PW = 'MatKhau@123';
const PDF = (s: string) => Buffer.from(`%PDF-1.4\n%${s}\n`);

/** Gia cố đợt 35 (Phase 133–136): hồ sơ sự cố khách niêm phong, hoa hồng cộng tác viên + khấu trừ TNCN, chặn giá mua bất thường, khoá sổ năm */
describe('Gia cố đợt 35', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let pos: Record<string, string> = {};
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    const byPos = (username: string, code: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, positions: [{ positionId: pos[code], propertyId }] }).expect(201);
    pos = Object.fromEntries(((await ctx.http().get('/api/positions').expect(200)).body as { id: string; code: string }[]).map((p) => [p.code, p.id]));
    await u('h35.ac', 'ACCOUNTANT', null);
    await u('h35.fol', 'FRONT_OFFICE', L);
    await u('h35.mgl', 'MANAGER', L);
    await u('h35.mgg', 'MANAGER', G);
    await u('h35.hkl', 'HOUSEKEEPING', L);
    await u('h35.hkg', 'HOUSEKEEPING', G);
    await u('h35.vwl', 'VIEWER', L);
    await u('h35.sal', 'SALES', L);
    await byPos('h35.legal', 'LEGAL', L);
    await byPos('h35.fc', 'FC', null);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('P133: hồ sơ sự cố nháp → nộp thì niêm phong; chỉ quản lý, pháp chế, quản trị xem toàn văn; mỗi lần xem ghi nhật ký; bổ sung bằng phụ lục', async () => {
    const fo = await as('h35.fol');
    const mg = await as('h35.mgl');
    const mgg = await as('h35.mgg');
    const hk = await as('h35.hkl');
    const hkg = await as('h35.hkg');
    const vw = await as('h35.vwl');
    const legal = await as('h35.legal');

    await hkg.post(`/api/properties/${L}/liability-incidents`).send({ zone: 'POOL' }).expect(403);
    await vw.post(`/api/properties/${L}/liability-incidents`).send({ zone: 'POOL' }).expect(403);
    const occurredAt = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const d0 = (await fo.post(`/api/properties/${L}/liability-incidents`).send({ occurredAt, zone: 'POOL', category: 'SLIP_FALL', severity: 'MODERATE', personName: 'Khách H35', description: 'Trượt chân' }).expect(201)).body;
    expect(d0).toMatchObject({ status: 'DRAFT', mine: true, canEdit: true });
    expect(d0.code).toMatch(/^SC\d{4}-\d{4}$/);
    expect(d0.submitErrors.length).toBeGreaterThan(0);

    // thiếu: mô tả ngắn, chưa ghi sơ cứu / chuyển viện, chưa có camera hoặc lý do không có
    const miss = (await fo.post(`/api/liability-incidents/${d0.id}/submit`).expect(400)).body;
    expect(miss.code).toBe('LIABILITY_INCOMPLETE');
    expect(miss.errors.join(' ')).toMatch(/30 ký tự/);
    // nháp của người khác: buồng phòng không xem, không sửa
    await hk.get(`/api/liability-incidents/${d0.id}`).expect(403);
    await hk.patch(`/api/liability-incidents/${d0.id}`).send({ description: 'x' }).expect(403);
    expect((await hk.get(`/api/properties/${L}/liability-incidents`).expect(200)).body.rows.find((r: { id: string }) => r.id === d0.id)).toBeUndefined();

    const camFrom = new Date(Date.now() - 2.5 * 3_600_000).toISOString();
    const camTo = new Date(Date.now() - 1.5 * 3_600_000).toISOString();
    const full = (
      await fo
        .patch(`/api/liability-incidents/${d0.id}`)
        .send({
          zoneDetail: 'Bậc thang lên hồ bơi phía đông',
          description: 'Khách đi chân trần từ phòng tắm nắng xuống bậc thang hồ bơi, trượt ngã đập gối. Sàn ướt, biển cảnh báo đặt cách 3 m.',
          firstAidGiven: true,
          firstAidDetail: 'Chườm đá, băng gối',
          medicalReferral: true,
          hospitalName: 'Bệnh viện đa khoa tỉnh',
          witnesses: [{ name: 'Nhân viên cứu hộ A', role: 'STAFF', statement: 'Thấy khách trượt ở bậc thứ hai, chạy tới đỡ ngay.' }],
          cctv: [{ camera: 'CAM-HB-02', from: camFrom, to: camTo, note: 'Góc nhìn bậc thang' }],
        })
        .expect(200)
    ).body;
    expect(full.submitErrors).toEqual([]);
    expect(full.cctv[0].preserveBy).toBe(addDays(camFrom.slice(0, 10), 14)); // ghi đè sau 15 ngày → giữ trước ngày thứ 15
    const att = (await fo.post(`/api/liability-incidents/${d0.id}/files?label=${encodeURIComponent('Ảnh hiện trường')}`).attach('file', PDF('hien truong'), 'hien-truong.pdf').expect(201)).body;
    expect(att.attachments).toHaveLength(1);
    const mediaId = att.attachments[0].mediaId as string;
    expect(att.attachments[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    // tệp hồ sơ sự cố không mở qua kho ảnh chung
    await mg.get(`/api/properties/${L}/media/${mediaId}/file`).expect(404);

    const sealed = (await fo.post(`/api/liability-incidents/${d0.id}/submit`).expect(200)).body;
    expect(sealed).toMatchObject({ status: 'SUBMITTED', submittedBy: 'h35.fol', canEdit: false });
    expect(sealed.sealHash).toMatch(/^[0-9a-f]{64}$/);
    await fo.post(`/api/liability-incidents/${d0.id}/submit`).expect(409);
    const p409 = (await fo.patch(`/api/liability-incidents/${d0.id}`).send({ description: 'Sửa sau khi nộp không được phép, phải bổ sung phụ lục' }).expect(409)).body;
    expect(p409.code).toBe('LIABILITY_SEALED');
    await fo.post(`/api/liability-incidents/${d0.id}/files/${mediaId}/detach`).expect(409);

    // sau khi nộp: người lập chỉ thấy tóm tắt; quản lý cơ sở, pháp chế xem toàn văn; quản lý cơ sở khác và người chỉ xem thì không
    await fo.get(`/api/liability-incidents/${d0.id}`).expect(403);
    const sum = (await fo.get(`/api/properties/${L}/liability-incidents`).expect(200)).body;
    const row = sum.rows.find((r: { id: string }) => r.id === d0.id);
    expect(row).toMatchObject({ status: 'SUBMITTED', severity: 'MODERATE' });
    expect(JSON.stringify(row)).not.toContain('đập gối');
    expect(sum.canRead).toBe(false);
    await vw.get(`/api/liability-incidents/${d0.id}`).expect(403);
    await mgg.get(`/api/liability-incidents/${d0.id}`).expect(403);
    const views0 = await ctx.prisma.auditLog.count({ where: { action: 'liability.view', entityId: d0.id } });
    const det = (await mg.get(`/api/liability-incidents/${d0.id}`).expect(200)).body;
    expect(det).toMatchObject({ description: expect.stringContaining('đập gối'), hospitalName: 'Bệnh viện đa khoa tỉnh', canRead: true, canAddendum: true });
    expect((await legal.get(`/api/liability-incidents/${d0.id}`).expect(200)).body.canAddendum).toBe(false);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'liability.view', entityId: d0.id, sensitive: true } })).toBe(views0 + 2);

    // mở tệp: chỉ người có quyền, không lưu đệm, ghi nhật ký
    await fo.get(`/api/liability-incidents/${d0.id}/files/${mediaId}`).expect(403);
    const f = await legal.get(`/api/liability-incidents/${d0.id}/files/${mediaId}`).buffer(true).expect(200);
    expect(f.headers['cache-control']).toContain('no-store');
    expect(f.headers['content-type']).toContain('application/pdf');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'liability.file_view', entityId: d0.id, actor: 'h35.legal' } })).toBe(1);

    // phụ lục: người lập / quản lý; buồng phòng không; tệp bổ sung sau niêm phong thành phụ lục
    await hk.post(`/api/liability-incidents/${d0.id}/addenda`).send({ kind: 'NOTE', body: 'Ghi chú thêm' }).expect(403);
    await fo.post(`/api/liability-incidents/${d0.id}/addenda`).send({ kind: 'ATTACHMENT', body: 'Không chọn được loại này' }).expect(400);
    await fo.post(`/api/liability-incidents/${d0.id}/addenda`).send({ kind: 'MEDICAL_UPDATE', body: 'Bệnh viện xác nhận bong gân, không gãy xương' }).expect(201);
    const withFile = (await mg.post(`/api/liability-incidents/${d0.id}/files?label=${encodeURIComponent('Giấy ra viện')}`).attach('file', PDF('ra vien'), 'ra-vien.pdf').expect(201)).body;
    expect(withFile.addenda.map((a: { kind: string }) => a.kind).sort()).toEqual(['ATTACHMENT', 'MEDICAL_UPDATE']);
    expect(withFile.sealHash).toBe(sealed.sealHash);

    // kiểm niêm phong: dấu và mã băm tệp khớp
    const v = (await mg.get(`/api/liability-incidents/${d0.id}/verify`).expect(200)).body;
    expect(v).toMatchObject({ ok: true, sealOk: true, sealHash: sealed.sealHash });
    expect(v.files).toHaveLength(2);
    await fo.get(`/api/liability-incidents/${d0.id}/verify`).expect(403);
    const views = (await legal.get(`/api/liability-incidents/${d0.id}/views`).expect(200)).body as { actor: string; action: string }[];
    expect(views.some((x) => x.actor === 'h35.mgl' && x.action === 'liability.view')).toBe(true);
    expect(views.some((x) => x.actor === 'h35.legal' && x.action === 'liability.file_view')).toBe(true);

    // CSDL: không sửa, không xoá hồ sơ đã niêm phong; phụ lục chỉ thêm
    await expect(ctx.prisma.liabilityIncident.update({ where: { id: d0.id }, data: { description: 'sửa lén' } })).rejects.toThrow(/LIABILITY_SEALED/);
    await expect(ctx.prisma.liabilityIncident.delete({ where: { id: d0.id } })).rejects.toThrow(/LIABILITY_SEALED/);
    const add = await ctx.prisma.liabilityAddendum.findFirstOrThrow({ where: { incidentId: d0.id } });
    await expect(ctx.prisma.liabilityAddendum.update({ where: { id: add.id }, data: { body: 'sửa lén' } })).rejects.toThrow(/LIABILITY_SEALED/);
    // phụ lục không thêm vào nháp
    const d1 = (await fo.post(`/api/properties/${L}/liability-incidents`).send({ zone: 'ROOM', category: 'THEFT_LOSS', severity: 'MINOR', personName: 'Khách 2' }).expect(201)).body;
    await expect(ctx.prisma.liabilityAddendum.create({ data: { incidentId: d1.id, kind: 'NOTE', body: 'không được', createdBy: 'x' } })).rejects.toThrow(/LIABILITY_NOT_SEALED/);
    expect((await fo.post(`/api/liability-incidents/${d1.id}/addenda`).send({ kind: 'NOTE', body: 'Nháp thì sửa trực tiếp' }).expect(409)).body.code).toBe('LIABILITY_NOT_SEALED');
    // nghiêm trọng mà không sơ cứu, không chuyển viện → không nộp được
    await fo.patch(`/api/liability-incidents/${d1.id}`).send({ severity: 'SERIOUS', description: 'Khách báo mất ví trong phòng khi đi ăn tối, két sắt không khoá.', firstAidGiven: false, medicalReferral: false, noCctvReason: 'Không có camera trong phòng' }).expect(200);
    const ser = (await fo.post(`/api/liability-incidents/${d1.id}/submit`).expect(400)).body;
    expect(ser.errors.join(' ')).toMatch(/nghiêm trọng/i);
  });

  it('P134: mã giới thiệu → hoa hồng chờ; huỷ đặt phòng → huỷ hoa hồng; trả phòng, thu đủ → ghi sổ 6417/331; chi ≥ ngưỡng khấu trừ 10% TNCN (3335)', async () => {
    const sa = await as('h35.sal');
    const ac = await as('h35.ac');
    const fo = await as('h35.fol');
    const bd = await bdOf(L);
    const cfg = pitConfig(process.env, bd);

    await fo.post('/api/affiliates').send({ code: 'H35-CTV', name: 'Cộng tác viên H35', kind: 'INDIVIDUAL', propertyId: L, commissionBp: 2000 }).expect(403);
    await sa.post('/api/affiliates').send({ code: 'H35-CTV', name: 'Cộng tác viên H35', kind: 'INDIVIDUAL', propertyId: L, commissionBp: 3500 }).expect(400);
    const aff = (await sa.post('/api/affiliates').send({ code: 'h35-ctv', name: 'Cộng tác viên H35', kind: 'INDIVIDUAL', propertyId: L, commissionBp: 2000, isResident: true }).expect(201)).body;
    expect(aff.code).toBe('H35-CTV');
    await sa.post('/api/affiliates').send({ code: 'H35-CTV', name: 'Trùng mã', kind: 'INDIVIDUAL', commissionBp: 1000 }).expect(409);
    const emp = (await sa.post('/api/affiliates').send({ code: 'H35-NV', name: 'Nhân viên giới thiệu', kind: 'INDIVIDUAL', propertyId: L, commissionBp: 1000, isEmployee: true, taxCode: '0123456789' }).expect(201)).body;

    const freeRoom = async (not: string[] = []) => {
      const r = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: L, isActive: true, id: { notIn: not }, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(bd + 'T00:00:00Z'), lt: new Date(addDays(bd, 3) + 'T00:00:00Z') } } } }, orderBy: { number: 'desc' } });
      await ctx.prisma.room.update({ where: { id: r.id }, data: { hkStatus: 'CLEAN' } });
      return r;
    };
    const r1 = await freeRoom();
    type Res = { id: string; folios: { id: string }[] };
    const res1 = (await ctx.http().post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách giới thiệu H35' }, checkIn: bd, checkOut: addDays(bd, 2), referralCode: 'h35-ctv', rooms: [{ roomId: r1.id, ratePerNight: '1500000' }] }).expect(201)).body as Res;
    const c1 = await ctx.prisma.affiliateCommission.findUniqueOrThrow({ where: { reservationId: res1.id } });
    expect(c1).toMatchObject({ status: 'PENDING_ACCRUAL', bp: 2000, estimate: 600_000n });
    // đặt phòng thứ hai rồi huỷ → hoa hồng huỷ khi đối chiếu
    const r2 = await freeRoom([r1.id]);
    const res2 = (await ctx.http().post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách huỷ H35' }, checkIn: addDays(bd, 1), checkOut: addDays(bd, 2), referralCode: 'H35-CTV', rooms: [{ roomId: r2.id, ratePerNight: '1000000' }] }).expect(201)).body as Res;
    // mã không tồn tại / đặt qua đại lý: không có hoa hồng cộng tác viên
    const r3 = await freeRoom([r1.id, r2.id]);
    const res3 = (await ctx.http().post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách mã sai H35' }, checkIn: addDays(bd, 1), checkOut: addDays(bd, 2), referralCode: 'KHONG-CO', rooms: [{ roomId: r3.id, ratePerNight: '1000000' }] }).expect(201)).body as Res;
    expect(await ctx.prisma.affiliateCommission.count({ where: { reservationId: res3.id } })).toBe(0);
    await ctx.http().post(`/api/reservations/${res2.id}/cancel`).send({ reason: 'Khách đổi lịch' }).expect(201);
    await ctx.http().post(`/api/reservations/${res3.id}/cancel`).send({ reason: 'Dọn dữ liệu thử' }).expect(201);

    // chưa trả phòng: còn chờ
    let list = (await sa.get(`/api/properties/${L}/affiliate-commissions`).expect(200)).body as { id: string; status: string; gate: string | null }[];
    expect(list.find((x) => x.id === c1.id)).toMatchObject({ status: 'PENDING_ACCRUAL', gate: 'Khách chưa trả phòng' });
    await sa.post(`/api/properties/${L}/affiliate-commissions/evaluate`).expect(403);
    let ev = (await ac.post(`/api/properties/${L}/affiliate-commissions/evaluate`).expect(200)).body;
    expect(ev).toMatchObject({ voided: 1, eligible: 0 });
    expect((await ctx.prisma.affiliateCommission.findUniqueOrThrow({ where: { reservationId: res2.id } })).status).toBe('VOID');

    // nhận phòng, ghi tiền phòng, thu đủ, trả phòng → đủ điều kiện
    await ctx.http().post(`/api/reservations/${res1.id}/check-in`).send({}).expect(201);
    await ctx.http().post(`/api/folios/${res1.folios[0].id}/charges`).send({ department: 'ROOM', gross: '50000000', description: 'Tiền phòng trọn gói' }).expect(201);
    const bal = BigInt((await ctx.http().get(`/api/folios/${res1.folios[0].id}`).expect(200)).body.totals.balance);
    if (bal > 0n) await ctx.http().post(`/api/folios/${res1.folios[0].id}/payments`).send({ method: 'CASH', amount: bal.toString() }).expect(201);
    await ctx.http().post(`/api/reservations/${res1.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    ev = (await ac.post(`/api/properties/${L}/affiliate-commissions/evaluate`).expect(200)).body;
    expect(ev.eligible).toBe(1);
    const room = await ctx.prisma.folioLine.aggregate({ where: { folioId: res1.folios[0].id, department: 'ROOM' }, _sum: { net: true } });
    const base = room._sum.net!;
    const amount = (base * 2000n) / 10_000n;
    const c1b = await ctx.prisma.affiliateCommission.findUniqueOrThrow({ where: { id: c1.id } });
    expect(c1b).toMatchObject({ status: 'ELIGIBLE_FOR_PAYOUT', base, amount });
    expect(amount).toBeGreaterThanOrEqual(cfg.thresholdVnd);
    const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `AFF:${c1.id}` }, include: { lines: true } });
    expect(gl.lines.find((l) => l.accountCode === '6417')).toMatchObject({ debit: amount });
    expect(gl.lines.find((l) => l.accountCode === '331')).toMatchObject({ credit: amount, partnerType: 'AFFILIATE', partnerId: aff.id });

    // chi: nhân viên có hợp đồng → qua bảng lương; thiếu mã số thuế → không chi
    expect((await ac.post(`/api/properties/${L}/affiliates/${emp.id}/payout-preview`).send({ commissionIds: [c1.id], paidRef: 'UNC-01' }).expect(409)).body.code).toBe('AFFILIATE_IS_EMPLOYEE');
    expect((await ac.post(`/api/properties/${L}/affiliates/${aff.id}/payout-preview`).send({ commissionIds: [c1.id], paidRef: 'UNC-01' }).expect(409)).body.code).toBe('TAX_CODE_REQUIRED');
    await sa.patch(`/api/affiliates/${aff.id}`).send({ taxCode: '0312345678' }).expect(200);
    const pv = (await ac.post(`/api/properties/${L}/affiliates/${aff.id}/payout-preview`).send({ commissionIds: [c1.id], paidRef: 'UNC-01' }).expect(200)).body;
    const withheld = (amount * 1000n + 5000n) / 10_000n;
    expect(pv).toMatchObject({ gross: amount.toString(), rateBp: 1000, withheld: withheld.toString(), net: (amount - withheld).toString(), reason: 'RESIDENT_10', thresholdVnd: cfg.thresholdVnd.toString() });
    await fo.post(`/api/properties/${L}/affiliates/${aff.id}/payouts`).send({ commissionIds: [c1.id], paidRef: 'UNC-01' }).expect(403);
    const po = (await ac.post(`/api/properties/${L}/affiliates/${aff.id}/payouts`).send({ commissionIds: [c1.id], paidRef: 'UNC-H35-01' }).expect(201)).body;
    expect(po).toMatchObject({ withheld: withheld.toString(), rateBp: 1000, reason: 'RESIDENT_10', splitWarning: false });
    const pgl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `AFFPAY:${po.id}` }, include: { lines: true } });
    expect(pgl.lines.find((l) => l.accountCode === '331')).toMatchObject({ debit: amount, partnerId: aff.id });
    expect(pgl.lines.find((l) => l.accountCode === '3335')).toMatchObject({ credit: withheld });
    expect(pgl.lines.find((l) => l.accountCode === '1121')).toMatchObject({ credit: amount - withheld });
    expect((await ctx.prisma.affiliateCommission.findUniqueOrThrow({ where: { id: c1.id } })).status).toBe('PAID');
    expect((await ac.post(`/api/properties/${L}/affiliates/${aff.id}/payouts`).send({ commissionIds: [c1.id], paidRef: 'UNC-H35-02' }).expect(409)).body.code).toBe('COMMISSION_NOT_ELIGIBLE');

    // sổ khấu trừ: mã số thuế che trên màn hình, đầy đủ ở tệp xuất (lập 05/KK-TNCN)
    const month = bd.slice(0, 7);
    const w = (await ac.get(`/api/pit-withholdings?month=${month}&propertyId=${L}`).expect(200)).body;
    expect(w.rows).toHaveLength(1);
    expect(w.rows[0]).toMatchObject({ payeeName: 'Cộng tác viên H35', withheld: withheld.toString(), rateBp: 1000, paidRef: 'UNC-H35-01' });
    expect(w.rows[0].taxCode).not.toBe('0312345678');
    expect(w.totals).toMatchObject({ payees: 1, withheld: withheld.toString(), grossWithheld: amount.toString() });
    await sa.get(`/api/pit-withholdings?month=${month}`).expect(403);
    const csv = await ac.get(`/api/pit-withholdings/export?month=${month}&propertyId=${L}&format=csv`).expect(200);
    expect(csv.text).toContain('0312345678');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'affiliate.payout', sensitive: true } })).toBe(1);

    // huỷ hoa hồng đã chi: không được; CSDL: dòng đã chốt không sửa, sổ khấu trừ chỉ thêm
    await ac.post(`/api/affiliate-commissions/${c1.id}/void`).send({ reason: 'Huỷ thử sau khi chi' }).expect(409);
    await expect(ctx.prisma.affiliateCommission.update({ where: { id: c1.id }, data: { amount: 1n } })).rejects.toThrow(/AFFILIATE_COMMISSION_LOCKED/);
    await expect(ctx.prisma.affiliateCommission.delete({ where: { id: c1.id } })).rejects.toThrow(/AFFILIATE_COMMISSION_LOCKED/);
    await expect(ctx.prisma.pitWithholding.updateMany({ where: { payoutId: po.id }, data: { withheld: 0n } })).rejects.toThrow(/APPEND_ONLY/);
    await expect(ctx.prisma.affiliatePayout.delete({ where: { id: po.id } })).rejects.toThrow(/APPEND_ONLY/);
    // đối chiếu định kỳ không làm gì thêm
    await ctx.app.get(AffiliatesService).evaluateAll();
    list = (await ac.get(`/api/properties/${L}/affiliate-commissions`).expect(200)).body;
    expect(list.filter((x) => x.status === 'PENDING_ACCRUAL')).toHaveLength(0);
  });

  it('P135: giá mua vượt trần hoặc tăng quá 8% so với bình quân 90 ngày → giữ chờ duyệt; chỉ quản trị / kế toán trưởng duyệt; nhập trực tiếp cũng chặn', async () => {
    const ac = await as('h35.ac');
    const fc = await as('h35.fc');
    const mg = await as('h35.mgl');
    const bd = await bdOf(B);
    const whs = (await ctx.http().get('/api/warehouses').expect(200)).body as { id: string; propertyId: string }[];
    const wh = whs.find((w) => w.propertyId === B)!;
    const item = (await ctx.http().post('/api/stock-items').send({ code: 'H35-BO', name: 'Bơ lạt H35', unit: 'kg', group: 'FOOD', inventoryAccount: '152' }).expect(201)).body.id as string;
    const sup = (await ctx.http().post('/api/accounting/suppliers').send({ code: 'NCC-H35', name: 'NCC bơ sữa H35' }).expect(201)).body.id as string;
    const direct = (unitPrice: string, qty = '2') => ac.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: wh.id, description: 'Nhập bơ trực tiếp', payMethod: 'SUPPLIER', supplierId: sup, lines: [{ itemId: item, qty, unitPrice }] });
    const order = async (unitPrice: string, qty = '10') => (await ac.post('/api/purchase-orders').send({ supplierId: sup, warehouseId: wh.id, lines: [{ itemId: item, qty, unitPrice }] }).expect(201)).body as { id: string; lines: { id: string }[] };
    const holdsOf = async (orderId: string) => (await ac.get(`/api/purchase-orders/${orderId}`).expect(200)).body.priceHolds as { id: string; stage: string; status: string; reasons: string[] }[];

    // lần nhập đầu: chưa có bình quân, chưa có trần → không giữ
    await direct('100000', '10').expect(201);
    // đơn 110.000 (cao hơn bình quân 10%) → giữ; nhận hàng bị chặn
    const po1 = await order('110000');
    const h1 = await holdsOf(po1.id);
    expect(h1).toEqual([expect.objectContaining({ stage: 'PO', status: 'PENDING', reasons: ['SPIKE_OVER_AVG'] })]);
    const r409 = (await ac.post(`/api/purchase-orders/${po1.id}/receive`).send({ lines: [{ poLineId: po1.lines[0].id, qty: '10' }] }).expect(409)).body;
    expect(r409.code).toBe('PRICE_VARIANCE_HOLD');
    expect(r409.message).toMatch(/H35-BO/);
    // kế toán, quản lý cơ sở không duyệt được; kế toán trưởng duyệt, ghi lý do
    await ac.post(`/api/price-holds/${h1[0].id}/decide`).send({ decision: 'APPROVE', note: 'Giá bơ nhập khẩu tăng theo tỷ giá' }).expect(403);
    await mg.post(`/api/price-holds/${h1[0].id}/decide`).send({ decision: 'APPROVE', note: 'Giá bơ nhập khẩu tăng theo tỷ giá' }).expect(403);
    await fc.post(`/api/price-holds/${h1[0].id}/decide`).send({ decision: 'APPROVE', note: 'ngắn' }).expect(400);
    await fc.post(`/api/price-holds/${h1[0].id}/decide`).send({ decision: 'APPROVE', note: 'Giá bơ nhập khẩu tăng theo tỷ giá' }).expect(200);
    await fc.post(`/api/price-holds/${h1[0].id}/decide`).send({ decision: 'REJECT', note: 'Quyết lại lần hai không được' }).expect(409);
    await ac.post(`/api/purchase-orders/${po1.id}/receive`).send({ lines: [{ poLineId: po1.lines[0].id, qty: '10' }] }).expect(201);
    // bình quân nay 105.000

    // giá trần theo hợp đồng 108.000
    await mg.post('/api/price-ceilings').send({ supplierId: sup, itemId: item, maxUnitPrice: '108000', validFrom: bd, contractRef: 'HĐ-H35' }).expect(403);
    const ceil = (await ac.post('/api/price-ceilings').send({ supplierId: sup, itemId: item, maxUnitPrice: '108000', validFrom: bd, contractRef: 'HĐ-H35/2026' }).expect(201)).body;
    await ac.post('/api/price-ceilings').send({ supplierId: sup, itemId: item, maxUnitPrice: '107000', validFrom: bd, contractRef: 'HĐ-H35/2026b' }).expect(409);
    const po2 = await order('109000', '5');
    const h2 = await holdsOf(po2.id);
    expect(h2).toEqual([expect.objectContaining({ status: 'PENDING', reasons: ['ABOVE_CEILING'] })]);
    await fc.post(`/api/price-holds/${h2[0].id}/decide`).send({ decision: 'REJECT', note: 'Vượt giá hợp đồng, yêu cầu NCC xuất đúng giá' }).expect(200);
    const rej = (await ac.post(`/api/purchase-orders/${po2.id}/receive`).send({ lines: [{ poLineId: po2.lines[0].id, qty: '5' }] }).expect(409)).body;
    expect(rej.message).toMatch(/từ chối/);

    // đơn đúng giá nhưng lúc nhận hàng NCC tính giá cao hơn → giữ ở bước nhận hàng
    const po3 = await order('100000', '5');
    expect(await holdsOf(po3.id)).toEqual([]);
    const g409 = (await ac.post(`/api/purchase-orders/${po3.id}/receive`).send({ lines: [{ poLineId: po3.lines[0].id, qty: '5', unitPrice: '115000' }] }).expect(409)).body;
    expect(g409.holds[0]).toMatchObject({ status: 'PENDING', unitPrice: '115000' });
    expect(g409.holds[0].reasons.sort()).toEqual(['ABOVE_CEILING', 'SPIKE_OVER_AVG']);
    // gửi lại cùng giá không sinh thêm dòng
    await ac.post(`/api/purchase-orders/${po3.id}/receive`).send({ lines: [{ poLineId: po3.lines[0].id, qty: '5', unitPrice: '115000' }] }).expect(409);
    const h3 = await holdsOf(po3.id);
    expect(h3).toHaveLength(1);
    expect(h3[0].stage).toBe('GRN');
    await mg.get(`/api/properties/${B}/price-holds?status=PENDING`).expect(403);
    const pend = (await ac.get(`/api/properties/${B}/price-holds?status=PENDING`).expect(200)).body as { id: string }[];
    expect(pend.map((x) => x.id)).toContain(h3[0].id);
    await fc.post(`/api/price-holds/${h3[0].id}/decide`).send({ decision: 'APPROVE', note: 'NCC báo tăng giá vận chuyển, chấp nhận lô này' }).expect(200);
    await ac.post(`/api/purchase-orders/${po3.id}/receive`).send({ lines: [{ poLineId: po3.lines[0].id, qty: '5', unitPrice: '115000' }] }).expect(201);

    // nhập trực tiếp giá 120.000 → giữ; duyệt → nhập được đúng một lần
    const d409 = (await direct('120000').expect(409)).body;
    expect(d409.code).toBe('PRICE_VARIANCE_HOLD');
    const dh = await ctx.prisma.priceVarianceHold.findFirstOrThrow({ where: { itemId: item, stage: 'GRN', poLineId: null, status: 'PENDING' } });
    await fc.post(`/api/price-holds/${dh.id}/decide`).send({ decision: 'APPROVE', note: 'Hàng gấp cho tiệc cưới cuối tuần' }).expect(200);
    const doc = (await direct('120000').expect(201)).body;
    expect((await ctx.prisma.priceVarianceHold.findUniqueOrThrow({ where: { id: dh.id } })).stockDocId).toBe(doc.id);
    await direct('120000').expect(409);

    // kiểm tra giá trước khi đặt
    const chk = (await ac.get(`/api/price-check?propertyId=${B}&supplierId=${sup}&itemId=${item}&unitPrice=120000`).expect(200)).body;
    expect(chk).toMatchObject({ held: true, ceiling: { maxUnitPrice: '108000' } });
    expect(chk.reasons).toContain('ABOVE_CEILING');
    await mg.get(`/api/price-check?propertyId=${B}&supplierId=${sup}&itemId=${item}&unitPrice=120000`).expect(403);

    // CSDL: dòng đã quyết, giá trần không sửa
    await expect(ctx.prisma.priceVarianceHold.update({ where: { id: h1[0].id }, data: { unitPrice: 1n } })).rejects.toThrow(/PRICE_HOLD_IMMUTABLE/);
    await expect(ctx.prisma.priceVarianceHold.delete({ where: { id: h2[0].id } })).rejects.toThrow(/PRICE_HOLD_IMMUTABLE/);
    await expect(ctx.prisma.supplierPriceCeiling.update({ where: { id: ceil.id }, data: { maxUnitPrice: 200000n } })).rejects.toThrow(/PRICE_CEILING_IMMUTABLE/);
    await ac.post(`/api/price-ceilings/${ceil.id}/void`).expect(200);
    await ac.post(`/api/price-ceilings/${ceil.id}/void`).expect(409);
    expect(await ctx.prisma.auditLog.count({ where: { action: { in: ['price_hold.approve', 'price_hold.reject'] }, actor: 'h35.fc', sensitive: true } })).toBe(4);
  });

  it('P136: khoá sổ năm: đủ 12 tháng khoá, 911 bằng 0; lệch kho phải giải trình; chốt số dư đầu năm sau; không mở lại tháng của năm đã khoá', async () => {
    const ac = await as('h35.ac');
    const fc = await as('h35.fc');
    const admin = ctx.http();
    const Y = 2019;
    const ledger = ctx.app.get(LedgerService);
    const post = (date: string, ref: string, lines: { account: string; debit?: bigint; credit?: bigint; partnerType?: string; partnerId?: string }[]) =>
      ctx.prisma.$transaction((tx) => ledger.postTx(tx, { voucherType: 'TH', postingDate: date, propertyId: L, description: `Thử khoá năm ${ref}`, source: 'MANUAL', sourceRef: `H35:${ref}`, actor: 'test', lines: lines.map((l) => ({ ...l, propertyId: L })) }));
    // năm 2019 (không bộ kiểm thử nào khác dùng): doanh thu, mua vật liệu không qua thẻ kho, chi phí
    await post(`${Y}-03-15`, 'REV', [{ account: '131', debit: 10_000_000n, partnerType: 'AGENT', partnerId: 'H35-AG' }, { account: '5113', credit: 10_000_000n }]);
    await post(`${Y}-03-20`, 'MAT', [{ account: '152', debit: 2_000_000n }, { account: '331', credit: 2_000_000n, partnerType: 'SUPPLIER', partnerId: 'H35-SUP' }]);
    await post(`${Y}-04-10`, 'EXP', [{ account: '6427', debit: 1_000_000n }, { account: '331', credit: 1_000_000n, partnerType: 'SUPPLIER', partnerId: 'H35-SUP' }]);

    await admin.get(`/api/accounting/fiscal-years/1999`).expect(400);
    const st0 = (await ac.get(`/api/accounting/fiscal-years/${Y}`).expect(200)).body;
    expect(st0.range).toMatchObject({ from: '2019-01-01', to: '2019-12-31', openingDate: '2020-01-01' });
    expect(st0.blockers.map((b: { code: string }) => b.code)).toEqual(['MONTH_OPEN']);
    expect(st0.closed).toBeNull();
    expect((await fc.post(`/api/accounting/fiscal-years/${Y}/close`).send({}).expect(409)).body.code).toBe('YEAR_CLOSE_BLOCKED');

    for (let m = 1; m <= 12; m++) await admin.post(`/api/accounting/periods/${Y}-${String(m).padStart(2, '0')}/close`).expect(200);
    const st1 = (await fc.get(`/api/accounting/fiscal-years/${Y}`).expect(200)).body;
    expect(st1.blockers).toEqual([]);
    expect(st1.result911).toBe('0');
    expect(st1.trialBalance.debit).toBe(st1.trialBalance.credit);
    const inv = st1.carryForward.find((x: { propertyId: string; category: string }) => x.propertyId === L && x.category === 'INVENTORY');
    expect(inv).toMatchObject({ glAmount: '2000000' });
    expect(st1.carryForward.find((x: { propertyId: string; category: string }) => x.propertyId === L && x.category === 'AR')).toMatchObject({ glAmount: '10000000' });
    expect(st1.carryForward.find((x: { propertyId: string; category: string }) => x.propertyId === L && x.category === 'AP')).toMatchObject({ glAmount: '3000000' });
    expect(st1.variances).toEqual([expect.objectContaining({ propertyId: L, diff: '2000000' })]);

    // kế toán thường không khoá năm; lệch kho phải xác nhận + giải trình
    await ac.post(`/api/accounting/fiscal-years/${Y}/close`).send({}).expect(403);
    expect((await fc.post(`/api/accounting/fiscal-years/${Y}/close`).send({}).expect(409)).body.code).toBe('YEAR_CLOSE_VARIANCE');
    await fc.post(`/api/accounting/fiscal-years/${Y}/close`).send({ acknowledgeVariances: true, note: 'ngắn' }).expect(409);
    const done = (await fc.post(`/api/accounting/fiscal-years/${Y}/close`).send({ acknowledgeVariances: true, note: 'Vật liệu mua thẳng vào sổ, kiểm kê đầu năm sau sẽ ghi thẻ kho' }).expect(200)).body;
    expect(done.openingRows).toBe(4);
    expect(done.snapshotHash).toMatch(/^[0-9a-f]{64}$/);
    expect(done.retainedEntryId).toBeTruthy();
    expect((await fc.post(`/api/accounting/fiscal-years/${Y}/close`).send({ acknowledgeVariances: true, note: 'Khoá lại lần hai không được' }).expect(409)).body.code).toBe('YEAR_CLOSE_BLOCKED');

    // số dư đầu năm 2020
    const ob = (await ac.get(`/api/accounting/fiscal-years/${Y}/opening-balances`).expect(200)).body;
    expect(ob.openingDate).toBe('2020-01-01');
    const byAcct = Object.fromEntries(ob.rows.map((r: { accountCode: string; debit: string; credit: string; category: string }) => [r.accountCode, r]));
    expect(byAcct['131']).toMatchObject({ debit: '10000000', credit: '0', category: 'AR', partnerType: 'AGENT', partnerId: 'H35-AG' });
    expect(byAcct['152']).toMatchObject({ debit: '2000000', category: 'INVENTORY' });
    expect(byAcct['331']).toMatchObject({ credit: '3000000', category: 'AP' });
    expect(byAcct['4212']).toMatchObject({ credit: '9000000' });
    expect(ob.totals).toEqual({ debit: '12000000', credit: '12000000' });
    expect((await ac.get(`/api/accounting/fiscal-years/${Y}/opening-balances?category=AR`).expect(200)).body.rows).toHaveLength(1);
    // chuyển 4212 → 4211 ngày 01/01/2020
    const ret = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `FY:${Y}:4212` }, include: { lines: true } });
    expect(fromDbDate(ret.postingDate)).toBe('2020-01-01');
    expect(ret.lines.find((l) => l.accountCode === '4212')).toMatchObject({ debit: 9_000_000n, propertyId: L });
    expect(ret.lines.find((l) => l.accountCode === '4211')).toMatchObject({ credit: 9_000_000n, propertyId: L });
    expect((await fc.post(`/api/accounting/fiscal-years/${Y}/retained-transfer`).expect(409)).body.message).toMatch(/Đã ghi/);
    const st2 = (await ac.get(`/api/accounting/fiscal-years/${Y}`).expect(200)).body;
    expect(st2.closed).toMatchObject({ closedBy: 'h35.fc', openingCount: 4, snapshotHash: done.snapshotHash });
    expect(st2.closed.checks).toMatchObject({ acknowledgeVariances: true });
    expect(st2.canPostRetained).toBe(false);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'gl.year.close', entityId: String(Y), sensitive: true } })).toBe(1);

    // kiểm lại, xuất bảng
    expect((await ac.get(`/api/accounting/fiscal-years/${Y}/verify`).expect(200)).body).toMatchObject({ ok: true, diffs: [] });
    const csv = await ac.get(`/api/accounting/fiscal-years/${Y}/opening-balances/export?format=csv`).expect(200);
    expect(csv.text).toContain('4212');
    expect(csv.text).toContain('H35-AG');

    // không mở lại tháng thuộc năm đã khoá (kể cả quản trị); CSDL cũng chặn
    const re = (await admin.post(`/api/accounting/periods/${Y}-06/reopen`).send({ reason: 'Điều chỉnh sau khoá năm' }).expect(409)).body;
    expect(re.code).toBe('FISCAL_YEAR_CLOSED');
    await expect(ctx.prisma.accountingPeriod.update({ where: { month: `${Y}-12` }, data: { status: 'OPEN' } })).rejects.toThrow(/FISCAL_YEAR_CLOSED/);
    await expect(ctx.prisma.fiscalYearClose.update({ where: { fiscalYear: Y }, data: { snapshotHash: 'x' } })).rejects.toThrow(/FISCAL_YEAR_CLOSED/);
    await expect(ctx.prisma.openingBalance.updateMany({ where: { fiscalYear: Y + 1 }, data: { debit: 0n } })).rejects.toThrow(/APPEND_ONLY/);
    await expect(ctx.prisma.fiscalCarryForward.deleteMany({ where: { fiscalYear: Y } })).rejects.toThrow(/APPEND_ONLY/);

    // trả số dư về 0 trong tháng 01/2020 rồi khoá tháng đó, để không ảnh hưởng số dư luỹ kế các bộ kiểm thử khác
    await post('2020-01-02', 'ZERO', [
      { account: '4211', debit: 9_000_000n },
      { account: '331', debit: 3_000_000n, partnerType: 'SUPPLIER', partnerId: 'H35-SUP' },
      { account: '131', credit: 10_000_000n, partnerType: 'AGENT', partnerId: 'H35-AG' },
      { account: '152', credit: 2_000_000n },
    ]);
    await admin.post('/api/accounting/periods/2020-01/close').expect(200);
    const left = await ctx.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT account_code, partner_id FROM gl_lines WHERE property_id = ${L} AND posting_date <= '2020-01-31' AND posting_date >= '2019-01-01' GROUP BY 1, 2 HAVING sum(debit - credit) <> 0) x`;
    expect(left[0].n).toBe(0);
  });
});
