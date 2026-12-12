import { addDays } from '@lc/shared';
import { makeApp } from '../helpers';

/**
 * Phase 24: thử tải đồng thời (chạy khi LOAD_TEST=1, CI chạy riêng bước này).
 * Mô phỏng nhiều lễ tân cùng lúc: đọc sơ đồ phòng, tạo đặt phòng, ghi phí vào cùng một folio.
 * Đạt khi: không có lỗi 5xx, không deadlock, mọi đặt phòng phòng khác nhau đều thành công,
 * tổng folio đúng bằng tổng các dòng đã ghi, p95 đọc sơ đồ dưới LOAD_P95_MS (mặc định 250 ms).
 */
const run = process.env.LOAD_TEST === '1' ? describe : describe.skip;
const P95 = Number(process.env.LOAD_P95_MS ?? 250);
const READS = Number(process.env.LOAD_READS ?? 100);
const CONCURRENCY = Number(process.env.LOAD_CONCURRENCY ?? 10);

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(xs.length * 0.95) - 1)];
async function pool<T>(n: number, jobs: (() => Promise<T>)[]) {
  const out: T[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) { const k = i++; out[k] = await jobs[k](); } }));
  return out;
}

run('Thử tải đồng thời', () => {
  jest.setTimeout(240_000);
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  let bd: string;

  beforeAll(async () => {
    ctx = await makeApp();
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  it('đọc sơ đồ phòng, tạo đặt phòng, ghi folio cùng lúc', async () => {
    const from = addDays(bd, 200);
    const to = addDays(bd, 214);
    // khởi động (biên dịch truy vấn, kết nối) trước khi đo
    await ctx.http().get(`/api/properties/${P}/grid?from=${from}&to=${to}`).expect(200);

    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true } }, take: 20, orderBy: { number: 'asc' } });
    const ci = addDays(bd, 205);
    const co = addDays(bd, 207);
    const host = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách tải folio' }, checkIn: addDays(bd, 220), checkOut: addDays(bd, 221), rooms: [{ roomId: rooms[0].id }] }).expect(201)).body as { folios: { id: string }[] };
    const folioId = host.folios[0].id;

    type R = { kind: string; status: number; ms: number };
    const timed = async (kind: string, f: () => Promise<{ status: number }>): Promise<R> => {
      const t = performance.now();
      const r = await f();
      return { kind, status: r.status, ms: performance.now() - t };
    };
    const jobs: (() => Promise<R>)[] = [];
    for (let i = 0; i < READS; i++) jobs.push(() => timed('grid', () => ctx.http().get(`/api/properties/${P}/grid?from=${from}&to=${to}`)));
    rooms.slice(1).forEach((r, i) => jobs.push(() => timed('create', () => ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: `Khách tải ${i}` }, checkIn: ci, checkOut: co, rooms: [{ roomId: r.id }] }))));
    for (let i = 0; i < 30; i++) jobs.push(() => timed('charge', () => ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'MINIBAR', gross: '10000', description: `Nước ${i}` })));
    // trộn thứ tự để đọc và ghi chồng lên nhau
    for (let i = jobs.length - 1; i > 0; i--) { const j = (i * 7919) % (i + 1); [jobs[i], jobs[j]] = [jobs[j], jobs[i]]; }
    const res = await pool(CONCURRENCY, jobs);

    const by = (k: string) => res.filter((r) => r.kind === k);
    const fails = res.filter((r) => r.status >= 500);
    const summary = Object.fromEntries(['grid', 'create', 'charge'].map((k) => [k, { n: by(k).length, p95: Math.round(p95(by(k).map((r) => r.ms))), codes: [...new Set(by(k).map((r) => r.status))] }]));
    console.log('Kết quả thử tải', JSON.stringify(summary));

    expect(fails).toHaveLength(0);
    expect(by('create').every((r) => r.status === 201)).toBe(true);
    expect(by('charge').every((r) => r.status === 201)).toBe(true);
    const lines = await ctx.prisma.folioLine.count({ where: { folioId, description: { startsWith: 'Nước ' } } });
    expect(lines).toBe(30);
    expect(summary.grid.p95).toBeLessThan(P95);
  });
});
