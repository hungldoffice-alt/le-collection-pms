/** Trang phần 4: ưu đãi, cẩm nang, sự kiện, đối tác, báo chí, tuyển dụng, phiếu quà, hội viên Le Circle. */
import type { InfoPage, InfoSection } from './pages';
import type { L10n } from './content';

const s = (h: L10n, body: L10n): InfoSection => ({ h, body });

export const MORE_PAGES: InfoPage[] = [
  {
    slug: 'uu-dai', group: 'listing', list: 'offers',
    title: { vi: 'Ưu đãi', en: 'Offers', ko: '특가', zh: '优惠' },
    intro: {
      vi: 'Ưu đãi đang áp dụng khi đặt trực tiếp. Điều kiện của từng ưu đãi ghi rõ bên dưới và trên xác nhận đặt phòng.',
      en: 'Offers currently available when you book direct. The conditions of each offer are shown below and on your confirmation.',
      ko: '직접 예약 시 이용 가능한 특가입니다. 각 특가의 조건은 아래와 예약 확인서에 명시됩니다.',
      zh: '直接预订时可享的优惠。各项优惠条件见下方及预订确认。',
    },
    sections: [],
  },
  {
    slug: 'cam-nang', group: 'listing', list: 'posts',
    title: { vi: 'Cẩm nang Phú Quốc', en: 'Phu Quoc journal', ko: '푸꾸옥 가이드', zh: '富国岛指南' },
    intro: {
      vi: 'Ghi chép của đội ngũ Le Collection về đảo: nơi ăn, chỗ chơi, mùa đẹp và những câu chuyện bản địa.',
      en: 'Notes from the Le Collection team about the island: where to eat, what to do, the best seasons and local stories.',
      ko: 'Le Collection 팀이 전하는 섬 이야기: 맛집, 즐길 거리, 좋은 계절, 현지 이야기.',
      zh: 'Le Collection 团队的岛屿笔记：美食、玩乐、最佳季节和本地故事。',
    },
    sections: [],
  },
  {
    slug: 'su-kien', group: 'company',
    title: { vi: 'Sự kiện, đoàn và hội nghị', en: 'Events, groups and meetings', ko: '행사, 단체 및 회의', zh: '活动、团体与会议' },
    intro: {
      vi: 'Tiệc cưới nhỏ, kỷ niệm, team building, hội nghị và đoàn khách: một đầu mối lo phòng ở, ăn uống, không gian và lịch trình.',
      en: 'Intimate weddings, celebrations, team building, meetings and groups: one contact for rooms, dining, venues and schedules.',
      ko: '스몰 웨딩, 기념일, 팀 빌딩, 회의, 단체 여행: 객실, 식사, 공간, 일정을 한 창구에서 준비합니다.',
      zh: '小型婚礼、纪念活动、团建、会议和团队出行：住宿、餐饮、场地和行程一站式安排。',
    },
    sections: [
      s({ vi: 'Cách chúng tôi làm việc', en: 'How we work', ko: '진행 방식', zh: '合作流程' }, {
        vi: '- Anh chị gửi ngày, số khách, loại sự kiện và ngân sách dự kiến.\n- Chúng tôi gửi đề xuất phòng, không gian, thực đơn trong 1 ngày làm việc.\n- Khi chốt, anh chị nhận bảng chi tiết sự kiện (BEO) và một hoá đơn tổng.',
        en: '- Send us the dates, number of guests, type of event and an indicative budget.\n- We reply with a proposal for rooms, venues and menus within one working day.\n- Once agreed, you receive a detailed event order (BEO) and a single master bill.',
        ko: '- 날짜, 인원, 행사 종류, 예상 예산을 보내 주세요.\n- 영업일 1일 이내에 객실, 공간, 메뉴 제안을 드립니다.\n- 확정 후 상세 행사 지시서(BEO)와 통합 청구서를 받으십니다.',
        zh: '- 请发送日期、人数、活动类型和预算。\n- 我们会在一个工作日内回复住宿、场地和菜单方案。\n- 确定后，您将收到详细的活动单（BEO）和一张总账单。',
      }),
      s({ vi: 'Liên hệ', en: 'Contact', ko: '문의', zh: '联系' }, {
        vi: 'booking@lecollection.vn · +84 792 932 666 (Zalo, WhatsApp)', en: 'booking@lecollection.vn · +84 792 932 666 (Zalo, WhatsApp)',
        ko: 'booking@lecollection.vn · +84 792 932 666 (Zalo, WhatsApp)', zh: 'booking@lecollection.vn · +84 792 932 666（Zalo、WhatsApp）',
      }),
    ],
  },
  {
    slug: 'doi-tac', group: 'company',
    title: { vi: 'Đối tác lữ hành và doanh nghiệp', en: 'Travel trade and corporate partners', ko: '여행사 및 기업 파트너', zh: '旅行社与企业合作' },
    intro: {
      vi: 'Le Collection làm việc với đại lý lữ hành, công ty du lịch và doanh nghiệp theo hợp đồng giá net hoặc hoa hồng.',
      en: 'Le Collection works with travel agents, tour operators and companies on net-rate or commission contracts.',
      ko: 'Le Collection은 여행사, 투어 운영사, 기업과 넷 요금 또는 커미션 계약으로 협력합니다.',
      zh: 'Le Collection 与旅行社、旅游运营商和企业以净价或佣金合同方式合作。',
    },
    sections: [
      s({ vi: 'Quyền lợi đối tác', en: 'What partners get', ko: '파트너 혜택', zh: '合作权益' }, {
        vi: '- Hợp đồng giá theo mùa cho cả 5 cơ sở.\n- Quỹ phòng (allotment) có hạn nhả phòng rõ ràng.\n- Hoa hồng tính trên hoá đơn đã thanh toán, đối soát hằng tháng.\n- Một đầu mối cho đoàn, sự kiện và gói nhiều cơ sở.',
        en: '- Seasonal rate contracts across all five properties.\n- Room allotments with clear release dates.\n- Commission on paid bills, reconciled monthly.\n- One contact for groups, events and multi-property packages.',
        ko: '- 5개 숙소 전체 시즌별 요금 계약.\n- 명확한 릴리스 기한의 객실 할당(allotment).\n- 결제 완료 청구서 기준 커미션, 월별 정산.\n- 단체, 행사, 복수 숙소 패키지 단일 창구.',
        zh: '- 覆盖五家酒店的季节性价格合同。\n- 释放期限明确的房间配额。\n- 按已付账单计算佣金，每月对账。\n- 团体、活动和多酒店套餐一个联系人。',
      }),
      s({ vi: 'Đăng ký hợp tác', en: 'Become a partner', ko: '파트너 신청', zh: '申请合作' }, {
        vi: 'Gửi tên công ty, mã số thuế, thị trường chính và người liên hệ về booking@lecollection.vn.',
        en: 'Send your company name, tax code, main markets and contact person to booking@lecollection.vn.',
        ko: '회사명, 사업자 번호, 주요 시장, 담당자를 booking@lecollection.vn으로 보내 주세요.',
        zh: '请将公司名称、税号、主要市场和联系人发送至 booking@lecollection.vn。',
      }),
    ],
  },
  {
    slug: 'bao-chi', group: 'company',
    title: { vi: 'Báo chí và truyền thông', en: 'Press and media', ko: '언론 및 미디어', zh: '媒体与新闻' },
    intro: {
      vi: 'Thông tin, hình ảnh và logo chính thức của Le Collection dành cho báo chí và đối tác truyền thông.',
      en: 'Official Le Collection information, photos and logos for journalists and media partners.',
      ko: '언론 및 미디어 파트너를 위한 Le Collection 공식 정보, 사진, 로고.',
      zh: '面向媒体和合作伙伴的 Le Collection 官方信息、图片和标志。',
    },
    sections: [
      s({ vi: 'Bộ tư liệu', en: 'Press kit', ko: '보도 자료', zh: '媒体资料包' }, {
        vi: 'Logo và ảnh độ phân giải cao được gửi theo yêu cầu, kèm hướng dẫn sử dụng thương hiệu. Vui lòng ghi rõ tên cơ quan và mục đích sử dụng.',
        en: 'High-resolution logos and photos are sent on request with our brand usage guide. Please tell us your outlet and how you plan to use them.',
        ko: '고해상도 로고와 사진은 브랜드 사용 가이드와 함께 요청 시 제공됩니다. 매체명과 사용 목적을 알려 주세요.',
        zh: '高清标志和图片可按需提供，并附品牌使用指南。请注明媒体名称和用途。',
      }),
      s({ vi: 'Liên hệ báo chí', en: 'Media contact', ko: '언론 문의', zh: '媒体联系' }, {
        vi: 'booking@lecollection.vn (tiêu đề: Báo chí)', en: 'booking@lecollection.vn (subject: Press)', ko: 'booking@lecollection.vn (제목: Press)', zh: 'booking@lecollection.vn（主题：媒体）',
      }),
    ],
  },
  {
    slug: 'tuyen-dung', group: 'listing', list: 'jobs',
    title: { vi: 'Tuyển dụng', en: 'Careers', ko: '채용', zh: '招聘' },
    intro: {
      vi: 'Làm việc cùng Le Collection: đội ngũ người đảo và người yêu đảo, chân thành, ấm áp và tự hào về bản địa.',
      en: 'Work with Le Collection: a team of islanders and island lovers who are sincere, warm and proud of where they are.',
      ko: 'Le Collection과 함께하세요. 진정성 있고 따뜻하며 지역을 자랑스러워하는 섬사람들의 팀입니다.',
      zh: '加入 Le Collection：一支真诚、温暖、以本土为荣的岛民团队。',
    },
    sections: [],
  },
  {
    slug: 'phieu-qua', group: 'guide',
    title: { vi: 'Phiếu quà tặng', en: 'Gift vouchers', ko: '기프트 바우처', zh: '礼券' },
    intro: {
      vi: 'Tặng người thân một kỳ nghỉ hoặc buổi spa tại Le Collection. Phiếu dùng được ở mọi cơ sở trong thời hạn ghi trên phiếu.',
      en: 'Give someone a stay or a spa visit at Le Collection. Vouchers can be used at any property until the date printed on them.',
      ko: '소중한 분께 Le Collection 숙박이나 스파를 선물하세요. 바우처는 표기된 기한까지 모든 숙소에서 사용할 수 있습니다.',
      zh: '送亲友一次 Le Collection 的住宿或水疗体验。礼券在有效期内可于任一酒店使用。',
    },
    sections: [
      s({ vi: 'Cách mua', en: 'How to buy', ko: '구매 방법', zh: '购买方式' }, {
        vi: '- Nhắn Zalo, WhatsApp hoặc gọi +84 792 932 666, cho biết giá trị phiếu và tên người nhận.\n- Thanh toán bằng VietQR hoặc chuyển khoản.\n- Chúng tôi gửi phiếu điện tử có mã riêng; người nhận đọc mã khi đặt hoặc tại quầy.',
        en: '- Message us on Zalo or WhatsApp, or call +84 792 932 666, with the amount and the recipient’s name.\n- Pay by VietQR or bank transfer.\n- We send an e-voucher with a unique code; the recipient quotes it when booking or at the desk.',
        ko: '- Zalo, WhatsApp 또는 +84 792 932 666으로 금액과 받는 분 성함을 알려 주세요.\n- VietQR 또는 계좌 이체로 결제합니다.\n- 고유 코드가 있는 전자 바우처를 보내 드리며, 예약 시나 프런트에서 코드를 알려 주시면 됩니다.',
        zh: '- 通过 Zalo、WhatsApp 或致电 +84 792 932 666 告知金额和收礼人姓名。\n- 使用 VietQR 或银行转账付款。\n- 我们将发送带唯一编码的电子礼券，收礼人预订时或在前台出示编码即可。',
      }),
    ],
  },
  {
    slug: 'le-circle', group: 'guide',
    title: { vi: 'Hội viên Le Circle', en: 'Le Circle membership', ko: 'Le Circle 멤버십', zh: 'Le Circle 会员' },
    intro: {
      vi: 'Le Circle dành cho khách đã lưu trú tại Le Collection. Không cần đăng ký: hạng được tính tự động theo lịch sử lưu trú của anh chị.',
      en: 'Le Circle is for guests who have stayed with Le Collection. No sign-up needed: your tier is worked out automatically from your stay history.',
      ko: 'Le Circle은 Le Collection에 투숙한 고객을 위한 멤버십입니다. 가입 절차 없이 투숙 이력에 따라 등급이 자동 산정됩니다.',
      zh: 'Le Circle 面向曾入住 Le Collection 的客人。无需注册，系统会根据您的住宿记录自动评定等级。',
    },
    sections: [
      s({ vi: 'Ba hạng hội viên', en: 'Three tiers', ko: '세 가지 등급', zh: '三个等级' }, {
        vi: '- Silver: giảm 5% tiền phòng khi đặt trực tiếp.\n- Gold: giảm 10% tiền phòng khi đặt trực tiếp.\n- Platinum: giảm 15% tiền phòng khi đặt trực tiếp.',
        en: '- Silver: 5% off the room rate when booking direct.\n- Gold: 10% off the room rate when booking direct.\n- Platinum: 15% off the room rate when booking direct.',
        ko: '- Silver: 직접 예약 시 객실 요금 5% 할인.\n- Gold: 직접 예약 시 객실 요금 10% 할인.\n- Platinum: 직접 예약 시 객실 요금 15% 할인.',
        zh: '- Silver：直接预订房费 95 折。\n- Gold：直接预订房费 9 折。\n- Platinum：直接预订房费 85 折。',
      }),
      s({ vi: 'Cách nhận ưu đãi', en: 'How it works', ko: '이용 방법', zh: '使用方式' }, {
        vi: 'Đặt trực tiếp bằng số điện thoại đã dùng ở lần lưu trú trước. Hệ thống nhận ra hạng của anh chị và ghi vào đặt phòng; lễ tân áp mức giảm khi nhận phòng sau khi đối chiếu giấy tờ. Ưu đãi hội viên không cộng dồn với ưu đãi khác: hệ thống chọn mức có lợi nhất cho anh chị.',
        en: 'Book direct with the phone number from your previous stay. The system recognises your tier and notes it on the booking; reception applies the discount at check-in after checking your ID. Member rates do not stack with other offers: you automatically get whichever is better.',
        ko: '이전 투숙 시 사용한 전화번호로 직접 예약하세요. 시스템이 등급을 인식해 예약에 기록하며, 체크인 시 신분증 확인 후 프런트에서 할인을 적용합니다. 회원 할인은 다른 특가와 중복되지 않으며 더 유리한 혜택이 자동 적용됩니다.',
        zh: '请使用上次入住时的电话号码直接预订。系统会识别您的等级并记录在预订中；前台在入住核对证件后给予折扣。会员优惠不与其他优惠叠加，系统自动为您选择更优惠的一项。',
      }),
    ],
  },
];
