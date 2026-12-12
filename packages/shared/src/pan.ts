/**
 * Phase 62 (PCI-DSS): không lưu số thẻ đầy đủ (PAN) và mã CVV ở bất kỳ đâu (CSDL, Redis, log).
 * Nhận diện PAN: 13–19 chữ số (cho phép dấu cách / gạch), đầu số của Visa, Mastercard, Amex, JCB, UnionPay, Discover,
 * Napas (9704), và đúng thuật toán Luhn. Thay bằng `•••• •••• •••• 1234` (giữ 4 số cuối như cổng thanh toán).
 */
export function luhn(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

const BRAND = /^(4\d{12}(\d{3}){0,2}|5[1-5]\d{14}|2(2[2-9]\d|[3-6]\d\d|7[01]\d|720)\d{12}|3[47]\d{13}|35(2[89]|[3-8]\d)\d{12,15}|62\d{14,17}|6011\d{12,15}|65\d{14,17}|9704\d{12,15})$/;

export function isPan(digits: string): boolean {
  return digits.length >= 13 && digits.length <= 19 && BRAND.test(digits) && luhn(digits);
}

const CANDIDATE = /(?<![\d])\d(?:[ -]?\d){12,18}(?![\d])/g;

/** Thay mọi số thẻ trong chuỗi bằng dạng che, giữ 4 số cuối */
export function redactPan(text: string): string {
  if (!text || !/\d{4}/.test(text.replace(/[ -]/g, ''))) return text;
  return text.replace(CANDIDATE, (m) => {
    const d = m.replace(/[ -]/g, '');
    return isPan(d) ? `•••• ${d.slice(-4)}` : m;
  });
}

export function containsPan(text: string): boolean {
  return redactPan(text) !== text;
}

/** Tên trường là mã bảo mật thẻ: bỏ hẳn, không lưu dạng nào */
export const CVV_KEYS = /^(cvv2?|cvc2?|cid|csc|security_?code|card_?(cvv|cvc|security_?code))$/i;
/** Tên trường là số thẻ: chỉ giữ 4 số cuối */
export const PAN_KEYS = /^(pan|card_?(number|no|num)|cc_?(number|num)|credit_?card(_?number)?)$/i;
/** Trường không bao giờ là số thẻ (số tài khoản ngân hàng, mã số thuế, số giấy tờ…): không đụng tới */
const SKIP_KEYS = /^(password|passwordHash|token|accessToken|signature|hash|prevHash|bankAccountNo|accountNumber|taxCode|idNumber)$/;

/**
 * Làm sạch đệ quy một giá trị JSON: xoá trường CVV, che trường số thẻ, che số thẻ lẫn trong văn bản.
 * Trả về số trường đã sửa để ghi nhật ký.
 */
export function redactDeep<T>(value: T): { value: T; changed: number } {
  let changed = 0;
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === 'string') {
      if (key && SKIP_KEYS.test(key)) return v;
      if (key && PAN_KEYS.test(key)) {
        const d = v.replace(/\D/g, '');
        if (d.length >= 12) {
          changed++;
          return `•••• ${d.slice(-4)}`;
        }
      }
      const r = redactPan(v);
      if (r !== v) changed++;
      return r;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null)) {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (CVV_KEYS.test(k)) {
          changed++;
          continue;
        }
        o[k] = walk(x, k);
      }
      return o;
    }
    return v;
  };
  return { value: walk(value) as T, changed };
}
