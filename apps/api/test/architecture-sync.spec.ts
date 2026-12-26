import { cassoSignature } from '../src/payments/providers';
import { BookingService } from '../src/booking/booking.service';
import { makeApp, room, window } from './helpers';

process.env.SEPAY_WEBHOOK_API_KEY = 'sepay-sync-key';
process.env.CASSO_WEBHOOK_SECRET = 'casso-sync-secret';
delete process.env.VIETQR_ACCOUNT_NO; // chỉ dùng tài khoản khai báo trong payment_accounts

// tài khoản thật do migration 20270314010000 thêm sẵn (đang tắt); bộ test bật lên rồi tắt lại
const VCB_ACC = '3213038999';
const BIDV_ACC = '8605308999';

/**
 * 20/12/2026: đồng bộ kiến trúc theo yêu cầu của anh HungLD:
 * mã cơ sở LE_*, tổng tiền đặt phòng tách thuế, VietQR VCB + BIDV có nhật ký webhook chống gạch nợ hai lần,
 * khuyến mãi có hạn dùng và áp nhiều cơ sở, chống đặt trùng Villa Jardin khi 20 yêu cầu cùng lúc.
 */
describe('Đồng bộ kiến trúc (20/12/2026)', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let seq = 770000;
  beforeAll(async () => {
    ctx = await makeApp();
    const seeded = await ctx.prisma.paymentAccount.findMany({ where: { accountNo: { in: [VCB_ACC, BIDV_ACC] } } });
    expect(seeded.map((a) => `${a.bankCode}:${a.accountNo}:${a.memoPrefix}:${a.isActive}`).sort()).toEqual([`BIDV:${BIDV_ACC}:LCBIDV:false`, `VCB:${VCB_ACC}:LCVCB:false`]);
    for (const a of seeded) await ctx.http().patch(`/api/payment-accounts/${a.id}`).send({ isActive: true, isDefault: a.bankCode === 'VCB' }).expect(200);
  });
  afterAll(async () => {
    // CSDL kiểm thử dùng chung giữa các bộ test: tắt tài khoản và mã khuyến mãi đã tạo để bộ khác giữ cấu hình cũ
    for (const a of await ctx.prisma.paymentAccount.findMany()) await ctx.http().patch(`/api/payment-accounts/${a.id}`).send({ isActive: false }).expect(200);
    for (const p of await ctx.prisma.ratePromotion.findMany({ where: { code: { in: ['CHAIN5', 'SOON'] } } })) await ctx.http().patch(`/api/promotions/${p.id}`).send({ isActive: false }).expect(200);
    await ctx.app.close();
  });

  // ------------------------------------------------------------------ 1. mã cơ sở
  it('mã cơ sở cũ được đổi sang LE_* ở cổng đặt phòng; không tạo được cơ sở mới bằng mã cũ', async () => {
    const w = window(1);
    const oldCode = await ctx.anon().get('/api/booking/availability').query({ propertyId: 'villa', ...w }).expect(200);
    const newCode = await ctx.anon().get('/api/booking/availability').query({ propertyId: 'LE_JARDIN', ...w }).expect(200);
    expect(oldCode.body).toEqual(newCode.body);
    const r = await ctx.http().post('/api/config/properties').send({ id: 'GARDEN', name: 'Thử mã cũ', kind: 'HOTEL' }).expect(400);
    expect(r.body.message).toMatch(/mã cũ của LE_GARDEN/);
    for (const id of ['LE_GARDEN', 'LE_BOUTIQUE', 'LE_JARDIN', 'LE_LODGE', 'LE_HARMONY']) expect(await ctx.prisma.property.count({ where: { id } })).toBe(1);
    // CSDL không còn cơ sở nào mang mã cũ
    expect(await ctx.prisma.property.count({ where: { id: { in: ['GARDEN', 'HOTEL', 'VILLA', 'CAYSAO', 'SPA'] } } })).toBe(0);
  });

  // ------------------------------------------------------------------ 2. tách thuế
  it('đặt phòng có tổng tiền tách tiền thuần, phí phục vụ 5%, VAT, luôn bằng tổng các dòng folio', async () => {
    const r = await room(ctx.prisma, 'LE_LODGE', 'T01');
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: 'LE_LODGE', guest: { fullName: 'Khách Thuế' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201)).body;
    const folioId = res.folios[0].id as string;
    await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'ROOM', gross: '2268000', description: 'Tiền phòng' }).expect(201);
    await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'MINIBAR', gross: '108000', description: 'Minibar' }).expect(201);
    const got = (await ctx.http().get(`/api/reservations/${res.id}`).expect(200)).body.amounts;
    const sum = await ctx.prisma.folioLine.aggregate({ where: { folioId }, _sum: { net: true, serviceCharge: true, vat: true, gross: true } });
    expect(got).toMatchObject({ subtotalVnd: String(sum._sum.net), serviceChargeVnd: String(sum._sum.serviceCharge), vatVnd: String(sum._sum.vat), totalVnd: '2376000' });
    expect(BigInt(got.subtotalVnd) + BigInt(got.serviceChargeVnd) + BigInt(got.vatVnd) + BigInt(got.otherTaxVnd)).toBe(2376000n);
    // 2.268.000 = net × 1,05 × 1,08 → net 2.000.000, phí 100.000, VAT 8% 168.000
    const room1 = await ctx.prisma.folioLine.findFirstOrThrow({ where: { folioId, department: 'ROOM' } });
    expect(room1).toMatchObject({ net: 2_000_000n, serviceCharge: 100_000n, serviceChargeBp: 500 });
    expect([800, 1000]).toContain(room1.vatBp);
    // Chưa ghi gì thì trả 0, không lỗi
    const r2 = await room(ctx.prisma, 'LE_LODGE', 'T02');
    const empty = (await ctx.http().post('/api/reservations').send({ propertyId: 'LE_LODGE', guest: { fullName: 'Khách Chưa Ghi' }, ...window(1), rooms: [{ roomId: r2.id }] }).expect(201)).body;
    expect((await ctx.http().get(`/api/reservations/${empty.id}`).expect(200)).body.amounts).toMatchObject({ totalVnd: '0' });
  });

  // ------------------------------------------------------------------ 3 + 6. VietQR VCB, BIDV
  const newFolio = async (number: string, gross = '2268000') => {
    const r = await room(ctx.prisma, 'LE_LODGE', number);
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: 'LE_LODGE', guest: { fullName: 'Khách QR' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201)).body;
    await ctx.http().post(`/api/folios/${res.folios[0].id}/charges`).send({ department: 'ROOM', gross, description: 'Tiền phòng' }).expect(201);
    return { folioId: res.folios[0].id as string, code: res.code as string, id: res.id as string };
  };
  const sepay = (bank: 'VCB' | 'BIDV', ref: string, amount: number, ft = `FT${++seq}`, id = ++seq) =>
    ctx.http().post('/api/webhooks/sepay').set('Authorization', 'Apikey sepay-sync-key').send({
      id, gateway: bank === 'VCB' ? 'Vietcombank' : 'BIDV', transactionDate: '2026-12-20 10:15:00', accountNumber: bank === 'VCB' ? VCB_ACC : BIDV_ACC, subAccount: '',
      content: `${bank === 'VCB' ? 'IBFT' : 'BIDV'} ${ref} thanh toan phong`, transferType: 'in', description: '', transferAmount: amount, accumulated: 0, referenceCode: ft,
    });
  const balance = async (folioId: string) => (await ctx.http().get(`/api/folios/${folioId}`)).body.totals.balance as string;
  const log = (bankCode: string, ft: string) => ctx.prisma.paymentWebhookLog.findUniqueOrThrow({ where: { bankCode_bankTransactionId: { bankCode, bankTransactionId: ft } } });

  for (const bank of ['VCB', 'BIDV'] as const) {
    describe(`webhook ${bank}`, () => {
      const prefix = bank === 'VCB' ? 'LCVCB' : 'LCBIDV';
      const bin = bank === 'VCB' ? '970436' : '970418';
      const qr = async (folioId: string) => (await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send(bank === 'VCB' ? {} : { bankCode: 'BIDV' }).expect(201)).body;

      it('QR đúng ngân hàng, BIN, tiền tố nội dung chuyển khoản', async () => {
        const f = await newFolio(bank === 'VCB' ? 'T01' : 'T02');
        const req = await qr(f.folioId);
        expect(req).toMatchObject({ bankCode: bank, bankBin: bin, accountNo: bank === 'VCB' ? VCB_ACC : BIDV_ACC });
        expect(req.paymentRef).toMatch(new RegExp(`^${prefix}[2-9A-HJ-NP-Z]{8}$`));
        expect(req.qrPayload).toContain(req.paymentRef);
      });

      it('kịch bản 1: đúng tiền → gạch nợ đủ, nhật ký có mã đặt phòng', async () => {
        const f = await newFolio(bank === 'VCB' ? 'T01' : 'T02');
        const req = await qr(f.folioId);
        const ft = `FT${bank}1${++seq}`;
        expect((await sepay(bank, req.paymentRef, 2268000, ft).expect(200)).body).toEqual({ success: true, status: 'MATCHED', duplicate: false });
        expect(await balance(f.folioId)).toBe('0');
        expect(await log(bank, ft)).toMatchObject({ outcome: 'MATCHED', bookingCode: f.code, paymentRef: req.paymentRef, attempts: 1, amount: 2268000n });
        expect((await ctx.http().get(`/api/payment-requests/${req.paymentRef}`)).body).toMatchObject({ status: 'PAID', received: '2268000' });
      });

      it('kịch bản 2: thiếu tiền → chỉ ghi phần đã nhận, yêu cầu còn PARTIAL', async () => {
        const f = await newFolio(bank === 'VCB' ? 'T01' : 'T02');
        const req = await qr(f.folioId);
        const ft = `FT${bank}2${++seq}`;
        await sepay(bank, req.paymentRef, 2000000, ft).expect(200);
        expect(await balance(f.folioId)).toBe('268000');
        expect((await ctx.http().get(`/api/payment-requests/${req.paymentRef}`)).body).toMatchObject({ status: 'PARTIAL', received: '2000000' });
        expect(await log(bank, ft)).toMatchObject({ outcome: 'MATCHED_PARTIAL' });
      });

      it('kịch bản 3: cùng bank_transaction_id gọi 2 lần (kể cả song song, kể cả qua Casso) → chỉ gạch nợ 1 lần', async () => {
        const f = await newFolio(bank === 'VCB' ? 'T01' : 'T02');
        const req = await qr(f.folioId);
        const ft = `FT${bank}3${++seq}`;
        // SePay gửi lại cùng giao dịch hai lần cùng lúc (khác id gói tin, cùng số FT của ngân hàng)
        const [a, b] = await Promise.all([sepay(bank, req.paymentRef, 2268000, ft), sepay(bank, req.paymentRef, 2268000, ft)]);
        expect([a.body.duplicate, b.body.duplicate].sort()).toEqual([false, true]);
        // Casso cũng báo đúng giao dịch đó
        const data = { id: ++seq, reference: ft, description: `${req.paymentRef} thanh toan`, amount: 2268000, accountNumber: bank === 'VCB' ? VCB_ACC : BIDV_ACC, transactionDateTime: '2026-12-20 10:15:00' };
        const t = String(Math.floor(Date.now() / 1000));
        const casso = await ctx.http().post('/api/webhooks/casso').set('X-Casso-Signature', `t=${t},v1=${cassoSignature('casso-sync-secret', t, data)}`).send({ error: 0, data }).expect(200);
        expect(casso.body).toMatchObject({ duplicate: true });
        expect(await ctx.prisma.payment.count({ where: { folioId: f.folioId } })).toBe(1);
        expect(await balance(f.folioId)).toBe('0');
        expect(await log(bank, ft)).toMatchObject({ outcome: 'MATCHED', attempts: 3 });
        // CSDL chặn ghi trùng (bank_code, bank_transaction_id)
        await expect(ctx.prisma.paymentWebhookLog.create({ data: { provider: 'SEPAY', bankCode: bank, bankTransactionId: ft, amount: 1n, payload: {} } })).rejects.toThrow();
        // payload gốc không sửa, không xoá được
        await expect(ctx.prisma.$executeRawUnsafe(`UPDATE payment_webhook_logs SET payload = '{}'::jsonb WHERE bank_transaction_id = '${ft}'`)).rejects.toThrow(/nội dung gốc/);
        await expect(ctx.prisma.$executeRawUnsafe(`DELETE FROM payment_webhook_logs WHERE bank_transaction_id = '${ft}'`)).rejects.toThrow(/không được xoá/);
      });

      it('kịch bản 4: tiền về sau khi hết hạn giữ chỗ 15 phút', async () => {
        const L = 'LE_LODGE';
        const tnt = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: L, code: 'TNT' } })).id;
        const online = async () => {
          const h = (await ctx.anon().post('/api/booking/holds').send({ propertyId: L, roomTypeId: tnt, ...window(1) }).expect(201)).body;
          const c = (await ctx.anon().post(`/api/booking/holds/${h.holdToken}/confirm`).send({ guest: { fullName: 'Khách Online', phone: '0901111333' }, consent: true }).expect(200)).body;
          const left = new Date(c.payBy).getTime() - Date.now();
          expect(left).toBeGreaterThan(14 * 60_000);
          expect(left).toBeLessThanOrEqual(15 * 60_000);
          expect(c.payment.paymentRef).toMatch(/^LCVCB/); // tài khoản mặc định VCB
          const r = await ctx.prisma.reservation.findFirstOrThrow({ where: { code: h.reservationCode }, include: { folios: true } });
          // khách tự chuyển vào tài khoản đang thử: dùng QR của ngân hàng đó
          const ref = bank === 'VCB' ? c.payment.paymentRef : (await ctx.http().post(`/api/folios/${r.folios[0].id}/payment-requests`).send({ bankCode: 'BIDV', amount: String(c.total) }).expect(201)).body.paymentRef;
          return { r, ref, total: Number(c.total) };
        };
        // 4a. hết hạn, bộ dọn đã huỷ và trả phòng → tiền vẫn ghi folio (không mất), đánh dấu LATE_AFTER_HOLD để lễ tân xử lý
        const a = await online();
        await ctx.app.get(BookingService).releaseExpiredBookingHolds(new Date(Date.now() + 16 * 60_000));
        expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: a.r.id } })).status).toBe('CANCELLED');
        const ftA = `FT${bank}4A${++seq}`;
        await sepay(bank, a.ref, a.total, ftA).expect(200);
        expect(await ctx.prisma.payment.count({ where: { folioId: a.r.folios[0].id, method: 'VIETQR' } })).toBe(1);
        expect(await log(bank, ftA)).toMatchObject({ outcome: 'LATE_AFTER_HOLD', bookingCode: a.r.code });
        expect(await ctx.prisma.auditLog.count({ where: { action: 'reservation.late_payment', entityId: a.r.id } })).toBe(1);
        expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: a.r.id } })).status).toBe('CANCELLED');
        // 4b. hết hạn nhưng bộ dọn chưa chạy (phòng vẫn đang giữ) → nhận tiền thì giữ luôn đặt phòng
        const b = await online();
        await ctx.prisma.reservation.update({ where: { id: b.r.id }, data: { holdExpiresAt: new Date(Date.now() - 60_000) } });
        const ftB = `FT${bank}4B${++seq}`;
        await sepay(bank, b.ref, b.total, ftB).expect(200);
        expect(await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: b.r.id } })).toMatchObject({ status: 'CONFIRMED', holdExpiresAt: null });
        expect(await log(bank, ftB)).toMatchObject({ outcome: 'MATCHED' });
        await ctx.app.get(BookingService).releaseExpiredBookingHolds(new Date(Date.now() + 16 * 60_000));
        expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: b.r.id } })).status).toBe('CONFIRMED');
      });
    });
  }

  it('kế toán xem nhật ký webhook theo mã đặt phòng; chỉ quản trị chuỗi khai báo tài khoản', async () => {
    const rows = (await ctx.http().get('/api/payment-webhook-logs').query({ outcome: 'LATE_AFTER_HOLD' }).expect(200)).body;
    expect(rows.length).toBe(2);
    expect(rows.map((r: { bankCode: string }) => r.bankCode).sort()).toEqual(['BIDV', 'VCB']);
    await ctx.http().post('/api/payment-accounts').send({ bankCode: 'VCB', accountNo: VCB_ACC, accountName: 'Trung' }).expect(409);
    await ctx.http().post('/api/payment-accounts').send({ bankCode: 'XYZ', accountNo: '123456789', accountName: 'Khong ho tro' }).expect(400);
    await expect(ctx.prisma.$executeRawUnsafe(`INSERT INTO payment_accounts (id, bank_code, bank_bin, account_no, account_name, memo_prefix) VALUES (gen_random_uuid(), 'VCB', '970418', '999999', 'SAI BIN', 'LCSAI')`)).rejects.toThrow(/payment_accounts_bin_chk/);
  });

  // ------------------------------------------------------------------ 5. khuyến mãi
  it('khuyến mãi: hạn dùng mã và áp cho nhiều cơ sở', async () => {
    const G = 'LE_GARDEN', J = 'LE_JARDIN';
    const jt = (await room(ctx.prisma, J, 'V1-R1')).roomTypeId;
    const lt = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: 'LE_LODGE', code: 'TNT' } })).id;
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
    await ctx.http().post(`/api/properties/${G}/promotions`).send({ code: 'CHAIN5', name: 'Toàn chuỗi 5%', kind: 'PERCENT', valueBp: 500, applicablePropertyIds: [J], validFrom: day(-1), validTo: day(30) }).expect(201);
    await ctx.http().post(`/api/properties/${G}/promotions`).send({ code: 'SOON', name: 'Chưa mở', kind: 'PERCENT', valueBp: 500, validFrom: day(5) }).expect(201);
    await ctx.http().post(`/api/properties/${G}/promotions`).send({ code: 'BAD', name: 'Sai hạn', kind: 'PERCENT', valueBp: 500, validFrom: day(5), validTo: day(1) }).expect(400);
    await ctx.http().post(`/api/properties/${G}/promotions`).send({ code: 'NOPROP', name: 'Cơ sở lạ', kind: 'PERCENT', valueBp: 500, applicablePropertyIds: ['LE_KHONGCO'] }).expect(400);
    const w = window(2);
    const q = (pid: string, roomTypeId: string, promo: string) => ctx.http().get(`/api/properties/${pid}/rate-quote`).query({ roomTypeId, ...w, promo });
    const ok = (await q(J, jt, 'CHAIN5').expect(200)).body; // mã của Garden dùng được ở Villa Jardin
    expect(ok.promotions.map((a: { code: string }) => a.code)).toEqual(['CHAIN5']);
    expect((await q('LE_LODGE', lt, 'CHAIN5').expect(400)).body.message).toMatch(/không có hoặc đã ngừng/); // Lodge không được áp
    const gt = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: G, isSellable: true } })).id;
    expect((await q(G, gt, 'SOON').expect(400)).body.message).toMatch(/chưa đến hạn hoặc đã hết hạn/);
    // hết hạn dùng
    const chain = await ctx.prisma.ratePromotion.findFirstOrThrow({ where: { propertyId: G, code: 'CHAIN5' } });
    await ctx.http().patch(`/api/promotions/${chain.id}`).send({ validFrom: day(-10), validTo: day(-1) }).expect(200);
    await q(J, jt, 'CHAIN5').expect(400);
  });

  // ------------------------------------------------------------------ 4. Spa không dùng phòng qua đêm
  it('Le Harmony: không có phòng lưu trú; dịch vụ spa tính theo phút, lịch hẹn có kỹ thuật viên, gắn được đặt phòng', async () => {
    expect(await ctx.prisma.room.count({ where: { propertyId: 'LE_HARMONY' } })).toBe(0);
    expect(await ctx.prisma.spaService.count({ where: { propertyId: 'LE_HARMONY', durationMin: { gt: 0 } } })).toBeGreaterThan(0);
    const cols = await ctx.prisma.$queryRaw<{ column_name: string }[]>`SELECT column_name FROM information_schema.columns WHERE table_name = 'spa_appointments'`;
    expect(cols.map((c) => c.column_name)).toEqual(expect.arrayContaining(['starts_at', 'ends_at', 'therapist_id', 'reservation_id', 'service_id']));
  });

  // ------------------------------------------------------------------ 6. 20 yêu cầu đồng thời Villa Jardin
  it('20 yêu cầu đồng thời trên LE_JARDIN (nguyên căn + phòng lẻ): không bao giờ bán trùng', async () => {
    const villa = await room(ctx.prisma, 'LE_JARDIN', 'V2');
    const kids = await Promise.all(['V2-R1', 'V2-R2', 'V2-R3'].map((n) => room(ctx.prisma, 'LE_JARDIN', n)));
    const targets = Array.from({ length: 20 }, (_, i) => (i % 4 === 0 ? villa : kids[i % 3]));
    for (let round = 0; round < 3; round++) {
      const w = window(2);
      const all = await Promise.all(targets.map((t, i) => ctx.http().post('/api/reservations').send({ propertyId: 'LE_JARDIN', guest: { fullName: `Khách đồng thời ${round}-${i}` }, ...w, rooms: [{ roomId: t.id }] })));
      expect(all.every((r) => r.status === 201 || r.status === 409)).toBe(true);
      const wins = targets.filter((_, i) => all[i].status === 201);
      const villaWins = wins.filter((t) => t.id === villa.id).length;
      const kidWins = wins.filter((t) => t.id !== villa.id);
      // hoặc đúng 1 nguyên căn, hoặc mỗi phòng lẻ tối đa 1 — không bao giờ cả hai
      expect(villaWins <= 1).toBe(true);
      expect(villaWins === 1 ? kidWins.length : 0).toBe(0);
      expect(new Set(kidWins.map((k) => k.id)).size).toBe(kidWins.length);
      expect(wins.length).toBeGreaterThan(0);
      // CSDL: mỗi phòng mỗi đêm chỉ một dòng chiếm dụng
      const nights = await ctx.prisma.roomNight.findMany({ where: { roomId: { in: [villa.id, ...kids.map((k) => k.id)] }, night: { gte: new Date(w.checkIn + 'T00:00:00Z'), lt: new Date(w.checkOut + 'T00:00:00Z') } } });
      expect(new Set(nights.map((n) => `${n.roomId}:${n.night.toISOString()}`)).size).toBe(nights.length);
    }
  });
  // ------------------------------------------------------------------ VAT 8% hết hạn (NQ 204/2025/QH15)
  it('VAT: 8% đến hết 31/12/2026, từ 01/01/2027 về 10%; rượu vẫn 10%, bồi thường 0%', async () => {
    delete process.env.VAT_REDUCTION_UNTIL; // dùng ngày hết hạn thật
    const p = await ctx.prisma.property.findUniqueOrThrow({ where: { id: 'LE_GARDEN' } });
    expect(p.defaultVatBp).toBe(800);
    const pv = async (department: string, on: string) =>
      (await ctx.http().get(`/api/accounting/tax-rules/preview?propertyId=LE_GARDEN&department=${department}&gross=1134000&on=${on}`).expect(200)).body.split;
    const before = await pv('ROOM', '2026-12-31');
    const after = await pv('ROOM', '2027-01-01');
    expect(before.vatBp).toBe(800);
    expect(after.vatBp).toBe(1000);
    // giá đã gồm phí phục vụ 5% và VAT: cùng giá bán, phần tiền phòng giảm khi VAT tăng
    expect(BigInt(after.net)).toBeLessThan(BigInt(before.net));
    expect(BigInt(after.net) + BigInt(after.serviceCharge) + BigInt(after.vat)).toBe(1134000n);
    expect((await pv('FB_ALCOHOL', '2026-12-31')).vatBp).toBe(1000);
    expect((await pv('DAMAGE', '2027-01-01')).vatBp).toBe(0);
  });
});
