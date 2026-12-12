import { describe, expect, it } from 'vitest';
import { mrzCheck, parseCccdQr, parseIdText, parseMrz } from './id-scan';

const NOW = new Date('2026-12-12T00:00:00Z');

describe('đọc giấy tờ', () => {
  it('mã QR CCCD', () => {
    const r = parseCccdQr('079090001234|025123456|Nguyễn Văn An|15081990|Nam|12 Trần Hưng Đạo, Dương Đông, Phú Quốc, Kiên Giang|20042021');
    expect(r).toMatchObject({ idType: 'CCCD', idNumber: '079090001234', fullName: 'Nguyễn Văn An', dateOfBirth: '1990-08-15', gender: 'MALE', nationality: 'VN' });
    expect(r?.address).toContain('Phú Quốc');
    expect(parseCccdQr('xin chào')).toBeNull();
  });

  it('số kiểm tra ICAO', () => {
    expect(mrzCheck('L898902C3')).toBe('6');
    expect(mrzCheck('740812')).toBe('2');
  });

  it('MRZ hộ chiếu mẫu ICAO (TD3)', () => {
    const r = parseMrz('P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10', NOW);
    expect(r).toMatchObject({ idType: 'PASSPORT', idNumber: 'L898902C3', fullName: 'ANNA MARIA ERIKSSON', dateOfBirth: '1974-08-12', gender: 'FEMALE', expiry: '2012-04-15' });
    expect(r?.warnings.some((w) => w.includes('hết hạn'))).toBe(true);
  });

  it('MRZ hộ chiếu Hàn Quốc, có khoảng trắng do máy đọc', () => {
    const l1 = 'P<KORKIM<<MINJUN<<<<<<<<<<<<<<<<<<<<<<<<<<<<';
    const num = 'M12345678', dob = '950302', exp = '300101';
    const l2 = `${num}${mrzCheck(num)}KOR${dob}${mrzCheck(dob)}M${exp}${mrzCheck(exp)}<<<<<<<<<<<<<<0`;
    const r = parseIdText(` ${l1} \r\n ${l2}\n`, NOW);
    expect(r).toMatchObject({ nationality: 'KR', fullName: 'MINJUN KIM', gender: 'MALE', dateOfBirth: '1995-03-02', expiry: '2030-01-01', warnings: [] });
  });

  it('MRZ thẻ TD1 và báo sai số kiểm tra', () => {
    const r = parseMrz('I<UTOD231458907<<<<<<<<<<<<<<<\n7408122F1204159UTO<<<<<<<<<<<6\nERIKSSON<<ANNA<MARIA<<<<<<<<<<', NOW);
    expect(r).toMatchObject({ idNumber: 'D23145890', fullName: 'ANNA MARIA ERIKSSON', nationality: '' });
    const bad = parseMrz('P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C35UTO7408122F1204159ZE184226B<<<<<10', NOW);
    expect(bad?.warnings.some((w) => w.includes('số hộ chiếu'))).toBe(true);
  });
});

describe('CCCD QR: ô trống, khoảng trắng, ngày sai', () => {
  it('thẻ mới không có số CMND cũ, có xuống dòng cuối', () => {
    const r = parseCccdQr('012345678901||Nguyễn Văn A |01011990|Nam|Phú Quốc, An Giang|15082021\r\n');
    expect(r).toMatchObject({ idNumber: '012345678901', fullName: 'Nguyễn Văn A', dateOfBirth: '1990-01-01', gender: 'MALE', warnings: [] });
  });
  it('ngày sinh không có thật thì bỏ trống và cảnh báo', () => {
    const r = parseCccdQr('012345678901||Trần Thị B|31021990|Nữ||');
    expect(r?.dateOfBirth).toBeUndefined();
    expect(r?.warnings[0]).toContain('Ngày sinh');
    expect(r?.address).toBeUndefined();
  });
  it('thiếu họ tên thì không nhận', () => {
    expect(parseCccdQr('012345678901|||01011990|Nam|x')).toBeNull();
  });
});
