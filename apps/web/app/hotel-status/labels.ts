import type { HotelStatusRoom } from '@/lib/api';

/** Nhãn dùng chung cho trang máy chủ và sơ đồ phòng (không đặt trong file 'use client') */
export const HK_VI: Record<HotelStatusRoom['hkStatus'], string> = { CLEAN: 'Sạch', INSPECTED: 'Đã kiểm', DIRTY: 'Bẩn', CLEANING: 'Đang dọn', OUT_OF_ORDER: 'Hỏng', OUT_OF_SERVICE: 'Tạm ngừng' };
export const HK_DOT: Record<HotelStatusRoom['hkStatus'], string> = { CLEAN: 'bg-room-clean', INSPECTED: 'bg-room-inspected', DIRTY: 'bg-room-dirty', CLEANING: 'bg-room-dirty/30 ring-1 ring-inset ring-room-dirty', OUT_OF_ORDER: 'bg-room-ooo', OUT_OF_SERVICE: 'bg-room-oos' };
export const FRONT_VI: Record<HotelStatusRoom['frontStatus'], string> = { VACANT: 'Trống', OCCUPIED: 'Có khách', ARRIVAL: 'Khách đến', DUE_OUT: 'Khách đi', DUE_OUT_ARRIVAL: 'Đi và đến', OUT_OF_ORDER: 'Hỏng' };
