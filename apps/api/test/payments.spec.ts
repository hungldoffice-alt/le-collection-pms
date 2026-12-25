import { createHmac } from 'crypto';
import { io, Socket } from 'socket.io-client';
import { buildVietQr, crc16 } from '@lc/shared';
import { cassoSignature } from '../src/payments/providers';
import { makeApp, room, window } from './helpers';

process.env.VIETQR_ACCOUNT_NO = '0123456789';
process.env.VIETQR_ACCOUNT_NAME = 'CONG TY LE COLLECTION';
process.env.SEPAY_WEBHOOK_API_KEY = 'sepay-test-key';
process.env.SEPAY_WEBHOOK_SECRET = 'sepay-hmac-secret';
process.env.CASSO_WEBHOOK_SECRET = 'casso-test-secret';

let txnSeq = 900000;
const sepayBody = (ref: string, amount: number | bigint, extra: Record<string, unknown> = {}) => ({
  id: ++txnSeq, gateway: 'MBBank', transactionDate: '2026-12-08 10:15:00', accountNumber: '0123456789', subAccount: '', code: null,
  content: `MBVCB.1234.${ref} chuyen tien phong`, transferType: 'in', description: '', transferAmount: Number(amount), accumulated: 0, referenceCode: 'FT' + txnSeq, ...extra,
});

describe('VietQR động và webhook ngân hàng tự gạch nợ', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const newFolio = async (number = 'T02', rate = '2268000') => {
    const r = await room(ctx.prisma, 'LE_LODGE', number);
    const res = await ctx.http().post('/api/reservations').send({ propertyId: 'LE_LODGE', guest: { fullName: 'Khách QR' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201);
    const folioId = res.body.folios[0].id as string;
    await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'ROOM', gross: rate, description: 'Tiền phòng' }).expect(201);
    return folioId;
  };
  const sepay = (body: object, key = 'sepay-test-key') => ctx.http().post('/api/webhooks/sepay').set('Authorization', `Apikey ${key}`).send(body);
  const balance = async (folioId: string) => (await ctx.http().get(`/api/folios/${folioId}`)).body.totals.balance as string;

  beforeAll(async () => {
    ctx = await makeApp();
  });
  afterAll(async () => ctx.app.close());

  it('tạo QR theo số dư folio, chuỗi EMVCo hợp lệ, có payment_ref trong nội dung', async () => {
    const folioId = await newFolio();
    const r = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({}).expect(201);
    expect(r.body).toMatchObject({ amount: '2268000', status: 'PENDING', bankBin: '970422', accountNo: '0123456789' });
    expect(r.body.paymentRef).toMatch(/^LC[2-9A-HJ-NP-Z]{8}$/);
    expect(r.body.qrPayload).toBe(buildVietQr({ bankBin: '970422', accountNo: '0123456789', amount: 2268000n, memo: r.body.paymentRef }));
    expect(crc16(r.body.qrPayload.slice(0, -4))).toBe(r.body.qrPayload.slice(-4));
    await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({ amount: '0' }).expect(400);
  });

  it('SePay: sai khoá bị từ chối; đúng khoá thì gạch nợ, gửi lại không ghi trùng', async () => {
    const folioId = await newFolio();
    const { body: req } = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({}).expect(201);
    const body = sepayBody(req.paymentRef.toLowerCase(), 2268000);
    await sepay(body, 'wrong').expect(401);
    const ok = await sepay(body).expect(200);
    expect(ok.body).toEqual({ success: true, status: 'MATCHED', duplicate: false });
    const again = await sepay(body).expect(200);
    expect(again.body).toMatchObject({ success: true, duplicate: true });
    expect(await balance(folioId)).toBe('0');
    const pays = await ctx.prisma.payment.findMany({ where: { folioId } });
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ method: 'VIETQR', amount: 2268000n });
    expect((await ctx.http().get(`/api/payment-requests/${req.paymentRef}`)).body).toMatchObject({ status: 'PAID', received: '2268000' });
  });

  it('gọi webhook không có thân thì bị từ chối 401, không lỗi 500', async () => {
    await ctx.http().post('/api/webhooks/sepay').expect(401);
    await ctx.http().post('/api/webhooks/sepay').set('Authorization', 'Apikey wrong').expect(401);
    await ctx.http().post('/api/webhooks/casso').expect(401);
    await ctx.http().post('/api/webhooks/casso').set('X-Casso-Signature', `t=1,v1=${'0'.repeat(128)}`).expect(401);
  });

  it('5 lần gửi đồng thời cùng một giao dịch chỉ ghi một khoản', async () => {
    const folioId = await newFolio('T03');
    const { body: req } = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({}).expect(201);
    const body = sepayBody(req.paymentRef, 2268000);
    const rs = await Promise.all(Array.from({ length: 5 }, () => sepay(body)));
    expect(rs.every((r) => r.status === 200 && r.body.success === true)).toBe(true);
    expect(rs.filter((r) => r.body.duplicate === false)).toHaveLength(1);
    expect(await ctx.prisma.payment.count({ where: { folioId } })).toBe(1);
  });

  it('chuyển thiếu thì PARTIAL, chuyển tiếp đủ thì PAID', async () => {
    const folioId = await newFolio();
    const { body: req } = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({}).expect(201);
    await sepay(sepayBody(req.paymentRef, 1000000)).expect(200);
    expect((await ctx.http().get(`/api/payment-requests/${req.paymentRef}`)).body).toMatchObject({ status: 'PARTIAL', received: '1000000' });
    await sepay(sepayBody(req.paymentRef, 1268000)).expect(200);
    expect((await ctx.http().get(`/api/payment-requests/${req.paymentRef}`)).body).toMatchObject({ status: 'PAID', received: '2268000' });
    expect(await balance(folioId)).toBe('0');
  });

  it('phòng đã nhả: mã cũ báo roomReleased, mã tạo sau khi huỷ (thu phí huỷ) vẫn trả được', async () => {
    const folioId = await newFolio();
    const { body: old } = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({}).expect(201);
    expect((await ctx.anon().get(`/api/payment-requests/${old.paymentRef}`)).body).toMatchObject({ roomReleased: false });
    const f = await ctx.prisma.folio.findUniqueOrThrow({ where: { id: folioId } });
    await ctx.prisma.reservation.update({ where: { id: f.reservationId! }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    expect((await ctx.anon().get(`/api/payment-requests/${old.paymentRef}`)).body).toMatchObject({ roomReleased: true });
    const { body: fee } = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({ amount: '500000' }).expect(201);
    expect((await ctx.anon().get(`/api/payment-requests/${fee.paymentRef}`)).body).toMatchObject({ roomReleased: false });
  });

  it('không có mã thì UNMATCHED, kế toán gán tay vào folio; tiền ra thì bỏ qua', async () => {
    const folioId = await newFolio();
    const r = await sepay(sepayBody('', 500000, { content: 'NGUYEN VAN A chuyen khoan tien phong' })).expect(200);
    expect(r.body.status).toBe('UNMATCHED');
    const t = await ctx.prisma.bankTransaction.findFirstOrThrow({ where: { providerTxnId: String(txnSeq) } });
    const list = await ctx.http().get('/api/bank-transactions?status=UNMATCHED').expect(200);
    expect(list.body.some((x: { id: string }) => x.id === t.id)).toBe(true);
    await ctx.http().post(`/api/bank-transactions/${t.id}/match`).send({ folioId }).expect(201);
    await ctx.http().post(`/api/bank-transactions/${t.id}/match`).send({ folioId }).expect(409);
    expect(await balance(folioId)).toBe('1768000');
    const out = await sepay(sepayBody('LCXXXXXXXX', 100000, { transferType: 'out' })).expect(200);
    expect(out.body.status).toBe('IGNORED');
  });

  it('SePay HMAC-SHA256: chữ ký đúng thì nhận, quá 5 phút thì từ chối', async () => {
    const folioId = await newFolio();
    const { body: req } = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({}).expect(201);
    const raw = JSON.stringify(sepayBody(req.paymentRef, 2268000));
    const sign = (ts: number) => 'sha256=' + createHmac('sha256', 'sepay-hmac-secret').update(`${ts}.${raw}`).digest('hex');
    const old = Math.floor(Date.now() / 1000) - 600;
    await ctx.http().post('/api/webhooks/sepay').set('Content-Type', 'application/json').set('X-SePay-Timestamp', String(old)).set('X-SePay-Signature', sign(old)).send(raw).expect(401);
    const now = Math.floor(Date.now() / 1000);
    const ok = await ctx.http().post('/api/webhooks/sepay').set('Content-Type', 'application/json').set('X-SePay-Timestamp', String(now)).set('X-SePay-Signature', sign(now)).send(raw).expect(200);
    expect(ok.body.status).toBe('MATCHED');
  });

  it('Casso v2: kiểm chữ ký X-Casso-Signature rồi gạch nợ', async () => {
    const folioId = await newFolio();
    const { body: req } = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({}).expect(201);
    const data = { id: ++txnSeq, reference: 'FT999', description: `${req.paymentRef} thanh toan`, amount: 2268000, runningBalance: 0, transactionDateTime: '2026-12-08 11:00:00', accountNumber: '0123456789', bankName: 'MBBank', bankAbbreviation: 'MB', virtualAccountNumber: '', virtualAccountName: '', counterAccountName: 'NGUYEN VAN A', counterAccountNumber: '111', counterAccountBankId: '970415', counterAccountBankName: 'VietinBank' };
    const t = String(Date.now());
    await ctx.http().post('/api/webhooks/casso').set('X-Casso-Signature', `t=${t},v1=${'0'.repeat(128)}`).send({ error: 0, data }).expect(401);
    const ok = await ctx.http().post('/api/webhooks/casso').set('X-Casso-Signature', `t=${t},v1=${cassoSignature('casso-test-secret', t, data)}`).send({ error: 0, data }).expect(200);
    expect(ok.body).toMatchObject({ error: 0, status: 'MATCHED' });
    expect(await balance(folioId)).toBe('0');
  });

  it('báo realtime qua WebSocket khi tiền vào', async () => {
    await ctx.app.listen(0);
    const port = (ctx.app.getHttpServer().address() as { port: number }).port;
    const folioId = await newFolio();
    const { body: req } = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({}).expect(201);
    const sock: Socket = io(`http://127.0.0.1:${port}/realtime`, { transports: ['websocket'] });
    try {
      const joined = await sock.timeout(5000).emitWithAck('subscribe', { rooms: [`pay:${req.paymentRef}`] });
      expect(joined).toEqual({ joined: [`pay:${req.paymentRef}`] });
      const got = new Promise<Record<string, unknown>>((res) => sock.once('payment.received', res));
      await sepay(sepayBody(req.paymentRef, 2268000)).expect(200);
      expect(await got).toMatchObject({ paymentRef: req.paymentRef, folioId, status: 'PAID', amount: '2268000', balance: '0' });
    } finally {
      sock.close();
    }
  });
});
