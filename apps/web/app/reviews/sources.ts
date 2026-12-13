/** Kênh đánh giá và thang điểm gốc. Tệp thường (không 'use client') để trang máy chủ đọc được. */
export const SOURCES: Record<string, { label: string; scale: 5 | 10 }> = {
  GOOGLE: { label: 'Google', scale: 5 }, BOOKING: { label: 'Booking.com', scale: 10 }, AGODA: { label: 'Agoda', scale: 10 },
  EXPEDIA: { label: 'Expedia', scale: 10 }, TRIPADVISOR: { label: 'Tripadvisor', scale: 5 }, TRAVELOKA: { label: 'Traveloka', scale: 10 },
  AIRBNB: { label: 'Airbnb', scale: 5 }, SURVEY: { label: 'Khảo sát sau lưu trú', scale: 5 }, OTHER: { label: 'Khác', scale: 5 },
};
