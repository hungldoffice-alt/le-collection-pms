import { describe, expect, it } from 'vitest';
import { betterScan, binarize, estimateSkew, repairByCheck, findMrzLines, coverCrop, fixMrzFiller, ID_DOC_FRAMES, mrzCheck, parseCccdQr, parseIdText, parseMrz, toGray } from './id-scan';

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

describe('quét bằng camera: sửa lỗi đọc chữ, mặt sau CCCD, khung ngắm', () => {
  it('dấu đệm bị đọc thành K, tên kết thúc bằng K vẫn giữ', () => {
    expect(fixMrzFiller('P<UTOERIKSSON<<ANNA<MARIAKKKK<K<<<<<<<<<<<<<')).toBe('P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<');
    expect(fixMrzFiller('P<KORKIM<<MINJUK<<<<<<<<<<<<<<<<<<<<<<<<<<<<')).toBe('P<KORKIM<<MINJUK<<<<<<<<<<<<<<<<<<<<<<<<<<<<');
    const r = parseMrz('P<UTOERIKSSON<<ANNA<MARIAKKK<<<<K<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10', NOW);
    expect(r).toMatchObject({ fullName: 'ANNA MARIA ERIKSSON', checksOk: true });
  });

  it('số kiểm tra sai thì checksOk = false, chọn lần đọc tốt hơn', () => {
    const good = parseMrz('P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10', NOW);
    const bad = parseMrz('P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C35UTO7408122F1204159ZE184226B<<<<<10', NOW);
    expect(bad?.checksOk).toBe(false);
    expect(betterScan(bad, good)).toBe(good);
    expect(betterScan(good, bad)).toBe(good);
    expect(betterScan(null, bad)).toBe(bad);
  });

  it('mặt sau CCCD gắn chip (TD1 IDVNM): lấy đủ 12 số định danh', () => {
    const doc = '090001234';
    const l1 = `IDVNM${doc}${mrzCheck(doc)}001090001234<<<`.padEnd(30, '<').slice(0, 30);
    const dob = '900101', exp = '300101';
    const l2 = `${dob}${mrzCheck(dob)}M${exp}${mrzCheck(exp)}VNM`.padEnd(29, '<') + '8';
    const r = parseMrz(`${l1}\n${l2}\nNGUYEN<<VAN<AN<<<<<<<<<<<<<<<<`, NOW);
    expect(r).toMatchObject({ idType: 'CCCD', idNumber: '001090001234', nationality: 'VN', fullName: 'VAN AN NGUYEN', dateOfBirth: '1990-01-01', gender: 'MALE' });
    expect(r?.warnings.some((w) => w.includes('không có dấu'))).toBe(true);
  });

  it('khung ngắm trên video object-cover -> vùng trên khung hình gốc', () => {
    // video 1920×1080 hiện trong ô 400×300: phóng 0,2778, cắt hai bên mỗi bên 66,7 px hiển thị
    const c = coverCrop({ width: 1920, height: 1080 }, { width: 400, height: 300 }, { x: 28, y: 52, width: 344, height: 217 }, 0);
    expect(c.x).toBe(341);
    expect(c.y).toBe(187);
    expect(c.width).toBe(1238);
    expect(c.height).toBe(781);
    // nới lề không vượt khung hình
    const p = coverCrop({ width: 640, height: 480 }, { width: 640, height: 480 }, { x: 0, y: 0, width: 640, height: 480 }, 0.1);
    expect(p).toEqual({ x: 0, y: 0, width: 640, height: 480 });
    expect(ID_DOC_FRAMES.CARD.aspect).toBeCloseTo(1.585, 2);
    expect(ID_DOC_FRAMES.PASSPORT.aspect).toBeCloseTo(1.42, 2);
  });

  it('nhị phân hoá Sauvola: giữ chữ vùng tối và vùng sáng, mặt bàn đều màu thành nền', () => {
    const w = 60, h = 20;
    const g = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const base = x < 30 ? 90 : 230; // nửa trái tối (bóng tay), nửa phải sáng (loá)
      const ink = y >= 8 && y <= 11 && x % 10 >= 4 && x % 10 <= 6;
      g[y * w + x] = ink ? base - 70 : base;
    }
    const b = binarize(g, w, h, 9);
    expect(b[9 * w + 5]).toBe(0); // chữ vùng tối
    expect(b[9 * w + 45]).toBe(0); // chữ vùng sáng
    expect(b[2 * w + 5]).toBe(255); // nền vùng tối
    expect(b[2 * w + 45]).toBe(255);
    const flat = binarize(new Uint8Array(400).fill(60), 20, 20, 9);
    expect(flat.every((v) => v === 255)).toBe(true); // mặt bàn tối đều màu không thành mảng đen
    expect(toGray([255, 255, 255, 255, 0, 0, 0, 255], 2, 1)).toEqual(new Uint8Array([255, 0]));
  });

  it('ước độ nghiêng dòng chữ', () => {
    const w = 400, h = 200;
    const mk = (deg: number) => {
      const b = new Uint8Array(w * h).fill(255);
      const t = Math.tan((deg * Math.PI) / 180);
      for (const base of [60, 100, 140]) for (let x = 20; x < 380; x++) if (x % 8 < 5) for (let d = 0; d < 6; d++) {
        const y = Math.round(base + d - (x - w / 2) * t);
        if (y >= 0 && y < h) b[y * w + x] = 0;
      }
      return b;
    };
    expect(estimateSkew(mk(0), w, h)).toBeCloseTo(0, 0);
    expect(estimateSkew(mk(3), w, h)).toBeCloseTo(3, 0);
    expect(estimateSkew(mk(-5), w, h)).toBeCloseTo(-5, 0);
  });

  it('đọc bằng camera: thừa ký tự đầu dòng, mất dấu đệm, số đọc nhầm chữ', () => {
    // dòng 1 có rác "1 " đầu dòng và mất dấu đệm cuối; dòng 2: số 0 trong số hộ chiếu đọc thành chữ O, UTO đọc thành UT0
    const r = parseMrz('LUCAL0AFRN2U1Z A\n1 P<UTOERIKSSON<<ANNA<MARIA<<<<LLLLLLLLLLL<LLL<LL\nL8989O2C36UT07408122F1204159ZE184226B<<<<<10', NOW);
    expect(r).toMatchObject({ idNumber: 'L898902C3', fullName: 'ANNA MARIA ERIKSSON', dateOfBirth: '1974-08-12', checksOk: true });
    expect(repairByCheck('L8989O2C3', '6')).toBe('L898902C3');
    expect(repairByCheck('L898902C3', '6')).toBe('L898902C3');
    // L và 1 cùng giá trị số kiểm tra (21 ≡ 1): không đoán, giữ nguyên để nhân viên đối chiếu
    expect(repairByCheck('1898902C3', '6')).toBe('1898902C3');
    // dòng 2 thừa 1 ký tự rác đầu dòng: căn lại theo số kiểm tra
    const m = findMrzLines('P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nIL898902C36UTO7408122F1204159ZE184226B<<<<<10');
    expect(m?.[1]).toBe('L898902C36UTO7408122F1204159ZE184226B<<<<<10');
    // mặt sau CCCD: I đầu dòng đọc thành 1, dấu đệm cuối tên lẫn K / L
    const t = parseMrz('1DVNM0900012343001090001234<<<\n9001011M3501014VNM<<<<<<<<<<<4\nNGUYEN<<VAN<THU<K<<<LK<LK<<L<<L<L<K<LLL', NOW);
    expect(t).toMatchObject({ idType: 'CCCD', idNumber: '001090001234', fullName: 'VAN THU NGUYEN', dateOfBirth: '1990-01-01' });
  });
});
