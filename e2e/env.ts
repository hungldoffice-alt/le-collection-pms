export const WEB = process.env.E2E_WEB_URL ?? 'http://localhost:3000';
export const API = process.env.E2E_API_URL ?? 'http://localhost:4000/api';
export const ADMIN_USER = process.env.E2E_ADMIN_USER ?? 'admin';
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? '';
/** Cơ sở dùng cho E2E (CSDL thử seed sẵn): Lodge có 3 lều, ít dữ liệu, chạy nhanh */
export const P = process.env.E2E_PROPERTY ?? 'LE_LODGE';
