/**
 * Phân hệ và quyền chi tiết (tham khảo quy định phân quyền Smile FO / BO / POS và nhóm chức năng của Opera, ezCloud).
 *
 * Hai lớp quyền:
 * - Vai trò hệ thống (RoleCode): mở màn hình và API của một mảng nghiệp vụ tại một cơ sở.
 * - Quyền chi tiết (PermCode): thao tác nhạy cảm trong mảng đó (huỷ đặt phòng, đổi giá, xoá dòng folio, mở lại kỳ kế toán…).
 *
 * Tài khoản nhận quyền qua chức danh (Position) theo cơ sở; kiêm nhiệm thì cộng quyền của mọi chức danh.
 * Tài khoản cũ chỉ có vai trò (không chức danh) giữ nguyên quyền: mỗi vai trò có sẵn bộ quyền mặc định = đúng những gì vai trò đó làm được trước đây.
 */

export type RoleCode = 'ADMIN' | 'MANAGER' | 'FRONT_OFFICE' | 'ACCOUNTANT' | 'HOUSEKEEPING' | 'SPA' | 'FNB' | 'SALES' | 'STOREKEEPER' | 'HR' | 'VIEWER' | 'EXTERNAL_AUDITOR';

export const ROLE_LABELS: Record<RoleCode, string> = {
  ADMIN: 'Quản trị hệ thống',
  MANAGER: 'Quản lý cơ sở',
  FRONT_OFFICE: 'Lễ tân',
  ACCOUNTANT: 'Kế toán',
  HOUSEKEEPING: 'Buồng phòng',
  SPA: 'Spa',
  FNB: 'Nhà hàng, bar',
  SALES: 'Kinh doanh',
  STOREKEEPER: 'Kho',
  HR: 'Nhân sự',
  VIEWER: 'Chỉ xem',
  EXTERNAL_AUDITOR: 'Kiểm toán độc lập (chỉ đọc sổ sách)',
};

export type ModuleKey = 'FO' | 'CH' | 'HK' | 'SM' | 'POS' | 'BO' | 'HR' | 'SYS';

/** Phân hệ: thứ tự hiển thị trên menu và trên ma trận quyền */
export const MODULES: { key: ModuleKey; label: string; smile: string; description: string }[] = [
  { key: 'FO', label: 'Lễ tân', smile: 'Smile FO: Reservation, FrontDesk, Groups, GuestHistory, Night Audit', description: 'Đặt phòng, nhận trả phòng, đoàn, hồ sơ khách, kiểm toán đêm, khai báo lưu trú' },
  { key: 'CH', label: 'Thu ngân', smile: 'Smile FO: Cashier', description: 'Folio, ghi phí, thu tiền, chuyển, huỷ dòng, hoá đơn điện tử' },
  { key: 'HK', label: 'Buồng phòng', smile: 'Smile FO: Housekeeper', description: 'Trạng thái phòng, phân công, phòng hỏng, đồ thất lạc' },
  { key: 'SM', label: 'Kinh doanh', smile: 'Smile FO: TravelAgency, Sales Marketing, Allotment', description: 'Đại lý, hợp đồng, giá, gói, sự kiện MICE, hoa hồng' },
  { key: 'POS', label: 'Nhà hàng, spa', smile: 'Smile POS: POST, Cashier, Item, Setup', description: 'Gọi món, giảm giá, huỷ món, tách gộp, thanh toán, ca thu ngân, lịch spa' },
  { key: 'BO', label: 'Kế toán, kho', smile: 'Smile BO: GL, AR, AP, Inventory, Purchasing, FixedAsset, VAT', description: 'Sổ cái, công nợ, thuế, kho, mua hàng, tài sản' },
  { key: 'HR', label: 'Nhân sự, lương', smile: 'Smile HR', description: 'Hồ sơ, hợp đồng, ca, chấm công, nghỉ phép, quỹ SC, bảng lương' },
  { key: 'SYS', label: 'Hệ thống', smile: 'Smile MoreOptions: Security, HotelConfig', description: 'Tài khoản, chức danh, cấu hình, dữ liệu cá nhân' },
];

type R = RoleCode;
const FO: R = 'FRONT_OFFICE', MG: R = 'MANAGER', AC: R = 'ACCOUNTANT', HK: R = 'HOUSEKEEPING', SPA: R = 'SPA', FNB: R = 'FNB', SA: R = 'SALES', ST: R = 'STOREKEEPER', HRr: R = 'HR';
const CASHIER: R[] = [FO, AC, MG, SPA, FNB];

export interface PermDef {
  code: string;
  module: ModuleKey;
  label: string;
  /** Quyền tương ứng trong Smile, để đối chiếu */
  smile: string;
  /** Vai trò có sẵn quyền này (khi tài khoản được gán vai trò trực tiếp). Rỗng = chỉ quản trị hoặc chức danh được cấp. */
  roles: R[];
  /** Thao tác nhạy cảm: hiện nổi bật trên ma trận */
  sensitive?: boolean;
  /** Mỗi lần dùng quyền đều ghi nhật ký kiểm soát (xem, xuất dữ liệu cá nhân) */
  requiresAuditLog?: boolean;
}

export const PERMISSIONS: PermDef[] = [
  // Lễ tân
  { code: 'FO.RES.NEW', module: 'FO', label: 'Tạo đặt phòng, đặt chờ, sao chép, đặt theo hợp đồng / đoàn', smile: 'RNewReservation, RCopyReservation, GNewReservation', roles: [FO, MG, SA] },
  { code: 'FO.RES.EDIT', module: 'FO', label: 'Sửa đặt phòng: đổi phòng, đổi ngày, giường phụ, ở ghép, dịch vụ kèm, xác nhận đặt phòng chờ xác nhận', smile: 'RChangeReservation, GChangeReservation, FD_Share', roles: [FO, MG, HK, SA] },
  { code: 'FO.RES.RATE', module: 'FO', label: 'Đổi giá phòng thủ công', smile: 'RChangeRate, RateOveride', roles: [FO, MG], sensitive: true },
  { code: 'FO.UPSELL', module: 'FO', label: 'Mời khách nâng hạng phòng trước khi đến, nhận / huỷ lời mời thay khách', smile: '-', roles: [FO, MG, SA] },
  { code: 'FO.RES.RESTRICTION', module: 'FO', label: 'Nhận đặt phòng vi phạm giới hạn bán (ngừng bán, CTA, CTD, số đêm tối thiểu / tối đa), có lý do', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'FO.RES.OVERBOOK', module: 'FO', label: 'Bán vượt: nhận đặt phòng theo hạng khi hết phòng (trong giới hạn bán vượt), chuyển khách sang nơi khác', smile: 'ROverbooking', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'RM.COMPSET', module: 'FO', label: 'Khai báo khách sạn đối thủ, nhập giá chụp theo ngày, xem chỉ số giá ARI', smile: '-', roles: [MG] },
  { code: 'RM.PARITY', module: 'FO', label: 'Giá ngang bằng: nhập giá của mình trên OTA (tay, CSV), xem đêm web trực tiếp đắt hơn OTA, ghi nhận cảnh báo', smile: '-', roles: [MG, SA] },
  { code: 'RM.YIELD', module: 'FO', label: 'Quy tắc giá theo công suất, khoá giá ngày sự kiện', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'RM.OVERBOOK.LIMIT', module: 'FO', label: 'Đặt giới hạn bán vượt theo hạng phòng và ngày', smile: 'ROverbookingLimit', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'FO.RES.RATE.FLOOR', module: 'FO', label: 'Duyệt giá thấp hơn giá sàn của hạng phòng', smile: 'RateBelowFloor', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'FO.RES.HOUSE_USE', module: 'FO', label: 'Đặt phòng Nội bộ / Khách mời (giá 0, không tính phòng bán), gồm phòng loại Nội bộ', smile: 'RComplimentary', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'FO.TRANSFER', module: 'FO', label: 'Đưa đón sân bay / bến tàu: lập chuyến, xếp xe, tài xế, hoàn tất', smile: '-', roles: [FO, MG] },
  { code: 'FO.TRANSFER.CONFIG', module: 'FO', label: 'Danh mục xe đưa đón (số chỗ, hành lý)', smile: '-', roles: [MG] },
  { code: 'FLEET.TRIP', module: 'FO', label: 'Ghi chuyến xe chở hàng, việc khác có công tơ mét đầu / cuối chuyến', smile: '-', roles: [FO, ST, MG] },
  { code: 'FLEET.FUEL', module: 'FO', label: 'Ghi đổ nhiên liệu, xem tiêu hao lít / 100 km và cảnh báo vượt định mức', smile: '-', roles: [FO, AC, MG] },
  { code: 'FO.STAY_PASS', module: 'FO', label: 'In, cấp lại QR dịch vụ phòng của lượt ở', smile: '-', roles: [FO, MG] },
  { code: 'FO.GUEST.SLA', module: 'FO', label: 'Nhận báo yêu cầu của khách quá hạn chưa ai nhận (quản lý trực)', smile: '-', roles: [MG] },
  { code: 'RM.CHANNEL', module: 'FO', label: 'Hoa hồng từng kênh, quy tắc đóng kênh OTA hoa hồng cao khi công suất cao, đánh dấu đã đóng / mở trên kênh', smile: '-', roles: [MG, SA], requiresAuditLog: true },
  { code: 'FO.RES.RECONFIRM', module: 'FO', label: 'Ghi kết quả xác nhận lại với khách rủi ro không đến cao', smile: '-', roles: [FO, MG] },
  { code: 'RM.WALK.PLAN', module: 'FO', label: 'Cụm địa lý và thứ tự cơ sở chị em nhận khách khi chuyển khách bán vượt', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'BI.DISRUPTION', module: 'FO', label: 'Ghi bản tin bão, dừng tàu / bay, mất điện (có nguồn, số bản tin)', smile: '-', roles: [FO, MG] },
  { code: 'BI.DISRUPTION.VERIFY', module: 'FO', label: 'Xác minh / huỷ bản tin gián đoạn (người khác người ghi)', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'BI.LOSS.REPORT', module: 'BO', label: 'Hồ sơ thiệt hại gián đoạn kinh doanh (bảo hiểm, thuế): xem, xuất', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'QA.TEMPLATE', module: 'HK', label: 'Bộ tiêu chuẩn kiểm định thương hiệu của chuỗi (tạo bản mới, ngừng dùng)', smile: '-', roles: [], requiresAuditLog: true },
  { code: 'QA.AUDIT', module: 'HK', label: 'Kiểm định chất lượng thương hiệu: chấm điểm theo khu, chụp ảnh, nộp lượt kiểm', smile: '-', roles: [MG] },
  { code: 'QA.CAPA', module: 'HK', label: 'Ghi khắc phục cho phiếu CAPA của bộ phận (nguyên nhân, khắc phục, phòng ngừa, ảnh)', smile: '-', roles: [MG, FO, HK, SPA, FNB] },
  { code: 'QA.CAPA.VERIFY', module: 'HK', label: 'Kiểm lại phiếu CAPA đã khắc phục (người khác người khắc phục)', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'HK.CREDIT', module: 'HK', label: 'Điểm công từng loại việc dọn phòng (trả phòng, ở tiếp, tổng vệ sinh, biệt thự)', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'IV.LOCAL_PURCHASE', module: 'BO', label: 'Mua hàng của người sản xuất không có hoá đơn (hải sản, rau quả): người bán, căn cước, chứng từ trả tiền, ảnh nhận hàng', smile: '-', roles: [ST, AC, MG], sensitive: true },
  { code: 'TAX.LOCAL_PURCHASE', module: 'BO', label: 'Bảng kê 02/TNDN mua hàng không có hoá đơn theo pháp nhân (xem đủ số căn cước, xuất, in); huỷ phiếu mua', smile: '-', roles: [AC, MG], sensitive: true, requiresAuditLog: true },
  { code: 'SEC.INTEGRITY', module: 'SYS', label: 'Đối chiếu hoạt động thực tế của phòng với doanh thu (ở chui): xem, giải trình dấu hiệu', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'SEC.LOCK.IMPORT', module: 'SYS', label: 'Nhập lượt mở khoá phòng từ hệ thống khoá (API / tệp)', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'SYS.AUTOMATION', module: 'SYS', label: 'Quy tắc tự động của cơ sở (khi … nếu … thì hành động duyệt sẵn): tạo, sửa thành bản mới, ngừng', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'FO.TRANSFER.COMP', module: 'FO', label: 'Miễn phí chuyến đưa đón không nằm trong gói giá', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'FO.RES.CANCEL', module: 'FO', label: 'Huỷ đặt phòng, đánh không đến (no-show)', smile: 'RCancelReservation, GCancelReservation', roles: [FO, MG], sensitive: true },
  // Tách khỏi quyền huỷ (chủ dự án duyệt 26/12/2026): cấp riêng cho người trực đêm mà không kèm quyền huỷ đặt phòng. Không chức danh mẫu nào được cấp sẵn; quản trị cấp trên màn hình Chức danh.
  { code: 'FO.RES.NOSHOW', module: 'FO', label: 'Đánh không đến (no-show) từng đặt phòng, không kèm quyền huỷ', smile: '-', roles: [FO, MG], sensitive: true },
  { code: 'FO.FEE.WAIVE', module: 'FO', label: 'Miễn hoặc giảm phí huỷ, phí không đến so với chính sách', smile: 'RCancelReservation', roles: [MG], sensitive: true },
  { code: 'FO.FM.DECLARE', module: 'FO', label: 'Khai báo / kết thúc sự kiện bất khả kháng (bão, huỷ chuyến bay, tàu) của cơ sở', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'FO.FM.ACTION', module: 'FO', label: 'Trong sự kiện bất khả kháng: miễn phí huỷ, giữ cọc làm tín dụng, gia hạn giá hỗ trợ', smile: '-', roles: [FO, MG], sensitive: true, requiresAuditLog: true },
  { code: 'FO.RES.REINSTATE', module: 'FO', label: 'Khôi phục đặt phòng đã huỷ', smile: 'RCancelReservation', roles: [FO, MG] },
  { code: 'FO.CHECKIN', module: 'FO', label: 'Nhận phòng (cả đoàn)', smile: 'FDCheckIn, FDGroupCheckIn', roles: [FO, MG] },
  { code: 'FO.CHECKIN.DIRTY', module: 'FO', label: 'Cho nhận phòng khi phòng chưa sạch (ghi lý do)', smile: 'FDCheckIn', roles: [MG], sensitive: true },
  { code: 'FO.CHECKOUT', module: 'FO', label: 'Trả phòng (cả đoàn)', smile: 'CHCheckOut, CHGroupCheckOut, CHExpressCheckOut', roles: [FO, MG] },
  { code: 'FO.CHECKOUT.UNDO', module: 'FO', label: 'Huỷ trả phòng (mở lại phòng đã trả)', smile: 'CHCancelCheckOut', roles: [MG], sensitive: true },
  { code: 'FO.GUEST.EDIT', module: 'FO', label: 'Sửa hồ sơ khách, VIP, danh sách đen', smile: 'GHChange', roles: [FO, MG, SA] },
  { code: 'FO.GUEST.MERGE', module: 'FO', label: 'Gộp hồ sơ khách trùng', smile: 'GHMerge, GHDuplicate', roles: [FO, MG], sensitive: true },
  { code: 'FO.GUEST.PREF', module: 'FO', label: 'Ghi sở thích, dị ứng, ăn kiêng của khách (dùng chung toàn chuỗi, hiện khi đặt và nhận phòng)', smile: 'GHChange', roles: [FO, MG, SA, FNB, SPA] },
  { code: 'FO.NA', module: 'FO', label: 'Chạy kiểm toán đêm (Night Audit)', smile: 'MONightAudit, NANightAudit', roles: [FO, AC, MG], sensitive: true },
  { code: 'FO.GUEST.PII', module: 'FO', label: 'Xem đầy đủ số CCCD, hộ chiếu trên hồ sơ khách (nơi khác chỉ hiện 4 số cuối)', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'FO.GUEST.EXPORT', module: 'FO', label: 'Xuất dữ liệu khách hàng loạt', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'FO.RESIDENCE', module: 'FO', label: 'Khai báo lưu trú với công an', smile: 'FDSecurityRpts', roles: [FO, MG] },
  // Thu ngân
  { code: 'CH.POST', module: 'CH', label: 'Ghi phí vào folio, mở folio mới', smile: 'CHPostTransaction, CHFastPosting', roles: CASHIER },
  { code: 'CH.PAYMENT', module: 'CH', label: 'Thu tiền, đặt cọc, VietQR, khớp giao dịch ngân hàng', smile: 'CHPayment, CHAdvRmChg', roles: CASHIER },
  { code: 'CH.VOID', module: 'CH', label: 'Huỷ dòng phí / dòng thanh toán trong ngày', smile: 'CHEditTransactions, CHCancelBill', roles: [FO, AC, MG], sensitive: true },
  { code: 'CH.CARD.SETTLE', module: 'CH', label: 'Đối soát tiền thẻ, ví theo sao kê, ghi phí (MDR)', smile: '-', roles: [AC, MG] },
  { code: 'CH.CHARGEBACK', module: 'CH', label: 'Lập hồ sơ chứng cứ khi khách khiếu nại giao dịch thẻ (chargeback)', smile: '-', roles: [AC, MG], sensitive: true, requiresAuditLog: true },
  { code: 'CH.REBATE', module: 'CH', label: 'Điều chỉnh giảm (rebate) sau kiểm toán đêm', smile: 'CHEditBill', roles: [AC, MG], sensitive: true },
  { code: 'CH.FX.ADJUST', module: 'CH', label: 'Khép chênh lệch tỷ giá nhỏ trên folio ngoại tệ (lãi 515 / lỗ 635)', smile: '-', roles: [FO, AC, MG], sensitive: true },
  { code: 'CH.TRANSFER', module: 'CH', label: 'Chuyển dòng sang folio khác', smile: 'CHMoveTrn, CHMoveTrnCO', roles: [FO, AC, MG] },
  { code: 'CH.CLOSE', module: 'CH', label: 'Đóng folio', smile: 'CHCheckOut', roles: CASHIER },
  { code: 'CH.EINVOICE', module: 'CH', label: 'Xuất, gửi hoá đơn điện tử', smile: 'CHInvoice', roles: CASHIER },
  { code: 'CH.EINVOICE.ADJUST', module: 'CH', label: 'Thay thế, điều chỉnh hoá đơn điện tử', smile: 'CHEditBill', roles: CASHIER, sensitive: true },
  // Buồng phòng
  { code: 'HK.STATUS', module: 'HK', label: 'Cập nhật trạng thái phòng (sạch, bẩn, kiểm)', smile: 'HKRoomStatus', roles: [HK, MG, FO] },
  { code: 'HK.ASSIGN', module: 'HK', label: 'Phân công dọn phòng', smile: 'HKHousekeepingMessage', roles: [MG, FO] },
  { code: 'HK.OOO', module: 'HK', label: 'Khoá phòng hỏng (OOO / OOS) và trả lại', smile: 'HKOutOfOrder, HKOOS', roles: [MG, FO], sensitive: true },
  { code: 'HK.LINEN', module: 'HK', label: 'Giao nhận đồ vải với xưởng giặt (gửi, đếm nhận về), danh mục đồ vải', smile: '-', roles: [HK, MG] },
  { code: 'HK.VALET', module: 'HK', label: 'Nhận đồ giặt của khách đang ở: kê từng món, tình trạng, ảnh món có vết / hỏng, giặt nhanh; xem hạn trả', smile: '-', roles: [FO, HK, MG] },
  { code: 'HK.CHECKOUT.INSPECT', module: 'HK', label: 'Nhận yêu cầu kiểm phòng khi khách trả phòng: báo không dùng gì, hoặc ghi minibar / bồi thường kèm ảnh vào folio', smile: '-', roles: [HK, MG] },
  { code: 'HK.MINIBAR', module: 'HK', label: 'Ghi minibar khi khách đang ở vào folio (bổ sung khi dọn phòng, khách gọi lễ tân)', smile: 'HKMinibar', roles: [HK, MG, FO] },
  { code: 'HK.SHIFTLOG', module: 'HK', label: 'Sổ giao ca: ghi việc bàn giao (khách VIP, folio dở, sự cố, kỹ thuật), đóng việc đã xử lý', smile: '-', roles: [FO, HK, MG, FNB] },
  { code: 'FA.CAPEX', module: 'BO', label: 'Dự án cải tạo: ngân sách, mốc thanh toán nhà thầu, phòng thi công / phòng sát công trình', smile: '-', roles: [MG, AC] },
  { code: 'FA.CAPEX.CERTIFY', module: 'BO', label: 'Nghiệm thu mốc công trình (biên bản có chữ ký nhà thầu) để mở khoá thanh toán', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'IV.WATER.QC', module: 'BO', label: 'Kiểm tra chất lượng lô nước đóng chai (pH, TDS, tiệt trùng) trước khi giao', smile: '-', roles: [ST, MG], requiresAuditLog: true },
  { code: 'POS.HACCP', module: 'POS', label: 'Sổ kiểm thực 3 bước và lưu mẫu thức ăn 24 giờ', smile: '-', roles: [FNB, MG] },
  { code: 'POS.FOODCOST', module: 'POS', label: 'Rà chênh lệch giá vốn món theo tuần (thực xuất so với định mức), giải trình', smile: '-', roles: [FNB, MG, AC] },
  { code: 'HK.MAINT', module: 'HK', label: 'Phiếu công việc kỹ thuật: báo hỏng, nhận việc, hoàn tất; điểm sức khoẻ thiết bị trọng yếu', smile: '-', roles: [HK, MG] },
  { code: 'HK.INSPECT', module: 'HK', label: 'Kiểm tra PCCC, máy phát, hồ bơi: quét mã QR tại điểm, chụp ảnh, ghi số đo', smile: '-', roles: [HK, FO, MG] },
  { code: 'HK.INSPECT.CONFIG', module: 'HK', label: 'Danh mục điểm kiểm tra, in tem QR, xem lịch sử và xử lý cảnh báo bỏ sót / bất thường', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'HK.ECO', module: 'HK', label: 'Ghi khách chọn dùng lại khăn / bỏ dọn phòng (sống xanh)', smile: '-', roles: [HK, FO, MG] },
  { code: 'HK.UTILITY.ALERT', module: 'HK', label: 'Xử lý cảnh báo điện, nước, gas tăng bất thường (kiểm tra rò rỉ, ghi kết quả)', smile: '-', roles: [HK, MG, AC] },
  { code: 'HK.LOSTFOUND', module: 'HK', label: 'Ghi nhận, trả đồ thất lạc', smile: 'HKItemLostAndFound', roles: [FO, HK, MG] },
  // Kinh doanh
  { code: 'SM.AGENT', module: 'SM', label: 'Tạo, sửa đại lý / công ty', smile: 'TANew, TAChange', roles: [SA, MG] },
  { code: 'SM.CONTRACT', module: 'SM', label: 'Hợp đồng, allotment', smile: 'AllotmentContrac', roles: [SA, MG] },
  { code: 'SM.MEDIA', module: 'SM', label: 'Kho ảnh theo cơ sở / hạng phòng (ảnh đại diện, ảnh phòng, thực đơn spa, sơ đồ, bộ nhận diện): tải lên, xem', smile: '-', roles: [MG, SA] },
  { code: 'SM.MEDIA.APPROVE', module: 'SM', label: 'Duyệt / từ chối ảnh trước khi dùng cho trang đặt phòng, báo giá', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'SM.WEBSITE', module: 'SM', label: 'Website lecollection.vn: mở trang quản trị nội dung bằng tài khoản PMS, soạn trang, ưu đãi, cẩm nang, tuyển dụng, ảnh (chờ duyệt)', smile: '-', roles: [MG, SA] },
  { code: 'SM.WEBSITE.APPROVE', module: 'SM', label: 'Duyệt đăng nội dung website (chuyển sang "Đã duyệt" để khách thấy), sửa bài đã đăng, quản lý tài khoản trang quản trị', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'SM.ESG', module: 'SM', label: 'Báo cáo phát triển bền vững (ESG): nhựa tránh được, điện nước mỗi đêm khách, khách chọn sống xanh', smile: '-', roles: [MG, SA] },
  { code: 'SM.CAMPAIGN', module: 'SM', label: 'Chiến dịch tiếp thị (mã UTM), chi phí quảng cáo, báo cáo lợi nhuận theo kênh', smile: '-', roles: [MG, SA] },
  { code: 'SM.META', module: 'SM', label: 'Kênh meta-search (Google Hotel Ads, Tripadvisor): cách tính phí, nhập lượt bấm và chi phí, báo cáo tỷ lệ chi phí', smile: '-', roles: [MG, SA] },
  { code: 'SM.RATE', module: 'SM', label: 'Mã giá, bảng giá, gói, dịch vụ đặc biệt', smile: 'RRateLevel, MOPackageConfig, SB_ConfigService', roles: [MG, SA, FO] },
  { code: 'SM.EVENT', module: 'SM', label: 'Sự kiện MICE, BEO, giữ phòng đoàn', smile: 'GNewGroupMaster, GGroupRoomBlocking', roles: [SA, MG] },
  { code: 'SM.EVENT.TASK', module: 'SM', label: 'Đánh dấu xong việc BEO của bộ phận (bếp, kỹ thuật, dựng / dọn)', smile: '-', roles: [SA, MG, FNB, HK] },
  { code: 'SM.REVIEW', module: 'SM', label: 'Ghi nhận đánh giá trực tuyến (Google, OTA), soạn trả lời', smile: '-', roles: [SA, MG, FO] },
  { code: 'SM.REVIEW.APPROVE', module: 'SM', label: 'Duyệt trả lời đánh giá điểm thấp hoặc có vấn đề an toàn, vệ sinh', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'SM.COMMISSION', module: 'SM', label: 'Tính, chi, huỷ hoa hồng đại lý', smile: 'TAAddCommission', roles: [AC, MG], sensitive: true },
  // Nhà hàng, spa
  { code: 'POS.ORDER', module: 'POS', label: 'Mở bàn, gọi món, gửi bếp', smile: 'PT_NewCheck', roles: [FNB, MG, FO] },
  { code: 'POS.DISCOUNT', module: 'POS', label: 'Giảm giá hoá đơn', smile: 'PT_Discount, PT_DiscountPrintedBill', roles: [FNB, MG, FO], sensitive: true },
  { code: 'POS.VOID', module: 'POS', label: 'Huỷ món, huỷ hoá đơn', smile: 'PT_CanVoid', roles: [FNB, MG, FO], sensitive: true },
  { code: 'POS.REOPEN', module: 'POS', label: 'Mở lại hoá đơn đã thanh toán', smile: 'PT_ReopenCheck', roles: [MG], sensitive: true },
  { code: 'POS.SPLIT', module: 'POS', label: 'Tách, gộp, chuyển bàn', smile: 'PT_SplitMerge', roles: [FNB, MG, FO] },
  { code: 'POS.PAY', module: 'POS', label: 'Thanh toán, chuyển vào phòng', smile: 'PT_Payment', roles: [FNB, MG, FO] },
  { code: 'POS.VOUCHER', module: 'POS', label: 'Bán phiếu quà tặng', smile: 'GiftVoucher', roles: [FNB, MG, FO, SPA] },
  { code: 'POS.VOUCHER.VOID', module: 'POS', label: 'Huỷ phiếu quà tặng chưa dùng', smile: 'GiftVoucher', roles: [MG], sensitive: true },
  { code: 'POS.SHIFT', module: 'POS', label: 'Mở, đóng ca thu ngân', smile: 'CS_CashReport', roles: CASHIER },
  { code: 'POS.MENU', module: 'POS', label: 'Điểm bán, thực đơn, giá món', smile: 'IT_NewItem, IT_EditItem, ST_Item', roles: [MG] },
  { code: 'SPA.BOOK', module: 'POS', label: 'Đặt lịch, cập nhật, hoàn tất liệu trình spa', smile: 'ServiceBooking', roles: [SPA, MG, FO] },
  { code: 'SPA.CONFIG', module: 'POS', label: 'Dịch vụ, kỹ thuật viên, phòng trị liệu spa', smile: 'SB_ConfigService', roles: [MG] },
  { code: 'SPA.COMMISSION', module: 'POS', label: 'Xem hoa hồng kỹ thuật viên spa', smile: '-', roles: [MG, AC] },
  // Kế toán, kho
  { code: 'GL.JV', module: 'BO', label: 'Lập chứng từ tay, bút toán mẫu', smile: 'GL_JVEdit, GL_JVPosting', roles: [AC, MG] },
  { code: 'GL.REVERSE', module: 'BO', label: 'Đảo chứng từ, huỷ phiếu thu công nợ (kèm quyền Thu công nợ)', smile: 'GL_JVEdit', roles: [AC, MG], sensitive: true },
  { code: 'GL.OWNER', module: 'BO', label: 'Hợp đồng chủ sở hữu, hạn mức tự ở, quyết toán chia doanh thu', smile: '-', roles: [AC, MG] },
  { code: 'GL.BANK.RECON', module: 'BO', label: 'Đối soát sao kê ngân hàng: nhập sao kê, khớp với sổ, giải trình khoản treo', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'FIN.FEASIBILITY', module: 'BO', label: 'Mô phỏng khả thi mở cơ sở mới (hoà vốn, thu hồi vốn) từ số liệu chuẩn của chuỗi', smile: '-', roles: [MG, AC] },
  { code: 'GL.BRANDFEE', module: 'BO', label: 'Quy tắc phí thương hiệu, tiếp thị chung, quản lý theo cơ sở; bảng kê phí tháng', smile: '-', roles: [AC, MG], sensitive: true, requiresAuditLog: true },
  { code: 'FIN.CASHFLOW', module: 'BO', label: 'Dự báo dòng tiền 13 tuần, đặt mức tiền tối thiểu phải giữ', smile: '-', roles: [AC, MG] },
  { code: 'GL.LEASE', module: 'BO', label: 'Hợp đồng thuê mặt bằng, chỉ số điện nước, phân bổ chi phí nội bộ giữa các cơ sở', smile: '-', roles: [AC, MG] },
  { code: 'GL.INTERCOMPANY', module: 'BO', label: 'Hoá đơn nội bộ xưởng nước, xưởng giặt cho cơ sở chị em: giá nội bộ, lập theo kỳ, phát hành, huỷ', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'GL.COA', module: 'BO', label: 'Thêm tài khoản kế toán', smile: 'GL_ChartOfAccount', roles: [AC, MG] },
  { code: 'GL.PERIOD', module: 'BO', label: 'Khoá sổ kỳ kế toán', smile: 'Period', roles: [AC, MG] },
  { code: 'GL.PERIOD.REOPEN', module: 'BO', label: 'Mở lại kỳ đã khoá', smile: 'GL_PeriodBack', roles: [], sensitive: true },
  { code: 'AR.ACCOUNT', module: 'BO', label: 'Tài khoản công nợ phải thu', smile: 'AR_NewAccount, AR_ChangeAccount', roles: [AC, MG, SA] },
  { code: 'AR.PAYMENT', module: 'BO', label: 'Thu công nợ, đối trừ, bỏ đối trừ, nhận khoản thu ghi ở Kế toán', smile: 'AR_PostPayment, ARBatchPaymentApply', roles: [AC, MG] },
  { code: 'AR.DUNNING', module: 'BO', label: 'Nhắc nợ đối tác theo mốc (sao kê T-3, T+1, T+15), xem khoá tín dụng', smile: '-', roles: [AC, MG] },
  { code: 'SYS.SHADOW', module: 'SYS', label: 'Xem kết quả chạy song song bộ tính giá / thuế mới với bộ đang dùng (chỉ quản trị hệ thống)', smile: '-', roles: [] },
  { code: 'AR.ALLOTMENT', module: 'BO', label: 'Chốt phòng mua đứt không dùng / thiếu cam kết của đại lý theo kỳ, chuyển công nợ đối tác; huỷ biên bản chốt', smile: '-', roles: [AC, MG], sensitive: true, requiresAuditLog: true },
  { code: 'AR.CREDIT.OVERRIDE', module: 'SYS', label: 'Cho phép tạm vượt khoá tín dụng của đối tác quá hạn (chỉ quản trị hệ thống)', smile: '-', roles: [], sensitive: true, requiresAuditLog: true },
  { code: 'GL.EXPORT', module: 'BO', label: 'Ánh xạ tài khoản và xuất chứng từ ghi sổ sang MISA / FAST', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'AR.TRANSFER', module: 'BO', label: 'Chuyển folio sang công nợ (city ledger)', smile: 'ARCityLedgerTransfer', roles: [FO, MG, AC] },
  { code: 'AP.VENDOR', module: 'BO', label: 'Nhà cung cấp', smile: 'AP_NewAccount, AP_ChangeAccount', roles: [AC, MG] },
  { code: 'AP.INVOICE', module: 'BO', label: 'Hoá đơn đầu vào', smile: 'AP_PostInvoice', roles: [AC, MG] },
  { code: 'AP.PAYMENT', module: 'BO', label: 'Thanh toán nhà cung cấp, đối trừ', smile: 'AP_PostPayment', roles: [AC, MG] },
  { code: 'AP.MATCH.APPROVE', module: 'BO', label: 'Duyệt chênh lệch đối chiếu đơn mua / nhập kho / hoá đơn để được thanh toán', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'TAX.VAT', module: 'BO', label: 'Nộp tờ khai thuế GTGT', smile: 'VATForm', roles: [AC, MG] },
  { code: 'TAX.AUDIT', module: 'BO', label: 'Gói đối chiếu thuế năm: doanh thu PMS, hoá đơn điện tử, tiền trả trước cuối năm; hoá đơn mua trả tiền mặt từ 5 triệu', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'TAX.RULES', module: 'BO', label: 'Quy tắc thuế theo bộ phận: phí phục vụ, thuế TTĐB, cơ sở tính VAT, phí thu hộ, chi hộ và tài khoản hạch toán', smile: '-', roles: [AC, MG], sensitive: true, requiresAuditLog: true },
  { code: 'TAX.FCT', module: 'BO', label: 'Thuế nhà thầu nước ngoài: đánh dấu OTA nước ngoài, ghi hoá đơn hoa hồng, bảng kê tháng', smile: '-', roles: [AC, MG], sensitive: true },
  { code: 'IV.ITEM', module: 'BO', label: 'Mặt hàng, kho', smile: 'IV_NewItem, IV_EditItem, IV_Location', roles: [ST, AC, MG] },
  { code: 'IV.DOC', module: 'BO', label: 'Nhập, xuất, chuyển kho, kiểm kê', smile: 'IV_Receiving, IV_StockTransaction, IV_PhisicalInventory', roles: [ST, AC, MG] },
  { code: 'IV.PRODUCTION.PEAK', module: 'BO', label: 'Cho chạy mẻ giặt / đóng chai vào giờ cao điểm giá điện (ghi lý do khẩn)', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'IV.PRODUCTION', module: 'BO', label: 'Ghi mẻ sản xuất xưởng giặt / nước đóng chai, theo dõi hiệu suất thành phẩm', smile: '-', roles: [ST, HK, MG] },
  { code: 'IV.LAUNDRY', module: 'BO', label: 'Xưởng giặt 3 luồng (đồ vải nội bộ, đồ khách, khách sỉ): nhận, gắn mẻ, xong, giao, ký nhận khách sỉ, danh mục khách sỉ', smile: '-', roles: [ST, HK, MG] },
  { code: 'IV.LAUNDRY.CLAIM', module: 'BO', label: 'Quyết định, tất toán khiếu nại đồ giặt (hỏng, thiếu, giao trễ) của khách sỉ / khách lưu trú', smile: '-', roles: [MG, AC], requiresAuditLog: true },
  { code: 'IV.REORDER', module: 'BO', label: 'Đặt hệ số đệm theo mùa, ngày hàng đi đường cho điểm đặt hàng động', smile: '-', roles: [ST, MG] },
  { code: 'IV.CONTAINER', module: 'BO', label: 'Sổ vỏ bình 20L ký quỹ: giao, nhận vỏ, mất vỏ theo từng nơi nhận', smile: '-', roles: [ST, AC, MG] },
  { code: 'IV.WATER.TRACE', module: 'BO', label: 'Xưởng nước: nhật ký xử lý nước theo ca (RO, UV, ozone), truy xuất lô hai chiều', smile: '-', roles: [ST, MG] },
  { code: 'IV.RECALL', module: 'BO', label: 'Thu hồi lô nước: khoá lô còn trong kho, lập danh sách nơi nhận phải thu hồi, ghi kết quả thu hồi', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'PC.FREIGHT', module: 'BO', label: 'Lô hàng ghép từ đất liền ra đảo: gom đơn mua, khai cước, phí cảng, cho tàu chạy (ghi hàng đi đường TK 151), dời giờ đến, báo cập cảng', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'PC.FREIGHT.CLAIM', module: 'BO', label: 'Tất toán phiếu đòi tiền hàng thiếu, hỏng khi vận chuyển: trừ vào tiền phải trả, thu tiền, xoá (công ty chịu, ghi lý do)', smile: '-', roles: [AC, MG], sensitive: true, requiresAuditLog: true },
  { code: 'IV.PACKAGING', module: 'BO', label: 'Vỏ bao bì ký quỹ của nhà cung cấp (pallet, phuy, két, bình gas): khai loại vỏ, nhận kèm hàng, gửi trả về đất liền', smile: '-', roles: [ST, AC, MG] },
  { code: 'IV.PACKAGING.SETTLE', module: 'BO', label: 'Ghi nhà cung cấp hoàn ký quỹ vỏ, vỏ không được nhận lại, vỏ mất tại cơ sở (ghi chi phí)', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'PC.REQUEST', module: 'BO', label: 'Lập yêu cầu mua hàng', smile: 'PC_AddManualPRItem', roles: [FNB, HK, SPA, FO, SA, ST, AC, MG] },
  { code: 'PC.APPROVE', module: 'BO', label: 'Duyệt yêu cầu mua hàng', smile: 'PC_ApprovePR', roles: [MG], sensitive: true },
  { code: 'PC.ORDER', module: 'BO', label: 'Lập, huỷ đơn mua hàng', smile: 'PC_AddPOManual', roles: [AC, MG] },
  { code: 'PC.RECEIVE', module: 'BO', label: 'Nhận hàng theo đơn mua', smile: 'IV_Receiving, IV_FinishPO', roles: [ST, AC, MG] },
  { code: 'PC.QUOTE', module: 'BO', label: 'Ghi, rút báo giá nhà cung cấp cho yêu cầu mua (quy tắc 3 báo giá)', smile: '-', roles: [AC, MG] },
  { code: 'PC.SOLE_SOURCE', module: 'BO', label: 'Đề nghị ngoại lệ mua một nguồn khi không đủ báo giá', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'PC.SOLE_SOURCE.APPROVE', module: 'SYS', label: 'Duyệt ngoại lệ mua một nguồn (chỉ quản trị hệ thống)', smile: '-', roles: [], sensitive: true, requiresAuditLog: true },
  { code: 'FIN.BUDGET', module: 'BO', label: 'Ngân sách mua hàng theo bộ phận: đặt ngân sách tháng / quý, xem đã ghi sổ, đã cam kết, còn lại', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'FIN.BUDGET.OVERRIDE', module: 'BO', label: 'Duyệt yêu cầu mua, đơn mua vượt ngân sách bộ phận (ban giám đốc)', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'FA.ASSET', module: 'BO', label: 'Ghi tăng, sửa, thanh lý tài sản', smile: 'FA_RegisterAsset, FA_ModifyAsset, FA_WriteOff', roles: [AC, MG] },
  { code: 'FA.DEPRECIATION', module: 'BO', label: 'Chạy, huỷ khấu hao và phân bổ', smile: 'FA_PostDepreciation', roles: [AC, MG] },
  { code: 'FA.TRANSFER', module: 'BO', label: 'Điều chuyển tài sản giữa các cơ sở', smile: 'FA_Transfer', roles: [AC, MG], sensitive: true },
  // Nhân sự, lương
  { code: 'HR.EMPLOYEE', module: 'HR', label: 'Hồ sơ nhân viên', smile: 'HR Employee', roles: [MG, HRr] },
  { code: 'HR.EMPLOYEE.PII', module: 'HR', label: 'Xem đầy đủ CCCD, mã số thuế, số BHXH, số tài khoản, địa chỉ của nhân viên (người khác chỉ thấy 4 số cuối)', smile: '-', roles: [HRr], sensitive: true, requiresAuditLog: true },
  { code: 'HR.CONTRACT', module: 'HR', label: 'Hợp đồng lao động', smile: 'HR Contract', roles: [MG, HRr], sensitive: true },
  { code: 'HR.ROSTER', module: 'HR', label: 'Ca làm việc, xếp lịch', smile: 'HR Roster', roles: [MG, HRr] },
  { code: 'HR.ATTENDANCE', module: 'HR', label: 'Sửa chấm công', smile: 'HR Attendance', roles: [MG, HRr] },
  { code: 'HR.LEAVE.APPROVE', module: 'HR', label: 'Duyệt nghỉ phép', smile: 'HR Leave', roles: [MG, HRr] },
  { code: 'HR.TIMESHEET', module: 'HR', label: 'Khoá bảng công tháng', smile: 'HR Timesheet', roles: [MG, HRr] },
  { code: 'HR.TIMESHEET.UNLOCK', module: 'HR', label: 'Mở khoá bảng công', smile: 'HR Timesheet', roles: [MG], sensitive: true },
  { code: 'HR.SOP.CERTIFY', module: 'HR', label: 'Cấp / thu hồi chứng chỉ SOP (Night Audit, thu ngân, duyệt giá dưới sàn)', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'HR.KEYROLE', module: 'HR', label: 'Vị trí then chốt: người phụ trách, người dự phòng đã đào tạo, cảnh báo thiếu dự phòng', smile: '-', roles: [MG, HRr], requiresAuditLog: true },
  { code: 'HR.ACTING', module: 'HR', label: 'Giao quyền thay có thời hạn (tự thu hồi khi hết hạn), thu hồi sớm', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'SM.GROUP.FOC', module: 'SM', label: 'Cho phòng-đêm miễn phí (FOC) của đoàn theo hợp đồng đại lý, thu hồi khi đoàn giảm phòng', smile: '-', roles: [MG, SA], requiresAuditLog: true },
  { code: 'SM.ATTRITION', module: 'SM', label: 'Điều khoản hụt phòng / ăn uống của đoàn, sự kiện (cam kết, % được hụt, giá phạt, mốc soát T-30 / T-14 / T-7), soát ngay', smile: '-', roles: [MG, SA], requiresAuditLog: true },
  { code: 'SM.ECONTRACT', module: 'SM', label: 'Hợp đồng điện tử với đại lý, công ty, nhà cung cấp: lập, gửi, tải bản đối tác đã ký số', smile: '-', roles: [SA, MG], requiresAuditLog: true },
  { code: 'SM.ECONTRACT.SIGN', module: 'SM', label: 'Tải bản hợp đồng điện tử đã ký số phía công ty (người đại diện / được uỷ quyền ký), huỷ hợp đồng điện tử', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'SM.REBATE', module: 'SM', label: 'Bậc thưởng sản lượng năm của hợp đồng đại lý, xem sản lượng phòng-đêm, trích trước thưởng (Nợ 521 / Có 3388)', smile: '-', roles: [MG, AC], requiresAuditLog: true },
  { code: 'HK.SPARES', module: 'HK', label: 'Phụ tùng thiết yếu theo thiết bị (mức tồn tối thiểu), nhà cung cấp bảo hành và thời gian phản hồi', smile: '-', roles: [HK, MG, ST] },
  { code: 'HR.LABOR.FORECAST', module: 'HR', label: 'Dự báo số người cần theo bộ phận 14 ngày tới, so với lịch phân ca', smile: '-', roles: [MG, HRr] },
  { code: 'HR.HEADCOUNT', module: 'HR', label: 'Định biên theo bộ phận, cảnh báo hợp đồng sắp hết hạn, BHXH', smile: '-', roles: [MG, HRr] },
  { code: 'HR.KPI', module: 'HR', label: 'Bảng KPI tháng theo bộ phận: xem, chốt để tính thưởng, huỷ chốt', smile: '-', roles: [MG, HRr], requiresAuditLog: true },
  { code: 'HR.SC', module: 'HR', label: 'Tính quỹ phí phục vụ (SC)', smile: 'Payroll', roles: [MG] },
  { code: 'HR.SC.APPROVE', module: 'HR', label: 'Duyệt chia quỹ SC (ghi sổ)', smile: 'Payroll', roles: [MG], sensitive: true },
  { code: 'PAY.COMPUTE', module: 'HR', label: 'Lập bảng lương, nhập thưởng', smile: 'Payroll', roles: [MG, AC, HRr] },
  { code: 'PAY.APPROVE', module: 'HR', label: 'Duyệt, chi, huỷ bảng lương', smile: 'Payroll', roles: [MG, AC], sensitive: true },
  { code: 'PAY.SETTINGS', module: 'HR', label: 'Tham số lương, thuế, bảo hiểm', smile: 'Payroll', roles: [AC, MG] },
  // Hệ thống
  { code: 'SYS.USER', module: 'SYS', label: 'Tài khoản, chức danh, khoá / mở tài khoản', smile: 'MOSecurity, CG_Security', roles: [], sensitive: true },
  { code: 'SYS.CONFIG', module: 'SYS', label: 'Cấu hình toàn bộ (gồm mọi nhóm cấu hình bên dưới)', smile: 'MOHotelConfig', roles: [MG] },
  { code: 'SYS.CONFIG.COMPANY', module: 'SYS', label: 'Cấu hình công ty, cơ sở, thuế, phí phục vụ, ký hiệu hoá đơn điện tử', smile: 'MOHotelConfig', roles: [MG, AC] },
  { code: 'SYS.CONFIG.ROOM', module: 'SYS', label: 'Cấu hình hạng phòng, phòng', smile: 'MOHotelConfig', roles: [MG] },
  { code: 'SYS.CONFIG.SALES', module: 'SYS', label: 'Cấu hình nguồn khách, phân khúc thị trường', smile: 'MOHotelConfig', roles: [MG, SA] },
  { code: 'SYS.CONFIG.FX', module: 'SYS', label: 'Nhập tỷ giá ngoại tệ', smile: 'MOHotelConfig', roles: [MG, AC] },
  { code: 'SYS.CONFIG.MSG', module: 'SYS', label: 'Mẫu tin nhắn, email gửi khách', smile: 'MOHotelConfig', roles: [MG, SA] },
  { code: 'SYS.AUDIT.EXCEPTION', module: 'SYS', label: 'Xem và giải trình ngoại lệ kiểm soát sau Night Audit (giá 0, nợ sau trả phòng, chia nhỏ giảm trừ)', smile: '-', roles: [MG, AC], requiresAuditLog: true },
  { code: 'SYS.LOCKDOWN', module: 'SYS', label: 'Khoá khẩn cấp toàn hệ thống khi có sự cố an ninh mạng (chỉ quản trị hệ thống)', smile: '-', roles: [], sensitive: true, requiresAuditLog: true },
  { code: 'SYS.SESSION', module: 'SYS', label: 'Xem và thu hồi phiên đăng nhập trên thiết bị của nhân viên (máy mất, nghỉ việc)', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'SYS.SECURITY', module: 'SYS', label: 'Xem và xử lý cảnh báo bất thường (đăng nhập lạ, huỷ / hoàn dồn dập, xuất dữ liệu ngoài giờ)', smile: '-', roles: [MG], sensitive: true },
  { code: 'SYS.ANNOUNCE', module: 'SYS', label: 'Phát thông báo ra loa theo bộ phận: gõ nội dung, hẹn giờ, đọc lặp, khẩn; xem nhật ký loa đã nhận', smile: '-', roles: [MG, FO] },
  { code: 'SYS.SPEAKER', module: 'SYS', label: 'Ghép, sửa, thu hồi máy loa thông báo; bật tắt đọc tự động việc mới theo từng loại', smile: '-', roles: [MG], sensitive: true },
  { code: 'SYS.PRIVACY.REQUEST', module: 'SYS', label: 'Ghi nhận và xử lý yêu cầu của khách về dữ liệu cá nhân (xoá, xem, rút đồng ý) trong 72 giờ', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'BI.BRIEFING', module: 'BO', label: 'Bản tin điều hành buổi sáng toàn chuỗi; đặt chỉ tiêu doanh thu tháng', smile: '-', roles: [MG, AC] },
  { code: 'BI.EXPLORE', module: 'BO', label: 'Bảng điều hành nhiều chiều: chuỗi, pháp nhân, cơ sở, trung tâm lợi nhuận, kênh (số tổng hợp, không dữ liệu khách)', smile: '-', roles: [MG, AC] },
  { code: 'SYS.COMPLIANCE', module: 'SYS', label: 'Giấy phép (PCCC, ANTT, ATTP, nước), bảo hiểm, hợp đồng bảo trì và cảnh báo sắp hết hạn', smile: '-', roles: [MG, AC] },
  { code: 'SYS.AI.APPROVE', module: 'SYS', label: 'Duyệt thao tác trợ lý AI xin làm (ghi, sửa tiền, đổi giá, huỷ, xuất dữ liệu)', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'SYS.PRIVACY', module: 'SYS', label: 'Ẩn danh dữ liệu khách (luật bảo vệ dữ liệu cá nhân)', smile: '-', roles: [MG], sensitive: true },
  // Phase 129–132
  { code: 'TAX.CALENDAR', module: 'BO', label: 'Lịch nộp thuế, BHXH, báo cáo tài chính của pháp nhân: hoàn tất kỳ phải ghi số biên nhận, sửa hạn khi luật đổi', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'SM.LOYALTY', module: 'SM', label: 'Chương trình điểm thưởng: tỷ lệ tích theo bộ phận của cơ sở, tra ví điểm của khách', smile: '-', roles: [MG] },
  { code: 'FIN.LOYALTY', module: 'BO', label: 'Nợ phải trả điểm thưởng, bù trừ điểm giữa các cơ sở, ghi sổ tích điểm', smile: '-', roles: [AC, MG] },
  { code: 'LOY.VELOCITY', module: 'BO', label: 'Duyệt điểm thưởng bị giữ vì vượt trần tích điểm trong ngày; cho dùng điểm vượt trần ngày', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'SYS.INTEGRATION', module: 'SYS', label: 'Bảng sức khoẻ kết nối (hoá đơn điện tử, webhook, VietQR, khoá, tạm trú, OTA): chạy lại hàng đợi, xử lý sự cố', smile: '-', roles: [MG], sensitive: true },
  { code: 'SEC.LIABILITY.READ', module: 'SYS', label: 'Xem toàn văn hồ sơ sự cố khách đã niêm phong (y tế, nhân chứng, camera, tệp đính kèm); mỗi lần xem ghi nhật ký', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'SM.AFFILIATE', module: 'SM', label: 'Cộng tác viên giới thiệu khách: khai báo, mã giới thiệu, tỷ lệ hoa hồng', smile: '-', roles: [SA, MG] },
  { code: 'PC.PRICE.CEILING', module: 'BO', label: 'Giá trần mua theo hợp đồng / bảng giá nhà cung cấp', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'PC.PRICE.OVERRIDE', module: 'BO', label: 'Duyệt giá mua vượt trần hoặc tăng bất thường so với bình quân 90 ngày (quản trị hệ thống, kế toán trưởng)', smile: '-', roles: [], sensitive: true, requiresAuditLog: true },
  { code: 'GL.YEAR.CLOSE', module: 'BO', label: 'Khoá sổ năm tài chính, chốt số dư đầu năm sau (quản trị hệ thống, kế toán trưởng)', smile: '-', roles: [], sensitive: true, requiresAuditLog: true },
  { code: 'HK.ENV', module: 'HK', label: 'Môi trường: nhật ký trạm xử lý nước thải (lưu lượng, pH, COD, TSS, hoá chất), xử lý vượt chuẩn, chứng từ chất thải nguy hại', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'HR.TIP', module: 'HR', label: 'Ghi tip điện tử của khách (thẻ, VietQR, chuyển khoản) vào quỹ tip; huỷ dòng chưa chia', smile: '-', roles: [MG, AC], requiresAuditLog: true },
  { code: 'IV.REBALANCE', module: 'BO', label: 'Đề xuất, xác nhận điều chuyển hàng giữa các cơ sở cùng cụm trước khi mua ngoài; mua ngoài khi cụm còn hàng (ghi lý do)', smile: '-', roles: [ST, AC, MG], requiresAuditLog: true },
  { code: 'AR.FX', module: 'BO', label: 'Công nợ ngoại tệ: chuyển hoá đơn công nợ sang ngoại tệ, xem đánh giá lại tỷ giá cuối kỳ (lãi lỗ tỷ giá khi thu tự ghi)', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'SM.REVIEW.RECOVERY', module: 'SM', label: 'Khôi phục khách đánh giá thấp: nhận cảnh báo 30 phút, ghi đã liên hệ, đã xử lý', smile: '-', roles: [MG, FO, SA], requiresAuditLog: true },
  { code: 'POS.PACKAGE.REDEEM', module: 'POS', label: 'Ghi đã phục vụ quyền dùng trong gói của khách ở cơ sở anh em (spa, ăn uống, đưa đón)', smile: '-', roles: [SPA, FNB, FO, MG], requiresAuditLog: true },
  { code: 'SYS.FINOPS', module: 'SYS', label: 'Chi phí hạ tầng: nhập hoá đơn máy chủ, lưu trữ; xem dung lượng, chi phí mỗi phòng; chạy nén ảnh, chuyển kho lạnh', smile: '-', roles: [], sensitive: true, requiresAuditLog: true },
  { code: 'SYS.MAINTENANCE', module: 'SYS', label: 'Lên lịch bảo trì: báo trước 30 phút, trong giờ bảo trì mọi người chỉ xem được; kết thúc sớm, gia hạn, huỷ', smile: '-', roles: [], sensitive: true, requiresAuditLog: true },
  { code: 'PC.SPEC', module: 'BO', label: 'Danh mục quy chuẩn thương hiệu: thêm, sửa (phiên bản mới), ngừng quy chuẩn đồ vải, nội thất, vật liệu, thiết bị, cây cảnh; gắn mặt hàng kho với quy chuẩn', smile: '-', roles: [], requiresAuditLog: true },
  { code: 'PC.SPEC.WAIVE', module: 'BO', label: 'Duyệt yêu cầu mua cho dự án cải tạo có mặt hàng lệch quy chuẩn thương hiệu', smile: '-', roles: [], sensitive: true, requiresAuditLog: true },
  { code: 'RM.SEGMENT', module: 'FO', label: 'Lợi nhuận góp theo phân khúc khách: doanh thu phòng trừ khuyến mãi, hoa hồng, chi phí biến đổi mỗi đêm phòng', smile: '-', roles: [MG, AC, SA] },
  { code: 'HK.LOSTFOUND.SAFE', module: 'HK', label: 'Đồ thất lạc giá trị cao: niêm phong cất két, mở niêm phong, trả khách / gửi chuyển phát có đối chiếu giấy tờ', smile: '-', roles: [FO, MG], sensitive: true, requiresAuditLog: true },
  { code: 'FIN.VOUCHER', module: 'BO', label: 'Phiếu quà tặng: xem nợ phiếu, phiếu hết hạn đã ghi nhận thu nhập; khôi phục phiếu hết hạn (đảo bút toán thu nhập)', smile: '-', roles: [AC, MG], sensitive: true, requiresAuditLog: true },
  { code: 'FIN.WORKING_CAPITAL', module: 'BO', label: 'Vốn lưu động theo pháp nhân: số ngày thu tiền (DSO), tồn kho (DIO), trả tiền (DPO), chu kỳ tiền mặt (CCC), cảnh báo', smile: '-', roles: [AC, MG] },
  { code: 'GOV.RISK', module: 'BO', label: 'Sổ rủi ro doanh nghiệp và bản đồ nhiệt (khả năng × ảnh hưởng) theo cơ sở, pháp nhân', smile: '-', roles: [MG, AC] },
  { code: 'GOV.RISK.EDIT', module: 'BO', label: 'Ghi rủi ro nhập tay, rà soát, đóng rủi ro', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'FIN.PROFIT_SHARE', module: 'BO', label: 'Chia lợi nhuận hợp đồng BCC / liên doanh / quản lý: xem hợp đồng, thác chia tạm tính (doanh thu → GOP → phí quản lý → quỹ FF&E → phần các bên), bảng chia đã chốt', smile: '-', roles: [AC, MG] },
  { code: 'FIN.PROFIT_SHARE.EDIT', module: 'BO', label: 'Lập, kết thúc hợp đồng chia lợi nhuận; chốt bảng chia kỳ đã khoá sổ, huỷ bảng chia có lý do', smile: '-', roles: [AC], sensitive: true, requiresAuditLog: true },
  { code: 'HK.LOCK', module: 'HK', label: 'Khoá cửa thông minh: khai khoá theo phòng, nhập pin / tín hiệu, xử lý xong lỗi khoá để phòng được xếp lại', smile: '-', roles: [HK, MG], requiresAuditLog: true },
  { code: 'HK.ROOMCHECK', module: 'HK', label: 'Kiểm tra phòng trước khi dọn: chụp ảnh, quay video ngay trên trang; báo lỗi phòng bằng ảnh (tự mở phiếu kỹ thuật); xem ảnh, video của phòng', smile: '-', roles: [HK, MG] },
  { code: 'HK.ROOMCHECK.CONFIG', module: 'HK', label: 'Cài đặt kiểm tra phòng trước khi dọn (tắt, tuỳ chọn, bắt buộc với phòng vừa trả) và số ngày giữ video', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'TAX.PROVISION', module: 'BO', label: 'Dự phòng thuế: GTGT phải nộp từng kỳ, TNDN tạm tính luỹ kế, khoản điều chỉnh chi phí không được trừ, giữ tiền nộp thuế trong dòng tiền 13 tuần', smile: '-', roles: [AC, MG], requiresAuditLog: true },
  { code: 'PROP.READINESS', module: 'SYS', label: 'Danh mục sẵn sàng khai trương cơ sở mới: đánh dấu xong kèm bằng chứng (giấy phép, PCCC, ANTT, VSATTP, chạy thử PMS / OTA / VietQR); quản trị toàn chuỗi ký', smile: '-', roles: [MG, AC, HRr], requiresAuditLog: true },
  { code: 'RM.RAMP', module: 'FO', label: 'Mở bán dần sau khai trương: giai đoạn phần trăm phòng được bán mỗi đêm (30% → 60% → 100%)', smile: '-', roles: [MG], requiresAuditLog: true },
  { code: 'HR.PREOPENING', module: 'HR', label: 'Kế hoạch tuyển dụng trước khai trương theo bộ phận và mốc cần đủ người', smile: '-', roles: [MG, HRr], requiresAuditLog: true },
  { code: 'FA.CAPEX.RETENTION', module: 'BO', label: 'Trả tiền giữ lại bảo hành công trình cho nhà thầu (qua hạn bảo hành, không còn lỗi mở)', smile: '-', roles: [MG, AC], sensitive: true, requiresAuditLog: true },
  { code: 'FO.INBOX', module: 'FO', label: 'Hộp thư khách: đọc, trả lời tin Zalo OA / WhatsApp / chat web, gắn hồ sơ khách, xem phòng trống', smile: '-', roles: [FO, SA, MG], requiresAuditLog: true },
  { code: 'FO.SOFTHOLD', module: 'FO', label: 'Giữ phòng 15 phút kèm mã VietQR đặt cọc, nhả phòng giữ sớm', smile: '-', roles: [FO, SA, MG], requiresAuditLog: true },
  { code: 'FO.PREARRIVAL', module: 'FO', label: 'Nhận phòng trước: gửi lại liên kết, xem khách tự khai giấy tờ, giờ đến, xe đón, spa', smile: '-', roles: [FO, MG], requiresAuditLog: true },
  { code: 'SM.WINBACK', module: 'SM', label: 'Mời khách cũ quay lại đặt trực tiếp: bật chương trình, chọn khuyến mãi, xem tỉ lệ đổi mã', smile: '-', roles: [SA, MG], requiresAuditLog: true },
  { code: 'HSE.CERT', module: 'HR', label: 'Giấy khám sức khoẻ, thẻ tập huấn an toàn thực phẩm, chứng chỉ PCCC / cứu hộ / sơ cứu của nhân viên; cảnh báo trước khi hết hạn', smile: '-', roles: [MG, HRr], requiresAuditLog: true },
  { code: 'HSE.SAFETY', module: 'HR', label: 'Người trực an toàn theo ca (PCCC, cứu hộ, sơ cứu): số người có chứng chỉ mỗi ca, sổ diễn tập', smile: '-', roles: [MG, HRr], requiresAuditLog: true },
  { code: 'HSE.CHEM', module: 'HK', label: 'Phiếu an toàn hoá chất (SDS) và cấp phát đồ bảo hộ cho nhân viên giặt là, buồng phòng, kỹ thuật, xưởng nước', smile: '-', roles: [MG, HK, ST], requiresAuditLog: true },
  { code: 'HSE.INCIDENT', module: 'HR', label: 'Sổ tai nạn lao động và sự cố suýt xảy ra: điều tra nguyên nhân gốc, hành động khắc phục, việc theo quy định, báo cáo 6 tháng / năm', smile: '-', roles: [MG, HRr], sensitive: true, requiresAuditLog: true },
  // Bộ AI (13/12/2026): ảnh giấy tờ chỉ gửi AI khi máy không đọc được QR / MRZ, tắt mặc định, bật theo cơ sở
  { code: 'AI.OCR', module: 'FO', label: 'Đọc CCCD / hộ chiếu / thị thực bằng AI khi máy không đọc được mã QR / MRZ (gửi ảnh cho nhà cung cấp AI, cần khách đồng ý, không lưu ảnh)', smile: '-', roles: [FO, MG], sensitive: true, requiresAuditLog: true },
  { code: 'AI.SETTINGS', module: 'SYS', label: 'Cài đặt AI theo cơ sở: bật tắt từng tính năng, giới hạn token mỗi ngày, tắt khẩn cấp; xem mức dùng', smile: '-', roles: [MG], sensitive: true, requiresAuditLog: true },
  { code: 'AI.COPILOT', module: 'BO', label: 'Trợ lý AI điều hành (Ctrl+J): hỏi số liệu bằng tiếng Việt; AI chỉ đọc dữ liệu tài khoản được xem, gửi số liệu cho nhà cung cấp AI, tên khách rút thành chữ cái đầu', smile: '-', roles: [MG, AC], requiresAuditLog: true },
];

export type PermCode = string;

/** SYS.CONFIG là quyền gộp: ai có SYS.CONFIG thì có mọi nhóm SYS.CONFIG.* (chức danh cũ không mất quyền) */
export const permImplies = (held: string, wanted: string) => held === wanted || (held === 'SYS.CONFIG' && wanted.startsWith('SYS.CONFIG.'));
export const PERM_CODES = new Set(PERMISSIONS.map((p) => p.code));

/** Quyền mặc định của một vai trò */
export function roleDefaultPerms(role: RoleCode): string[] {
  if (role === 'ADMIN') return PERMISSIONS.map((p) => p.code);
  return PERMISSIONS.filter((p) => p.roles.includes(role)).map((p) => p.code);
}

export interface PositionTemplate {
  code: string;
  name: string;
  department: string; // nhóm bộ phận như danh sách vị trí của Smile
  roles: RoleCode[];
  /** Quyền chi tiết; '*:<MODULE>' = mọi quyền của phân hệ; '-CODE' = bỏ quyền đó */
  perms: string[];
}

/** Mở rộng danh sách quyền của chức danh mẫu */
export function expandPerms(spec: string[]): string[] {
  const out = new Set<string>();
  for (const s of spec) {
    if (s.startsWith('*:')) PERMISSIONS.filter((p) => p.module === s.slice(2)).forEach((p) => out.add(p.code));
    else if (s.startsWith('@')) roleDefaultPerms(s.slice(1) as RoleCode).forEach((c) => out.add(c));
    else if (!s.startsWith('-')) out.add(s);
  }
  for (const s of spec) if (s.startsWith('-')) out.delete(s.slice(1));
  return [...out].filter((c) => PERM_CODES.has(c));
}

/**
 * Chức danh mẫu theo danh sách vị trí và bảng phân quyền Smile, rút gọn cho chuỗi 5 cơ sở.
 * '@ROLE' = toàn bộ quyền mặc định của vai trò đó.
 */
export const POSITION_TEMPLATES: PositionTemplate[] = [
  // Ban giám đốc
  { code: 'GM', name: 'Giám đốc điều hành', department: 'Ban giám đốc', roles: ['MANAGER'], perms: ['@MANAGER', 'GL.PERIOD.REOPEN'] },
  { code: 'DGM-OP', name: 'Phó giám đốc điều hành', department: 'Ban giám đốc', roles: ['MANAGER'], perms: ['@MANAGER', '-PAY.APPROVE', '-HR.SC.APPROVE'] },
  { code: 'DGM-RDD', name: 'Phó giám đốc lưu trú', department: 'Ban giám đốc', roles: ['MANAGER'], perms: ['*:FO', '*:CH', '*:HK', 'SM.RATE', 'PC.REQUEST', 'PC.APPROVE', '-CH.REBATE'] },
  { code: 'DGM-FB', name: 'Phó giám đốc ẩm thực', department: 'Ban giám đốc', roles: ['MANAGER'], perms: ['*:POS', 'CH.POST', 'CH.PAYMENT', 'PC.REQUEST', 'PC.APPROVE', 'SM.EVENT', 'SM.EVENT.TASK'] },
  { code: 'DGM-HR', name: 'Phó giám đốc nhân sự', department: 'Ban giám đốc', roles: ['MANAGER', 'HR'], perms: ['*:HR', '-PAY.SETTINGS'] },
  { code: 'BOD-VIEW', name: 'Hội đồng quản trị (chỉ xem)', department: 'Ban giám đốc', roles: ['VIEWER'], perms: [] },
  { code: 'LEGAL', name: 'Pháp chế, tuân thủ', department: 'Ban giám đốc', roles: ['VIEWER'], perms: ['SEC.LIABILITY.READ'] },
  // Kinh doanh
  { code: 'DOS', name: 'Giám đốc kinh doanh', department: 'Kinh doanh', roles: ['SALES'], perms: ['*:SM', '-SM.COMMISSION', 'FO.RES.NEW', 'FO.RES.EDIT', 'FO.RES.RATE', 'FO.RES.CANCEL', 'FO.GUEST.EDIT', 'FO.GUEST.PREF', 'AR.ACCOUNT', 'SYS.CONFIG.SALES', 'SYS.CONFIG.MSG'] },
  { code: 'SALES-EXEC', name: 'Nhân viên kinh doanh', department: 'Kinh doanh', roles: ['SALES'], perms: ['SM.AGENT', 'SM.CONTRACT', 'SM.ECONTRACT', 'SM.EVENT', 'SM.EVENT.TASK', 'FO.RES.NEW', 'FO.RES.EDIT', 'FO.GUEST.EDIT', 'FO.GUEST.PREF', 'FO.INBOX', 'FO.SOFTHOLD', 'SM.WINBACK'] },
  { code: 'SALES-ONLINE', name: 'Kinh doanh online (OTA, giá)', department: 'Kinh doanh', roles: ['SALES'], perms: ['SM.RATE', 'SM.CONTRACT', 'FO.RES.NEW', 'FO.RES.EDIT', 'FO.RES.CANCEL'] },
  { code: 'RSVN', name: 'Nhân viên đặt phòng', department: 'Kinh doanh', roles: ['SALES', 'FRONT_OFFICE'], perms: ['FO.RES.NEW', 'FO.RES.EDIT', 'FO.RES.CANCEL', 'FO.RES.REINSTATE', 'FO.GUEST.EDIT', 'FO.GUEST.PREF', 'CH.PAYMENT', 'FO.INBOX', 'FO.SOFTHOLD'] },
  // Lễ tân
  { code: 'FOM', name: 'Trưởng bộ phận lễ tân', department: 'Lễ tân', roles: ['FRONT_OFFICE', 'MANAGER'], perms: ['*:FO', '*:CH', 'HK.STATUS', 'HK.ASSIGN', 'HK.OOO', 'HK.LOSTFOUND', 'HK.LOSTFOUND.SAFE', 'SM.RATE', 'AR.TRANSFER', 'PC.REQUEST', '-CH.REBATE'] },
  { code: 'FO-SUP', name: 'Giám sát lễ tân', department: 'Lễ tân', roles: ['FRONT_OFFICE'], perms: ['*:FO', '-RM.OVERBOOK.LIMIT', '-FO.RES.RATE.FLOOR', '*:CH', '-FO.CHECKOUT.UNDO', '-CH.REBATE', '-CH.EINVOICE.ADJUST', 'HK.STATUS', 'HK.LOSTFOUND', 'HK.LOSTFOUND.SAFE', 'AR.TRANSFER'] },
  { code: 'GSA', name: 'Nhân viên lễ tân', department: 'Lễ tân', roles: ['FRONT_OFFICE'], perms: ['FO.RES.NEW', 'FO.RES.EDIT', 'FO.CHECKIN', 'FO.CHECKOUT', 'FO.GUEST.EDIT', 'FO.GUEST.PREF', 'FO.RESIDENCE', 'CH.POST', 'CH.PAYMENT', 'CH.CLOSE', 'CH.EINVOICE', 'HK.STATUS', 'HK.LOSTFOUND', 'PC.REQUEST', 'FO.INBOX', 'FO.SOFTHOLD', 'FO.PREARRIVAL', 'AI.OCR'] },
  { code: 'NIGHT-AUDIT', name: 'Kiểm toán đêm', department: 'Lễ tân', roles: ['FRONT_OFFICE'], perms: ['FO.NA', 'FO.CHECKIN', 'FO.CHECKOUT', 'FO.RES.EDIT', 'CH.POST', 'CH.PAYMENT', 'CH.CLOSE', 'CH.EINVOICE', 'CH.VOID'] },
  { code: 'CONCIERGE', name: 'Hành lý, concierge', department: 'Lễ tân', roles: ['FRONT_OFFICE'], perms: ['HK.LOSTFOUND', 'FO.RES.EDIT', 'HK.VALET'] },
  // Buồng phòng, kỹ thuật
  { code: 'EHK', name: 'Trưởng bộ phận buồng', department: 'Buồng phòng', roles: ['HOUSEKEEPING', 'MANAGER'], perms: ['*:HK', 'FO.RES.EDIT', 'PC.REQUEST'] },
  { code: 'HK-SUP', name: 'Giám sát buồng', department: 'Buồng phòng', roles: ['HOUSEKEEPING'], perms: ['HK.STATUS', 'HK.LOSTFOUND', 'PC.REQUEST', 'HK.CHECKOUT.INSPECT', 'HK.MINIBAR', 'SYS.ANNOUNCE', 'HK.VALET', 'IV.LAUNDRY', 'HSE.CHEM', 'HK.ROOMCHECK'] },
  { code: 'RA', name: 'Nhân viên buồng', department: 'Buồng phòng', roles: ['HOUSEKEEPING'], perms: ['HK.STATUS', 'HK.LOSTFOUND', 'HK.CHECKOUT.INSPECT', 'HK.MINIBAR', 'HK.ROOMCHECK'] },
  { code: 'ENG', name: 'Kỹ thuật', department: 'Kỹ thuật', roles: ['HOUSEKEEPING'], perms: ['HK.STATUS', 'PC.REQUEST', 'HK.INSPECT', 'HK.MAINT', 'HK.SPARES', 'HK.ENV', 'HK.LOCK', 'HSE.CHEM', 'HK.ROOMCHECK'] },
  // Nhà hàng, spa
  { code: 'FBM', name: 'Trưởng bộ phận nhà hàng', department: 'Ẩm thực', roles: ['FNB', 'MANAGER'], perms: ['*:POS', '-SPA.BOOK', '-SPA.CONFIG', 'CH.POST', 'CH.PAYMENT', 'PC.REQUEST', 'SM.EVENT', 'SM.EVENT.TASK'] },
  { code: 'FB-SUP', name: 'Giám sát nhà hàng, bar', department: 'Ẩm thực', roles: ['FNB'], perms: ['POS.ORDER', 'POS.DISCOUNT', 'POS.VOID', 'POS.REOPEN', 'POS.SPLIT', 'POS.PAY', 'POS.SHIFT', 'PC.REQUEST', 'SYS.ANNOUNCE', 'FO.GUEST.PREF'] },
  { code: 'FB-CASHIER', name: 'Thu ngân nhà hàng', department: 'Ẩm thực', roles: ['FNB'], perms: ['POS.ORDER', 'POS.SPLIT', 'POS.PAY', 'POS.SHIFT', 'CH.POST', 'CH.PAYMENT', 'CH.EINVOICE'] },
  { code: 'WAITER', name: 'Phục vụ', department: 'Ẩm thực', roles: ['FNB'], perms: ['POS.ORDER'] },
  { code: 'CHEF', name: 'Bếp trưởng', department: 'Ẩm thực', roles: ['FNB'], perms: ['POS.ORDER', 'PC.REQUEST', 'POS.FOODCOST'] },
  { code: 'SPA-MGR', name: 'Quản lý spa', department: 'Spa', roles: ['SPA', 'MANAGER'], perms: ['SPA.BOOK', 'SPA.CONFIG', 'POS.SHIFT', 'CH.POST', 'CH.PAYMENT', 'CH.CLOSE', 'CH.EINVOICE', 'PC.REQUEST', 'FO.GUEST.PREF', 'POS.PACKAGE.REDEEM'] },
  { code: 'SPA-RECEP', name: 'Lễ tân spa', department: 'Spa', roles: ['SPA'], perms: ['SPA.BOOK', 'POS.SHIFT', 'CH.POST', 'CH.PAYMENT', 'CH.CLOSE', 'CH.EINVOICE', 'FO.GUEST.PREF', 'POS.PACKAGE.REDEEM'] },
  { code: 'THERAPIST', name: 'Kỹ thuật viên spa', department: 'Spa', roles: ['SPA'], perms: ['SPA.BOOK'] },
  // Kế toán
  { code: 'FC', name: 'Kế toán trưởng', department: 'Kế toán', roles: ['ACCOUNTANT', 'MANAGER'], perms: ['*:BO', '*:CH', 'FO.NA', 'SM.COMMISSION', 'PAY.APPROVE', 'PAY.SETTINGS', 'PAY.COMPUTE', 'HR.SC', 'HR.SC.APPROVE', 'SYS.CONFIG.COMPANY', 'SYS.CONFIG.FX'] },
  { code: 'GA', name: 'Kế toán tổng hợp', department: 'Kế toán', roles: ['ACCOUNTANT'], perms: ['GL.JV', 'GL.REVERSE', 'GL.COA', 'GL.PERIOD', 'TAX.VAT', 'AP.INVOICE', 'AP.PAYMENT', 'AR.PAYMENT', 'FA.DEPRECIATION'] },
  { code: 'AR', name: 'Kế toán công nợ phải thu', department: 'Kế toán', roles: ['ACCOUNTANT'], perms: ['AR.ACCOUNT', 'AR.PAYMENT', 'AR.TRANSFER', 'AR.DUNNING', 'AR.FX', 'AR.ALLOTMENT', 'CH.PAYMENT', 'CH.EINVOICE', 'SM.COMMISSION'] },
  { code: 'AP', name: 'Kế toán công nợ phải trả', department: 'Kế toán', roles: ['ACCOUNTANT'], perms: ['AP.VENDOR', 'AP.INVOICE', 'AP.PAYMENT'] },
  { code: 'IA', name: 'Kế toán doanh thu (kiểm soát thu)', department: 'Kế toán', roles: ['ACCOUNTANT'], perms: ['FO.NA', 'CH.VOID', 'CH.REBATE', 'CH.TRANSFER', 'CH.EINVOICE', 'CH.EINVOICE.ADJUST'] },
  { code: 'GC', name: 'Thủ quỹ', department: 'Kế toán', roles: ['ACCOUNTANT'], perms: ['CH.PAYMENT', 'POS.SHIFT', 'AR.PAYMENT', 'AP.PAYMENT'] },
  { code: 'COST', name: 'Kế toán giá thành, kho', department: 'Kế toán', roles: ['ACCOUNTANT', 'STOREKEEPER'], perms: ['IV.ITEM', 'IV.DOC', 'PC.RECEIVE', 'IV.PACKAGING'] },
  { code: 'FA', name: 'Kế toán tài sản, công cụ', department: 'Kế toán', roles: ['ACCOUNTANT'], perms: ['FA.ASSET', 'FA.DEPRECIATION', 'FA.TRANSFER', 'GL.JV'] },
  { code: 'PAYROLL', name: 'Kế toán lương', department: 'Kế toán', roles: ['ACCOUNTANT', 'HR'], perms: ['PAY.COMPUTE', 'HR.TIMESHEET', 'HR.SC', 'HR.TIP'] },
  { code: 'PUR', name: 'Nhân viên mua hàng', department: 'Kế toán', roles: ['ACCOUNTANT'], perms: ['PC.ORDER', 'PC.REQUEST', 'AP.VENDOR', 'PC.FREIGHT'] },
  { code: 'STORE', name: 'Thủ kho', department: 'Kế toán', roles: ['STOREKEEPER'], perms: ['IV.DOC', 'PC.RECEIVE', 'PC.REQUEST', 'IV.PRODUCTION', 'IV.CONTAINER', 'IV.REORDER', 'IV.REBALANCE', 'IV.LAUNDRY', 'IV.WATER.TRACE', 'HSE.CHEM', 'IV.PACKAGING'] },
  // Nhân sự
  { code: 'HRM', name: 'Trưởng bộ phận nhân sự', department: 'Nhân sự', roles: ['HR'], perms: ['*:HR', '-PAY.APPROVE', '-PAY.SETTINGS', '-HR.SC.APPROVE', '-HR.TIMESHEET.UNLOCK', '-HR.ACTING'] },
  { code: 'HR-OFFICER', name: 'Chuyên viên nhân sự', department: 'Nhân sự', roles: ['HR'], perms: ['HR.EMPLOYEE', 'HR.EMPLOYEE.PII', 'HR.ROSTER', 'HR.ATTENDANCE', 'HR.KEYROLE', 'HR.PREOPENING', 'HSE.CERT', 'HSE.SAFETY', 'HSE.INCIDENT'] },
  // CNTT
  { code: 'ITM', name: 'Trưởng bộ phận CNTT', department: 'CNTT', roles: ['VIEWER'], perms: ['SYS.USER', 'SYS.SESSION', 'SYS.CONFIG.MSG', 'SYS.CONFIG.ROOM'] },
];

const LEAN = 'Bộ gọn (kiêm nhiệm)';

/**
 * Bộ chức danh gọn cho chuỗi boutique một pháp nhân: 10 chức danh kiêm nhiệm thay cho 41 chức danh Smile.
 * Một người gán được nhiều cơ sở (lễ tân Le Boutique trực luôn Le Jardin); kiểm toán đêm do lễ tân ca đêm làm.
 * Vẫn giữ kiểm soát chéo: người thu tiền không tự huỷ / giảm giá / mở lại bill (Quản lý cơ sở duyệt),
 * kế toán không thu tiền mặt, lương qua ba người (nhân sự lập, kế toán tính, giám đốc duyệt).
 */
export const LEAN_POSITION_TEMPLATES: PositionTemplate[] = [
  // Văn phòng chung (gán toàn chuỗi)
  { code: 'GD-CHUOI', name: 'Giám đốc chuỗi', department: LEAN, roles: ['MANAGER'], perms: ['@MANAGER', 'GL.PERIOD.REOPEN'] },
  { code: 'KTT', name: 'Kế toán trưởng (kiêm thuế, duyệt chi)', department: LEAN, roles: ['ACCOUNTANT', 'MANAGER'], perms: ['*:BO', '-GL.PERIOD.REOPEN', 'CH.VOID', 'CH.REBATE', 'CH.TRANSFER', 'CH.EINVOICE', 'CH.EINVOICE.ADJUST', 'FO.NA', 'SM.COMMISSION', 'PAY.COMPUTE', 'PAY.SETTINGS', 'HR.SC', 'SYS.CONFIG.COMPANY', 'SYS.CONFIG.FX'] },
  { code: 'KTV-TH', name: 'Kế toán viên tổng hợp (công nợ, kho, mua hàng, tài sản, lương)', department: LEAN, roles: ['ACCOUNTANT', 'STOREKEEPER'], perms: ['*:BO', '-GL.PERIOD', '-GL.PERIOD.REOPEN', '-GL.YEAR.CLOSE', '-PC.APPROVE', '-PC.PRICE.OVERRIDE', '-TAX.VAT', 'SM.COMMISSION', 'PAY.COMPUTE', 'HR.TIMESHEET', 'HR.SC'] },
  { code: 'NS-HC', name: 'Nhân sự kiêm hành chính', department: LEAN, roles: ['HR'], perms: ['*:HR', '-PAY.APPROVE', '-PAY.SETTINGS', '-HR.SC.APPROVE', '-HR.TIMESHEET.UNLOCK', 'PC.REQUEST', 'HSE.CERT', 'HSE.SAFETY', 'HSE.INCIDENT'] },
  { code: 'KD-DP', name: 'Kinh doanh kiêm đặt phòng, online', department: LEAN, roles: ['SALES', 'FRONT_OFFICE'], perms: ['*:SM', '-SM.COMMISSION', 'FO.RES.NEW', 'FO.RES.EDIT', 'FO.RES.RATE', 'FO.RES.CANCEL', 'FO.RES.REINSTATE', 'FO.GUEST.EDIT', 'FO.GUEST.PREF', 'AR.ACCOUNT', 'CH.PAYMENT'] },
  // Tại cơ sở (gán theo cơ sở; một người gán được nhiều cơ sở)
  { code: 'QL-CS', name: 'Quản lý cơ sở (kiêm trưởng lễ tân, buồng, nhà hàng)', department: LEAN, roles: ['MANAGER'], perms: ['*:FO', '*:CH', '*:HK', '*:POS', '-CH.REBATE', 'SM.RATE', 'SM.EVENT', 'SM.EVENT.TASK', 'AR.TRANSFER', 'PC.REQUEST', 'PC.APPROVE', 'HR.ROSTER', 'HR.ATTENDANCE', 'HR.LEAVE.APPROVE'] },
  { code: 'LT-DN', name: 'Lễ tân đa năng (đặt phòng, thu ngân, kiểm toán đêm)', department: LEAN, roles: ['FRONT_OFFICE'], perms: ['FO.RES.NEW', 'FO.RES.EDIT', 'FO.RES.REINSTATE', 'FO.CHECKIN', 'FO.CHECKOUT', 'FO.GUEST.EDIT', 'FO.GUEST.PREF', 'FO.RESIDENCE', 'AI.OCR', 'FO.NA', 'CH.POST', 'CH.PAYMENT', 'CH.CLOSE', 'CH.EINVOICE', 'CH.TRANSFER', 'AR.TRANSFER', 'HK.STATUS', 'HK.ASSIGN', 'HK.LOSTFOUND', 'SPA.BOOK', 'POS.ORDER', 'POS.SPLIT', 'POS.PAY', 'POS.SHIFT', 'POS.VOUCHER', 'PC.REQUEST', 'FO.TRANSFER'] },
  { code: 'BP-KT', name: 'Buồng phòng kiêm kỹ thuật', department: LEAN, roles: ['HOUSEKEEPING'], perms: ['HK.STATUS', 'HK.LOSTFOUND', 'PC.REQUEST', 'HK.CHECKOUT.INSPECT', 'HK.MINIBAR', 'HSE.CHEM', 'HK.ROOMCHECK'] },
  { code: 'NH-DN', name: 'Nhà hàng đa năng (phục vụ kiêm thu ngân, bar)', department: LEAN, roles: ['FNB'], perms: ['POS.ORDER', 'POS.SPLIT', 'POS.PAY', 'POS.SHIFT', 'POS.VOUCHER', 'CH.POST', 'CH.PAYMENT', 'CH.EINVOICE', 'PC.REQUEST'] },
  { code: 'SPA-DN', name: 'Spa đa năng (lễ tân spa kiêm kỹ thuật viên)', department: LEAN, roles: ['SPA'], perms: ['SPA.BOOK', 'POS.SHIFT', 'POS.VOUCHER', 'CH.POST', 'CH.PAYMENT', 'CH.CLOSE', 'CH.EINVOICE', 'PC.REQUEST', 'FO.GUEST.PREF', 'POS.PACKAGE.REDEEM'] },
];

export type TemplateSet = 'smile' | 'lean';
export const TEMPLATE_SETS: Record<TemplateSet, PositionTemplate[]> = { smile: POSITION_TEMPLATES, lean: LEAN_POSITION_TEMPLATES };


/* ------------------------------------------------------------------ Kiểm soát hai người (maker-checker) */

/** Thao tác bắt buộc người duyệt khác người làm, kể cả khi một người kiêm nhiều chức danh. */
export const MAKER_CHECKER_ACTIONS = {
  FOLIO_CHARGE_VOID: 'Huỷ dòng phí trên folio',
  PAYMENT_REFUND: 'Hoàn tiền cho khách',
  RATE_OVERRIDE_EXCEED_THRESHOLD: 'Đổi giá vượt ngưỡng cho phép',
  GL_ENTRY_REVERSE: 'Đảo chứng từ sổ cái',
  PAYROLL_APPROVE: 'Duyệt bảng lương',
} as const;
export type SensitiveAction = keyof typeof MAKER_CHECKER_ACTIONS;

export type MakerCheckerResult = { ok: true } | { ok: false; code: 'APPROVER_REQUIRED' | 'SELF_APPROVAL'; message: string };

/**
 * Người làm (maker) và người duyệt (checker) phải là hai tài khoản khác nhau.
 * So sánh theo mã tài khoản, nên chức danh kiêm nhiệm không lách được quy tắc.
 */
export function validateMakerChecker(actorId: string, approverId: string | null | undefined, action: SensitiveAction): MakerCheckerResult {
  const label = MAKER_CHECKER_ACTIONS[action];
  if (!label) throw new RangeError(`Không có quy tắc kiểm soát hai người cho ${String(action)}`);
  const a = actorId.trim().toLowerCase();
  const b = approverId?.trim().toLowerCase() ?? '';
  if (!a) throw new RangeError('Thiếu người thực hiện');
  if (!b) return { ok: false, code: 'APPROVER_REQUIRED', message: `${label}: cần người duyệt` };
  if (a === b) return { ok: false, code: 'SELF_APPROVAL', message: `${label}: người duyệt phải khác người thực hiện` };
  return { ok: true };
}
