/**
 * Thực đơn K Coffee tại Le Harmony Spa (theo menu giấy anh HungLD gửi 14/12/2026). Giá nghìn đồng, đã gồm phí và thuế.
 * Quầy độc lập: tự gọi tự pha, không bàn, không gửi bếp khác (đồ uống vào khu BAR của chính điểm bán).
 * Seed dùng danh sách này; máy đang chạy nhận cùng dữ liệu qua migration 20270310020000_k_coffee_menu.
 */
export const K_COFFEE_MENU: [code: string, category: string, name: string, priceK: number][] = [
  ['KC01', 'Coffee', 'Americano đá (Korea style)', 25],
  ['KC02', 'Coffee', 'Coffee pha máy (Espresso)', 25],
  ['KC03', 'Coffee', 'Coffee pha phin', 25],
  ['KC04', 'Coffee', 'Coffee kem muối', 34],
  ['KC05', 'Coffee', 'Bạc xỉu đá', 32],
  ['KC06', 'Coffee', 'Cafe sữa', 29],
  ['KC07', 'Coffee', 'Phindi hạnh nhân', 32],
  ['KM01', 'Matcha', 'Matcha latte', 35],
  ['KM02', 'Matcha', 'Matcha latte kem muối', 40],
  ['KM03', 'Matcha', 'Matcha dừa', 35],
  ['KM04', 'Matcha', 'Matcha coldwhisk', 40],
  ['KA01', 'Cacao', 'Cacao kem muối biển', 35],
  ['KB01', 'Coldbrew', 'Coldbrew', 32],
  ['KB02', 'Coldbrew', 'Sunrise Coldbrew (coldbrew thơm)', 32],
  ['KB03', 'Coldbrew', 'Sunset Coldbrew (coldbrew cam mật ong)', 32],
  ['KB04', 'Coldbrew', 'Coco Coldbrew', 32],
  ['KB05', 'Coldbrew', 'Pink grapefruit Coldbrew', 32],
  ['KB06', 'Coldbrew', 'Pink guava Coldbrew', 32],
  ['KJ01', 'Nước ép', 'Nước ép cam', 25],
  ['KT01', 'Trà', 'Trà đào cam sả', 35],
  ['KT02', 'Trà', 'Trà ổi hồng kem muối', 35],
  ['KT03', 'Trà', 'Trà ô long mật sim hạt đát', 40],
  ['KO01', 'Món khác', 'Sữa tươi thốt nốt rim', 30],
];
