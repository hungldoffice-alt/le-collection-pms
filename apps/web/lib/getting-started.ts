/**
 * Module "Bắt đầu" (15/12/2026): bài hướng dẫn theo vị trí, lấy từ giáo trình giai đoạn 5 (thử nghiệm và đào tạo).
 * Mỗi bài: mục tiêu, các bước làm, màn hình mở ra để làm thử. Trên bản demo đào tạo học viên làm thật trên dữ liệu mẫu;
 * trên bản thật chỉ đọc hướng dẫn. Đánh dấu "đã học" lưu trên trình duyệt của từng tài khoản.
 * Viết cho nhân viên: tiếng Việt dễ hiểu, không thuật ngữ kỹ thuật. Đổi màn hình thì sửa href ở đây cho khớp.
 */
import type { NoteRole } from './release-notes';

export interface Lesson {
  code: string;
  title: string;
  goal: string;
  steps: string[];
  /** Màn hình để làm thử */
  href?: string;
}
export interface Track {
  id: string;
  title: string;
  /** Vai trò thấy nhóm bài này (không ghi = mọi người) */
  roles?: NoteRole[];
  /** Tài khoản tập trên bản demo */
  demo?: string;
  lessons: Lesson[];
}

export const TRACKS: Track[] = [
  {
    id: 'chung',
    title: 'Bài chung cho mọi người',
    lessons: [
      { code: 'C1', title: 'Đăng nhập, đổi mật khẩu, khoá màn hình', goal: 'Tự vào và ra hệ thống an toàn.', steps: ['Đăng nhập bằng tài khoản được cấp.', 'Mở menu tài khoản (góc phải) > Của tôi > Bảo mật, đổi mật khẩu.', 'Rời máy thì khoá màn hình; quá 30 phút không dùng hệ thống tự khoá.'], href: '/me/security' },
      { code: 'C2', title: 'Chọn cơ sở và ngày kinh doanh', goal: 'Biết mình đang làm việc ở cơ sở nào, ngày nào.', steps: ['Nhìn ô cơ sở trên thanh đầu trang, đổi nếu cần.', 'Ngày bên cạnh là ngày kinh doanh: chỉ sang ngày mới sau kiểm toán đêm.'], href: '/' },
      { code: 'C3', title: 'Tìm nhanh và tạo mới', goal: 'Tìm khách, đặt phòng, phòng trong vài giây.', steps: ['Bấm ô tìm (hoặc Ctrl+K), gõ tên khách hoặc số phòng.', 'Nút "+ Mới" để tạo nhanh việc hay làm.'], href: '/' },
      { code: 'C4', title: 'Quyền của tôi', goal: 'Hiểu vì sao có màn hình mở được, có màn hình không.', steps: ['Menu tài khoản > Quyền của tôi.', 'Màn hình báo "Không mở được trang này" là tài khoản chưa được cấp quyền: nhờ quản lý.'], href: '/me/access' },
      { code: 'C5', title: 'Sổ giao ca và thông báo', goal: 'Không bỏ sót việc bàn giao.', steps: ['Đầu ca đọc sổ giao ca, đánh dấu đã đọc việc gấp.', 'Cuối ca ghi việc còn dở cho ca sau.', 'Chuông trên thanh đầu trang là thông báo gửi cho mình.'], href: '/shift-log' },
      { code: 'C6', title: 'Có gì mới', goal: 'Nắm thay đổi sau mỗi lần cập nhật.', steps: ['Sau cập nhật hệ thống tự hiện "Có gì mới" một lần.', 'Xem lại ở menu tài khoản > Có gì mới.'], href: '/whats-new' },
    ],
  },
  {
    id: 'le-tan',
    title: 'Lễ tân',
    roles: ['FRONT_OFFICE', 'MANAGER'],
    demo: 'demo.letan',
    lessons: [
      { code: 'L1', title: 'Đọc màn hình lễ tân', goal: 'Biết hôm nay ai đến, ai đi, ai đang ở.', steps: ['Mở Lễ tân: các tab Khách đến, Khách đi, Đang ở.', 'Số trên tab là đã xong trên tổng số, ví dụ Khách đến 1/6 là đã nhận 1 trong 6.'], href: '/front-desk' },
      { code: 'L2', title: 'Sơ đồ phòng', goal: 'Nhìn công suất và phòng trống theo ngày.', steps: ['Mở Sơ đồ phòng, kéo sang các ngày tới.', 'Ô màu là đặt phòng; bấm vào ô để xem chi tiết.'], href: '/tape-chart' },
      { code: 'L3', title: 'Tạo đặt phòng', goal: 'Nhận một đặt phòng qua điện thoại.', steps: ['Đặt phòng > Mới: chọn ngày đến, ngày đi, hạng phòng.', 'Nhập tên khách, số điện thoại, nguồn đặt, ghi chú ăn sáng.', 'Lưu và gửi xác nhận cho khách.'], href: '/reservations/new' },
      { code: 'L4', title: 'Nhận phòng', goal: 'Làm thủ tục cho khách đến hôm nay.', steps: ['Mở khách trong tab Khách đến.', 'Quét CCCD/hộ chiếu, kiểm tra thông tin.', 'Chỉ nhận vào phòng đã sạch; thu cọc nếu cần; bấm Nhận phòng.'], href: '/front-desk' },
      { code: 'L5', title: 'Ghi phí và thu tiền trên folio', goal: 'Ghi minibar, giặt ủi, thu tiền đúng hình thức.', steps: ['Mở đặt phòng > Folio.', 'Ghi phí: chọn bộ phận, số tiền, nội dung.', 'Thu tiền: tiền mặt, thẻ, chuyển khoản hoặc VietQR.'], href: '/reservations' },
      { code: 'L6', title: 'Đổi phòng, gia hạn, khách vãng lai', goal: 'Xử lý thay đổi trong lúc khách ở.', steps: ['Đổi phòng hoặc đổi ngày đi trên đặt phòng.', 'Khách vãng lai: + Mới > Khách vãng lai, nhận phòng ngay.'], href: '/front-desk' },
      { code: 'L7', title: 'Trả phòng', goal: 'Thu đủ, in folio, trả phòng.', steps: ['Mở khách trong cột Khách đi.', 'Thu số dư còn lại (thu thừa thì hoàn).', 'In folio, bấm Trả phòng: phòng chuyển sang bẩn cho buồng phòng.'], href: '/front-desk' },
      { code: 'L8', title: 'Huỷ, không đến', goal: 'Huỷ đặt phòng đúng chính sách.', steps: ['Huỷ: ghi lý do, thu phí huỷ nếu có.', 'Khách không đến: kiểm toán đêm tự đánh dấu.'], href: '/reservations' },
      { code: 'L9', title: 'Khai báo lưu trú', goal: 'Gửi danh sách khách cho công an đúng hạn.', steps: ['Mở Khai báo lưu trú, kiểm tra khách thiếu giấy tờ.', 'Xuất danh sách theo mẫu.'], href: '/residence' },
      { code: 'L10', title: 'Kiểm toán đêm', goal: 'Chốt ngày kinh doanh.', steps: ['Mở Kiểm toán đêm, xem các việc còn dở (khách đến chưa nhận, khách đi chưa trả).', 'Xử lý hết rồi bấm Chạy: hệ thống ghi tiền phòng, chốt sổ, sang ngày mới.'], href: '/night-audit' },
    ],
  },
  {
    id: 'buong-phong',
    title: 'Buồng phòng',
    roles: ['HOUSEKEEPING', 'MANAGER'],
    demo: 'demo.buongphong',
    lessons: [
      { code: 'B1', title: 'Danh sách phòng và trạng thái', goal: 'Biết phòng nào bẩn, sạch, đã kiểm.', steps: ['Mở Buồng phòng: lọc phòng bẩn, phòng khách sắp đến.', 'Ưu tiên phòng có khách đến hôm nay.'], href: '/hk' },
      { code: 'B2', title: 'Phân công dọn phòng', goal: 'Chia phòng cho nhân viên.', steps: ['Mở Phân công, chọn nhân viên, kéo phòng vào.', 'Hoặc bấm Tự phân công.'], href: '/hk/assign' },
      { code: 'B3', title: 'Dọn xong, báo sạch', goal: 'Cập nhật trạng thái để lễ tân nhận khách.', steps: ['Mở phòng, bấm Đã dọn.', 'Giám sát kiểm và bấm Đã kiểm.'], href: '/hk' },
      { code: 'B4', title: 'Ghi minibar', goal: 'Ghi đồ khách dùng vào folio.', steps: ['Mở Minibar, chọn phòng, nhập số lượng.', 'Hệ thống chặn ghi trùng trong ngày.'], href: '/hk/minibar' },
      { code: 'B5', title: 'Báo hỏng, ảnh và video phòng', goal: 'Báo kỹ thuật nhanh, có bằng chứng.', steps: ['Trên phòng bấm Báo lỗi, chụp ảnh hoặc quay video.', 'Kỹ thuật nhận việc và báo xong.'], href: '/hk' },
      { code: 'B6', title: 'Đồ vải', goal: 'Theo dõi đồ vải đi giặt và về.', steps: ['Mở Đồ vải, ghi số lượng gửi và nhận.'], href: '/hk/linen' },
    ],
  },
  {
    id: 'fnb',
    title: 'Nhà hàng, bar, K Coffee',
    roles: ['FNB', 'MANAGER'],
    demo: 'demo.nhahang',
    lessons: [
      { code: 'F1', title: 'Sơ đồ bàn và mở order', goal: 'Mở order cho bàn hoặc khách lẻ.', steps: ['Mở Nhà hàng, chọn điểm bán.', 'Bấm bàn trống để mở order, nhập số khách.'], href: '/fnb' },
      { code: 'F2', title: 'Gọi món và báo bếp', goal: 'Gửi món xuống bếp đúng lượt.', steps: ['Thêm món, ghi chú (không hành…).', 'Bấm Báo bếp: bếp thấy món trên màn hình bếp.'], href: '/fnb' },
      { code: 'F3', title: 'Tính tiền', goal: 'Thu tiền đúng hình thức hoặc ghi vào phòng.', steps: ['Khách lẻ: Tính tiền, chọn tiền mặt, thẻ, ví.', 'Khách đang ở: Ghi vào phòng (tiền vào folio phòng).'], href: '/fnb' },
      { code: 'F4', title: 'Huỷ món, tách và gộp bill', goal: 'Xử lý đổi ý của khách.', steps: ['Món chưa báo bếp: huỷ ngay. Đã báo bếp: nhờ quản lý.', 'Tách bill theo món; gộp hai bàn.'], href: '/fnb' },
      { code: 'F5', title: 'K Coffee: quầy tự gọi tự pha', goal: 'Bán nhanh không cần bàn.', steps: ['Chọn K Coffee, mở order khách lẻ.', 'Thêm đồ uống và tính tiền luôn (không báo bếp).'], href: '/fnb' },
      { code: 'F6', title: 'Màn hình bếp', goal: 'Bếp nhận món và báo xong.', steps: ['Mở Bếp: món mới hiện theo bàn.', 'Làm xong bấm Xong.'], href: '/kitchen' },
    ],
  },
  {
    id: 'spa',
    title: 'Spa',
    roles: ['SPA', 'MANAGER'],
    demo: 'demo.spa',
    lessons: [
      { code: 'S1', title: 'Lịch hẹn', goal: 'Đặt lịch đúng giờ, đúng phòng, đúng kỹ thuật viên.', steps: ['Mở Spa, chọn ngày.', 'Tạo lịch: dịch vụ, giờ, tên và số điện thoại khách.'], href: '/spa' },
      { code: 'S2', title: 'Nhận khách và hoàn tất', goal: 'Đổi trạng thái theo tiến trình.', steps: ['Khách đến: Nhận khách.', 'Làm xong: Hoàn tất, chọn thu tại spa hoặc ghi vào phòng khách sạn.'], href: '/spa' },
      { code: 'S3', title: 'Thu tiền và tip', goal: 'Đóng folio spa và ghi tip.', steps: ['Thu đủ tiền trên folio spa rồi đóng.', 'Tip khách đưa ghi riêng, không vào folio.'], href: '/spa' },
      { code: 'S4', title: 'Xoay vòng kỹ thuật viên', goal: 'Chia khách công bằng.', steps: ['Mở Xoay vòng để xem ai đến lượt.'], href: '/spa/rotation' },
    ],
  },
  {
    id: 'ke-toan',
    title: 'Kế toán',
    roles: ['ACCOUNTANT', 'MANAGER'],
    demo: 'demo.ketoan',
    lessons: [
      { code: 'K1', title: 'Sổ sách tự động', goal: 'Hiểu bút toán sinh ra từ folio và kiểm toán đêm.', steps: ['Mở Kế toán, xem chứng từ NA của một ngày.', 'Tiền phòng: Nợ 131, Có 5113 / 3388 / 33311.'], href: '/accounting' },
      { code: 'K2', title: 'Đối soát thu tiền', goal: 'Khớp quỹ ca với báo cáo thu ngân.', steps: ['Xem báo cáo thu theo hình thức.', 'Đối chiếu tiền mặt, thẻ, chuyển khoản.'], href: '/reports' },
      { code: 'K3', title: 'Sổ tiền cọc', goal: 'Theo dõi cọc nhận trước.', steps: ['Mở Sổ tiền cọc, kiểm tra số dư theo đặt phòng.'], href: '/accounting/deposit-ledger' },
      { code: 'K4', title: 'Hoá đơn điện tử', goal: 'Xuất, thay thế, điều chỉnh hoá đơn.', steps: ['Mở Hoá đơn, chọn folio đã đóng.', 'Bản demo không gửi hoá đơn thật lên cơ quan thuế.'], href: '/invoices' },
      { code: 'K5', title: 'Công nợ phải thu', goal: 'Theo dõi công nợ công ty, đại lý.', steps: ['Mở Công nợ, xem tuổi nợ, nhắc nợ.'], href: '/ar' },
      { code: 'K6', title: 'Đảo bút toán (hai người)', goal: 'Hiểu kiểm soát hai người.', steps: ['Người lập bút toán không tự đảo được.', 'Trên bản demo: lập bằng demo.ketoan, đảo bằng demo.ketoantruong.'], href: '/accounting' },
      { code: 'K7', title: 'Xuất dữ liệu sang MISA', goal: 'Đưa số liệu sang phần mềm kế toán.', steps: ['Mở Xuất bút toán, chọn kỳ, tải file.'], href: '/accounting/journal-export' },
    ],
  },
  {
    id: 'nhan-su',
    title: 'Nhân sự và lương',
    roles: ['HR', 'MANAGER'],
    demo: 'demo.nhansu',
    lessons: [
      { code: 'N1', title: 'Hồ sơ nhân viên', goal: 'Tạo và sửa hồ sơ, đúng cấp và bộ phận.', steps: ['Mở Nhân sự > Nhân viên > Thêm.', 'Chọn cơ sở, bộ phận, cấp (quản lý, phụ trách, nhân viên).'], href: '/hr' },
      { code: 'N2', title: 'Cơ cấu tổ chức', goal: 'Xem văn phòng điều hành và các cơ sở.', steps: ['Nhân sự > Cơ cấu tổ chức.'], href: '/hr?tab=org' },
      { code: 'N3', title: 'Ca làm việc và chấm công', goal: 'Lập lịch ca, xem giờ công.', steps: ['Nhân sự > Ca làm việc, xếp ca theo tuần.'], href: '/hr' },
      { code: 'N4', title: 'Tính và duyệt lương', goal: 'Tính bảng lương; người khác duyệt.', steps: ['Mở Lương, tạo kỳ lương, tính.', 'Người tính không tự duyệt được: nhờ người thứ hai.'], href: '/payroll' },
    ],
  },
  {
    id: 'kho',
    title: 'Kho',
    roles: ['STOREKEEPER', 'MANAGER'],
    demo: 'demo.kho',
    lessons: [
      { code: 'H1', title: 'Nhập, xuất, tồn kho', goal: 'Ghi phiếu nhập, xuất đúng kho.', steps: ['Mở Kho, chọn kho, tạo phiếu nhập hoặc xuất.', 'Xem thẻ kho của từng mặt hàng.'], href: '/inventory' },
      { code: 'H2', title: 'Đặt hàng lại', goal: 'Không để hết hàng.', steps: ['Mở Đặt hàng lại: mặt hàng dưới mức tối thiểu.'], href: '/inventory/reorder' },
    ],
  },
  {
    id: 'quan-ly',
    title: 'Quản lý và ban điều hành',
    roles: ['MANAGER', 'VIEWER'],
    demo: 'demo.quanly',
    lessons: [
      { code: 'Q1', title: 'Màn hình điều hành', goal: 'Đọc công suất, doanh thu, cảnh báo trong ngày.', steps: ['Mở Điều hành: so sánh các cơ sở.', 'Bấm vào số để xem chi tiết.'], href: '/executive' },
      { code: 'Q2', title: 'Báo cáo', goal: 'Xem doanh thu, ADR, RevPAR theo kỳ.', steps: ['Mở Báo cáo, chọn kỳ, xuất Excel nếu cần.'], href: '/reports' },
      { code: 'Q3', title: 'Ngoại lệ cần xem', goal: 'Phát hiện ghi đè giá, huỷ, miễn phí bất thường.', steps: ['Mở Ngoại lệ kiểm toán, xem và ghi chú từng mục.'], href: '/audit-exceptions' },
      { code: 'Q4', title: 'Giá phòng', goal: 'Sửa giá theo mùa.', steps: ['Mở Giá, chọn mã giá và khoảng ngày.'], href: '/rates' },
    ],
  },
];

/** Nhóm bài theo vai trò; ADMIN thấy hết. Bài chung luôn đứng đầu. */
export function tracksFor(roles: string[]): Track[] {
  if (roles.includes('ADMIN')) return TRACKS;
  return TRACKS.filter((t) => !t.roles || t.roles.some((r) => roles.includes(r)));
}

export const lessonCount = (tracks: Track[]) => tracks.reduce((n, t) => n + t.lessons.length, 0);

/** Bài hướng dẫn làm thử đúng màn hình đang xem (cho nút "Học bài này" trong hộp "?"); bỏ qua trang chủ vì quá nhiều bài trỏ về đó. */
export function lessonsFor(pathname: string): Lesson[] {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/' || p === '/start') return [];
  return TRACKS.flatMap((t) => t.lessons).filter((l) => l.href && (l.href.split(/[?#]/)[0].replace(/\/+$/, '') || '/') === p);
}
