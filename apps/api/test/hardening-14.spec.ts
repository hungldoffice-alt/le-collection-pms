import { addDays } from '@lc/shared';
import { Prisma } from '@lc/db';
import { evaluateMatch } from '../src/accounting/three-way-match';
import { apiRole } from '../src/common/runtime-role';
import { sopEnforced } from '../src/sop/sop-cert';
import { client, login, makeApp } from './helpers';

/** Gia cố đợt 14 (Phase 49–52): đối chiếu 3 chiều, sự kiện có thời gian dựng / dọn và việc BEO, chứng chỉ SOP, hàng đợi việc nặng */
describe('Gia cố đợt 14', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';
  const L = 'LE_LODGE';
  const J = 'LE_JARDIN';
  let mg: ReturnType<typeof client>;
  let mg2: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  let sales: ReturnType<typeof client>;
  let fnb: ReturnType<typeof client>;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    ctx = await makeApp();
    const u = async (username: string, roles: { role: string; propertyId: string | null }[]) => {
      ids[username] = ((await ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201)).body as { id: string }).id;
    };
    await u('h14.mg', [{ role: 'MANAGER', propertyId: L }, { role: 'MANAGER', propertyId: J }]);
    await u('h14.mg2', [{ role: 'MANAGER', propertyId: J }]);
    await u('h14.fo', [{ role: 'FRONT_OFFICE', propertyId: J }]);
    await u('h14.sales', [{ role: 'SALES', propertyId: J }]);
    await u('h14.fnb', [{ role: 'FNB', propertyId: J }]);
    mg = client(ctx.app, await login(ctx.app, 'h14.mg', PW));
    mg2 = client(ctx.app, await login(ctx.app, 'h14.mg2', PW));
    fo = client(ctx.app, await login(ctx.app, 'h14.fo', PW));
    sales = client(ctx.app, await login(ctx.app, 'h14.sales', PW));
    fnb = client(ctx.app, await login(ctx.app, 'h14.fnb', PW));
  });
  afterAll(async () => {
    delete process.env.SOP_CERT_ENFORCE;
    await ctx.app.close();
  });

  it('P49: hàm đối chiếu: lệch giá, số lượng, tiền hàng so với ngưỡng', () => {
    const D = Prisma.Decimal;
    const tol = { priceBp: 200, qtyBp: 0, amountVnd: 10_000n };
    const line = { item: 'A', poQty: new D(10), grnQty: new D(10), invQty: new D(10), poPrice: 20_000n, invPrice: 20_300n };
    // giá lệch 1,5% (trong ngưỡng 2%), tiền hàng lệch 3.000 (trong ngưỡng 10.000): khớp
    const ok = evaluateMatch({ lines: [line], invoiceNet: 203_000n }, tol);
    expect(ok).toMatchObject({ status: 'MATCHED', amountVar: '3000' });
    expect(ok.lines[0].priceVarBp).toBe(150);
    expect(evaluateMatch({ lines: [line], invoiceNet: 215_000n }, tol).reasons[0]).toMatch(/lệch 15000/);
    expect(evaluateMatch({ lines: [{ ...line, invPrice: 20_000n }], invoiceNet: 200_000n }, tol).status).toBe('MATCHED');
    const bad = evaluateMatch({ lines: [{ ...line, invPrice: 23_000n }], invoiceNet: 230_000n }, tol);
    expect(bad.status).toBe('VARIANCE');
    expect(bad.lines[0].flags).toEqual(['PRICE']);
    expect(evaluateMatch({ lines: [{ ...line, invQty: new D(12) }], invoiceNet: 200_000n }, tol).lines[0].flags).toEqual(['QTY']);
  });

  it('P49: nhận hàng theo PO giá lệch quá ngưỡng: hoá đơn VARIANCE, chặn trả NCC đến khi quản lý khác duyệt', async () => {
    const a = ctx.http();
    const wh = ((await a.get('/api/warehouses').expect(200)).body as { id: string; code: string }[]).find((w) => w.code === 'LODGE-MAIN')!;
    const item = (await a.post('/api/stock-items').send({ code: 'T-H14-RICE', name: 'Gạo thử', unit: 'kg', group: 'FOOD', inventoryAccount: '152' }).expect(201)).body.id;
    const supplier = (await a.post('/api/accounting/suppliers').send({ code: 'NCC-H14', name: 'NCC đối chiếu', paymentTermDays: 10 }).expect(201)).body.id;
    const po = (await a.post('/api/purchase-orders').send({ supplierId: supplier, warehouseId: wh.id, lines: [{ itemId: item, qty: '10', unitPrice: '20000' }] }).expect(201)).body;
    const line = po.lines[0].id;
    // nhận 6 kg, giá hoá đơn 23.000 (cao hơn PO 15%)
    const r1 = (await a.post(`/api/purchase-orders/${po.id}/receive`).send({ invoiceSerial: '1C26TAA', invoiceNo: '1401', invoiceDate: '2026-01-05', lines: [{ poLineId: line, qty: '6', unitPrice: '23000' }] }).expect(201)).body;
    const inv = await ctx.prisma.purchaseInvoice.findFirstOrThrow({ where: { stockDocId: r1.doc.id } });
    expect(inv).toMatchObject({ purchaseOrderId: po.id, matchStatus: 'VARIANCE', net: 138000n });
    expect((inv.matchDetail as { reasons: string[] }).reasons.join(' ')).toMatch(/đơn giá 23000 lệch 15\.00%/);
    // nhận tiếp 4 kg đúng giá: khớp
    const r2 = (await a.post(`/api/purchase-orders/${po.id}/receive`).send({ invoiceSerial: '1C26TAA', invoiceNo: '1402', invoiceDate: '2026-01-06', lines: [{ poLineId: line, qty: '4' }] }).expect(201)).body;
    const inv2 = await ctx.prisma.purchaseInvoice.findFirstOrThrow({ where: { stockDocId: r2.doc.id } });
    expect(inv2.matchStatus).toBe('MATCHED');

    const pay = (amount: string, purchaseInvoiceIds?: string[]) => a.post('/api/accounting/settlements').send({ partnerType: 'SUPPLIER', partnerId: supplier, method: 'BANK', amount, postingDate: '2026-01-10', propertyId: L, purchaseInvoiceIds });
    // công nợ 138.000 + 80.000; hoá đơn lệch 138.000 bị giữ: chỉ trả được 80.000
    expect((await pay('100000').expect(409)).body.message).toMatch(/lệch đối chiếu chưa được duyệt.*: chỉ trả được tối đa 80000/);
    expect((await pay('50000', [inv.id]).expect(409)).body.message).toMatch(/chờ quản lý duyệt chênh lệch/);
    const part = (await pay('80000').expect(201)).body as { id: string };

    const q = (await a.get(`/api/accounting/purchase-invoices/match?propertyId=${L}`).expect(200)).body;
    expect(q.map((i: { id: string }) => i.id)).toEqual([inv.id]);
    await fo.post(`/api/accounting/purchase-invoices/${inv.id}/approve-variance`).send({ reason: 'NCC tăng giá theo thông báo' }).expect(403);
    await mg.post(`/api/accounting/purchase-invoices/${inv.id}/approve-variance`).send({ reason: 'ngắn' }).expect(400);
    const ok = (await mg.post(`/api/accounting/purchase-invoices/${inv.id}/approve-variance`).send({ reason: 'NCC tăng giá gạo theo thông báo 01/01, đã đối chiếu báo giá' }).expect(200)).body;
    expect(ok).toMatchObject({ matchStatus: 'VARIANCE_APPROVED', varianceApprovedBy: 'h14.mg', readyForPayment: true });
    expect((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'purchase_invoice.variance_approve', entityId: inv.id } })).sensitive).toBe(true);
    await mg.post(`/api/accounting/purchase-invoices/${inv.id}/approve-variance`).send({ reason: 'Duyệt lần hai cho chắc' }).expect(409);
    // 80.000 ở trên trả không chọn hoá đơn: sổ cái cho thấy có tiền đã trả chưa gắn hoá đơn nên trả theo hoá đơn bị hỏi lại (dấu hiệu
    // trả trùng). Ghi nhận hoá đơn 1402 đã trả bằng khoản đó, rồi trả hoá đơn vừa được duyệt chênh lệch.
    expect((await pay('138000', [inv.id]).expect(409)).body).toMatchObject({ code: 'SUPPLIER_HAS_UNLINKED_PAYMENT', unlinked: '80000' });
    await a.post(`/api/accounting/settlements/${part.id}/attach-invoices`).send({ purchaseInvoiceIds: [inv2.id] }).expect(201);
    await pay('138000', [inv.id]).expect(201);
    // CSDL: duyệt chênh lệch phải có người duyệt và lý do
    await expect(ctx.prisma.purchaseInvoice.update({ where: { id: inv2.id }, data: { matchStatus: 'VARIANCE_APPROVED' } })).rejects.toThrow(/purchase_invoices_variance_approval_chk|23514|check constraint/);

    // hoá đơn nhập tay gắn đơn mua: so với giá trị nhận kho chưa có hoá đơn theo giá PO
    const po2 = (await a.post('/api/purchase-orders').send({ supplierId: supplier, warehouseId: wh.id, lines: [{ itemId: item, qty: '5', unitPrice: '20000' }] }).expect(201)).body;
    await a.post(`/api/purchase-orders/${po2.id}/receive`).send({ lines: [{ poLineId: po2.lines[0].id, qty: '5' }] }).expect(201);
    const base = { supplierId: supplier, propertyId: L, serial: '1C26TAA', invoiceDate: '2026-01-07', description: 'Gạo theo đơn', expenseAccount: '152', purchaseOrderId: po2.id };
    expect((await a.post('/api/accounting/purchase-invoices').send({ ...base, invoiceNo: '1403', net: '100000' }).expect(201)).body).toMatchObject({ matchStatus: 'MATCHED', readyForPayment: true });
    expect((await a.post('/api/accounting/purchase-invoices').send({ ...base, invoiceNo: '1404', net: '150000' }).expect(201)).body).toMatchObject({ matchStatus: 'VARIANCE', readyForPayment: false });
    const other = (await a.post('/api/accounting/suppliers').send({ code: 'NCC-H14B', name: 'NCC khác' }).expect(201)).body.id;
    await a.post('/api/accounting/purchase-invoices').send({ ...base, supplierId: other, invoiceNo: '1405', net: '100000' }).expect(400);
  });

  it('P50: thời gian dựng / dọn giữ không gian (ràng buộc CSDL), việc BEO theo bộ phận, mốc cọc theo folio tổng', async () => {
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: J } })).businessDate.toISOString().slice(0, 10);
    const day = addDays(bd, 20);
    const gard = (await ctx.prisma.functionSpace.findFirstOrThrow({ where: { propertyId: J, code: 'GARD' } })).id;
    await mg.patch(`/api/function-spaces/${gard}`).send({ setupMinutes: 120, teardownMinutes: 60 }).expect(200);
    const mk = async (name: string) => (await sales.post(`/api/properties/${J}/events`).send({ name, kind: 'GALA', contactName: 'Chị Hoa', pax: 50, startDate: day, endDate: day }).expect(201)).body.id as string;
    const e1 = await mk('Tiệc cưới vườn');
    const s1 = (await sales.post(`/api/events/${e1}/sessions`).send({ spaceId: gard, title: 'Tiệc tối', date: day, start: '18:00', end: '21:00', setup: 'BANQUET', pax: 50 }).expect(201)).body;
    expect(s1).toMatchObject({ setupMinutes: 120, teardownMinutes: 60 });
    expect(new Date(s1.blockStartsAt).toISOString()).toBe(new Date(`${day}T16:00:00+07:00`).toISOString());
    await sales.post(`/api/events/${e1}/status`).send({ status: 'TENTATIVE' }).expect(201);
    // sự kiện khác: buổi kết thúc 16:30 chạm vào giờ dựng 16:00 của tiệc tối: bị chặn; kết thúc 15:00 + dọn 60' = 16:00 thì được
    const e2 = await mk('Họp mặt chiều');
    await sales.post(`/api/events/${e2}/status`).send({ status: 'TENTATIVE' }).expect(201);
    expect((await sales.post(`/api/events/${e2}/sessions`).send({ spaceId: gard, title: 'Tiệc trà', date: day, start: '14:00', end: '16:30', setup: 'COCKTAIL', pax: 40 }).expect(409)).body.message).toMatch(/dựng và dọn/);
    await sales.post(`/api/events/${e2}/sessions`).send({ spaceId: gard, title: 'Tiệc trà', date: day, start: '13:00', end: '15:00', setup: 'COCKTAIL', pax: 40, teardownMinutes: 60, setupMinutes: 0 }).expect(201);
    await expect(ctx.prisma.eventSession.create({ data: { eventId: e2, spaceId: gard, title: 'Ghi thẳng', date: new Date(`${day}T00:00:00Z`), startsAt: new Date(`${day}T21:30:00+07:00`), endsAt: new Date(`${day}T22:30:00+07:00`), setup: 'COCKTAIL', pax: 10, holdsSpace: true } })).rejects.toThrow(/event_session_no_overlap|23P01|exclusion/);

    // BEO: việc theo bộ phận
    await sales.post(`/api/event-sessions/${s1.id}/items`).send({ category: 'FOOD', description: 'Set menu cưới', quantity: 50, unitPrice: '900000', note: '3 khách ăn chay' }).expect(201);
    await sales.post(`/api/event-sessions/${s1.id}/items`).send({ category: 'AV', description: 'Âm thanh, ánh sáng sân khấu', quantity: 1, unitPrice: '8000000' }).expect(201);
    await sales.post(`/api/event-sessions/${s1.id}/items`).send({ category: 'ROOM_RENTAL', description: 'Thuê vườn', quantity: 1, unitPrice: '12000000' }).expect(201);
    await sales.post(`/api/events/${e1}/beo`).expect(201);
    const tasks = (await fnb.get(`/api/properties/${J}/event-tasks?from=${day}&to=${day}`).expect(200)).body as { id: string; department: string; title: string; dueAt: string; detail: string }[];
    const mine = tasks.filter((t) => t.title.includes('Tiệc tối') || t.title.includes('Vườn villa'));
    expect(mine.map((t) => t.department).sort()).toEqual(['AV_ENGINEERING', 'FNB', 'SETUP', 'SETUP']);
    const fnbTask = mine.find((t) => t.department === 'FNB')!;
    expect(fnbTask.detail).toMatch(/50 × Set menu cưới \(3 khách ăn chay\)/);
    // [143] bếp, kỹ thuật đọc phần mô tả: ngày của buổi viết dd/mm/yyyy, không phải 2027-01-05
    expect(fnbTask.detail.startsWith(`${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)} `)).toBe(true);
    expect(new Date(mine.find((t) => t.title.startsWith('Dựng'))!.dueAt).toISOString()).toBe(new Date(`${day}T16:00:00+07:00`).toISOString());
    await fo.post(`/api/event-tasks/${fnbTask.id}/done`).expect(403);
    await fnb.post(`/api/event-tasks/${fnbTask.id}/done`).expect(200);
    await fnb.post(`/api/event-tasks/${fnbTask.id}/done`).expect(409);
    // phát hành lại: việc chưa xong được thay, việc đã xong giữ
    await sales.post(`/api/events/${e1}/beo`).expect(201);
    const all = await ctx.prisma.eventTask.findMany({ where: { eventId: e1 } });
    expect(all.filter((t) => t.status === 'DONE').map((t) => t.beoVersion)).toEqual([1]);
    expect(all.filter((t) => t.status === 'OPEN').every((t) => t.beoVersion === 2)).toBe(true);

    // mốc cọc: thu trên folio tổng trả dần các mốc
    await sales.put(`/api/events/${e1}/deposit-milestones`).send({ milestones: [{ label: 'Ký hợp đồng', dueDate: addDays(bd, -1), amount: '10000000' }, { label: 'Trước 7 ngày', dueDate: addDays(day, -7), amount: '20000000' }] }).expect(200);
    await sales.put(`/api/events/${e1}/deposit-milestones`).send({ milestones: [{ label: 'Sai thứ tự', dueDate: addDays(day, -1), amount: '1' }, { label: 'Trước', dueDate: addDays(day, -9), amount: '1' }] }).expect(400);
    const def = (await sales.post(`/api/events/${e1}/status`).send({ status: 'DEFINITE' }).expect(201)).body;
    let ev = (await sales.get(`/api/events/${e1}`).expect(200)).body;
    expect(ev.depositRequired).toBe('30000000');
    expect(ev.depositMilestones.map((m: { status: string }) => m.status)).toEqual(['OVERDUE', 'DUE']);
    await ctx.http().post(`/api/folios/${def.folioId}/payments`).send({ method: 'CASH', amount: '15000000' }).expect(201);
    ev = (await sales.get(`/api/events/${e1}`).expect(200)).body;
    expect(ev.depositMilestones.map((m: { status: string; covered: string }) => [m.status, m.covered])).toEqual([['PAID', '10000000'], ['PARTIAL', '5000000']]);
  });

  it('P51: chứng chỉ SOP: tắt thì không chặn; bật thì hoàn tiền mặt cần SOP_CASHIER; quản lý cấp, không tự cấp; thu hồi / hết hạn chặn lại', async () => {
    expect(sopEnforced('SOP_CASHIER', '')).toBe(false);
    expect(sopEnforced('SOP_CASHIER', 'all')).toBe(true);
    expect(sopEnforced('SOP_CASHIER', 'SOP_NIGHT_AUDIT, sop_cashier')).toBe(true);
    const emp = async (code: string, user: string) => (await ctx.http().post(`/api/properties/${J}/employees`).send({ code, fullName: user, department: 'FO', position: 'Lễ tân', gradeCode: 'B1', startDate: '2024-01-01', userId: ids[user] }).expect(201)).body.id as string;
    const foEmp = await emp('T-H14-FO', 'h14.fo');
    const mgEmp = await emp('T-H14-MG', 'h14.mg');

    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: J } })).businessDate.toISOString().slice(0, 10);
    const room = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: J, isActive: true, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(addDays(bd, 40) + 'T00:00:00Z'), lt: new Date(addDays(bd, 41) + 'T00:00:00Z') } } } }, orderBy: { number: 'desc' } });
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: J, guest: { fullName: 'Khách hoàn tiền' }, checkIn: addDays(bd, 40), checkOut: addDays(bd, 41), rooms: [{ roomId: room.id }] }).expect(201)).body;
    const folio = res.folios[0].id;
    await fo.post(`/api/folios/${folio}/payments`).send({ method: 'CASH', amount: '500000' }).expect(201);
    const refund = () => fo.post(`/api/folios/${folio}/payments`).send({ method: 'CASH', amount: '-100000', reason: 'Khách đổi ý giảm dịch vụ' });
    await refund().expect(201); // chưa bật: không chặn

    process.env.SOP_CERT_ENFORCE = 'SOP_NIGHT_AUDIT,SOP_CASHIER';
    expect((await refund().expect(403)).body.message).toMatch(/Cần chứng chỉ SOP "Thu ngân: hoàn tiền mặt cho khách"/);
    await fo.post(`/api/folios/${folio}/payments`).send({ method: 'CASH', amount: '100000' }).expect(201); // thu tiền thường không cần
    await ctx.http().post(`/api/folios/${folio}/payments`).send({ method: 'CASH', amount: '-1000', reason: 'Quản trị hệ thống thử' }).expect(201); // quản trị chuỗi bỏ qua

    await fo.post(`/api/employees/${foEmp}/sop-certifications`).send({ sopCode: 'SOP_CASHIER' }).expect(403);
    await mg.post(`/api/employees/${mgEmp}/sop-certifications`).send({ sopCode: 'SOP_CASHIER' }).expect(409); // không tự cấp
    await mg.post(`/api/employees/${foEmp}/sop-certifications`).send({ sopCode: 'SOP_UNKNOWN' }).expect(400);
    const c1 = (await mg.post(`/api/employees/${foEmp}/sop-certifications`).send({ sopCode: 'SOP_CASHIER', expiresAt: addDays(new Date().toISOString().slice(0, 10), 365) }).expect(201)).body;
    expect(c1).toMatchObject({ sopCode: 'SOP_CASHIER', certifiedBy: 'h14.mg' });
    await refund().expect(201);
    // cấp lại: bản cũ tự thu hồi (chỉ một chứng chỉ đang dùng)
    const c2 = (await mg2.post(`/api/employees/${foEmp}/sop-certifications`).send({ sopCode: 'SOP_CASHIER' }).expect(201)).body;
    expect((await ctx.prisma.sopCertification.findUniqueOrThrow({ where: { id: c1.id } })).revokeReason).toBe('Cấp lại chứng chỉ mới');
    await expect(ctx.prisma.sopCertification.create({ data: { employeeId: foEmp, sopCode: 'SOP_CASHIER', certifiedAt: new Date(), certifiedByUserId: ids['h14.mg'], certifiedBy: 'h14.mg' } })).rejects.toThrow(/sop_certifications_active_key|Unique constraint/);
    // hết hạn thì bị chặn lại
    await ctx.prisma.sopCertification.update({ where: { id: c2.id }, data: { certifiedAt: new Date(Date.now() - 3 * 864e5), expiresAt: new Date(Date.now() - 864e5) } });
    await refund().expect(403);
    await ctx.prisma.sopCertification.update({ where: { id: c2.id }, data: { expiresAt: null } });
    await refund().expect(201);
    await mg.post(`/api/sop-certifications/${c2.id}/revoke`).send({ reason: 'Sai quy trình két' }).expect(200);
    await refund().expect(403);
    const list = (await mg.get(`/api/properties/${J}/sop-certifications`).expect(200)).body;
    expect(list.filter((c: { employee: { id: string } }) => c.employee.id === foEmp).every((c: { valid: boolean }) => !c.valid)).toBe(true);
    expect((await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'hr.sop.revoke', entityId: c2.id } })).sensitive).toBe(true);

    // Night Audit: chưa có chứng chỉ thì bị chặn trước khi chạy
    expect((await fo.post(`/api/properties/${J}/night-audit`).send({ markNoShows: true }).expect(403)).body.message).toMatch(/Kiểm toán đêm/);
  });

  it('P52: vai trò tiến trình; Night Audit qua hàng đợi trả 202 và hỏi trạng thái theo mã việc', async () => {
    expect(apiRole(undefined)).toBe('all');
    expect(apiRole('API')).toBe('api');
    expect(apiRole('worker')).toBe('worker');
    expect(apiRole('lạ')).toBe('all');
    process.env.SOP_CERT_ENFORCE = '';
    const r = await mg.post(`/api/properties/${L}/night-audit`).send({ markNoShows: true, async: true }).expect(202);
    expect(r.body).toMatchObject({ jobId: expect.any(String), state: 'queued' });
    let s: { state: string; result?: { summary?: unknown }; error?: string } = { state: 'queued' };
    for (let i = 0; i < 60 && (s.state === 'queued' || s.state === 'active'); i++) {
      await new Promise((ok) => setTimeout(ok, 500));
      s = (await mg.get(`/api/jobs/${r.body.jobId}`).expect(200)).body;
    }
    expect(s.state === 'completed' ? s.result : s.error).toBeTruthy();
    expect(s.state).toBe('completed');
    await fo.get(`/api/jobs/${r.body.jobId}`).expect(403);
  });
});
