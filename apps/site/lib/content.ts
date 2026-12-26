/**
 * Nội dung mặc định (đã kiểm theo hồ sơ công ty và quy chuẩn thương hiệu, 15/12/2026).
 * Dùng khi CMS chưa có dữ liệu, và là dữ liệu cho lệnh `pnpm --filter @lc/site seed`.
 * Giá chỉ là giá minh hoạ: giá thật do PMS tính khi khách chọn ngày.
 */
import type { Locale } from './locales';

export type L10n = Record<Locale, string>;
export type PropertyContent = {
  slug: string; pmsCode: string; name: string; shortName: string;
  category: 'boutique' | 'resort' | 'wellness';
  tag: L10n; address: L10n; description: L10n;
  highlights: { icon: string; text: L10n }[];
  imagePath: string; imageFit: 'cover' | 'contain'; brandColor: string;
  priceFrom: number; priceUnit: 'night' | 'treatment'; order: number;
};
export type RoomTypeContent = { property: string; slug: string; name: L10n; summary: L10n; priceFrom: number; maxGuests?: number; imagePath?: string; order: number };
export type TreatmentContent = { slug: string; name: string; minutes: number; summary: L10n; price: number; order: number };

const same = (s: string): L10n => ({ vi: s, en: s, ko: s, zh: s });
const PQ: L10n = { vi: 'Đặc khu Phú Quốc, Tỉnh An Giang', en: 'Phu Quoc Special Zone, An Giang', ko: '안장성 푸꾸옥 특구', zh: '安江省富国特区' };
const addr = (line: L10n): L10n => ({ vi: `${line.vi}, ${PQ.vi}`, en: `${line.en}, ${PQ.en}`, ko: `${line.ko}, ${PQ.ko}`, zh: `${line.zh}，${PQ.zh}` });

/** Cơ sở chưa nhận khách: trang hiện khối "Sắp ra mắt" (tư vấn + ưu đãi đặt sớm) thay cho nút đặt phòng. */
export const COMING_SOON: string[] = [];

export const PROPERTIES: PropertyContent[] = [
  {
    slug: 'le-boutique', pmsCode: 'LE_BOUTIQUE', name: 'Le Boutique Hotel Phú Quốc', shortName: 'Le Boutique', category: 'boutique',
    tag: same('Boutique Hotel'),
    address: addr({ vi: 'MP 156-157 Marina Square, Khu phức hợp Bãi Trường', en: 'MP 156-157 Marina Square, Bai Truong Complex', ko: '바이쯔엉 단지 Marina Square MP 156-157', zh: '长滩综合区 Marina Square MP 156-157' }),
    description: {
      vi: 'Khách sạn boutique tại Marina Square, Bãi Trường: sảnh vòm, phòng gọn gàng và ấm áp, thuận tiện đi biển và khám phá phía nam đảo.',
      en: 'A boutique hotel at Marina Square, Bai Truong: an arched lobby, neat and warm rooms, close to the beach and the south of the island.',
      ko: '바이쯔엉 Marina Square에 있는 부티크 호텔. 아치형 로비와 아늑한 객실, 해변과 섬 남부로 이동하기 편리합니다.',
      zh: '位于长滩 Marina Square 的精品酒店：拱形大堂，客房整洁温馨，前往海滩和岛屿南部十分便利。',
    },
    highlights: [
      { icon: 'bed-double', text: same('Superior · Deluxe · Family') },
      { icon: 'map-pin', text: { vi: 'Bãi Trường', en: 'Bai Truong', ko: '바이쯔엉', zh: '长滩' } },
      { icon: 'qr-code', text: { vi: 'Xác nhận VietQR', en: 'VietQR confirmation', ko: 'VietQR 확정', zh: 'VietQR 确认' } },
    ],
    imagePath: '/img/b-boutique.jpg', imageFit: 'cover', brandColor: '#F2795B', priceFrom: 1450000, priceUnit: 'night', order: 1,
  },
  {
    slug: 'le-garden', pmsCode: 'LE_GARDEN', name: 'Le Garden Resort & Spa Phú Quốc', shortName: 'Le Garden', category: 'resort',
    tag: same('Garden Resort'),
    address: addr({ vi: 'Tổ 3, Khu phố Cửa Lấp', en: 'Group 3, Cua Lap Quarter', ko: '끄어럽 3조', zh: '格拉区第3组' }),
    description: {
      vi: 'Khu nghỉ dưỡng giữa vườn cây xanh tại Cửa Lấp, có hồ bơi, bãi cỏ rộng cho trẻ em và đủ loại phòng từ đôi đến căn hộ cho gia đình.',
      en: 'A garden resort in Cua Lap with a pool, wide lawns for children and rooms from doubles to family apartments.',
      ko: '끄어럽의 정원 리조트. 수영장과 아이들을 위한 넓은 잔디밭, 더블룸부터 가족용 아파트까지 갖추고 있습니다.',
      zh: '位于格拉的花园度假村，设有泳池和适合孩子玩耍的大草坪，房型从双人房到家庭公寓一应俱全。',
    },
    highlights: [
      { icon: 'trees', text: { vi: 'Khuôn viên vườn xanh', en: 'Green gardens', ko: '푸른 정원', zh: '绿意花园' } },
      { icon: 'waves', text: { vi: 'Hồ bơi ngoài trời', en: 'Outdoor pool', ko: '야외 수영장', zh: '户外泳池' } },
      { icon: 'users', text: { vi: 'Phòng gia đình 2–3 PN', en: '2–3 bedroom family units', ko: '2–3베드룸 패밀리', zh: '2–3 卧家庭房' } },
    ],
    imagePath: '/img/b-garden.jpg', imageFit: 'cover', brandColor: '#163626', priceFrom: 2150000, priceUnit: 'night', order: 2,
  },
  {
    slug: 'le-lodge', pmsCode: 'LE_LODGE', name: 'Le Lodge & Glamping Cây Sao', shortName: 'Le Lodge', category: 'resort',
    tag: same('Lodge & Glamping'),
    address: addr({ vi: 'Tổ 5, Ấp Cây Sao', en: 'Group 5, Cay Sao Hamlet', ko: '까이사오 마을 5조', zh: '鹰木村第5组' }),
    description: {
      vi: 'Lều safari và phòng nghỉ dưới hàng dừa, ngay bên biển Cây Sao, Hàm Ninh. Lều có hiên gỗ, bếp nhỏ và phòng tắm riêng, đủ chỗ cho gia đình đến 6 người.',
      en: 'Safari tents and rooms under the coconut palms, right by the sea at Cay Sao, Ham Ninh. Each tent has a wooden deck, kitchenette and private bathroom, with space for a family of up to 6.',
      ko: '함닌 까이사오 바다 바로 옆, 야자수 아래 자리한 사파리 텐트와 객실. 텐트마다 우드 데크, 간이 주방, 전용 욕실이 있으며 최대 6인 가족까지 머물 수 있습니다.',
      zh: '位于咸宁鹰木海边椰林下的野奢帐篷与客房。每顶帐篷均带木质露台、小厨房和独立浴室，最多可供 6 人家庭入住。',
    },
    highlights: [
      { icon: 'tent', text: { vi: 'Lều safari đến 6 khách', en: 'Safari tents for up to 6', ko: '최대 6인 사파리 텐트', zh: '野奢帐篷，最多 6 位' } },
      { icon: 'waves', text: { vi: 'Ngay bên biển Cây Sao', en: 'Right by the sea', ko: '바다 바로 옆', zh: '紧邻海边' } },
      { icon: 'utensils', text: { vi: 'Giá gồm bữa sáng', en: 'Breakfast included', ko: '조식 포함', zh: '含早餐' } },
    ],
    imagePath: '/img/b-lodge.jpg', imageFit: 'cover', brandColor: '#163626', priceFrom: 1530000, priceUnit: 'night', order: 3,
  },
  {
    slug: 'villa-jardin', pmsCode: 'LE_JARDIN', name: 'Le Boutique Villa Jardin Phú Quốc', shortName: 'Villa Jardin', category: 'boutique',
    tag: same('Boutique Villa'),
    address: addr({ vi: 'PG15 Palm Garden, Bãi Trường', en: 'PG15 Palm Garden, Bai Truong', ko: '바이쯔엉 Palm Garden PG15', zh: '长滩 Palm Garden PG15' }),
    description: {
      vi: 'Biệt thự tại Palm Garden, Bãi Trường, có hồ bơi, phòng khách và bếp. Đặt nguyên căn cho gia đình, nhóm bạn, hoặc đặt từng phòng.',
      en: 'A villa at Palm Garden, Bai Truong, with a pool, living room and kitchen. Book the whole villa for family and friends, or by the room.',
      ko: '바이쯔엉 Palm Garden의 빌라. 수영장, 거실, 주방을 갖추고 있으며 빌라 전체 또는 객실 단위로 예약할 수 있습니다.',
      zh: '位于长滩 Palm Garden 的别墅，配有泳池、客厅和厨房。可整栋预订，也可按房间预订。',
    },
    highlights: [
      { icon: 'home', text: { vi: 'Nguyên căn hoặc theo phòng', en: 'Whole villa or by room', ko: '빌라 전체 또는 객실', zh: '整栋或按房间' } },
      { icon: 'droplets', text: { vi: 'Hồ bơi biệt thự', en: 'Villa pool', ko: '빌라 수영장', zh: '别墅泳池' } },
      { icon: 'utensils', text: { vi: 'Bếp & bàn ăn chung', en: 'Kitchen & dining', ko: '주방 & 다이닝', zh: '厨房与餐厅' } },
    ],
    imagePath: '/img/b-villa.jpg', imageFit: 'cover', brandColor: '#F2795B', priceFrom: 2650000, priceUnit: 'night', order: 4,
  },
  {
    slug: 'le-harmony', pmsCode: 'LE_HARMONY', name: 'Le Harmony Spa & Wellness', shortName: 'Le Harmony', category: 'wellness',
    tag: same('Spa & Wellness'),
    address: addr({ vi: 'Căn SV06-V01-V02, Khu phức hợp Bãi Trường', en: 'Unit SV06-V01-V02, Bai Truong Complex', ko: '바이쯔엉 단지 SV06-V01-V02', zh: '长滩综合区 SV06-V01-V02' }),
    description: {
      vi: 'Spa độc lập tại Bãi Trường, phục vụ khách của mọi cơ sở Le Collection và khách đặt lịch riêng.',
      en: 'A standalone spa in Bai Truong, welcoming guests of every Le Collection property and walk-in bookings.',
      ko: '바이쯔엉의 독립 스파로, Le Collection 모든 숙소의 투숙객과 일반 예약 고객을 맞이합니다.',
      zh: '位于长滩的独立水疗中心，接待 Le Collection 各住宿的住客及单独预约的客人。',
    },
    highlights: [
      { icon: 'flower-2', text: same("Prélude · Andante · L'Accord") },
      { icon: 'clock', text: { vi: '60 · 75 · 90 phút', en: '60 · 75 · 90 min', ko: '60 · 75 · 90분', zh: '60 · 75 · 90 分钟' } },
      { icon: 'percent', text: { vi: 'Giảm 20% cho khách lưu trú', en: '20% off for staying guests', ko: '투숙객 20% 할인', zh: '住客八折' } },
    ],
    imagePath: '/brand/le-harmony.svg', imageFit: 'contain', brandColor: '#F7EFE3', priceFrom: 650000, priceUnit: 'treatment', order: 5,
  },
];

const room = (property: string, slug: string, name: string | L10n, priceFrom: number, order: number, more: Partial<Pick<RoomTypeContent, 'summary' | 'maxGuests' | 'imagePath'>> = {}): RoomTypeContent =>
  ({ property, slug, name: typeof name === 'string' ? same(name) : name, summary: same(''), priceFrom, order, ...more });

export const ROOM_TYPES: RoomTypeContent[] = [
  room('le-boutique', 'superior', 'Superior', 1450000, 1),
  room('le-boutique', 'deluxe-double', 'Deluxe Double', 1690000, 2),
  room('le-boutique', 'deluxe-family', 'Deluxe Family', 2190000, 3),
  room('le-garden', 'deluxe-double', 'Deluxe Double', 2150000, 1),
  room('le-garden', 'deluxe-triple', 'Deluxe Triple', 2450000, 2),
  room('le-garden', 'family-2br', 'Family 2 Bedroom', 3290000, 3),
  room('le-garden', 'family-3br', 'Family 3 Bedroom', 4190000, 4),
  room('le-garden', 'apartment-1br', 'Apartment 1 Bedroom', 2690000, 5),
  // Le Lodge: tên hạng, sức chứa, giá thấp nhất theo OnePMS (giá BF, 27/12/2026); giường theo Booking.com và Agoda
  room('le-lodge', 'superior-double', 'Superior Double', 1530000, 1, {
    maxGuests: 2, imagePath: '/img/lodge-superior-double.jpg',
    summary: { vi: '1 giường đôi lớn, phòng tắm riêng, máy lạnh.', en: '1 queen bed, private bathroom, air conditioning.', ko: '퀸 침대 1개, 전용 욕실, 에어컨.', zh: '1 张大床，独立浴室，空调。' },
  }),
  room('le-lodge', 'deluxe-family', 'Deluxe Family', 3060000, 2, {
    maxGuests: 4, imagePath: '/img/lodge-deluxe-family.jpg',
    summary: { vi: '1 giường đôi lớn và 1 giường tầng, nhìn ra vườn, hợp gia đình có con nhỏ.', en: '1 queen bed and 1 bunk bed, garden view, good for families with children.', ko: '퀸 침대 1개와 2층 침대 1개, 정원 전망, 아이가 있는 가족에게 적합합니다.', zh: '1 张大床和 1 张上下铺，花园景观，适合带孩子的家庭。' },
  }),
  room('le-lodge', 'sea-apartment-2br', '2 Bedroom Sea Apartment', 3600000, 3, {
    maxGuests: 4, imagePath: '/img/lodge-2br-apartment.jpg',
    summary: { vi: 'Căn hộ 2 phòng ngủ nhìn ra biển, 2 giường đôi.', en: 'A two-bedroom apartment with sea view and 2 double beds.', ko: '바다 전망의 2베드룸 아파트, 더블 침대 2개.', zh: '两卧海景公寓，2 张双人床。' },
  }),
  room('le-lodge', 'garden-view-safari-tent', 'Garden View Safari Tent', 4680000, 4, {
    maxGuests: 6, imagePath: '/img/lodge-garden-tent.jpg',
    summary: { vi: 'Lều safari giữa vườn dừa: 1 giường đôi, 2 giường đơn, 1 giường tầng, hiên gỗ và bếp nhỏ.', en: 'A safari tent among the palms: 1 double, 2 single and 1 bunk bed, with a deck and kitchenette.', ko: '야자수 정원 속 사파리 텐트. 더블 1개, 싱글 2개, 2층 침대 1개, 데크와 간이 주방.', zh: '椰林花园中的野奢帐篷：1 张双人床、2 张单人床、1 张上下铺，带露台和小厨房。' },
  }),
  room('le-lodge', 'sea-view-safari-tent', 'Sea View Safari Tent', 5150000, 5, {
    maxGuests: 6, imagePath: '/img/lodge-sea-tent.jpg',
    summary: { vi: 'Lều safari nhìn thẳng ra biển: 1 giường đôi, 2 giường đơn, 1 giường tầng, hiên gỗ và bếp nhỏ.', en: 'A safari tent facing the sea: 1 double, 2 single and 1 bunk bed, with a deck and kitchenette.', ko: '바다를 마주한 사파리 텐트. 더블 1개, 싱글 2개, 2층 침대 1개, 데크와 간이 주방.', zh: '面朝大海的野奢帐篷：1 张双人床、2 张单人床、1 张上下铺，带露台和小厨房。' },
  }),
  room('villa-jardin', 'by-room', { vi: 'Villa Jardin – Phòng lẻ', en: 'Villa Jardin – Single room', ko: 'Villa Jardin – 객실 단위', zh: 'Villa Jardin – 单间' }, 2650000, 1),
  room('villa-jardin', 'whole-villa', { vi: 'Villa Jardin – Nguyên căn', en: 'Villa Jardin – Whole villa', ko: 'Villa Jardin – 빌라 전체', zh: 'Villa Jardin – 整栋' }, 9800000, 2),
];

export const TREATMENTS: TreatmentContent[] = [
  { slug: 'prelude', name: 'Prélude', minutes: 60, price: 650000, order: 1, summary: same('') },
  { slug: 'andante', name: 'Andante', minutes: 75, price: 850000, order: 2, summary: same('') },
  { slug: 'laccord', name: "L'Accord", minutes: 90, price: 1050000, order: 3, summary: same('') },
];

export const COMPANY = {
  name: 'CÔNG TY TNHH LE COLLECTION', taxCode: '1702335369', phone: '+84 792 932 666', phoneTel: '+84792932666',
  email: 'booking@lecollection.vn', zalo: 'https://zalo.me/84792932666', whatsapp: 'https://wa.me/84792932666',
  office: addr({ vi: 'Tổ 3, Khu phố Cửa Lấp', en: 'Group 3, Cua Lap Quarter', ko: '끄어럽 3조', zh: '格拉区第3组' }),
  tagline: { vi: 'Đến đảo, như về nhà.', en: 'Come to the island, feel at home.', ko: '섬에 오면, 집에 온 듯.', zh: '来到岛上，宾至如归。' } as L10n,
};

export const HERO_IMAGES = ['/img/b-hero.jpg', '/img/b-boutique.jpg', '/img/b-garden.jpg', '/img/b-villa.jpg', '/img/o-villa-dining.jpg'];
