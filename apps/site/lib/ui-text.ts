/**
 * Chữ giao diện bổ sung cho các trang con (cơ sở, trang thông tin, app khách).
 * Viết theo từng khoá, đủ 4 ngôn ngữ, để người duyệt nội dung đọc một chỗ.
 */
import type { Locale } from './locales';

type L = Record<Locale, string>;

const UI = {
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
    vi: 'Giá liệu trình đã gồm phí phục vụ và VAT. Khách đang lưu trú tại các cơ sở Le Collection có thể ghi vào hoá đơn phòng.',
    en: 'Treatment prices include service charge and VAT. Guests staying at any Le Collection property can charge them to their room.',
    ko: '트리트먼트 요금에는 봉사료와 부가세가 포함되어 있습니다. Le Collection 투숙객은 객실 요금에 합산할 수 있습니다.',
    zh: '疗程价格已含服务费和增值税。入住 Le Collection 任一酒店的客人可记入房账。',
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
    vi: 'Nhập mã đặt phòng và số điện thoại đã dùng khi đặt. Thông tin chỉ lưu trên điện thoại này.',
    en: 'Enter your booking code and the phone number you booked with. It is stored on this phone only.',
    ko: '예약 번호와 예약 시 사용한 전화번호를 입력하세요. 정보는 이 휴대폰에만 저장됩니다.',
    zh: '请输入预订编号和预订时使用的电话号码。信息仅保存在本手机上。',
  },
  trip_code: { vi: 'Mã đặt phòng', en: 'Booking code', ko: '예약 번호', zh: '预订编号' },
  trip_phone: { vi: 'Số điện thoại', en: 'Phone number', ko: '전화번호', zh: '电话号码' },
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
  trip_scan: { vi: 'Mở trang phòng của tôi', en: 'Open my room page', ko: '내 객실 페이지 열기', zh: '打开我的房间页面' },
  trip_paste: { vi: 'Dán đường dẫn trong phòng (QR)', en: 'Paste the in-room link (QR)', ko: '객실 링크 붙여넣기 (QR)', zh: '粘贴房间链接（二维码）' },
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
