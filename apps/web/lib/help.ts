/**
 * Trợ giúp theo từng trang (học từ ASTA: nút "?" cạnh tiêu đề mở hướng dẫn ngắn của đúng màn hình đang xem).
 * Khoá là đường dẫn; trang con dùng trợ giúp của đường dẫn dài nhất khớp được.
 * Viết cho nhân viên: làm gì ở đây, các bước chính, lưu ý hay gặp. Không quá 5 bước.
 */
export interface PageHelp { title: string; intro: string; steps?: string[]; tips?: string[] }

export const PAGE_HELP: Record<string, PageHelp> = {
  '/': { title: 'Trang chủ', intro: 'Tổng quan theo vai trò của anh/chị. Dùng thanh bên trái hoặc Ctrl+K để đi nhanh tới màn hình cần làm.', tips: ['Ctrl+K (trên điện thoại: nút kính lúp) tìm khách, mã đặt phòng, số phòng hoặc tên màn hình.', 'Nút "+ Mới" tạo nhanh đặt phòng, khách vãng lai, bill nhà hàng, lịch spa.'] },
  '/ws': { title: 'Trang chủ phân hệ', intro: 'Các việc cần làm hôm nay của phân hệ: số liệu chính và lối tắt.', tips: ['Bấm vào từng thẻ số liệu để mở danh sách chi tiết.'] },
  '/front-desk': {
    title: 'Quầy lễ tân', intro: 'Khách đến, khách đi và khách đang ở trong ngày kinh doanh hiện tại.',
    steps: ['Khách đến: kiểm tra phòng đã sạch, bấm Nhận phòng; chưa gán phòng thì chọn phòng trước.', 'Khách đi: mở folio, thu hết số dư, bấm Trả phòng.', 'Khách vãng lai: nút "+ Mới" → Khách vãng lai.'],
    tips: ['Không trả phòng được khi folio còn số dư: thu tiền hoặc chuyển công nợ đối tác trước.', 'Trả phòng nhầm: mở đặt phòng → "Mở lại trả phòng" (ghi nhật ký kiểm soát).'],
  },
  '/upsell': { title: 'Mời nâng hạng phòng', intro: 'Mời khách đến trong 1–2 ngày tới lên hạng phòng kế tiếp với phụ thu thấp hơn chênh lệch giá.', tips: ['Chỉ mời khi hạng cao còn trống nhiều hơn số phòng giữ lại (UPSELL_BUFFER_ROOMS).', 'Chép link gửi khách qua Zalo, WhatsApp, email; khách bấm nhận là đổi phòng và ghi phụ thu vào folio.', 'Khách nhận qua điện thoại thì bấm Khách nhận thay khách.', 'Mỗi phòng chỉ được mời một lần; lời mời hết hạn sau 24 giờ hoặc 14:00 ngày đến.'] },
  '/overbook': { title: 'Bán vượt', intro: 'Quản lý đặt giới hạn số phòng được bán vượt cho từng hạng và đêm; lễ tân nhận đặt phòng theo hạng khi đã hết phòng, trong giới hạn đó.', tips: ['Đặt phòng bán vượt chưa có số phòng: xếp phòng trước ngày đến, hết phòng thật thì Chuyển khách và ghi đền bù.', 'Không hạ được giới hạn xuống dưới số đã bán vượt.', 'Trên Lịch phòng, dòng hạng phòng hiện "+N vượt" ở các đêm có bán vượt chưa xếp.'] },
  '/tape-chart': { title: 'Lịch phòng', intro: 'Mỗi dòng một phòng, mỗi cột một ngày; thanh màu là đặt phòng. Dòng trên cùng là công suất từng ngày.', tips: ['Bấm vào thanh để mở đặt phòng; bấm ô trống để tạo đặt phòng cho phòng và ngày đó.', 'Đổi phòng, đổi ngày làm trong trang đặt phòng để có ghi nhật ký.'] },
  '/reservations': {
    title: 'Đặt phòng', intro: 'Tìm, lọc và mở đặt phòng. Gõ tên khách không dấu vẫn tìm được.',
    steps: ['Lọc theo trạng thái, ngày đến hoặc gõ tên, mã, số điện thoại.', 'Mở đặt phòng để nhận/trả phòng, đổi phòng, đổi giá, xem folio.'],
    tips: ['Đổi giá phòng cần ghi lý do và hiện trong báo cáo "Ghi đè giá và giảm giá".', 'Huỷ đặt phòng có thể thu phí huỷ theo chính sách bảng giá.'],
  },
  '/reservations/new': { title: 'Đặt phòng mới', intro: 'Tạo đặt phòng: chọn ngày, hạng phòng, phòng, giá và khách.', steps: ['Chọn ngày đến, ngày đi và số khách.', 'Chọn bảng giá; giá mỗi đêm tự điền theo lịch giá.', 'Nhập hoặc chọn khách có sẵn (tìm theo tên, điện thoại).', 'Lưu; có thể thu tiền đặt cọc ngay trong folio.'], tips: ['Ngày bị giới hạn bán (đóng bán, ở tối thiểu) sẽ có cảnh báo; lễ tân vẫn tạo được.'] },
  '/guests': { title: 'Khách hàng', intro: 'Hồ sơ khách: lịch sử lưu trú, sở thích, VIP, ghi chú.', tips: ['Gộp hồ sơ trùng thay vì tạo mới.', 'Số giấy tờ là dữ liệu nhạy cảm, chỉ người có quyền mới xem.'] },
  '/hotel-status': { title: 'Sơ đồ phòng', intro: 'Trạng thái từng phòng: trống/có khách, sạch/bẩn, hỏng.', steps: ['Bấm vào phòng để nhận/trả phòng, đổi trạng thái buồng, báo hỏng.'], tips: ['Màu viền là trạng thái buồng, màu nền là có khách hay không.'] },
  '/night-audit': { title: 'Kiểm toán đêm', intro: 'Chốt ngày kinh doanh: ghi tiền phòng, khoá số liệu ngày, chuyển sang ngày mới.', steps: ['Xử lý hết khách đến chưa nhận (không đến) và khách đi chưa trả.', 'Kiểm tra danh sách cảnh báo.', 'Bấm Chạy kiểm toán đêm.'], tips: ['Sau khi chốt, sửa số liệu ngày cũ phải làm bút toán điều chỉnh.'] },
  '/ai-approvals': { title: 'Duyệt thao tác trợ lý AI', intro: 'Thao tác ghi và xuất dữ liệu của trợ lý AI chờ người duyệt.', tips: ['Đọc đường dẫn và nội dung trước khi duyệt.', 'Không tự duyệt yêu cầu của chính tài khoản mình.', 'Mỗi lần duyệt dùng một lần, hết hạn sau 24 giờ.'] },
  '/security': { title: 'Cảnh báo bất thường', intro: 'Danh sách cảnh báo máy chủ dựng từ nhật ký thao tác.', tips: ['Ngưỡng chỉnh trong deploy\\.env: ALERT_VOID_REFUND_MAX, ALERT_LOGIN_FAIL_MAX, ALERT_QUIET_HOURS.', 'Đặt ALERT_WEBHOOK_URL để nhận cảnh báo qua kênh chat.'] },
  '/balances': { title: 'Số dư gộp', intro: 'Một chỗ xem tiền cọc đang giữ, số dư khách đang ở, khách đã đi còn nợ và công nợ đối tác.', tips: ['Bấm vào từng thẻ để mở báo cáo chi tiết, tải Excel.'] },
  '/hk': { title: 'Buồng phòng', intro: 'Danh sách phòng cần dọn, trạng thái sạch/bẩn/kiểm tra.', steps: ['Lọc theo tầng, trạng thái hoặc nhân viên.', 'Bấm phòng để đổi trạng thái sau khi dọn xong.'], tips: ['Đổi nhầm trạng thái: bấm Hoàn tác trong 10 phút.', 'Phân phòng cho nhân viên ở màn "Phân phòng".'] },
  '/fnb/recipes': { title: 'Định mức món', intro: 'Lượng nguyên liệu kho cho mỗi phần món.', tips: ['Định lượng tính theo đơn vị tính của mặt hàng trong kho (kg, chai...).', 'Chỉ quản lý có quyền POS.MENU được sửa.', 'Báo cáo Chênh lệch food cost dùng định mức này.'] },
  '/revenue/yield': { title: 'Giá theo công suất', intro: 'Giá đêm tự cộng hoặc trừ phần trăm khi công suất vào khoảng đã đặt.', tips: ['Quy tắc cho một hạng phòng được ưu tiên hơn quy tắc chung; cùng loại thì ngưỡng dưới cao hơn được dùng.', 'Quy tắc giảm giá chỉ đặt cho hạng phòng đã có giá sàn; giá sau giảm không thấp hơn giá sàn.', 'Ngày đã hứa giá (đoàn, sự kiện) thì khoá giá: quy tắc không áp dụng.', 'Đặt phòng đã tạo giữ nguyên giá; chỉ báo giá và đặt phòng mới đổi theo.'] },
  '/accounting/cards': { title: 'Đối soát cà thẻ', intro: 'So mỗi khoản cà thẻ với số ngân hàng thực báo có; chênh lệch là phí MDR.', tips: ['Lễ tân chọn loại thẻ (Visa, Master, JCB...) khi thu để có phí ước tính.', 'Nhập số báo có và ngày theo sao kê: hệ thống ghi Nợ 6427 / Có 1121.', 'Phí vượt MDR_MAX_BP (mặc định 5%) bị chặn: có thể là hoàn tiền hoặc khiếu nại, không phải phí.', 'Khi khách khiếu nại thẻ, mở đặt phòng và bấm Hồ sơ khiếu nại thẻ để in chứng cứ gửi ngân hàng.'] },
  '/accounting/fct': { title: 'Thuế nhà thầu nước ngoài', intro: 'VAT và TNDN nhà thầu trên hoa hồng trả OTA nước ngoài.', tips: ['Đánh dấu đối tác nước ngoài và tỷ lệ thuế ở cuối trang.', 'Hoa hồng trích theo đặt phòng hoặc hoá đơn hoa hồng tháng đều tự ghi thuế nhà thầu.', 'Bảng kê tháng dùng để lập tờ khai 01/NTNN; mỗi số hoá đơn chỉ ghi một lần.'] },
  '/accounting/bank-recon': { title: 'Đối soát ngân hàng', intro: 'Khớp sao kê ngân hàng với chứng từ trên tài khoản 112x.', tips: ['Chép bảng sao kê từ internet banking (cả dòng tiêu đề) dán vào ô Nhập sao kê.', 'Hệ thống khớp theo số chứng từ / tham chiếu trong nội dung, rồi theo số tiền và ngày (±3 ngày, BANK_RECON_WINDOW_DAYS).', 'Dòng còn treo: chọn chứng từ cùng số tiền, hoặc ghi bút toán (phí, lãi) rồi khớp, hoặc giải trình có lý do.', 'Còn dòng treo trong tháng thì không khoá sổ được.'] },
  '/accounting/cash-forecast': { title: 'Dự báo dòng tiền 13 tuần', intro: 'Tiền dự kiến thu, chi từng tuần và số dư cuối tuần theo cơ sở và pháp nhân.', tips: ['Quản lý đặt mức tiền tối thiểu cho cơ sở; tuần nào dưới mức thì cảnh báo ở đây và trên bảng điều hành.', 'Lương các tháng tới ước bằng bảng lương gần nhất; thuế lấy số dư hiện tại nộp ngày 20 tháng sau.', 'Đặt phòng của đại lý có công nợ không tính ở mục khách trả: tiền về khi lập hoá đơn công nợ.'] },
  '/accounting/match': { title: 'Đối chiếu 3 chiều', intro: 'Hoá đơn nhà cung cấp so với đơn mua và phiếu nhập kho.', tips: ['Lệch giá, số lượng hoặc tiền hàng quá ngưỡng thì không trả tiền được cho nhà cung cấp.', 'Quản lý (không phải người lập hoá đơn) ghi lý do để duyệt chênh lệch; thao tác được ghi nhật ký.', 'Ngưỡng do quản trị đặt: PO_MATCH_PRICE_TOL_BP, PO_MATCH_QTY_TOL_BP, PO_MATCH_AMOUNT_TOL_VND.'] },
  '/mice/tasks': { title: 'Việc sự kiện theo bộ phận', intro: 'Phần việc của bếp, kỹ thuật, đội dựng / dọn sinh từ BEO đã phát hành.', tips: ['Mỗi buổi có việc dựng (trước giờ bắt đầu theo số phút dựng) và dọn (sau giờ kết thúc).', 'Phát hành BEO mới thì việc chưa xong được thay bằng bản mới; việc đã xong giữ lại.', 'Bấm Xong khi bộ phận làm xong để kinh doanh theo dõi.'] },
  '/transfers': { title: 'Đưa đón', intro: 'Lịch đón, tiễn sân bay / bến tàu và điều xe.', tips: ['Nhập mã đặt phòng để gắn chuyến vào đặt phòng; gói giá có đưa đón thì tự miễn phí.', 'Một xe, một tài xế không xếp được hai chuyến trùng giờ; quá số chỗ hoặc hành lý cũng bị chặn.', 'Bấm Hoàn tất thì phí được ghi vào folio của khách.'] },
  '/force-majeure': { title: 'Bất khả kháng', intro: 'Sự kiện bão, huỷ chuyến bay / tàu do quản lý khai báo theo ngày.', tips: ['Chỉ trong thời gian sự kiện lễ tân mới được miễn phí huỷ / không đến, giữ cọc làm tín dụng, gia hạn giá hỗ trợ (được dưới giá sàn, không vượt trần của sự kiện).', 'Mỗi thao tác cần lý do (số chuyến bay / tàu bị huỷ) và được thống kê riêng trong bảng Thao tác.', 'Night Audit vẫn tự thu phí không đến như thường: trong bão, đánh không đến miễn phí ở đây trước khi chạy Night Audit.'] },
  '/hr/headcount': { title: 'Định biên, cảnh báo hợp đồng', intro: 'Định biên theo bộ phận và cảnh báo nhân sự.', tips: ['Cảnh báo hợp đồng trước HR_CONTRACT_ALERT_DAYS ngày (mặc định 30); chưa BHXH sau HR_SI_GRACE_DAYS ngày (mặc định 30).', 'Đánh dấu đã đăng ký BHXH trong hồ sơ nhân viên.', 'Đổi trạng thái sang Tạm đình chỉ hoặc Đã nghỉ việc thì tài khoản bị khoá, mọi phiên bị đăng xuất và lịch ca từ hôm nay bị gỡ ngay.'] },
  '/production': { title: 'Xưởng giặt, nước đóng chai', intro: 'Mẻ sản xuất, hiệu suất và sổ vỏ bình 20L ký quỹ.', tips: ['Hiệu suất = thành phẩm / (thành phẩm + phế phẩm). Mục tiêu mặc định: nước 98%, giặt 97% (PRODUCTION_TARGET_YIELD_BP_WATER / _LAUNDRY).', 'Mẻ dưới mục tiêu báo qua PRODUCTION_ALERT_WEBHOOK_URL nếu có.', 'Chọn mặt hàng trong kho cho nguyên liệu và chọn kho: hệ thống lập phiếu xuất kho (TK 632) cùng mẻ.', 'Nhận vỏ không vượt số vỏ nơi nhận đang giữ; ghi mất vỏ cần lý do, ký quỹ của vỏ đó giữ lại.'] },
  '/marketing': { title: 'Hiệu quả tiếp thị', intro: 'Gắn nguồn đặt phòng theo UTM và tính lợi nhuận ròng theo kênh / chiến dịch.', tips: ['Đường dẫn quảng cáo: /book?utm_source=facebook&utm_medium=cpc&utm_campaign=<mã chiến dịch>; mã giới thiệu: ?ref=<mã>.', 'Ghi chi phí quảng cáo theo ngày vào từng chiến dịch.', 'Hoa hồng chỉ tính phần đã ghi nhận (sau khi khách trả phòng); giảm giá khuyến mãi lấy từ nhật ký áp mã.'] },
  '/hr/checkpoint': { title: 'Mã điểm chấm công', intro: 'Mã 6 số đổi mỗi phút, riêng từng cơ sở.', tips: ['Mở trên máy tính bảng / màn hình đặt tại cơ sở bằng tài khoản quản lý.', 'Bật "Bắt buộc mã điểm chấm công" trong Điều kiện chấm công thì nhân viên không ở cơ sở không chấm được (mã cũ hết hạn sau 2 phút).'] },
  '/audit-exceptions': { title: 'Ngoại lệ kiểm soát', intro: 'Phát hiện tự động ngay sau mỗi Night Audit.', tips: ['Ngưỡng chia nhỏ giảm trừ: SPLIT_ACTION_THRESHOLD_VND (mặc định 1.000.000 ₫).', 'Đặt AUDIT_DIGEST_WEBHOOK_URL để nhận bản tóm tắt mỗi đêm qua kênh chat.', 'Người bị nêu tên không tự giải trình cho mình.'] },
  '/admin/integrations': { title: 'Tích hợp đối tác', intro: 'Hàng đợi webhook gửi đi và khoá API đối tác.', tips: ['Bản tin lỗi tự thử lại giãn dần (30 giây, 1 phút, 2 phút…), quá WEBHOOK_MAX_ATTEMPTS lần (mặc định 8) thì vào hàng chết.', 'Đặt WEBHOOK_SIGNING_SECRET để đối tác kiểm chữ ký X-LC-Signature.', 'Xoay khoá: khoá mới dùng ngay, khoá cũ còn dùng trong số giờ ân hạn; đối tác đổi xong thì bấm Tắt khoá cũ ngay.'] },
  '/licenses': { title: 'Giấy phép, bảo hiểm', intro: 'Giấy phép, bảo hiểm, hợp đồng bảo trì của từng cơ sở.', tips: ['Hệ thống báo trước 60, 30, 7 ngày và khi hết hạn; đặt COMPLIANCE_WEBHOOK_URL hoặc ALERT_WEBHOOK_URL để nhận qua kênh chat.', 'Có giấy mới thì bấm Gia hạn: bản cũ ngừng theo dõi, cảnh báo cũ tự đóng.'] },
  '/executive': { title: 'Bảng điều hành chuỗi', intro: 'Sổ đặt phòng 30/60/90 ngày, TRevPAR, tiền thu trong ngày toàn chuỗi.', tips: ['Cùng kỳ là cùng thứ năm trước, tính các đặt phòng đã có tại cùng thời điểm.', 'TRevPAR = doanh thu thuần mọi dịch vụ / đêm phòng sẵn bán.'] },
  '/spa/therapists': { title: 'Kỹ thuật viên spa', intro: 'Tỷ lệ hoa hồng từng kỹ thuật viên.', tips: ['Hoa hồng chỉ tính khi lịch hoàn tất và đã thu đủ tiền hoặc ghi vào phòng khách đang ở.'] },
  '/owners': { title: 'Chủ sở hữu', intro: 'Hợp đồng chủ căn hộ / phòng gửi khai thác và quyết toán tháng.', tips: ['Đặt phòng chủ tự ở: tạo đặt phòng Nội bộ và chọn hợp đồng chủ sở hữu; hệ thống chặn ngày cấm và vượt số đêm miễn phí.', 'Quyết toán = doanh thu phòng trừ hoa hồng, vật tư, phí quản lý, quỹ FF&E, phí dọn lượt tự ở.', 'Bản in quyết toán không có tên khách.'] },
  '/reviews': { title: 'Đánh giá khách', intro: 'Đánh giá từ Google, OTA, khảo sát và phản hồi của khách sạn.', tips: ['Điểm dưới 4/5 hoặc nhắc an toàn, vệ sinh: phản hồi phải được quản lý duyệt.', 'Người soạn không tự duyệt phản hồi của mình.', 'Hệ thống không tự đăng: dán phản hồi lên kênh rồi bấm Đã đăng lên kênh.'] },
  '/property-costs': { title: 'Chi phí cơ sở', intro: 'Hợp đồng thuê, chỉ số điện nước, phân bổ chi phí nội bộ.', tips: ['Tiền thuê hiện tại tự tính theo mốc tăng giá.', 'Ghi chỉ số theo thứ tự ngày; thay đồng hồ thì đánh dấu Đồng hồ mới.', 'Phân bổ nội bộ bị loại trừ khi cộng lãi lỗ toàn chuỗi.', 'Tiêu thụ mỗi đêm phòng có khách tăng quá ngưỡng so với các kỳ trước thì hiện cảnh báo để kỹ thuật kiểm tra rò rỉ.'] },
  '/hk/linen': { title: 'Giao nhận đồ vải', intro: 'Phiếu gửi giặt hai chiều: gửi đi và đếm nhận về.', steps: ['Ghi số lượng từng loại đồ gửi đi, bấm Ghi phiếu gửi.', 'Khi xưởng trả về, bấm Nhận về, đếm đồ sạch và đồ hỏng.', 'Lệch số thì ghi lý do; phiếu thiếu được báo cho quản lý.'] },
  '/hk/assign': { title: 'Phân phòng buồng', intro: 'Giao phòng cần dọn cho từng nhân viên buồng.', steps: ['Lọc phòng (khách đi, đang ở, bẩn).', 'Chọn nhiều phòng, chọn nhân viên, bấm Giao.', 'Hoặc bấm "Chia đều" để chia tự động.'] },
  '/sales': { title: 'Đại lý, hợp đồng', intro: 'Đối tác (OTA, đại lý, công ty), hợp đồng giá và hạn mức công nợ.' },
  '/rates': { title: 'Giá, gói, dịch vụ', intro: 'Bảng giá (BAR, BB, NRF…), giá theo kỳ, gói đi kèm và chính sách huỷ.', tips: ['Giá đã gồm phí phục vụ 5% và VAT.', 'Mọi thay đổi giá có trong báo cáo "Lịch sử thay đổi giá".'] },
  '/revenue': { title: 'Lịch giá và giới hạn bán', intro: 'Giá từng đêm và giới hạn bán (ở tối thiểu, đóng bán, CTA/CTD) theo hạng phòng.', steps: ['Chọn bảng giá và kỳ.', 'Bấm ô để đổi giá một ngày, hoặc chọn nhiều ngày để đặt giá hàng loạt.', 'Đặt giới hạn bán cho ngày cao điểm.'], tips: ['Gợi ý giá theo công suất ở báo cáo "Gợi ý giá phòng".'] },
  '/dashboard': { title: 'Báo cáo kinh doanh', intro: 'Công suất, ADR, RevPAR, doanh thu và hoạt động hôm nay (đặt mới, huỷ, không đến).' },
  '/fnb': { title: 'Nhà hàng, bar', intro: 'Mở bàn, gọi món, gửi bếp, tính tiền.', steps: ['Chọn bàn trống để mở bill.', 'Gọi món, bấm Gửi bếp.', 'Tính tiền: thu ngay hoặc chuyển vào phòng khách đang ở.'], tips: ['Huỷ món đã gửi bếp và giảm giá bill có trong báo cáo kiểm soát.'] },
  '/kitchen': { title: 'Màn hình bếp, bar', intro: 'Món mới gọi theo từng khu bếp/bar; bấm khi làm xong.' },
  '/breakfast': { title: 'Soát ăn sáng', intro: 'Kiểm tra khách được ăn sáng theo gói và ghi nhận lượt ăn.' },
  '/spa': { title: 'Spa', intro: 'Lịch hẹn theo kỹ thuật viên và phòng trị liệu, tính tiền dịch vụ.' },
  '/gift-vouchers': { title: 'Phiếu quà tặng', intro: 'Bán, tra cứu và dùng phiếu quà tặng.' },
  '/accounting': { title: 'Kế toán', intro: 'Chứng từ, sổ cái, kỳ kế toán theo TT99.', tips: ['Khoá kỳ xong thì không sửa được chứng từ trong kỳ.'] },
  '/ar': { title: 'Công nợ phải thu', intro: 'Hoá đơn công nợ của đối tác, thu nợ và tuổi nợ.' },
  '/invoices': { title: 'Hoá đơn điện tử', intro: 'Xuất, tra cứu hoá đơn điện tử từ folio và bill.' },
  '/inventory': { title: 'Kho, mua hàng', intro: 'Yêu cầu mua, phiếu nhập/xuất, tồn kho.' },
  '/assets': { title: 'Tài sản', intro: 'Tài sản cố định, công cụ dụng cụ, chạy khấu hao hằng tháng.' },
  '/reports': {
    title: 'Trung tâm báo cáo', intro: 'Thư viện báo cáo theo nhóm; mỗi người chỉ thấy báo cáo theo quyền.',
    steps: ['Chọn báo cáo ở cột trái.', 'Chọn cơ sở và kỳ, bấm Xem.', 'In (lưu PDF) hoặc tải Excel.'],
    tips: ['Nhóm "Kiểm soát": sửa, huỷ, hoàn tiền, ghi đè giá; mặc định là ngày kinh doanh hiện tại.', 'Muốn nhận qua email hằng ngày/tuần/tháng: bấm "Gửi định kỳ qua email".'],
  },
  '/reports/schedules': { title: 'Gửi báo cáo định kỳ', intro: 'Tự đặt lịch nhận báo cáo qua email, kèm file Excel.', steps: ['Chọn báo cáo, cơ sở và kỳ số liệu.', 'Chọn lặp lại, giờ gửi, email nhận.', 'Bấm "Gửi thử ngay" để kiểm tra.'], tips: ['Báo cáo chạy theo quyền của người đặt lịch; tài khoản bị khoá thì lịch tự dừng.'] },
  '/hr': { title: 'Nhân sự', intro: 'Hồ sơ nhân viên, hợp đồng, ca làm, chấm công, nghỉ phép, đào tạo.' },
  '/payroll': { title: 'Bảng lương', intro: 'Tính lương tháng, bảo hiểm, thuế TNCN; duyệt thì ghi sổ kế toán.' },
  '/sc': { title: 'Quỹ phí phục vụ', intro: 'Chia phí phục vụ 5% cho nhân viên theo ngày công và KPI.' },
  '/me': { title: 'Của tôi', intro: 'Chấm công, đơn nghỉ phép, phiếu lương của chính mình.' },
  '/me/access': { title: 'Quyền của tôi', intro: 'Chức danh, vai trò và các thao tác bạn được phép làm ở từng cơ sở. Cần thêm quyền thì nhờ quản trị chuỗi.' },
  '/admin': { title: 'Quản trị', intro: 'Tài khoản, chức danh và quyền, công ty và cơ sở, cấu hình phòng, nhật ký hệ thống.', tips: ['Chỉ quản trị toàn chuỗi cấp được quyền quản trị.'] },
  '/admin/users': { title: 'Tài khoản', intro: 'Tạo tài khoản, gán chức danh theo cơ sở, khoá/mở khoá.', tips: ['Khoá tài khoản phải ghi lý do; nhân viên nghỉ việc tự khoá vĩnh viễn.'] },
  '/admin/positions': { title: 'Chức danh, phân quyền', intro: 'Ma trận quyền theo chức danh; một người có nhiều chức danh thì cộng quyền.' },
  '/admin/audit': { title: 'Nhật ký hệ thống', intro: 'Ai làm gì, lúc nào, trước và sau thay đổi.' },
  '/guest-services': { title: 'Dịch vụ khách, thất lạc', intro: 'Yêu cầu dịch vụ, đồ thất lạc và trả lại cho khách.' },
  '/residence': { title: 'Khai báo lưu trú', intro: 'Khai báo tạm trú cho khách; quét CCCD/hộ chiếu để điền nhanh.' },
  '/requests': { title: 'Yêu cầu khách', intro: 'Yêu cầu của khách gửi qua QR trong phòng; giao việc và đóng yêu cầu.' },
  '/messages': { title: 'Tin nhắn khách', intro: 'Tin nhắn gửi khách (xác nhận, nhắc trả phòng) và trạng thái gửi.' },
};

/** Trợ giúp của đường dẫn dài nhất khớp với trang đang xem */
export function helpFor(pathname: string): PageHelp | null {
  const p = pathname.replace(/\/+$/, '') || '/';
  let best: string | null = null;
  for (const k of Object.keys(PAGE_HELP)) {
    if (k === '/' ? p === '/' : p === k || p.startsWith(k + '/')) if (!best || k.length > best.length) best = k;
  }
  return best ? PAGE_HELP[best] : null;
}
