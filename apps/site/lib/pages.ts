/**
 * Trang thông tin mặc định (đủ 4 ngôn ngữ). Bản trong CMS (bộ sưu tập "pages", cùng slug) được ưu tiên khi có.
 * Chỉ ghi điều có thật: không cam kết "giá tốt nhất", không đưa đón miễn phí, không số liệu chưa xác minh.
 * Nội dung pháp lý cần bộ phận pháp chế đọc lại trước khi chạy thật.
 */
import type { L10n } from './content';
import { MORE_PAGES } from './pages-more';

export type InfoSection = { h: L10n; body: L10n };
export type InfoPage = {
  slug: string;
  group: 'guide' | 'legal' | 'company' | 'listing';
  /** bộ sưu tập CMS hiển thị dưới nội dung (trang danh sách) */
  list?: 'offers' | 'posts' | 'jobs';
  title: L10n; intro: L10n; sections: InfoSection[];
};

const s = (h: L10n, body: L10n): InfoSection => ({ h, body });

export const PAGES: InfoPage[] = [
  {
    slug: 'quyen-loi-dat-truc-tiep', group: 'guide',
    title: { vi: 'Quyền lợi khi đặt trực tiếp', en: 'Why book direct', ko: '직접 예약 혜택', zh: '直接预订的好处' },
    intro: {
      vi: 'Đặt tại lecollection.vn, anh chị làm việc thẳng với đội ngũ của từng cơ sở, không qua bên trung gian.',
      en: 'When you book on lecollection.vn you deal directly with our own team, with no middleman.',
      ko: 'lecollection.vn에서 예약하시면 중개업체 없이 저희 팀과 직접 소통하실 수 있습니다.',
      zh: '在 lecollection.vn 预订，您将直接与我们的团队沟通，没有中间商。',
    },
    sections: [
      s({ vi: 'Giá rõ ràng', en: 'Clear prices', ko: '명확한 요금', zh: '价格透明' }, {
        vi: 'Giá hiển thị đã gồm phí phục vụ 5% và VAT. Số tiền trên màn hình là số tiền anh chị thanh toán.',
        en: 'Prices shown include the 5% service charge and VAT. What you see is what you pay.',
        ko: '표시 요금에는 5% 봉사료와 부가세가 포함되어 있습니다. 화면의 금액이 결제 금액입니다.',
        zh: '显示价格已含 5% 服务费和增值税，所见即所付。',
      }),
      s({ vi: 'Giữ phòng và xác nhận ngay', en: 'Instant hold and confirmation', ko: '즉시 객실 보류 및 확정', zh: '即时保留与确认' }, {
        vi: 'Phòng được giữ riêng cho anh chị trong 10 phút khi điền thông tin. Thanh toán bằng VietQR, hệ thống tự xác nhận khi nhận được tiền.',
        en: 'Your room is held for 10 minutes while you fill in your details. Pay by VietQR and the booking confirms itself once payment arrives.',
        ko: '정보를 입력하는 동안 객실이 10분간 보류됩니다. VietQR로 결제하면 입금 확인 즉시 예약이 자동 확정됩니다.',
        zh: '填写信息期间为您保留房间 10 分钟。使用 VietQR 付款，到账后系统自动确认。',
      }),
      s({ vi: 'Hội viên Le Circle', en: 'Le Circle membership', ko: 'Le Circle 멤버십', zh: 'Le Circle 会员' }, {
        vi: 'Khách đã lưu trú được xếp hạng Silver, Gold hoặc Platinum và nhận giảm 5%, 10% hoặc 15% tiền phòng khi đặt trực tiếp. Hạng được tính tự động theo lịch sử lưu trú.',
        en: 'Returning guests are ranked Silver, Gold or Platinum and receive 5%, 10% or 15% off the room rate when booking direct. Tiers are worked out automatically from your stay history.',
        ko: '재방문 고객은 Silver, Gold, Platinum 등급으로 분류되어 직접 예약 시 객실 요금 5%, 10%, 15% 할인을 받습니다. 등급은 투숙 이력에 따라 자동 산정됩니다.',
        zh: '回头客按住宿记录自动评定为 Silver、Gold 或 Platinum，直接预订可享房费 5%、10% 或 15% 折扣。',
      }),
      s({ vi: 'Một đầu mối cho cả chuyến đi', en: 'One contact for the whole trip', ko: '여행 전체를 위한 하나의 창구', zh: '整个行程一个联系人' }, {
        vi: 'Đặt thêm spa tại Le Harmony, xe đưa đón, bữa tối hay trang trí kỷ niệm qua cùng một số điện thoại +84 792 932 666 hoặc Zalo, WhatsApp.',
        en: 'Add a spa visit at Le Harmony, transfers, dinner or a celebration set-up through the same number, +84 792 932 666, or Zalo and WhatsApp.',
        ko: 'Le Harmony 스파, 공항 이동, 저녁 식사, 기념일 장식도 같은 번호 +84 792 932 666 또는 Zalo, WhatsApp으로 예약하세요.',
        zh: 'Le Harmony 水疗、接送、晚餐或纪念日布置，都可通过同一号码 +84 792 932 666 或 Zalo、WhatsApp 安排。',
      }),
    ],
  },
  {
    slug: 'chinh-sach-dat-phong', group: 'legal',
    title: { vi: 'Chính sách đặt phòng, huỷ và đổi lịch', en: 'Booking, cancellation and changes', ko: '예약, 취소 및 변경 정책', zh: '预订、取消与改期政策' },
    intro: {
      vi: 'Điều kiện cụ thể của từng mã giá hiển thị trước khi anh chị thanh toán và được ghi lại trên xác nhận đặt phòng.',
      en: 'The exact conditions of each rate are shown before you pay and repeated on your confirmation.',
      ko: '각 요금의 세부 조건은 결제 전에 표시되며 예약 확인서에도 기재됩니다.',
      zh: '每种价格的具体条件会在付款前显示，并写在预订确认中。',
    },
    sections: [
      s({ vi: 'Giữ phòng và thanh toán', en: 'Hold and payment', ko: '보류 및 결제', zh: '保留与付款' }, {
        vi: '- Phòng được giữ 10 phút trong lúc anh chị điền thông tin.\n- Sau khi xác nhận, mã VietQR có hiệu lực trong thời hạn ghi trên trang thanh toán. Quá hạn chưa nhận được tiền, đặt phòng tự huỷ để trả phòng cho khách khác.\n- Giá đã gồm phí phục vụ và VAT. Hoá đơn điện tử được xuất theo thông tin anh chị cung cấp.',
        en: '- Your room is held for 10 minutes while you fill in your details.\n- After you confirm, the VietQR code is valid for the time shown on the payment page. If no payment arrives in time, the booking cancels itself and the room is released.\n- Prices include service charge and VAT. An e-invoice is issued with the details you provide.',
        ko: '- 정보를 입력하는 동안 객실이 10분간 보류됩니다.\n- 예약 확정 후 VietQR 코드는 결제 페이지에 표시된 시간 동안 유효합니다. 기한 내 입금되지 않으면 예약이 자동 취소됩니다.\n- 요금에는 봉사료와 부가세가 포함되어 있으며, 제공하신 정보로 전자 영수증이 발행됩니다.',
        zh: '- 填写信息期间为您保留房间 10 分钟。\n- 确认后，VietQR 付款码在付款页面所示时间内有效。逾期未到账，预订自动取消并释放房间。\n- 价格已含服务费和增值税，电子发票按您提供的信息开具。',
      }),
      s({ vi: 'Huỷ và đổi lịch', en: 'Cancellations and changes', ko: '취소 및 변경', zh: '取消与改期' }, {
        vi: 'Mỗi mã giá có điều kiện huỷ riêng (linh hoạt hoặc không hoàn tiền), hiển thị cạnh giá khi đặt. Để huỷ hoặc đổi ngày, anh chị gọi +84 792 932 666 hoặc nhắn Zalo, WhatsApp kèm mã đặt phòng. Trường hợp bất khả kháng (thiên tai, chuyến bay bị huỷ), tiền cọc có thể được giữ làm tín dụng cho lần đặt sau.',
        en: 'Each rate has its own cancellation terms (flexible or non-refundable), shown next to the price when you book. To cancel or change dates, call +84 792 932 666 or message us on Zalo or WhatsApp with your booking code. In force majeure cases (natural disasters, cancelled flights), your deposit can be kept as credit for a future stay.',
        ko: '요금마다 취소 조건(유연 또는 환불 불가)이 다르며 예약 시 요금 옆에 표시됩니다. 취소나 날짜 변경은 예약 번호와 함께 +84 792 932 666 또는 Zalo, WhatsApp으로 연락해 주세요. 천재지변, 항공편 취소 등 불가항력의 경우 예치금을 다음 예약 크레딧으로 보관할 수 있습니다.',
        zh: '每种价格有各自的取消条件（灵活或不可退款），预订时显示在价格旁。如需取消或改期，请致电 +84 792 932 666 或通过 Zalo、WhatsApp 发送预订编号。遇不可抗力（自然灾害、航班取消），定金可保留为下次入住的抵用额。',
      }),
      s({ vi: 'Nhận và trả phòng', en: 'Check-in and check-out', ko: '체크인 및 체크아웃', zh: '入住与退房' }, {
        vi: 'Giờ nhận và trả phòng của từng cơ sở ghi trên xác nhận đặt phòng. Theo quy định cư trú, mỗi khách xuất trình CCCD hoặc hộ chiếu khi nhận phòng để khai báo lưu trú. Phòng chỉ được giao khi đã dọn và kiểm tra xong.',
        en: 'Check-in and check-out times for each property are on your confirmation. Under Vietnamese residence rules, every guest shows an ID card or passport at check-in for registration. Rooms are handed over only once cleaned and inspected.',
        ko: '숙소별 체크인·체크아웃 시간은 예약 확인서에 기재됩니다. 베트남 거주 규정에 따라 모든 투숙객은 체크인 시 신분증 또는 여권을 제시해야 합니다. 객실은 청소와 점검이 끝난 후에만 제공됩니다.',
        zh: '各酒店的入住和退房时间写在预订确认中。根据越南居留规定，每位客人入住时须出示身份证或护照进行登记。房间清洁并检查完毕后方可交付。',
      }),
    ],
  },
  {
    slug: 'hoi-dap', group: 'guide',
    title: { vi: 'Hỏi đáp', en: 'FAQ', ko: '자주 묻는 질문', zh: '常见问题' },
    intro: {
      vi: 'Những câu hỏi khách thường gửi cho đội đặt phòng. Chưa thấy câu trả lời, anh chị nhắn cho chúng tôi.',
      en: 'Questions our reservations team hears most. If yours is not here, just message us.',
      ko: '예약팀이 자주 받는 질문입니다. 원하는 답이 없으면 메시지를 보내 주세요.',
      zh: '预订团队最常收到的问题。如未找到答案，请给我们留言。',
    },
    sections: [
      s({ vi: 'Tôi cần mang giấy tờ gì khi nhận phòng?', en: 'What do I need at check-in?', ko: '체크인 시 무엇이 필요한가요?', zh: '入住时需要带什么证件？' }, {
        vi: 'Khách Việt Nam mang CCCD (hoặc VNeID), khách nước ngoài mang hộ chiếu còn hạn. Lễ tân quét giấy tờ để khai báo lưu trú theo quy định, ảnh giấy tờ được che và bảo vệ.',
        en: 'Vietnamese guests bring their ID card (or VNeID); international guests bring a valid passport. Reception scans it for the legally required residence registration, and the image is masked and protected.',
        ko: '베트남 고객은 신분증(또는 VNeID), 외국인 고객은 유효한 여권을 지참해 주세요. 법정 거주 신고를 위해 스캔하며 이미지는 가림 처리되어 보호됩니다.',
        zh: '越南客人请携带身份证（或 VNeID），外国客人请携带有效护照。前台扫描证件用于法定住宿登记，图像会被遮挡并受保护。',
      }),
      s({ vi: 'Tôi có thể nhận phòng sớm không?', en: 'Can I check in early?', ko: '얼리 체크인이 가능한가요?', zh: '可以提前入住吗？' }, {
        vi: 'Có, nếu phòng đã sẵn sàng. Anh chị báo giờ đến dự kiến khi đặt hoặc qua Zalo, lễ tân sẽ ưu tiên dọn phòng. Có thể có phụ phí khi phòng phải giữ từ đêm trước.',
        en: 'Yes, when the room is ready. Tell us your arrival time when booking or on Zalo and we will prioritise your room. A fee may apply if the room has to be held from the night before.',
        ko: '객실이 준비되어 있으면 가능합니다. 예약 시 또는 Zalo로 도착 시간을 알려 주시면 우선 준비해 드립니다. 전날부터 객실을 비워 두어야 하는 경우 추가 요금이 있을 수 있습니다.',
        zh: '房间准备好即可。预订时或通过 Zalo 告知到达时间，我们会优先安排。如需从前一晚保留房间，可能会收取费用。',
      }),
      s({ vi: 'Giá đã gồm ăn sáng chưa?', en: 'Is breakfast included?', ko: '조식이 포함되어 있나요?', zh: '含早餐吗？' }, {
        vi: 'Tuỳ mã giá. Mã giá có ăn sáng ghi rõ khi đặt và trên xác nhận đặt phòng.',
        en: 'It depends on the rate. Rates with breakfast say so clearly when you book and on your confirmation.',
        ko: '요금제에 따라 다릅니다. 조식 포함 요금은 예약 시와 확인서에 명확히 표시됩니다.',
        zh: '视价格类型而定。含早餐的价格会在预订时和确认中明确注明。',
      }),
      s({ vi: 'Tôi đi cùng trẻ em thì sao?', en: 'Travelling with children?', ko: '아이와 함께 여행하나요?', zh: '带孩子出行？' }, {
        vi: 'Le Garden có phòng gia đình 2 và 3 phòng ngủ cùng bãi cỏ rộng; Le Boutique có phòng Deluxe Family. Anh chị ghi số trẻ và độ tuổi để chúng tôi chuẩn bị giường phụ nếu cần.',
        en: 'Le Garden has 2- and 3-bedroom family units and wide lawns; Le Boutique has Deluxe Family rooms. Tell us the number and ages of children so we can prepare extra beds if needed.',
        ko: 'Le Garden에는 2·3베드룸 패밀리 객실과 넓은 잔디밭이, Le Boutique에는 Deluxe Family 객실이 있습니다. 아이 수와 나이를 알려 주시면 필요 시 엑스트라 베드를 준비합니다.',
        zh: 'Le Garden 有两卧和三卧家庭房及大草坪；Le Boutique 有 Deluxe Family 房。请告知儿童人数和年龄，以便我们准备加床。',
      }),
      s({ vi: 'Tôi thanh toán bằng cách nào?', en: 'How can I pay?', ko: '결제 방법은 무엇인가요?', zh: '如何付款？' }, {
        vi: 'Đặt trực tuyến: VietQR từ ứng dụng ngân hàng bất kỳ. Tại quầy: tiền mặt, thẻ, chuyển khoản. Khách đang lưu trú có thể ghi spa và ăn uống vào hoá đơn phòng.',
        en: 'Online: VietQR from any Vietnamese banking app. At the desk: cash, card or bank transfer. In-house guests can charge spa and dining to their room.',
        ko: '온라인: 베트남 은행 앱의 VietQR. 프런트: 현금, 카드, 계좌 이체. 투숙객은 스파와 식사를 객실에 청구할 수 있습니다.',
        zh: '在线：任意越南银行 App 扫 VietQR。前台：现金、银行卡或转账。住店客人可将水疗和餐饮记入房账。',
      }),
    ],
  },
  {
    slug: 'bao-mat-du-lieu', group: 'legal',
    title: { vi: 'Bảo vệ dữ liệu cá nhân', en: 'Personal data protection', ko: '개인정보 보호', zh: '个人数据保护' },
    intro: {
      vi: 'CÔNG TY TNHH LE COLLECTION (MST 1702335369) xử lý dữ liệu cá nhân của khách theo Luật Bảo vệ dữ liệu cá nhân 2025 và các văn bản hướng dẫn.',
      en: 'LE COLLECTION CO., LTD (tax code 1702335369) processes guest personal data under Vietnam’s 2025 Personal Data Protection Law and its guidance.',
      ko: 'LE COLLECTION 유한책임회사(세금코드 1702335369)는 베트남 2025년 개인정보보호법 및 관련 지침에 따라 고객의 개인정보를 처리합니다.',
      zh: 'LE COLLECTION 有限责任公司（税号 1702335369）依据越南《2025 年个人数据保护法》及其指导文件处理客人个人数据。',
    },
    sections: [
      s({ vi: 'Dữ liệu chúng tôi thu thập', en: 'What we collect', ko: '수집하는 정보', zh: '我们收集的数据' }, {
        vi: '- Họ tên, số điện thoại, email, quốc tịch khi anh chị đặt phòng.\n- Thông tin giấy tờ tuỳ thân khi nhận phòng, để khai báo lưu trú theo luật cư trú.\n- Lịch sử lưu trú, yêu cầu dịch vụ và góp ý, để phục vụ và tính hạng hội viên.',
        en: '- Name, phone, email and nationality when you book.\n- ID document details at check-in, for the residence registration required by law.\n- Stay history, service requests and feedback, to serve you and calculate membership tiers.',
        ko: '- 예약 시 이름, 전화번호, 이메일, 국적.\n- 법정 거주 신고를 위한 체크인 시 신분증 정보.\n- 서비스 제공과 회원 등급 산정을 위한 투숙 이력, 요청 및 의견.',
        zh: '- 预订时的姓名、电话、电子邮件和国籍。\n- 入住时的身份证件信息，用于法定住宿登记。\n- 住宿记录、服务请求和意见，用于提供服务和计算会员等级。',
      }),
      s({ vi: 'Mục đích và thời gian lưu', en: 'Purpose and retention', ko: '목적 및 보관 기간', zh: '用途与保存期限' }, {
        vi: 'Dữ liệu chỉ dùng để đặt phòng, phục vụ lưu trú, xuất hoá đơn, khai báo lưu trú và chăm sóc khách. Tin nhắn sau lưu trú chỉ gửi khi anh chị đồng ý. Hồ sơ khách được lưu mặc định 36 tháng kể từ lần lưu trú cuối, trừ chứng từ kế toán phải lưu theo luật.',
        en: 'Data is used only for bookings, your stay, invoicing, residence registration and guest care. Post-stay messages are sent only with your consent. Guest profiles are kept for 36 months after your last stay by default, except accounting records the law requires us to keep.',
        ko: '정보는 예약, 투숙 서비스, 영수증 발행, 거주 신고, 고객 관리에만 사용됩니다. 투숙 후 메시지는 동의하신 경우에만 발송됩니다. 고객 정보는 법정 회계 증빙을 제외하고 마지막 투숙 후 기본 36개월간 보관됩니다.',
        zh: '数据仅用于预订、住宿服务、开票、住宿登记和客户关怀。住后信息仅在您同意后发送。客人档案默认自最后一次入住起保存 36 个月，法律要求保存的会计凭证除外。',
      }),
      s({ vi: 'Quyền của anh chị', en: 'Your rights', ko: '고객의 권리', zh: '您的权利' }, {
        vi: 'Anh chị có quyền xem, sửa, nhận bản sao, rút lại đồng ý và yêu cầu xoá dữ liệu của mình. Gửi yêu cầu tới booking@lecollection.vn hoặc gọi +84 792 932 666; chúng tôi xác minh danh tính trước khi thực hiện.',
        en: 'You may view, correct, obtain a copy of, withdraw consent for and ask us to erase your data. Write to booking@lecollection.vn or call +84 792 932 666; we verify your identity before acting.',
        ko: '본인 정보의 열람, 정정, 사본 요청, 동의 철회, 삭제를 요청하실 수 있습니다. booking@lecollection.vn 또는 +84 792 932 666으로 요청해 주시면 본인 확인 후 처리합니다.',
        zh: '您有权查看、更正、获取副本、撤回同意并要求删除您的数据。请发邮件至 booking@lecollection.vn 或致电 +84 792 932 666，我们会在核实身份后处理。',
      }),
    ],
  },
  {
    slug: 'di-chuyen', group: 'guide',
    title: { vi: 'Di chuyển đến các cơ sở', en: 'Getting here', ko: '오시는 길', zh: '交通指南' },
    intro: {
      vi: 'Các cơ sở Le Collection đều ở Đặc khu Phú Quốc, Tỉnh An Giang. Sân bay gần nhất là Cảng hàng không quốc tế Phú Quốc (PQC).',
      en: 'All Le Collection properties are in the Phu Quoc Special Zone, An Giang. The nearest airport is Phu Quoc International Airport (PQC).',
      ko: 'Le Collection의 모든 숙소는 안장성 푸꾸옥 특구에 있습니다. 가장 가까운 공항은 푸꾸옥 국제공항(PQC)입니다.',
      zh: 'Le Collection 所有酒店均位于安江省富国特区。最近的机场为富国国际机场（PQC）。',
    },
    sections: [
      s({ vi: 'Xe đưa đón', en: 'Transfers', ko: '차량 픽업', zh: '接送服务' }, {
        vi: 'Anh chị có thể đặt xe đưa đón sân bay khi đặt phòng hoặc nhắn cho đội đặt phòng kèm số hiệu chuyến bay. Phí xe được báo trước khi xác nhận.',
        en: 'You can book an airport transfer with your room or message our reservations team with your flight number. The fare is quoted before we confirm.',
        ko: '객실 예약 시 공항 픽업을 함께 예약하거나 항공편 번호와 함께 예약팀에 메시지를 보내 주세요. 요금은 확정 전에 안내해 드립니다.',
        zh: '可在订房时预订机场接送，或将航班号发给预订团队。车费会在确认前告知。',
      }),
      s({ vi: 'Địa chỉ từng cơ sở', en: 'Property addresses', ko: '숙소 주소', zh: '各酒店地址' }, {
        vi: '- Le Boutique Hotel: MP 156-157 Marina Square, Khu phức hợp Bãi Trường\n- Le Boutique Villa Jardin: PG15 Palm Garden, Bãi Trường\n- Le Garden Resort & Spa: Tổ 3, Khu phố Cửa Lấp\n- Le Lodge & Glamping Cây Sao: Tổ 5, Ấp Cây Sao\n- Le Harmony Spa & Wellness: Căn SV06-V01-V02, Khu biệt thự Sonasea',
        en: '- Le Boutique Hotel: MP 156-157 Marina Square, Bai Truong Complex\n- Le Boutique Villa Jardin: PG15 Palm Garden, Bai Truong\n- Le Garden Resort & Spa: Group 3, Cua Lap Quarter\n- Le Lodge & Glamping Cay Sao: Group 5, Cay Sao Hamlet\n- Le Harmony Spa & Wellness: Unit SV06-V01-V02, Sonasea Villas',
        ko: '- Le Boutique Hotel: 바이쯔엉 단지 Marina Square MP 156-157\n- Le Boutique Villa Jardin: 바이쯔엉 Palm Garden PG15\n- Le Garden Resort & Spa: 끄어럽 3조\n- Le Lodge & Glamping Cây Sao: 까이사오 마을 5조\n- Le Harmony Spa & Wellness: Sonasea 빌라 단지 SV06-V01-V02',
        zh: '- Le Boutique Hotel：长滩综合区 Marina Square MP 156-157\n- Le Boutique Villa Jardin：长滩 Palm Garden PG15\n- Le Garden Resort & Spa：格拉区第3组\n- Le Lodge & Glamping Cây Sao：盖草村第5组\n- Le Harmony Spa & Wellness：Sonasea 别墅区 SV06-V01-V02',
      }),
    ],
  },
  {
    slug: 've-chung-toi', group: 'company',
    title: { vi: 'Về Le Collection', en: 'About Le Collection', ko: 'Le Collection 소개', zh: '关于 Le Collection' },
    intro: {
      vi: 'Đến đảo, như về nhà. Le Collection là nhóm khách sạn, khu nghỉ, biệt thự và spa tại Phú Quốc, cùng một đội ngũ và một cách đón khách.',
      en: 'Come to the island, feel at home. Le Collection is a group of hotels, resorts, a villa and a spa in Phu Quoc, run by one team with one way of welcoming guests.',
      ko: '섬에 오면, 집에 온 듯. Le Collection은 푸꾸옥의 호텔, 리조트, 빌라, 스파로 이루어진 그룹으로 하나의 팀이 같은 마음으로 손님을 맞이합니다.',
      zh: '来到岛上，宾至如归。Le Collection 是富国岛上的酒店、度假村、别墅和水疗中心集合，由同一个团队以同样的方式迎接每位客人。',
    },
    sections: [
      s({ vi: 'Giá trị của chúng tôi', en: 'Our values', ko: '우리의 가치', zh: '我们的价值观' }, {
        vi: '- Chân thành: nói đúng điều mình làm được, làm đúng điều đã nói.\n- Ấm áp: đón khách như người nhà, nhớ tên và thói quen của khách.\n- Bản địa: người Phú Quốc, món ăn, cây trái và câu chuyện của đảo.',
        en: '- Sincere: we promise only what we can do, and do what we promise.\n- Warm: we welcome guests like family and remember names and habits.\n- Local: Phu Quoc people, food, plants and island stories.',
        ko: '- 진정성: 할 수 있는 것만 약속하고, 약속한 것은 지킵니다.\n- 따뜻함: 손님을 가족처럼 맞이하고 이름과 취향을 기억합니다.\n- 로컬: 푸꾸옥 사람, 음식, 자연, 섬 이야기.',
        zh: '- 真诚：只承诺做得到的事，说到做到。\n- 温暖：待客如家人，记住客人的名字和习惯。\n- 在地：富国的人、美食、草木和岛屿故事。',
      }),
      s({ vi: 'Thông tin doanh nghiệp', en: 'Company details', ko: '회사 정보', zh: '公司信息' }, {
        vi: 'CÔNG TY TNHH LE COLLECTION · MST 1702335369\nVăn phòng: Tổ 3, Khu phố Cửa Lấp, Đặc khu Phú Quốc, Tỉnh An Giang\nĐiện thoại: +84 792 932 666 · booking@lecollection.vn',
        en: 'LE COLLECTION CO., LTD · Tax code 1702335369\nOffice: Group 3, Cua Lap Quarter, Phu Quoc Special Zone, An Giang\nPhone: +84 792 932 666 · booking@lecollection.vn',
        ko: 'LE COLLECTION 유한책임회사 · 세금코드 1702335369\n사무소: 안장성 푸꾸옥 특구 끄어럽 3조\n전화: +84 792 932 666 · booking@lecollection.vn',
        zh: 'LE COLLECTION 有限责任公司 · 税号 1702335369\n办公室：安江省富国特区格拉区第3组\n电话：+84 792 932 666 · booking@lecollection.vn',
      }),
    ],
  },
  {
    slug: 'lien-he', group: 'company',
    title: { vi: 'Liên hệ', en: 'Contact us', ko: '문의하기', zh: '联系我们' },
    intro: {
      vi: 'Một số điện thoại cho tất cả cơ sở: +84 792 932 666. Đội đặt phòng trả lời qua điện thoại, Zalo và WhatsApp từ 8:00 đến 21:00 mỗi ngày.',
      en: 'One number for every property: +84 792 932 666. Our reservations team answers by phone, Zalo and WhatsApp from 8:00 to 21:00 daily.',
      ko: '모든 숙소 공통 번호: +84 792 932 666. 예약팀이 매일 8:00–21:00 전화, Zalo, WhatsApp으로 답변합니다.',
      zh: '所有酒店统一电话：+84 792 932 666。预订团队每天 8:00–21:00 通过电话、Zalo 和 WhatsApp 回复。',
    },
    sections: [
      s({ vi: 'Email', en: 'Email', ko: '이메일', zh: '电子邮件' }, {
        vi: 'Đặt phòng, đoàn, sự kiện và đối tác: booking@lecollection.vn', en: 'Bookings, groups, events and partners: booking@lecollection.vn',
        ko: '예약, 단체, 행사, 파트너: booking@lecollection.vn', zh: '预订、团体、活动与合作：booking@lecollection.vn',
      }),
      s({ vi: 'Văn phòng', en: 'Office', ko: '사무소', zh: '办公室' }, {
        vi: 'Tổ 3, Khu phố Cửa Lấp, Đặc khu Phú Quốc, Tỉnh An Giang', en: 'Group 3, Cua Lap Quarter, Phu Quoc Special Zone, An Giang',
        ko: '안장성 푸꾸옥 특구 끄어럽 3조', zh: '安江省富国特区格拉区第3组',
      }),
    ],
  },
  {
    slug: 'diem-den', group: 'guide',
    title: { vi: 'Điểm đến Phú Quốc', en: 'Discover Phu Quoc', ko: '푸꾸옥 여행', zh: '探索富国岛' },
    intro: {
      vi: 'Mỗi cơ sở Le Collection nằm ở một góc khác của đảo: Bãi Trường phía tây nam, Cửa Lấp giữa đảo, Cây Sao yên tĩnh, Sonasea gần biển.',
      en: 'Each Le Collection property sits in a different corner of the island: Bai Truong in the south-west, Cua Lap in the middle, quiet Cay Sao and Sonasea by the sea.',
      ko: 'Le Collection의 숙소는 섬의 서로 다른 곳에 있습니다. 남서쪽 바이쯔엉, 섬 중앙의 끄어럽, 조용한 까이사오, 바다 가까운 Sonasea.',
      zh: 'Le Collection 各酒店分布在岛上不同角落：西南的长滩、岛中部的格拉、宁静的盖草，以及临海的 Sonasea。',
    },
    sections: [
      s({ vi: 'Gợi ý từ đội ngũ', en: 'Tips from our team', ko: '팀 추천', zh: '团队推荐' }, {
        vi: '- Ngắm hoàng hôn ở bờ tây đảo.\n- Đi chợ sáng, thử bún kèn và gỏi cá trích.\n- Ghé vườn tiêu, nhà thùng nước mắm truyền thống.\n- Thư giãn một buổi chiều tại Le Harmony Spa & Wellness.',
        en: '- Watch the sunset on the west coast.\n- Visit a morning market and try bun ken and herring salad.\n- Stop by a pepper farm and a traditional fish-sauce house.\n- Spend an afternoon at Le Harmony Spa & Wellness.',
        ko: '- 섬 서쪽 해안에서 석양 감상.\n- 아침 시장에서 분껀과 청어 샐러드 맛보기.\n- 후추 농장과 전통 느억맘 공장 방문.\n- Le Harmony Spa & Wellness에서 여유로운 오후.',
        zh: '- 在岛屿西海岸欣赏日落。\n- 逛早市，尝尝螺粉和鲱鱼沙拉。\n- 参观胡椒园和传统鱼露坊。\n- 在 Le Harmony Spa & Wellness 度过一个悠闲的下午。',
      }),
    ],
  },
];

/** Toàn bộ trang mặc định (phần 3 + phần 4) */
export const ALL_PAGES: InfoPage[] = [...PAGES, ...MORE_PAGES];
export const findPage = (slug: string) => ALL_PAGES.find((p) => p.slug === slug) ?? null;
