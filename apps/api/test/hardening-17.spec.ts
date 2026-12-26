import { assertNoBankSuspense } from '../src/finance/bank-recon.service';
import { matchStatement } from '../src/finance/bank-recon';
import { monthlyDates, project, rentAt, weekStart } from '../src/finance/cash-forecast';
import { isExport } from '../src/auth/auth.guard';
import { base32Encode, hotp, stepOf, verifyTotp } from '../src/auth/totp';
import { AuditService } from '../src/common/audit.service';
import { PanScanService } from '../src/security/pan-scan.service';
import { client, login, makeApp, room, window } from './helpers';

/** Gia cố đợt 17 (Phase 61–64): đối soát ngân hàng, dữ liệu thẻ, dòng tiền 13 tuần, 2 lớp + mạng nội bộ */
describe('Gia cố đợt 17', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    (ctx.app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void }).set('trust proxy', 1);
    await ctx.http().post('/api/users').send({ username: 'h17.fo', fullName: 'h17.fo', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: 'LE_GARDEN' }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'h17.mg', fullName: 'h17.mg', password: PW, roles: [{ role: 'MANAGER', propertyId: 'LE_GARDEN' }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'h17.mg2', fullName: 'h17.mg2', password: PW, roles: [{ role: 'MANAGER', propertyId: 'LE_LODGE' }] }).expect(201);
  });
  afterAll(async () => {
    delete process.env.MFA_ENFORCE_ROLES;
    await ctx.prisma.property.update({ where: { id: 'LE_GARDEN' }, data: { allowedIpCidrs: [] } });
    await ctx.prisma.property.update({ where: { id: 'LE_LODGE' }, data: { minCashReserve: null } });
    await ctx.app.close();
  });

  it('P61: khớp sao kê theo tham chiếu rồi theo số tiền; khoản treo chặn khoá sổ; giải trình / khớp tay / bỏ khớp', async () => {
    // hàm khớp: tham chiếu thắng; hai dòng cùng số tiền tranh một chứng từ thì để treo
    const book = [{ id: 'g1', postingDate: '2034-05-03', amount: 2_500_000n, voucherNo: 'BC2605-0001', text: '' }, { id: 'g2', postingDate: '2034-05-03', amount: 2_500_000n, voucherNo: 'BC2605-0002', text: '' }, { id: 'g3', postingDate: '2034-05-10', amount: -700_000n, voucherNo: 'BN2605-0003', text: '' }];
    const st = [{ id: 's1', transactionRef: 'FT1', valueDate: '2034-05-04', amount: 2_500_000n, description: 'CK BC2605-0002 coc phong' }, { id: 's2', transactionRef: 'FT2', valueDate: '2034-05-11', amount: -700_000n, description: 'TRA NCC' }, { id: 's3', transactionRef: 'FT3', valueDate: '2034-05-30', amount: -11_000n, description: 'PHI SMS' }];
    expect(matchStatement(st, book, 3)).toEqual([{ stmtId: 's1', bookId: 'g2', rule: 'AUTO_REF' }, { stmtId: 's2', bookId: 'g3', rule: 'AUTO_AMOUNT' }]);
    expect(matchStatement([{ ...st[0], description: 'CK' }, { ...st[0], id: 's9', transactionRef: 'FT9', description: 'CK' }], book.slice(0, 1), 3)).toEqual([]); // mơ hồ: không đoán

    const a = ctx.http();
    const e1 = (await a.post('/api/accounting/entries').send({ voucherType: 'BC', postingDate: '2034-05-03', description: 'Khách chuyển cọc', propertyId: 'LE_GARDEN', lines: [{ accountCode: '1121', debit: '2511000' }, { accountCode: '131', credit: '2511000' }] }).expect(201)).body;
    await a.post('/api/accounting/entries').send({ voucherType: 'BN', postingDate: '2034-05-10', description: 'Trả nhà cung cấp', propertyId: 'LE_GARDEN', lines: [{ accountCode: '331', debit: '733000' }, { accountCode: '1121', credit: '733000' }] }).expect(201);
    const fo = client(ctx.app, await login(ctx.app, 'h17.fo', PW));
    const lines = [
      { transactionRef: 'H17-FT001', valueDate: '2034-05-04', amount: '2511000', description: `NGUYEN VAN A CK ${e1.voucherNo} COC` },
      { transactionRef: 'H17-FT002', valueDate: '2034-05-11', amount: '-733000', description: 'TT NCC' },
      { transactionRef: 'H17-FT003', valueDate: '2034-05-31', amount: '-11000', description: 'PHI DICH VU SMS' },
    ];
    await fo.post('/api/bank-recon/import').send({ bankAccount: '1121', lines }).expect(403);
    await a.post('/api/bank-recon/import').send({ bankAccount: '131', lines }).expect(400);
    const imp = (await a.post('/api/bank-recon/import').send({ bankAccount: '1121', lines }).expect(201)).body;
    expect(imp).toMatchObject({ imported: 3, duplicates: 0, matched: 2 });
    expect((await a.post('/api/bank-recon/import').send({ bankAccount: '1121', lines }).expect(201)).body).toMatchObject({ imported: 0, duplicates: 3 });
    const v = (await a.get('/api/bank-recon?bankAccount=1121&month=2034-05').expect(200)).body;
    const by = (ref: string) => v.lines.find((l: { transactionRef: string }) => l.transactionRef === ref);
    expect(by('H17-FT001')).toMatchObject({ status: 'MATCHED', matchRule: 'AUTO_REF', voucherNo: e1.voucherNo });
    expect(by('H17-FT002')).toMatchObject({ status: 'MATCHED', matchRule: 'AUTO_AMOUNT' });
    expect(by('H17-FT003')).toMatchObject({ status: 'UNMATCHED' });
    // còn treo: không khoá sổ tháng
    await expect(assertNoBankSuspense(ctx.prisma, '2034-05')).rejects.toThrow(/treo/);
    await a.post(`/api/bank-statement-lines/${by('H17-FT003').id}/ignore`).send({ reason: 'ngắn' }).expect(400);
    // khớp tay sai số tiền bị chặn
    const otherLine = (await ctx.prisma.glLine.findFirstOrThrow({ where: { entry: { voucherNo: e1.voucherNo }, accountCode: '1121' } })).id;
    await a.post(`/api/bank-statement-lines/${by('H17-FT003').id}/match`).send({ glLineId: otherLine }).expect(409); // đã khớp dòng khác
    await a.post(`/api/bank-statement-lines/${by('H17-FT003').id}/ignore`).send({ reason: 'Phí SMS banking, ghi chi phí cuối tháng theo bảng kê phí' }).expect(200);
    await expect(assertNoBankSuspense(ctx.prisma, '2034-05')).resolves.toBeUndefined();
    await a.post(`/api/bank-statement-lines/${by('H17-FT002').id}/unmatch`).send({ reason: 'Khớp nhầm khoản trả nhà cung cấp' }).expect(200);
    const glB = await ctx.prisma.glLine.findFirstOrThrow({ where: { accountCode: '1121', credit: 733_000n, postingDate: new Date('2034-05-10') } });
    await a.post(`/api/bank-statement-lines/${by('H17-FT002').id}/match`).send({ glLineId: glB.id }).expect(200);
    expect(await ctx.prisma.auditLog.count({ where: { action: { in: ['bank.statement_import', 'bank.auto_match', 'bank.ignore', 'bank.unmatch', 'bank.match'] } } })).toBeGreaterThanOrEqual(5);
  });

  it('P62: số thẻ và CVV không bao giờ xuống CSDL / nhật ký; số thẻ trên địa chỉ bị từ chối; quét CSDL sạch', async () => {
    const fo = client(ctx.app, await login(ctx.app, 'h17.fo', PW));
    const w = window(1);
    const rm = (await ctx.prisma.room.findMany({ where: { propertyId: 'LE_GARDEN', roomType: { isSellable: true } }, orderBy: { number: 'asc' }, take: 1 }))[0] ?? (await room(ctx.prisma, 'LE_GARDEN', '101'));
    const res = (await fo.post('/api/reservations').send({ propertyId: 'LE_GARDEN', guest: { fullName: 'Khách đọc số thẻ' }, ...w, rooms: [{ roomId: rm.id }], note: 'Khách đọc thẻ 4111 1111 1111 1111 CVV 123' }).expect(201)).body;
    const folio = await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: res.id } });
    await fo.post(`/api/folios/${folio.id}/payments`).send({ method: 'CARD', amount: '500000', reference: 'POS 5555555555554444', cvv: '999' }).expect(201);
    const p = await ctx.prisma.payment.findFirstOrThrow({ where: { folioId: folio.id } });
    expect(p.reference).toBe('POS •••• 4444');
    const r = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: res.id } });
    expect(JSON.stringify(r)).not.toContain('4111111111111111');
    expect(JSON.stringify(r)).not.toContain('4111 1111 1111 1111');
    expect(r.note).toBe('Khách đọc thẻ •••• 1111 CVV •••'); // mã CVV viết trong ghi chú cũng không được lưu
    const logs = await ctx.prisma.auditLog.findMany({ where: { OR: [{ entityId: res.id }, { entityId: p.id }, { entityId: folio.id }] } });
    expect(JSON.stringify(logs)).not.toMatch(/5555555555554444|4111 1111 1111 1111|"cvv"/);
    await fo.get('/api/guests?q=4111111111111111').expect(400);
    // Số thẻ nằm sát hạn thẻ, số phòng: trước đây cả cụm "4111 1111 1111 1111 12" bị coi là một số 18 chữ số, không phải số thẻ, nên lưu nguyên.
    // Mã CVV ghi ngay sau số thẻ và hạn thẻ cũng bị xoá.
    await fo.post(`/api/folios/${folio.id}/payments`).send({ method: 'CARD', amount: '120000', reference: 'Thẻ 4111 1111 1111 1111 12/27 123' }).expect(201);
    expect(await ctx.prisma.payment.count({ where: { folioId: folio.id, reference: 'Thẻ •••• 1111 12/27 •••' } })).toBe(1);
    await fo.get(`/api/guests?q=${encodeURIComponent('Phòng 203 4111 1111 1111 1111')}`).expect(400);
    await fo.get(`/api/guests?q=${encodeURIComponent('cvv 123')}`).expect(400);
    // Số tài khoản ngân hàng không phải số thẻ, dù 13 số đầu 4 và đúng Luhn (trùng dạng thẻ Visa 13 số):
    // trước đây bị che thành "•••• 0268" rồi API báo "Số tài khoản chỉ gồm 6-19 chữ số", không khai báo được tài khoản đó.
    const acc = (await ctx.http().post('/api/payment-accounts').send({ bankCode: 'MB', accountNo: '4107985880268', accountName: 'Cong ty Le Collection', memoPrefix: 'LCPAN' }).expect(201)).body;
    expect(acc.accountNo).toBe('4107985880268');
    expect((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'payment_account.create', entityId: acc.id } })).after).toMatchObject({ accountNo: '4107985880268' });
    await ctx.prisma.paymentAccount.delete({ where: { id: acc.id } });
    // Mã bản ghi (UUID) có dãy số trùng đầu số thẻ và đúng Luhn không phải số thẻ: không che, không từ chối.
    // Trước đây khoảng 1 trên 4.750 mã bị che thành "•••• 3292…" rồi API báo "must be a UUID" (test và thao tác thật lỗi ngẫu nhiên).
    const riskyId = '779a487b-6ed3-4933-8757-003292bdf0ef';
    expect((await ctx.http().post('/api/properties/LE_GARDEN/qa/audits').send({ templateId: riskyId }).expect(404)).body.message).toBe('Bộ tiêu chuẩn không còn dùng');
    await fo.get(`/api/guests?q=${riskyId}`).expect(200);
    await fo.post(`/api/folios/${folio.id}/payments`).send({ method: 'CARD', amount: '100000', reference: `POS ${riskyId}` }).expect(201);
    const p2 = await ctx.prisma.payment.findFirstOrThrow({ where: { folioId: folio.id, reference: `POS ${riskyId}` } });
    await ctx.prisma.$transaction((tx) => ctx.app.get(AuditService).log(tx, { actor: 'h17.fo', action: 'test.record_id_kept', entity: 'payment', entityId: p2.id, after: { templateId: riskyId, note: 'thẻ 4111 1111 1111 1111' } }));
    expect((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'test.record_id_kept' } })).after).toEqual({ templateId: riskyId, note: 'thẻ •••• 1111' });
    const scan = (await ctx.http().get('/api/security/pan-scan').expect(200)).body;
    expect(scan.scanned).toContain('payments.reference');
    expect(scan.findings.filter((f: { id: string }) => f.id === p.id)).toHaveLength(0);
    // việc quét CSDL cũng không coi mã bản ghi (trong tham chiếu thanh toán, trong nhật ký) là số thẻ
    expect(scan.findings.filter((f: { id: string; last4: string }) => f.id === p2.id || f.last4 === '3292')).toHaveLength(0);
    // Dữ liệu đi qua API đến đây không lọt số thẻ nào; lần quét xét mọi cột văn bản, kể cả ghi chú đặt phòng (trước đây chỉ 9 cột, bỏ qua cột này)
    expect(scan.findings).toEqual([]);
    expect(scan.scanned).toEqual(expect.arrayContaining(['reservations.note', 'reservations.special_request', 'guests.notes', 'folio_lines.description', 'audit_logs.after']));
    expect(scan.scanned.filter((c: string) => /(hash|token|secret|account_no|tax_code|id_number)$/.test(c))).toEqual([]);
    // Dữ liệu ghi từ trước khi sửa (ghi thẳng CSDL, không qua bộ lọc): số thẻ nằm sát hạn thẻ / số phòng, dấu cách không ngắt dòng.
    // Lần quét phải thấy đủ, kể cả khi số dòng nhiều hơn một trang (trước đây dừng ở 5.000 dòng đầu mỗi cột).
    await ctx.prisma.reservation.update({ where: { id: res.id }, data: { specialRequest: 'Giữ phòng bằng thẻ 4111 1111 1111 1111 12/27' } });
    const stored = ['Phòng 203 5555 5555 5555 4444', 'Amex 3782 822463 10005 05/28', 'Thẻ 3530\u00a01113\u00a03330\u00a00000', '6011111111111117 12/27', 'Thẻ 4012 8888 8888 1881 01/30'];
    const old = await Promise.all(stored.map((notes, i) => ctx.prisma.guest.create({ data: { fullName: `Khách có ghi chú cũ ${i + 1}`, notes } })));
    const pageSize = PanScanService.pageSize;
    PanScanService.pageSize = 2;
    const scan2: { clean: boolean; findings: { table: string; column: string; id: string; last4: string }[] } = await ctx.http().get('/api/security/pan-scan').then((x) => x.body, (e) => e).finally(() => { PanScanService.pageSize = pageSize; });
    const found = (id: string) => scan2.findings.filter((f) => f.id === id).map((f) => `${f.table}.${f.column} ${f.last4}`);
    expect(scan2.clean).toBe(false);
    expect(found(res.id)).toEqual(['reservations.special_request 1111']);
    expect(old.map((g) => found(g.id))).toEqual([['guests.notes 4444'], ['guests.notes 0005'], ['guests.notes 0000'], ['guests.notes 1117'], ['guests.notes 1881']]);
    expect(scan2.findings).toHaveLength(6);
    await fo.get('/api/security/pan-scan').expect(403);
  });

  it('P63: dòng tiền 13 tuần: tuần bắt đầu thứ Hai, quá hạn dồn tuần đầu, tiền thuê có tăng giá, cảnh báo dưới mức tối thiểu', async () => {
    expect(weekStart('2026-12-12' as never)).toBe('2026-12-07');
    const rows = project('2026-12-07' as never, 1_000n, [
      { propertyId: 'X', date: '2026-11-01' as never, amount: -300n, kind: 'AP', label: 'quá hạn', overdue: true },
      { propertyId: 'X', date: '2026-12-15' as never, amount: 200n, kind: 'AR', label: 'tuần 2' },
      { propertyId: 'X', date: '2026-12-16' as never, amount: -1_200n, kind: 'LEASE', label: 'tuần 2' },
    ], 3);
    expect(rows.map((x) => x.closing)).toEqual([700n, -300n, -300n]);
    expect(rentAt(10_000_000n, 500, 12, '2025-03-10' as never, '2026-03-10' as never)).toBe(10_500_000n);
    expect(rentAt(10_000_000n, 500, 12, '2025-03-10' as never, '2026-03-09' as never)).toBe(10_000_000n);
    expect(monthlyDates(31, '2027-01-15' as never, '2027-03-31' as never)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);

    const fo = client(ctx.app, await login(ctx.app, 'h17.fo', PW));
    await fo.get('/api/finance/cash-forecast').expect(403);
    const mg2 = client(ctx.app, await login(ctx.app, 'h17.mg2', PW));
    await mg2.put('/api/properties/LE_GARDEN/cash-reserve').send({ amount: '1' }).expect(403);
    await mg2.put('/api/properties/LE_LODGE/cash-reserve').send({ amount: '999999999999999' }).expect(200);
    const f = (await mg2.get('/api/finance/cash-forecast').expect(200)).body;
    expect(f.perProperty.map((p: { propertyId: string }) => p.propertyId)).toEqual(['LE_LODGE']);
    expect(f.perProperty[0].rows).toHaveLength(13);
    expect(f.warnings.find((x: { id: string }) => x.id === 'LE_LODGE')).toMatchObject({ level: 'PROPERTY', week: 1 });
    const bi = (await mg2.get('/api/bi/executive').expect(200)).body;
    expect(bi.liquidity.some((x: { id: string }) => x.id === 'LE_LODGE')).toBe(true);
  });

  it('P64: TOTP chuẩn RFC 6238; bật 2 lớp, đăng nhập 2 bước, mã khôi phục một lần, bắt buộc theo vai trò', async () => {
    const rfc = base32Encode(Buffer.from('12345678901234567890'));
    expect(rfc).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(hotp(rfc, stepOf(59_000))).toBe('287082');
    expect(hotp(rfc, stepOf(1_111_111_109_000))).toBe('081804');
    expect(verifyTotp(rfc, '287082', 59_000 + 30_000)).toBe(1); // lệch 1 bước vẫn nhận
    expect(verifyTotp(rfc, '287082', 59_000 + 90_000)).toBeNull();

    const t0 = await login(ctx.app, 'h17.mg', PW);
    const mg = client(ctx.app, t0);
    expect((await mg.get('/api/auth/mfa').expect(200)).body).toMatchObject({ enabled: false });
    const { secret } = (await mg.post('/api/auth/mfa/setup').expect(200)).body;
    await mg.post('/api/auth/mfa/enable').send({ code: '000000' }).expect(400);
    const en = (await mg.post('/api/auth/mfa/enable').send({ code: hotp(secret, stepOf(Date.now())) }).expect(200)).body;
    expect(en.recoveryCodes).toHaveLength(8);
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'h17.mg' } })).totpSecret).not.toContain(secret); // lưu đã mã hoá
    await mg.get('/api/auth/me').expect(401); // phiên cũ hết hiệu lực
    const step1 = (await ctx.anon().post('/api/auth/login').send({ username: 'h17.mg', password: PW }).expect(200)).body;
    expect(step1).toMatchObject({ mfaRequired: true });
    expect(step1.accessToken).toBeUndefined();
    await ctx.anon().get('/api/auth/me').set('Authorization', `Bearer ${step1.mfaToken}`).expect(401); // vé chờ mã không dùng gọi API được
    await ctx.anon().post('/api/auth/login/mfa').send({ mfaToken: step1.mfaToken, code: '123456' }).expect(401);
    const ok = (await ctx.anon().post('/api/auth/login/mfa').send({ mfaToken: step1.mfaToken, code: hotp(secret, stepOf(Date.now()) + 1) }).expect(200)).body;
    await client(ctx.app, ok.accessToken).get('/api/auth/me').expect(200);
    // mã khôi phục dùng một lần
    const s2 = (await ctx.anon().post('/api/auth/login').send({ username: 'h17.mg', password: PW }).expect(200)).body;
    await ctx.anon().post('/api/auth/login/mfa').send({ mfaToken: s2.mfaToken, code: en.recoveryCodes[0] }).expect(200);
    const s3 = (await ctx.anon().post('/api/auth/login').send({ username: 'h17.mg', password: PW }).expect(200)).body;
    await ctx.anon().post('/api/auth/login/mfa').send({ mfaToken: s3.mfaToken, code: en.recoveryCodes[0] }).expect(401);
    expect(await ctx.prisma.auditLog.count({ where: { actor: 'h17.mg', action: { in: ['auth.mfa_enable', 'auth.mfa_recovery_used', 'auth.mfa_failed'] } } })).toBeGreaterThanOrEqual(3);

    // bắt buộc theo vai trò: quản lý chưa bật chỉ vào được trang tài khoản
    process.env.MFA_ENFORCE_ROLES = 'MANAGER';
    const mg2 = client(ctx.app, await login(ctx.app, 'h17.mg2', PW));
    expect((await mg2.get('/api/finance/cash-forecast').expect(403)).body.message).toMatch(/^MFA_REQUIRED/);
    expect((await mg2.get('/api/auth/mfa').expect(200)).body).toMatchObject({ required: true, enabled: false });
    await client(ctx.app, ok.accessToken).get('/api/finance/cash-forecast').expect(200); // đã bật thì làm việc bình thường
    delete process.env.MFA_ENFORCE_ROLES;
    // quản trị đặt lại khi mất điện thoại
    const uid = (await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'h17.mg' } })).id;
    await mg2.post(`/api/users/${uid}/mfa/reset`).send({ reason: 'Mất điện thoại, đã xác minh' }).expect(403);
    await ctx.http().post(`/api/users/${uid}/mfa/reset`).send({ reason: 'Mất điện thoại, đã xác minh qua quản lý' }).expect(200);
    expect((await ctx.anon().post('/api/auth/login').send({ username: 'h17.mg', password: PW }).expect(200)).body.accessToken).toBeTruthy();
  });

  it('P64: lễ tân chỉ thu tiền / tải file trong mạng nội bộ cơ sở; quản lý và tài khoản được miễn thì không giới hạn', async () => {
    expect(isExport({ path: '/api/properties/X/einvoices.csv', query: {} } as never)).toBe(true);
    expect(isExport({ path: '/api/reports/x', query: { format: 'xlsx' } } as never)).toBe(true);
    expect(isExport({ path: '/api/folios/1/payments', query: {} } as never)).toBe(false);

    await ctx.http().put('/api/config/properties/LE_GARDEN/network').send({ allowedIpCidrs: ['10.9.0.0/16'], reason: 'Mạng LAN lễ tân Garden' }).expect(200);
    await ctx.http().put('/api/config/properties/LE_GARDEN/network').send({ allowedIpCidrs: ['10.9.0.0/33'], reason: 'Sai dải mạng thử' }).expect(400);
    const fo = client(ctx.app, await login(ctx.app, 'h17.fo', PW));
    const w = window(1);
    const rm = (await ctx.prisma.room.findMany({ where: { propertyId: 'LE_GARDEN', roomType: { isSellable: true } }, orderBy: { number: 'desc' }, take: 2 }))[1];
    const res = (await fo.post('/api/reservations').send({ propertyId: 'LE_GARDEN', guest: { fullName: 'Khách mạng nội bộ' }, ...w, rooms: [{ roomId: rm.id }] }).set('X-Forwarded-For', '203.0.113.9').expect(201)).body; // tạo đặt phòng không giới hạn
    const folio = await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: res.id } });
    const pay = () => fo.post(`/api/folios/${folio.id}/payments`).send({ method: 'CASH', amount: '100000' });
    expect((await pay().set('X-Forwarded-For', '203.0.113.9').expect(403)).body.message).toMatch(/mạng nội bộ của LE_GARDEN/);
    await pay().set('X-Forwarded-For', '10.9.4.20').expect(201);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'security.network_block', actor: 'h17.fo' } })).toBe(1);
    // quản lý cơ sở không bị giới hạn
    const mgTok = (await ctx.anon().post('/api/auth/login').send({ username: 'h17.mg', password: PW }).expect(200)).body.accessToken;
    await client(ctx.app, mgTok).post(`/api/folios/${folio.id}/payments`).send({ method: 'CASH', amount: '1000' }).set('X-Forwarded-For', '203.0.113.9').expect(201);
    // miễn cho tài khoản
    const foId = (await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'h17.fo' } })).id;
    await ctx.http().put(`/api/users/${foId}/ip-exempt`).send({ exempt: true, reason: 'Trưởng ca trực từ xa có duyệt' }).expect(200);
    await pay().set('X-Forwarded-For', '203.0.113.9').expect(201);
  });
});
