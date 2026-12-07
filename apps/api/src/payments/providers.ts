import { createHmac, timingSafeEqual } from 'crypto';

/** Giao dịch tiền vào đã chuẩn hoá từ webhook của từng nhà cung cấp. */
export interface BankTxn {
  provider: 'SEPAY' | 'CASSO';
  providerTxnId: string;
  direction: 'in' | 'out';
  amount: bigint;
  content: string;
  accountNumber?: string;
  bankReference?: string;
  occurredAt?: Date;
  raw: unknown;
}

const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** "2024-07-02 09:15:00" giờ Việt Nam → Date UTC */
function vnTime(s: unknown): Date | undefined {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(s)) return undefined;
  const d = new Date(s.replace(' ', 'T') + (s.length > 10 ? '' : 'T00:00:00') + '+07:00');
  return isNaN(d.getTime()) ? undefined : d;
}

const int = (v: unknown) => {
  const s = String(v ?? '');
  if (!/^-?\d{1,15}$/.test(s)) throw new RangeError('Số tiền webhook không hợp lệ');
  return BigInt(s);
};

// ------------------------------------------------------------------ SePay
// https://developer.sepay.vn/en/sepay-webhooks/tich-hop-webhook — phản hồi phải là 200 + {"success": true}

/** Xác thực SePay: "Authorization: Apikey <key>" hoặc chữ ký HMAC-SHA256 X-SePay-Signature trên "{timestamp}.{raw_body}". */
export function verifySepay(h: { authorization?: string; signature?: string; timestamp?: string }, rawBody: Buffer, cfg: { apiKey?: string; secret?: string }, now = Date.now()): boolean {
  if (cfg.secret && h.signature && h.timestamp) {
    const ts = Number(h.timestamp);
    if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 300) return false;
    const expect = 'sha256=' + createHmac('sha256', cfg.secret).update(`${h.timestamp}.`).update(rawBody).digest('hex');
    return safeEq(expect, h.signature);
  }
  if (cfg.apiKey && h.authorization) return safeEq(`Apikey ${cfg.apiKey}`, h.authorization.trim());
  return false;
}

export function parseSepay(b: Record<string, unknown>): BankTxn {
  if (b.id === undefined || b.transferAmount === undefined) throw new RangeError('Thiếu id hoặc transferAmount');
  return {
    provider: 'SEPAY',
    providerTxnId: String(b.id),
    direction: b.transferType === 'out' ? 'out' : 'in',
    amount: int(b.transferAmount),
    content: [b.content, b.description].filter((x) => typeof x === 'string' && x).join(' | '),
    accountNumber: typeof b.subAccount === 'string' && b.subAccount ? b.subAccount : typeof b.accountNumber === 'string' ? b.accountNumber : undefined,
    bankReference: typeof b.referenceCode === 'string' ? b.referenceCode : undefined,
    occurredAt: vnTime(b.transactionDate),
    raw: b,
  };
}

// ------------------------------------------------------------------ Casso (webhook v2)
// https://flow.casso.vn/docs/v2/webhook/ — header X-Casso-Signature: "t=<timestamp>,v1=<hex>".
// Chữ ký: HMAC-SHA512 trên "{t}.{JSON data đã sắp xếp khoá}". CẦN đối chiếu lại tài liệu Casso khi bật thật.

function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortDeep((v as Record<string, unknown>)[k])]));
  return v;
}

export function cassoSignature(secret: string, timestamp: string, data: unknown) {
  return createHmac('sha512', secret).update(`${timestamp}.${JSON.stringify(sortDeep(data))}`).digest('hex');
}

export function verifyCasso(header: string | undefined, body: Record<string, unknown>, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=') as [string, string]));
  if (!parts.t || !parts.v1) return false;
  return safeEq(cassoSignature(secret, parts.t, body.data), parts.v1);
}

export function parseCasso(b: Record<string, unknown>): BankTxn {
  const d = (typeof b.data === 'string' ? JSON.parse(b.data) : b.data) as Record<string, unknown> | undefined;
  if (!d || d.id === undefined || d.amount === undefined) throw new RangeError('Thiếu data.id hoặc data.amount');
  const amount = int(d.amount);
  return {
    provider: 'CASSO',
    providerTxnId: String(d.id),
    direction: amount < 0n ? 'out' : 'in',
    amount: amount < 0n ? -amount : amount,
    content: typeof d.description === 'string' ? d.description : '',
    accountNumber: typeof d.virtualAccountNumber === 'string' && d.virtualAccountNumber ? d.virtualAccountNumber : typeof d.accountNumber === 'string' ? d.accountNumber : undefined,
    bankReference: typeof d.reference === 'string' ? d.reference : undefined,
    occurredAt: vnTime(d.transactionDateTime),
    raw: b,
  };
}
