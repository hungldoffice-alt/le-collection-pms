import { addDays, type IsoDate } from '@lc/shared';
import { client, login, makeApp, window } from './helpers';

// Phase 155: bộ này kiểm luồng hợp đồng giá / hạn mức cũ; kiểm soát hợp đồng điện tử được kiểm ở hardening-40
process.env.ECONTRACT_GUARD = 'off';

/** Công nợ theo hoá đơn: hạn mức, phiếu thu, cấn trừ / huỷ cấn trừ, sao kê, chuyển công nợ hàng loạt; trang Báo cáo. */
describe('Công nợ phải thu theo hoá đơn và báo cáo', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  const P = 'LE_JARDIN';
  const PW = 'MatKhau@123';
  let agentId: string;
  let bd: string;

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRoom = async (checkIn: string, checkOut: string) => {
    const g = (await a.get(`/api/properties/${P}/grid?from=${checkIn}&to=${checkOut}`).expect(200)).body;
    const ids = (g.rooms as { id: string; nights: { state: string }[] }[]).filter((r) => r.nights.every((n) => n.state === 'FREE')).map((r) => r.id);
    return ctx.prisma.room.findFirstOrThrow({ where: { id: { in: ids }, kind: 'STANDARD' } }).catch(() => ctx.prisma.room.findFirstOrThrow({ where: { id: { in: ids } } }));
  };
  const booking = async (name: string) => {
    const w = window(1);
    const r = await freeRoom(w.checkIn, w.checkOut);
    return (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: name }, ...w, rooms: [{ roomId: r.id, ratePerNight: '1000000' }] }).expect(201)).body as { id: string; folios: { id: string }[] };
  };
  const cl = (folioId: string, amount: string) => a.post(`/api/folios/${folioId}/payments`).send({ method: 'CITY_LEDGER', amount, agentId });

  it('hồ sơ công ty có hạn mức; chuyển công nợ sinh hoá đơn CL, vượt hạn mức bị chặn', async () => {
    const c = (await a.post('/api/ar/companies').send({ code: 'CTY-ABC', name: 'Công ty ABC', taxCode: '0312345678', paymentTermDays: 30, creditLimit: '6000000' }).expect(201)).body;
    expect(c.kind).toBe('CORPORATE');
    agentId = c.id;
    const r1 = await booking('Khách ABC 1');
    const p1 = (await cl(r1.folios[0].id, '5000000').expect(201)).body;
    const inv = await ctx.prisma.arInvoice.findUniqueOrThrow({ where: { paymentId: p1.id } });
    expect(inv.invoiceNo).toMatch(/^CL\d{4}-\d{4}$/);
    expect(inv.amount).toBe(5000000n);
    expect(inv.guestName).toBe('Khách ABC 1');
    const r2 = await booking('Khách ABC 2');
    const over = await cl(r2.folios[0].id, '2000000').expect(409);
    expect(over.body.message).toContain('hạn mức');
    await a.patch(`/api/ar/accounts/${agentId}`).send({ creditLimit: '10000000' }).expect(200);
    await cl(r2.folios[0].id, '2000000').expect(201);
    const acc = ((await a.get('/api/ar/accounts').expect(200)).body as { id: string; outstanding: string; available: string; openInvoices: number }[]).find((x) => x.id === agentId)!;
    expect(acc).toMatchObject({ outstanding: '7000000', available: '3000000', openInvoices: 2 });
  });

  it('phiếu thu tự cấn hoá đơn cũ nhất; cấn trừ tay; không vượt số còn lại; huỷ cấn trừ mở lại hoá đơn', async () => {
    const inv = (await a.get(`/api/ar/invoices?agentId=${agentId}`).expect(200)).body as { id: string; invoiceNo: string; amount: string; open: string; status: string }[];
    expect(inv).toHaveLength(2);
    const [i1, i2] = inv;
    const r1 = (await a.post('/api/ar/receipts').send({ agentId, propertyId: P, method: 'BANK', amount: '4000000', date: bd, autoApply: true }).expect(201)).body;
    expect(r1).toMatchObject({ applied: '4000000', unapplied: '0' });
    expect(r1.receiptNo).toMatch(/^BC/);
    const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { id: r1.glEntryId }, include: { lines: true } });
    expect(gl.lines.find((l) => l.accountCode === '131')).toMatchObject({ credit: 4000000n, partnerType: 'AGENT', partnerId: agentId });

    const r2 = (await a.post('/api/ar/receipts').send({ agentId, propertyId: P, method: 'CASH', amount: '3500000', date: bd }).expect(201)).body;
    expect(r2.unapplied).toBe('3500000');
    await a.post(`/api/ar/receipts/${r2.id}/apply`).send({ allocations: [{ invoiceId: i1.id, amount: '1000001' }] }).expect(409);
    await a.post(`/api/ar/receipts/${r2.id}/apply`).send({ allocations: [{ invoiceId: i1.id, amount: '1000000' }, { invoiceId: i2.id, amount: '2000000' }] }).expect(201);
    await a.post(`/api/ar/receipts/${r2.id}/apply`).send({ allocations: [{ invoiceId: i2.id, amount: '1' }] }).expect(409);
    const after = (await a.get(`/api/ar/invoices?agentId=${agentId}`).expect(200)).body as { id: string; status: string; open: string }[];
    expect(after.map((x) => [x.status, x.open])).toEqual([['PAID', '0'], ['PAID', '0']]);

    // huỷ thu dòng chuyển công nợ đã cấn trừ: chặn; huỷ cấn trừ trước thì được, hoá đơn huỷ
    const pay = await ctx.prisma.arInvoice.findUniqueOrThrow({ where: { id: i2.id } });
    const folio = await ctx.prisma.payment.findUniqueOrThrow({ where: { id: pay.paymentId } });
    await a.post(`/api/folios/${folio.folioId}/payments/${folio.id}/void`).send({ reason: 'chuyển nhầm đối tác' }).expect(409);
    const alloc = await ctx.prisma.arAllocation.findFirstOrThrow({ where: { invoiceId: i2.id, unappliedAt: null } });
    await a.post(`/api/ar/allocations/${alloc.id}/unapply`).expect(201);
    await a.post(`/api/ar/allocations/${alloc.id}/unapply`).expect(409);
    expect((await ctx.prisma.arInvoice.findUniqueOrThrow({ where: { id: i2.id } })).status).toBe('OPEN');
    await a.post(`/api/folios/${folio.folioId}/payments/${folio.id}/void`).send({ reason: 'chuyển nhầm đối tác' }).expect(201);
    expect((await ctx.prisma.arInvoice.findUniqueOrThrow({ where: { id: i2.id } })).status).toBe('VOID');
    const rec = ((await a.get(`/api/ar/receipts?agentId=${agentId}`).expect(200)).body as { id: string; unapplied: string }[]).find((x) => x.id === r2.id)!;
    expect(rec.unapplied).toBe('2500000');
  });

  it('sao kê: số dư đầu, phát sinh, số dư cuối; xuất Excel', async () => {
    const s = (await a.get(`/api/ar/statement?agentId=${agentId}&from=${addDays(bd as IsoDate, -1)}&to=${addDays(bd as IsoDate, 400)}`).expect(200)).body;
    expect(s.opening).toBe('0');
    expect(s.totals).toEqual({ debit: '5000000', credit: '7500000' });
    expect(s.closing).toBe('-2500000');
    // dòng hoá đơn ghi tên cơ sở cho đối tác đọc, không ghi mã cơ sở (LE_JARDIN)
    const desc = (s.lines as { description: string }[]).map((l) => l.description);
    expect(desc.some((t) => t.includes('(Villa Jardin)'))).toBe(true);
    expect(desc.join(' | ')).not.toMatch(/LE_[A-Z]+/);
    const x = await a.get(`/api/ar/statement.xlsx?agentId=${agentId}&from=${bd}&to=${addDays(bd as IsoDate, 400)}`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
  });

  it('chuyển công nợ hàng loạt: folio khách đang ở còn nợ sang đối tác, folio hết nợ báo lỗi riêng', async () => {
    const r = await freeRoom(bd, addDays(bd as IsoDate, 1));
    const res = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Công Ty Ở' }, checkIn: bd, checkOut: addDays(bd as IsoDate, 1), walkIn: true, rooms: [{ roomId: r.id, ratePerNight: '1000000' }] }).expect(201)).body;
    const fid = res.folios[0].id;
    await a.post(`/api/folios/${fid}/charges`).send({ department: 'MINIBAR', gross: '350000', description: 'Minibar' }).expect(201);
    const q = (await a.get(`/api/properties/${P}/city-ledger-queue?all=1`).expect(200)).body;
    expect(Array.isArray(q.agents)).toBe(true);
    expect(q.items.find((x: { folioId: string }) => x.folioId === fid)).toMatchObject({ balance: '350000' });
    const t = (await a.post(`/api/properties/${P}/city-ledger-transfer`).send({ items: [{ folioId: fid, agentId }] }).expect(201)).body;
    expect(t).toMatchObject({ done: 1, failed: 0 });
    expect(t.results[0].invoiceNo).toMatch(/^CL/);
    const t2 = (await a.post(`/api/properties/${P}/city-ledger-transfer`).send({ items: [{ folioId: fid, agentId }] }).expect(201)).body;
    expect(t2).toMatchObject({ done: 0, failed: 1 });
    expect(t2.results[0].error).toContain('không còn nợ');
  });

  it('báo cáo: danh mục theo quyền, chạy, xuất Excel; lễ tân không xem được doanh thu', async () => {
    const cat = (await a.get('/api/reports').expect(200)).body as { key: string }[];
    expect(cat.map((c) => c.key)).toEqual(expect.arrayContaining(['arrivals', 'departures', 'in-house', 'no-show-cancel', 'daily-revenue', 'payments', 'ar-aging', 'ar-invoices']));
    const arr = (await a.get(`/api/reports/arrivals?propertyId=${P}&date=${bd}`).expect(200)).body;
    expect(arr.rows.some((r: { guest: string }) => r.guest === 'Khách Công Ty Ở')).toBe(true);
    await a.get('/api/reports/arrivals').expect(400);
    const aging = (await a.get(`/api/reports/ar-aging?asOf=${bd}`).expect(200)).body;
    expect(aging.rows.find((r: { code: string }) => r.code === 'CTY-ABC')).toMatchObject({ current: '350000', total: '350000' });
    const pay = (await a.get(`/api/reports/payments?propertyId=${P}&from=${bd}&to=${bd}`).expect(200)).body;
    expect(pay.columns.map((c: { key: string }) => c.key)).toEqual(['date', 'method', 'user', 'count', 'amount']);

    await a.post('/api/users').send({ username: 'lt.jardin.bc', fullName: 'Lễ tân Jardin', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    const fo = client(ctx.app, await login(ctx.app, 'lt.jardin.bc', PW));
    const foCat = (await fo.get('/api/reports').expect(200)).body as { key: string }[];
    expect(foCat.map((c) => c.key)).not.toContain('daily-revenue');
    await fo.get(`/api/reports/daily-revenue?propertyId=${P}&from=${bd}&to=${bd}`).expect(403);
    await fo.get(`/api/reports/arrivals?propertyId=LE_GARDEN&date=${bd}`).expect(403);
    await fo.get(`/api/reports/in-house?propertyId=${P}`).expect(200);
    const x = await fo.get(`/api/reports/in-house/xlsx?propertyId=${P}`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'report.export', entityId: 'in-house' } })).toBe(1);
  });
});
