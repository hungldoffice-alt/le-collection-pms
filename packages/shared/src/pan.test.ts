import { describe, expect, it } from 'vitest';
import { containsPan, findPans, isNonCardField, isPan, luhn, redactCardData, redactDeep, redactPan, splitRecordIds } from './pan';

describe('PCI: che số thẻ', () => {
  it('Luhn và đầu số thẻ', () => {
    expect(luhn('4111111111111111')).toBe(true);
    expect(isPan('4111111111111111')).toBe(true); // Visa thử
    expect(isPan('5555555555554444')).toBe(true); // Mastercard thử
    expect(isPan('378282246310005')).toBe(true); // Amex thử
    expect(isPan('3530111333300000')).toBe(true); // JCB thử
    expect(isPan('4111111111111112')).toBe(false); // sai Luhn
    expect(isPan('1234567890123452')).toBe(false); // không phải đầu số thẻ
  });
  it('che trong văn bản, giữ số giao dịch thường', () => {
    expect(redactPan('Khách đọc số thẻ 4111 1111 1111 1111 hạn 12/28')).toBe('Khách đọc số thẻ •••• 1111 hạn 12/28');
    expect(redactPan('Mã GD FT24123456789012, TK 0011223344')).toBe('Mã GD FT24123456789012, TK 0011223344');
    expect(containsPan('5555-5555-5555-4444')).toBe(true);
    expect(containsPan('SĐT 0901234567')).toBe(false);
  });
  it('làm sạch đệ quy: bỏ CVV, che trường số thẻ, không đụng số tài khoản', () => {
    const r = redactDeep({ method: 'CARD', cardNumber: '4111-1111-1111-1111', cvv: '123', note: 'pan 4111111111111111', nested: [{ CVC2: '999', x: 'ok' }], bankAccountNo: '4111111111111111' });
    expect(r.value).toEqual({ method: 'CARD', cardNumber: '•••• 1111', note: 'pan •••• 1111', nested: [{ x: 'ok' }], bankAccountNo: '4111111111111111' });
    expect(r.changed).toBe(4);
  });

  it('số tài khoản ngân hàng, mã số thuế, số giấy tờ không bị dò dù tên trường viết kiểu nào', () => {
    // có thật trên bản cũ: 13 số đầu 4 (tài khoản Agribank, mã số thuế chi nhánh 43xxxxxxxx-00x) trùng dạng thẻ Visa 13 số, 1 trên 10 đúng Luhn
    expect(isPan('4107985880268')).toBe(true);
    expect(isPan('4334628324005')).toBe(true);
    const body = {
      bankAccount: '4107985880268',
      accountNo: '4107985880268',
      bankAccountNo: '4107985880268',
      supplier: { bank_account: '4107985880268', taxCode: '4334628324-005' },
      buyerTaxCode: '4334628324-005',
      buyer_tax_code: '4334628324-005',
      sellerIdNumber: '4107985880268',
      idNumberNorm: '4107985880268',
    };
    const r = redactDeep(body);
    expect(r.changed).toBe(0);
    expect(r.value).toEqual(body);
    for (const k of ['password', 'passwordHash', 'token', 'accessToken', 'signature', 'hash', 'prevHash', 'accountNumber', 'taxCode', 'idNumber', 'account_number', 'id_number_norm']) expect(isNonCardField(k)).toBe(true);
    // tên chỉ giống một phần thì vẫn dò như mọi ô văn bản khác
    for (const k of ['note', 'reference', 'paymentRef', 'accountName', 'bankAccountName', 'tokenNote', 'hashtag', 'discount', 'cardNumber']) expect(isNonCardField(k)).toBe(false);
    expect(redactDeep({ accountName: 'NGUYEN VAN A 4111 1111 1111 1111', reference: '4107985880268' }).value).toEqual({ accountName: 'NGUYEN VAN A •••• 1111', reference: '•••• 0268' });
  });
  it('số thẻ nằm sát hạn thẻ, mã bảo mật, số phòng, số điện thoại không còn bị bỏ sót', () => {
    // trước đây cả cụm "4111 1111 1111 1111 12" (18 số) bị coi là một số, không phải số thẻ, nên để nguyên
    expect(redactPan('Thẻ 4111 1111 1111 1111 12/27')).toBe('Thẻ •••• 1111 12/27');
    expect(redactPan('Thẻ 4111111111111111 12/27')).toBe('Thẻ •••• 1111 12/27');
    expect(redactPan('Thẻ 4111-1111-1111-1111-12/27')).toBe('Thẻ •••• 1111-12/27');
    expect(redactPan('Phòng 203 4111 1111 1111 1111')).toBe('Phòng 203 •••• 1111');
    expect(redactPan('Phòng 203 4111111111111111 hạn 12/27')).toBe('Phòng 203 •••• 1111 hạn 12/27');
    expect(redactPan('0901234567 4111 1111 1111 1111')).toBe('0901234567 •••• 1111');
    expect(redactPan('4111 1111 1111 1111 0901 234 567')).toBe('•••• 1111 0901 234 567');
    expect(redactPan('Amex 3782 822463 10005 05/28')).toBe('Amex •••• 0005 05/28');
    expect(redactPan('Napas 9704 0000 0000 0018 01/30')).toBe('Napas •••• 0018 01/30');
    expect(redactPan('Thẻ 19 số 6212 3456 7890 1234 569 12/27')).toBe('Thẻ 19 số •••• 4569 12/27');
    expect(redactPan('2 thẻ 4111 1111 1111 1111 5555 5555 5555 4444 12/27')).toBe('2 thẻ •••• 1111 •••• 4444 12/27');
    expect(findPans('Phòng 203 4111 1111 1111 1111 12/27')).toEqual([{ start: 10, end: 29, last4: '1111' }]);
    expect(containsPan('Khách đặt 2 đêm 12/27 4111 1111 1111 1111 12')).toBe(true);
    // dấu cách không ngắt dòng, dấu cách hẹp, gạch nối dài khi dán từ trang web hay tệp PDF: trông y như dấu cách / gạch thường
    expect(redactPan('Thẻ 4111\u00a01111\u00a01111\u00a01111')).toBe('Thẻ •••• 1111');
    expect(redactPan('Thẻ 4111\u202f1111\u202f1111\u202f1111 12/27')).toBe('Thẻ •••• 1111 12/27');
    expect(redactPan('Thẻ 5555–5555–5555–4444')).toBe('Thẻ •••• 4444');
    // các dấu ngăn lẫn lộn trong cùng một số thẻ (gõ nửa, dán nửa), và các cách chia nhóm khác với dấu ngăn đặc biệt
    expect(redactPan('Thẻ 4111\u00a01111 1111\u20131111 12/27')).toBe('Thẻ •••• 1111 12/27');
    expect(redactPan('Amex 3782\u00a0822463\u00a010005')).toBe('Amex •••• 0005');
    expect(redactPan('Thẻ 41111111\u00a011111111')).toBe('Thẻ •••• 1111');
    expect(redactPan('Phòng 414\u00a00382605749')).toBe('Phòng 414\u00a00382605749');
    // hai dấu ngăn liền nhau không nối hai nhóm (như cách cũ)
    expect(redactPan('4111  1111  1111  1111')).toBe('4111  1111  1111  1111');
  });
  it('không cắt giữa dãy số viết liền; nhóm số dưới 4 chữ số không bao giờ bị ghép thành số thẻ', () => {
    // 20 số viết liền có chứa 4111111111111111: số tham chiếu dài, không dò từng khúc
    expect(redactPan('Mã GD 99411111111111111199')).toBe('Mã GD 99411111111111111199');
    expect(redactPan('Mã GD FT24123456789012, TK 0011223344')).toBe('Mã GD FT24123456789012, TK 0011223344');
    // Có thật trên bản cũ (anh HungLD chọn "Thu hẹp, hết che nhầm" 26/12/2026): số phòng + số điện thoại, mã đặt phòng + số phòng,
    // hai số điện thoại ghép lại đủ 13 / 16 số, đúng đầu số thẻ và Luhn, nên bị che mất ("Phòng •••• 5749")
    expect(isPan('4140382605749')).toBe(true);
    expect(redactPan('Phòng 414 0382605749')).toBe('Phòng 414 0382605749');
    expect(isPan('4128585088508')).toBe(true);
    expect(redactPan('Booking 4128585088 508')).toBe('Booking 4128585088 508');
    expect(isPan('2323350360285725')).toBe(true);
    expect(redactPan('Gọi 0954 232 335 0360285725')).toBe('Gọi 0954 232 335 0360285725');
    expect(isPan('4567890912345676')).toBe(true);
    expect(redactPan('Gọi 0903 456 789 0912 345 676')).toBe('Gọi 0903 456 789 0912 345 676');
    expect(redactPan('2026-12-26 2026-12-27 2026-12-28')).toBe('2026-12-26 2026-12-27 2026-12-28');
    expect(redactPan('Phòng 101 102 103 104 105 201 202 203 204 205')).toBe('Phòng 101 102 103 104 105 201 202 203 204 205');
    // Đổi lại: số thẻ gõ tách thành nhóm lẻ dưới 4 số không còn bị che (thẻ thật viết liền hoặc theo nhóm từ 4 số)
    expect(redactPan('41 11 11 11 11 11 11 11')).toBe('41 11 11 11 11 11 11 11');
    expect(redactPan('4222 2222 2222 2')).toBe('4222 2222 2222 2'); // thẻ Visa 13 số (đã ngừng phát hành) viết theo nhóm; viết liền thì vẫn che
    expect(redactPan('4222222222222')).toBe('•••• 2222');
    // Nhóm nào cũng từ 4 số thì chia kiểu gì cũng che, dấu cách và gạch lẫn lộn cũng vậy, kể cả khi sát bên có nhóm ngắn
    expect(redactPan('41111111 11111111')).toBe('•••• 1111');
    expect(redactPan('411111 1111111111')).toBe('•••• 1111');
    expect(redactPan('4111 1111-1111 1111')).toBe('•••• 1111');
    expect(redactPan('203 4111 1111-1111 1111')).toBe('203 •••• 1111');
    expect(redactPan('203 41111111 11111111 12/27')).toBe('203 •••• 1111 12/27');
    // hai dạng in trên thẻ có nhóm cuối 3 số
    expect(redactPan('Amex 3782 8224 6310 005')).toBe('Amex •••• 0005');
    expect(redactPan('6212 3456 7890 1234 569')).toBe('•••• 4569');
    // dấu chấm không phải dấu ngăn của số thẻ
    expect(redactPan('1.500.000 4111.1111.1111.1111')).toBe('1.500.000 4111.1111.1111.1111');
  });
  it('mã bảo mật (CVV) viết trong văn bản bị xoá khi sắp ghi xuống CSDL; số bên cạnh không phải CVV thì giữ', () => {
    expect(redactCardData('Thẻ 4111 1111 1111 1111 12/27 123')).toBe('Thẻ •••• 1111 12/27 •••');
    expect(redactCardData('Thẻ 4111111111111111, hạn 12/2027, 123.')).toBe('Thẻ •••• 1111, hạn 12/2027, •••.');
    expect(redactCardData('Amex 3782 822463 10005 exp 05/28 1234')).toBe('Amex •••• 0005 exp 05/28 •••');
    expect(redactCardData('Visa 4111 1111 1111 1111 exp 12/27 cvv 123')).toBe('Visa •••• 1111 exp 12/27 cvv •••');
    expect(redactCardData('Khách đọc thẻ 4111 1111 1111 1111 CVV 123')).toBe('Khách đọc thẻ •••• 1111 CVV •••');
    expect(redactCardData('Khách nhắn sau: CVC2: 0421')).toBe('Khách nhắn sau: CVC2: •••');
    expect(redactCardData('Mã CVV là 123, CVV/CVC=456')).toBe('Mã CVV là •••, CVV/CVC=•••');
    // không có hạn thẻ ở giữa, hoặc sau đó còn chữ / số nối tiếp: không đoán là CVV
    expect(redactCardData('Thẻ 4111 1111 1111 1111 203')).toBe('Thẻ •••• 1111 203');
    expect(redactCardData('Thẻ 4111 1111 1111 1111 12/27 phòng 203')).toBe('Thẻ •••• 1111 12/27 phòng 203');
    expect(redactCardData('Thẻ 4111 1111 1111 1111 12/27 500k')).toBe('Thẻ •••• 1111 12/27 500k');
    expect(redactCardData('Thẻ 4111 1111 1111 1111 12/27 500.000')).toBe('Thẻ •••• 1111 12/27 500.000');
    expect(redactCardData('Thẻ 4111 1111 1111 1111 12/27 0901 234 567')).toBe('Thẻ •••• 1111 12/27 0901 234 567');
    expect(redactCardData('Hạn 12/27 123, chưa có số thẻ')).toBe('Hạn 12/27 123, chưa có số thẻ');
    // sau số thẻ là một ngày (ngày/tháng/năm), hoặc tháng/năm rồi một năm: không phải hạn thẻ + CVV
    expect(redactCardData('Thẻ 4111 1111 1111 1111 05/12/2026')).toBe('Thẻ •••• 1111 05/12/2026');
    expect(redactCardData('Thẻ 4111 1111 1111 1111 12/24/2026 123')).toBe('Thẻ •••• 1111 12/24/2026 123');
    expect(redactCardData('Thẻ 4111 1111 1111 1111 05/12 123')).toBe('Thẻ •••• 1111 05/12 123');
    expect(redactCardData('Thẻ 4111 1111 1111 1111 12/27 2026')).toBe('Thẻ •••• 1111 12/27 2026');
    expect(redactCardData('Thẻ 4111 1111 1111 1111 (12/27) - 123')).toBe('Thẻ •••• 1111 (12/27) - •••');
    expect(redactCardData('Mã đặt phòng CVV123456, discvv 123')).toBe('Mã đặt phòng CVV123456, discvv 123');
    // chuỗi rất dài toàn dấu cách / chữ số sau chữ CVV không làm bộ lọc chạy lâu (bộ lọc chạy trên mọi yêu cầu gửi lên)
    const t0 = Date.now();
    expect(redactCardData(`cvv${' '.repeat(200_000)}x`)).toHaveLength(200_004);
    expect(redactCardData(`x ${'1234 '.repeat(100_000)}`)).toHaveLength(500_002);
    expect(redactCardData(`${'4111 1111 1111 1111 '.repeat(20_000)}`)).toBe('•••• 1111 '.repeat(20_000));
    expect(Date.now() - t0).toBeLessThan(5_000);
    // redactPan (dùng khi gửi văn bản cho AI, nơi đã có bước che CVV riêng) chỉ che số thẻ
    expect(redactPan('Thẻ 4111 1111 1111 1111 12/27 123')).toBe('Thẻ •••• 1111 12/27 123');
    const r = redactDeep({ note: 'Thẻ 4111 1111 1111 1111 12/27 123', memo: 'cvv 999', guest: { fullName: 'Nguyễn Văn A', phone: '0901234567' }, amount: '500000' });
    expect(r.value).toEqual({ note: 'Thẻ •••• 1111 12/27 •••', memo: 'cvv •••', guest: { fullName: 'Nguyễn Văn A', phone: '0901234567' }, amount: '500000' });
    expect(r.changed).toBe(2);
  });
  it('50.000 câu ghi chú ngẫu nhiên (hạt giống cố định): số thẻ nào cũng bị che dù sát nó là gì; câu không có thẻ bị che nhầm ít hẳn đi, không thêm câu nào', () => {
    let seed = 20261227;
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
    const digits = (n: number) => Array.from({ length: n }, () => Math.floor(rnd() * 10)).join('');
    const withLuhn = (body: string) => body + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].find((c) => luhn(body + c));
    const pan16 = () => {
      const prefix = pick(['4', '51', '55', '2221', '2720', '3530', '62', '6011', '65', '9704']);
      return withLuhn(prefix + digits(15 - prefix.length));
    };
    const amex = () => withLuhn(pick(['34', '37']) + digits(12));
    const write = (pan: string) => {
      if (pan.length === 15) return pick([pan, `${pan.slice(0, 4)} ${pan.slice(4, 10)} ${pan.slice(10)}`, `${pan.slice(0, 4)}-${pan.slice(4, 10)}-${pan.slice(10)}`]);
      return (pan.match(/.{4}/g) ?? []).join(pick(['', ' ', '-', '\u00a0']));
    };
    // thứ đứng sát số thẻ, cách đúng một dấu cách: hạn thẻ, số phòng, số điện thoại, số tiền, ngày, chữ
    const near = () => pick([() => `${pick(['01', '06', '12'])}/${pick(['27', '2028'])}`, () => digits(3), () => `0${digits(9)}`, () => `0${digits(3)} ${digits(3)} ${digits(3)}`, () => `${digits(1)}.${digits(3)}.000`, () => `2026-12-${pick(['24', '26', '27'])}`, () => pick(['phòng', 'khách', 'hạn'])])();
    // câu thường gặp không có thẻ: điện thoại, phòng, ngày, tiền, số tham chiếu ngân hàng
    const plain = () => pick([() => `0${digits(9)}`, () => `09${digits(2)} ${digits(3)} ${digits(3)}`, () => `phòng ${digits(3)}`, () => `2026-12-${pick(['24', '26', '27'])}`, () => `${digits(2)}/${digits(2)}/2026`, () => `${digits(1)}.${digits(3)}.000 ₫`, () => `FT${digits(14)}`, () => pick(['khách', 'đoàn', 'trả sau', 'gọi lại'])])();
    // cách dò cũ (Phase 62): cả cụm 13–19 số, các nhóm cách nhau một dấu cách / gạch, bất kể mỗi nhóm mấy số
    const phase62 = (text: string) => text.replace(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, (m) => (isPan(m.replace(/[ -]/g, '')) ? `•••• ${m.replace(/[ -]/g, '').slice(-4)}` : m));
    const leaked = (out: string, pan: string) => out.replace(/\D/g, '').includes(pan) || !out.includes('••••');
    let missed = 0;
    let missedBefore = 0;
    let touched = 0;
    let touchedBefore = 0;
    let touchedOnlyNow = 0;
    for (let i = 0; i < 50_000; i++) {
      const pan = rnd() < 0.2 ? amex() : pan16();
      const text = `Ghi chú: ${[rnd() < 0.7 ? near() : '', write(pan), rnd() < 0.7 ? near() : ''].filter(Boolean).join(' ')}.`;
      if (leaked(redactPan(text), pan)) missed++;
      if (leaked(phase62(text), pan)) missedBefore++;
      const quiet = `Ghi chú: ${plain()}, ${plain()} ${plain()}; ${plain()}.`;
      if (redactCardData(quiet) !== quiet) touched++;
      if (phase62(quiet) !== quiet) touchedBefore++;
      else if (redactCardData(quiet) !== quiet) touchedOnlyNow++;
    }
    expect(missedBefore).toBeGreaterThan(10_000); // cách dò cũ bỏ sót hơn một phần năm số câu này
    expect(missed).toBe(0);
    // cách dò cũ che nhầm vài chục câu không có thẻ (số phòng + điện thoại, hai số điện thoại). Nay chỉ còn trường hợp hai nhóm đều từ 4 số
    // ghép lại trùng số thẻ (số tham chiếu 14 số + 4 số đầu của điện thoại / năm), vốn cũng bị che từ trước.
    expect(touchedBefore).toBeGreaterThan(50);
    expect(touched).toBeLessThan(10);
    expect(touchedOnlyNow).toBe(0);
  });

  // Mã ngẫu nhiên có thật từng bị che nhầm: dãy số vắt qua dấu gạch trùng đầu số Amex / Visa / Mastercard và đúng Luhn
  const RISKY_IDS = [
    '779a487b-6ed3-4933-8757-003292bdf0ef', // 3-4933-8757-003292: Amex 15 số
    'ffbbd828-788a-4016-9280-30669804b038', // 4016-9280-30669804: Visa 16 số
    '51a90d43-7904-4967-8695-80b305468f19', // 43-7904-4967-8695-80: Visa 16 số
    'f3780121-0972-4566-a9eb-9148a4b7633e', // 3780121-0972-4566: Amex 15 số, sau dãy số là dấu gạch
    'c1e26527-1720-4137-935c-4e58bbe9dc53', // 26527-1720-4137-935: Mastercard đầu 2
  ];
  it('mã bản ghi (UUID) không phải số thẻ, kể cả khi dãy số bên trong trùng đầu số và đúng Luhn', () => {
    for (const id of RISKY_IDS) {
      expect(redactPan(id)).toBe(id);
      expect(redactPan(id.toUpperCase())).toBe(id.toUpperCase());
      expect(containsPan(`Phiếu ${id}, phòng 203`)).toBe(false);
      expect(redactPan(`checkin-${id}`)).toBe(`checkin-${id}`); // khoá chống gửi trùng: tiền tố + mã
    }
    // tách quanh mã: vị trí chẵn là văn bản cần dò, vị trí lẻ là mã giữ nguyên (việc quét CSDL dùng chung)
    expect(splitRecordIds(`{"id":"${RISKY_IDS[0]}","note":"thẻ 4111 1111 1111 1111"}`)).toEqual(['{"id":"', RISKY_IDS[0], '","note":"thẻ 4111 1111 1111 1111"}']);
    expect(splitRecordIds(`${RISKY_IDS[0]}_${RISKY_IDS[1]}`)).toEqual(['', RISKY_IDS[0], '_', RISKY_IDS[1], '']);
    expect(splitRecordIds('Không có mã nào 4111-1111-1111-1111 trong câu này')).toEqual(['Không có mã nào 4111-1111-1111-1111 trong câu này']);
    const body = { templateId: RISKY_IDS[0], rooms: [{ roomId: RISKY_IDS[1] }], items: RISKY_IDS.map((id) => ({ id, photoId: RISKY_IDS[2], score: 90 })) };
    const r = redactDeep(body);
    expect(r.changed).toBe(0);
    expect(r.value).toEqual(body);
  });
  it('số thẻ đứng cạnh mã bản ghi vẫn bị che; chuỗi giống mã nhưng không phải UUID hợp lệ vẫn bị dò', () => {
    const id = RISKY_IDS[0];
    expect(redactPan(`Khách ${id} đọc thẻ 4111 1111 1111 1111`)).toBe(`Khách ${id} đọc thẻ •••• 1111`);
    expect(redactPan(`5555-5555-5555-4444 ${id} 378282246310005`)).toBe(`•••• 4444 ${id} •••• 0005`);
    expect(redactPan(`4111111111111111-${id}`)).toBe(`•••• 1111-${id}`);
    expect(redactDeep({ note: `Thẻ 4111 1111 1111 1111, phiếu ${id}`, cardNumber: id }).value).toEqual({ note: `Thẻ •••• 1111, phiếu ${id}`, cardNumber: '•••• 2920' });
    // ký tự đầu nhóm thứ tư phải là 8, 9, a, b; ở đây là 1 nên không phải UUID hợp lệ: vẫn che như cũ
    expect(redactPan('ffbbd828-788a-4016-1280-30669801b038')).toBe('ffbbd828-788a-•••• 9801b038');
    // dính liền chữ / số phía trước thì không coi là mã đứng riêng: vẫn dò như cũ
    expect(redactPan(`x${RISKY_IDS[1]}`)).toBe('xffbbd828-788a-•••• 9804b038');
  });
  it('200.000 mã ngẫu nhiên (hạt giống cố định): có mã chứa dãy giống số thẻ, không mã nào bị sửa', () => {
    let seed = 20261226;
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const hex = (n: number) => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join('');
    const uuid4 = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(rnd() * 4)]}${hex(3)}-${hex(12)}`;
    let risky = 0;
    const changed: string[] = [];
    for (let i = 0; i < 200_000; i++) {
      const id = uuid4();
      if ((id.match(/(?<!\d)\d(?:-?\d){12,18}(?!\d)/g) ?? []).some((m) => isPan(m.replace(/-/g, '')))) risky++;
      if (redactPan(id) !== id) changed.push(id);
    }
    expect(risky).toBeGreaterThan(10);
    expect(changed).toEqual([]);
  });
});
