import { addDays, fromDbDate } from '@lc/shared';
import { makeApp, room } from './helpers';

/** Night Audit chạy trên LE_GARDEN để không đụng dữ liệu của các bộ test khác. */
describe('Night Audit 5 bước và bút toán MISA', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_GARDEN';
  let bd: string;
  const bdNow = async () => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
  const book = async (number: string, checkIn: string, checkOut: string, rate = '1134000') => {
    const r = await room(ctx.prisma, P, number);
    const res = await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách ' + number }, checkIn, checkOut, rooms: [{ roomId: r.id, ratePerNight: rate }] }).expect(201);
    return { id: res.body.id as string, folioId: res.body.folios[0].id as string, roomId: r.id };
  };

  beforeAll(async () => {
    ctx = await makeApp();
    bd = await bdNow();
  });
  afterAll(async () => ctx.app.close());

  let stay: Awaited<ReturnType<typeof book>>;
  let noShow: Awaited<ReturnType<typeof book>>;
  let auditId: string;

  it('bước 1: báo khách đến chưa nhận phòng; không cho nhận phòng sai ngày', async () => {
    stay = await book('G01', bd, addDays(bd, 2));
    noShow = await book('G02', bd, addDays(bd, 1));
    const future = await book('B01', addDays(bd, 1), addDays(bd, 2));
    await ctx.http().post(`/api/reservations/${future.id}/check-in`).expect(409);
    await ctx.http().post(`/api/reservations/${stay.id}/check-in`).expect(201);

    const pv = await ctx.http().get(`/api/properties/${P}/night-audit/preview`).expect(200);
    expect(pv.body).toMatchObject({ businessDate: bd, ready: false });
    expect(pv.body.pendingArrivals.map((a: { id: string }) => a.id)).toEqual([noShow.id]);

    const blocked = await ctx.http().post(`/api/properties/${P}/night-audit`).send({}).expect(409);
    expect(blocked.body.pendingArrivals).toHaveLength(1);
    expect(await bdNow()).toBe(bd); // huỷ toàn bộ, ngày giữ nguyên
    expect(await ctx.prisma.nightAudit.count({ where: { propertyId: P } })).toBe(0);
  });

  it('chạy đủ 5 bước: no-show, ghi tiền phòng, chốt sổ, bút toán, sang ngày mới', async () => {
    await ctx.http().post(`/api/folios/${stay.folioId}/charges`).send({ department: 'FB_FOOD', gross: '567000', description: 'Ăn tối' }).expect(201);
    await ctx.http().post(`/api/folios/${stay.folioId}/payments`).send({ method: 'CASH', amount: '500000' }).expect(201);

    const r = await ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(201);
    auditId = r.body.id;
    expect(r.body).toMatchObject({ status: 'COMPLETED', step: 5, voucherNo: `NA-GDN-${bd.replace(/-/g, '')}`, nextBusinessDate: addDays(bd, 1) });
    expect(await bdNow()).toBe(addDays(bd, 1));

    const ns = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: noShow.id } });
    expect(ns.status).toBe('NO_SHOW');
    expect(await ctx.prisma.roomNight.count({ where: { reservationRoom: { reservationId: noShow.id } } })).toBe(0);

    const roomLine = await ctx.prisma.folioLine.findFirstOrThrow({ where: { folioId: stay.folioId, department: 'ROOM' } });
    expect(roomLine).toMatchObject({ gross: 1134000n, net: 1000000n, serviceCharge: 50000n, vat: 84000n, nightAuditId: auditId });
    expect(fromDbDate(roomLine.businessDate)).toBe(bd);
    expect(await ctx.prisma.payment.count({ where: { folioId: stay.folioId, nightAuditId: auditId } })).toBe(1);

    const s = r.body.summary;
    expect(s).toMatchObject({ businessDate: bd, noShows: [expect.stringMatching(/^GDN-/)], roomChargesPosted: 1, roomsMarkedDirty: 1, roomsOccupied: '1', adr: '1000000' });
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: stay.roomId } })).hkStatus).toBe('DIRTY'); // phòng khách ở tiếp cần dọn
    expect(s.revenueByUsali.ROOMS).toEqual({ net: '1000000', serviceCharge: '50000', vat: '84000', gross: '1134000' });

    const j = (await ctx.http().get(`/api/night-audits/${auditId}`).expect(200)).body.journal as { debitAccount: string; creditAccount: string; amount: string; usaliDept: string | null }[];
    const find = (d: string, c: string, u: string | null) => j.find((x) => x.debitAccount === d && x.creditAccount === c && x.usaliDept === u)?.amount;
    expect(find('131', '5113', 'ROOMS')).toBe('1000000');
    expect(find('131', '3388', 'ROOMS')).toBe('50000');
    expect(find('131', '33311', 'ROOMS')).toBe('84000');
    expect(find('131', '5113', 'FB')).toBe('500000');
    expect(find('1111', '131', null)).toBe('500000');
    const debit131 = j.filter((x) => x.debitAccount === '131').reduce((a, x) => a + BigInt(x.amount), 0n);
    expect(debit131).toBe(1134000n + 567000n);

    // Sổ cái pháp lý: một chứng từ NA cân Nợ/Có, mỗi cặp thành hai dòng
    const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `NA:${auditId}` }, include: { lines: true } });
    expect(gl).toMatchObject({ voucherType: 'NA', propertyId: P });
    expect(gl.voucherNo).toMatch(/^NA\d{4}-\d{4}$/);
    expect(gl.lines).toHaveLength(j.length * 2);
    expect(gl.lines.reduce((a, l) => a + l.debit, 0n)).toBe(gl.lines.reduce((a, l) => a + l.credit, 0n));
    expect(gl.lines.filter((l) => l.accountCode === '5113').reduce((a, l) => a + l.credit, 0n)).toBe(1500000n);
  });

  it('không chạy lại được ngày đã chốt; ngày kế tiếp ghi đêm thứ hai, không ghi trùng', async () => {
    const r = await ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(201);
    expect(r.body.summary.roomChargesPosted).toBe(1);
    expect(await ctx.prisma.folioLine.count({ where: { folioId: stay.folioId, department: 'ROOM' } })).toBe(2);
    await ctx.prisma.property.update({ where: { id: P }, data: { businessDate: new Date(bd + 'T00:00:00Z') } });
    await ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(409);
    await ctx.prisma.property.update({ where: { id: P }, data: { businessDate: new Date(addDays(bd, 2) + 'T00:00:00Z') } });
  });

  it('sửa sau khi chốt là dòng ADJUSTMENT ở ngày kinh doanh mới, dòng gốc giữ nguyên', async () => {
    const orig = await ctx.prisma.folioLine.findFirstOrThrow({ where: { folioId: stay.folioId, department: 'ROOM' }, orderBy: { businessDate: 'asc' } });
    const a = await ctx.http().post(`/api/folio-lines/${orig.id}/rebate`).send({ reason: 'Giảm giá do sự cố điều hoà', amount: '113400' }).expect(201);
    expect(a.body).toMatchObject({ type: 'ADJUSTMENT', gross: '-113400', nightAuditId: null });
    expect(a.body.businessDate.slice(0, 10)).toBe(addDays(bd, 2));
    expect((await ctx.prisma.folioLine.findUniqueOrThrow({ where: { id: orig.id } })).gross).toBe(1134000n);
  });

  it('trả phòng: chặn khi còn số dư, thu đủ thì đóng folio và phòng chuyển DIRTY', async () => {
    const f = (await ctx.http().get(`/api/folios/${stay.folioId}`).expect(200)).body;
    const out = await ctx.http().post(`/api/reservations/${stay.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(409);
    expect(out.body.message).toContain(f.totals.balance);
    await ctx.http().post(`/api/folios/${stay.folioId}/payments`).send({ method: 'VIETQR', amount: f.totals.balance, reference: 'LC123' }).expect(201);
    await ctx.http().post(`/api/reservations/${stay.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: stay.roomId } })).hkStatus).toBe('DIRTY');
    expect((await ctx.prisma.folio.findUniqueOrThrow({ where: { id: stay.folioId } })).status).toBe('CLOSED');
    await ctx.http().post(`/api/folios/${stay.folioId}/charges`).send({ department: 'MISC', gross: '1000', description: 'x' }).expect(409);
  });

  it('chặn chốt ngày khi còn khách đến hạn chưa trả phòng', async () => {
    const d = await bdNow();
    const g = await book('G03', d, addDays(d, 1));
    await ctx.http().post(`/api/reservations/${g.id}/check-in`).expect(201);
    await ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(201);
    const r = await ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(409);
    expect(r.body.pendingDepartures.map((x: { id: string }) => x.id)).toEqual([g.id]);
  });

  it('ghi tiền đồng thời với Night Audit: mỗi dòng hoặc thuộc ngày cũ và đã chốt, hoặc thuộc ngày mới và chưa chốt', async () => {
    const d = await bdNow();
    const g = await book('G04', d, addDays(d, 2));
    await ctx.http().post(`/api/reservations/${g.id}/check-in`).expect(201);
    // trả phòng G03 để audit không bị chặn
    const g3 = await ctx.prisma.reservation.findFirstOrThrow({ where: { propertyId: P, status: 'CHECKED_IN', rooms: { some: { room: { number: 'G03' } } } }, include: { folios: true } });
    const bal = (await ctx.http().get(`/api/folios/${g3.folios[0].id}`)).body.totals.balance;
    await ctx.http().post(`/api/folios/${g3.folios[0].id}/payments`).send({ method: 'CARD', amount: bal }).expect(201);
    await ctx.http().post(`/api/reservations/${g3.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);

    const charges = Array.from({ length: 8 }, (_, i) => ctx.http().post(`/api/folios/${g.folioId}/charges`).send({ department: 'MINIBAR', gross: '56700', description: 'Minibar ' + i }));
    const [na] = await Promise.all([ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }), ...charges]);
    expect(na.status).toBe(201);
    const lines = await ctx.prisma.folioLine.findMany({ where: { folioId: g.folioId, department: 'MINIBAR' } });
    expect(lines).toHaveLength(8);
    for (const l of lines) {
      if (fromDbDate(l.businessDate) === d) expect(l.nightAuditId).toBe(na.body.id);
      else expect([fromDbDate(l.businessDate), l.nightAuditId]).toEqual([addDays(d, 1), null]);
    }
  });

  it('xuất file MISA: CSV có BOM, số chứng từ và tài khoản', async () => {
    const r = await ctx.http().get(`/api/night-audits/${auditId}/misa.csv`).buffer(true).parse((res, cb) => { let s = ''; res.on('data', (c: Buffer) => (s += c.toString('utf8'))); res.on('end', () => cb(null, s)); }).expect(200);
    expect(r.headers['content-type']).toContain('text/csv');
    const body = r.body as string;
    expect(body.charCodeAt(0)).toBe(0xfeff);
    expect(body).toContain(`NA-GDN-${bd.replace(/-/g, '')},Doanh thu Phòng,131,5113,1000000,ROOMS,LE_GARDEN`);
  });
  it('giường phụ: Night Audit ghi phụ thu mỗi đêm vào folio (bộ phận EXTRA_BED)', async () => {
    const d = await bdNow();
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${d}&to=${addDays(d, 2)}`).expect(200)).body;
    const free = (g.rooms as { id: string; nights: { state: string }[] }[]).filter((r) => r.nights.every((n) => n.state === 'FREE')).reverse()[0];
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Giường Phụ' }, checkIn: d, checkOut: addDays(d, 2), rooms: [{ roomId: free.id, ratePerNight: '2000000', extraBeds: 1, extraBedRate: '300000' }] }).expect(201)).body;
    expect(res.rooms[0]).toMatchObject({ extraBeds: 1 });
    await ctx.http().post(`/api/reservations/${res.id}/extra-bed`).send({ reservationRoomId: res.rooms[0].id, extraBeds: 2 }).expect(201); // giữ mức phụ thu cũ
    await ctx.prisma.room.update({ where: { id: free.id }, data: { hkStatus: 'CLEAN' } }); // buồng phòng đã dọn sau khách trước
    await ctx.http().post(`/api/reservations/${res.id}/check-in`).expect(201);
    await ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(201);
    const xb = await ctx.prisma.folioLine.findMany({ where: { folioId: res.folios[0].id, department: 'EXTRA_BED' } });
    expect(xb).toHaveLength(1);
    expect(xb[0]).toMatchObject({ gross: 600000n, usaliDept: 'ROOMS', revenueAccount: '5113' });
  });

  it('mã giá kèm ăn sáng: giá từng đêm theo mùa, Night Audit tách tiền ăn sáng khỏi tiền phòng', async () => {
    const d = await bdNow();
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${d}&to=${addDays(d, 2)}`).expect(200)).body;
    const free = (g.rooms as { id: string; roomTypeId?: string; nights: { state: string }[] }[]).filter((r) => r.nights.every((n) => n.state === 'FREE')).reverse()[1];
    const room = await ctx.prisma.room.findUniqueOrThrow({ where: { id: free.id } });
    const plan = (await ctx.http().post(`/api/properties/${P}/rate-plans`).send({ code: 'BBTEST', name: 'Gói thử', mealPlan: 'BB' }).expect(201)).body;
    await ctx.http().post(`/api/rate-plans/${plan.id}/prices`).send({ roomTypeId: room.roomTypeId, fromDate: d, toDate: d, price: '2000000' }).expect(201);
    await ctx.http().post(`/api/rate-plans/${plan.id}/prices`).send({ roomTypeId: room.roomTypeId, fromDate: addDays(d, 1), toDate: addDays(d, 30), price: '2400000' }).expect(201);
    await ctx.http().put(`/api/rate-plans/${plan.id}/packages`).send({ packages: [{ department: 'FB_FOOD', name: 'Ăn sáng', adultAmount: '150000', childAmount: '50000' }] }).expect(200);
    const q = (await ctx.http().get(`/api/properties/${P}/rate-quote?ratePlanId=${plan.id}&roomTypeId=${room.roomTypeId}&checkIn=${d}&checkOut=${addDays(d, 2)}`).expect(200)).body;
    expect(q.nights.map((n: { rate: string }) => n.rate)).toEqual(['2000000', '2400000']);
    expect(q.total).toBe('4400000');
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Gói Ăn Sáng' }, checkIn: d, checkOut: addDays(d, 2), adults: 2, children: 1, ratePlanId: plan.id, rooms: [{ roomId: free.id }] }).expect(201)).body;
    expect(res.rooms[0].ratePerNight).toBe('2000000');
    expect(await ctx.prisma.reservationNightRate.count({ where: { reservationRoomId: res.rooms[0].id } })).toBe(2);
    await ctx.prisma.room.update({ where: { id: free.id }, data: { hkStatus: 'CLEAN' } }); // buồng phòng đã dọn sau khách trước
    await ctx.http().post(`/api/reservations/${res.id}/check-in`).expect(201);
    // các test trước có thể để lại khách đến hạn trả phòng: thanh toán + trả phòng trước khi chạy NA
    const pre = (await ctx.http().get(`/api/properties/${P}/night-audit/preview`).expect(200)).body;
    for (const dep of pre.pendingDepartures as { id: string }[]) {
      const folios = await ctx.prisma.folio.findMany({ where: { reservationId: dep.id } });
      for (const f of folios) {
        const bal = BigInt((await ctx.http().get(`/api/folios/${f.id}`).expect(200)).body.totals.balance);
        if (bal > 0n) await ctx.http().post(`/api/folios/${f.id}/payments`).send({ method: 'CASH', amount: bal.toString() }).expect(201);
      }
      await ctx.http().post(`/api/reservations/${dep.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    }
    await ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(201);
    const lines = await ctx.prisma.folioLine.findMany({ where: { folioId: res.folios[0].id }, orderBy: { createdAt: 'asc' } });
    // 2.000.000 = phòng 1.650.000 + ăn sáng 2×150.000 + 1×50.000
    expect(lines.map((l) => [l.department, l.gross])).toEqual([['ROOM', 1650000n], ['FB_FOOD', 350000n]]);
    expect(lines[1].usaliDept).toBe('FB');
  });
});
