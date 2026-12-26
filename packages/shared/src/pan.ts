/**
 * Phase 62 (PCI-DSS): không lưu số thẻ đầy đủ (PAN) và mã CVV ở bất kỳ đâu (CSDL, Redis, log).
 * Nhận diện PAN: 13–19 chữ số viết liền hoặc theo nhóm như in trên thẻ (xem `scanText`), đầu số của Visa, Mastercard, Amex,
 * JCB, UnionPay, Discover, Napas (9704), và đúng thuật toán Luhn. Thay bằng `•••• 1234` (giữ 4 số cuối như cổng thanh toán).
 * Mã bảo mật (CVV / CVC) viết trong văn bản: thay bằng `•••`, không giữ số nào.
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

/**
 * Mã bản ghi (UUID phiên bản 1–8, đúng dạng mà API nhận ở `@IsUUID()`), đứng riêng, không dính liền chữ hay số khác.
 * Dãy số vắt qua các dấu gạch của một mã ngẫu nhiên có thể trùng đầu số thẻ và đúng Luhn (khoảng 1 trên 4.750 mã):
 * nếu che thì mã hỏng, yêu cầu bị từ chối "must be a UUID" và bản ghi đó không dùng được nữa. Mã bản ghi không bao giờ là số thẻ.
 */
const UUID = /(?<![0-9A-Za-z])[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?![0-9A-Za-z])/gi;

/**
 * Tách chuỗi quanh các mã bản ghi: trả về [văn bản, mã, văn bản, mã, …, văn bản] (vị trí chẵn là văn bản, vị trí lẻ là mã).
 * Chỉ phần văn bản mới cần dò số thẻ. Bộ lọc che số thẻ và việc quét CSDL dùng chung hàm này để hai nơi hiểu giống nhau.
 */
export function splitRecordIds(text: string): string[] {
  if (text.length < 36 || !text.includes('-')) return [text];
  const parts: string[] = [];
  let last = 0;
  for (const m of text.matchAll(UUID)) {
    const at = m.index ?? 0;
    parts.push(text.slice(last, at), m[0]);
    last = at + m[0].length;
  }
  parts.push(text.slice(last));
  return parts;
}

/**
 * Cách nhận diện số thẻ trong văn bản (26/12/2026, thay cách "cả cụm 13–19 số bất kể chia nhóm thế nào" của Phase 62):
 *
 * (1) Các nhóm số liền nhau, cách nhau đúng một dấu ngăn, MỖI NHÓM TỪ 4 CHỮ SỐ, cộng lại 13–19 số, đúng đầu số và Luhn.
 *     Gồm cả viết liền (một nhóm), 4-4-4-4, 4-6-5, 8-8, 6-10… Dấu ngăn là dấu cách, gạch, và các dấu trông y hệt khi dán từ
 *     trang web, tệp PDF (dấu cách không ngắt dòng, dấu cách hẹp, gạch nối dài), lẫn lộn trong cùng một số thẻ cũng nhận.
 *     Nhóm dưới 4 chữ số (số phòng, hạn thẻ, mã bảo mật, điện thoại viết 3-3) không bao giờ thuộc về số thẻ, nên:
 *     - số thẻ nằm sát chúng vẫn bị che: "4111 1111 1111 1111 12/27", "Phòng 203 4111 1111 1111 1111" (cách cũ gộp thành cụm
 *       17–19 số, không phải số thẻ, nên bỏ sót);
 *     - chúng không còn bị ghép thành số thẻ giả: "Phòng 414 0382605749" (13 số đầu 4, đúng Luhn) trước đây bị che 1 trên 10 lần.
 * (2) Hai dạng in trên thẻ có nhóm cuối 3 số: 4-4-4-4-3 (thẻ 19 số) và 4-4-4-3 (Amex viết theo nhóm bốn), cùng một dấu ngăn từ đầu đến cuối.
 *
 * Không bao giờ cắt giữa một dãy số viết liền (số tham chiếu ngân hàng dài không bị dò từng khúc). Đoạn nào thoả (1) hoặc (2) đều
 * bị che; các đoạn chồng nhau được gộp lại để không lộ phần đuôi.
 */
const SEP_CHARS = ' \\u00a0\\u2009\\u202f\\u2010-\\u2013-';
const SEP = `[${SEP_CHARS}]`;
/** Vùng có thể chứa số thẻ: từ 12 ký tự trở lên toàn chữ số và dấu ngăn. Chỉ dò trong các vùng này (ảnh base64, văn bản dài lướt qua rất nhanh). */
const RUNS = new RegExp(`\\d[\\d${SEP_CHARS}]{11,}`, 'g');
/** Cụm số: các nhóm chữ số nối nhau, giữa hai nhóm đúng một dấu ngăn (mỗi dấu ngăn dài đúng một ký tự) */
const CLUSTER = new RegExp(`\\d+(?:${SEP}\\d+)*`, 'g');
const SPLIT = new RegExp(SEP);
const shaped = (body: string): RegExp => new RegExp(`(?<!\\d)(?=(${body.replace('S', `(${SEP})`).replace(/S/g, '\\2')})(?!\\d))`, 'g');
const SHAPED = [shaped('\\d{4}S\\d{4}S\\d{4}S\\d{4}S\\d{3}'), shaped('\\d{4}S\\d{4}S\\d{4}S\\d{3}')];

/** Mã bảo mật có chữ CVV / CVC đứng trước: "cvv 123", "CVC2: 1234", "cvv là 123". Khoảng trắng có giới hạn để chuỗi dài không làm chậm máy chủ. */
const CVV_LABELLED = /(?<![0-9A-Za-z])(?:cvv2?|cvc2?)(?:[ \u00a0]{1,3}(?:là|la|số|so|code|is))?[ \u00a0]{0,3}[:=#]?[ \u00a0]{0,3}(\d{3,4})(?!\d)/gi;
/**
 * Mã bảo mật không ghi chữ, đứng ngay sau số thẻ và hạn thẻ: "4111 1111 1111 1111 12/27 123".
 * Phải có hạn thẻ ở giữa (tháng/năm, năm từ 2020 đến 2049 nên không lẫn với ngày/tháng) và 3–4 số đó đứng riêng:
 * "12/27 500k", "12/27 500.000", "12/27 0901 234 567", "05/12/2026" giữ nguyên; 4 số là một năm (2026) cũng giữ nguyên.
 */
const CVV_AFTER_PAN = /^[ \u00a0,;:|/()-]*(?:(?:exp(?:iry|ires?)?\.?|valid(?:\s+thru)?|hạn|han|hsd|hết\s+hạn|het\s+han)[ \u00a0:]*)?(?:0[1-9]|1[0-2])\s?[/-]\s?(?:20)?[2-4]\d(?![/.-]?\d)[ \u00a0,;:|()]+(?:-[ \u00a0]+)?(?!(?:19|20)\d\d(?!\d))(\d{3,4})(?![0-9A-Za-z\u00c0-\u1ef9]|[ .,/-]\d)/i;

interface CardHit {
  start: number;
  end: number;
  /** 4 số cuối của số thẻ; mã bảo mật thì không giữ số nào */
  last4?: string;
}

/** Tìm dữ liệu thẻ trong một đoạn văn bản không chứa mã bản ghi: các khoảng không chồng nhau, theo thứ tự xuất hiện */
function scanText(text: string, cvv: boolean): CardHit[] {
  const pans: [number, number][] = [];
  for (const run of text.matchAll(RUNS)) {
    const at = run.index ?? 0;
    // (1) các nhóm liền nhau, mỗi nhóm từ 4 chữ số: thử mọi đoạn bắt đầu ở từng nhóm (nhiều nhất 4 nhóm nữa là quá 19 số)
    for (const cluster of run[0].matchAll(CLUSTER)) {
      const groups: [number, string][] = [];
      let pos = at + (cluster.index ?? 0);
      for (const g of cluster[0].split(SPLIT)) {
        groups.push([pos, g]);
        pos += g.length + 1;
      }
      for (let i = 0; i < groups.length; i++) {
        let digits = '';
        for (let j = i; j < groups.length; j++) {
          const [start, g] = groups[j] as [number, string];
          if (g.length < 4 || digits.length + g.length > 19) break;
          digits += g;
          if (digits.length >= 13 && isPan(digits)) pans.push([(groups[i] as [number, string])[0], start + g.length]);
        }
      }
    }
    // (2) dạng in trên thẻ có nhóm cuối 3 số
    for (const re of SHAPED)
      for (const m of run[0].matchAll(re)) {
        const c = m[1] ?? '';
        if (isPan(c.replace(/\D/g, ''))) pans.push([at + (m.index ?? 0), at + (m.index ?? 0) + c.length]);
      }
  }
  const cvvs: [number, number][] = [];
  if (cvv) {
    if (/cv[vc]/i.test(text))
      for (const m of text.matchAll(CVV_LABELLED)) {
        const end = (m.index ?? 0) + m[0].length;
        cvvs.push([end - (m[1] ?? '').length, end]);
      }
    for (const [, end] of pans) {
      const m = CVV_AFTER_PAN.exec(text.slice(end, end + 48));
      if (m) cvvs.push([end + m[0].length - (m[1] ?? '').length, end + m[0].length]);
    }
  }
  // gộp các khoảng số thẻ chồng nhau: đoạn nào có thể là số thẻ đều bị che trọn
  pans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const hits: CardHit[] = [];
  for (const [s, e] of pans) {
    const last = hits[hits.length - 1];
    if (last && s < last.end) last.end = Math.max(last.end, e);
    else hits.push({ start: s, end: e, last4: '' });
  }
  for (const h of hits) h.last4 = text.slice(h.start, h.end).replace(/\D/g, '').slice(-4);
  for (const [s, e] of cvvs) if (!hits.some((h) => s < h.end && e > h.start)) hits.push({ start: s, end: e });
  return hits.sort((a, b) => a.start - b.start);
}

function findCardData(text: string, cvv: boolean): CardHit[] {
  if (!text) return [];
  const hits: CardHit[] = [];
  let at = 0;
  for (const [i, part] of splitRecordIds(text).entries()) {
    if (i % 2 === 0) for (const h of scanText(part, cvv)) hits.push({ ...h, start: h.start + at, end: h.end + at });
    at += part.length;
  }
  return hits;
}

const mask = (text: string, hits: CardHit[]): string => {
  let out = '';
  let at = 0;
  for (const h of hits) {
    out += text.slice(at, h.start) + (h.last4 === undefined ? '•••' : `•••• ${h.last4}`);
    at = h.end;
  }
  return out + text.slice(at);
};

/** Vị trí và 4 số cuối của mọi số thẻ trong chuỗi (mã bản ghi UUID được bỏ qua). Việc quét CSDL dùng chung để hiểu giống bộ lọc lúc ghi. */
export function findPans(text: string): { start: number; end: number; last4: string }[] {
  return findCardData(text, false).map((h) => ({ start: h.start, end: h.end, last4: h.last4 ?? '' }));
}

/** Thay mọi số thẻ trong chuỗi bằng dạng che, giữ 4 số cuối; mã bản ghi (UUID) giữ nguyên, chỉ dò phần văn bản còn lại */
export function redactPan(text: string): string {
  const hits = findCardData(text, false);
  return hits.length ? mask(text, hits) : text;
}

/** Như `redactPan`, và xoá cả mã bảo mật (CVV / CVC) viết trong văn bản. Dùng cho mọi dữ liệu sắp ghi xuống CSDL, nhật ký. */
export function redactCardData(text: string): string {
  const hits = findCardData(text, true);
  return hits.length ? mask(text, hits) : text;
}

export function containsPan(text: string): boolean {
  return findCardData(text, false).length > 0;
}

/** Tên trường là mã bảo mật thẻ: bỏ hẳn, không lưu dạng nào */
export const CVV_KEYS = /^(cvv2?|cvc2?|cid|csc|security_?code|card_?(cvv|cvc|security_?code))$/i;
/** Tên trường là số thẻ: chỉ giữ 4 số cuối */
export const PAN_KEYS = /^(pan|card_?(number|no|num)|cc_?(number|num)|credit_?card(_?number)?)$/i;
/**
 * Trường không bao giờ là số thẻ: không đụng tới. Mật khẩu, mã băm, chữ ký phải đúng tên; số tài khoản ngân hàng, mã số thuế,
 * số giấy tờ nhận theo đuôi tên, cả kiểu `buyerTaxCode` lẫn `buyer_tax_code`. Trước đây chỉ có bốn tên đúng nguyên văn nên
 * `bankAccount`, `accountNo`, `buyerTaxCode`… vẫn bị dò: số tài khoản 13 số đầu 4 hay mã số thuế chi nhánh đầu 4x bị che nhầm 1 trên 10.
 */
const SKIP_KEYS = /^(password|password_?hash|token|access_?token|signature|hash|prev_?hash)$|(^|[a-z_])(bank_?account(_?(no|number))?|account_?(no|number)|tax_?code|id_?number(_?norm)?)$/i;

/** Tên trường (hay tên cột CSDL) là số tài khoản, mã số thuế, số giấy tờ, mật khẩu, mã băm: bộ lọc lúc ghi và việc quét CSDL cùng bỏ qua */
export function isNonCardField(name: string): boolean {
  return SKIP_KEYS.test(name);
}

/**
 * Làm sạch đệ quy một giá trị JSON: xoá trường CVV, che trường số thẻ, che số thẻ và xoá mã bảo mật lẫn trong văn bản.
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
      const r = redactCardData(v);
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
