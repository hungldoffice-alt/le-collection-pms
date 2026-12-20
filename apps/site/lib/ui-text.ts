/**
 * Chữ giao diện bổ sung cho các trang con (cơ sở, trang thông tin, app khách).
 * Viết theo từng khoá, đủ 4 ngôn ngữ, để người duyệt nội dung đọc một chỗ.
 */
import type { Locale } from './locales';

type L = Record<Locale, string>;

const UI = {
  soon_title: { vi: 'Sắp ra mắt – Nhận tư vấn & ưu đãi đặt sớm', en: 'Coming soon – Get advice & early-booking offers', ko: '오픈 예정 – 상담 및 얼리버드 혜택 받기', zh: '即将开业 – 获取咨询与早订优惠' },
  soon_text: {
    vi: 'Gọi hotline hoặc nhắn Zalo để được tư vấn hạng phòng, ngày mở đón khách và ưu đãi cho khách đặt sớm.',
    en: 'Call our hotline or message us on Zalo for room advice, opening dates and early-booking offers.',
    ko: '핫라인 또는 Zalo로 문의하시면 객실 상담, 오픈 일정, 얼리버드 혜택을 안내해 드립니다.',
    zh: '致电热线或通过 Zalo 留言，了解房型、开业日期及早订优惠。',
  },
  rooms_title: { vi: 'Hạng phòng', en: 'Rooms', ko: '객실', zh: '房型' },
  rooms_note: {
    vi: 'Giá tham khảo cho một đêm, đã gồm phí phục vụ và VAT. Giá chính xác hiển thị khi anh chị chọn ngày.',
    en: 'Indicative nightly prices, service charge and VAT included. The exact price shows once you pick your dates.',
    ko: '1박 참고 요금이며 봉사료와 부가세가 포함되어 있습니다. 날짜를 선택하면 정확한 요금이 표시됩니다.',
    zh: '每晚参考价格，已含服务费和增值税。选择日期后显示准确价格。',
  },
  from: { vi: 'Từ', en: 'From', ko: '최저', zh: '起价' },
  per_night: { vi: '/ đêm', en: '/ night', ko: '/ 1박', zh: '/ 晚' },
  guests_max: { vi: 'Tối đa {n} khách', en: 'Up to {n} guests', ko: '최대 {n}명', zh: '最多 {n} 位' },
  book_room: { vi: 'Chọn ngày & đặt', en: 'Pick dates & book', ko: '날짜 선택 및 예약', zh: '选择日期并预订' },
  treatments_title: { vi: 'Liệu trình', en: 'Treatments', ko: '트리트먼트', zh: '护理疗程' },
  minutes: { vi: '{n} phút', en: '{n} min', ko: '{n}분', zh: '{n} 分钟' },
  spa_book: { vi: 'Đặt lịch qua Zalo hoặc điện thoại', en: 'Book via Zalo, WhatsApp or phone', ko: 'Zalo, WhatsApp 또는 전화로 예약', zh: '通过 Zalo、WhatsApp 或电话预约' },
  spa_note: {
    vi: 'Giá liệu trình đã gồm phí phục vụ và VAT. Khách đang lưu trú tại các cơ sở Le Collection được giảm 20% quanh năm và có thể ghi vào hoá đơn phòng.',
    en: 'Treatment prices include service charge and VAT. Guests staying at any Le Collection property get 20% off all year round and can charge treatments to their room.',
    ko: '트리트먼트 요금에는 봉사료와 부가세가 포함되어 있습니다. Le Collection 투숙객은 연중 20% 할인을 받으며 객실 요금에 합산할 수 있습니다.',
    zh: '疗程价格已含服务费和增值税。入住 Le Collection 任一酒店的客人全年享八折，并可记入房账。',
  },
  highlights: { vi: 'Điểm nổi bật', en: 'Highlights', ko: '특징', zh: '亮点' },
  address: { vi: 'Địa chỉ', en: 'Address', ko: '주소', zh: '地址' },
  open_map: { vi: 'Mở bản đồ', en: 'Open map', ko: '지도 열기', zh: '打开地图' },
  other_props: { vi: 'Các cơ sở khác', en: 'Other properties', ko: '다른 숙소', zh: '其他酒店' },
  view: { vi: 'Xem chi tiết', en: 'View details', ko: '자세히 보기', zh: '查看详情' },
  home: { vi: 'Trang chủ', en: 'Home', ko: '홈', zh: '首页' },
  updated: { vi: 'Cập nhật', en: 'Updated', ko: '업데이트', zh: '更新' },
  contact_cta: { vi: 'Cần tư vấn thêm?', en: 'Need a hand?', ko: '도움이 필요하신가요?', zh: '需要帮助？' },
  contact_cta_text: {
    vi: 'Đội ngũ đặt phòng trả lời qua điện thoại, Zalo và WhatsApp mỗi ngày từ 8:00 đến 21:00.',
    en: 'Our reservations team answers by phone, Zalo and WhatsApp every day from 8:00 to 21:00.',
    ko: '예약팀이 매일 8:00–21:00 전화, Zalo, WhatsApp으로 답변해 드립니다.',
    zh: '预订团队每天 8:00–21:00 通过电话、Zalo 和 WhatsApp 为您解答。',
  },
  empty_list: {
    vi: 'Nội dung đang được biên soạn, mời anh chị quay lại sau.',
    en: 'This section is being prepared. Please check back soon.',
    ko: '콘텐츠를 준비 중입니다. 곧 다시 방문해 주세요.',
    zh: '内容正在准备中，敬请稍后再来。',
  },
  read_more: { vi: 'Đọc tiếp', en: 'Read more', ko: '더 읽기', zh: '阅读更多' },
  apply: { vi: 'Ứng tuyển qua email', en: 'Apply by email', ko: '이메일로 지원', zh: '通过邮件申请' },
  valid_until: { vi: 'Áp dụng đến', en: 'Valid until', ko: '유효 기간', zh: '有效期至' },
  // app khách
  app_explore: { vi: 'Khám phá', en: 'Explore', ko: '둘러보기', zh: '探索' },
  app_trip: { vi: 'Chuyến đi', en: 'My trip', ko: '내 여행', zh: '我的行程' },
  app_return: { vi: 'Trở về', en: 'Return', ko: '다시 방문', zh: '再次光临' },
  app_install: { vi: 'Thêm vào màn hình chính', en: 'Add to home screen', ko: '홈 화면에 추가', zh: '添加到主屏幕' },
  app_install_ios: {
    vi: 'Trên iPhone: bấm nút Chia sẻ rồi chọn "Thêm vào MH chính".',
    en: 'On iPhone: tap Share, then "Add to Home Screen".',
    ko: 'iPhone: 공유 버튼을 누른 뒤 "홈 화면에 추가"를 선택하세요.',
    zh: 'iPhone：点击"分享"，然后选择"添加到主屏幕"。',
  },
  trip_title: { vi: 'Tra cứu chuyến đi', en: 'Find your trip', ko: '예약 조회', zh: '查询行程' },
  trip_text: {
    vi: 'Dán đường dẫn trong tin nhắn xác nhận hoặc nhắc trước khi đến (Zalo, email), hoặc đường dẫn từ mã QR trong phòng. Đường dẫn chỉ lưu trên điện thoại này.',
    en: 'Paste the link from your confirmation or pre-arrival message (Zalo, email), or from the QR code in your room. Links are stored on this phone only.',
    ko: '예약 확인 또는 도착 전 안내 메시지(Zalo, 이메일)의 링크, 또는 객실 QR 코드의 링크를 붙여 넣으세요. 링크는 이 휴대폰에만 저장됩니다.',
    zh: '请粘贴确认信息或到店前提醒（Zalo、邮件）中的链接，或房间二维码中的链接。链接仅保存在本手机上。',
  },
  trip_bad_link: {
    vi: 'Đường dẫn không đúng. Hãy dùng đường dẫn Le Collection gửi cho anh chị.',
    en: 'That link is not valid. Please use the link Le Collection sent you.',
    ko: '올바르지 않은 링크입니다. Le Collection이 보낸 링크를 사용해 주세요.',
    zh: '链接无效，请使用 Le Collection 发送给您的链接。',
  },
  trip_empty: {
    vi: 'Chưa có chuyến đi nào trên điện thoại này.',
    en: 'No trips saved on this phone yet.',
    ko: '이 휴대폰에 저장된 여행이 없습니다.',
    zh: '本手机尚未保存行程。',
  },
  trip_pay: { vi: 'Thanh toán đặt phòng', en: 'Pay for my booking', ko: '예약 결제', zh: '支付预订' },
  trip_survey: { vi: 'Phiếu góp ý', en: 'Feedback form', ko: '의견 설문', zh: '意见表' },
  trip_save: { vi: 'Lưu chuyến đi', en: 'Save trip', ko: '여행 저장', zh: '保存行程' },
  trip_saved: { vi: 'Chuyến đi đã lưu', en: 'Saved trip', ko: '저장된 여행', zh: '已保存的行程' },
  trip_forget: { vi: 'Xoá khỏi máy', en: 'Remove from this phone', ko: '이 기기에서 삭제', zh: '从本机删除' },
  trip_checkin: { vi: 'Nhận phòng trực tuyến', en: 'Online check-in', ko: '온라인 체크인', zh: '在线入住登记' },
  trip_stay_hint: {
    vi: 'Khi đã nhận phòng, quét mã QR trong phòng để gọi dịch vụ, đặt spa và gửi góp ý.',
    en: 'Once checked in, scan the QR code in your room to request services, book the spa and share feedback.',
    ko: '체크인 후 객실 안 QR 코드를 스캔하여 서비스 요청, 스파 예약, 의견 전달을 하실 수 있습니다.',
    zh: '入住后扫描房间内的二维码，即可呼叫服务、预约水疗并提交意见。',
  },
  trip_scan: { vi: 'Trang phòng của tôi', en: 'My room page', ko: '내 객실 페이지', zh: '我的房间页面' },
  trip_paste: { vi: 'Đường dẫn', en: 'Link', ko: '링크', zh: '链接' },
  return_title: { vi: 'Hẹn gặp lại anh chị', en: 'Until next time', ko: '다시 만나요', zh: '期待再次相见' },
  return_text: {
    vi: 'Đặt lại trực tiếp để nhận ưu đãi hội viên Le Circle, hoặc gửi tặng người thân phiếu quà Le Collection.',
    en: 'Book again directly for Le Circle member rates, or send a Le Collection gift voucher to someone you love.',
    ko: '직접 재예약하고 Le Circle 회원 혜택을 받거나, 소중한 분께 Le Collection 기프트 바우처를 선물하세요.',
    zh: '直接再次预订即可享受 Le Circle 会员优惠，或将 Le Collection 礼券送给亲友。',
  },
  rebook: { vi: 'Đặt lại', en: 'Book again', ko: '다시 예약', zh: '再次预订' },
  feedback: { vi: 'Góp ý cho chúng tôi', en: 'Share feedback', ko: '의견 보내기', zh: '提交意见' },
  offline: {
    vi: 'Đang ngoại tuyến: trang đã lưu vẫn xem được, đặt phòng cần có mạng.',
    en: 'You are offline: saved pages still open, booking needs a connection.',
    ko: '오프라인 상태입니다. 저장된 페이지는 열 수 있지만 예약하려면 인터넷 연결이 필요합니다.',
    zh: '当前离线：已保存的页面仍可查看，预订需要联网。',
  },
} satisfies Record<string, L>;

export type UiKey = keyof typeof UI;
export const u = (locale: Locale, key: UiKey, vars?: Record<string, string | number>): string => {
  let s = UI[key][locale] ?? UI[key].vi;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
};
export const UI_TEXT = UI;
