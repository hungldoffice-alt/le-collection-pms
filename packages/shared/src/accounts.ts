/**
 * Hệ thống tài khoản theo Thông tư 99/2025/TT-BTC (áp dụng từ 01/01/2026), các tài khoản một khách sạn thường dùng.
 * TT99 cho phép doanh nghiệp tự mở tài khoản chi tiết: 1111, 1121, 13881, 13882, 5111, 5113 là tài khoản chi tiết của công ty (custom).
 * kind: A tài sản, L nợ phải trả, E vốn chủ sở hữu, R doanh thu/thu nhập, X chi phí, Z xác định kết quả.
 */
export type AccountKind = 'A' | 'L' | 'E' | 'R' | 'X' | 'Z';
export interface AccountDef {
  code: string;
  name: string;
  kind: AccountKind;
  /** số dư bên Nợ (D) hay Có (C) */
  side: 'D' | 'C';
  custom?: boolean;
  /** vẫn hạch toán trực tiếp dù có tài khoản chi tiết */
  postable?: boolean;
}

const A = (code: string, name: string, side: 'D' | 'C' = 'D'): AccountDef => ({ code, name, kind: 'A', side });
const L = (code: string, name: string): AccountDef => ({ code, name, kind: 'L', side: 'C' });
const E = (code: string, name: string, side: 'D' | 'C' = 'C'): AccountDef => ({ code, name, kind: 'E', side });
const R = (code: string, name: string, side: 'D' | 'C' = 'C'): AccountDef => ({ code, name, kind: 'R', side });
const X = (code: string, name: string): AccountDef => ({ code, name, kind: 'X', side: 'D' });

export const CHART_TT99: AccountDef[] = [
  A('111', 'Tiền mặt'),
  { ...A('1111', 'Tiền mặt VND'), custom: true },
  { ...A('1112', 'Tiền mặt ngoại tệ'), custom: true },
  A('112', 'Tiền gửi không kỳ hạn'),
  { ...A('1121', 'Tiền gửi không kỳ hạn VND'), custom: true },
  { ...A('1122', 'Tiền gửi không kỳ hạn ngoại tệ'), custom: true },
  A('113', 'Tiền đang chuyển'),
  A('128', 'Đầu tư nắm giữ đến ngày đáo hạn'),
  A('1281', 'Tiền gửi có kỳ hạn'),
  A('131', 'Phải thu của khách hàng'),
  A('133', 'Thuế GTGT được khấu trừ'),
  A('1331', 'Thuế GTGT được khấu trừ của hàng hóa, dịch vụ'),
  A('1332', 'Thuế GTGT được khấu trừ của TSCĐ'),
  A('136', 'Phải thu nội bộ'),
  A('138', 'Phải thu khác'),
  A('1381', 'Tài sản thiếu chờ xử lý'),
  { ...A('1388', 'Phải thu khác'), postable: true }, // đòi bồi thường, chi hộ, bù trừ khác pháp nhân ghi thẳng 1388
  { ...A('13881', 'Phải thu tiền thẻ POS'), custom: true },
  { ...A('13882', 'Phải thu ví điện tử'), custom: true },
  A('141', 'Tạm ứng'),
  A('151', 'Hàng mua đang đi đường'),
  A('152', 'Nguyên liệu, vật liệu'),
  A('153', 'Công cụ, dụng cụ'),
  A('154', 'Chi phí sản xuất, kinh doanh dở dang'),
  A('156', 'Hàng hóa'),
  A('211', 'TSCĐ hữu hình'),
  A('213', 'TSCĐ vô hình'),
  A('214', 'Hao mòn TSCĐ', 'C'),
  A('2141', 'Hao mòn TSCĐ hữu hình', 'C'),
  A('2143', 'Hao mòn TSCĐ vô hình', 'C'),
  A('229', 'Dự phòng tổn thất tài sản', 'C'),
  A('2293', 'Dự phòng phải thu khó đòi', 'C'),
  A('2294', 'Dự phòng giảm giá hàng tồn kho', 'C'),
  A('241', 'Xây dựng cơ bản dở dang'),
  A('2413', 'Sửa chữa lớn TSCĐ'),
  A('242', 'Chi phí trả trước'),
  A('244', 'Cầm cố, thế chấp, ký quỹ, ký cược'),
  L('331', 'Phải trả cho người bán'),
  L('333', 'Thuế và các khoản phải nộp Nhà nước'),
  L('3331', 'Thuế giá trị gia tăng phải nộp'),
  L('33311', 'Thuế GTGT đầu ra'),
  L('3332', 'Thuế tiêu thụ đặc biệt'),
  L('3334', 'Thuế thu nhập doanh nghiệp'),
  L('3335', 'Thuế thu nhập cá nhân'),
  L('3337', 'Thuế nhà đất, tiền thuê đất'),
  L('3338', 'Thuế bảo vệ môi trường và các loại thuế khác'),
  L('3339', 'Phí, lệ phí và các khoản phải nộp khác'),
  L('334', 'Phải trả người lao động'),
  L('335', 'Chi phí phải trả'),
  L('336', 'Phải trả nội bộ'),
  L('338', 'Phải trả, phải nộp khác'),
  L('3382', 'Kinh phí công đoàn'),
  L('3383', 'Bảo hiểm xã hội'),
  L('3384', 'Bảo hiểm y tế'),
  L('3386', 'Bảo hiểm thất nghiệp'),
  L('3387', 'Doanh thu chưa thực hiện'),
  L('3388', 'Phải trả, phải nộp khác'),
  L('341', 'Vay và nợ thuê tài chính'),
  L('3411', 'Các khoản đi vay'),
  L('344', 'Nhận ký quỹ, ký cược'),
  L('353', 'Quỹ khen thưởng, phúc lợi'),
  E('411', 'Vốn đầu tư của chủ sở hữu'),
  E('4111', 'Vốn góp của chủ sở hữu'),
  E('421', 'Lợi nhuận sau thuế chưa phân phối'),
  E('4211', 'LNST chưa phân phối lũy kế đến cuối năm trước'),
  E('4212', 'LNST chưa phân phối năm nay'),
  R('511', 'Doanh thu bán hàng và cung cấp dịch vụ'),
  { ...R('5111', 'Doanh thu bán hàng hóa'), custom: true },
  { ...R('5113', 'Doanh thu cung cấp dịch vụ'), custom: true },
  R('515', 'Doanh thu hoạt động tài chính'),
  R('521', 'Các khoản giảm trừ doanh thu', 'D'),
  X('632', 'Giá vốn hàng bán'),
  X('635', 'Chi phí tài chính'),
  X('641', 'Chi phí bán hàng'),
  X('6411', 'Chi phí nhân viên bán hàng'),
  X('6417', 'Chi phí dịch vụ mua ngoài (bán hàng)'),
  X('6418', 'Chi phí bằng tiền khác (bán hàng)'),
  X('642', 'Chi phí quản lý doanh nghiệp'),
  X('6421', 'Chi phí nhân viên quản lý'),
  X('6422', 'Chi phí vật liệu quản lý'),
  X('6423', 'Chi phí đồ dùng văn phòng'),
  X('6424', 'Chi phí khấu hao TSCĐ'),
  X('6425', 'Thuế, phí và lệ phí'),
  X('6426', 'Chi phí dự phòng'),
  X('6427', 'Chi phí dịch vụ mua ngoài'),
  X('6428', 'Chi phí bằng tiền khác'),
  R('711', 'Thu nhập khác'),
  X('811', 'Chi phí khác'),
  X('821', 'Chi phí thuế thu nhập doanh nghiệp'),
  X('8211', 'Chi phí thuế TNDN hiện hành'),
  X('8212', 'Chi phí thuế TNDN hoãn lại'),
  { code: '911', name: 'Xác định kết quả kinh doanh', kind: 'Z', side: 'C' },
];

/** Tài khoản cha: tiền tố dài nhất có trong danh mục */
export function parentOf(code: string, codes: Set<string>): string | null {
  for (let n = code.length - 1; n >= 3; n--) if (codes.has(code.slice(0, n))) return code.slice(0, n);
  return null;
}
