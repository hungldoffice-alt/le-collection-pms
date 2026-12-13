import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { join } from 'path';
import { RedisService } from '../src/redis/redis.service';
import { makeApp, room, window } from './helpers';

process.env.VIETQR_ACCOUNT_NO = '0123456789';
process.env.VIETQR_ACCOUNT_NAME = 'CONG TY LE COLLECTION';
process.env.SEPAY_WEBHOOK_API_KEY = 'sepay-chaos-key';
process.env.CASSO_WEBHOOK_SECRET = 'casso-chaos-secret';

const G = 'LE_GARDEN';
let seq = 7_700_000;
const sepayBody = (ref: string, amount: number, id = ++seq) => ({
  id, gateway: 'MBBank', transactionDate: '2026-12-08 10:15:00', accountNumber: '0123456789', subAccount: '', code: null,
  content: `MBVCB.9.${ref} chuyen tien`, transferType: 'in', description: '', transferAmount: amount, accumulated: 0, referenceCode: 'FT' + id,
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Gia cố đợt 47 (Phase 179): bộ kiểm tra chịu lỗi. Redis mất kết nối, webhook ngân hàng dồn dập / gửi lại, thu tiền và đóng folio
 * cùng lúc, huỷ thu hai lần cùng lúc, sao lưu rồi khôi phục vào CSDL tạm và kiểm tra toàn vẹn.
 */
describe('Gia cố đợt 47: chịu lỗi', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const balance = async (folioId: string) => BigInt((await ctx.http().get(`/api/folios/${folioId}`).expect(200)).body.totals.balance);
  const walkIn = async (gross = '1000000') => {
    const f = await ctx.prisma.folio.create({ data: { propertyId: G, label: 'Khách lẻ chịu lỗi' } });
    await ctx.http().post(`/api/folios/${f.id}/charges`).send({ department: 'SPA', gross, description: 'Dịch vụ spa' }).expect(201);
    return f.id;
  };

  beforeAll(async () => {
    ctx = await makeApp();
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('Redis mất kết nối: đếm tần suất chuyển sang bộ nhớ (vẫn chặn), khoá tác vụ nền chuyển sang khoá thuê trong CSDL (một máy chạy), máy chết giữa chừng thì khoá hết hạn và máy khác lấy lại', async () => {
    const prev = process.env.REDIS_URL;
    process.env.REDIS_URL = 'redis://127.0.0.1:1'; // cổng không có Redis
    const a = new RedisService(ctx.prisma);
    const b = new RedisService(ctx.prisma);
    process.env.REDIS_URL = prev;
    try {
      const hits: boolean[] = [];
      for (let i = 0; i < 5; i++) hits.push(await a.rateLimit('chaos:ip', 3, 60));
      expect(hits).toEqual([true, true, true, false, false]);
      expect((await a.peek('chaos:ip')).count).toBe(5);
      await a.clear('chaos:ip');
      expect(await a.rateLimit('chaos:ip', 3, 60)).toBe(true);
      expect(a.fallbacks.rateLimit).toBeGreaterThan(0);

      const relA = await a.tryLock('chaos-scan', 60_000);
      expect(relA).toBeTruthy();
      expect(await b.tryLock('chaos-scan', 60_000)).toBeNull();
      expect(a.fallbacks.lock + b.fallbacks.lock).toBe(2);
      await relA!();
      const relB = await b.tryLock('chaos-scan', 60_000);
      expect(relB).toBeTruthy();
      await relB!();
      // Redis đã đánh dấu mất kết nối: lệnh sau đi thẳng đường dự phòng, không chờ thử lại
      const t0 = Date.now();
      for (let i = 0; i < 20; i++) await a.rateLimit('chaos:fast', 100, 60);
      expect(Date.now() - t0).toBeLessThan(1000);
      // máy giữ khoá chết (không nhả): khoá hết hạn thì máy khác lấy được, và khoá cũ không nhả được khoá mới
      const dead = await a.tryLock('chaos-crash', 30);
      expect(dead).toBeTruthy();
      expect(await b.tryLock('chaos-crash', 60_000)).toBeNull();
      await sleep(60);
      const takeover = await b.tryLock('chaos-crash', 60_000);
      expect(takeover).toBeTruthy();
      await dead!();
      expect(await ctx.prisma.jobLease.count({ where: { key: 'chaos-crash' } })).toBe(1);
      await takeover!();
      expect(await ctx.prisma.jobLease.count({ where: { key: { startsWith: 'chaos-' } } })).toBe(0);
    } finally {
      a.client.disconnect();
      b.client.disconnect();
    }
    // /health hiện số lần dùng đường dự phòng
    const h = await ctx.anon().get('/api/health');
    expect(h.body.checks.redis.fallbacks).toMatchObject({ rateLimit: expect.any(Number), lock: expect.any(Number) });
  }, 60_000);

  it('Webhook ngân hàng dồn dập và gửi lại: 30 lần cùng một giao dịch + giao dịch khác xen kẽ chỉ ghi đúng mỗi giao dịch một lần, số dư folio giảm đúng một lần', async () => {
    const r = await room(ctx.prisma, 'LE_LODGE', 'T01');
    const res = await ctx.http().post('/api/reservations').send({ propertyId: 'LE_LODGE', guest: { fullName: 'Khách chịu lỗi' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201);
    const folioId = res.body.folios[0].id as string;
    await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'ROOM', gross: '3000000', description: 'Tiền phòng' }).expect(201);
    const { body: req } = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({ amount: '1000000' }).expect(201);
    const { body: req2 } = await ctx.http().post(`/api/folios/${folioId}/payment-requests`).send({ amount: '500000' }).expect(201);
    const same = sepayBody(req.paymentRef, 1000000);
    const other = sepayBody(req2.paymentRef, 500000);
    const send = (b: object) => ctx.anon().post('/api/webhooks/sepay').set('Authorization', 'Apikey sepay-chaos-key').send(b);
    const rs = await Promise.all([...Array.from({ length: 30 }, () => send(same)), ...Array.from({ length: 5 }, () => send(other))]);
    expect(rs.every((x) => x.status === 200)).toBe(true);
    expect(rs.filter((x) => x.body.duplicate === false)).toHaveLength(2);
    expect(await ctx.prisma.bankTransaction.count({ where: { provider: 'SEPAY', providerTxnId: { in: [String(same.id), String(other.id)] } } })).toBe(2);
    expect(await ctx.prisma.payment.count({ where: { folioId } })).toBe(2);
    expect(await balance(folioId)).toBe(1_500_000n);
    // gửi lại sau (nhà cung cấp thử lại khi mất mạng): trả kết quả cũ
    const again = await send(same).expect(200);
    expect(again.body.duplicate).toBe(true);
    expect(await balance(folioId)).toBe(1_500_000n);
  });

  it('Đóng folio và thu tiền cùng lúc: không bao giờ có folio đã đóng còn số dư; thu sau khi đóng bị CSDL từ chối (FOLIO_CLOSED)', async () => {
    for (let i = 0; i < 6; i++) {
      const folioId = await walkIn('1000000');
      await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CASH', amount: '1000000' }).expect(201);
      const [closeR, payR] = await Promise.all([
        ctx.http().post(`/api/folios/${folioId}/close`),
        ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CASH', amount: '100000' }),
      ]);
      const f = await ctx.prisma.folio.findUniqueOrThrow({ where: { id: folioId } });
      const bal = await balance(folioId);
      if (f.status === 'CLOSED') {
        expect(bal).toBe(0n);
        expect(payR.status).toBe(409);
      } else {
        expect(closeR.status).toBe(409);
        expect(bal).toBe(-100_000n);
      }
    }
    // ghi thẳng vào folio đã đóng (đường không qua kiểm tra của ứng dụng) cũng bị chặn, mỗi lần ghi tăng posting_seq
    const folioId = await walkIn('200000');
    const seq0 = (await ctx.prisma.folio.findUniqueOrThrow({ where: { id: folioId } })).postingSeq;
    expect(seq0).toBeGreaterThan(0n);
    await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CASH', amount: '200000' }).expect(201);
    expect((await ctx.prisma.folio.findUniqueOrThrow({ where: { id: folioId } })).postingSeq).toBe(seq0 + 1n);
    await ctx.http().post(`/api/folios/${folioId}/close`).expect(201);
    const pay = await ctx.prisma.payment.findFirstOrThrow({ where: { folioId } });
    await expect(ctx.prisma.payment.create({ data: { folioId, propertyId: G, businessDate: pay.businessDate, method: 'CASH', amount: 5000n } })).rejects.toThrow(/FOLIO_CLOSED/);
    const e = await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'SPA', gross: '10000', description: 'Thêm' });
    expect(e.status).toBe(409);
  });

  it('Huỷ cùng một khoản thu 5 lần cùng lúc chỉ ghi một dòng hoàn; giảm trừ cùng một dòng cùng lúc không vượt phần còn lại', async () => {
    const folioId = await walkIn('800000');
    const p = (await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CASH', amount: '800000' }).expect(201)).body;
    const rs = await Promise.all(Array.from({ length: 5 }, () => ctx.http().post(`/api/folios/${folioId}/payments/${p.id}/void`).send({ reason: 'Thu nhầm khách' })));
    expect(rs.filter((x) => x.status === 201)).toHaveLength(1);
    expect(rs.filter((x) => x.status === 409)).toHaveLength(4);
    const rev = await ctx.prisma.payment.aggregate({ where: { reversalOfId: p.id }, _sum: { amount: true } });
    expect(rev._sum.amount).toBe(-800_000n);
    const line = await ctx.prisma.folioLine.findFirstOrThrow({ where: { folioId, type: 'CHARGE' } });
    const rb = await Promise.all(Array.from({ length: 4 }, () => ctx.http().post(`/api/folio-lines/${line.id}/rebate`).send({ reason: 'Giảm giá khách quen', amount: '300000' })));
    expect(rb.filter((x) => x.status === 201)).toHaveLength(2); // 800k: hai lần 300k, lần ba còn 200k nên bị từ chối
    const back = await ctx.prisma.folioLine.aggregate({ where: { reversalOfId: line.id }, _sum: { gross: true } });
    expect(back._sum.gross).toBe(-600_000n);
  });

  it('Sao lưu (pg_dump) rồi khôi phục vào CSDL tạm: số dòng các bảng chính, kết quả kiểm tra toàn vẹn và trigger bảo vệ giống hệt bản gốc', async () => {
    const url = new URL(process.env.DATABASE_URL!);
    url.search = '';
    const src = url.toString();
    const tmp = `lcpms_restore_${Date.now()}`;
    const admin = new URL(src);
    admin.pathname = '/postgres';
    const env = { ...process.env, PGPASSWORD: decodeURIComponent(url.password) || process.env.PGPASSWORD || '' };
    const file = join('/tmp', `${tmp}.dump`);
    const sql = readFileSync(join(__dirname, '../../../deploy/backup/integrity-checks.sql'), 'utf8');
    const checks = async (db: { $queryRawUnsafe: (q: string) => Promise<unknown> }) =>
      Object.fromEntries(((await db.$queryRawUnsafe(sql)) as { name: string; bad: number }[]).map((r) => [r.name, Number(r.bad)]));
    const counts = (dbUrl: string) =>
      execFileSync('psql', [dbUrl, '-tA', '-F', ' ', '-c', ['properties', 'reservations', 'folios', 'folio_lines', 'payments', 'gl_entries', 'gl_lines', 'bank_transactions', 'job_leases', '_prisma_migrations'].map((t) => `SELECT '${t}', count(*) FROM "${t}"`).join(' UNION ALL ')], { env, encoding: 'utf8' });
    execFileSync('pg_dump', ['-Fc', '-f', file, src], { env });
    execFileSync('psql', [admin.toString(), '-qc', `CREATE DATABASE ${tmp}`], { env });
    const dst = new URL(src);
    dst.pathname = `/${tmp}`;
    try {
      // pg_restore ra SQL rồi psql dừng ở lỗi đầu tiên (tương đương --exit-on-error). Máy CI có thể cài pg_dump mới hơn
      // máy chủ (ubuntu-26.04: bản 18, CSDL bản 16): bản 17+ ghi "SET transaction_timeout = 0;" mà Postgres 16 không biết,
      // nên bỏ đúng dòng đó khi máy chủ < 17. Máy thật sao lưu bằng pg_dump trong container cùng bản nên không gặp.
      const serverMajor = Math.floor(Number(execFileSync('psql', [src, '-tAc', 'SHOW server_version_num'], { env, encoding: 'utf8' }).trim()) / 10000);
      let restoreSql = execFileSync('pg_restore', ['--no-owner', '-f', '-', file], { env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
      if (serverMajor < 17) restoreSql = restoreSql.replace(/^SET transaction_timeout = 0;\n/gm, '');
      execFileSync('psql', [dst.toString(), '-q', '-X', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { env, input: restoreSql, stdio: ['pipe', 'ignore', 'pipe'] });
      expect(counts(dst.toString())).toBe(counts(src));
      const { PrismaClient } = await import('@lc/db');
      const restored = new PrismaClient({ datasources: { db: { url: dst.toString() } } });
      try {
        const a = await checks(ctx.prisma);
        const b = await checks(restored);
        expect(b).toEqual(a);
        for (const k of ['migrations_unfinished', 'gl_unbalanced_entries', 'room_nights_duplicate', 'bank_txn_duplicate', 'guard_triggers_missing']) expect(b[k]).toBe(0);
        // bản khôi phục vẫn giữ trigger: ghi vào folio đã đóng bị chặn
        const closed = await restored.folio.findFirst({ where: { status: 'CLOSED' }, include: { payments: { take: 1 } } });
        if (closed?.payments[0]) await expect(restored.payment.create({ data: { folioId: closed.id, propertyId: closed.propertyId, businessDate: closed.payments[0].businessDate, method: 'CASH', amount: 1n } })).rejects.toThrow(/FOLIO_CLOSED/);
      } finally {
        await restored.$disconnect();
      }
    } finally {
      execFileSync('psql', [admin.toString(), '-qc', `DROP DATABASE IF EXISTS ${tmp} WITH (FORCE)`], { env });
      execFileSync('rm', ['-f', file]);
    }
  }, 180_000);
});
