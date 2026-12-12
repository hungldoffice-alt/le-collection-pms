import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { ResidenceAlertService } from '../src/compliance/residence-alert.service';
import { SparesService } from '../src/maintenance/spares.service';
import { client, login, makeApp } from './helpers';

const L = 'LE_LODGE';
const B = 'LE_BOUTIQUE';
const PW = 'MatKhau@123';

/** Gia cố đợt 28 (Phase 105–108): khai báo lưu trú 21:30, FOC đoàn và thưởng sản lượng, phụ tùng và bảo hành, dự phòng khác vùng */
describe('Gia cố đợt 28', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);
  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'h28.fo', fullName: 'h28.fo', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: B }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'h28.hk', fullName: 'h28.hk', password: PW, roles: [{ role: 'HOUSEKEEPING', propertyId: L }] }).expect(201);
  });
  afterAll(async () => ctx.app.close());

  it('P105: trạng thái khai báo từng người (chưa / đã xuất file / đã khai), danh sách chưa khai và nhắc 21:30 một lần mỗi ngày', async () => {
    const a = ctx.http();
    const bd = await bdOf(B);
    const room = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: B, isActive: true, roomType: { isSellable: true }, kind: { not: 'WHOLE_VILLA' } }, orderBy: { number: 'desc' } });
    await ctx.prisma.room.update({ where: { id: room.id }, data: { hkStatus: 'CLEAN' } });
    const r = (await a.post('/api/reservations').send({ propertyId: B, guest: { fullName: 'Khách H28 Lưu trú' }, checkIn: bd, checkOut: addDays(bd, 1), adults: 3, rooms: [{ roomId: room.id }] }).expect(201)).body;
    await a.post(`/api/reservations/${r.id}/check-in`).expect(201);
    await a.put(`/api/reservations/${r.id}/occupants`).send({ occupants: [
      { isPrimary: true, fullName: 'Nguyễn Văn Đủ', gender: 'MALE', dateOfBirth: '1990-05-01', nationality: 'VN', idType: 'CCCD', idNumber: '079090001234', address: 'Phú Quốc' },
      { fullName: 'Trần Thị Thiếu', nationality: 'VN' },
    ] }).expect(200);

    const p1 = (await a.get(`/api/properties/${B}/residence/pending?date=${bd}`).expect(200)).body;
    const mine = p1.items.find((x: { code: string }) => x.code === r.code);
    expect(mine).toMatchObject({ pending: 2, exported: 0, incomplete: 1, notEntered: 1 });
    expect(JSON.stringify(p1)).not.toContain('079090001234'); // danh sách cảnh báo không có số giấy tờ

    // xuất file: người đủ thông tin chuyển sang "đã xuất file"
    const fo = client(ctx.app, await login(ctx.app, 'h28.fo', PW));
    await fo.get(`/api/properties/${B}/residence.csv?date=${bd}&kind=VN`).expect(200);
    const rep = (await a.get(`/api/properties/${B}/residence?date=${bd}`).expect(200)).body;
    const occ = rep.stays.find((s: { code: string }) => s.code === r.code).occupants;
    const full = occ.find((o: { fullName: string }) => o.fullName === 'Nguyễn Văn Đủ');
    expect(full).toMatchObject({ status: 'EXPORTED' });
    expect(occ.find((o: { fullName: string }) => o.fullName === 'Trần Thị Thiếu')).toMatchObject({ status: 'PENDING' });
    expect(rep.summary.exported).toBeGreaterThanOrEqual(1);
    // sửa danh sách mà không đổi người đã xuất: giữ trạng thái
    await a.put(`/api/reservations/${r.id}/occupants`).send({ occupants: [
      { isPrimary: true, fullName: 'Nguyễn Văn Đủ', gender: 'MALE', dateOfBirth: '1990-05-01', nationality: 'VN', idType: 'CCCD', idNumber: '079090001234', address: 'Phú Quốc' },
      { fullName: 'Trần Thị Thiếu', nationality: 'VN', gender: 'FEMALE' },
    ] }).expect(200);
    const kept = (await a.get(`/api/reservations/${r.id}/occupants`).expect(200)).body.occupants.find((o: { fullName: string }) => o.fullName === 'Nguyễn Văn Đủ');
    expect(kept.status).toBe('EXPORTED');
    await fo.post(`/api/properties/${B}/residence/declare`).send({ occupantIds: [kept.id] }).expect(200);
    const after = (await a.get(`/api/reservations/${r.id}/occupants`).expect(200)).body.occupants.find((o: { fullName: string }) => o.fullName === 'Nguyễn Văn Đủ');
    expect(after.status).toBe('SUBMITTED_ASM');
    const p2 = (await a.get(`/api/properties/${B}/residence/pending?date=${bd}`).expect(200)).body.items.find((x: { code: string }) => x.code === r.code);
    expect(p2).toMatchObject({ pending: 1, exported: 0, notEntered: 1 });

    // nhắc 21:30 giờ VN: trước giờ thì chưa chạy, tới giờ chạy một lần trong ngày
    const svc = ctx.app.get(ResidenceAlertService);
    expect((await svc.runIfDue(new Date('2031-03-03T10:00:00Z'))).due).toBe(false); // 17:00 VN
    const first = await svc.runIfDue(new Date('2031-03-03T14:31:00Z')); // 21:31 VN
    expect(first.due).toBe(true);
    const sent = await ctx.prisma.auditLog.count({ where: { action: 'residence.alert_sent', entityId: { endsWith: ':2031-03-03' } } });
    expect(sent).toBeGreaterThanOrEqual(1);
    await svc.runIfDue(new Date('2031-03-03T15:00:00Z'));
    expect(await ctx.prisma.auditLog.count({ where: { action: 'residence.alert_sent', entityId: { endsWith: ':2031-03-03' } } })).toBe(sent);
    // gửi ngay cho cơ sở đang có khách chưa khai
    const now = (await fo.post(`/api/properties/${B}/residence/alert`).expect(200)).body;
    expect(now.alerted.find((x: { propertyId: string }) => x.propertyId === B)?.total).toBeGreaterThanOrEqual(2);
  });

  it('P106: đoàn 1 FOC / 5 phòng-đêm, vượt điều kiện bị từ chối, giảm phòng thì chặn trả phòng; thưởng sản lượng theo bậc, trích trước ghi sổ', async () => {
    const a = ctx.http();
    const bd = await bdOf(L);
    const tnt = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: L, code: 'TNT' } });
    await ctx.prisma.room.updateMany({ where: { propertyId: L, roomTypeId: tnt.id }, data: { hkStatus: 'CLEAN' } });
    const ev = (await a.post(`/api/properties/${L}/events`).send({ name: 'Đoàn H28', kind: 'INCENTIVE', contactName: 'Anh Tour', pax: 6, startDate: bd, endDate: addDays(bd, 2) }).expect(201)).body;
    await a.put(`/api/events/${ev.id}/blocks`).send({ roomTypeId: tnt.id, from: bd, to: addDays(bd, 1), rooms: 3, rate: '900000' }).expect(200);
    await a.post(`/api/events/${ev.id}/status`).send({ status: 'TENTATIVE' }).expect(201);
    const rl = (await a.post(`/api/events/${ev.id}/rooming-list`).send({ rows: [{ fullName: 'Khách Đoàn 1', roomType: 'TNT' }, { fullName: 'Khách Đoàn 2', roomType: 'TNT' }, { fullName: 'Khách Đoàn 3', roomType: 'TNT' }] }).expect(201)).body;
    const resIds = rl.rows.map((x: { reservation: { id: string } }) => x.reservation.id);
    expect(resIds).toHaveLength(3);

    const agent = await ctx.prisma.salesAgent.create({ data: { code: 'H28TO', name: 'Lữ hành H28', kind: 'TO' } });
    const ct = await ctx.prisma.salesContract.create({ data: { code: 'HD-H28', agentId: agent.id, propertyId: L, rateType: 'NET', validFrom: toDbDate(addDays(bd, -30)), validTo: toDbDate(addDays(bd, 300)) } });
    await ctx.prisma.reservation.updateMany({ where: { id: { in: resIds } }, data: { contractId: ct.id, agentId: agent.id } });

    await a.put(`/api/contracts/${ct.id}/wholesale-terms`).send({ focPerPaid: 5, focMaxPerGroup: 1, tiers: [{ minRoomNights: 10, rebateBp: 50 }, { minRoomNights: 20, rebateBp: 40 }] }).expect(400); // bậc cao thưởng thấp hơn
    await a.put(`/api/contracts/${ct.id}/wholesale-terms`).send({ focPerPaid: 5, focMaxPerGroup: 1, tiers: [{ minRoomNights: 2, rebateBp: 100 }, { minRoomNights: 50, rebateBp: 200 }] }).expect(200);

    const st = (await a.get(`/api/events/${ev.id}/foc`).expect(200)).body;
    expect(st).toMatchObject({ total: 6, granted: 0, eligible: 1, available: 1 });
    const rr = st.rooms;
    const night = addDays(bd, 1);
    const hk = client(ctx.app, await login(ctx.app, 'h28.hk', PW));
    await hk.post(`/api/events/${ev.id}/foc`).send({ reservationRoomId: rr[0].id, nights: [night], reason: 'FOC hợp đồng 1/5' }).expect(403);
    const g = (await a.post(`/api/events/${ev.id}/foc`).send({ reservationRoomId: rr[0].id, nights: [night], reason: 'FOC hợp đồng 1/5' }).expect(201)).body;
    expect(g).toMatchObject({ total: 6, granted: 1, eligible: 1, over: false });
    const nr = await ctx.prisma.reservationNightRate.findUniqueOrThrow({ where: { reservationRoomId_night: { reservationRoomId: rr[0].id, night: toDbDate(night) } } });
    expect(nr.rate).toBe(0n);
    const second = await a.post(`/api/events/${ev.id}/foc`).send({ reservationRoomId: rr[1].id, nights: [night], reason: 'FOC thêm một phòng' }).expect(409);
    expect(second.body.code).toBe('FOC_NOT_ELIGIBLE');

    // phòng 1 và 2 nhận phòng; phòng 3 không đến (Night Audit no-show) => đoàn còn 4 phòng-đêm, không đủ 1 FOC
    const resOf = async (rrId: string) => (await ctx.prisma.reservationRoom.findUniqueOrThrow({ where: { id: rrId } })).reservationId;
    const resA = await resOf(rr[0].id);
    const resB = await resOf(rr[1].id);
    await a.post(`/api/reservations/${resA}/check-in`).expect(201);
    await a.post(`/api/reservations/${resB}/check-in`).expect(201);
    await a.post(`/api/properties/${L}/night-audit`).send({ markNoShows: true }).expect(201);
    const st2 = (await a.get(`/api/events/${ev.id}/foc`).expect(200)).body;
    expect(st2).toMatchObject({ total: 4, granted: 1, eligible: 0, over: true });
    const co = await a.post(`/api/reservations/${resA}/check-out`).send({}).expect(409);
    expect(co.body.code).toBe('FOC_OVER_LIMIT');
    // thu hồi: giá đêm trở lại, trả phòng không còn bị chặn vì FOC (còn chặn vì chưa thu tiền)
    await a.post(`/api/events/${ev.id}/foc/${st2.grants[0].id}/revoke`).send({ reason: 'Đoàn giảm phòng' }).expect(200);
    expect((await ctx.prisma.reservationNightRate.findUniqueOrThrow({ where: { reservationRoomId_night: { reservationRoomId: rr[0].id, night: toDbDate(night) } } })).rate).toBe(900000n);
    const co2 = await a.post(`/api/reservations/${resA}/check-out`).send({}).expect(409);
    expect(co2.body.code).not.toBe('FOC_OVER_LIMIT');

    // thưởng sản lượng: 2 phòng-đêm đã ghi tiền phòng => bậc 1%
    const prod = (await a.get(`/api/contracts/${ct.id}/production?year=${bd.slice(0, 4)}`).expect(200)).body;
    expect(prod.roomNights).toBe(2);
    expect(prod.tier).toMatchObject({ minRoomNights: 2, rebateBp: 100 });
    expect(BigInt(prod.rebate)).toBe(BigInt(prod.base) / 100n);
    const acc = (await a.post(`/api/contracts/${ct.id}/rebate-accruals`).send({ period: bd.slice(0, 7) }).expect(201)).body;
    expect(acc.delta).toBe(prod.rebate);
    const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `REBATE:${ct.id}:${bd.slice(0, 7)}` }, include: { lines: true } });
    expect(gl.lines.find((l) => l.accountCode === '521')?.debit).toBe(BigInt(prod.rebate));
    expect(gl.lines.find((l) => l.accountCode === '3388')).toMatchObject({ credit: BigInt(prod.rebate), partnerId: agent.id });
    await a.post(`/api/contracts/${ct.id}/rebate-accruals`).send({ period: bd.slice(0, 7) }).expect(409);
    await expect(ctx.prisma.contractRebateAccrual.updateMany({ where: { contractId: ct.id }, data: { delta: 0n } })).rejects.toThrow(/REBATE_ACCRUAL_IMMUTABLE/);
  });

  it('P107: phụ tùng thiết yếu tối thiểu 1, báo thiếu một lần mỗi ngày; báo hỏng thiết bị còn bảo hành ghi hạn phản hồi', async () => {
    const a = ctx.http();
    const bd = await bdOf(L);
    const mkAsset = (code: string, warranty: string | null) =>
      ctx.prisma.asset.create({ data: { code, name: `Máy phát ${code}`, kind: 'FIXED_TANGIBLE', propertyId: L, assetAccount: '211', accumAccount: '2141', expenseAccount: '6274', cost: 100_000_000n, months: 60, startMonth: bd.slice(0, 7), acquiredOn: toDbDate(bd), source: 'OPENING', isCritical: true, warrantyExpiresAt: warranty ? toDbDate(warranty) : null } });
    const gen = await mkAsset('H28-GEN', addDays(bd, 400));
    const old = await mkAsset('H28-OLD', addDays(bd, -400));
    const item = await ctx.prisma.stockItem.create({ data: { code: 'H28-FILTER', name: 'Lọc dầu máy phát', unit: 'cái', group: 'ENGINEERING' } });
    const sup = await ctx.prisma.supplier.create({ data: { code: 'H28-SUP', name: 'Đại lý máy phát H28', phone: '0900000000' } });

    await a.put(`/api/properties/${L}/assets/${gen.id}/spare-parts`).send({ items: [{ itemId: item.id, minSpareQty: 0 }] }).expect(400);
    const list = (await a.put(`/api/properties/${L}/assets/${gen.id}/spare-parts`).send({ items: [{ itemId: item.id, minSpareQty: 2, note: 'Thay mỗi 250 giờ' }] }).expect(200)).body;
    expect(list[0]).toMatchObject({ minSpareQty: 2, onHand: 0, shortfall: 2 });
    await expect(ctx.prisma.assetSparePart.create({ data: { assetId: old.id, itemId: item.id, minSpareQty: 0 } })).rejects.toThrow();
    // có hàng trong kho của cơ sở thì hết thiếu
    const wh = await ctx.prisma.warehouse.findFirstOrThrow({ where: { propertyId: L } });
    await ctx.prisma.stockBalance.upsert({ where: { warehouseId_itemId: { warehouseId: wh.id, itemId: item.id } }, update: { qty: 1 }, create: { warehouseId: wh.id, itemId: item.id, qty: 1 } });
    expect((await a.get(`/api/properties/${L}/spare-parts`).expect(200)).body.find((x: { item: { id: string } }) => x.item.id === item.id)).toMatchObject({ onHand: 1, shortfall: 1 });
    const svc = ctx.app.get(SparesService);
    expect((await svc.alertShortages(L)).find((x) => x.propertyId === L)?.short).toBe(1);
    expect(await svc.alertShortages(L)).toEqual([]); // một lần mỗi ngày

    await a.put(`/api/properties/${L}/assets/${gen.id}/warranty`).send({ warrantySupplierId: sup.id, warrantySlaHours: 4, warrantyContact: 'Kỹ thuật hãng 0900000000' }).expect(200);
    const cov = (await a.get(`/api/properties/${L}/assets/${gen.id}/coverage`).expect(200)).body;
    expect(cov.warranty).toMatchObject({ active: true, slaHours: 4, supplier: { name: 'Đại lý máy phát H28' } });
    expect(cov.spares).toHaveLength(1);
    const hk = client(ctx.app, await login(ctx.app, 'h28.hk', PW));
    const t0 = Date.now();
    const wo = (await hk.post(`/api/properties/${L}/work-orders`).send({ assetId: gen.id, kind: 'CORRECTIVE', title: 'Máy phát không khởi động' }).expect(201)).body;
    const due = new Date(wo.warrantyRespondBy).getTime();
    expect(due - new Date(wo.openedAt).getTime()).toBe(4 * 3_600_000);
    expect(due).toBeGreaterThan(t0);
    await a.put(`/api/properties/${L}/assets/${old.id}/warranty`).send({ warrantySupplierId: sup.id, warrantySlaHours: 4 }).expect(200);
    const wo2 = (await hk.post(`/api/properties/${L}/work-orders`).send({ assetId: old.id, kind: 'CORRECTIVE', title: 'Máy cũ hỏng' }).expect(201)).body;
    expect(wo2.warrantyRespondBy).toBeNull(); // hết bảo hành
    await hk.put(`/api/properties/${L}/assets/${gen.id}/warranty`).send({ warrantySlaHours: 9999 }).expect(400);
  });

  it('P108: trạng thái bản sao CSDL chỉ quản trị hệ thống xem được', async () => {
    const r = (await ctx.http().get('/api/health/replication').expect(200)).body;
    expect(r).toMatchObject({ role: 'primary', rpoMinutes: 5, rtoMinutes: 15 });
    expect(['OK', 'WARN', 'BREACH', 'UNKNOWN']).toContain(r.status);
    const fo = client(ctx.app, await login(ctx.app, 'h28.fo', PW));
    await fo.get('/api/health/replication').expect(403);
  });
});
