/**
 * Đọc giấy tờ tuỳ thân cho khai báo lưu trú, chạy hoàn toàn trên máy nhân viên (không gửi ảnh đi đâu):
 * - Mã QR trên CCCD / thẻ căn cước: "số định danh|số CMND cũ|họ tên|ngày sinh ddmmyyyy|giới tính|nơi thường trú|ngày cấp ddmmyyyy[|...]".
 * - Vùng MRZ (dòng chữ máy đọc) của hộ chiếu (TD3, 2 dòng x 44) và thẻ căn cước nước ngoài (TD1, 3 dòng x 30), theo ICAO 9303.
 */
export interface ScannedId {
  /** AI_OCR: AI đọc ảnh khi máy không đọc được mã QR / MRZ (bộ AI 13/12/2026) */
  source: 'CCCD_QR' | 'MRZ' | 'AI_OCR';
  idType: 'CCCD' | 'PASSPORT' | 'OTHER';
  idNumber: string;
  fullName: string;
  /** YYYY-MM-DD */
  dateOfBirth?: string;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  /** Mã 2 chữ (VN, US, KR…) */
  nationality: string;
  address?: string;
  /** Ngày hết hạn giấy tờ YYYY-MM-DD (chỉ để cảnh báo, không lưu) */
  expiry?: string;
  /** Khách nước ngoài: thị thực, ngày và cửa khẩu nhập cảnh (chỉ AI đọc được từ thị thực / dấu nhập cảnh) */
  visaType?: string;
  entryDate?: string;
  entryPort?: string;
  /** Ô cần đối chiếu lại với giấy tờ (AI đọc không chắc chắn hoặc còn trống), theo tên trường khai báo lưu trú */
  lowConfidence?: string[];
  /** Cảnh báo khi đọc (số kiểm tra sai, giấy tờ hết hạn…) */
  warnings: string[];
  /** MRZ: mọi số kiểm tra ICAO đều khớp (đọc bằng camera chỉ tự nhận khi true, sai thì đọc tiếp khung hình sau) */
  checksOk?: boolean;
}

const ISO3: Record<string, string> = Object.fromEntries('ABW:AW,AFG:AF,AGO:AO,AIA:AI,ALA:AX,ALB:AL,AND:AD,ARE:AE,ARG:AR,ARM:AM,ASM:AS,ATA:AQ,ATF:TF,ATG:AG,AUS:AU,AUT:AT,AZE:AZ,BDI:BI,BEL:BE,BEN:BJ,BES:BQ,BFA:BF,BGD:BD,BGR:BG,BHR:BH,BHS:BS,BIH:BA,BLM:BL,BLR:BY,BLZ:BZ,BMU:BM,BOL:BO,BRA:BR,BRB:BB,BRN:BN,BTN:BT,BVT:BV,BWA:BW,CAF:CF,CAN:CA,CCK:CC,CHE:CH,CHL:CL,CHN:CN,CIV:CI,CMR:CM,COD:CD,COG:CG,COK:CK,COL:CO,COM:KM,CPV:CV,CRI:CR,CUB:CU,CUW:CW,CXR:CX,CYM:KY,CYP:CY,CZE:CZ,D:DE,DEU:DE,DJI:DJ,DMA:DM,DNK:DK,DOM:DO,DZA:DZ,ECU:EC,EGY:EG,ERI:ER,ESH:EH,ESP:ES,EST:EE,ETH:ET,EUE:XX,FIN:FI,FJI:FJ,FLK:FK,FRA:FR,FRO:FO,FSM:FM,GAB:GA,GBD:GB,GBN:GB,GBO:GB,GBP:GB,GBR:GB,GBS:GB,GEO:GE,GGY:GG,GHA:GH,GIB:GI,GIN:GN,GLP:GP,GMB:GM,GNB:GW,GNQ:GQ,GRC:GR,GRD:GD,GRL:GL,GTM:GT,GUF:GF,GUM:GU,GUY:GY,HKG:HK,HMD:HM,HND:HN,HRV:HR,HTI:HT,HUN:HU,IDN:ID,IMN:IM,IND:IN,IOT:IO,IRL:IE,IRN:IR,IRQ:IQ,ISL:IS,ISR:IL,ITA:IT,JAM:JM,JEY:JE,JOR:JO,JPN:JP,KAZ:KZ,KEN:KE,KGZ:KG,KHM:KH,KIR:KI,KNA:KN,KOR:KR,KWT:KW,LAO:LA,LBN:LB,LBR:LR,LBY:LY,LCA:LC,LIE:LI,LKA:LK,LSO:LS,LTU:LT,LUX:LU,LVA:LV,MAC:MO,MAF:MF,MAR:MA,MCO:MC,MDA:MD,MDG:MG,MDV:MV,MEX:MX,MHL:MH,MKD:MK,MLI:ML,MLT:MT,MMR:MM,MNE:ME,MNG:MN,MNP:MP,MOZ:MZ,MRT:MR,MSR:MS,MTQ:MQ,MUS:MU,MWI:MW,MYS:MY,MYT:YT,NAM:NA,NCL:NC,NER:NE,NFK:NF,NGA:NG,NIC:NI,NIU:NU,NLD:NL,NOR:NO,NPL:NP,NRU:NR,NZL:NZ,OMN:OM,PAK:PK,PAN:PA,PCN:PN,PER:PE,PHL:PH,PLW:PW,PNG:PG,POL:PL,PRI:PR,PRK:KP,PRT:PT,PRY:PY,PSE:PS,PYF:PF,QAT:QA,REU:RE,RKS:XK,ROU:RO,RUS:RU,RWA:RW,SAU:SA,SDN:SD,SEN:SN,SGP:SG,SGS:GS,SHN:SH,SJM:SJ,SLB:SB,SLE:SL,SLV:SV,SMR:SM,SOM:SO,SPM:PM,SRB:RS,SSD:SS,STP:ST,SUR:SR,SVK:SK,SVN:SI,SWE:SE,SWZ:SZ,SXM:SX,SYC:SC,SYR:SY,TCA:TC,TCD:TD,TGO:TG,THA:TH,TJK:TJ,TKL:TK,TKM:TM,TLS:TL,TON:TO,TTO:TT,TUN:TN,TUR:TR,TUV:TV,TWN:TW,TZA:TZ,UGA:UG,UKR:UA,UMI:UM,UNA:XX,UNO:XX,URY:UY,USA:US,UZB:UZ,VAT:VA,VCT:VC,VEN:VE,VGB:VG,VIR:VI,VNM:VN,VUT:VU,WLF:WF,WSM:WS,XXA:XX,XXB:XX,XXC:XX,XXX:XX,YEM:YE,ZAF:ZA,ZMB:ZM,ZWE:ZW'.split(',').map((x) => x.split(':')));
/** Mã quốc gia 3 chữ trên MRZ -> mã 2 chữ dùng trong khai báo lưu trú */
export const iso3to2 = (c: string) => ISO3[c.replace(/</g, '')] ?? '';

/** ddmmyyyy -> YYYY-MM-DD; ngày không có thật (31/02, tháng 13…) hoặc ô trống thì bỏ qua */
const dmyIso = (s: string) => {
  if (!/^\d{8}$/.test(s)) return undefined;
  const iso = `${s.slice(4)}-${s.slice(2, 4)}-${s.slice(0, 2)}`;
  const d = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : undefined;
};

/** Tách mã QR CCCD; trả null nếu không đúng dạng */
export function parseCccdQr(raw: string): ScannedId | null {
  // Máy quét có thể chèn khoảng trắng / xuống dòng; ô trống (vd thẻ mới không có số CMND cũ) giữ nguyên vị trí
  const parts = raw.trim().replace(/[\r\n]+/g, '').split('|').map((x) => x.trim());
  if (parts.length < 6 || !/^\d{12}$/.test(parts[0]) || !parts[2]) return null;
  const [id, , name, dob, sex, addr] = parts;
  const g = sex.toLowerCase();
  const warnings: string[] = [];
  if (dob && !dmyIso(dob)) warnings.push('Ngày sinh trên mã QR không hợp lệ, hãy nhập tay');
  return {
    source: 'CCCD_QR',
    idType: 'CCCD',
    idNumber: id,
    fullName: name,
    dateOfBirth: dmyIso(dob),
    gender: g === 'nam' ? 'MALE' : g === 'nữ' || g === 'nu' ? 'FEMALE' : undefined,
    nationality: 'VN',
    address: addr || undefined,
    warnings,
  };
}

const W = [7, 3, 1];
const val = (ch: string) => (ch === '<' ? 0 : /\d/.test(ch) ? +ch : ch.charCodeAt(0) - 55);
/** Số kiểm tra ICAO 9303 */
export const mrzCheck = (s: string) => String([...s].reduce((a, ch, i) => a + val(ch) * W[i % 3], 0) % 10);

/** yymmdd -> YYYY-MM-DD; ngày sinh: năm lớn hơn năm nay thì thuộc thế kỷ trước; hết hạn luôn 20xx */
function yymmdd(s: string, kind: 'birth' | 'expiry', now = new Date()): string | undefined {
  if (!/^\d{6}$/.test(s)) return undefined;
  const yy = +s.slice(0, 2);
  const cur = now.getFullYear() % 100;
  const year = kind === 'expiry' ? 2000 + yy : yy > cur ? 1900 + yy : 2000 + yy;
  return `${year}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
}

const nameOf = (s: string) => {
  const [sur, g = ''] = s.split('<<');
  // dấu đệm "<" đọc nhầm thành K / L lẻ ngay sau tên ("VAN<THU<K<<…")
  const given = g.replace(/(<[KL])+$/, '');
  return [given.replace(/<+/g, ' ').trim(), sur.replace(/<+/g, ' ').trim()].filter(Boolean).join(' ').replace(/\s+/g, ' ');
};
const sexOf = (c: string) => (c === 'M' ? 'MALE' : c === 'F' ? 'FEMALE' : undefined);

/** Sửa lỗi OCR thường gặp trên phần chữ số của MRZ */
const digits = (s: string) => s.replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');
/** Phần chỉ có chữ (loại giấy tờ, mã nước): số đọc nhầm thành chữ */
const LETTER: Record<string, string> = { '0': 'O', '1': 'I', '2': 'Z', '5': 'S', '6': 'G', '8': 'B' };
const letters = (s: string) => s.replace(/[012568]/g, (c) => LETTER[c]);
/** Ký tự dễ nhầm khi đọc chữ bằng camera */
const AMBIG: Record<string, string[]> = { '0': ['O', 'D', 'Q'], O: ['0', 'D', 'Q'], D: ['0', 'O'], Q: ['0', 'O'], '1': ['I', 'L'], I: ['1', 'L'], L: ['1', 'I'], '2': ['Z'], Z: ['2'], '5': ['S'], S: ['5'], '6': ['G'], G: ['6'], '8': ['B'], B: ['8'] };
/**
 * Số giấy tờ có số kiểm tra sai: thử thay một ký tự dễ nhầm (L/1, O/0, B/8…) sao cho khớp số kiểm tra.
 * Chỉ nhận khi đúng một cách thay khớp (thử 2 ký tự đầu trước: số hộ chiếu hay bắt đầu bằng chữ).
 */
export function repairByCheck(field: string, cd: string): string {
  if (mrzCheck(field) === cd) return field;
  for (const span of [2, field.length]) {
    const ok = new Set<string>();
    for (let i = 0; i < span; i++) for (const alt of AMBIG[field[i]] ?? []) {
      const f = field.slice(0, i) + alt + field.slice(i + 1);
      if (mrzCheck(f) === cd) ok.add(f);
    }
    if (ok.size === 1) return [...ok][0];
    if (ok.size > 1) return field;
  }
  return field;
}

/**
 * Sửa dấu đệm "<" bị nhận nhầm thành K / L / « khi đọc chữ bằng camera: chuỗi đệm cuối dòng có lẫn K, và K đứng lẻ giữa các dấu đệm.
 * Máy đọc hộ chiếu, súng quét gửi đúng ký tự nên không bị ảnh hưởng.
 */
export function fixMrzFiller(line: string): string {
  const fill = (m: string) => '<'.repeat(m.length);
  return line
    .replace(/[«‹(\[{]/g, '<')
    .replace(/[KL]{3,}/g, fill)
    .replace(/(?<=<)[KL]{1,2}(?=<<)/g, fill)
    .replace(/(?<=<<)[KL]{1,2}(?=<)/g, fill)
    .replace(/<[<KL]+$/, fill);
}

/** Số số kiểm tra khớp trên dòng 2 hộ chiếu (TD3), để căn dòng khi đọc bằng camera bị thừa / thiếu ký tự đầu dòng */
const td3Score = (l2: string) => [[0, 9, 9], [13, 19, 19], [21, 27, 27]].filter(([a, b, c]) => mrzCheck(a === 0 ? l2.slice(a, b) : digits(l2.slice(a, b))) === digits(l2[c])).length;
const td1Score = (l1: string, l2: string) => (mrzCheck(l1.slice(5, 14)) === digits(l1[14]) ? 1 : 0) + [[0, 6, 6], [8, 14, 14]].filter(([a, b, c]) => mrzCheck(digits(l2.slice(a, b))) === digits(l2[c])).length;
const fit = (l: string, n: number) => l.padEnd(n, '<').slice(0, n);
/** Bỏ ký tự rác trước đầu dòng 1 (vd "1 P<UTO…"), sửa số đọc nhầm ở phần loại giấy tờ / mã nước */
function lineStart(l: string, re: RegExp): string | null {
  for (let k = 0; k <= 3 && k < l.length; k++) {
    const t = letters(l.slice(k, k + 5)) + l.slice(k + 5);
    if (re.test(t)) return t;
  }
  return null;
}

/** Tìm các dòng MRZ trong văn bản (từ máy đọc hộ chiếu, OCR hoặc dán tay) */
export function findMrzLines(text: string): string[] | null {
  const lines = text
    .toUpperCase()
    .split(/\r?\n/)
    .map((l) => fixMrzFiller(l.replace(/\s+/g, '')))
    .filter((l) => /^[A-Z0-9<]{20,60}$/.test(l) && l.includes('<'));
  // Hộ chiếu, thị thực (TD3): 2 dòng × 44. Dòng 1 đọc bằng camera hay mất / thừa dấu đệm cuối dòng: chỉ cần từ 30 ký tự
  for (let i = 0; i + 1 < lines.length; i++) {
    const l1 = lineStart(lines[i], /^[PV][A-Z<][A-Z<]{3}/);
    const raw2 = lines[i + 1];
    if (!l1 || l1.length < 30 || raw2.length < 40 || raw2.length > 48) continue;
    // căn dòng 2: thử bỏ 1–3 ký tự đầu hoặc bù 1 ký tự, chọn cách khớp nhiều số kiểm tra nhất
    let best = fit(raw2, 44);
    let score = td3Score(best);
    for (const c of [raw2.slice(1), raw2.slice(2), raw2.slice(3), '<' + raw2]) {
      const sc = td3Score(fit(c, 44));
      if (sc > score) [best, score] = [fit(c, 44), sc];
    }
    return [fit(l1, 44), best];
  }
  // Thẻ (TD1): 3 dòng × 30 (mặt sau CCCD gắn chip, thẻ cư trú nước ngoài)
  for (let i = 0; i + 2 < lines.length; i++) {
    const l1 = lineStart(lines[i], /^[ACI][A-Z<][A-Z<]{3}/);
    // dòng tên (dòng 3) hay thừa dấu đệm đọc nhầm ở cuối: nhận dài hơn rồi cắt 30
    if (!l1 || ![l1, lines[i + 1]].every((l) => l.length >= 26 && l.length <= 34) || lines[i + 2].length < 20 || lines[i + 2].length > 48) continue;
    let best = [fit(l1, 30), fit(lines[i + 1], 30)];
    let score = td1Score(best[0], best[1]);
    for (const c of [lines[i + 1].slice(1), '<' + lines[i + 1]]) {
      const sc = td1Score(best[0], fit(c, 30));
      if (sc > score) [best, score] = [[best[0], fit(c, 30)], sc];
    }
    return [best[0], best[1], fit(lines[i + 2], 30)];
  }
  return null;
}

export function parseMrz(text: string, now = new Date()): ScannedId | null {
  const m = findMrzLines(text);
  if (!m) return null;
  const warnings: string[] = [];
  let checksOk = true;
  const check = (field: string, cd: string, label: string) => {
    if (mrzCheck(field) === cd) return;
    checksOk = false;
    warnings.push(`Số kiểm tra ${label} không khớp, đối chiếu lại với giấy tờ`);
  };
  let r: ScannedId;
  if (m.length === 2) {
    const [l1, l2] = m;
    const num = repairByCheck(l2.slice(0, 9), digits(l2[9]));
    const dob = digits(l2.slice(13, 19));
    const exp = digits(l2.slice(21, 27));
    check(num, digits(l2[9]), 'số hộ chiếu');
    check(dob, digits(l2[19]), 'ngày sinh');
    check(exp, digits(l2[27]), 'ngày hết hạn');
    r = { source: 'MRZ', idType: l1[0] === 'P' ? 'PASSPORT' : 'OTHER', idNumber: num.replace(/</g, ''), fullName: nameOf(l1.slice(5)), dateOfBirth: yymmdd(dob, 'birth', now), gender: sexOf(l2[20]), nationality: iso3to2(letters(l2.slice(10, 13))) || iso3to2(l1.slice(2, 5)), expiry: yymmdd(exp, 'expiry', now), warnings };
  } else {
    const [l1, l2, l3] = m;
    const num = repairByCheck(l1.slice(5, 14), digits(l1[14]));
    const dob = digits(l2.slice(0, 6));
    const exp = digits(l2.slice(8, 14));
    check(num, digits(l1[14]), 'số giấy tờ');
    check(dob, digits(l2[6]), 'ngày sinh');
    check(exp, digits(l2[14]), 'ngày hết hạn');
    r = { source: 'MRZ', idType: 'OTHER', idNumber: num.replace(/</g, ''), fullName: nameOf(l3), dateOfBirth: yymmdd(dob, 'birth', now), gender: sexOf(l2[7]), nationality: iso3to2(letters(l2.slice(15, 18))) || iso3to2(l1.slice(2, 5)), expiry: yymmdd(exp, 'expiry', now), warnings };
    // Mặt sau CCCD gắn chip: "IDVNM" + 9 số cuối số định danh + số kiểm tra + số định danh đủ 12 số ở phần dữ liệu tuỳ chọn
    const vn12 = l1.startsWith('ID') && l1.slice(2, 5) === 'VNM' ? digits(l1.slice(15, 30)).match(/\d{12}/)?.[0] : undefined;
    if (vn12) {
      r.idType = 'CCCD';
      r.idNumber = vn12;
      r.nationality = 'VN';
      warnings.push('Họ tên đọc từ dòng chữ máy đọc không có dấu: sửa lại đúng như trên thẻ (hoặc quét mã QR mặt trước)');
    }
  }
  r.checksOk = checksOk;
  if (!r.nationality) warnings.push('Không nhận ra mã quốc gia, nhập tay quốc tịch');
  if (r.expiry && r.expiry < now.toISOString().slice(0, 10)) warnings.push(`Giấy tờ đã hết hạn ngày ${r.expiry.split('-').reverse().join('/')}`);
  return r;
}

// ---------------------------------------------------------------- khung ngắm camera và xử lý ảnh trước khi đọc (chạy trên máy)

/**
 * Khung ngắm theo kích thước thật: thẻ ID-1 (CCCD, thẻ căn cước, thẻ cư trú) 85,6 × 54 mm; trang thông tin hộ chiếu TD3 125 × 88 mm (ICAO 9303).
 * mrzBand: phần dưới khung (tỉ lệ chiều cao) chứa dòng chữ máy đọc, có chừa lề: 3 dòng TD1 mặt sau thẻ, 2 dòng TD3 hộ chiếu.
 */
export const ID_DOC_FRAMES = {
  CARD: { aspect: 85.6 / 54, mrzBand: 0.42, label: 'CCCD / thẻ' },
  PASSPORT: { aspect: 125 / 88, mrzBand: 0.32, label: 'Hộ chiếu' },
} as const;
export type IdDocFrame = keyof typeof ID_DOC_FRAMES;

/**
 * Khung ngắm vẽ trên video hiển thị kiểu object-cover (video bị cắt cho vừa khung) -> vùng tương ứng trên khung hình gốc của camera,
 * nới thêm `pad` (tỉ lệ) mỗi phía để giấy tờ đặt hơi lệch vẫn nằm trọn.
 */
export function coverCrop(video: { width: number; height: number }, box: { width: number; height: number }, guide: { x: number; y: number; width: number; height: number }, pad = 0.06) {
  const s = Math.max(box.width / video.width, box.height / video.height);
  const ox = (video.width * s - box.width) / 2;
  const oy = (video.height * s - box.height) / 2;
  const px = guide.width * pad;
  const py = guide.height * pad;
  const x0 = Math.max(0, (guide.x - px + ox) / s);
  const y0 = Math.max(0, (guide.y - py + oy) / s);
  const x1 = Math.min(video.width, (guide.x + guide.width + px + ox) / s);
  const y1 = Math.min(video.height, (guide.y + guide.height + py + oy) / s);
  return { x: Math.round(x0), y: Math.round(y0), width: Math.max(1, Math.round(x1 - x0)), height: Math.max(1, Math.round(y1 - y0)) };
}

/** Ảnh RGBA -> mức xám (luma BT.601) */
export function toGray(rgba: ArrayLike<number>, width: number, height: number): Uint8Array {
  const g = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return g;
}

/**
 * Nhị phân hoá Sauvola (ngưỡng theo trung bình và độ lệch chuẩn vùng lân cận, dùng ảnh tích phân): chữ MRZ rõ nét kể cả khi
 * trang bị loá một góc hay bóng tay, còn vùng đều màu (mặt bàn tối quanh giấy tờ) thành nền trắng chứ không thành mảng đen
 * làm bộ đọc chữ chia sai dòng. Trả ảnh 0 (mực) / 255 (nền).
 */
export function binarize(gray: Uint8Array, width: number, height: number, win = Math.max(15, Math.round(height / 8) | 1), k = 0.3): Uint8Array {
  const W = width + 1;
  const sum = new Float64Array(W * (height + 1));
  const sq = new Float64Array(W * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0, row2 = 0;
    for (let x = 0; x < width; x++) {
      const v = gray[y * width + x];
      row += v;
      row2 += v * v;
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row;
      sq[(y + 1) * W + x + 1] = sq[y * W + x + 1] + row2;
    }
  }
  const out = new Uint8Array(width * height);
  const r = win >> 1;
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(height, y + r + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(width, x + r + 1);
      const area = (x1 - x0) * (y1 - y0);
      const m = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / area;
      const q = (sq[y1 * W + x1] - sq[y0 * W + x1] - sq[y1 * W + x0] + sq[y0 * W + x0]) / area;
      const sd = Math.sqrt(Math.max(0, q - m * m));
      out[y * width + x] = gray[y * width + x] < m * (1 + k * (sd / 128 - 1)) ? 0 : 255;
    }
  }
  return out;
}

/**
 * Ước độ nghiêng dòng chữ (độ, dương = chữ chếch lên bên phải) trên ảnh đã nhị phân: thử từng góc, chọn góc mà hình chiếu
 * ngang của các điểm mực "nhọn" nhất (các dòng chữ trùng hàng). Xoay ngược lại trước khi đọc chữ: bộ đọc mất ký tự đầu dòng khi nghiêng.
 */
export function estimateSkew(bin: Uint8Array, width: number, height: number, maxDeg = 8, step = 0.25): number {
  const sx = Math.max(1, Math.floor(width / 600));
  const pts: number[] = [];
  for (let y = 0; y < height; y += sx) for (let x = 0; x < width; x += sx) if (bin[y * width + x] === 0) pts.push(x - width / 2, y);
  if (pts.length < 40) return 0;
  let best = -1, angle = 0;
  const hist = new Float64Array(height + 1);
  for (let a = -maxDeg; a <= maxDeg + 1e-9; a += step) {
    const t = Math.tan((a * Math.PI) / 180);
    hist.fill(0);
    for (let i = 0; i < pts.length; i += 2) {
      const r = Math.round(pts[i + 1] + pts[i] * t);
      if (r >= 0 && r <= height) hist[r]++;
    }
    let v = 0;
    for (let i = 0; i <= height; i++) v += hist[i] * hist[i];
    if (v > best + 1e-9) [best, angle] = [v, a];
  }
  return Math.round(angle * 100) / 100;
}

/** Chọn kết quả MRZ tốt hơn giữa nhiều lần đọc (nhiều khung hình): ưu tiên đủ số kiểm tra, rồi ít cảnh báo hơn */
export function betterScan(a: ScannedId | null, b: ScannedId | null): ScannedId | null {
  if (!a) return b;
  if (!b) return a;
  if (!!a.checksOk !== !!b.checksOk) return a.checksOk ? a : b;
  return b.warnings.length < a.warnings.length ? b : a;
}

/** Đọc bất kỳ: mã QR CCCD hoặc MRZ */
export const parseIdText = (text: string, now = new Date()) => parseCccdQr(text) ?? parseMrz(text, now);
