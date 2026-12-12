/**
 * Quy định hỏi lại trước thao tác quan trọng (theo Opera / Smile), dùng chung cho giao diện và máy chủ.
 * 1 = hỏi lại có tóm tắt; 2 = hỏi lại và bắt buộc ghi lý do (lưu nhật ký); 3 = gõ lại nội dung xác nhận và ghi lý do.
 * Thao tác lặp lại nhiều lần trong ngày (gọi món, đổi trạng thái một phòng) không hỏi, để nhân viên không quen tay bấm Đồng ý.
 */
export type ConfirmLevel = 1 | 2 | 3;

export const CONFIRM_RULES = {
  // Mức 1: việc hằng ngày nhưng đụng tới khách hoặc tiền
  'fo.checkin': { level: 1, label: 'Nhận phòng' },
  'fo.checkin_dirty': { level: 2, label: 'Nhận phòng khi phòng chưa sạch' },
  'fo.house_use': { level: 2, label: 'Đặt phòng Nội bộ / Khách mời (giá 0)' },
  'fo.overbook': { level: 2, label: 'Bán vượt (nhận đặt phòng khi hết phòng)' },
  'fo.overbook_limit': { level: 2, label: 'Đặt giới hạn bán vượt' },
  'fo.walk': { level: 2, label: 'Chuyển khách sang nơi khác (hết phòng)' },
  'fo.checkout': { level: 1, label: 'Trả phòng' },
  'fo.move_room': { level: 1, label: 'Đổi phòng' },
  'pay.pay': { level: 1, label: 'Ghi sổ chi lương' },
  'sys.property_create': { level: 1, label: 'Thêm cơ sở' },
  'sys.property_status': { level: 2, label: 'Đổi trạng thái cơ sở' },
  'sys.property_close': { level: 3, label: 'Đóng cơ sở' },
  'fo.group_checkin': { level: 1, label: 'Nhận phòng cả đoàn' },
  'fo.group_checkout': { level: 1, label: 'Trả phòng cả đoàn' },
  'ch.close_folio': { level: 1, label: 'Đóng folio' },
  'ch.transfer': { level: 1, label: 'Chuyển phí sang folio khác' },
  'ar.transfer': { level: 1, label: 'Chuyển sang công nợ' },
  'pos.shift_close': { level: 1, label: 'Đóng ca thu ngân' },
  'pos.settle_room': { level: 1, label: 'Chuyển bill vào phòng hoặc công nợ' },
  // Mức 2: quyền nhạy cảm, bắt buộc lý do
  'fo.cancel': { level: 2, label: 'Huỷ đặt phòng' },
  'fo.no_show': { level: 2, label: 'Đánh không đến' },
  'fo.fee_waive': { level: 2, label: 'Miễn, giảm phí huỷ' },
  'fo.rate_override': { level: 2, label: 'Đổi giá phòng thủ công' },
  'fo.checkout_undo': { level: 2, label: 'Huỷ trả phòng' },
  'ap.supplier_toggle': { level: 1, label: 'Ngừng dùng, dùng lại nhà cung cấp' },
  'sys.room_toggle': { level: 1, label: 'Ngừng dùng, dùng lại phòng' },
  'sys.room_type_house_use': { level: 1, label: 'Chuyển loại phòng sang Nội bộ hoặc mở bán lại' },
  'sys.user_unlock': { level: 1, label: 'Mở khoá tài khoản' },
  'hr.employee_offboard': { level: 1, label: 'Tạm đình chỉ / cho nghỉ việc (khoá tài khoản, gỡ lịch ca)' },
  'sys.discard_changes': { level: 1, label: 'Bỏ thay đổi chưa lưu' },
  'gl.ic_issue': { level: 1, label: 'Phát hành hoá đơn nội bộ (ghi sổ hai cơ sở)' },
  'gl.ic_void': { level: 2, label: 'Huỷ hoá đơn nội bộ (đảo bút toán nếu đã phát hành)' },
  'pc.budget_override': { level: 2, label: 'Duyệt yêu cầu mua vượt ngân sách bộ phận' },
  'pc.sole_source_decide': { level: 2, label: 'Duyệt / từ chối ngoại lệ mua một nguồn' },
  'pc.quote_withdraw': { level: 1, label: 'Rút báo giá nhà cung cấp' },
  'fleet.void': { level: 2, label: 'Huỷ dòng nhật ký xe (chuyến, đổ nhiên liệu)' },
  'rm.throttle_rule_off': { level: 1, label: 'Ngừng quy tắc đóng kênh (các đêm đang đóng theo quy tắc này mở lại ở lần quét sau)' },
  'qa.audit_submit': { level: 1, label: 'Nộp lượt kiểm định (không sửa được, tự tạo phiếu khắc phục cho tiêu chí dưới ngưỡng)' },
  'qa.capa_verify': { level: 1, label: 'Xác nhận phiếu khắc phục đã đạt' },
  'qa.capa_reopen': { level: 1, label: 'Trả phiếu khắc phục về bộ phận làm lại' },
  'bi.disruption_verify': { level: 1, label: 'Xác minh bản tin gián đoạn (khoá nội dung)' },
  'bi.disruption_void': { level: 2, label: 'Huỷ bản tin gián đoạn đã ghi' },
  'hk.auto_assign': { level: 1, label: 'Chia lại phòng cho nhân viên buồng phòng theo điểm công (thay phân công chưa dọn)' },
  'iv.local_purchase': { level: 1, label: 'Ghi mua hàng không hoá đơn và nhập kho (không sửa được, chỉ huỷ)' },
  'iv.local_purchase_void': { level: 2, label: 'Huỷ phiếu mua không hoá đơn (huỷ cả phiếu nhập kho và bút toán)' },
  'sec.integrity_clear': { level: 2, label: 'Giải trình dấu hiệu phòng có người ở mà không tính tiền' },
  'sys.automation_off': { level: 1, label: 'Ngừng quy tắc tự động' },
  'fo.stay_pass_reissue': { level: 1, label: 'Cấp lại QR dịch vụ phòng (QR cũ hết hiệu lực)' },
  'tax.rule_create': { level: 1, label: 'Thêm quy tắc thuế cho bộ phận (áp cho phát sinh từ ngày hiệu lực)' },
  'tax.rule_retire': { level: 1, label: 'Ngừng dùng quy tắc thuế' },
  'fo.guest_pref_remove': { level: 1, label: 'Xoá sở thích, dị ứng của khách' },
  'sys.announce_cancel': { level: 1, label: 'Huỷ thông báo hẹn giờ' },
  'sys.speaker_revoke': { level: 1, label: 'Thu hồi máy loa thông báo' },
  'ch.fx_adjust': { level: 2, label: 'Khép chênh lệch tỷ giá' },
  'fo.guest_merge': { level: 2, label: 'Gộp hồ sơ khách' },
  'fnb.breakfast_uncheck': { level: 1, label: 'Bỏ lượt ăn sáng đã soát' },
  'ch.void': { level: 2, label: 'Huỷ dòng phí, dòng thanh toán' },
  'ch.rebate': { level: 2, label: 'Điều chỉnh giảm' },
  'ch.refund': { level: 2, label: 'Hoàn tiền mặt cho khách' },
  'pos.discount': { level: 2, label: 'Giảm giá hoá đơn' },
  'pos.void': { level: 2, label: 'Huỷ món' },
  'pos.reopen': { level: 2, label: 'Mở lại hoá đơn đã thanh toán' },
  'pos.voucher_void': { level: 2, label: 'Huỷ phiếu quà tặng' },
  'hk.ooo': { level: 2, label: 'Khoá phòng hỏng' },
  'hk.oos': { level: 2, label: 'Tạm ngừng phòng' },
  'gl.reverse': { level: 2, label: 'Đảo chứng từ' },
  'sys.user_lock': { level: 2, label: 'Khoá tài khoản' },
  'sys.api_key_revoke': { level: 2, label: 'Thu hồi khoá API đối tác' },
  'sys.session_revoke': { level: 2, label: 'Thu hồi phiên đăng nhập trên một thiết bị' },
  'iv.container_loss': { level: 2, label: 'Ghi mất / vỡ vỏ bình (ký quỹ không hoàn)' },
  'hk.inspection_qr_rotate': { level: 2, label: 'Đổi tem QR điểm kiểm tra (tem đang dán hết tác dụng, phải in dán tem mới)' },
  'sm.media_archive': { level: 2, label: 'Lưu trữ ảnh (gỡ khỏi trang đặt phòng)' },
  'fa.capex_certify': { level: 2, label: 'Nghiệm thu mốc công trình (mở khoá thanh toán nhà thầu)' },
  'iv.water_qc_reject': { level: 2, label: 'Loại lô nước không đạt (không được giao)' },
  'fa.capex_activate': { level: 2, label: 'Bắt đầu thi công: khoá phòng thi công, chặn phòng sát công trình với khách cần yên tĩnh' },
  'ar.credit_override': { level: 2, label: 'Cho phép đối tác đang bị khoá tín dụng nhận thêm công nợ / đặt phòng trả sau' },
  'hk.damage_charge': { level: 2, label: 'Ghi bồi thường hư hỏng vào folio của khách' },
  'hr.kpi_freeze': { level: 2, label: 'Chốt bảng KPI tháng (dùng tính thưởng, không sửa được)' },
  // Mức 3: không đảo ngược được hoặc có hệ quả pháp lý, tài chính
  'sys.lockdown': { level: 3, label: 'Khoá khẩn cấp toàn hệ thống: đăng xuất mọi người, ngừng khoá API và webhook' },
  'fo.night_audit': { level: 3, label: 'Chạy kiểm toán đêm' },
  'einv.issue': { level: 3, label: 'Phát hành hoá đơn điện tử' },
  'einv.adjust': { level: 3, label: 'Thay thế, điều chỉnh hoá đơn điện tử' },
  'gl.period_close': { level: 3, label: 'Khoá sổ kỳ kế toán' },
  'gl.period_reopen': { level: 3, label: 'Mở lại kỳ kế toán' },
  'pay.approve': { level: 3, label: 'Duyệt, chi, huỷ bảng lương' },
  'hr.sc_post': { level: 3, label: 'Ghi sổ chia quỹ phí phục vụ' },
  'privacy.anonymize': { level: 3, label: 'Ẩn danh dữ liệu khách' },
} as const satisfies Record<string, { level: ConfirmLevel; label: string }>;

export type ConfirmAction = keyof typeof CONFIRM_RULES;
export const confirmLevel = (a: ConfirmAction): ConfirmLevel => CONFIRM_RULES[a].level;
/** Lý do tối thiểu cho thao tác mức 2, 3 */
export const MIN_REASON = 3;
/** Thao tác đụng tới tiền (huỷ dòng, điều chỉnh giảm, hoàn tiền mặt, giảm giá bill): lý do tối thiểu 10 ký tự, ghi nhật ký */
export const MONEY_REASON = 10;
export const MONEY_REASON_ACTIONS: readonly ConfirmAction[] = ['ch.void', 'ch.rebate', 'ch.refund', 'pos.discount', 'ch.fx_adjust', 'sys.api_key_revoke', 'pc.budget_override', 'fleet.void', 'iv.local_purchase_void', 'sec.integrity_clear'];
export const reasonMin = (a: ConfirmAction): number => (MONEY_REASON_ACTIONS.includes(a) ? MONEY_REASON : MIN_REASON);
