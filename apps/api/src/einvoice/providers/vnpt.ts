/**
 * Kết nối VNPT Invoice (web service SOAP .asmx, chuẩn TT78 trở đi).
 *
 * Tên hàm và tham số theo tài liệu tích hợp VNPT-Invoice công khai: ImportAndPublishInv / ImportAndPublishInvMTT
 * (PublishService), replaceInv / adjustInv (BusinessService), listInvByCusFkey / downloadInvPDFFkeyNoPay (PortalService).
 * VNPT cấp cho mỗi doanh nghiệp: địa chỉ dịch vụ (vd https://<mst>-tt78admin.vnpt-invoice.com.vn), tài khoản quản trị
 * (Account/ACpass) và tài khoản gọi dịch vụ (username/password). Tên thẻ XML cần đối chiếu với bộ tài liệu VNPT gửi kèm
 * hợp đồng và chạy thử trên môi trường thử nghiệm trước khi bật thật; mọi tên thẻ nằm gọn trong invoiceXml().
 */

export interface VnptConfig {
  url: string; // địa chỉ dịch vụ, không có dấu / cuối
  account: string;
  acPass: string;
  username: string;
  password: string;
  mtt: boolean; // dùng hàm ImportAndPublishInvMTT (hoá đơn khởi tạo từ máy tính tiền)
  timeoutMs: number;
}

export function vnptConfig(): VnptConfig | null {
  const e = process.env;
  if (!e.VNPT_URL || !e.VNPT_ACCOUNT || !e.VNPT_ACPASS || !e.VNPT_USERNAME || !e.VNPT_PASSWORD) return null;
  return {
    url: e.VNPT_URL.replace(/\/+$/, ''),
    account: e.VNPT_ACCOUNT,
    acPass: e.VNPT_ACPASS,
    username: e.VNPT_USERNAME,
    password: e.VNPT_PASSWORD,
    mtt: e.VNPT_MTT !== '0',
    timeoutMs: +(e.VNPT_TIMEOUT_MS ?? 30_000),
  };
}

export interface VnptLine {
  name: string;
  unit: string;
  quantity: number;
  unitPrice: bigint;
  net: bigint;
  vatBp: number;
  vat: bigint;
  amount: bigint;
}

export interface VnptInvoice {
  fkey: string;
  issuedAt: Date;
  buyerType: 'CONSUMER' | 'INDIVIDUAL' | 'BUSINESS';
  buyerName: string | null;
  buyerCompany: string | null;
  buyerTaxCode: string | null;
  buyerAddress: string | null;
  buyerIdNumber: string | null;
  buyerPassport: string | null;
  buyerBudgetCode: string | null;
  buyerEmail: string | null;
  paymentMethod: string;
  currency: string;
  net: bigint;
  vat: bigint;
  total: bigint;
  amountInWords: string;
  note: string | null;
  adjustType?: 2 | 3; // điều chỉnh: 2 tăng, 3 giảm (số tiền gửi luôn dương)
  lines: VnptLine[];
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
const tag = (name: string, v: unknown) => `<${name}>${esc(v)}</${name}>`;
/** Thuế suất theo cách VNPT ghi: 0, 5, 8, 10; -1 là không chịu thuế */
export const vatRate = (bp: number) => (bp < 0 ? '-1' : String(bp / 100));
const ddmmyyyy = (d: Date) => {
  const v = new Date(d.getTime() + 7 * 3_600_000).toISOString();
  return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
};

/** Nội dung một hoá đơn (khối <Invoice>) */
export function invoiceBody(inv: VnptInvoice) {
  const consumer = inv.buyerType === 'CONSUMER';
  const byRate = new Map<number, { net: bigint; vat: bigint }>();
  for (const l of inv.lines) {
    const x = byRate.get(l.vatBp) ?? { net: 0n, vat: 0n };
    x.net += l.net;
    x.vat += l.vat;
    byRate.set(l.vatBp, x);
  }
  const single = byRate.size === 1 ? [...byRate.keys()][0] : null;
  const perRate = [0, 5, 8, 10]
    .filter((r) => byRate.has(r * 100))
    .map((r) => tag(`GrossValue${r}`, byRate.get(r * 100)!.net) + tag(`VatAmount${r}`, byRate.get(r * 100)!.vat))
    .join('');
  const products = inv.lines
    .map(
      (l) =>
        '<Product>' +
        tag('Feature', 1) +
        tag('ProdName', l.name) +
        tag('ProdUnit', l.unit) +
        tag('ProdQuantity', l.quantity) +
        tag('ProdPrice', l.unitPrice) +
        tag('Total', l.net) +
        tag('VATRate', vatRate(l.vatBp)) +
        tag('VATAmount', l.vat) +
        tag('Amount', l.amount) +
        '</Product>',
    )
    .join('');
  return (
    '<Invoice>' +
    tag('CusCode', inv.buyerTaxCode ?? '') +
    tag('Buyer', consumer ? 'Người mua không lấy hoá đơn' : (inv.buyerName ?? '')) +
    tag('CusName', consumer ? 'Người tiêu dùng' : (inv.buyerCompany ?? inv.buyerName ?? '')) +
    tag('CusAddress', inv.buyerAddress ?? '') +
    tag('CusTaxCode', inv.buyerTaxCode ?? '') +
    tag('CCCDan', inv.buyerIdNumber ?? '') +
    tag('SHChieu', inv.buyerPassport ?? '') +
    tag('MDVQHNSach', inv.buyerBudgetCode ?? '') +
    tag('EmailDeliver', inv.buyerEmail ?? '') +
    tag('PaymentMethod', inv.paymentMethod) +
    tag('ArisingDate', ddmmyyyy(inv.issuedAt)) +
    tag('CurrencyUnit', inv.currency) +
    tag('ExchangeRate', 1) +
    `<Products>${products}</Products>` +
    tag('Total', inv.net) +
    tag('VATRate', single !== null ? vatRate(single) : '') +
    tag('VATAmount', inv.vat) +
    perRate +
    tag('Amount', inv.total) +
    tag('AmountInWords', inv.amountInWords) +
    tag('Extra', inv.note ?? '') +
    '</Invoice>'
  );
}

/** xmlInvData cho ImportAndPublishInv(MTT) */
export const publishXml = (inv: VnptInvoice) => `<Invoices><Inv>${tag('key', inv.fkey)}${invoiceBody(inv)}</Inv></Invoices>`;
/** xmlInvData cho replaceInv / adjustInv: thẻ gốc ReplaceInv / AdjustInv, Type 2 tăng, 3 giảm */
export function changeXml(kind: 'REPLACEMENT' | 'ADJUSTMENT', inv: VnptInvoice) {
  const root = kind === 'REPLACEMENT' ? 'ReplaceInv' : 'AdjustInv';
  const inner = invoiceBody(inv).replace(/^<Invoice>|<\/Invoice>$/g, '');
  const type = kind === 'ADJUSTMENT' ? tag('Type', inv.adjustType ?? 2) : '';
  return `<${root}>${tag('key', inv.fkey)}${inner}${type}</${root}>`;
}

/** Mã lỗi của VNPT (theo tài liệu tích hợp) */
const ERRORS: Record<string, string> = {
  '1': 'Sai tài khoản hoặc không có quyền gọi dịch vụ VNPT',
  '2': 'Không tìm thấy hoá đơn gốc trên VNPT',
  '3': 'Dữ liệu XML không đúng quy định của VNPT',
  '5': 'VNPT không phát hành được hoá đơn (đã hoàn tác)',
  '6': 'Mẫu số, ký hiệu đã hết số hoá đơn hoặc không tìm thấy hoá đơn',
  '7': 'Tài khoản không gắn với doanh nghiệp, hoặc VNPT xử lý lỗi',
  '8': 'Hoá đơn gốc đã bị thay thế hoặc điều chỉnh',
  '9': 'Trạng thái hoá đơn gốc không cho phép thao tác này',
  '10': 'Lô hoá đơn vượt quá số lượng cho phép',
  '13': 'Hoá đơn đã được xử lý trước đó',
  '20': 'Mẫu số, ký hiệu không khớp với đăng ký trên VNPT',
  '52': 'Đã dùng hết số lượng hoá đơn đã mua của VNPT',
};
/** Lỗi do cấu hình, dữ liệu: gửi lại không có ích, cần người xử lý */
const PERMANENT = new Set(['1', '2', '3', '6', '7', '8', '9', '20', '52', '']);

export type VnptResult = { ok: true; pattern: string; serial: string; number: number; raw: string } | { ok: false; code: string; error: string; permanent: boolean; raw: string };

/** Đọc kết quả "OK:pattern;serial-key_num" (phát hành) hoặc "OK:pattern;serial;key_num" (thay thế, điều chỉnh) */
export function parseResult(raw: string, fkey: string): VnptResult {
  const s = raw.trim();
  if (s.startsWith('OK')) {
    const body = s.slice(3);
    const [pattern = '', ...rest] = body.split(';');
    const tail = rest.join(';');
    const serial = tail.split(/[-;]/)[0] ?? '';
    const m = new RegExp(`${fkey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_(\\d+)`).exec(tail) ?? /_(\d+)\s*$/.exec(tail);
    if (!m) return { ok: false, code: 'PARSE', error: `Không đọc được số hoá đơn từ VNPT: ${s.slice(0, 200)}`, permanent: true, raw: s };
    return { ok: true, pattern, serial, number: +m[1], raw: s };
  }
  const code = /^ERR:?(\d*)/.exec(s)?.[1] ?? 'X';
  return { ok: false, code, error: `VNPT ERR${code ? ':' + code : ''}: ${ERRORS[code] ?? (code === '' ? ERRORS['3'] : s.slice(0, 200))}`, permanent: PERMANENT.has(code), raw: s };
}

const NS = 'http://tempuri.org/';

/** Gọi một hàm SOAP 1.1, trả nội dung <xxxResult> đã giải mã thực thể */
export async function soapCall(cfg: VnptConfig, service: string, method: string, params: Record<string, string | number>, fetchFn: typeof fetch = fetch) {
  const args = Object.entries(params)
    .map(([k, v]) => tag(k, v))
    .join('');
  const envelope = `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${method} xmlns="${NS}">${args}</${method}></soap:Body></soap:Envelope>`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), cfg.timeoutMs);
  try {
    const res = await fetchFn(`${cfg.url}/${service}.asmx`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${NS}${method}"` },
      body: envelope,
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new VnptTransportError(`VNPT ${service}.${method} HTTP ${res.status}`);
    const m = new RegExp(`<${method}Result>([\\s\\S]*?)</${method}Result>`).exec(text);
    if (!m) {
      if (new RegExp(`<${method}Result\\s*/>`).test(text)) return '';
      throw new VnptTransportError(`VNPT ${service}.${method}: phản hồi không đúng dạng SOAP`);
    }
    return unescapeXml(m[1]);
  } catch (e) {
    if (e instanceof VnptTransportError) throw e;
    throw new VnptTransportError(`Không kết nối được VNPT (${(e as Error).name === 'AbortError' ? 'quá thời gian chờ' : (e as Error).message})`);
  } finally {
    clearTimeout(t);
  }
}

/** Lỗi mạng, máy chủ: gửi lại sau */
export class VnptTransportError extends Error {}

export const unescapeXml = (s: string) =>
  s
    .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&');

export class VnptClient {
  constructor(
    private readonly cfg: VnptConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  /** Phát hành hoá đơn mới với mẫu số, ký hiệu đã đăng ký */
  async publish(inv: VnptInvoice, pattern: string, serial: string) {
    const method = this.cfg.mtt ? 'ImportAndPublishInvMTT' : 'ImportAndPublishInv';
    const raw = await soapCall(this.cfg, 'PublishService', method, { Account: this.cfg.account, ACpass: this.cfg.acPass, xmlInvData: publishXml(inv), username: this.cfg.username, password: this.cfg.password, pattern, serial, convert: 0 }, this.fetchFn);
    return parseResult(raw, inv.fkey);
  }

  /** Thay thế hoặc điều chỉnh hoá đơn gốc (fkey của hoá đơn gốc) */
  async change(kind: 'REPLACEMENT' | 'ADJUSTMENT', inv: VnptInvoice, originalFkey: string) {
    const method = kind === 'REPLACEMENT' ? 'replaceInv' : 'adjustInv';
    const raw = await soapCall(this.cfg, 'BusinessService', method, { Account: this.cfg.account, ACpass: this.cfg.acPass, xmlInvData: changeXml(kind, inv), username: this.cfg.username, password: this.cfg.password, fkey: originalFkey, convert: 0 }, this.fetchFn);
    return parseResult(raw, inv.fkey);
  }

  /**
   * Hoá đơn đã nằm trên VNPT chưa (lần gửi trước bị mất kết nối sau khi VNPT đã phát hành): trả số hoá đơn hoặc null.
   * Dùng trước mỗi lần gửi lại để không phát hành trùng.
   */
  async findNumber(fkey: string, from: Date, to: Date): Promise<{ number: number; pattern: string; serial: string } | null> {
    const raw = await soapCall(this.cfg, 'PortalService', 'listInvByCusFkey', { fkey, fromDate: ddmmyyyy(from), toDate: ddmmyyyy(to), userName: this.cfg.username, userPass: this.cfg.password }, this.fetchFn);
    if (!raw || raw.startsWith('ERR')) return null;
    const num = /<invNum>\s*0*(\d+)\s*<\/invNum>/i.exec(raw);
    if (!num || +num[1] === 0) return null;
    return { number: +num[1], pattern: /<pattern>([^<]*)<\/pattern>/i.exec(raw)?.[1] ?? '', serial: /<serial>([^<]*)<\/serial>/i.exec(raw)?.[1] ?? '' };
  }

  /** Bản PDF hoá đơn (base64) để gửi kèm email; null nếu VNPT chưa trả được */
  async pdf(fkey: string): Promise<Buffer | null> {
    const raw = await soapCall(this.cfg, 'PortalService', 'downloadInvPDFFkeyNoPay', { fkey, userName: this.cfg.username, userPass: this.cfg.password }, this.fetchFn);
    if (!raw || raw.startsWith('ERR')) return null;
    const buf = Buffer.from(raw.replace(/\s+/g, ''), 'base64');
    return buf.subarray(0, 4).toString() === '%PDF' ? buf : null;
  }
}
