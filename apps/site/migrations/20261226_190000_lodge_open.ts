import { MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * Le Lodge chuyển từ "Sắp ra mắt" sang đang mở bán. Lệnh seed không ghi đè bản ghi đã có, nên máy đang chạy
 * cần lần chuyển dữ liệu này để có mô tả, ảnh, giá và hạng phòng mới.
 * Chỉ thay những ô còn nguyên nội dung mặc định cũ; ô người biên tập đã sửa trong CMS được giữ.
 * CSDL mới (chưa seed) không có bản ghi le-lodge nên bước này không làm gì.
 */
type L = Record<'vi' | 'en' | 'ko' | 'zh', string>
const LOCALES = ['vi', 'en', 'ko', 'zh'] as const

const OLD_DESCRIPTION: L = {
  vi: 'Không gian lodge và glamping tại Cây Sao. Hạng phòng, ảnh và giá đang được cơ sở cập nhật.',
  en: 'Lodge and glamping in Cay Sao. Room types, photos and rates are being updated.',
  ko: '까이사오의 로지 & 글램핑. 객실 유형, 사진, 요금은 업데이트 중입니다.',
  zh: '位于鹰木的木屋与豪华露营。房型、照片和价格正在更新。',
}
const DESCRIPTION: L = {
  vi: 'Lều safari và phòng nghỉ dưới hàng dừa, ngay bên biển Cây Sao, Hàm Ninh. Lều có hiên gỗ, bếp nhỏ và phòng tắm riêng, đủ chỗ cho gia đình đến 6 người.',
  en: 'Safari tents and rooms under the coconut palms, right by the sea at Cay Sao, Ham Ninh. Each tent has a wooden deck, kitchenette and private bathroom, with space for a family of up to 6.',
  ko: '함닌 까이사오 바다 바로 옆, 야자수 아래 자리한 사파리 텐트와 객실. 텐트마다 우드 데크, 간이 주방, 전용 욕실이 있으며 최대 6인 가족까지 머물 수 있습니다.',
  zh: '位于咸宁鹰木海边椰林下的野奢帐篷与客房。每顶帐篷均带木质露台、小厨房和独立浴室，最多可供 6 人家庭入住。',
}
const HIGHLIGHTS: { icon: string; text: L }[] = [
  { icon: 'tent', text: { vi: 'Lều safari đến 6 khách', en: 'Safari tents for up to 6', ko: '최대 6인 사파리 텐트', zh: '野奢帐篷，最多 6 位' } },
  { icon: 'waves', text: { vi: 'Ngay bên biển Cây Sao', en: 'Right by the sea', ko: '바다 바로 옆', zh: '紧邻海边' } },
  { icon: 'utensils', text: { vi: 'Giá gồm bữa sáng', en: 'Breakfast included', ko: '조식 포함', zh: '含早餐' } },
]
const ROOMS: { slug: string; name: string; price: number; order: number; guests: number; image: string; summary: L }[] = [
  { slug: 'superior-double', name: 'Superior Double', price: 1530000, order: 1, guests: 2, image: '/img/lodge-superior-double.jpg',
    summary: { vi: '1 giường đôi lớn, phòng tắm riêng, máy lạnh.', en: '1 queen bed, private bathroom, air conditioning.', ko: '퀸 침대 1개, 전용 욕실, 에어컨.', zh: '1 张大床，独立浴室，空调。' } },
  { slug: 'deluxe-family', name: 'Deluxe Family', price: 3060000, order: 2, guests: 4, image: '/img/lodge-deluxe-family.jpg',
    summary: { vi: '1 giường đôi lớn và 1 giường tầng, nhìn ra vườn, hợp gia đình có con nhỏ.', en: '1 queen bed and 1 bunk bed, garden view, good for families with children.', ko: '퀸 침대 1개와 2층 침대 1개, 정원 전망, 아이가 있는 가족에게 적합합니다.', zh: '1 张大床和 1 张上下铺，花园景观，适合带孩子的家庭。' } },
  { slug: 'sea-apartment-2br', name: '2 Bedroom Sea Apartment', price: 3600000, order: 3, guests: 4, image: '/img/lodge-2br-apartment.jpg',
    summary: { vi: 'Căn hộ 2 phòng ngủ nhìn ra biển, 2 giường đôi.', en: 'A two-bedroom apartment with sea view and 2 double beds.', ko: '바다 전망의 2베드룸 아파트, 더블 침대 2개.', zh: '两卧海景公寓，2 张双人床。' } },
  { slug: 'garden-view-safari-tent', name: 'Garden View Safari Tent', price: 4680000, order: 4, guests: 6, image: '/img/lodge-garden-tent.jpg',
    summary: { vi: 'Lều safari giữa vườn dừa: 1 giường đôi, 2 giường đơn, 1 giường tầng, hiên gỗ và bếp nhỏ.', en: 'A safari tent among the palms: 1 double, 2 single and 1 bunk bed, with a deck and kitchenette.', ko: '야자수 정원 속 사파리 텐트. 더블 1개, 싱글 2개, 2층 침대 1개, 데크와 간이 주방.', zh: '椰林花园中的野奢帐篷：1 张双人床、2 张单人床、1 张上下铺，带露台和小厨房。' } },
  { slug: 'sea-view-safari-tent', name: 'Sea View Safari Tent', price: 5150000, order: 5, guests: 6, image: '/img/lodge-sea-tent.jpg',
    summary: { vi: 'Lều safari nhìn thẳng ra biển: 1 giường đôi, 2 giường đơn, 1 giường tầng, hiên gỗ và bếp nhỏ.', en: 'A safari tent facing the sea: 1 double, 2 single and 1 bunk bed, with a deck and kitchenette.', ko: '바다를 마주한 사파리 텐트. 더블 1개, 싱글 2개, 2층 침대 1개, 데크와 간이 주방.', zh: '面朝大海的野奢帐篷：1 张双人床、2 张单人床、1 张上下铺，带露台和小厨房。' } },
]

/**
 * Lệnh seed bản cũ ghi mảng không kèm id nên "Điểm nổi bật" chỉ còn chữ tiếng Trung, tiếng Việt, Anh, Hàn hiện ô trống.
 * Điền lại chữ mặc định cho đúng những dòng còn nguyên chữ tiếng Trung mặc định và đang thiếu ngôn ngữ đó.
 */
const LOST_HIGHLIGHTS: (L & { property: string })[] = [
  { property: 'le-boutique', vi: 'Superior · Deluxe · Family', en: 'Superior · Deluxe · Family', ko: 'Superior · Deluxe · Family', zh: 'Superior · Deluxe · Family' },
  { property: 'le-boutique', vi: 'Bãi Trường', en: 'Bai Truong', ko: '바이쯔엉', zh: '长滩' },
  { property: 'le-boutique', vi: 'Xác nhận VietQR', en: 'VietQR confirmation', ko: 'VietQR 확정', zh: 'VietQR 确认' },
  { property: 'le-garden', vi: 'Khuôn viên vườn xanh', en: 'Green gardens', ko: '푸른 정원', zh: '绿意花园' },
  { property: 'le-garden', vi: 'Hồ bơi ngoài trời', en: 'Outdoor pool', ko: '야외 수영장', zh: '户外泳池' },
  { property: 'le-garden', vi: 'Phòng gia đình 2–3 PN', en: '2–3 bedroom family units', ko: '2–3베드룸 패밀리', zh: '2–3 卧家庭房' },
  { property: 'villa-jardin', vi: 'Nguyên căn hoặc theo phòng', en: 'Whole villa or by room', ko: '빌라 전체 또는 객실', zh: '整栋或按房间' },
  { property: 'villa-jardin', vi: 'Hồ bơi biệt thự', en: 'Villa pool', ko: '빌라 수영장', zh: '别墅泳池' },
  { property: 'villa-jardin', vi: 'Bếp & bàn ăn chung', en: 'Kitchen & dining', ko: '주방 & 다이닝', zh: '厨房与餐厅' },
  { property: 'le-harmony', vi: "Prélude · Andante · L'Accord", en: "Prélude · Andante · L'Accord", ko: "Prélude · Andante · L'Accord", zh: "Prélude · Andante · L'Accord" },
  { property: 'le-harmony', vi: '60 · 75 · 90 phút', en: '60 · 75 · 90 min', ko: '60 · 75 · 90분', zh: '60 · 75 · 90 分钟' },
  { property: 'le-harmony', vi: 'Giảm 20% cho khách lưu trú', en: '20% off for staying guests', ko: '투숙객 20% 할인', zh: '住客八折' },
]

export async function up({ db }: MigrateUpArgs): Promise<void> {
  for (const h of LOST_HIGHLIGHTS) {
    for (const l of ['vi', 'en', 'ko'] as const) {
      await db.execute(sql`INSERT INTO "site"."properties_highlights_locales" ("text", "_locale", "_parent_id")
        SELECT ${h[l]}, ${l}, z."_parent_id" FROM "site"."properties_highlights_locales" z
        JOIN "site"."properties_highlights" row ON row."id" = z."_parent_id" JOIN "site"."properties" p ON p."id" = row."_parent_id"
        WHERE p."slug" = ${h.property} AND z."_locale" = 'zh' AND z."text" = ${h.zh}
          AND NOT EXISTS (SELECT 1 FROM "site"."properties_highlights_locales" x WHERE x."_parent_id" = z."_parent_id" AND x."_locale" = ${l})`)
    }
  }

  const found = await db.execute(sql`SELECT "id" FROM "site"."properties" WHERE "slug" = 'le-lodge'`)
  const id = found.rows[0]?.id as number | undefined
  if (!id) return

  await db.execute(sql`UPDATE "site"."properties" SET "image_path" = '/img/b-lodge.jpg', "image_fit" = 'cover', "updated_at" = now()
    WHERE "id" = ${id} AND "hero_image_id" IS NULL AND "image_path" = '/brand/le-lodge.svg'`)
  await db.execute(sql`UPDATE "site"."properties" SET "price_from" = 1530000, "updated_at" = now() WHERE "id" = ${id} AND "price_from" = 1890000`)
  for (const l of LOCALES) {
    await db.execute(sql`UPDATE "site"."properties_locales" SET "description" = ${DESCRIPTION[l]}
      WHERE "_parent_id" = ${id} AND "_locale" = ${l} AND "description" = ${OLD_DESCRIPTION[l]}`)
  }

  // Điểm nổi bật cũ còn dòng "Ảnh đang cập nhật" (ở bất kỳ ngôn ngữ nào) thì thay cả ba dòng
  const stale = await db.execute(sql`SELECT 1 FROM "site"."properties_highlights" h JOIN "site"."properties_highlights_locales" t ON t."_parent_id" = h."id"
    WHERE h."_parent_id" = ${id} AND t."text" IN ('Ảnh đang cập nhật', 'Photos coming soon', '사진 준비 중', '照片即将更新')`)
  if (stale.rows.length) {
    await db.execute(sql`DELETE FROM "site"."properties_highlights" WHERE "_parent_id" = ${id}`)
    for (const [i, h] of HIGHLIGHTS.entries()) {
      const hid = `lodge-open-${i + 1}`
      await db.execute(sql`INSERT INTO "site"."properties_highlights" ("_order", "_parent_id", "id", "icon") VALUES (${i + 1}, ${id}, ${hid}, ${h.icon})`)
      for (const l of LOCALES) await db.execute(sql`INSERT INTO "site"."properties_highlights_locales" ("text", "_locale", "_parent_id") VALUES (${h.text[l]}, ${l}, ${hid})`)
    }
  }

  // Chỉ thêm hạng phòng khi cơ sở chưa có hạng nào trong CMS
  const rooms = await db.execute(sql`SELECT 1 FROM "site"."room_types" WHERE "property_id" = ${id} LIMIT 1`)
  if (rooms.rows.length) return
  for (const r of ROOMS) {
    const made = await db.execute(sql`INSERT INTO "site"."room_types" ("property_id", "slug", "max_guests", "image_path", "price_from", "order")
      VALUES (${id}, ${r.slug}, ${r.guests}, ${r.image}, ${r.price}, ${r.order}) RETURNING "id"`)
    for (const l of LOCALES) await db.execute(sql`INSERT INTO "site"."room_types_locales" ("name", "summary", "_locale", "_parent_id") VALUES (${r.name}, ${r.summary[l]}, ${l}, ${made.rows[0].id})`)
  }
}

/** Chỉ đổi nội dung, không đổi cấu trúc bảng: không quay lại chữ "Sắp ra mắt". */
export async function down(): Promise<void> {}
