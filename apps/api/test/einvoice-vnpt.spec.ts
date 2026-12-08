import { EInvoiceService } from '../src/einvoice/einvoice.service';
import { changeXml, parseResult, publishXml, VnptClient, type VnptInvoice } from '../src/einvoice/providers/vnpt';
import { vndWords } from '../src/einvoice/words';
import { EmailProvider } from '../src/messaging/providers';
import { makeApp } from './helpers';

const sample = (o: Partial<VnptInvoice> = {}): VnptInvoice => ({
  fkey: 'ABCDEF0123456789ABCD', issuedAt: new Date('2026-12-08T03:00:00Z'), buyerType: 'BUSINESS', buyerName: 'Nguyễn Văn A', buyerCompany: 'Công ty A & B <VN>', buyerTaxCode: '0101234567',
  buyerAddress: 'Hà Nội', buyerIdNumber: null, buyerPassport: null, buyerBudgetCode: null, buyerEmail: 'ketoan@ab.vn', paymentMethod: 'TM/CK', currency: 'VND',
  net: 1050000n, vat: 84000n, total: 1134000n, amountInWords: vndWords('1134000'), note: null,
  lines: [{ name: 'Tiền phòng', unit: 'Đêm', quantity: 1, unitPrice: 1000000n, net: 1000000n, vatBp: 800, vat: 80000n, amount: 1080000n }, { name: 'Phí phục vụ 5%', unit: 'Lần', quantity: 1, unitPrice: 50000n, net: 50000n, vatBp: 800, vat: 4000n, amount: 54000n }],
  ...o,
});

describe('VNPT Invoice: dữ liệu gửi và kết quả', () => {
  it('XML hoá đơn: thoát ký tự đặc biệt, ngày giờ Việt Nam, thuế suất theo dòng', () => {
    const x = publishXml(sample());
    expect(x).toMatch(/^<Invoices><Inv><key>ABCDEF0123456789ABCD<\/key><Invoice>/);
    expect(x).toContain('<CusName>Công ty A &amp; B &lt;VN&gt;</CusName>');
    expect(x).toContain('<ArisingDate>08/12/2026</ArisingDate>');
    expect(x).toContain('<VATRate>8</VATRate><VATAmount>80000</VATAmount><Amount>1080000</Amount>');
    expect(x).toContain('<GrossValue8>1050000</GrossValue8><VatAmount8>84000</VatAmount8>');
    expect(x).toContain('<AmountInWords>Một triệu một trăm ba mươi tư nghìn đồng</AmountInWords>');
    const c = publishXml(sample({ buyerType: 'CONSUMER', buyerCompany: null, buyerTaxCode: null }));
    expect(c).toContain('<CusName>Người tiêu dùng</CusName>');
  });

  it('XML thay thế, điều chỉnh giảm', () => {
    expect(changeXml('REPLACEMENT', sample())).toMatch(/^<ReplaceInv><key>ABCDEF0123456789ABCD<\/key><CusCode>/);
    expect(changeXml('ADJUSTMENT', sample({ adjustType: 3 }))).toMatch(/<Type>3<\/Type><\/AdjustInv>$/);
  });

  it('đọc kết quả OK và mã lỗi', () => {
    expect(parseResult('OK:1/001;C26MBT-ABCDEF0123456789ABCD_15', 'ABCDEF0123456789ABCD')).toMatchObject({ ok: true, pattern: '1/001', serial: 'C26MBT', number: 15 });
    expect(parseResult('OK:1/001;C26MBT;KEY2_7', 'KEY2')).toMatchObject({ ok: true, number: 7 });
    expect(parseResult('ERR:1', 'X')).toMatchObject({ ok: false, code: '1', permanent: true });
    expect(parseResult('ERR:5', 'X')).toMatchObject({ ok: false, code: '5', permanent: false });
    expect(parseResult('ERR:20', 'X')).toMatchObject({ ok: false, error: expect.stringMatching(/không khớp/) });
  });
});

/** VNPT giả: nhận SOAP, cấp số liên tục theo ký hiệu, nhớ fkey đã phát hành */
function fakeVnpt() {
  const published = new Map<string, number>();
  const calls: { method: string; body: string }[] = [];
  let next = 1;
  let failNext: 'network' | 'lost' | null = null;
  const wrap = (method: string, result: string) => new Response(`<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${method}Response xmlns="http://tempuri.org/"><${method}Result>${result.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</${method}Result></${method}Response></soap:Body></soap:Envelope>`, { status: 200 });
  const fetchFn = (async (url: string | URL, init?: RequestInit) => {
    const body = String(init?.body ?? '');
    const method = /<soap:Body><(\w+)/.exec(body)![1];
    calls.push({ method, body });
    const xml = body.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const key = /<key>([^<]+)<\/key>/.exec(xml)?.[1] ?? /<fkey>([^<]+)<\/fkey>/.exec(xml)?.[1] ?? '';
    if (method === 'listInvByCusFkey') return wrap(method, published.has(key) ? `<Data><Item><pattern>1/001</pattern><serial>X</serial><invNum>${published.get(key)}</invNum></Item></Data>` : '<Data></Data>');
    if (method === 'downloadInvPDFFkeyNoPay') return wrap(method, Buffer.from('%PDF-1.4 fake').toString('base64'));
    if (failNext === 'network') {
      failNext = null;
      throw new TypeError('fetch failed');
    }
    const n = next++;
    published.set(key, n);
    if (failNext === 'lost') {
      failNext = null;
      throw new TypeError('socket hang up'); // VNPT đã phát hành nhưng PMS không nhận được trả lời
    }
    const serial = /<serial>([^<]+)<\/serial>/.exec(xml)?.[1] ?? 'C26MGD';
    return wrap(method, method === 'ImportAndPublishInvMTT' ? `OK:1/001;${serial}-${key}_${n}` : `OK:1/001;${serial};${key}_${n}`);
  }) as unknown as typeof fetch;
  return { fetchFn, calls, published, fail: (k: 'network' | 'lost') => (failNext = k) };
}

describe('VNPT Invoice: phát hành, chống trùng, thay thế, email', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const vnpt = fakeVnpt();
  let fetchSpy: jest.SpyInstance;
  const env = { ...process.env };

  beforeAll(async () => {
    Object.assign(process.env, { VNPT_URL: 'https://0000000000-tt78admin.vnpt-invoice.test/', VNPT_ACCOUNT: 'admin', VNPT_ACPASS: 'x', VNPT_USERNAME: 'ws', VNPT_PASSWORD: 'y', VNPT_PORTAL_URL: 'https://0000000000-tt78.vnpt-invoice.test' });
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(vnpt.fetchFn);
    ctx = await makeApp();
    await ctx.http().put('/api/company').send({ name: 'Công ty TNHH Le Collection (thử nghiệm)', taxCode: '1702000000', address: 'Phú Quốc, An Giang' }).expect(200);
  });
  afterAll(async () => {
    fetchSpy.mockRestore();
    process.env = env;
    await ctx.app.close();
  });

  async function walkIn(gross: string) {
    const f = await ctx.prisma.folio.create({ data: { propertyId: 'LE_GARDEN', label: 'Spa vãng lai' } });
    await ctx.http().post(`/api/folios/${f.id}/charges`).send({ department: 'FB_FOOD', gross, description: 'Ăn tối' }).expect(201);
    await ctx.http().post(`/api/folios/${f.id}/payments`).send({ method: 'CASH', amount: gross }).expect(201);
    await ctx.http().post(`/api/folios/${f.id}/close`).expect(201);
    return f.id;
  }

  it('chọn VNPT cho cơ sở, phát hành bằng ImportAndPublishInvMTT, gửi email kèm PDF', async () => {
    const send = jest.spyOn(EmailProvider.prototype, 'send');
    const s = await ctx.http().put('/api/properties/LE_GARDEN/einvoice-series').send({ suffix: 'GD', provider: 'VNPT', providerPattern: '1/001' }).expect(200);
    expect(s.body).toMatchObject({ provider: 'VNPT', providerPattern: '1/001' });
    const f = await walkIn('1134000');
    const r = await ctx.http().post(`/api/folios/${f}/einvoice`).send({ buyerType: 'BUSINESS', buyerCompany: 'Công ty A', buyerTaxCode: '0101234567', buyerAddress: 'Hà Nội', buyerEmail: 'ketoan@a.vn' }).expect(201);
    expect(r.body).toMatchObject({ status: 'ISSUED', provider: 'VNPT', number: 1, taxAuthorityCode: null });
    expect(r.body.providerRef).toBe(`vnpt:1/001;${r.body.symbol};${r.body.lookupCode}`);
    expect(r.body.sentToBuyerAt).toBeTruthy();
    const call = vnpt.calls.find((c) => c.method === 'ImportAndPublishInvMTT')!;
    expect(call.body).toContain('<pattern>1/001</pattern>');
    expect(call.body).toContain(`<serial>${r.body.symbol}</serial>`);
    expect(send).toHaveBeenCalledWith('ketoan@a.vn', expect.stringContaining(`${r.body.symbol}-1`), expect.stringContaining('/invoice/'), [expect.objectContaining({ filename: expect.stringMatching(/\.pdf$/) })]);
    const pub = await ctx.anon().get(`/api/invoice-lookup/${r.body.lookupCode}`).expect(200);
    expect(pub.body.invoice).toMatchObject({ demo: false, provider: 'VNPT', providerPortal: 'https://0000000000-tt78.vnpt-invoice.test', lookupCode: r.body.lookupCode });
    send.mockRestore();
  });

  it('mất kết nối sau khi VNPT đã phát hành: lần sau hỏi lại VNPT, không phát hành trùng', async () => {
    const svc = ctx.app.get(EInvoiceService);
    vnpt.fail('lost');
    const f = await walkIn('567000');
    const r = await ctx.http().post(`/api/folios/${f}/einvoice`).send({ buyerType: 'CONSUMER' }).expect(201);
    expect(r.body).toMatchObject({ status: 'PENDING', attempts: 1 });
    expect(r.body.error).toMatch(/Không kết nối được VNPT/);
    const before = vnpt.calls.filter((c) => c.method === 'ImportAndPublishInvMTT').length;
    await svc.run(new Date(), 'LE_GARDEN');
    const after = await ctx.prisma.eInvoice.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(after).toMatchObject({ status: 'ISSUED', number: vnpt.published.get(r.body.lookupCode) });
    expect(vnpt.calls.filter((c) => c.method === 'ImportAndPublishInvMTT').length).toBe(before); // không gửi lại
  });

  it('lỗi mạng trước khi tới VNPT: giữ Chờ rồi phát hành ở lượt sau', async () => {
    vnpt.fail('network');
    const f = await walkIn('300000');
    const r = await ctx.http().post(`/api/folios/${f}/einvoice`).send({ buyerType: 'CONSUMER' }).expect(201);
    expect(r.body.status).toBe('PENDING');
    await ctx.app.get(EInvoiceService).run(new Date(), 'LE_GARDEN');
    expect((await ctx.prisma.eInvoice.findUniqueOrThrow({ where: { id: r.body.id } })).status).toBe('ISSUED');
  });

  it('thay thế qua replaceInv với fkey hoá đơn gốc; gửi lại email tới địa chỉ khác', async () => {
    const orig = await ctx.prisma.eInvoice.findFirstOrThrow({ where: { propertyId: 'LE_GARDEN', status: 'ISSUED', buyerType: 'CONSUMER' }, orderBy: { createdAt: 'asc' } });
    const r = await ctx.http().post(`/api/einvoices/${orig.id}/replace`).send({ reason: 'Khách xin hoá đơn công ty', buyerType: 'BUSINESS', buyerCompany: 'Công ty B', buyerTaxCode: '0109876543', buyerAddress: 'TP HCM' }).expect(201);
    expect(r.body.status).toBe('ISSUED');
    const call = vnpt.calls.filter((c) => c.method === 'replaceInv').at(-1)!;
    expect(call.body).toContain(`<fkey>${orig.lookupCode}</fkey>`);
    expect(call.body).toContain('&lt;ReplaceInv&gt;');
    expect((await ctx.prisma.eInvoice.findUniqueOrThrow({ where: { id: orig.id } })).status).toBe('REPLACED');
    const e = await ctx.http().post(`/api/einvoices/${r.body.id}/email`).send({ to: 'b@congtyb.vn' }).expect(200);
    expect(e.body).toMatchObject({ buyerEmail: 'b@congtyb.vn' });
    expect(e.body.sentToBuyerAt).toBeTruthy();
  });

  it('VNPT báo lỗi cấu hình: chuyển Lỗi ngay, có lý do', async () => {
    const svc = ctx.app.get(EInvoiceService);
    const err = jest.spyOn(VnptClient.prototype, 'publish').mockResolvedValueOnce(parseResult('ERR:20', 'x'));
    const f = await walkIn('200000');
    const r = await ctx.http().post(`/api/folios/${f}/einvoice`).send({ buyerType: 'CONSUMER' }).expect(201);
    expect(r.body.status).toBe('FAILED');
    expect(r.body.error).toMatch(/ERR:20/);
    err.mockRestore();
    expect(svc).toBeDefined();
  });
});
