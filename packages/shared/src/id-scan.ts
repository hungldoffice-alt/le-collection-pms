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
  const [sur, given = ''] = s.split('<<');
  return [given.replace(/<+/g, ' ').trim(), sur.replace(/<+/g, ' ').trim()].filter(Boolean).join(' ').replace(/\s+/g, ' ');
};
const sexOf = (c: string) => (c === 'M' ? 'MALE' : c === 'F' ? 'FEMALE' : undefined);

/** Sửa lỗi OCR thường gặp trên phần chữ số của MRZ */
const digits = (s: string) => s.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');

/** Tìm các dòng MRZ trong văn bản (từ máy đọc hộ chiếu, OCR hoặc dán tay) */
export function findMrzLines(text: string): string[] | null {
  const lines = text
    .toUpperCase()
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, '').replace(/[«‹]/g, '<'))
    .filter((l) => /^[A-Z0-9<]{28,46}$/.test(l) && l.includes('<'));
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i].length >= 43 && lines[i].length <= 45 && lines[i + 1].length >= 43 && lines[i + 1].length <= 45 && /^[PV]/.test(lines[i])) return [lines[i].padEnd(44, '<').slice(0, 44), lines[i + 1].padEnd(44, '<').slice(0, 44)];
  }
  for (let i = 0; i + 2 < lines.length; i++) {
    if ([0, 1, 2].every((k) => lines[i + k].length >= 29 && lines[i + k].length <= 31) && /^[ACI]/.test(lines[i])) return [0, 1, 2].map((k) => lines[i + k].padEnd(30, '<').slice(0, 30));
  }
  return null;
}

export function parseMrz(text: string, now = new Date()): ScannedId | null {
  const m = findMrzLines(text);
  if (!m) return null;
  const warnings: string[] = [];
  const check = (field: string, cd: string, label: string) => {
    if (mrzCheck(field) !== cd) warnings.push(`Số kiểm tra ${label} không khớp, đối chiếu lại với giấy tờ`);
  };
  let r: ScannedId;
  if (m.length === 2) {
    const [l1, l2] = m;
    const num = l2.slice(0, 9);
    const dob = digits(l2.slice(13, 19));
    const exp = digits(l2.slice(21, 27));
    check(num, digits(l2[9]), 'số hộ chiếu');
    check(dob, digits(l2[19]), 'ngày sinh');
    check(exp, digits(l2[27]), 'ngày hết hạn');
    r = { source: 'MRZ', idType: l1[0] === 'P' ? 'PASSPORT' : 'OTHER', idNumber: num.replace(/</g, ''), fullName: nameOf(l1.slice(5)), dateOfBirth: yymmdd(dob, 'birth', now), gender: sexOf(l2[20]), nationality: iso3to2(l2.slice(10, 13)) || iso3to2(l1.slice(2, 5)), expiry: yymmdd(exp, 'expiry', now), warnings };
  } else {
    const [l1, l2, l3] = m;
    const num = l1.slice(5, 14);
    const dob = digits(l2.slice(0, 6));
    const exp = digits(l2.slice(8, 14));
    check(num, digits(l1[14]), 'số giấy tờ');
    check(dob, digits(l2[6]), 'ngày sinh');
    check(exp, digits(l2[14]), 'ngày hết hạn');
    r = { source: 'MRZ', idType: 'OTHER', idNumber: num.replace(/</g, ''), fullName: nameOf(l3), dateOfBirth: yymmdd(dob, 'birth', now), gender: sexOf(l2[7]), nationality: iso3to2(l2.slice(15, 18)) || iso3to2(l1.slice(2, 5)), expiry: yymmdd(exp, 'expiry', now), warnings };
  }
  if (!r.nationality) warnings.push('Không nhận ra mã quốc gia, nhập tay quốc tịch');
  if (r.expiry && r.expiry < now.toISOString().slice(0, 10)) warnings.push(`Giấy tờ đã hết hạn ngày ${r.expiry.split('-').reverse().join('/')}`);
  return r;
}

/** Đọc bất kỳ: mã QR CCCD hoặc MRZ */
export const parseIdText = (text: string, now = new Date()) => parseCccdQr(text) ?? parseMrz(text, now);
