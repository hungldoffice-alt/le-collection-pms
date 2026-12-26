import { fromDbDate } from '@lc/shared';
import { LedgerService } from '../src/accounting/ledger.service';
import { PayablesService } from '../src/accounting/payables.service';
import { client, makeApp } from './helpers';

type Ctx = Awaited<ReturnType<typeof makeApp>>;
type Http = ReturnType<typeof client>;

/**
 * BUS-04 (kế hoạch khắc phục 26/12/2026). Sổ chi tiết tài khoản và sổ nhật ký chung không được lặng lẽ cắt dòng:
 * cộng phát sinh và số dư cuối kỳ phải tính trên toàn bộ dòng của kỳ; nếu màn hình chỉ trả một phần dòng thì phải báo rõ.
 * Trước bản sửa, mục (1), (2), (3) đỏ: sổ chi tiết lấy 5.000 dòng đầu rồi cộng số dư trên đó, sổ nhật ký lấy 2.000 chứng từ đầu.
 */
describe('BUS-04: sổ kế toán không cắt dòng làm sai số dư', () => {
  let ctx: Ctx;
  let admin: Http;
  let bd: string;
  const P = 'LE_GARDEN';
  const LINES = 5100;
  beforeAll(async () => {
    ctx = await makeApp();
    admin = ctx.http();
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    const L = ctx.app.get(LedgerService);
    // 51 chứng từ, mỗi chứng từ 100 dòng Nợ 1111 × 1.000 đ, Có 1121 100.000 đ
    for (let k = 0; k < LINES / 100; k++) {
      await ctx.prisma.$transaction((tx) => L.postTx(tx, { voucherType: 'TH', postingDate: bd, propertyId: P, description: 'BUS-04 thử', source: 'MANUAL', actor: 'reg', lines: [...Array.from({ length: 100 }, () => ({ account: '1111', debit: 1000n, propertyId: P })), { account: '1121', credit: 100000n, propertyId: P }] } as never), { timeout: 60000 });
    }
  }, 240000);
  afterAll(async () => ctx.app.close());

  it('(1) sổ chi tiết TK 1111: cộng phát sinh Nợ và số dư cuối kỳ đúng với toàn bộ 5.100 dòng', async () => {
    const real = await ctx.prisma.glLine.aggregate({ where: { accountCode: { startsWith: '1111' }, propertyId: P }, _sum: { debit: true, credit: true } });
    expect(real._sum.debit).toBe(BigInt(LINES) * 1000n);
    const g = (await admin.get(`/api/accounting/ledger?account=1111&from=${bd}&to=${bd}&propertyId=${P}`).expect(200)).body;
    expect(BigInt(g.totals.debit)).toBe(real._sum.debit);
    expect(BigInt(g.closing) - BigInt(g.opening)).toBe((real._sum.debit ?? 0n) - (real._sum.credit ?? 0n));
  });

  it('(2) sổ chi tiết: trả đủ dòng, hoặc báo rõ là còn dòng chưa hiển thị', async () => {
    const g = (await admin.get(`/api/accounting/ledger?account=1111&from=${bd}&to=${bd}&propertyId=${P}`).expect(200)).body;
    expect(g.rows.length === LINES || g.truncated === true).toBe(true);
  });

  it('(2b) màn hình nhận 5.000 dòng đầu, biết tổng số dòng; số dư dòng cuối hiển thị khớp phần đã hiển thị', async () => {
    const g = (await admin.get(`/api/accounting/ledger?account=1111&from=${bd}&to=${bd}&propertyId=${P}`).expect(200)).body;
    expect(g.total).toBe(LINES);
    expect(g.truncated).toBe(true);
    expect(g.rows).toHaveLength(5000);
    expect(BigInt(g.rows[4999].balance) - BigInt(g.opening)).toBe(5000n * 1000n);
  });

  it('(2c) bản xuất CSV sổ cái có đủ 5.100 dòng và dòng số dư cuối kỳ đúng', async () => {
    const r = await admin.get(`/api/accounting/ledger.csv?account=1111&from=${bd}&to=${bd}&propertyId=${P}`).expect(200);
    const text = r.text.replace(/^\uFEFF/, '');
    const data = text.split(/\r?\n/).filter((l) => l.includes('BUS-04 thử'));
    expect(data).toHaveLength(LINES);
    const closing = text.split(/\r?\n/).find((l) => l.includes('Số dư cuối kỳ'))!;
    expect(closing).toContain(String(LINES * 1000));
  });

  it('(2d) sổ chi tiết công nợ dùng chung cách tính: cộng phát sinh trên toàn bộ dòng', async () => {
    // Đường API chỉ nhận tài khoản công nợ; gọi thẳng dịch vụ với nhóm "không theo dõi đối tượng" của TK 1111 để dùng lại 5.100 dòng đã ghi.
    const g = await ctx.app.get(PayablesService).partnerLedger('1111', bd, bd, undefined, undefined, P);
    expect(g.total).toBe(LINES);
    expect(g.truncated).toBe(true);
    expect(g.rows).toHaveLength(5000);
    expect(g.totals.debit).toBe(BigInt(LINES) * 1000n);
    expect(g.closing - g.opening).toBe(BigInt(LINES) * 1000n);
    const full = await ctx.app.get(PayablesService).partnerLedger('1111', bd, bd, undefined, undefined, P, { all: true });
    expect(full.rows).toHaveLength(LINES);
    expect(full.rows[LINES - 1].balance).toBe(full.closing);
  });

  it('(3) sổ nhật ký chung: trả đủ chứng từ, hoặc báo rõ tổng số chứng từ của kỳ', async () => {
    const L = ctx.app.get(LedgerService);
    for (let k = 0; k < 1960; k++) {
      await ctx.prisma.$transaction((tx) => L.postTx(tx, { voucherType: 'TH', postingDate: bd, propertyId: P, description: 'BUS-04 nhật ký', source: 'MANUAL', actor: 'reg', lines: [{ account: '1111', debit: 1000n, propertyId: P }, { account: '1121', credit: 1000n, propertyId: P }] } as never), { timeout: 60000 });
    }
    const total = await ctx.prisma.glEntry.count({ where: { propertyId: P, postingDate: new Date(`${bd}T00:00:00Z`) } });
    expect(total).toBeGreaterThan(2000);
    const r = await admin.get(`/api/accounting/journal?from=${bd}&to=${bd}&propertyId=${P}`).expect(200);
    const n = Array.isArray(r.body) ? r.body.length : (r.body.rows ?? r.body.items ?? []).length;
    const told = Number(r.headers['x-total-count'] ?? (Array.isArray(r.body) ? NaN : r.body.total));
    expect(n === total || told === total).toBe(true);
    const c = (await admin.get(`/api/accounting/journal/count?from=${bd}&to=${bd}&propertyId=${P}`).expect(200)).body;
    expect(c.total).toBe(total);
    const csv = await admin.get(`/api/accounting/journal.csv?from=${bd}&to=${bd}&propertyId=${P}`).expect(200);
    const vouchers = new Set(csv.text.split(/\r?\n/).slice(1).map((l) => l.split(',')[1]).filter(Boolean));
    expect(vouchers.size).toBe(total);
  }, 240000);
});
