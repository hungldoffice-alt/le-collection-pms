/** Nhãn dùng chung cho trang server và client (không đặt trong file 'use client'). */
export const MEAL_PLAN: Record<string, string> = { RO: 'Chỉ phòng', BB: 'Kèm ăn sáng', HB: 'Ăn sáng + 1 bữa', FB: 'Ba bữa' };
export const PKG_DEPTS: [string, string][] = [['FB_FOOD', 'Ăn uống (đồ ăn)'], ['FB_BEVERAGE', 'Ăn uống (đồ uống)'], ['SPA', 'Spa'], ['TRANSFER', 'Đưa đón'], ['TOUR', 'Tour'], ['MISC', 'Khác']];
export const SERVICE_DEPTS: [string, string][] = [['MISC', 'Khác'], ['FB_FOOD', 'Đồ ăn'], ['FB_BEVERAGE', 'Đồ uống'], ['SPA', 'Spa'], ['TRANSFER', 'Đưa đón'], ['TOUR', 'Tour']];
export const FX_CURRENCIES = ['USD', 'EUR', 'AUD', 'KRW', 'JPY', 'CNY'];
