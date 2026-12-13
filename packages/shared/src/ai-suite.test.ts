import { describe, expect, it } from 'vitest';
import { aiConfig, checkCccdNumber, groupIdentityDocuments, isoDate, maskDocNo, normalizeIdentityDocument, OCR_JSON_SCHEMA, ocrPersonToScanned, parseOcrJson, scrubPii, toAlpha2, withinAiBudget } from './ai';
import { mrzCheck } from './id-scan';

const TODAY = '2026-12-13';
const conf = (v = 0.97) => ({ fullName: v, documentNumber: v, dateOfBirth: v, gender: v, nationality: v, permanentAddress: v, expiryDate: v, visaType: v, entryDate: v, entryPort: v });
const doc = (o: Record<string, unknown>) => ({ imageIndexes: [0], documentType: 'CCCD', fullName: '', documentNumber: '', nationality: '', dateOfBirth: '', gender: '', permanentAddress: '', expiryDate: '', issueDate: '', visaType: '', entryDate: '', entryPort: '', passportNumberOnVisa: '', mrz: '', confidence: conf(), warnings: [], ...o });

/** Dòng MRZ TD3 hợp lệ (số kiểm tra tính đúng) */
function td3(num: string, nat: string, dob: string, sex: string, exp: string, name: string) {
  const n = num.padEnd(9, '<');
  const l1 = `P<${nat}${name}`.padEnd(44, '<').slice(0, 44);
  const body = `${n}${mrzCheck(n)}${nat}${dob}${mrzCheck(dob)}${sex}${exp}${mrzCheck(exp)}`;
  const l2 = (body + '<'.repeat(14) + mrzCheck('<'.repeat(14))).padEnd(43, '<').slice(0, 43);
  return `${l1}\n${l2}${mrzCheck(l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 43))}`;
}

describe('Cấu hình cổng AI', () => {
  it('chưa có AI_PROVIDER: tắt, nêu lý do, không lỗi', () => {
    const c = aiConfig({});
    expect(c.provider).toBeNull();
    expect(c.problem).toMatch(/Chưa cấu hình AI/);
  });
  it('anthropic: mô hình mặc định Haiku 5.5 (nhanh) và Opus 5.5 (suy luận); thiếu khoá thì chưa dùng được', () => {
    expect(aiConfig({ AI_PROVIDER: 'anthropic' }).problem).toMatch(/AI_API_KEY/);
    const c = aiConfig({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'k' });
    expect(c.problem).toBeNull();
    expect(c.models).toEqual({ fast: 'claude-haiku-5-5', reasoning: 'claude-opus-5-5' });
    expect(c.defaultDailyTokenCap).toBe(500_000);
  });
  it('gemini, openai_compatible: phải tự đặt tên mô hình; openai_compatible cần AI_BASE_URL, không bắt khoá', () => {
    expect(aiConfig({ AI_PROVIDER: 'gemini', AI_API_KEY: 'k' }).problem).toMatch(/mô hình/);
    expect(aiConfig({ AI_PROVIDER: 'gemini', AI_API_KEY: 'k', AI_FAST_MODEL: 'g-fast' }).models).toEqual({ fast: 'g-fast', reasoning: 'g-fast' });
    expect(aiConfig({ AI_PROVIDER: 'openai_compatible', AI_FAST_MODEL: 'm' }).problem).toMatch(/AI_BASE_URL/);
    expect(aiConfig({ AI_PROVIDER: 'openai_compatible', AI_FAST_MODEL: 'm', AI_BASE_URL: 'http://llm:8000/v1/' }).baseUrl).toBe('http://llm:8000/v1');
  });
  it('AI_ENABLED=off là công tắc tắt khẩn cấp; giới hạn token 0 = chặn hẳn', () => {
    expect(aiConfig({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'k', AI_ENABLED: 'off' }).problem).toMatch(/tắt toàn hệ thống/);
    expect(withinAiBudget(10, 0)).toBe(false);
    expect(withinAiBudget(499_999, 500_000)).toBe(true);
    expect(withinAiBudget(500_000, 500_000)).toBe(false);
  });
});

describe('Che dữ liệu cá nhân trước khi gửi AI', () => {
  it('che số thẻ, CVV, CCCD, hộ chiếu, điện thoại, email; giữ số tiền có dấu chấm', () => {
    const r = scrubPii('Khách 079203001234, hộ chiếu C1234567, thẻ 4111 1111 1111 1111 cvv 123, gọi 0792 932 666 hoặc +82 10-1234-5678, mail a.b@gmail.com, cọc 1.250.000 ₫');
    expect(r.text).not.toMatch(/079203001234|C1234567|4111 1111|cvv 123|932 666|1234-5678|a\.b@/);
    expect(r.text).toContain('1.250.000 ₫');
    expect(r.text).toContain('•••@gmail.com');
    expect(r.text).toContain('•••666');
    expect(r.hits).toBeGreaterThanOrEqual(7);
  });
  it('số 9 chữ số chỉ che khi có chữ dẫn CMND / ID (không che số tiền viết liền)', () => {
    expect(scrubPii('doanh thu 250000000 tháng 11').text).toContain('250000000');
    expect(scrubPii('CMND số 025123456').text).toBe('CMND [số giấy tờ]');
    expect(scrubPii('id của khách là ai').text).toBe('id của khách là ai');
  });
  it('che số giấy tờ trong nhật ký, giữ 4 số cuối', () => {
    expect(maskDocNo('079203001234')).toBe('••••••••1234');
    expect(maskDocNo('')).toBe('');
  });
});

describe('Chuẩn hoá kết quả AI đọc giấy tờ', () => {
  it('ngày, quốc tịch, giới tính', () => {
    expect(isoDate('01/02/1990')).toBe('1990-02-01');
    expect(isoDate('1990-2-31')).toBeUndefined();
    expect(toAlpha2('KOR')).toBe('KR');
    expect(toAlpha2('Việt Nam')).toBe('VN');
    expect(toAlpha2('')).toBe('');
  });
  it('số CCCD: mã tỉnh, giới tính + thế kỷ, năm sinh phải khớp', () => {
    expect(checkCccdNumber('079303001234', '2003-05-10', 'FEMALE')).toEqual([]);
    expect(checkCccdNumber('079090001234', '1990-05-10', 'MALE')).toEqual([]);
    expect(checkCccdNumber('079303001234', '2003-05-10', 'MALE')).toEqual(['documentNumber', 'gender']);
    expect(checkCccdNumber('079303001234', '1993-05-10', 'FEMALE')).toEqual(['documentNumber', 'dateOfBirth']);
    expect(checkCccdNumber('999203001234')).toEqual(['documentNumber']);
    expect(checkCccdNumber('07920300123')).toEqual(['documentNumber']);
  });
  it('CCCD đọc tốt: không ô nào phải xem lại; quốc tịch mặc định VN', () => {
    const d = normalizeIdentityDocument(doc({ fullName: 'NGUYỄN THỊ AN', documentNumber: '079 303 001 234', dateOfBirth: '10/05/2003', gender: 'Nữ', permanentAddress: 'Tổ 3, Khu phố Cửa Lấp, Đặc khu Phú Quốc, An Giang', expiryDate: '2028-05-10' }), TODAY)!;
    expect(d.documentNumber).toBe('079303001234');
    expect(d.nationality).toBe('VN');
    expect(d.gender).toBe('FEMALE');
    expect(d.lowConfidence).toEqual([]);
    expect(d.confidenceScore).toBeCloseTo(0.97);
  });
  it('ô độ tin cậy thấp, thiếu nơi thường trú, số CCCD lệch giới tính: đánh dấu xem lại', () => {
    const d = normalizeIdentityDocument(doc({ fullName: 'TRẦN VĂN B', documentNumber: '079303001234', dateOfBirth: '2003-05-10', gender: 'MALE', confidence: { ...conf(), fullName: 0.6 } }), TODAY)!;
    expect(d.lowConfidence).toEqual(expect.arrayContaining(['fullName', 'documentNumber', 'gender', 'permanentAddress']));
  });
  it('MRZ qua số kiểm tra thì lấy số, ngày sinh, hạn theo MRZ; giấy tờ hết hạn có cảnh báo', () => {
    const mrz = td3('M12345678', 'KOR', '900115', 'M', '250101', 'KIM<<MINJUN');
    const d = normalizeIdentityDocument(doc({ documentType: 'PASSPORT', fullName: 'KIM MINJUN', documentNumber: 'M1234567B', nationality: 'KOR', dateOfBirth: '1990-01-15', gender: 'MALE', mrz, confidence: { ...conf(), documentNumber: 0.5 } }), TODAY)!;
    expect(d.mrzVerified).toBe(true);
    expect(d.documentNumber).toBe('M12345678');
    expect(d.fieldConfidence.documentNumber).toBe(1);
    expect(d.expiryDate).toBe('2025-01-01');
    expect(d.warnings.join(' ')).toMatch(/hết hạn ngày 01\/01\/2025/);
    expect(d.warnings.join(' ')).toMatch(/khác với MRZ/);
    expect(d.lowConfidence).not.toContain('documentNumber');
  });
  it('MRZ sai số kiểm tra: cảnh báo, giữ số đọc trên trang', () => {
    const bad = td3('M12345678', 'KOR', '900115', 'M', '300101', 'KIM<<MINJUN').replace('M12345678', 'M12345679');
    const d = normalizeIdentityDocument(doc({ documentType: 'PASSPORT', fullName: 'KIM MINJUN', documentNumber: 'M12345678', nationality: 'KOR', dateOfBirth: '1990-01-15', gender: 'MALE', mrz: bad }), TODAY)!;
    expect(d.mrzVerified).toBe(false);
    expect(d.documentNumber).toBe('M12345678');
    expect(d.warnings.join(' ')).toMatch(/không qua số kiểm tra/);
  });
  it('ảnh ngoài phạm vi bị bỏ khỏi imageIndexes; dữ liệu rác trả null', () => {
    expect(normalizeIdentityDocument(doc({ imageIndexes: [0, 7, -1] }), TODAY, 2)!.imageIndexes).toEqual([0]);
    expect(normalizeIdentityDocument('x', TODAY)).toBeNull();
  });
  it('đọc JSON kèm chữ thừa hoặc khối ```json', () => {
    expect(parseOcrJson('```json\n{"documents":[{"a":1}]}\n```')).toEqual([{ a: 1 }]);
    expect(parseOcrJson('Kết quả: {"documents":[]} xong')).toEqual([]);
    expect(parseOcrJson('không phải json')).toBeNull();
  });
  it('schema gửi mô hình: mọi object đều additionalProperties false và đủ required (structured outputs)', () => {
    const walk = (s: Record<string, unknown>): void => {
      if (s.type === 'object') {
        expect(s.additionalProperties).toBe(false);
        expect(Object.keys(s.properties as object).sort()).toEqual([...(s.required as string[])].sort());
        Object.values(s.properties as Record<string, Record<string, unknown>>).forEach(walk);
      }
      if (s.type === 'array') walk(s.items as Record<string, unknown>);
    };
    walk(OCR_JSON_SCHEMA as unknown as Record<string, unknown>);
  });
});

describe('Gộp giấy tờ theo người, đổi sang trường khai báo lưu trú', () => {
  const pp = normalizeIdentityDocument(doc({ imageIndexes: [0], documentType: 'PASSPORT', fullName: 'KIM MINJUN', documentNumber: 'M12345678', nationality: 'KOR', dateOfBirth: '1990-01-15', gender: 'MALE', expiryDate: '2031-01-01' }), TODAY)!;
  const visa = normalizeIdentityDocument(doc({ imageIndexes: [1], documentType: 'VISA', documentNumber: 'EV998877', passportNumberOnVisa: 'M12345678', visaType: 'EV', entryDate: '2026-12-10', entryPort: 'Sân bay Phú Quốc', confidence: { ...conf(), entryPort: 0.7 } }), TODAY)!;
  const vnFront = normalizeIdentityDocument(doc({ imageIndexes: [2], fullName: 'NGUYỄN THỊ AN', documentNumber: '079303001234', dateOfBirth: '2003-05-10', gender: 'FEMALE', confidence: { ...conf(), permanentAddress: 0 } }), TODAY)!;
  const vnBack = normalizeIdentityDocument(doc({ imageIndexes: [3], documentNumber: '079303001234', permanentAddress: 'Tổ 3, Khu phố Cửa Lấp, Đặc khu Phú Quốc, Tỉnh An Giang', confidence: { ...conf(0), documentNumber: 0.9, permanentAddress: 0.95 } }), TODAY)!;
  const people = groupIdentityDocuments([pp, visa, vnFront, vnBack]);
  it('hộ chiếu + thị thực cùng số thành một người nước ngoài; hai mặt CCCD thành một người Việt Nam', () => {
    expect(people).toHaveLength(2);
    const [kim, an] = people;
    expect(kim.residence).toMatchObject({ fullName: 'KIM MINJUN', idType: 'PASSPORT', idNumber: 'M12345678', nationality: 'KR', visaType: 'EV', entryDate: '2026-12-10', entryPort: 'Sân bay Phú Quốc' });
    expect(kim.residence.address).toBeUndefined();
    expect(kim.lowConfidence).toContain('entryPort');
    expect(an.residence).toMatchObject({ fullName: 'NGUYỄN THỊ AN', idType: 'CCCD', idNumber: '079303001234', nationality: 'VN', address: 'Tổ 3, Khu phố Cửa Lấp, Đặc khu Phú Quốc, Tỉnh An Giang' });
    expect(an.missing).toEqual([]);
  });
  it('đổi sang ScannedId (nguồn AI_OCR) để điền các biểu mẫu sẵn có, kèm ô cần đối chiếu', () => {
    const s = ocrPersonToScanned(people[0]);
    expect(s).toMatchObject({ source: 'AI_OCR', idType: 'PASSPORT', idNumber: 'M12345678', visaType: 'EV', expiry: '2031-01-01' });
    expect(s.lowConfidence).toContain('entryPort');
  });
  it('thị thực không tìm được hộ chiếu: thành người riêng, số giấy tờ cần nhập', () => {
    const lone = groupIdentityDocuments([normalizeIdentityDocument(doc({ documentType: 'VISA', visaType: 'DL' }), TODAY)!]);
    expect(lone[0].missing).toContain('idNumber');
  });
});
