import { describe, expect, it } from 'vitest';
import { containsPan, isPan, luhn, redactDeep, redactPan, splitRecordIds } from './pan';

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
