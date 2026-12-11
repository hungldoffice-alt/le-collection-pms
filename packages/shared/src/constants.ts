/* Danh sách cơ sở không còn ghi cứng: đọc từ bảng properties (thêm cơ sở tại Hệ thống, Công ty và cơ sở). Xem property.ts. */

/** Bộ phận theo USALI 12th Revised Edition. */
export const USALI_DEPARTMENTS = {
  ROOMS: 'Rooms',
  FB: 'Food & Beverage',
  SPA: 'Other Operated – Spa',
  MINIBAR: 'Other Operated – Minibar',
  OOD: 'Other Operated – Other',
  MISC: 'Miscellaneous Income',
  AG: 'Administrative & General',
  IT: 'Information & Telecommunications Systems',
  SM: 'Sales & Marketing',
  POM: 'Property Operation & Maintenance',
  EWW: 'Energy, Water & Waste',
  NONOP: 'Non-operating',
} as const;
export type UsaliDept = keyof typeof USALI_DEPARTMENTS;
