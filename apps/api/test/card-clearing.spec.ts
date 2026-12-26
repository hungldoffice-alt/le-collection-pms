import { addDays, CHART_TT99, fromDbDate } from '@lc/shared';
import { makeApp, window } from './helpers';

/** Tiền thẻ POS treo ở 13881, ví điện tử ở 13882; tiền về ngân hàng thì đối soát sang 1121 và ghi phí 6427 */
describe('Tiền thẻ, ví điện tử qua 13881 / 13882', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_LODGE';
  let folioA: string;
  let folioB: string;
  const bdNow = async () => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
  const book = async (i: number) => {
    const rm = (await ctx.prisma.room.findMany({ where: { propertyId: P, roomType: { isSellable: true } }, orderBy: { number: 'desc' }, take: 2 }))[i];
    const r = await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: `Khách thẻ ${i}` }, ...window(1), rooms: [{ roomId: rm.id, ratePerNight: '1134000' }] }).expect(201);
    return r.body.folios[0].id as string;
  };
  const pay = async (folioId: string, method: string, amount: string) => {
    await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method, amount, reference: `${method} ${amount}`, ...(amount.startsWith('-') ? { reason: 'Hoàn tiền cho khách qua thẻ' } : {}) }).expect(201);
    return ctx.prisma.payment.findFirstOrThrow({ where: { folioId, method: method as never, amount: BigInt(amount) }, orderBy: { createdAt: 'desc' } });
  };
  const audit = async () => (await ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(201)).body.id as string;
  const balance = async (code: string) => {
    const s = await ctx.prisma.glLine.aggregate({ where: { propertyId: P, accountCode: code }, _sum: { debit: true, credit: true } });
    return (s._sum.debit ?? 0n) - (s._sum.credit ?? 0n);
  };
  const settle = (id: string, netSettled: string, settledOn: string) => ctx.http().post(`/api/payments/${id}/card-settlement`).send({ netSettled, settledOn, bankRef: 'SK' });
  const rows = async (from: string) => (await ctx.http().get(`/api/properties/${P}/card-payments?from=${from}&to=${addDays(await bdNow() as never, 1)}`).expect(200)).body as { id: string; gross: string; method: string; account: string; reversed: boolean; settlement: unknown }[];
  const linesOf = async (id: string) => (await ctx.prisma.glLine.findMany({ where: { entry: { sourceRef: `MDR:${id}` } }, orderBy: { lineNo: 'asc' } })).map((l) => [l.accountCode, l.debit, l.credit]);

  beforeAll(async () => {
    ctx = await makeApp();
    folioA = await book(0);
    folioB = await book(1);
  });
  afterAll(async () => ctx.app.close());

  it('danh mục: 13881, 13882 là con của 1388; 1388 vẫn hạch toán trực tiếp', async () => {
    const acc = await ctx.prisma.ledgerAccount.findMany({ where: { code: { startsWith: '1388' } }, orderBy: { code: 'asc' } });
    expect(acc.map((a) => [a.code, a.parentCode, a.isPostable])).toEqual([['1388', '138', true], ['13881', '1388', true], ['13882', '1388', true]]);
    expect(CHART_TT99.filter((a) => a.postable).map((a) => a.code)).toEqual(['1388']);
  });

  it('Kiểm toán đêm ghi 1388x; đối soát chuyển sang 1121; hoàn tiền; chuyển folio; khoản cũ đã ở 1121 chỉ ghi phí', async () => {
    const d0 = await bdNow();
    const [c0, w0, b0] = [await balance('13881'), await balance('13882'), await balance('1121')];
    const card = await pay(folioA, 'CARD', '1000000');
    const wallet = await pay(folioA, 'EWALLET', '500000');
    await pay(folioA, 'BANK_TRANSFER', '300000');
    await audit();
    expect(await balance('13881') - c0).toBe(1_000_000n);
    expect(await balance('13882') - w0).toBe(500_000n);
    expect(await balance('1121') - b0).toBe(300_000n);

    // tiền về: thực nhận vào 1121, phí 6427, 1388x hết số dư
    const d1 = await bdNow();
    await settle(card.id, '978000', d1).expect(200);
    await settle(wallet.id, '500000', d1).expect(200); // ví không thu phí vẫn phải chuyển sang 1121
    expect(await linesOf(card.id)).toEqual([['1121', 978_000n, 0n], ['6427', 22_000n, 0n], ['13881', 0n, 1_000_000n]]);
    expect(await linesOf(wallet.id)).toEqual([['1121', 500_000n, 0n], ['13882', 0n, 500_000n]]);
    expect([await balance('13881') - c0, await balance('13882') - w0]).toEqual([0n, 0n]);

    // chuyển khoản thu đã đối soát sang folio khác: không thành tiền mới chờ về
    await ctx.http().post(`/api/folios/${folioA}/transfer`).send({ toFolioId: folioB, paymentIds: [wallet.id], reason: 'gộp folio' }).expect(201);
    expect((await rows(d1)).filter((r) => r.method === 'EWALLET' && !r.settlement)).toEqual([]);

    // hoàn 200.000 qua thẻ; một khoản thu rồi huỷ trong ngày không cần đối soát
    const refund = await pay(folioA, 'CARD', '-200000');
    const slip = await pay(folioA, 'CARD', '70000');
    await ctx.http().post(`/api/folios/${folioA}/payments/${slip.id}/void`).send({ reason: 'quẹt nhầm số tiền' }).expect(201);
    await audit();
    expect([await balance('13881') - c0, await balance('13882') - w0]).toEqual([-200_000n, 0n]);
    const list = (await rows(d1)).filter((r) => r.method === 'CARD');
    expect(list.map((r) => [r.gross, r.account, r.reversed])).toEqual([['-200000', '13881', false], ['70000', '13881', true]]);
    const d2 = await bdNow();
    await settle(refund.id, '190000', d2).expect(400);
    await settle(slip.id, '70000', d2).expect(409);
    await settle(refund.id, '200000', d2).expect(200);
    expect(await linesOf(refund.id)).toEqual([['13881', 200_000n, 0n], ['1121', 0n, 200_000n]]);
    expect(await balance('13881') - c0).toBe(0n);

    // khoản chốt trước khi tách tài khoản (bút toán đêm ghi thẳng 1121): đối soát chỉ ghi phí
    const old = await pay(folioA, 'CARD', '400000');
    const na = await audit();
    await ctx.prisma.journalLine.updateMany({ where: { nightAuditId: na, debitAccount: '13881' }, data: { debitAccount: '1121' } });
    expect((await rows(d2)).find((r) => r.id === old.id)?.account).toBe('1121');
    await settle(old.id, '392000', await bdNow()).expect(200);
    expect(await linesOf(old.id)).toEqual([['6427', 8_000n, 0n], ['1121', 0n, 8_000n]]);
    expect(d0 < d1).toBe(true);
  });
});
