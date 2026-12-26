/**
 * Nhật ký hệ thống đọc bằng câu tiếng Việt (rà giao diện 26/12, C9): "nhận phòng", "thu tiền vào folio" thay cho mã
 * `reservation.check_in`, `folio.payment`. Mã kỹ thuật vẫn xem được ở phần Chi tiết kỹ thuật của từng dòng.
 * Thứ tự tra: câu riêng của mã (EXACT) → động từ theo đuôi mã + tên đối tượng → giữ nguyên mã.
 */
const EXACT: Record<string, string> = {
  'sales.allotment.set': 'đặt quỹ phòng cho đối tác',
  'sales.allotment.settle': 'chốt quỹ phòng mua đứt, cam kết sang công nợ đối tác',
  'sales.allotment.settle_void': 'huỷ biên bản chốt quỹ phòng',
  'auth.login': 'đăng nhập',
  'auth.change_password': 'đổi mật khẩu',
  'auth.mfa_enable': 'bật xác thực hai bước',
  'auth.mfa_disable': 'tắt xác thực hai bước',
  'auth.mfa_reset': 'đặt lại xác thực hai bước',
  'auth.mfa_challenge': 'xác thực hai bước',
  'auth.mfa_recovery_used': 'dùng mã khôi phục để đăng nhập',
  'auth.session_revoke_others': 'đăng xuất các thiết bị khác',
  'auth.login_blocked_lockdown': 'bị chặn đăng nhập vì đang phong toả',
  'auth.ip_exempt': 'cho một địa chỉ mạng được miễn chặn',
  'user.create': 'tạo tài khoản',
  'user.update': 'sửa tài khoản',
  'user.lock': 'khoá tài khoản',
  'user.unlock': 'mở khoá tài khoản',
  'user.unlock_login': 'mở khoá đăng nhập',
  'user.positions': 'đổi chức danh của tài khoản',
  'user.employee_link': 'gắn tài khoản với hồ sơ nhân viên',
  'reservation.create': 'tạo đặt phòng',
  'reservation.update': 'sửa đặt phòng',
  'reservation.confirm': 'xác nhận đặt phòng',
  'reservation.online_confirm': 'xác nhận đặt phòng trực tuyến',
  'reservation.cancel': 'huỷ đặt phòng',
  'reservation.reinstate': 'khôi phục đặt phòng đã huỷ',
  'reservation.no_show': 'ghi khách không đến',
  'reservation.check_in': 'nhận phòng',
  'reservation.check_in_dirty': 'nhận phòng khi phòng chưa sạch',
  'reservation.check_in_missing_id': 'nhận phòng khi chưa đủ giấy tờ',
  'reservation.check_out': 'trả phòng',
  'reservation.undo_check_out': 'hoàn tác trả phòng',
  'reservation.move_room': 'chuyển phòng',
  'reservation.change_dates': 'đổi ngày ở',
  'reservation.set_rate': 'đổi giá phòng',
  'reservation.rate_floor_override': 'bán dưới giá sàn',
  'reservation.restriction_override': 'bỏ qua hạn chế bán',
  'reservation.overbook': 'nhận đặt phòng vượt số phòng',
  'reservation.extra_bed': 'thêm giường phụ',
  'reservation.billing': 'đổi cách thanh toán của đặt phòng',
  'reservation.promo': 'áp mã ưu đãi',
  'reservation.le_circle': 'gắn hội viên Le Circle',
  'reservation.house_use': 'ghi phòng dùng nội bộ',
  'reservation.waitlist': 'đưa vào danh sách chờ',
  'reservation.walk': 'chuyển khách sang nơi khác',
  'reservation.share_add': 'thêm khách ở ghép',
  'reservation.share_break': 'tách khách ở ghép',
  'reservation.option_change': 'đổi hạn giữ chỗ',
  'reservation.option_expired': 'hết hạn giữ chỗ',
  'reservation.hold_released': 'nhả phòng giữ chỗ',
  'reservation.reconfirm': 'xác nhận lại với khách',
  'reservation.reconfirm_prompt': 'nhắc xác nhận lại với khách',
  'reservation.late_payment': 'ghi thu tiền trễ hạn',
  'reservation.chargeback_evidence': 'lập hồ sơ chứng cứ thanh toán thẻ',
  'reservation.channel_leak': 'ghi nhận khách lệch kênh bán',
  'reservation.room_night_charge': 'ghi tiền phòng theo đêm',
  'reservation_service.book': 'đặt dịch vụ kèm đặt phòng',
  'reservation_service.done': 'hoàn tất dịch vụ kèm đặt phòng',
  'folio.payment': 'thu tiền vào folio',
  'folio.charge': 'ghi khoản thu vào folio',
  'folio.open': 'mở folio',
  'folio.close': 'đóng folio',
  'folio.transfer': 'chuyển khoản mục giữa hai folio',
  'folio.print': 'in folio',
  'folio.fx_adjust': 'điều chỉnh chênh lệch tỷ giá trên folio',
  'folio.adjustment_open': 'mở folio điều chỉnh',
  'folio.adjustment_line': 'ghi dòng điều chỉnh',
  'folio.adjustment_close': 'đóng folio điều chỉnh',
  'folio.routing_rule.create': 'đặt quy tắc chuyển khoản mục',
  'folio.routing_rule.end': 'kết thúc quy tắc chuyển khoản mục',
  'payment_request.create': 'tạo yêu cầu thanh toán',
  'payment_request.cancel': 'huỷ yêu cầu thanh toán',
  'card.settle': 'chốt giao dịch thẻ',
  'shift.open': 'mở ca thu ngân',
  'shift.close': 'đóng ca thu ngân',
  'night_audit.complete': 'chạy xong kiểm toán đêm',
  'key.issue': 'cấp khoá phòng',
  'key.revoke': 'thu hồi khoá phòng',
  'stay_pass.issue': 'cấp thẻ lưu trú',
  'stay_pass.revoke': 'thu hồi thẻ lưu trú',
  'breakfast.check': 'ghi khách đã ăn sáng',
  'breakfast.uncheck': 'bỏ lượt ăn sáng đã ghi',
  'breakfast.forecast': 'lập dự báo ăn sáng',
  'room.hk_status': 'đổi tình trạng phòng',
  'room.out_of_order': 'báo phòng hỏng',
  'room.return_to_service': 'đưa phòng vào bán lại',
  'room.minibar_post': 'ghi minibar',
  'room.rush_clean_request': 'báo dọn gấp',
  'room.departure_check': 'kiểm phòng khi khách trả',
  'room.checkout_inspection_request': 'yêu cầu kiểm phòng trước khi trả',
  'room.qr_rotate': 'đổi mã QR của phòng',
  'hk.assign': 'giao phòng cho nhân viên buồng',
  'hk.auto_assign': 'tự chia phòng cho nhân viên buồng',
  'hk.room_check': 'kiểm phòng',
  'hk.room_defect': 'ghi lỗi phòng',
  'hk.deep_clean': 'ghi tổng vệ sinh',
  'fnb.check.open': 'mở hoá đơn bàn',
  'fnb.check.pay': 'thu tiền hoá đơn bàn',
  'fnb.check.settle': 'chốt hoá đơn bàn',
  'fnb.check.cancel': 'huỷ hoá đơn bàn',
  'fnb.check.void': 'huỷ hoá đơn bàn đã chốt',
  'fnb.check.reopen': 'mở lại hoá đơn bàn',
  'fnb.check.transfer': 'chuyển bàn',
  'fnb.check.merge': 'gộp hoá đơn bàn',
  'fnb.check.split': 'tách hoá đơn bàn',
  'fnb.check.discount': 'giảm giá hoá đơn bàn',
  'fnb.item.create': 'thêm món vào thực đơn',
  'fnb.item.update': 'sửa món trong thực đơn',
  'fnb.item.void': 'huỷ món đã gọi',
  'fnb.recipe.update': 'sửa định lượng món',
  'spa.book': 'đặt lịch spa',
  'spa.status': 'đổi trạng thái lịch spa',
  'spa.complete': 'hoàn tất lịch spa',
  'spa.tip': 'ghi tiền tip spa',
  'einvoice.create': 'lập hoá đơn điện tử',
  'einvoice.issued': 'phát hành hoá đơn điện tử',
  'einvoice.replace': 'lập hoá đơn thay thế',
  'einvoice.adjust': 'lập hoá đơn điều chỉnh',
  'einvoice.retry': 'gửi lại hoá đơn điện tử',
  'einvoice.email': 'gửi email hoá đơn điện tử',
  'gl.entry.create': 'lập chứng từ kế toán',
  'gl.entry.reverse': 'đảo sổ chứng từ',
  'gl.settlement': 'ghi chứng từ thanh toán công nợ (trả nhà cung cấp)',
  'purchase_invoice.unpaid': 'gỡ dấu đã trả của hoá đơn mua hàng (phiếu chi đã đảo)',
  'purchase_invoice.attach_payment': 'ghi nhận hoá đơn mua hàng đã trả bằng khoản chi ghi từ trước',
  'purchase_invoice.non_deductible': 'loại thuế GTGT của hoá đơn mua hàng khỏi khấu trừ (trả tiền mặt)',
  'gl.period.close': 'khoá kỳ kế toán',
  'gl.period.reopen': 'mở lại kỳ kế toán',
  'gl.year.close': 'khoá sổ năm',
  'gl.account.create': 'thêm tài khoản kế toán',
  'ar.receipt': 'thu tiền công nợ',
  'ar.apply': 'cấn trừ công nợ',
  'ar.unapply': 'bỏ cấn trừ công nợ',
  'ar.receipt_cancel': 'huỷ phiếu thu công nợ',
  'ar.receipt_adopt': 'nhận khoản thu ghi ở Kế toán thành phiếu thu công nợ',
  'ar.credit_hold': 'ngừng bán nợ cho đối tác',
  'ar.credit_release': 'cho bán nợ lại',
  'bank.statement_import': 'nhập sao kê ngân hàng',
  'bank.match': 'khớp giao dịch ngân hàng',
  'bank.unmatch': 'bỏ khớp giao dịch ngân hàng',
  'guest.update': 'sửa hồ sơ khách',
  'guest.merge': 'gộp hồ sơ khách trùng',
  'guest.pii_access': 'xem đủ số giấy tờ của khách',
  'hr.employee.create': 'thêm nhân viên',
  'hr.employee.update': 'sửa hồ sơ nhân viên',
  'hr.employee.offboard': 'cho nhân viên nghỉ việc',
  'hr.employee.pii_view': 'xem thông tin riêng của nhân viên',
  'hr.roster.save': 'lưu lịch làm việc',
  'hr.attendance.import': 'nhập bảng chấm công',
  'hr.attendance.set': 'sửa chấm công',
  'hr.leave.request': 'xin nghỉ phép',
  'hr.leave.cancel': 'huỷ đơn nghỉ phép',
  'hr.ot.decide': 'duyệt tăng ca',
  'payroll.approve': 'duyệt bảng lương',
  'payroll.pay': 'ghi đã trả lương',
  'payroll.import': 'nhập bảng lương',
  'payroll.cancel': 'huỷ bảng lương',
  'config.property.update': 'sửa thông tin cơ sở',
  'config.room.create': 'thêm phòng',
  'config.room.update': 'sửa phòng',
  'config.room_type.create': 'thêm hạng phòng',
  'config.room_type.update': 'sửa hạng phòng',
  'company.update': 'sửa thông tin công ty',
  'position.templates': 'nạp bộ chức danh mẫu',
  'tax_audit.pack': 'lập bộ hồ sơ thanh tra thuế',
  'local_purchase.tndn_view': 'xem bảng kê mua hàng không hoá đơn',
  'export.download': 'tải file xuất',
  'privacy.anonymize': 'ẩn danh hồ sơ khách',
  'privacy.export': 'xuất dữ liệu cá nhân của khách',
  'security.lockdown.start': 'bật phong toả hệ thống',
  'security.lockdown.end': 'tắt phong toả hệ thống',
  'voucher.sell': 'bán phiếu quà tặng',
  'voucher.void': 'huỷ phiếu quà tặng',
  'transfer.create': 'đặt xe đưa đón',
  'transfer.assign': 'xếp xe đưa đón',
  'transfer.done': 'hoàn tất chuyến đưa đón',
};

/** Tên đối tượng theo đầu mã thao tác hoặc theo cột entity. */
const NOUN: Record<string, string> = {
  affiliate: 'cộng tác viên', ai: 'trợ lý AI', allocation_rule: 'quy tắc phân bổ', allotment: 'quỹ phòng', announcement: 'thông báo ra loa', api_key: 'khoá kết nối', ar: 'công nợ phải thu',
  asset: 'tài sản', audit_exception: 'ngoại lệ kiểm toán', auth: 'đăng nhập', automation: 'tự động hoá', bank: 'giao dịch ngân hàng', bank_transaction: 'giao dịch ngân hàng', bi: 'báo cáo điều hành',
  brand_fee: 'phí thương hiệu', brand_spec: 'quy chuẩn thương hiệu', breakfast: 'ăn sáng', capex: 'dự án đầu tư', card: 'giao dịch thẻ', company: 'công ty', compliance: 'giấy phép',
  compset: 'nhóm đối thủ', config: 'cấu hình', container: 'vỏ bình', contingency: 'bản dự phòng', eco: 'chương trình xanh', econtract: 'hợp đồng điện tử', einvoice: 'hoá đơn điện tử',
  einvoice_series: 'ký hiệu hoá đơn', employee: 'nhân viên', env: 'môi trường', event: 'sự kiện', exchange_rate: 'tỷ giá', finance: 'tài chính', finops: 'chi phí hạ tầng', fleet: 'đội xe',
  fnb: 'nhà hàng', fnb_check: 'hoá đơn bàn', folio: 'folio', folio_line: 'khoản thu trên folio', food_safety: 'an toàn thực phẩm', force_majeure: 'bất khả kháng', freight: 'chuyến hàng',
  gl: 'sổ kế toán', gl_entry: 'chứng từ kế toán', guest: 'hồ sơ khách', guest_inbox: 'hộp thư khách', guest_message: 'tin nhắn khách', guest_request: 'yêu cầu của khách', hk: 'buồng phòng',
  hr: 'nhân sự', hse: 'an toàn lao động', ic: 'hoá đơn nội bộ', incident: 'sự cố', inspection: 'tuần tra', integration: 'kết nối', integrity: 'đối soát phòng', journal_template: 'bút toán mẫu',
  key: 'khoá phòng', key_credential: 'khoá phòng', laundry: 'giặt là', lease: 'hợp đồng thuê', liability: 'hồ sơ sự cố', linen: 'đồ vải', local_purchase: 'mua hàng không hoá đơn', lock: 'khoá cửa',
  lost_item: 'đồ thất lạc', loyalty: 'điểm thưởng', maintenance: 'bảo trì', marketing: 'marketing', media: 'ảnh, video', message_template: 'mẫu tin nhắn', meta: 'thiết lập hệ thống', mice: 'sự kiện, hội nghị',
  night_audit: 'kiểm toán đêm', organization: 'pháp nhân', overbook: 'hạn mức bán vượt', owner: 'chủ đầu tư', package: 'gói dịch vụ', packaging: 'vỏ bao bì', parity: 'chênh giá giữa các kênh',
  payment: 'khoản thu', payment_account: 'tài khoản nhận tiền', payment_request: 'yêu cầu thanh toán', payroll: 'bảng lương', position: 'chức danh', prearrival: 'thông tin trước khi đến',
  price_ceiling: 'giá trần', price_hold: 'giữ giá', privacy: 'dữ liệu cá nhân', production: 'sản xuất', profit_share: 'chia lợi nhuận', promo: 'mã ưu đãi', promotion: 'chương trình ưu đãi', property: 'cơ sở',
  purchase_invoice: 'hoá đơn mua hàng', purchase_order: 'đơn đặt hàng', purchase_quote: 'báo giá', purchase_request: 'đề nghị mua hàng', qa: 'kiểm tra chất lượng', ramp: 'lộ trình khai trương',
  rate_plan: 'bảng giá', rates: 'giá bán', readiness: 'việc chuẩn bị khai trương', report: 'báo cáo', reservation: 'đặt phòng', reservation_service: 'dịch vụ kèm đặt phòng', residence: 'khai báo lưu trú',
  revenue: 'giá theo ngày', review: 'đánh giá của khách', risk: 'rủi ro', rm: 'quản lý doanh thu', room: 'phòng', roster: 'lịch làm việc', sales: 'kinh doanh', sc: 'phí phục vụ', security: 'an ninh hệ thống',
  shift: 'ca thu ngân', shift_log: 'sổ giao ca', soft_hold: 'giữ phòng tạm', sole_source: 'mua một nguồn', spa: 'spa', spa_appointment: 'lịch spa', speaker: 'loa', special_service: 'dịch vụ đặc biệt',
  statutory: 'nghĩa vụ định kỳ', stay_feedback: 'góp ý trong lúc ở', stay_pass: 'thẻ lưu trú', stay_survey: 'khảo sát sau khi ở', stock: 'kho', stock_doc: 'chứng từ kho', stock_item: 'mặt hàng kho',
  supplier: 'nhà cung cấp', survey: 'khảo sát', tax: 'thuế', tax_audit: 'hồ sơ thanh tra thuế', tax_audit_pack: 'hồ sơ thanh tra thuế', tax_funding: 'quỹ nộp thuế', tax_provision: 'dự phòng thuế',
  tip: 'tiền tip', transfer: 'xe đưa đón', upsell: 'gợi ý nâng hạng', user: 'tài khoản', utility: 'điện, nước', vat_return: 'tờ khai thuế GTGT', voice: 'thông báo ra loa', voucher: 'phiếu quà tặng',
  warehouse: 'kho', water: 'nước vỏ bình', webhook: 'tin báo từ đối tác', website: 'website', winback: 'mời khách quay lại',
};

/** Động từ theo đuôi mã thao tác. */
const VERB: Record<string, string> = {
  create: 'tạo', update: 'sửa', delete: 'xoá', cancel: 'huỷ', void: 'huỷ', revoke: 'thu hồi', issue: 'cấp', set: 'đặt', end: 'kết thúc', close: 'đóng', done: 'hoàn tất', ack: 'xác nhận đã xem',
  alert_ack: 'xác nhận đã xem cảnh báo', view: 'xem', file_view: 'xem tệp', transfer: 'chuyển', status: 'đổi trạng thái', settle: 'chốt', request: 'yêu cầu', reopen: 'mở lại', rates: 'cập nhật giá',
  pay: 'trả tiền', open: 'mở', export: 'xuất file', complete: 'hoàn tất', assign: 'giao việc', approve: 'duyệt', accrue: 'trích trước', withdraw: 'rút', submit: 'gửi', sla_breach: 'ghi quá hạn xử lý',
  setting: 'đổi thiết lập', settings: 'đổi thiết lập', send: 'gửi', run: 'chạy', review: 'rà soát', reverse: 'đảo', retry: 'gửi lại', reinstate: 'khôi phục', redeem: 'đổi', profile: 'sửa hồ sơ',
  post: 'ghi sổ', photo: 'thêm ảnh', not_applicable: 'đánh dấu không áp dụng', merge: 'gộp', log: 'ghi sổ', link: 'gắn', unlink: 'bỏ gắn', import: 'nhập file', handle: 'xử lý', expire: 'cho hết hạn',
  email: 'gửi email', declare: 'khai báo', clear: 'xoá cảnh báo', claim_settle: 'chốt bồi thường', certify: 'xác nhận', book: 'đặt', billing: 'đổi cách thanh toán', auto_match: 'tự khớp', add: 'thêm',
  write_off: 'xoá sổ', verify: 'kiểm tra lại', save: 'lưu', reject: 'từ chối', resolve: 'xử lý xong', publish: 'đăng', respond: 'trả lời', sign_off: 'ký duyệt', upload: 'tải lên', archive: 'lưu trữ',
  move: 'chuyển chỗ', seal: 'niêm phong', unseal: 'mở niêm phong', schedule: 'lên lịch', extend: 'gia hạn', receive: 'nhận', return: 'trả', deliver: 'giao', test: 'thử', pair: 'ghép', rotate: 'đổi khoá',
  dispose: 'thanh lý', record: 'ghi', sell: 'bán', offer: 'mời', accept: 'nhận lời', scan: 'quét', renew: 'gia hạn', arrive: 'ghi hàng đến', depart: 'ghi hàng đi', unload: 'dỡ hàng', count: 'kiểm đếm',
  dispatch: 'xuất đi', process: 'xử lý', ready: 'báo sẵn sàng', decide: 'quyết định', grant: 'cấp', lock: 'khoá', unlock: 'mở khoá', migrate: 'chuyển đổi', toggle: 'bật, tắt', replay: 'chạy lại', resync: 'đồng bộ lại',
};

/** Tên đối tượng cho ô lọc "Đối tượng" và phần chi tiết. Không có trong bảng thì giữ nguyên mã. */
export const entityLabel = (entity: string) => {
  const n = NOUN[entity];
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : entity;
};

/** Câu mô tả thao tác, viết thường để ghép sau tên người: "admin" + " " + "nhận phòng". `known` = false khi phải giữ mã. */
export function auditText(action: string, entity: string): { text: string; known: boolean } {
  const exact = EXACT[action];
  if (exact) return { text: exact, known: true };
  const parts = action.split('.');
  const verb = VERB[parts[parts.length - 1]];
  // đối tượng: ưu tiên phần giữa của mã (fnb.item.update → item), rồi cột entity, rồi đầu mã
  const noun = NOUN[entity] ?? (parts.length > 2 ? NOUN[parts.slice(0, -1).join('_')] : undefined) ?? NOUN[parts[0]];
  if (verb && noun) return { text: `${verb} ${noun}`, known: true };
  if (noun) return { text: `thao tác trên ${noun}`, known: false };
  return { text: action, known: false };
}

const IDENT = ['code', 'voucherNo', 'number', 'reservation', 'cancelNo', 'username', 'fullName', 'name'] as const;
const MONEY = ['amount', 'total', 'gross'] as const;

/**
 * Đối tượng của thao tác lấy từ dữ liệu đã ghi: mã đặt phòng, số chứng từ, số phòng, số tiền.
 * Ví dụ "BTQ-C7EAE2D0", "phòng V1-R3, JRD-CCE61C7E", "1.500.000 đ". Không có gì nhận ra được thì trả chuỗi rỗng.
 */
export function auditSubject(before: unknown, after: unknown): string {
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const o = { ...obj(before), ...obj(after) };
  const str = (k: string) => (typeof o[k] === 'string' && (o[k] as string).length <= 60 ? (o[k] as string) : '');
  const parts: string[] = [];
  if (str('room')) parts.push(`phòng ${str('room')}`);
  const ident = IDENT.map(str).find(Boolean);
  if (ident) parts.push(ident);
  const money = MONEY.map(str).find((v) => /^\d{4,15}$/.test(v));
  if (money) parts.push(`${BigInt(money).toLocaleString('vi-VN')} đ`);
  return parts.slice(0, 2).join(', ');
}
