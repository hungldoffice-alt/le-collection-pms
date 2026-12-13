/**
 * Ghi chú phát hành "Có gì mới": hiện một lần cho từng tài khoản sau mỗi lần cập nhật máy, xem lại ở /whats-new.
 * QUY TẮC: mỗi PR có thay đổi người dùng thấy được phải thêm MỘT mục ở ĐẦU danh sách (id mới lớn hơn mục cũ, dạng
 * YYYY-MM-DD-<số>). Viết cho nhân viên, tiếng Việt dễ hiểu, không thuật ngữ kỹ thuật. Mục chỉ dành cho một số vai trò
 * thì ghi `roles`; không ghi = mọi người. Xem docs/RELEASE_NOTES.md.
 */
import { isNewerRelease } from '@lc/shared';

export type NoteRole = 'MANAGER' | 'FRONT_OFFICE' | 'ACCOUNTANT' | 'HOUSEKEEPING' | 'SPA' | 'FNB' | 'SALES' | 'STOREKEEPER' | 'HR' | 'VIEWER' | 'EXTERNAL_AUDITOR';
export interface ReleaseItem {
  kind: 'Mới' | 'Thay đổi' | 'Lưu ý';
  text: string;
  roles?: NoteRole[];
}
export interface ReleaseNote {
  id: string;
  date: string;
  title: string;
  /** Các PR trong lần cập nhật (để đối chiếu với bản cài trên máy) */
  prs: string;
  items: ReleaseItem[];
}

const ST: NoteRole = 'STOREKEEPER';
const FO: NoteRole = 'FRONT_OFFICE', MG: NoteRole = 'MANAGER', AC: NoteRole = 'ACCOUNTANT', HK: NoteRole = 'HOUSEKEEPING', HR: NoteRole = 'HR', SA: NoteRole = 'SALES', FNB: NoteRole = 'FNB', SPA: NoteRole = 'SPA', AUD: NoteRole = 'EXTERNAL_AUDITOR';

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    id: '2026-12-12-42',
    date: '2026-12-13',
    title: 'Hàng ra đảo: gom lô, hàng đi đường, hàng thiếu hỏng, vỏ bao bì',
    prs: 'Phase 173–176',
    items: [
      { kind: 'Mới', text: 'Trang Hàng ra đảo: gom nhiều đơn mua từ đất liền thành một lô xe / tàu, khai cước và phí cảng, máy chia vào giá nhập theo khối lượng hoặc giá trị hàng.', roles: [AC, MG, ST] },
      { kind: 'Mới', text: 'Từ lúc tàu chạy đến lúc dỡ hàng, giá trị hàng nằm ở TK 151 hàng đi đường và đã ghi công nợ nhà cung cấp, nhà xe. Lô quá giờ đến dự kiến hiện trên chuông; dời giờ đến cần ghi lý do.', roles: [AC, MG, ST] },
      { kind: 'Thay đổi', text: 'Hàng đang trên lô thì không nhận trực tiếp theo đơn mua nữa: dỡ hàng ở trang Hàng ra đảo, đếm đủ / thiếu / hỏng từng dòng. Hàng hỏng, ướt phải chụp ảnh.', roles: [AC, MG, ST] },
      { kind: 'Mới', text: 'Hàng thiếu, hỏng không vào kho mà thành phiếu đòi tiền nhà xe hoặc nhà cung cấp; kế toán trừ vào tiền phải trả, thu tiền hoặc xoá có lý do.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Theo dõi vỏ pallet, phuy, két có ký quỹ: nhận kèm hàng, gửi trả đất liền, nhà cung cấp hoàn tiền hoặc từ chối, ghi mất vỏ. Vỏ giữ quá 60 ngày được nhắc.', roles: [AC, MG, ST] },
    ],
  },
  {
    id: '2026-12-12-41',
    date: '2026-12-13',
    title: 'Giao diện theo quy chuẩn thương hiệu Le Collection 1.0',
    prs: 'Quy chuẩn thương hiệu',
    items: [
      { kind: 'Thay đổi', text: 'Màu và chữ mới theo quy chuẩn thương hiệu: xanh Teal làm màu chính, nền ngà, vàng chỉ để nhấn, chữ Montserrat. Biểu tượng LC và biểu tượng ứng dụng trên điện thoại vẽ lại từ file gốc cho sắc nét.' },
      { kind: 'Thay đổi', text: 'Tên và địa chỉ các cơ sở theo đúng quy chuẩn: Le Garden Resort & Spa Phú Quốc, Le Lodge & Glamping Cây Sao, Le Boutique Hotel Phú Quốc, Le Boutique Villa Jardin, Le Harmony Spa & Wellness. Chip chọn cơ sở hiện tên ngắn (Le Garden, Le Lodge, Le Boutique, Villa Jardin, Le Harmony).' },
      { kind: 'Thay đổi', text: 'Màu cơ sở: Le Garden và Le Lodge cùng màu xanh rừng, Le Boutique và Villa Jardin cùng màu san hô, Le Harmony san hô đậm. Hai cơ sở cùng màu thì nhìn tên để phân biệt.' },
      { kind: 'Lưu ý', text: 'Mọi bản in và tin nhắn gửi khách dùng một số điện thoại chung +84 792 932 666. Số 0972 932 666 là số sai, máy tự thay bằng số đúng. Tên pháp lý trên hoá đơn không đổi.' },
      { kind: 'Mới', text: 'Trang khách (khai nhận phòng trước, dịch vụ tại phòng, khảo sát, nâng hạng phòng) hiện logo của cơ sở và tiêu đề kiểu chữ có chân nhẹ nhàng hơn.', roles: [MG, FO] },
    ],
  },
  {
    id: '2026-12-12-40',
    date: '2026-12-13',
    title: 'An toàn lao động: báo sự cố, giấy khám sức khoẻ và an toàn thực phẩm, người trực PCCC / cứu hộ, phiếu hoá chất và đồ bảo hộ',
    prs: 'Phase 169–172',
    items: [
      { kind: 'Mới', text: 'Trang "An toàn lao động": mọi nhân viên báo được sự cố và việc suýt xảy ra tai nạn ngay trên điện thoại (báo suýt tai nạn có thể ẩn danh, không ai bị phạt vì báo). Tai nạn nặng báo ngay cho quản lý và nhân sự.' },
      { kind: 'Mới', text: 'Sổ sự cố: điều tra nguyên nhân gốc, giao hành động khắc phục có hạn, người khác xác nhận đã làm, đánh dấu từng việc phải làm theo quy định (sơ cứu, chi phí y tế, biên bản, khai báo, hồ sơ BHXH). Chỉ đóng sổ khi đủ. Có báo cáo tai nạn lao động 6 tháng và cả năm kèm tần suất trên 1 triệu giờ công.', roles: [MG, HR] },
      { kind: 'Mới', text: 'Giấy khám sức khoẻ và giấy tập huấn an toàn thực phẩm theo bộ phận (nhà hàng, bếp, xưởng nước, spa), chứng chỉ PCCC, cứu hộ, sơ cứu: bảng ai thiếu, ai sắp hết hạn, cảnh báo trước 30 ngày.', roles: [MG, HR] },
      { kind: 'Mới', text: 'Người trực an toàn: khai mỗi ca cần bao nhiêu người có chứng chỉ PCCC, cứu hộ hồ bơi, sơ cứu (có thể theo giờ mở cửa hồ bơi). Máy đối chiếu lịch xếp ca 7 ngày tới và báo ca thiếu người. Ghi biên bản diễn tập chữa cháy, cứu đuối, sơ cứu và nhắc khi đến hạn.', roles: [MG, HR] },
      { kind: 'Mới', text: 'Phiếu an toàn hoá chất (SDS) cho hoá chất giặt là, buồng phòng, hồ bơi, xưởng nước, bếp, spa: nguy hại, đồ bảo hộ bắt buộc, sơ cứu, nơi lưu phiếu. Máy báo hoá chất đang tồn kho mà chưa có phiếu. Ghi cấp phát đồ bảo hộ theo người và nhắc hạn thay.', roles: [MG, HR, HK, ST] },
      { kind: 'Lưu ý', text: 'Giấy, biên bản diễn tập, phiếu hoá chất, phiếu cấp đồ bảo hộ và sổ sự cố đã lưu không sửa được: ghi nhầm thì thu hồi hoặc ngừng dùng rồi ghi lại. Bộ phận Xưởng giặt (LAUNDRY) và Xưởng nước (PLANT) được thêm vào danh sách bộ phận.', roles: [MG, HR, HK, ST] },
    ],
  },
  {
    id: '2026-12-12-39',
    date: '2026-12-13',
    title: 'Hộp thư khách Zalo, WhatsApp, chat web; giữ phòng 15 phút kèm cọc VietQR; khách tự khai trước khi đến; mời khách cũ quay lại',
    prs: 'Phase 165–168',
    items: [
      { kind: 'Mới', text: 'Hộp thư khách: tin khách nhắn Zalo OA, WhatsApp và khung chat trên trang đặt phòng về một chỗ. Trả lời ngay trong PMS, thấy lịch sử ở và giá trị của khách (tự gắn hồ sơ khi số điện thoại khớp), ghi chú nội bộ, nhận về mình. Zalo chỉ cho nhắn tự do trong 48 giờ, WhatsApp 24 giờ từ tin cuối của khách.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Từ cuộc trò chuyện, xem phòng trống rồi bấm "Giữ 15 phút và gửi mã cọc": máy giữ đúng một phòng (không bán trùng qua OTA) và gửi khách liên kết VietQR. Tiền cọc về thì đặt phòng tự xác nhận; quá 15 phút chưa có tiền thì phòng tự nhả. Tab "Giữ phòng chờ cọc" theo dõi tỉ lệ chốt cọc.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Nhận phòng trước: tin gửi khách 48 giờ trước ngày đến có liên kết riêng để khách tự khai người ở (quét CCCD / hộ chiếu trên điện thoại), giờ đến, chuyến bay, xin xe đón và đặt trước spa. Trang "Nhận phòng trước" cho lễ tân xem ai đã khai; lễ tân vẫn đối chiếu giấy tờ gốc lúc nhận phòng.', roles: [FO, MG] },
      { kind: 'Mới', text: 'Mời khách cũ quay lại: khách trả phòng cách đây 90 hoặc 180 ngày (đã đồng ý nhận tin, chưa quay lại) nhận mã riêng chỉ dùng khi đặt trực tiếp. Trang "Mời khách cũ quay lại" bật chương trình, chọn mã khuyến mãi và xem tỉ lệ đổi mã, hoa hồng OTA tránh được.', roles: [MG, SA] },
      { kind: 'Lưu ý', text: 'Khách nhắn STOP, HỦY hoặc DỪNG thì không nhận mã mời quay lại nữa. Khi xoá dữ liệu khách theo yêu cầu, tin nhắn hộp thư và mã chưa dùng của khách cũng bị xoá.' },
    ],
  },
  {
    id: '2026-12-12-38',
    date: '2026-12-13',
    title: 'Giao diện gọn và mượt hơn: trang chủ lễ tân, chi tiết đặt phòng, cảnh báo theo mức khẩn',
    prs: 'Rà giao diện 8 phân hệ',
    items: [
      { kind: 'Thay đổi', text: 'Trang chủ Lễ tân chỉ còn 8 ô việc hằng ngày (Quầy lễ tân, Lịch phòng, Sơ đồ phòng, Đặt phòng, Thu ngân, Khai báo lưu trú, Yêu cầu khách, Kiểm toán đêm). Các công cụ khác nằm trong mục "Công cụ mở rộng", bấm để mở.', roles: [FO, MG] },
      { kind: 'Mới', text: 'Việc cần làm của lễ tân có thêm: khách quá giờ trả phòng (đỏ), khách đến chưa xếp phòng, khách đang ở chưa khai báo lưu trú, yêu cầu của khách quá 15 phút chưa nhận. Ô "Đang ở" giờ đếm cả phòng quá giờ trả nên khớp với công suất.', roles: [FO, MG] },
      { kind: 'Thay đổi', text: 'Sắp lại menu: Đội xe, công tơ, nhiên liệu chuyển sang Kế toán, kho. Bán vượt, Mời nâng hạng phòng, Gói liên cơ sở chuyển sang Kinh doanh. Đánh giá khách và Trung tâm danh tiếng gộp thành "Đánh giá & uy tín"; Bất khả kháng và Bản tin bão, mất điện gộp thành "Sự cố & bất khả kháng". Đường dẫn cũ vẫn mở được.' },
      { kind: 'Mới', text: 'Chuông thông báo chia nhóm Khẩn cấp, Vận hành, Hệ thống; có việc khẩn thì số trên chuông chuyển đỏ. Thêm cảnh báo: chưa chạy Night Audit, khoá cửa lỗi hoặc pin yếu, giá OTA rẻ hơn giá web, tin nhắn gửi khách lỗi, kết nối ngoài bị gián đoạn.' },
      { kind: 'Mới', text: 'Trang Tổng quan: dải số liệu toàn chuỗi (công suất, khách đến và đi, lịch spa hôm nay, cảnh báo chưa xử lý). Thẻ cơ sở báo "Trễ Night Audit" kèm nút chạy, thẻ đang chọn được viền nổi. Thẻ Harmony Spa có số lịch hẹn, % phòng trị liệu đã dùng, kỹ thuật viên trong ca. Ô chọn cơ sở có "Tất cả cơ sở".', roles: [MG, AC, FO] },
      { kind: 'Mới', text: 'Sơ đồ phòng gắn nhãn VIP, Còn nợ, Thiếu khai báo ngay trên ô phòng. Thẻ phòng buồng phòng báo khoá cửa mất kết nối hoặc pin yếu.', roles: [FO, HK, MG] },
      { kind: 'Mới', text: 'Chi tiết đặt phòng: thanh nút ở đầu trang gồm Mở folio (ngăn trượt bên phải, thu tiền ngay tại chỗ), In chứng từ (folio tạm tính, phiếu đăng ký lưu trú tiếng Việt, English, song ngữ, phiếu ăn sáng) và nút ••• (Nhân bản, Hồ sơ khiếu nại thẻ, Huỷ trả phòng).', roles: [FO, MG, AC] },
      { kind: 'Thay đổi', text: 'Ô "Khách trả tiền phòng" giờ là ô tích cố định: tích = khách trả, bỏ tích = công ty, đại lý hoặc OTA trả. Khi bỏ tích, thẻ Tiền hiện riêng Folio công ty / đại lý (tiền phòng, trạng thái công nợ) và Folio khách phát sinh, để không ai nhầm là đặt phòng 0 đồng.', roles: [FO, MG, AC, SA] },
      { kind: 'Mới', text: 'Khách đang ở hoặc đã trả phòng mà thiếu quốc tịch hoặc số giấy tờ: chi tiết đặt phòng hiện băng cảnh báo "Chưa khai báo lưu trú" và nút Bổ sung giấy tờ mở khung nhập (quét CCCD / hộ chiếu được) ngay tại chỗ.', roles: [FO, MG] },
      { kind: 'Thay đổi', text: 'Sau khi trả phòng, đặt phòng chỉ xem: không sửa ghi nợ, hạn mức, không huỷ hay chuyển dòng folio (cần điều chỉnh thì nhờ kế toán giảm trừ). Huỷ trả phòng nằm trong nút •••, chỉ quản lý, bắt buộc ghi lý do, và bị khoá khi đã xuất hoá đơn điện tử.', roles: [FO, MG, AC] },
      { kind: 'Mới', text: 'Folio có nút "Thanh toán VietQR": tạo mã QR đúng bằng số còn phải thu và mở trang cho khách quét.', roles: [FO, AC, MG] },
      { kind: 'Mới', text: 'Yêu cầu của khách có đồng hồ đếm ngược 15 phút ngay trên thẻ, chuyển vàng khi còn dưới 5 phút và đỏ khi quá hạn.', roles: [FO, HK, MG] },
      { kind: 'Lưu ý', text: 'Nhận phòng mà khách chính hoặc người ở cùng chưa có số giấy tờ: máy vẫn cho nhận nhưng ghi nhật ký kiểm soát. Nếu công ty bật chế độ chặn, quản lý ca ghi lý do để cho nhận.', roles: [FO, MG] },
      { kind: 'Mới', text: 'Màn hình F&B hiện số suất ăn sáng sáng mai (bản gửi bếp lúc 18:00). Đóng ca thu ngân có chênh lệch thì hiện khung cảnh báo đỏ ghi rõ thừa hay thiếu bao nhiêu.', roles: [FNB, MG, AC] },
      { kind: 'Mới', text: 'Xuất hoá đơn: bảng xem trước có dòng tổng hợp theo từng thuế suất (8%, 10%…). Danh sách đối tác có thanh dư nợ so hạn mức. Lịch giá báo khi OTA đang rẻ hơn giá đặt trực tiếp.', roles: [AC, SA, MG] },
      { kind: 'Thay đổi', text: 'Giao diện mượt hơn: chuyển trang hiện mờ dần, khung chờ màu kem thay cho màn trắng, nút lún nhẹ khi bấm, hộp thoại và ngăn trượt mở êm. Máy bật chế độ giảm chuyển động thì tự tắt hiệu ứng.' },
    ],
  },
  {
    id: '2026-12-12-37',
    date: '2026-12-13',
    title: 'Khai trương cơ sở mới: cổng nghiệm thu nhà thầu, danh mục sẵn sàng khai trương, giữ lại tiền bảo hành, mở bán dần',
    prs: 'Phase 161–164',
    items: [
      { kind: 'Mới', text: 'Trang Dự án cải tạo có thêm loại "Trước khai trương". Mỗi mốc của dự án này là một cổng nghiệm thu: bàn giao mặt bằng, hoàn thiện 50%, chạy thử cơ điện, nghiệm thu hoàn thành. Phải nghiệm thu đúng thứ tự, nghiệm thu hoàn thành xong mới hoàn tất được dự án.', roles: [MG, AC] },
      { kind: 'Thay đổi', text: 'Hoá đơn nhà thầu gắn vào mốc dự án phải ghi vào tài khoản xây dựng dở dang, chi phí trả trước hoặc tài sản (2413, 242, 211, 213), không ghi vào chi phí vận hành. Hoá đơn ghi sai tài khoản cần huỷ và nhập lại.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Dự án mới mặc định giữ lại 5% mỗi hoá đơn nhà thầu đến hết thời hạn bảo hành (mặc định 12 tháng từ ngày nghiệm thu hoàn thành). Phần giữ lại không trả được khi lập phiếu chi cho nhà thầu. Trang dự án hiện số được trả và số đang giữ lại.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Ghi lỗi công trình trong thời hạn bảo hành ngay trên trang dự án. Còn lỗi đang mở thì chưa trả tiền giữ lại. Quản lý đóng lỗi khi nhà thầu sửa xong, hoặc miễn kèm lý do.', roles: [MG, AC, HK] },
      { kind: 'Mới', text: 'Trang Khai trương cơ sở mới: danh mục sẵn sàng gồm giấy phép kinh doanh, nghiệm thu PCCC, giấy chứng nhận ANTT, VSATTP, chạy thử phần mềm, kênh OTA và nhận tiền VietQR. Máy tự kiểm giấy phép trong kho hồ sơ và thiết lập phần mềm. Quản lý đánh dấu xong kèm bằng chứng, quản trị toàn chuỗi ký từng mục.', roles: [MG, AC, HR] },
      { kind: 'Lưu ý', text: 'Cơ sở mới chỉ chuyển sang Đang hoạt động (mở bán công khai) khi mọi mục bắt buộc trong danh mục sẵn sàng đã được ký.', roles: [MG] },
      { kind: 'Mới', text: 'Mở bán dần sau khai trương: quản lý đặt các giai đoạn, ví dụ 30% số phòng trong 2 tuần đầu, 60% hai tuần sau, rồi 100%. Mỗi đêm bán tới trần thì máy từ chối đặt thêm, kể cả qua kênh. Trong thời gian này không mở bán vượt.', roles: [MG, SA, FO] },
      { kind: 'Mới', text: 'Kế hoạch tuyển dụng trước khai trương: số người cần cho từng bộ phận trước một ngày. Máy so với nhân viên đã nhận việc và báo bộ phận còn thiếu người khi còn 14 ngày tới mốc.', roles: [MG, HR] },
    ],
  },
  {
    id: '2026-12-12-36',
    date: '2026-12-13',
    title: 'Chống lạm dụng khuyến mãi và điểm thưởng, truy xuất và thu hồi lô nước, người dự phòng vị trí then chốt, sổ rủi ro',
    prs: 'Phase 157–160',
    items: [
      { kind: 'Mới', text: 'Chương trình khuyến mãi có thêm mục Cách dùng: "Mỗi khách một lần" hoặc "Chỉ lần ở đầu tiên". Máy so số điện thoại và số giấy tờ của khách với mọi lần ở trong chuỗi, nên một người tạo nhiều hồ sơ cũng không dùng lại được mã. Khi nhận phòng, giấy tờ đã quét được so lại; trùng thì quản lý được báo.', roles: [SA, MG, FO] },
      { kind: 'Thay đổi', text: 'Mỗi ví điểm thưởng có trần tích và dùng điểm trong một ngày. Tích vượt trần thì điểm được giữ lại chờ quản lý duyệt ở trang Điểm thưởng. Dùng điểm vượt trần thì máy chặn; quản lý được giao quyền đánh dấu "Cho phép vượt trần" kèm lý do.', roles: [FO, MG, AC] },
      { kind: 'Lưu ý', text: 'Khi đóng ca, nếu một thu ngân giảm giá tay trên hơn 5% số folio, bill đã thanh toán trong ca (ca có từ 20 folio, bill trở lên), quản lý nhận cảnh báo.', roles: [MG, AC] },
      { kind: 'Mới', text: 'Trang Truy xuất, thu hồi lô nước: xưởng ghi nhật ký xử lý nước mỗi ca (TDS trước và sau RO, đèn UV, ozone dư). Mỗi lô nước truy được ngược về nhật ký của ngày chạy, lô phôi, nắp, nhãn đã dùng và kết quả kiểm nghiệm; xuôi tới từng nơi đã nhận.', roles: [ST, HK, MG, AC] },
      { kind: 'Thay đổi', text: 'Lô nước chỉ kết luận đạt được khi ngày chạy mẻ có nhật ký xử lý nước đạt. Nhớ ghi nhật ký ca trước khi kiểm nghiệm lô.', roles: [ST, HK, MG] },
      { kind: 'Mới', text: 'Thu hồi lô nước một lần bấm: số còn ở xưởng bị khoá không giao được nữa, máy lập danh sách nơi đã nhận và báo ngay các cơ sở đó. Quản lý cơ sở nhận ghi đã thu về, đã dùng hết hay đã huỷ; xưởng đóng đợt khi mọi nơi có kết quả.', roles: [ST, MG, FO, FNB] },
      { kind: 'Mới', text: 'Trang Vị trí then chốt, quyền thay: kế toán trưởng, kiểm toán đêm, trưởng buồng phòng, trưởng kỹ thuật và trưởng xưởng cần một người phụ trách và ít nhất một người dự phòng đã được đào tạo. Chỗ nào thiếu người dự phòng được báo hằng tháng.', roles: [HR, MG] },
      { kind: 'Mới', text: 'Khi ai đó vắng, quản lý giao quyền thay một chức danh cho người khác trong khoảng thời gian định sẵn (tối đa 30 ngày). Hết giờ thì quyền tự mất. Người đang dùng quyền thay thấy dòng báo ở đầu màn hình.', roles: [MG, HR] },
      { kind: 'Mới', text: 'Trang Sổ rủi ro: bản đồ nhiệt theo từng cơ sở, từng công ty và cả chuỗi, gom tự động từ cảnh báo an ninh, công nợ quá hạn, giấy phép sắp hết hạn, nước thải, lỗi khoá cửa, thiếu người dự phòng, lô nước, nghĩa vụ thuế. Quản lý ghi thêm rủi ro riêng, người chịu trách nhiệm và hạn rà soát.', roles: [MG, AC] },
    ],
  },
  {
    id: '2026-12-12-35',
    date: '2026-12-13',
    title: 'Phạt hụt phòng của đoàn, xưởng giặt ba luồng, hợp đồng điện tử ký số, vốn lưu động',
    prs: 'Phase 153–156',
    items: [
      { kind: 'Mới', text: 'Sự kiện, đoàn có trang Hụt phòng / ăn uống: ghi số đêm phòng cam kết, phần trăm được hụt, doanh thu ăn uống tối thiểu và giá phạt. Trước ngày đến 30, 14 và 7 ngày, chốt ngày tự so số phòng khách đã đặt với mức cam kết và ghi phần phạt vào folio tổng của đoàn, rồi mới nhả phòng chưa đặt.', roles: [SA, MG, AC, FO] },
      { kind: 'Lưu ý', text: 'Từ mốc soát đầu tiên, điều khoản hụt phòng bị khoá. Muốn đổi thì làm phụ lục hợp đồng và điều chỉnh trên folio. Phí phạt đã ghi không tự hoàn khi đoàn đặt thêm phòng.', roles: [SA, MG, AC] },
      { kind: 'Mới', text: 'Trang Xưởng giặt: nhận đồ giặt của khách theo từng món, mỗi món có mã thẻ. Món có vết bẩn, rách, phai phải chụp ảnh trước khi giặt. Màn hình đếm ngược giờ trả, quá hạn thì báo. Khi giao đồ, tiền giặt tự ghi vào folio của khách.', roles: [FO, HK, MG] },
      { kind: 'Mới', text: 'Xưởng giặt nhận đồ của khách sỉ bên ngoài: ghi số lượng nhận, khi giao ghi số giao, số hỏng và người nhận ký ngay trên màn hình. Thiếu hoặc hỏng thì máy tự mở khiếu nại; quản lý quyết bồi thường, kế toán ghi đã trả.', roles: [HK, ST, MG, AC] },
      { kind: 'Thay đổi', text: 'Đồ vải giữa các cơ sở gửi giặt tự hiện ở tab Đồ vải nội bộ của xưởng. Một mẻ giặt chỉ chạy một loại (đồ khách, khách sỉ hoặc đồ vải), không trộn lẫn.', roles: [HK, ST, MG] },
      { kind: 'Mới', text: 'Trang Hợp đồng điện tử: lập hợp đồng giá, hợp đồng tín dụng hoặc hợp đồng nhà cung cấp, tải bản nháp, bản đối tác đã ký số và bản công ty ký số. Máy kiểm tra tệp có đủ chữ ký và đúng là ký tiếp trên bản trước. Hợp đồng sắp hết hạn được báo trước 30 ngày.', roles: [SA, MG, AC] },
      { kind: 'Thay đổi', text: 'Hợp đồng giá mới tạo sẽ ở trạng thái "Chờ hợp đồng điện tử ký đủ" và chỉ có hiệu lực khi hợp đồng điện tử gắn kèm được hai bên ký số. Tăng hạn mức công nợ cho đối tác cần hợp đồng tín dụng đã ký đủ; hợp đồng hết hạn thì hợp đồng giá ngừng và hạn mức hạ xuống.', roles: [SA, MG, AC] },
      { kind: 'Mới', text: 'Trang Vốn lưu động: số ngày thu tiền khách, số ngày tồn kho, số ngày trả nhà cung cấp và chu kỳ tiền mặt theo từng tháng, từng công ty và cả chuỗi. Chỉ số vượt ngưỡng hoặc tăng mạnh được đánh dấu.', roles: [AC, MG] },
    ],
  },
  {
    id: '2026-12-12-34',
    date: '2026-12-13',
    title: 'Sổ đồ thất lạc có ảnh và niêm phong két, phiếu quà tặng hết hạn, theo dõi pin khoá cửa, dự phòng thuế GTGT và TNDN',
    prs: 'Phase 149–152',
    items: [
      { kind: 'Thay đổi', text: 'Sổ đồ thất lạc: chọn nhóm đồ và giá ước tính khi ghi sổ. Ghi số phòng thì máy tự tìm khách đang ở hoặc khách vừa trả phòng đó để liên hệ. Mỗi lần chuyển nơi cất, thêm ảnh, ghi chú đều lưu lại, không sửa được. Ô tìm kiếm tìm đồ ở mọi cơ sở.', roles: [FO, HK, MG] },
      { kind: 'Mới', text: 'Đồ giá trị cao (tiền, trang sức, điện thoại, máy tính, giấy tờ tuỳ thân hoặc giá từ 2 triệu): chụp ảnh lúc tìm thấy, niêm phong cất két ghi số niêm phong. Khi trả khách phải ghi loại giấy tờ và 4 ký tự cuối số giấy tờ đã đối chiếu, chụp biên bản có chữ ký; gửi chuyển phát phải có mã vận đơn và ảnh biên nhận.', roles: [FO, HK, MG] },
      { kind: 'Lưu ý', text: 'Đồ thường giữ đủ 90 ngày mới thanh lý; đồ giá trị cao không có người nhận chỉ được giao nộp công an hoặc UBND xã kèm biên bản. Thanh lý do quản lý thực hiện.', roles: [FO, HK, MG] },
      { kind: 'Mới', text: 'Bán phiếu quà tặng có hai loại: phiếu giá trị (dùng nhiều lần đến hết tiền) và phiếu gói dịch vụ (ví dụ một lần massage, dùng một lần). Chọn cơ sở được dùng phiếu; để trống là dùng ở mọi cơ sở cùng công ty.', roles: [FO, SPA, FNB, AC, MG] },
      { kind: 'Mới', text: 'Phiếu quà tặng hết hạn còn tiền: chốt ngày tự ghi số còn lại vào thu nhập và chuyển phiếu sang Hết hạn. Kế toán xem danh sách phiếu đã hết hạn, phiếu sắp hết hạn trong 30 ngày để nhắc khách, và khôi phục phiếu (gia hạn) khi có lý do.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Trang Khoá cửa thông minh: khai khoá cho từng phòng, nhập phần trăm pin hoặc tải danh sách. Pin dưới 20% hoặc khoá mất tín hiệu sẽ tự mở phiếu kỹ thuật; nếu khách sắp đến phòng đó trong 4 giờ thì phiếu ưu tiên cao, đứng đầu danh sách bảo trì.', roles: [HK, MG, FO] },
      { kind: 'Thay đổi', text: 'Phòng có khoá mất tín hiệu sẽ không được máy tự xếp cho khách đặt online, danh sách chờ hay nâng hạng cho đến khi kỹ thuật bấm xử lý xong. Lễ tân vẫn xếp tay được nếu cần.', roles: [FO, HK, MG] },
      { kind: 'Mới', text: 'Trang Dự phòng thuế GTGT, TNDN: số thuế GTGT phải nộp từng kỳ, thuế TNDN tạm tính từ đầu năm (đã cộng chi phí không được trừ), số đã nộp, còn phải nộp. Kế toán ghi thêm khoản điều chỉnh có lý do; chỉ huỷ được, không sửa.', roles: [AC, MG] },
      { kind: 'Thay đổi', text: 'Dự báo dòng tiền 13 tuần giữ sẵn tiền nộp thuế theo đúng hạn từng kỳ. Trước hạn nộp 10 ngày máy nhắc chuẩn bị tiền, báo rõ nếu tiền mặt và tiền gửi không đủ. Ở Lịch thuế có thể chọn thuế suất TNDN cho từng công ty.', roles: [AC, MG] },
    ],
  },
  {
    id: '2026-12-12-33',
    date: '2026-12-13',
    title: 'Lịch bảo trì chỉ xem, hạn mức tín dụng tổng của đối tác, danh mục quy chuẩn thương hiệu, lợi nhuận theo phân khúc khách',
    prs: 'Phase 145–148',
    items: [
      { kind: 'Mới', text: 'Khi có lịch bảo trì hệ thống, mọi màn hình hiện băng đếm ngược từ 30 phút trước để mọi người lưu việc đang làm. Trong giờ bảo trì vẫn xem được sơ đồ phòng, danh sách khách đang ở, nhưng chưa lưu được thay đổi (nhận phòng, thu tiền, ghi folio): ghi tay và nhập lại sau.' },
      { kind: 'Mới', text: 'Quản trị lên lịch bảo trì ở trang Lịch bảo trì hệ thống: chọn giờ bắt đầu (báo trước ít nhất 30 phút), thời lượng, nội dung báo; kết thúc sớm, gia hạn hoặc huỷ. Bảo trì khẩn cấp bắt đầu ngay và phải ghi lý do.', roles: [MG] },
      { kind: 'Mới', text: 'Đối tác có hạn mức công nợ: máy cộng công nợ chưa thu, khách đang ở và các đặt phòng sắp tới trên mọi cơ sở. Vượt hạn mức thì không nhận thêm đặt phòng trả sau của đối tác đó; thu cọc trên đặt phòng, nhận tiền đối tác nộp trước, hoặc quản trị cho vượt có thời hạn thì đặt tiếp được.', roles: [FO, SA, AC, MG] },
      { kind: 'Mới', text: 'Trang Công nợ có tab Hạn mức tín dụng tổng (tài khoản cấp chuỗi): từng đối tác đã dùng bao nhiêu phần trăm hạn mức, đặt phòng nào đang tính vào dư nợ.', roles: [AC, SA, MG] },
      { kind: 'Mới', text: 'Danh mục quy chuẩn thương hiệu chung chuỗi: ga gối, nội thất, sơn, điều hoà, thiết bị vệ sinh, đèn, cây cảnh, đồ dùng phòng. Mặt hàng kho gắn mã quy chuẩn; đổi quy chuẩn thì tạo phiên bản mới, bản cũ vẫn giữ để đối chiếu.', roles: [ST, AC, MG, HK, FNB, SPA] },
      { kind: 'Thay đổi', text: 'Yêu cầu mua có thể chọn dự án cải tạo. Nếu trong yêu cầu có mặt hàng lệch quy chuẩn, người lập phải ghi lý do và yêu cầu chờ người có quyền duyệt lệch quy chuẩn; mua thường vẫn được đánh dấu lệch chuẩn để theo dõi nhưng không bị chặn.', roles: [ST, AC, MG, HK, FNB, SPA] },
      { kind: 'Mới', text: 'Lợi nhuận góp theo phân khúc khách (trực tiếp, OTA, doanh nghiệp, đoàn MICE, đại lý, lưu trú dài ngày): doanh thu phòng trừ khuyến mãi, phòng miễn phí, hoa hồng kênh và chi phí vật tư, giặt là, điện nước mỗi đêm phòng. Xem từng cơ sở hoặc toàn chuỗi, tải Excel.', roles: [MG, AC, SA] },
    ],
  },
  {
    id: '2026-12-12-32',
    date: '2026-12-13',
    title: 'Công nợ ngoại tệ, trung tâm danh tiếng, gói dùng dịch vụ ở cơ sở khác, chi phí hạ tầng mỗi phòng',
    prs: 'Phase 141–144',
    items: [
      { kind: 'Mới', text: 'Công nợ đại lý tính bằng USD hoặc EUR: đặt tiền tệ thanh toán cho đại lý, hoá đơn ghi số ngoại tệ và tỷ giá. Khi thu tiền, nhập số ngoại tệ và tỷ giá ngân hàng; lúc cấn trừ máy tự tính chênh lệch tỷ giá lãi hoặc lỗ và ghi sổ.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Trang Công nợ có thêm tab Tỷ giá, đánh giá lại: xem số dư ngoại tệ còn mở theo tỷ giá mới (chỉ để xem, không ghi sổ) và tải Excel.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Trung tâm danh tiếng: đánh giá nhập tay hoặc tải tệp CSV được tự gắn chủ đề (phòng, sạch sẽ, nhân viên, ăn uống, spa, giá…). Đánh giá thấp phải có người liên hệ khách trong 30 phút, quá hạn máy báo quản lý.', roles: [FO, MG, SA] },
      { kind: 'Thay đổi', text: 'Khảo sát sau lưu trú có điểm thấp được chuyển thành đánh giá cần khôi phục, hiện trong hàng chờ của trung tâm danh tiếng.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Gói giá có thể kèm dịch vụ dùng ở cơ sở khác cùng công ty (ví dụ ở Boutique, dùng spa ở Garden). Mỗi đêm kiểm toán máy tạo phiếu quyền dùng; nhân viên cơ sở cung cấp bấm "Đã dùng" ở trang Quyền dùng gói, doanh thu được chuyển sang cơ sở đó.', roles: [FO, SPA, FNB, MG, AC] },
      { kind: 'Lưu ý', text: 'Quyền dùng gói hết hạn sau ngày trả phòng; quản lý có thể huỷ quyền chưa dùng kèm lý do.', roles: [FO, SPA, FNB, MG] },
      { kind: 'Mới', text: 'Ảnh kiểm tra cũ được nén nhỏ lại, hồ sơ pháp lý cũ chuyển sang kho lưu trữ giá rẻ (khi quản trị bật), mở xem vẫn như cũ. Trang Chi phí hạ tầng ghi chi phí máy chủ, sao lưu và chia cho từng cơ sở theo dung lượng và số phòng.', roles: [MG, AC] },
    ],
  },
  {
    id: '2026-12-12-31',
    date: '2026-12-13',
    title: 'Sổ nước thải và chất thải nguy hại, tip điện tử chia theo giờ công, điều chuyển hàng trong cụm, tỉ trọng kênh',
    prs: 'Phase 137–140',
    items: [
      { kind: 'Mới', text: 'Sổ vận hành trạm xử lý nước thải: ghi mỗi ngày lưu lượng, pH, hoá chất và kết quả phòng thí nghiệm. Số đo vượt QCVN 14:2025 hoặc giới hạn giấy phép thì máy tự mở phiếu sửa chữa và báo quản lý. Ghi rồi không sửa, sai thì ghi bản sửa có lý do. Tải sổ tháng Excel để xuất trình khi kiểm tra.', roles: [HK, MG] },
      { kind: 'Mới', text: 'Chất thải nguy hại (bóng đèn huỳnh quang, pin, ắc quy, can hoá chất, dầu thải…): ghi từng lô, máy nhắc trước khi quá 1 năm lưu giữ; ghi chuyển giao cho đơn vị có giấy phép, ngày nhận lại liên chứng từ và lưu bản scan.', roles: [HK, MG] },
      { kind: 'Mới', text: 'Tip khách trả qua thẻ, VietQR, chuyển khoản: kế toán ghi ở trang Chia phí phục vụ, tab Tip. Tip đích danh trả thẳng người được tip, tip chung chia cùng quỹ phí phục vụ cuối tháng và cộng vào lương.', roles: [AC, MG, HR] },
      { kind: 'Mới', text: 'Kỳ chia phí phục vụ có thể chọn chia theo giờ công đã chấm nhân trọng số bộ phận (ngày vắng không phép không được tính). Duyệt kỳ cần bảng công tháng đã khoá.', roles: [MG, AC, HR] },
      { kind: 'Mới', text: 'Điều chuyển hàng giữa các cơ sở cùng cụm: mặt hàng sắp thiếu được so với hàng dư và lô sắp hết hạn ở cơ sở gần; đề xuất nhận, cơ sở bên kia đồng ý là phiếu chuyển kho lập ngay.', roles: [ST, AC, MG] },
      { kind: 'Thay đổi', text: 'Lập yêu cầu mua mà cơ sở cùng cụm còn hàng chuyển được thì máy báo; muốn vẫn mua ngoài phải ghi lý do.', roles: [ST, AC, MG, FNB, HK] },
      { kind: 'Mới', text: 'Tỉ trọng doanh thu theo kênh 30 ngày qua và 60 ngày tới: máy báo khi một OTA chiếm quá 40% hoặc khách trực tiếp cộng doanh nghiệp dưới 25%; quản lý ghi kế hoạch xử lý.', roles: [MG, SA] },
    ],
  },
  {
    id: '2026-12-12-30',
    date: '2026-12-13',
    title: 'Hồ sơ sự cố khách niêm phong, cộng tác viên giới thiệu, chặn giá mua bất thường, khoá sổ năm',
    prs: 'Phase 133–136',
    items: [
      { kind: 'Mới', text: 'Hồ sơ sự cố khách (trượt ngã, chấn thương, ngộ độc, mất cắp…): lập ngay tại chỗ gồm diễn biến, sơ cứu, chuyển viện, nhân chứng, đoạn camera, ảnh. Bấm "Nộp và niêm phong" thì không ai sửa được nữa, thông tin mới ghi bằng phụ lục. Toàn văn chỉ quản lý cơ sở, pháp chế, quản trị xem được, mỗi lần xem đều ghi lại.', roles: [FO, HK, SPA, FNB, MG] },
      { kind: 'Mới', text: 'Cộng tác viên giới thiệu khách: ghi mã giới thiệu trên đặt phòng, hoa hồng tính trên tiền phòng khi khách đã trả phòng và thanh toán đủ; đặt phòng huỷ thì huỷ hoa hồng.', roles: [SA, MG, AC, FO] },
      { kind: 'Mới', text: 'Chi hoa hồng cộng tác viên cá nhân từ 5 triệu đồng một lần trở lên máy khấu trừ 10% thuế TNCN (theo Nghị định 253/2026, từ 01/07/2026), ghi sổ và lập sổ khấu trừ tải Excel để khai 05/KK-TNCN. Nhân viên có hợp đồng lao động thì chi qua lương.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Chặn giá mua bất thường: đơn mua, nhận hàng, phiếu nhập từ nhà cung cấp có giá vượt giá trần hợp đồng hoặc cao hơn giá bình quân 90 ngày quá 8% sẽ bị giữ lại, chờ quản trị hoặc kế toán trưởng duyệt mới nhận hàng được.', roles: [ST, AC, MG] },
      { kind: 'Mới', text: 'Khoá sổ năm: kiểm đủ 12 tháng đã khoá, cân đối, TK 911 bằng 0; đặt cạnh nhau sổ cái và sổ chi tiết của phải thu, phải trả, tiền cọc, điểm thưởng, kho; khoá thì chốt số dư đầu năm sau (tải Excel, CSV nhập MISA) và chuyển 4212 sang 4211. Năm đã khoá không mở lại được tháng nào.', roles: [AC, MG] },
    ],
  },
  {
    id: '2026-12-12-29',
    date: '2026-12-13',
    title: 'Lịch nộp thuế và BHXH, tồn và định mức đồ vải, điểm thưởng cả chuỗi, sức khoẻ kết nối ngoài',
    prs: 'Phase 129–132',
    items: [
      { kind: 'Mới', text: 'Lịch nộp thuế, BHXH, báo cáo: máy tự lập hạn tờ khai GTGT, TNCN, tạm nộp và quyết toán TNDN, thuế nhà thầu, BHXH, báo cáo tài chính năm (hạn rơi vào cuối tuần, ngày lễ thì dời sang ngày làm việc). Nhắc trước 30, 15, 3 ngày. Bấm "Đã nộp" phải ghi số biên nhận.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Giấy phép ANTT, PCCC, an toàn thực phẩm và công bố hợp quy nước đóng chai được nhắc thêm trước 15 và 3 ngày; gia hạn phải ghi số giấy phép mới.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Tồn, định mức đồ vải: xem số đồ tại cơ sở, đang chuyển, ở xưởng giặt; so với định mức 3 lượt cho toàn bộ phòng, dưới 2,8 lượt máy báo mua thêm. Ghi nhập đồ mới, kiểm đếm, ghi hỏng / mất (quản lý).', roles: [HK, MG, AC, ST] },
      { kind: 'Thay đổi', text: 'Giao nhận đồ vải: khi nhận về có thêm cột "Giặt lại" (đồ xưởng giữ lại giặt lại, không tính thiếu) và nút "Xưởng đã nhận".', roles: [HK, MG] },
      { kind: 'Mới', text: 'Điểm thưởng cả chuỗi (chưa bật, chờ chủ đầu tư chốt tỉ lệ): khách thành viên tích điểm khi trả phòng, ăn uống, spa và dùng điểm như một hình thức thanh toán ở bất kỳ cơ sở nào. Bill nhà hàng không gắn phòng thì nhập số điện thoại khách để tích hoặc trả bằng điểm.', roles: [FO, FNB, SPA, MG, AC] },
      { kind: 'Mới', text: 'Sức khoẻ kết nối ngoài: một màn hình cho biết hoá đơn điện tử, webhook, VietQR, khoá cửa, khai báo lưu trú đang ổn hay trễ. Trễ quá 5 phút máy tự gửi lại; ngừng quá 30 phút máy báo quản trị.', roles: [MG] },
    ],
  },
  {
    id: '2026-12-12-28',
    date: '2026-12-13',
    title: 'Spa xoay tua và liệu trình đôi, dự báo ăn sáng cho bếp, giá vốn món theo tuần, hợp đồng thuê, doanh thu nhiều chiều',
    prs: 'Phase 125–128',
    items: [
      { kind: 'Mới', text: 'Spa: trang Xoay tua kỹ thuật viên cho biết ai nhận khách kế tiếp (ít tua nhất, ít phút hơn, tua cũ hơn). Đặt lịch "Tự xếp" theo đúng thứ tự này và chỉ xếp người trong ca, đủ kỹ năng. Khách yêu cầu đích danh thì đánh dấu, người đó không mất lượt.', roles: [SPA, MG, FO] },
      { kind: 'Mới', text: 'Spa: đặt liệu trình đôi (hai khách cùng giờ, hai kỹ thuật viên, một phòng đôi); dịch vụ VIP chỉ xếp phòng VIP.', roles: [SPA, MG, FO] },
      { kind: 'Mới', text: 'Spa: ghi tip khi xong lịch hoặc sau đó (tiền mặt, thẻ, chuyển khoản). Tip là tiền của kỹ thuật viên, không vào hoá đơn khách. Đã ghi thì chỉ quản lý sửa.', roles: [SPA, MG, FO] },
      { kind: 'Mới', text: 'Quản lý khai kỹ năng từng kỹ thuật viên, phòng 2 giường và phòng VIP ở Kỹ thuật viên, hoa hồng. Bảng kê hoa hồng và tip theo kỳ: tải Excel, in có ô ký.', roles: [MG, AC] },
      { kind: 'Mới', text: 'Dự báo ăn sáng: 18:00 hằng ngày máy gửi bếp số khách ăn sáng sáng mai (người lớn, trẻ em, theo gói ăn và quốc tịch). Có đặt mới hay huỷ sau giờ gửi thì màn hình báo chênh lệch, bấm "Tính lại và gửi bếp".', roles: [FNB, FO, MG] },
      { kind: 'Mới', text: 'Giá vốn món theo tuần: sáng thứ Hai máy so nguyên liệu thực xuất cho nhà hàng, bar với định mức món đã bán của tuần trước. Lệch quá 3% (thừa hoặc thiếu) thì báo bếp trưởng, quản lý; bếp trưởng ghi giải trình một lần.', roles: [FNB, MG, AC] },
      { kind: 'Mới', text: 'Hợp đồng thuê mặt bằng: khai bậc tăng giá từng năm, thời gian miễn tiền thuê, phần trăm doanh thu trả thêm và hoàn cọc. Cuối tháng kế toán bấm "Trích trước tháng này" để ghi chi phí thuê (Nợ 6427 / Có 335); khi nhận hoá đơn bên cho thuê ghi Nợ 335 / Có 331.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Doanh thu nhiều chiều: xem doanh thu toàn chuỗi, bấm để đi xuống pháp nhân, cơ sở, phòng / ẩm thực / spa / giặt là / nhà máy nước, rồi kênh bán. Doanh thu nội bộ giữa các cơ sở được loại khi cộng chuỗi. Tải Excel được.', roles: [MG, AC] },
    ],
  },
  {
    id: '2026-12-12-27',
    date: '2026-12-12',
    title: 'Chia phòng theo điểm công, mua hàng không hoá đơn (bảng kê 02/TNDN), đối soát phòng thực tế, quy tắc tự động',
    prs: 'Phase 121–124',
    items: [
      { kind: 'Mới', text: 'Phân công buồng phòng: nút "Chia cân bằng theo điểm công" chia phòng cho người có ca hôm nay sao cho tổng điểm mỗi người gần bằng nhau (phòng trả 100, khách ở tiếp 50, tổng vệ sinh 200, villa 150; quản lý chỉnh được). Xem trước rồi mới áp dụng.', roles: [HK, MG] },
      { kind: 'Thay đổi', text: 'Thẻ phòng trên màn Buồng phòng hiện loại việc, điểm, khách VIP đến, xin nhận sớm và giờ đến; phòng của khách VIP / nhận sớm / đến sớm được xếp dọn trước và tự cập nhật khi lễ tân sửa đặt phòng.', roles: [HK, MG, FO] },
      { kind: 'Mới', text: 'Sửa đặt phòng có ô "Khách xin nhận phòng sớm" để buồng phòng dọn phòng đó trước.', roles: [FO, MG] },
      { kind: 'Mới', text: 'Mua hàng không hoá đơn (hải sản, rau quả của người đánh bắt, trồng): chụp ảnh hàng lúc nhận, ghi người bán và số căn cước, chứng từ trả tiền; lưu là nhập kho luôn. Kế toán lập Bảng kê 02/TNDN theo tháng, theo pháp nhân (tải Excel, in có ô ký).', roles: [ST, AC, MG] },
      { kind: 'Lưu ý', text: 'Mua của cùng người bán trong ngày từ 5 triệu đồng phải chuyển khoản mới được trừ khi tính thuế; trả tiền mặt thì hệ thống hỏi xác nhận và ghi là không được trừ.', roles: [ST, AC, MG] },
      { kind: 'Mới', text: 'Trang Đối soát phòng thực tế: phòng trống / huỷ / không đến / đã trả mà vẫn có người mở cửa, buồng phòng thấy đã có người ở, điện nước tăng hay thẻ chưa thu hồi. Dấu hiệu nghiêm trọng báo ngay cho quản lý; mỗi dấu hiệu cần giải trình.', roles: [MG] },
      { kind: 'Mới', text: 'Màn Buồng phòng có nút "Phòng trống mà có người đã ở" để báo ngay cho quản lý.', roles: [HK, MG] },
      { kind: 'Mới', text: 'Quy tắc tự động: khi có đặt phòng mới, khách nhận / trả phòng, phòng đổi trạng thái hay thu tiền, nếu đúng điều kiện thì tự gắn nhãn khách, báo bộ phận, yêu cầu đồ chào mừng hoặc dọn phòng trước. Không có hành động về tiền hay giá; có thử trước và nhật ký từng lần chạy.', roles: [MG] },
    ],
  },
  {
    id: '2026-12-12-26',
    date: '2026-12-12',
    title: 'Điều tiết kênh OTA, khách có thể không đến, kiểm tra chất lượng (QA), bản tin bão và báo cáo thiệt hại',
    prs: 'Phase 117–120',
    items: [
      { kind: 'Mới', text: 'Trang Điều tiết kênh OTA: khi đêm gần kín, hệ thống gợi ý đóng hoặc đặt tối thiểu số đêm cho kênh hoa hồng cao. Anh/chị đóng trên OneCMS rồi bấm "Đã đóng trên kênh"; công suất giảm thì có gợi ý mở lại.', roles: [MG, SA] },
      { kind: 'Thay đổi', text: 'Tạo đặt phòng từ kênh đang đóng / hạn chế phải ghi lý do; đặt phòng đó được đánh dấu lọt kênh để đối chiếu.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Trang Khách có thể không đến: điểm rủi ro theo cọc, ngày đặt, kênh, lịch sử. Khách rủi ro cao vào danh sách cần gọi xác nhận lại; trang đặt phòng có nút Đã xác nhận / Khách huỷ / Không liên lạc được.', roles: [FO, MG, SA] },
      { kind: 'Thay đổi', text: 'Giới hạn bán vượt giờ không vượt số khách dự kiến không đến của hạng / đêm đó, và cần kế hoạch chuyển khách (thứ tự cơ sở chị em cùng cụm) trước khi bật. Chuyển khách phải theo thứ tự đó; bỏ qua cơ sở còn phòng thì ghi lý do.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Kiểm tra chất lượng (QA): quản lý chấm theo bộ tiêu chuẩn thương hiệu, có ảnh. Mục dưới ngưỡng tự thành việc khắc phục (CAPA) có hạn cho bộ phận; quản lý khác người sửa mới được đóng. Điểm QA vào KPI tháng của quản lý cơ sở.', roles: [MG, FO, HK, FNB, SPA, HR] },
      { kind: 'Mới', text: 'Trang Bản tin bão, mất điện, thiệt hại: ghi bản tin chính thức (cơ quan phát, số hiệu, giờ), quản lý khác người ghi xác minh và gắn vào sự kiện bất khả kháng. Báo cáo thiệt hại (tải Excel, in có ô ký) tách phần đã có chứng cứ để gửi bảo hiểm.', roles: [FO, MG, AC] },
    ],
  },
  {
    id: '2026-12-12-25',
    date: '2026-12-12',
    title: 'Ngân sách mua hàng, 3 báo giá, điểm nhà cung cấp, đội xe, QR dịch vụ phòng theo lượt ở',
    prs: 'Phase 113–116',
    items: [
      { kind: 'Mới', text: 'Ngân sách mua hàng theo tháng, quý cho từng bộ phận (Kho, mua hàng, thẻ Ngân sách): xem đã ghi sổ, đã cam kết, còn lại.', roles: [AC, MG] },
      { kind: 'Thay đổi', text: 'Yêu cầu mua vượt ngân sách bộ phận không duyệt thường được nữa: chờ ban giám đốc bấm Duyệt vượt ngân sách, có lý do. Bộ phận chưa đặt ngân sách thì như cũ.', roles: [AC, MG, ST, FNB, HK, SPA, FO, SA] },
      { kind: 'Thay đổi', text: 'Đơn mua từ 20 triệu (cộng các đơn cùng nhà cung cấp trong tuần) cần 3 báo giá ghi trong yêu cầu mua, hoặc ngoại lệ một nguồn do quản trị duyệt. Không chọn giá thấp nhất thì ghi lý do.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Nhận hàng có thể ghi số trả lại do lỗi và lý do. Thẻ Nhà cung cấp chấm điểm đúng hẹn, hàng lỗi, hoá đơn khớp đơn; dưới 70 điểm hiện đỏ.', roles: [AC, MG, ST] },
      { kind: 'Thay đổi', text: 'Bấm Hoàn tất chuyến đưa đón phải nhập công tơ mét đầu và cuối chuyến (xe thuê ngoài có thể tắt). Trang Đội xe mới: km chạy không có chuyến, chuyến dài hơn tuyến chuẩn, tiêu hao nhiên liệu so với định mức.', roles: [FO, MG, AC] },
      { kind: 'Thay đổi', text: 'QR dịch vụ phòng giờ cấp theo lượt ở: nhận phòng xong, in phiếu QR ở trang đặt phòng đưa khách. Đổi phòng, trả phòng là mã cũ hết hiệu lực. QR dán cố định trong phòng tắt mặc định.', roles: [FO, MG, HK] },
      { kind: 'Mới', text: 'Yêu cầu của khách chưa ai bấm Nhận việc sau 15 phút hiện đỏ và báo quản lý trực. Thẻ Đúng hạn ở trang Yêu cầu khách cho biết tỷ lệ nhận việc đúng hạn.', roles: [FO, MG, HK, FNB, SPA] },
    ],
  },
  {
    id: '2026-12-12-24',
    date: '2026-12-12',
    title: 'Hồ sơ khách chung toàn chuỗi, dị ứng, hoá đơn nội bộ, thuế TTĐB, so giá OTA',
    prs: 'Phase 109–112',
    items: [
      { kind: 'Thay đổi', text: 'Khách cũ đặt lại (cùng số điện thoại hoặc email và cùng họ tên, kể cả gõ không dấu, số viết kiểu khác) được nhận ra và dùng lại hồ sơ cũ, không tạo hồ sơ trùng. Email, điện thoại của đại lý dùng cho nhiều khách khác tên thì không gộp.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Ghi dị ứng, ăn kiêng, gối, giường, phòng ưa thích của khách một lần, mọi cơ sở đều thấy. Dị ứng hiện đỏ trên đặt phòng và hồ sơ khách.', roles: [FO, MG, SA, FNB, SPA] },
      { kind: 'Mới', text: 'Hồ sơ khách có giá trị khách toàn chuỗi (phòng, nhà hàng, spa) và hạng VIP gợi ý theo số đêm, doanh thu; người có quyền bấm Áp hạng.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Gửi đồ giặt ở xưởng của cơ sở chị em: chọn cơ sở đó trên phiếu gửi giặt để cuối tháng lập hoá đơn nội bộ.', roles: [HK, MG] },
      { kind: 'Mới', text: 'Hoá đơn nội bộ giữa các cơ sở (nước bình 20L, giặt là) lập theo kỳ từ sổ giao bình và phiếu giặt; lãi lỗ toàn chuỗi loại trừ phần nội bộ.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Quy tắc thuế theo bộ phận: mát-xa, karaoke chịu thuế tiêu thụ đặc biệt 30%, phí phục vụ không tính VAT, phí thu hộ, khoản chi hộ. Không đặt quy tắc thì tính như cũ.', roles: [AC, MG] },
      { kind: 'Mới', text: 'So giá web với OTA: nhập giá Agoda, Booking… theo đêm, đêm nào web đắt hơn thì báo đỏ. Trang Google Hotel Ads, Tripadvisor tính chi phí trên doanh thu so với hoa hồng OTA.', roles: [MG, SA] },
    ],
  },
  {
    id: '2026-12-12-23',
    date: '2026-12-12',
    title: 'Phát thông báo ra loa bằng giọng nói',
    prs: 'Phát thông báo ra loa',
    items: [
      { kind: 'Mới', text: 'Phát thông báo ra loa: gõ câu, chọn bộ phận (lễ tân, buồng phòng, bếp, kỹ thuật hoặc tất cả). Loa của bộ phận đó kêu chuông, đọc bằng giọng tiếng Việt và hiện chữ. Có hẹn giờ, đọc lặp 2 đến 3 lần, thông báo khẩn (chuông khác, màn hình đỏ).', roles: [FO, MG, HK, FNB] },
      { kind: 'Mới', text: 'Nhật ký thông báo ghi ai gửi, lúc nào, loa nào đã nhận và đã đọc.', roles: [FO, MG, HK, FNB] },
      { kind: 'Mới', text: 'Quản lý: dựng loa bằng máy tính nhỏ, TV box hoặc điện thoại cũ cắm ampli, mở trang /loa, nhập mã 6 số trên màn hình máy vào mục Máy loa. Máy loa không cần tài khoản nhân viên.', roles: [MG] },
      { kind: 'Mới', text: 'Quản lý bật đọc tự động từng loại việc mới: phòng vừa trả cần dọn, khách gửi yêu cầu từ mã QR trong phòng, bếp có món mới, đặt phòng mới qua web, nhận chuyển khoản, báo hỏng cho kỹ thuật. Mặc định tắt.', roles: [MG] },
      { kind: 'Lưu ý', text: 'Loa đặt ở sảnh, nhà hàng (khu khách) chỉ đọc câu người gửi chọn phát cho khách; không đọc tên khách, số tiền hay việc tự động.' },
    ],
  },
  {
    id: '2026-12-12-22',
    date: '2026-12-12',
    title: 'Nhắc khai báo lưu trú 21:30, phòng miễn phí cho đoàn, phụ tùng thiết yếu và bảo hành thiết bị',
    prs: 'Gia cố Phase 105–108',
    items: [
      { kind: 'Mới', text: 'Khai báo lưu trú: mỗi người có trạng thái chưa khai, đã xuất file (chờ khai trên cổng) hoặc đã khai. 21:30 mỗi tối hệ thống nhắc lễ tân các khách đang ở chưa khai báo để xong trước 23 giờ.', roles: [FO, MG] },
      { kind: 'Mới', text: 'Đoàn theo hợp đồng đại lý: cho phòng-đêm miễn phí (FOC, vd 1 phòng cho mỗi 15 phòng trả tiền) trên trang sự kiện. Đoàn giảm phòng làm vượt điều kiện thì phải thu hồi trước khi trả phòng.', roles: [SA, MG, FO] },
      { kind: 'Mới', text: 'Hợp đồng đại lý có bậc thưởng sản lượng năm: xem số phòng-đêm đã ở, bậc đạt, còn bao nhiêu tới bậc sau; kế toán trích trước thưởng hằng tháng.', roles: [SA, MG, AC] },
      { kind: 'Mới', text: 'Phụ tùng thiết yếu theo thiết bị (máy phát, chiller, lọc RO…): luôn giữ tối thiểu trong kho, thiếu thì báo hằng ngày. Báo hỏng thiết bị còn bảo hành hiện ngay hãng bảo hành và hạn hãng phải phản hồi.', roles: [HK, MG, ST] },
      { kind: 'Mới', text: 'Quản trị hệ thống: trang Dự phòng khác vùng theo dõi bản sao dữ liệu ở máy dự phòng (mất tối đa 5 phút dữ liệu, chạy lại trong 15 phút).', roles: [MG] },
    ],
  },
  {
    id: '2026-12-12-21',
    date: '2026-12-12',
    title: 'Dự báo nhân sự 14 ngày, giá đối thủ và chỉ số ARI, điện theo khung giờ cao điểm',
    prs: 'Gia cố Phase 101–104',
    items: [
      { kind: 'Mới', text: 'Dự báo nhân sự 14 ngày: số người cần cho lễ tân, buồng phòng, spa, ăn uống tính từ sổ đặt phòng, so với lịch phân ca. Lệch quá 15% thì có cảnh báo nhân sự.', roles: [MG, HR] },
      { kind: 'Mới', text: 'Giá đối thủ: thêm khách sạn đối thủ, nhập giá từng đêm (hoặc dán từ bảng tính), xem chỉ số ARI cạnh công suất và RevPAR. Đêm giá lệch nhiều so với đối thủ được tô màu.', roles: [MG] },
      { kind: 'Mới', text: 'Xưởng giặt, nước: khi ghi mẻ, ghi thêm giờ máy chạy. Mẻ chạy giờ cao điểm giá điện (17:30-22:30, thứ Hai đến thứ Bảy) mà không có lý do khẩn sẽ báo trưởng xưởng. Trang mới "Điện theo khung giờ".', roles: [ST, HK, MG, AC] },
      { kind: 'Mới', text: 'Ghi chỉ số công tơ điện 3 giá: chọn biểu thấp điểm, bình thường hoặc cao điểm khi ghi.', roles: [MG, AC] },
    ],
  },
  {
    id: '2026-12-12-20',
    date: '2026-12-12',
    title: 'Sổ yêu cầu của khách về dữ liệu cá nhân, điểm sức khoẻ thiết bị, bản tin sáng 07:30',
    prs: 'Gia cố Phase 97–100',
    items: [
      { kind: 'Mới', text: 'Trang Dữ liệu cá nhân của khách: nút "Ghi nhận yêu cầu" khi khách xin xoá dữ liệu, xin bản sao hoặc rút đồng ý. Mỗi yêu cầu có hạn 72 giờ, quá hạn tô đỏ; hoàn tất yêu cầu xoá sẽ ẩn danh khách.', roles: [MG] },
      { kind: 'Mới', text: 'Trang Bảo trì thiết bị: chấm điểm sức khoẻ 0-100 cho chiller, máy phát, máy giặt công nghiệp, lọc RO… Dưới 60 điểm hệ thống tự mở phiếu kiểm tra phòng ngừa. Kỹ thuật nhận việc, ghi kết quả; xong phiếu bảo dưỡng thì ngày bảo dưỡng tự cập nhật.', roles: [HK, MG] },
      { kind: 'Mới', text: 'Bản tin sáng: doanh thu hôm qua so chỉ tiêu ngày, tiền thu, khách đến đi hôm nay, khách VIP, đoàn và các cờ đỏ (phòng hỏng quá hạn, sự cố chưa đóng, kho dưới mức đặt hàng, hoá đơn điện tử trễ). Tự gửi email lúc 07:30 khi đã khai báo người nhận. Quản lý đặt chỉ tiêu doanh thu tháng ngay trên trang.', roles: [MG, AC] },
      { kind: 'Lưu ý', text: 'Số giấy tờ của khách giờ ghi lại thời điểm nhập và người nhập; khi xoá vì quá hạn lưu, hồ sơ ghi ngày đã xoá.', roles: [MG, FO] },
    ],
  },
  {
    id: '2026-12-12-19',
    date: '2026-12-12',
    title: 'Hoá đơn điện tử tách nhóm thuế và lưu bản gửi đi; lãi lỗ trước và sau phân bổ; theo dõi tên miền, chữ ký số; hoá đơn mua từ 5 triệu; đối chiếu thuế năm',
    prs: 'Gia cố Phase 93–96',
    items: [
      { kind: 'Thay đổi', text: 'Hoá đơn điện tử: mỗi dòng ghi rõ nhóm (lưu trú, ăn uống, đồ uống có cồn, spa, phí phục vụ...) với đúng thuế suất của dòng đó. Bản gửi đi được lưu lại kèm dấu vân tay (sha256) để đối chiếu khi cần.', roles: [AC, MG, FO] },
      { kind: 'Mới', text: 'Trang Hoá đơn điện tử báo đỏ khi có hoá đơn chưa có mã của cơ quan thuế sau 60 phút, gửi lỗi, hoặc đã sang ngày: hoá đơn máy tính tiền phải gửi trong ngày.', roles: [AC, MG, FO] },
      { kind: 'Thay đổi', text: 'Báo cáo "Lãi lỗ toàn chuỗi theo cơ sở" có thêm cột phân bổ chi phí văn phòng công ty: GOP trước phân bổ và lợi nhuận sau phân bổ đặt cạnh nhau.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Trang Giấy phép có thêm tài sản số của công ty: tên miền, chữ ký số, chứng chỉ SSL, thuê bao OTA, email. Báo trước 45 và 15 ngày, kèm chi phí gia hạn 12 tháng tới.', roles: [AC, MG] },
      { kind: 'Thay đổi', text: 'Trả nhà cung cấp hoá đơn từ 5 triệu qua ngân hàng: nhập số chứng từ chuyển khoản. Trả tiền mặt thì hệ thống hỏi xác nhận và tự loại thuế GTGT của hoá đơn đó khỏi khấu trừ.', roles: [AC] },
      { kind: 'Mới', text: 'Trang "Đối chiếu thuế năm": doanh thu trên PMS, hoá đơn điện tử, tiền khách trả trước cuối năm và hoá đơn mua trả tiền mặt trên một trang, tải được Excel cho thanh tra, kiểm toán.', roles: [AC, MG] },
    ],
  },
  {
    id: '2026-12-12-18',
    date: '2026-12-12',
    title: 'Nhắc nợ tự động và khoá tín dụng; buồng phòng kiểm phòng khi trả phòng; chứng từ ghi sổ MISA / FAST; KPI tháng',
    prs: 'Gia cố Phase 89–92',
    items: [
      { kind: 'Mới', text: 'Trang "Tuổi nợ, nhắc nợ, khoá tín dụng": công nợ theo pháp nhân, cơ sở, đối tác chia 0–30, 31–60, 61–90, trên 90 ngày quá hạn. Hệ thống tự gửi sao kê cho đối tác 3 ngày trước hạn, quá hạn 1 ngày và 15 ngày.', roles: [AC, MG, SA] },
      { kind: 'Thay đổi', text: 'Đối tác còn hoá đơn quá hạn trên 30 ngày không chuyển thêm công nợ và không nhận đặt phòng trả sau được. Thu đủ phần quá hạn là hết khoá; chỉ quản trị hệ thống cho vượt có thời hạn.', roles: [FO, AC, SA, MG] },
      { kind: 'Mới', text: 'Danh sách khách đi có nút "Gọi kiểm phòng": màn hình buồng phòng báo chuông ngay, buồng phòng bấm "Không dùng gì" hoặc kê minibar, bồi thường hư hỏng (kèm ảnh) vào folio trước khi thu tiền.', roles: [FO, HK, MG] },
      { kind: 'Mới', text: 'Trang "Chứng từ ghi sổ MISA / FAST": xuất sổ cái thành cặp Nợ / Có theo ngày hoặc gộp tháng, đổi số tài khoản theo bảng ánh xạ (ví dụ doanh thu phòng, spa riêng tài khoản chi tiết).', roles: [AC, MG] },
      { kind: 'Mới', text: 'Trang "KPI tháng theo bộ phận": điểm lễ tân, buồng phòng, xưởng tính từ số liệu thật trong hệ thống; hết tháng bấm Chốt để tính thưởng.', roles: [HR, MG] },
    ],
  },
  {
    id: '2026-12-12-17',
    date: '2026-12-12',
    title: 'Dự án cải tạo theo mốc nghiệm thu; kiểm nước trước khi giao; sổ kiểm thực 3 bước; sổ giao ca',
    prs: 'Gia cố Phase 85–88',
    items: [
      { kind: 'Mới', text: 'Trang "Dự án cải tạo": ngân sách, các mốc thanh toán nhà thầu. Hoá đơn nhà thầu chỉ trả được sau khi quản lý nghiệm thu mốc, có bản scan biên bản ký hai bên.', roles: [MG, AC] },
      { kind: 'Mới', text: 'Phòng đang thi công không xếp được khách; phòng sát công trình không xếp khách VIP hoặc khách ghi cần yên tĩnh. Hệ thống báo ngay khi chọn phòng.', roles: [FO, MG] },
      { kind: 'Mới', text: 'Xưởng nước: mỗi lô phải ghi pH, TDS và tiệt trùng UV / ozone. Lô chưa kiểm hoặc không đạt không giao được; khi giao bình phải chọn lô đã đạt.', roles: [ST, MG] },
      { kind: 'Mới', text: 'Trang "Sổ kiểm thực 3 bước": ghi kiểm trước chế biến, trong chế biến, trước khi ăn và lưu mẫu từng món 24 giờ. Thiếu bước hoặc thiếu mẫu sau giờ kết thúc bữa sẽ báo quản lý.', roles: [FNB, MG] },
      { kind: 'Mới', text: 'Trang "Sổ giao ca": ghi việc dở cho ca sau (khách VIP đến, folio chưa xong, kỹ thuật, sự cố). Việc mức Cao / Khẩn phải được người nhận ca lễ tân tick đã đọc mới mở ca được.', roles: [FO, HK, FNB, MG, AC] },
    ],
  },
  {
    id: '2026-12-12-16',
    date: '2026-12-12',
    title: 'Kho ảnh có duyệt; kiểm tra PCCC bằng mã QR; phiếu đăng ký, phiếu thu cọc tiếng Anh',
    prs: 'Gia cố Phase 81–84',
    items: [
      { kind: 'Mới', text: 'Trang "Kho ảnh, tài liệu thương hiệu": tải ảnh đại diện, ảnh từng hạng phòng, thực đơn spa, sơ đồ. Ảnh chỉ hiện trên trang đặt phòng sau khi quản lý duyệt.', roles: [MG, SA] },
      { kind: 'Mới', text: 'Trang "Kiểm tra PCCC, thiết bị": quét tem QR tại bình chữa cháy, đầu báo khói, máy phát, hồ bơi bằng điện thoại, chụp ảnh tại chỗ, ghi số đo pH, clo, nhiên liệu. Số đo ngoài ngưỡng hoặc quá hạn chưa kiểm sẽ báo quản lý.', roles: [HK, FO, MG] },
      { kind: 'Mới', text: 'Đặt phòng có thêm "Phiếu đăng ký lưu trú" và "Phiếu thu cọc"; cùng folio tạm tính in được tiếng Việt, tiếng Anh hoặc song ngữ (tự chọn theo quốc tịch khách).', roles: [FO, MG, AC] },
      { kind: 'Thay đổi', text: 'Trang đặt phòng trực tuyến hiện ảnh cơ sở và ảnh hạng phòng đã duyệt.' },
    ],
  },
  {
    id: '2026-12-12-15',
    date: '2026-12-12',
    title: 'Mô phỏng mở cơ sở mới; phí thương hiệu, quản lý; cập nhật máy không làm gián đoạn',
    prs: 'Gia cố Phase 77–80',
    items: [
      { kind: 'Mới', text: 'Trang "Mô phỏng mở cơ sở mới": nhập số phòng, vốn đầu tư; hệ thống lấy số liệu thật của chuỗi để tính công suất hoà vốn, tháng thu hồi vốn và bảng độ nhạy theo giá × công suất.', roles: [MG, AC] },
      { kind: 'Mới', text: 'Kế toán: trang "Phí thương hiệu, quản lý" đặt mức phí cho từng cơ sở; bảng kê tháng tự lập khi khoá sổ, tải được Excel.', roles: [AC, MG] },
      { kind: 'Thay đổi', text: 'Khi cập nhật máy, hệ thống chờ các thao tác đang làm dở hoàn tất rồi mới khởi động lại, hạn chế lỗi giữa chừng.' },
    ],
  },
  {
    id: '2026-12-12-14',
    date: '2026-12-12',
    title: 'Điểm đặt hàng theo phòng đã đặt và mùa biển động; giá hợp đồng theo mùa; báo cáo sống xanh; khoá khẩn cấp',
    prs: 'Gia cố Phase 73–76',
    items: [
      { kind: 'Mới', text: 'Kho: trang "Điểm đặt hàng động" gợi ý cần đặt bao nhiêu trước chuyến tàu, theo số phòng đã đặt, số ngày hàng đi đường và mùa biển động (khai mùa đệm ngay trên trang).', roles: ['STOREKEEPER', AC, MG] },
      { kind: 'Mới', text: 'Kinh doanh: hợp đồng đại lý có bảng giá theo mùa; đặt phòng theo hợp đồng tự lấy giá mùa cho từng đêm. Allotment quá hạn cut-off được ghi nhận nhả mỗi giờ, hợp đồng hết hạn tự tắt.', roles: [SA, MG, FO] },
      { kind: 'Mới', text: 'Trang "Phát triển bền vững": điện, nước mỗi đêm khách, số chai nhựa tránh được nhờ xưởng nước. Buồng phòng, lễ tân ghi khách chọn dùng lại khăn hoặc không dọn phòng.', roles: [MG, SA, HK, FO] },
      { kind: 'Lưu ý', text: 'Khi có sự cố an ninh, quản trị hệ thống có thể bật "Khoá khẩn cấp": mọi người bị đăng xuất và không đăng nhập được cho tới khi mở khoá. Lúc đó làm theo phiếu giấy / bản in dự phòng.' },
    ],
  },
  {
    id: '2026-12-12-13',
    date: '2026-12-12',
    title: 'Xưởng giặt, nước đóng chai; chấm công chống gian lận; quản lý thiết bị đăng nhập; hiệu quả tiếp thị',
    prs: 'Gia cố Phase 69–72',
    items: [
      { kind: 'Mới', text: 'Trang Xưởng giặt, nước, vỏ bình: ghi từng mẻ (thành phẩm, phế phẩm), xem hiệu suất so với mục tiêu; nguyên liệu lấy từ kho được xuất kho cùng lúc. Sổ vỏ bình 20L theo dõi số vỏ đang ở từng nơi nhận và tiền ký quỹ.', roles: ['STOREKEEPER', HK, MG, AC] },
      { kind: 'Mới', text: 'Chấm công: có ô nhập mã điểm chấm công. Cơ sở bật yêu cầu thì nhân viên nhập mã 6 số đang hiện trên màn hình đặt tại cơ sở (mã đổi mỗi phút). Điện thoại báo vị trí giả bị từ chối.' },
      { kind: 'Mới', text: 'Màn hình mã chấm công: quản lý mở trên máy tính bảng tại quầy hoặc phòng nhân viên.', roles: [MG, HR] },
      { kind: 'Mới', text: 'Của tôi > Bảo mật đăng nhập: xem các máy đang đăng nhập tài khoản của bạn, thu hồi máy lạ hoặc máy dùng chung quên đăng xuất, hoặc đăng xuất mọi máy khác.' },
      { kind: 'Mới', text: 'Quản trị > Tài khoản > Thiết bị: quản lý thu hồi phiên trên máy bị mất của nhân viên mà không khoá cả tài khoản.', roles: [MG] },
      { kind: 'Mới', text: 'Trang Chiến dịch, hiệu quả tiếp thị: tạo chiến dịch (mã trùng utm_campaign trên đường dẫn quảng cáo), ghi chi phí quảng cáo, xem doanh thu ròng theo kênh và chiến dịch sau hoa hồng, giảm giá và quảng cáo.', roles: [SA, MG, AC] },
      { kind: 'Lưu ý', text: 'Sau lần cập nhật này mỗi người đăng nhập lại một lần trên mỗi máy để hệ thống ghi nhận thiết bị.' },
    ],
  },
  {
    id: '2026-12-12-12',
    date: '2026-12-12',
    title: 'Bất khả kháng (bão, huỷ chuyến), định biên nhân sự, kiểm soát sau Night Audit',
    prs: 'Gia cố Phase 65–68',
    items: [
      { kind: 'Mới', text: 'Trang Bất khả kháng: khi có bão hoặc chuyến bay, tàu bị huỷ, quản lý khai báo sự kiện theo ngày. Trong thời gian đó lễ tân được miễn phí huỷ, giữ tiền cọc làm tín dụng cho lần đặt sau và gia hạn cho khách kẹt lại với giá hỗ trợ. Mỗi lần làm ghi lý do (số chuyến bị huỷ).', roles: [FO, MG, AC] },
      { kind: 'Mới', text: 'Trang Định biên, cảnh báo hợp đồng: số người được duyệt cho từng bộ phận, báo trước 30 ngày khi hợp đồng sắp hết hạn, báo khi vượt định biên hoặc nhân viên chưa đăng ký BHXH.', roles: [HR, MG] },
      { kind: 'Thay đổi', text: 'Đổi nhân viên sang Tạm đình chỉ hoặc Đã nghỉ việc: tài khoản phần mềm bị khoá ngay, các phiên đang mở bị đăng xuất, lịch ca từ hôm nay bị gỡ và không xếp ca được nữa.', roles: [HR, MG] },
      { kind: 'Mới', text: 'Trang Ngoại lệ kiểm soát: sau mỗi Night Audit hệ thống tự tìm phòng có khách giá 0 không rõ lý do, khách đã trả phòng còn nợ, giảm trừ chia nhỏ dưới ngưỡng duyệt. Quản lý, kế toán ghi giải trình.', roles: [MG, AC, AUD] },
      { kind: 'Lưu ý', text: 'Ngày có bão: đánh không đến miễn phí ở trang Bất khả kháng trước khi chạy Night Audit, vì Night Audit vẫn tự thu phí không đến như thường.', roles: [FO, MG] },
    ],
  },
  {
    id: '2026-12-12-11',
    date: '2026-12-12',
    title: 'Đối soát ngân hàng, dòng tiền 13 tuần, đăng nhập 2 lớp',
    prs: 'Gia cố Phase 61–64',
    items: [
      { kind: 'Mới', text: 'Trang Đối soát ngân hàng: dán sao kê từ internet banking, hệ thống tự khớp với chứng từ. Khoản không khớp được để treo cho kế toán xử lý; còn khoản treo trong tháng thì chưa khoá sổ được.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Trang Dự báo dòng tiền 13 tuần: tiền dự kiến thu, chi và số dư từng tuần theo cơ sở và công ty. Quản lý đặt mức tiền tối thiểu; tuần nào thấp hơn sẽ có cảnh báo.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Đăng nhập 2 lớp: vào Của tôi > Bảo mật đăng nhập, quét mã QR bằng ứng dụng xác thực trên điện thoại. Từ đó mỗi lần đăng nhập nhập thêm mã 6 số.' },
      { kind: 'Thay đổi', text: 'Hồ sơ khách luôn che số giấy tờ. Ai có quyền thì bấm Xem số giấy tờ đầy đủ và ghi lý do.', roles: [FO, MG, SA] },
      { kind: 'Lưu ý', text: 'Không ghi số thẻ ngân hàng vào ô ghi chú hay tham chiếu: hệ thống tự che chỉ còn 4 số cuối.', roles: [FO, AC] },
    ],
  },
  {
    id: '2026-12-12-10',
    date: '2026-12-12',
    title: 'Giá theo công suất, đối soát cà thẻ, thuế nhà thầu OTA',
    prs: 'Gia cố Phase 57–60',
    items: [
      { kind: 'Mới', text: 'Trang Giá theo công suất: quản lý đặt quy tắc tăng / giảm giá khi công suất cao / thấp; giá theo mã giá tự đổi khi báo giá và đặt phòng mới, không thấp hơn giá sàn. Ngày đã hứa giá cho đoàn, sự kiện thì khoá giá.', roles: [MG, SA, FO] },
      { kind: 'Thay đổi', text: 'Thu tiền bằng thẻ: chọn loại thẻ (Visa, Master, JCB, Amex, UnionPay, Napas) để hệ thống ước tính phí ngân hàng.', roles: [FO, AC] },
      { kind: 'Mới', text: 'Trang Đối soát cà thẻ: nhập số ngân hàng thực báo có cho từng khoản cà thẻ, phí ngân hàng tự ghi sổ.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Khi khách khiếu nại giao dịch thẻ: mở đặt phòng, bấm Hồ sơ khiếu nại thẻ để in bộ chứng cứ (đặt phòng, giờ nhận trả phòng, điều kiện huỷ, folio, nhật ký) gửi ngân hàng. Thông tin cá nhân đã được che.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Trang Thuế nhà thầu nước ngoài: đánh dấu OTA nước ngoài, hoa hồng tự kèm thuế nhà thầu, bảng kê theo tháng để khai thuế.', roles: [AC, MG] },
    ],
  },
  {
    id: '2026-12-12-9',
    date: '2026-12-12',
    title: 'Điều chuyển tài sản, cảnh báo điện nước, mời nâng hạng phòng',
    prs: 'Gia cố Phase 53–56',
    items: [
      { kind: 'Mới', text: 'Tài sản: ghi nhóm (nội thất, dụng cụ, CNTT…), số serial, ngày hết bảo hành. Nút Điều chuyển chuyển tài sản sang cơ sở khác, tự ghi bút toán nguyên giá và hao mòn; khấu hao tháng sau tính cho cơ sở nhận.', roles: [AC, MG] },
      { kind: 'Thay đổi', text: 'Báo cáo Lãi lỗ toàn chuỗi: khấu hao tài sản cố định tách xuống dưới GOP, thêm cột Sau khấu hao.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Chỉ số điện, nước, gas, dầu: khi tiêu thụ trên mỗi đêm phòng có khách tăng quá ngưỡng so với các kỳ trước, trang Chi phí cơ sở hiện cảnh báo để kỹ thuật kiểm tra rò rỉ và ghi kết quả.', roles: [AC, MG, HK] },
      { kind: 'Mới', text: 'Trang Mời nâng hạng phòng: tạo lời mời cho khách đến trong 1–2 ngày tới khi hạng cao hơn còn trống, chép link gửi khách. Khách bấm nhận thì hệ thống tự đổi phòng và ghi phụ thu vào folio.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Công ty, cơ sở: có thể khai báo pháp nhân riêng cho cơ sở thuộc công ty khác (MST, tài khoản nhận tiền). Mặc định mọi cơ sở vẫn thuộc công ty chính, không có gì thay đổi.', roles: [MG, AC] },
    ],
  },
  {
    id: '2026-12-12-8',
    date: '2026-12-12',
    title: 'Đối chiếu mua hàng, việc sự kiện theo bộ phận, chứng chỉ quy trình',
    prs: 'Gia cố Phase 49–52',
    items: [
      { kind: 'Mới', text: 'Đối chiếu 3 chiều: hoá đơn nhà cung cấp được so với đơn mua và phiếu nhập kho. Lệch giá hoặc lệch tiền quá ngưỡng thì không trả tiền được cho đến khi quản lý ghi lý do duyệt. Xem ở Kế toán > Đối chiếu 3 chiều.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Sự kiện: mỗi buổi có thời gian dựng trước và dọn sau; hệ thống không cho sự kiện khác chen vào khoảng đó. Phát hành BEO sẽ tạo việc cho bếp, kỹ thuật và đội dựng / dọn ở trang Việc sự kiện theo bộ phận; làm xong thì bấm Xong.', roles: [SA, MG, FNB, HK] },
      { kind: 'Mới', text: 'Sự kiện: đặt các mốc cọc (ký hợp đồng, trước 7 ngày…); hệ thống tự đối chiếu với tiền đã thu trên folio tổng và báo mốc quá hạn.', roles: [SA, MG, AC] },
      { kind: 'Mới', text: 'Nhân sự > Chứng chỉ SOP: quản lý cấp chứng chỉ cho người được chạy Night Audit, hoàn tiền mặt, duyệt giá dưới sàn. Hiện chỉ ghi nhận; khi công ty bật bắt buộc, người chưa có chứng chỉ sẽ bị chặn ở các thao tác này.', roles: [MG, HR, FO] },
    ],
  },
  {
    id: '2026-12-12-7',
    date: '2026-12-12',
    title: 'Đưa đón, hoa hồng spa, giấy phép, bảng điều hành chuỗi',
    prs: 'Gia cố Phase 45–48',
    items: [
      { kind: 'Mới', text: 'Trang Đưa đón: lập chuyến đón / tiễn sân bay, bến tàu theo mã đặt phòng, xếp xe và tài xế. Hệ thống chặn xếp trùng giờ, quá số chỗ hoặc quá hành lý. Bấm Hoàn tất thì phí tự ghi vào folio; gói giá có đưa đón thì tự miễn phí.', roles: [FO, MG] },
      { kind: 'Mới', text: 'Hoa hồng kỹ thuật viên spa: quản lý đặt tỷ lệ ở trang Kỹ thuật viên, hoa hồng chỉ tính khi lịch đã hoàn tất và đã thu đủ tiền (hoặc ghi vào phòng khách đang ở). Xem ở Báo cáo, mục Hoa hồng kỹ thuật viên spa.', roles: [MG, AC] },
      { kind: 'Mới', text: 'Trang Giấy phép, bảo hiểm: lưu giấy phép PCCC, an ninh trật tự, an toàn thực phẩm, xét nghiệm nước, bảo hiểm, hợp đồng bảo trì của từng cơ sở. Hệ thống báo trước 60, 30, 7 ngày và khi đã hết hạn.', roles: [MG, AC] },
      { kind: 'Mới', text: 'Bảng điều hành chuỗi: sổ đặt phòng 30 / 60 / 90 ngày tới so cùng kỳ năm trước, doanh thu trên mỗi phòng (gồm ăn uống, spa, đưa đón, giặt là) 30 ngày qua, tiền thu hôm nay theo từng hình thức.', roles: [MG, AC] },
    ],
  },
  {
    id: '2026-12-12-6',
    date: '2026-12-12',
    title: 'Chủ sở hữu, đánh giá khách, hạn dùng hàng kho',
    prs: 'Gia cố Phase 41–44',
    items: [
      { kind: 'Mới', text: 'Trang Chủ sở hữu: lập hợp đồng với chủ căn hộ / phòng gửi khai thác (phí quản lý, quỹ FF&E, số đêm tự ở miễn phí, ngày cấm tự ở) và xem, in quyết toán tháng.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Đặt phòng Nội bộ có ô "Chủ sở hữu tự ở": hệ thống chặn khi chủ ở sai phòng, vào ngày cấm hoặc vượt số đêm miễn phí trong năm.', roles: [FO, MG] },
      { kind: 'Mới', text: 'Trang Đánh giá khách: ghi đánh giá từ Google, OTA; điểm thấp hoặc nhắc tới an toàn, vệ sinh thì phản hồi phải được một quản lý khác duyệt trước khi đăng.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Hàng có hạn dùng: khi nhập phải ghi lô và hạn; xuất kho tự lấy lô hết hạn sớm nhất; không cho xuất hàng đã hết hạn. Báo cáo Hàng sắp hết hạn trong Trung tâm báo cáo.', roles: [MG, AC, FNB] },
      { kind: 'Mới', text: 'Trang Định mức món (F&B): khai báo nguyên liệu cho mỗi phần; báo cáo Giá vốn F&B so sánh định mức với số thực xuất.', roles: [FNB, MG, AC] },
      { kind: 'Lưu ý', text: 'Tin nhắn xác nhận đặt phòng và nhắc đặt cọc đã có mẫu nhưng đang tắt; quản lý bật ở trang Tin nhắn khách khi sẵn sàng.', roles: [MG, FO] },
    ],
  },
  {
    id: '2026-12-12-5',
    date: '2026-12-12',
    title: 'Bản in và file Excel thống nhất',
    prs: 'Chuẩn hoá bản in, tải về',
    items: [
      { kind: 'Mới', text: 'Bản in (folio tạm tính, BEO sự kiện, mọi báo cáo, sao kê công nợ) có cùng một khung: logo cơ sở, tên công ty, mã số thuế, địa chỉ, tên chứng từ in hoa, ngày dd/mm/yyyy, ô ký và số trang.' },
      { kind: 'Mới', text: 'Nút "Tải Excel" ở sổ kế toán, báo cáo tài chính, tờ khai thuế GTGT, bảng kê hoá đơn, công nợ, hoa hồng, chia phí phục vụ: file có tiêu đề công ty và cơ sở, ngày dd/mm/yyyy, số tiền có dấu phân cách, dòng tổng, bộ lọc, in vừa khổ A4.', roles: [AC, MG, SA, HR] },
      { kind: 'Lưu ý', text: 'Nút CSV vẫn giữ để nhập MISA, HTKK. File bút toán Night Audit cho MISA, khai báo lưu trú và file chuyển khoản lương giữ nguyên định dạng CSV.', roles: [AC, MG, FO] },
      { kind: 'Thay đổi', text: 'Tên file Excel theo mẫu TÊN_CƠ SỞ_ngày, ví dụ SO_CAI_111_LE_GARDEN_20261231.xlsx. Mỗi lần tải file đều được ghi vào nhật ký.', roles: [AC, MG] },
    ],
  },
  {
    id: '2026-12-12-4',
    date: '2026-12-12',
    title: 'Logo Le Collection và từng cơ sở',
    prs: 'Logo thương hiệu',
    items: [
      { kind: 'Mới', text: 'Biểu tượng ứng dụng (tab trình duyệt, màn hình chính điện thoại) đổi sang logo Le Collection. Ai đã cài ứng dụng trên điện thoại có thể cần gỡ và thêm lại vào màn hình chính để thấy biểu tượng mới.' },
      { kind: 'Mới', text: 'Thanh trên cùng, trang đăng nhập có logo Le Collection. Ô chọn cơ sở hiện logo Le Garden, Le Boutique, Le Harmony, Le Lodge.' },
      { kind: 'Mới', text: 'Trang khách quét QR trong phòng, khảo sát sau lưu trú, đặt phòng online và tra cứu hoá đơn hiện logo của cơ sở khách ở.' },
      { kind: 'Lưu ý', text: 'Le Jardin và cơ sở thêm sau tạm dùng logo Le Collection đến khi có logo riêng.' },
    ],
  },
  {
    id: '2026-12-12-3',
    date: '2026-12-12',
    title: 'Ngày tháng thống nhất dd/mm/yyyy',
    prs: 'Định dạng ngày',
    items: [
      { kind: 'Thay đổi', text: 'Mọi ngày trên màn hình, bản in, file Excel, email báo cáo và thông báo lỗi hiện dạng ngày/tháng/năm (vd 05/01/2026); có giờ thì thêm giờ:phút theo giờ Việt Nam.' },
      { kind: 'Thay đổi', text: 'Ô nhập ngày luôn là dd/mm/yyyy trên mọi máy, kể cả máy cài tiếng Anh. Gõ thẳng 05/01/2026, 5/1/26 hoặc 05012026, hoặc bấm biểu tượng lịch để chọn. Gõ ngày không có thật (vd 31/02) ô sẽ báo đỏ.' },
      { kind: 'Lưu ý', text: 'Lịch phòng và biểu đồ vẫn ghi ngày/tháng ở đầu cột cho gọn; năm ghi ở tiêu đề.' },
    ],
  },
  {
    id: '2026-12-12-2',
    date: '2026-12-12',
    title: 'Giữ phòng đặt online, giới hạn bán, nhật ký chống sửa',
    prs: 'Gia cố Phase 37–40',
    items: [
      { kind: 'Mới', text: 'Mục "Có gì mới" này: sau mỗi lần cập nhật máy, mỗi người thấy một lần những thay đổi liên quan đến việc của mình. Xem lại bất cứ lúc nào ở menu tài khoản.' },
      { kind: 'Thay đổi', text: 'Đặt phòng trên trang web chờ chuyển khoản VietQR chỉ được giữ 20 phút. Quá hạn mà chưa có tiền, hệ thống tự huỷ và trả phòng về để bán. Tiền về muộn vẫn được ghi vào folio và báo để xử lý hoàn.', roles: [FO, MG, AC, SA] },
      { kind: 'Thay đổi', text: 'Đặt phòng vi phạm giới hạn bán (đóng bán, không nhận khách đến / đi ngày đó, số đêm tối thiểu / tối đa) giờ bị chặn. Quản lý có quyền vẫn tạo được nhưng phải nhập lý do; lý do được ghi nhật ký.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Báo cáo "Nợ phiếu quà tặng chưa dùng": số dư phiếu còn nợ khách tại một ngày, phiếu hết hạn còn dư tách riêng, đối chiếu với tài khoản 3387.', roles: [AC, MG, AUD] },
      { kind: 'Mới', text: 'Nhật ký hệ thống được niêm phong bằng chuỗi mã băm mỗi phút: không ai sửa hay xoá được dòng nhật ký mà không bị phát hiện. Trang Cảnh báo bất thường hiện tình trạng chuỗi.', roles: [MG, AC, AUD] },
      { kind: 'Mới', text: 'Vai trò "Kiểm toán độc lập": chỉ xem sổ sách, báo cáo tài chính, folio, hoá đơn, kiểm toán đêm và nhật ký tài chính; không thao tác ghi, không xem giấy tờ tuỳ thân của khách.', roles: [MG, AC, AUD] },
    ],
  },
  {
    id: '2026-12-12-1',
    date: '2026-12-12',
    title: 'Tổng hợp các cập nhật ngày 12/12',
    prs: '#77–#88 (gia cố Phase 1–36)',
    items: [
      { kind: 'Mới', text: 'Trang "Quyền của tôi" trong menu tài khoản: xem mình đang có chức danh, quyền gì ở từng cơ sở.' },
      { kind: 'Thay đổi', text: 'Đăng nhập sai nhiều lần sẽ bị khoá tạm. Máy để lâu không dùng sẽ tự khoá màn hình; nhập lại mật khẩu để tiếp tục.' },
      { kind: 'Lưu ý', text: 'Chỉ nhận phòng khi phòng đã Sạch hoặc Đã kiểm tra. Nhận phòng bẩn cần quản lý duyệt và ghi lý do.', roles: [FO, MG, HK] },
      { kind: 'Mới', text: 'Bán vượt có kiểm soát: quản lý đặt giới hạn theo hạng phòng và ngày; trang "Bán vượt" theo dõi và ghi nhận chuyển khách sang cơ sở khác.', roles: [FO, MG, SA] },
      { kind: 'Thay đổi', text: 'Giá phòng thấp hơn giá sàn của hạng cần quản lý duyệt kèm lý do. Khuyến mãi theo mã (cộng dồn hoặc không) được áp ngay khi tạo đặt phòng và không bao giờ đưa giá xuống dưới sàn.', roles: [FO, MG, SA] },
      { kind: 'Mới', text: 'Khách trả bằng ngoại tệ: nhập số tiền VND thực nhận; chênh lệch tỷ giá nhỏ được khép bằng nút "Khép chênh lệch tỷ giá" trên folio.', roles: [FO, AC, MG] },
      { kind: 'Lưu ý', text: 'Trả phòng bị chặn khi còn sự cố trong kỳ ở chưa xử lý (hỏng đồ, phàn nàn...). Xử lý xong hoặc xác nhận để tiếp tục.', roles: [FO, MG] },
      { kind: 'Thay đổi', text: 'Ca thu ngân đã đóng và ngày đã chạy kiểm toán đêm không sửa được nữa; sai sót ghi điều chỉnh ở ngày đang mở. Huỷ, hoàn, giảm tiền phải ghi lý do từ 10 ký tự.', roles: [FO, AC, MG, FNB, SPA] },
      { kind: 'Mới', text: 'Biên bản giao nhận đồ vải giặt là (Buồng phòng > Đồ vải) và báo cáo hao hụt đồ vải.', roles: [HK, MG, AC] },
      { kind: 'Thay đổi', text: 'Tăng ca do nhân sự nhập giờ chỉ là đề nghị; quản lý trực tiếp duyệt (không tự duyệt cho mình). Ca đêm tính thêm phụ cấp 30%. Chấm công có thể giới hạn theo mạng / vị trí cơ sở.', roles: [HR, MG] },
      { kind: 'Mới', text: 'Kế toán: chi phí thuê, điện nước theo cơ sở; ghi phí nội bộ giữa các cơ sở; báo cáo lãi lỗ toàn chuỗi; báo cáo tổng hợp thuế và ngoại lệ giá.', roles: [AC, MG] },
      { kind: 'Mới', text: 'Trợ lý AI muốn thay đổi dữ liệu phải chờ quản lý duyệt ở trang "Duyệt thao tác AI".', roles: [MG] },
      { kind: 'Mới', text: 'Cảnh báo bất thường cho quản lý: sai mật khẩu liên tiếp, đăng nhập máy lạ, huỷ / hoàn dồn dập trong ca, thao tác nhạy cảm ngoài giờ.', roles: [MG] },
      { kind: 'Lưu ý', text: 'Mỗi 4 giờ máy chủ lưu một bản danh sách khách, phòng, số dư để dùng khi mất mạng / mất điện. Hỏi quản lý nơi lưu.', roles: [FO, MG] },
    ],
  },
];

export const LATEST_RELEASE = RELEASE_NOTES[0]?.id ?? '';

/** Mục của một lần cập nhật dành cho các vai trò này (quản trị, quản lý, người xem thấy hết) */
export function itemsFor(note: ReleaseNote, roles: string[]): ReleaseItem[] {
  if (roles.some((r) => r === 'ADMIN' || r === 'MANAGER' || r === 'VIEWER')) return note.items;
  return note.items.filter((i) => !i.roles || i.roles.some((r) => roles.includes(r)));
}

/** Các lần cập nhật mới hơn lần đã xem (tối đa 3, để hộp thông báo không quá dài) */
export function unseen(lastSeen: string | null, roles: string[]) {
  // So theo ngày rồi số thứ tự (compareReleaseId), không so chuỗi: '2026-12-12-7' > '2026-12-12-33' khi so chuỗi
  return RELEASE_NOTES.filter((n) => isNewerRelease(n.id, lastSeen)).slice(0, 3).map((n) => ({ ...n, items: itemsFor(n, roles) })).filter((n) => n.items.length > 0);
}
