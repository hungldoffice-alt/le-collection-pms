/** Mã cơ sở trong chuỗi Le Collection (một pháp nhân). */
export const PROPERTY_CODES = ['LE_BOUTIQUE', 'LE_GARDEN', 'LE_LODGE', 'LE_JARDIN', 'LE_HARMONY'] as const;
export type PropertyCode = (typeof PROPERTY_CODES)[number];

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
