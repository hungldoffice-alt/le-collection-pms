import { randomUUID } from 'crypto';
import { addDays, fromDbDate, type IsoDate } from '@lc/shared';
import { makeApp } from './helpers';
import { depositGlBalanceTx, depositLedgerNightTx } from '../src/accounting/deposit-ledger';
import { LedgerService } from '../src/accounting/ledger.service';

type GridRoom = { id: string; kind: string; nights: { state: string }[] };

/** Bản sửa 5 sau đánh giá kiến trúc: sổ tiền cọc riêng, kết chuyển trong TK 131 sang đối tượng DEPOSIT. */
describe('Sổ tiền cọc', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  let bd: IsoDate;
  beforeAll(async () => {
    ctx = await makeApp();
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate) as IsoDate;
  });
  afterAll(async () => ctx.app.close());

  it('nhận cọc → vào sổ cọc và TK 131 DEPOSIT; huỷ có phí rồi hoàn phần còn lại → ra khỏi sổ; báo cáo khớp sổ cái', async () => {
    const http = ctx.http();
    const ledger = ctx.app.get(LedgerService);
    const ci = addDays(bd, 20), co = addDays(bd, 22);
    const g = (await http.get(`/api/properties/${P}/grid?from=${ci}&to=${co}`).expect(200)).body;
    const r = (g.rooms as GridRoom[]).filter((x) => x.kind === 'STANDARD' && x.nights.every((n) => n.state === 'FREE'))[0];
    const res = (await http.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách sổ cọc' }, checkIn: ci, checkOut: co, rooms: [{ roomId: r.id, ratePerNight: '1000000' }] }).expect(201)).body;
    const folio = res.folios[0].id as string;
    await http.post(`/api/folios/${folio}/payments`).send({ method: 'BANK_TRANSFER', amount: '1000000', reference: 'COC-1', isDeposit: true }).expect(201);

    // lần chụp 1: cọc vào sổ, số dư 131 DEPOSIT = tổng sổ
    const run1 = await ctx.prisma.$transaction((tx) => depositLedgerNightTx(ledger, tx, { propertyId: P, businessDate: bd, nightAuditId: randomUUID() }));
    const snap1 = await ctx.prisma.depositLedgerSnapshot.findFirst({ where: { reservationId: res.id }, orderBy: { run: { createdAt: 'desc' } } });
    expect(snap1?.held).toBe(1000000n);
    expect(await depositGlBalanceTx(ctx.prisma, P, bd)).toBe(BigInt(run1.held));
    const e1 = await ctx.prisma.glEntry.findFirst({ where: { id: run1.entryId ?? undefined }, include: { lines: true } });
    expect(e1?.lines.find((l) => l.partnerType === 'DEPOSIT')?.credit).toBeGreaterThanOrEqual(1000000n);

    // huỷ có phí 300.000 (mất cọc một phần), hoàn 700.000
    await http.post(`/api/reservations/${res.id}/cancel`).send({ reason: 'khách đổi kế hoạch', feeAmount: '300000' }).expect(201);
    await http.post(`/api/folios/${folio}/payments`).send({ method: 'BANK_TRANSFER', amount: '-700000', reference: 'HOAN-COC-1', reason: 'hoàn cọc sau phí huỷ' }).expect(201);
    const run2 = await ctx.prisma.$transaction((tx) => depositLedgerNightTx(ledger, tx, { propertyId: P, businessDate: bd, nightAuditId: randomUUID() }));
    expect(BigInt(run2.held)).toBe(BigInt(run1.held) - 1000000n);
    expect(await depositGlBalanceTx(ctx.prisma, P, bd)).toBe(BigInt(run2.held));

    const rep = (await http.get(`/api/properties/${P}/deposit-ledger?from=${bd}&to=${bd}`).expect(200)).body;
    const row = rep.rows.find((x: { reservationId: string }) => x.reservationId === res.id);
    expect(row).toMatchObject({ opening: '0', received: '1000000', refunded: '700000', forfeited: '300000', applied: '0', closing: '0' });
    expect(rep.gl.matched).toBe(true);

    // sổ chỉ ghi thêm
    await expect(ctx.prisma.depositLedgerSnapshot.update({ where: { id: snap1!.id }, data: { held: 1n } })).rejects.toThrow(/APPEND_ONLY/);
    await expect(ctx.prisma.depositLedgerRun.deleteMany({ where: { propertyId: P } })).rejects.toThrow(/APPEND_ONLY/);

    // khoảng ngày sai
    await http.get(`/api/properties/${P}/deposit-ledger?from=${bd}&to=${addDays(bd, -1)}`).expect(400);
  });
});
