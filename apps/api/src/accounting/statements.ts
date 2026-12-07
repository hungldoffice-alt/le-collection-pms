/**
 * Mẫu báo cáo tài chính theo Thông tư 99/2025/TT-BTC (Phụ lục IV): B01-DN Báo cáo tình hình tài chính, B02-DN Báo cáo kết quả
 * hoạt động kinh doanh. Chỉ tiêu không có số liệu vẫn giữ nguyên mã số. Ánh xạ tài khoản → chỉ tiêu theo hướng dẫn lập
 * (số dư Nợ/Có của tài khoản chi tiết, công nợ 131/331 tách theo từng đối tượng). Kế toán trưởng cần đối chiếu trước khi nộp.
 */

export interface TemplateLine {
  code: string;
  name: string;
  /** Chỉ tiêu tổng: cộng (+) / trừ (-) các chỉ tiêu con */
  sum?: string[];
  level: number;
}

const L = (code: string, name: string, level = 2, sum?: string[]): TemplateLine => ({ code, name, level, sum });

export const B01: TemplateLine[] = [
  L('100', 'A. TÀI SẢN NGẮN HẠN', 0, ['110', '120', '130', '140', '150', '160']),
  L('110', 'I. Tiền và các khoản tương đương tiền', 1, ['111', '112']),
  L('111', '1. Tiền'),
  L('112', '2. Các khoản tương đương tiền'),
  L('120', 'II. Đầu tư tài chính ngắn hạn', 1, ['121', '122', '123', '124', '125', '126']),
  L('121', '1. Chứng khoán kinh doanh'),
  L('122', '2. Dự phòng giảm giá chứng khoán kinh doanh (*)'),
  L('123', '3. Đầu tư nắm giữ đến ngày đáo hạn ngắn hạn'),
  L('124', '4. Dự phòng đầu tư nắm giữ đến ngày đáo hạn ngắn hạn (*)'),
  L('125', '5. Đầu tư ngắn hạn khác'),
  L('126', '6. Dự phòng tổn thất các khoản đầu tư ngắn hạn khác (*)'),
  L('130', 'III. Các khoản phải thu ngắn hạn', 1, ['131', '132', '133', '134', '135', '136', '137']),
  L('131', '1. Phải thu ngắn hạn của khách hàng'),
  L('132', '2. Trả trước cho người bán ngắn hạn'),
  L('133', '3. Phải thu nội bộ ngắn hạn'),
  L('134', '4. Phải thu theo tiến độ hợp đồng xây dựng'),
  L('135', '5. Phải thu ngắn hạn khác'),
  L('136', '6. Dự phòng phải thu ngắn hạn khó đòi (*)'),
  L('137', '7. Tài sản thiếu chờ xử lý'),
  L('140', 'IV. Hàng tồn kho', 1, ['141', '142']),
  L('141', '1. Hàng tồn kho'),
  L('142', '2. Dự phòng giảm giá hàng tồn kho (*)'),
  L('150', 'V. Tài sản sinh học ngắn hạn', 1, ['151', '152', '153']),
  L('151', '1. Súc vật nuôi lấy sản phẩm một lần ngắn hạn'),
  L('152', '2. Cây trồng theo mùa vụ hoặc lấy sản phẩm một lần ngắn hạn'),
  L('153', '3. Dự phòng tổn thất tài sản sinh học ngắn hạn (*)'),
  L('160', 'VI. Tài sản ngắn hạn khác', 1, ['161', '162', '163', '164', '165']),
  L('161', '1. Chi phí chờ phân bổ ngắn hạn'),
  L('162', '2. Thuế GTGT được khấu trừ'),
  L('163', '3. Thuế và các khoản khác phải thu Nhà nước'),
  L('164', '4. Giao dịch mua bán lại trái phiếu Chính phủ'),
  L('165', '5. Tài sản ngắn hạn khác'),
  L('200', 'B. TÀI SẢN DÀI HẠN', 0, ['210', '220', '230', '240', '250', '260', '270']),
  L('210', 'I. Các khoản phải thu dài hạn', 1, ['211', '212', '213', '214', '215', '216']),
  L('211', '1. Phải thu dài hạn của khách hàng'),
  L('212', '2. Trả trước cho người bán dài hạn'),
  L('213', '3. Vốn kinh doanh ở đơn vị trực thuộc'),
  L('214', '4. Phải thu nội bộ dài hạn'),
  L('215', '5. Phải thu dài hạn khác'),
  L('216', '6. Dự phòng phải thu dài hạn khó đòi (*)'),
  L('220', 'II. Tài sản cố định', 1, ['221', '224', '227']),
  L('221', '1. Tài sản cố định hữu hình', 2, ['222', '223']),
  L('222', '- Nguyên giá', 3),
  L('223', '- Giá trị hao mòn lũy kế (*)', 3),
  L('224', '2. Tài sản cố định thuê tài chính', 2, ['225', '226']),
  L('225', '- Nguyên giá', 3),
  L('226', '- Giá trị hao mòn lũy kế (*)', 3),
  L('227', '3. Tài sản cố định vô hình', 2, ['228', '229']),
  L('228', '- Nguyên giá', 3),
  L('229', '- Giá trị hao mòn lũy kế (*)', 3),
  L('230', 'III. Tài sản sinh học dài hạn', 1, []),
  L('240', 'IV. Bất động sản đầu tư', 1, ['241', '242']),
  L('241', '- Nguyên giá', 3),
  L('242', '- Giá trị hao mòn lũy kế (*)', 3),
  L('250', 'V. Tài sản dở dang dài hạn', 1, ['251', '252']),
  L('251', '1. Chi phí sản xuất, kinh doanh dở dang dài hạn'),
  L('252', '2. Chi phí xây dựng cơ bản dở dang'),
  L('260', 'VI. Đầu tư tài chính dài hạn', 1, ['261', '262', '263', '264', '265', '266']),
  L('261', '1. Đầu tư vào công ty con'),
  L('262', '2. Đầu tư vào công ty liên doanh, liên kết'),
  L('263', '3. Đầu tư góp vốn vào đơn vị khác'),
  L('264', '4. Dự phòng đầu tư tài chính dài hạn (*)'),
  L('265', '5. Đầu tư nắm giữ đến ngày đáo hạn dài hạn'),
  L('266', '6. Dự phòng đầu tư nắm giữ đến ngày đáo hạn dài hạn (*)'),
  L('270', 'VII. Tài sản dài hạn khác', 1, ['271', '272', '273', '274']),
  L('271', '1. Chi phí chờ phân bổ dài hạn'),
  L('272', '2. Tài sản thuế thu nhập hoãn lại'),
  L('273', '3. Thiết bị, vật tư, phụ tùng thay thế dài hạn'),
  L('274', '4. Tài sản dài hạn khác'),
  L('280', 'TỔNG CỘNG TÀI SẢN (280 = 100 + 200)', 0, ['100', '200']),
  L('300', 'C. NỢ PHẢI TRẢ', 0, ['310', '330']),
  L('310', 'I. Nợ ngắn hạn', 1, ['311', '312', '313', '314', '315', '316', '317', '318', '319', '320', '321', '322', '323', '324', '325']),
  L('311', '1. Phải trả người bán ngắn hạn'),
  L('312', '2. Người mua trả tiền trước ngắn hạn'),
  L('313', '3. Phải trả cổ tức, lợi nhuận'),
  L('314', '4. Thuế và các khoản phải nộp Nhà nước'),
  L('315', '5. Phải trả người lao động'),
  L('316', '6. Chi phí phải trả ngắn hạn'),
  L('317', '7. Phải trả nội bộ ngắn hạn'),
  L('318', '8. Phải trả theo tiến độ hợp đồng xây dựng'),
  L('319', '9. Doanh thu chờ phân bổ ngắn hạn'),
  L('320', '10. Phải trả ngắn hạn khác'),
  L('321', '11. Vay và nợ thuê tài chính ngắn hạn'),
  L('322', '12. Dự phòng phải trả ngắn hạn'),
  L('323', '13. Quỹ khen thưởng, phúc lợi'),
  L('324', '14. Quỹ bình ổn giá'),
  L('325', '15. Giao dịch mua bán lại trái phiếu Chính phủ'),
  L('330', 'II. Nợ dài hạn', 1, ['331', '332', '333', '334', '335', '336', '337', '338', '339', '340', '341', '342', '343', '344']),
  L('331', '1. Phải trả người bán dài hạn'),
  L('332', '2. Người mua trả tiền trước dài hạn'),
  L('333', '3. Thuế và các khoản phải nộp Nhà nước dài hạn'),
  L('334', '4. Chi phí phải trả dài hạn'),
  L('335', '5. Phải trả nội bộ về vốn kinh doanh'),
  L('336', '6. Phải trả nội bộ dài hạn'),
  L('337', '7. Doanh thu chờ phân bổ dài hạn'),
  L('338', '8. Phải trả dài hạn khác'),
  L('339', '9. Vay và nợ thuê tài chính dài hạn'),
  L('340', '10. Trái phiếu chuyển đổi'),
  L('341', '11. Cổ phiếu ưu đãi'),
  L('342', '12. Thuế thu nhập hoãn lại phải trả'),
  L('343', '13. Dự phòng phải trả dài hạn'),
  L('344', '14. Quỹ phát triển khoa học và công nghệ'),
  L('400', 'D. VỐN CHỦ SỞ HỮU', 0, ['411', '412', '413', '414', '415', '416', '417', '418', '419', '420']),
  L('411', '1. Vốn góp của chủ sở hữu', 2, ['411a', '411b']),
  L('411a', '- Vốn góp có quyền biểu quyết', 3),
  L('411b', '- Cổ phiếu ưu đãi', 3),
  L('412', '2. Thặng dư vốn'),
  L('413', '3. Quyền chọn chuyển đổi trái phiếu'),
  L('414', '4. Vốn khác của chủ sở hữu'),
  L('415', '5. Cổ phiếu mua lại của chính mình (*)'),
  L('416', '6. Chênh lệch đánh giá lại tài sản'),
  L('417', '7. Chênh lệch tỷ giá hối đoái'),
  L('418', '8. Quỹ đầu tư phát triển'),
  L('419', '9. Quỹ khác thuộc vốn chủ sở hữu'),
  L('420', '10. Lợi nhuận sau thuế chưa phân phối', 2, ['420a', '420b']),
  L('420a', '- LNST chưa phân phối lũy kế đến cuối kỳ trước', 3),
  L('420b', '- LNST chưa phân phối kỳ này', 3),
  L('440', 'TỔNG CỘNG NGUỒN VỐN (440 = 300 + 400)', 0, ['300', '400']),
];

/**
 * Ánh xạ tài khoản chi tiết → chỉ tiêu B01. Tài khoản khớp tiền tố dài nhất.
 * asset: số dư Nợ (có thể âm với tài khoản điều chỉnh giảm như hao mòn, dự phòng) vào chỉ tiêu tài sản.
 * liab: số dư Có vào chỉ tiêu nguồn vốn (âm nếu dư Nợ, vd cổ phiếu mua lại).
 * split: dư Nợ vào chỉ tiêu tài sản, dư Có vào chỉ tiêu nguồn vốn (xét từng tài khoản chi tiết).
 * partner: như split nhưng xét từng đối tượng công nợ (131, 331).
 * Chưa tách ngắn hạn / dài hạn theo kỳ hạn: mọi công nợ, chi phí trả trước trình bày ngắn hạn.
 */
export type B01Rule = { prefix: string; asset?: string; liab?: string; split?: [string, string]; partner?: [string, string] };
export const B01_RULES: B01Rule[] = [
  { prefix: '111', asset: '111' }, { prefix: '112', asset: '111' }, { prefix: '113', asset: '111' },
  { prefix: '121', asset: '121' }, { prefix: '2291', asset: '122' },
  { prefix: '128', asset: '123' }, { prefix: '2292', asset: '124' },
  { prefix: '131', partner: ['131', '312'] }, { prefix: '331', partner: ['132', '311'] },
  { prefix: '136', asset: '133' }, { prefix: '1381', asset: '137' }, { prefix: '138', split: ['135', '320'] },
  { prefix: '141', asset: '135' }, { prefix: '244', asset: '135' }, { prefix: '2293', asset: '136' },
  { prefix: '15', asset: '141' }, { prefix: '2294', asset: '142' }, { prefix: '2295', asset: '153' },
  { prefix: '242', asset: '161' }, { prefix: '133', asset: '162' }, { prefix: '333', split: ['163', '314'] }, { prefix: '171', asset: '164' },
  { prefix: '211', asset: '222' }, { prefix: '2141', asset: '223' }, { prefix: '212', asset: '225' }, { prefix: '2142', asset: '226' },
  { prefix: '213', asset: '228' }, { prefix: '2143', asset: '229' }, { prefix: '217', asset: '241' }, { prefix: '2147', asset: '242' },
  { prefix: '241', asset: '252' }, { prefix: '221', asset: '261' }, { prefix: '222', asset: '262' }, { prefix: '228', asset: '263' },
  { prefix: '229', asset: '264' }, { prefix: '243', asset: '272' },
  { prefix: '332', liab: '313' }, { prefix: '334', split: ['135', '315'] }, { prefix: '335', liab: '316' }, { prefix: '336', liab: '317' },
  { prefix: '337', liab: '318' }, { prefix: '3387', liab: '319' }, { prefix: '338', split: ['135', '320'] }, { prefix: '344', liab: '320' },
  { prefix: '341', liab: '321' }, { prefix: '343', liab: '321' }, { prefix: '352', liab: '322' }, { prefix: '353', liab: '323' },
  { prefix: '357', liab: '324' }, { prefix: '347', liab: '342' }, { prefix: '356', liab: '344' }, { prefix: '361', liab: '335' },
  { prefix: '4111', liab: '411a' }, { prefix: '4112', liab: '411b' }, { prefix: '4113', liab: '413' }, { prefix: '4118', liab: '414' }, { prefix: '411', liab: '411a' },
  { prefix: '419', liab: '415' }, { prefix: '412', liab: '416' }, { prefix: '413', liab: '417' }, { prefix: '414', liab: '418' }, { prefix: '418', liab: '419' },
  { prefix: '4211', liab: '420a' }, { prefix: '4212', liab: '420b' }, { prefix: '421', liab: '420b' },
  // Lãi/lỗ chưa kết chuyển (kỳ chưa khoá sổ) thuộc LNST chưa phân phối kỳ này
  { prefix: '911', liab: '420b' }, { prefix: '5', liab: '420b' }, { prefix: '6', liab: '420b' }, { prefix: '7', liab: '420b' }, { prefix: '8', liab: '420b' },
];

export function ruleFor(code: string): B01Rule | undefined {
  let best: B01Rule | undefined;
  for (const r of B01_RULES) if (code.startsWith(r.prefix) && (!best || r.prefix.length > best.prefix.length)) best = r;
  return best;
}

/** Cộng dồn chỉ tiêu tổng theo mẫu. values: chỉ tiêu chi tiết đã tính. */
export function rollup(template: TemplateLine[], values: Map<string, bigint>) {
  const byCode = new Map(template.map((t) => [t.code, t]));
  const memo = new Map<string, bigint>();
  const calc = (code: string): bigint => {
    if (memo.has(code)) return memo.get(code)!;
    const t = byCode.get(code);
    const v = t?.sum ? t.sum.reduce((a, c) => a + calc(c), 0n) : values.get(code) ?? 0n;
    memo.set(code, v);
    return v;
  };
  return template.map((t) => ({ code: t.code, name: t.name, level: t.level, value: calc(t.code) }));
}

// ---------------------------------------------------------------- B02-DN

export const B02: { code: string; name: string; level: number }[] = [
  { code: '01', name: '1. Doanh thu bán hàng và cung cấp dịch vụ', level: 1 },
  { code: '02', name: '2. Các khoản giảm trừ doanh thu', level: 1 },
  { code: '10', name: '3. Doanh thu thuần về bán hàng và cung cấp dịch vụ (10 = 01 - 02)', level: 0 },
  { code: '11', name: '4. Giá vốn hàng bán', level: 1 },
  { code: '20', name: '5. Lợi nhuận gộp về bán hàng và cung cấp dịch vụ (20 = 10 - 11)', level: 0 },
  { code: '21', name: '6. Lãi/lỗ từ hoạt động bán, thanh lý bất động sản đầu tư', level: 1 },
  { code: '22', name: '7. Doanh thu hoạt động tài chính', level: 1 },
  { code: '23', name: '8. Chi phí tài chính', level: 1 },
  { code: '24', name: '- Trong đó: Chi phí đi vay', level: 2 },
  { code: '25', name: '9. Chi phí bán hàng', level: 1 },
  { code: '26', name: '10. Chi phí quản lý doanh nghiệp', level: 1 },
  { code: '30', name: '11. Lợi nhuận thuần từ hoạt động kinh doanh (30 = 20 + 21 + 22 - (23 + 25 + 26))', level: 0 },
  { code: '31', name: '12. Thu nhập khác', level: 1 },
  { code: '32', name: '13. Chi phí khác', level: 1 },
  { code: '40', name: '14. Lợi nhuận khác (40 = 31 - 32)', level: 0 },
  { code: '50', name: '15. Tổng lợi nhuận kế toán trước thuế (50 = 30 + 40)', level: 0 },
  { code: '51', name: '16. Chi phí thuế TNDN hiện hành', level: 1 },
  { code: '52', name: '17. Chi phí thuế TNDN hoãn lại', level: 1 },
  { code: '60', name: '18. Lợi nhuận sau thuế thu nhập doanh nghiệp (60 = 50 - 51 - 52)', level: 0 },
];

/** Phát sinh Nợ/Có trong kỳ theo tài khoản chi tiết (không gồm bút toán kết chuyển cuối kỳ). */
export type Movement = { code: string; debit: bigint; credit: bigint };

export function computeB02(mv: Movement[]) {
  const sum = (prefix: string, f: (m: Movement) => bigint) => mv.filter((m) => m.code.startsWith(prefix)).reduce((a, m) => a + f(m), 0n);
  const netCr = (p: string) => sum(p, (m) => m.credit - m.debit);
  const netDr = (p: string) => sum(p, (m) => m.debit - m.credit);
  const v: Record<string, bigint> = {};
  v['01'] = sum('511', (m) => m.credit);
  v['02'] = sum('511', (m) => m.debit) + netDr('521');
  v['10'] = v['01'] - v['02'];
  v['11'] = netDr('632');
  v['20'] = v['10'] - v['11'];
  v['21'] = 0n;
  v['22'] = netCr('515');
  v['23'] = netDr('635');
  v['24'] = netDr('6351'); // TK chi tiết chi phí lãi vay nếu kế toán mở
  v['25'] = netDr('641');
  v['26'] = netDr('642');
  v['30'] = v['20'] + v['21'] + v['22'] - (v['23'] + v['25'] + v['26']);
  v['31'] = netCr('711');
  v['32'] = netDr('811');
  v['40'] = v['31'] - v['32'];
  v['50'] = v['30'] + v['40'];
  v['51'] = netDr('8211');
  v['52'] = netDr('8212');
  v['60'] = v['50'] - v['51'] - v['52'];
  return v;
}
