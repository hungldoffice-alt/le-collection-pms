/**
 * Giá một đêm web đặt phòng trực tiếp đang bán cho một hạng phòng (giá công bố, đã gồm phí phục vụ và VAT).
 * Dùng chung cho web đặt phòng và kiểm tra giá ngang bằng với OTA (Phase 110), để hai nơi luôn cùng một con số.
 */
export const publicNightlyRate = (roomType: { baseRate: bigint }): bigint => roomType.baseRate;
