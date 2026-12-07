/* Gọi API NestJS. Số tiền trả về dạng chuỗi, đổi sang BigInt khi cần tính. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(API_URL + path, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.message ?? `Lỗi ${r.status}`);
  return r.json() as Promise<T>;
}

export type NightState = 'FREE' | 'OCCUPIED' | 'VIRTUAL_BLOCK' | 'OUT_OF_ORDER' | 'LINKED_UNAVAILABLE';
export interface GridRoom {
  id: string;
  number: string;
  kind: 'STANDARD' | 'WHOLE_VILLA' | 'VILLA_ROOM';
  hkStatus: string;
  roomType: { id: string; code: string; name: string };
  nights: { date: string; state: NightState; reservation: { id: string; code: string; guest: string } | null }[];
}
export interface Grid {
  propertyId: string;
  from: string;
  to: string;
  rooms: GridRoom[];
}
export interface Property {
  id: string;
  name: string;
  kind: string;
  businessDate: string;
}

export interface AuditPreview {
  businessDate: string;
  ready: boolean;
  pendingArrivals: { id: string; code: string; guest: string }[];
  pendingDepartures: { id: string; code: string; guest: string; checkOut: string }[];
}
export interface NightAuditSummary {
  businessDate: string;
  noShows: string[];
  roomChargesPosted: number;
  roomsAvailable: string;
  roomsOccupied: string;
  occupancyPct: number;
  adr: string;
  revpar: string;
  revenueByUsali: Record<string, { net: string; serviceCharge: string; vat: string; gross: string }>;
  paymentsByMethod: Record<string, string>;
  totals: { net: string; serviceCharge: string; vat: string; gross: string; paid: string };
}
export interface NightAuditRow {
  id: string;
  businessDate: string;
  status: string;
  completedAt: string | null;
  summary: NightAuditSummary | null;
}
export const vnd = (s: string | number) => Number(s).toLocaleString('vi-VN');

export interface PaymentRequest {
  id: string;
  paymentRef: string;
  folioId: string;
  propertyId: string;
  amount: string;
  received: string;
  status: 'PENDING' | 'PARTIAL' | 'PAID' | 'CANCELLED';
  bankBin: string;
  accountNo: string;
  accountName: string;
  qrPayload: string;
  expiresAt: string;
  expired: boolean;
}
/** Gốc của API (bỏ /api) cho socket.io */
export const API_ORIGIN = API_URL.replace(/\/api\/?$/, '');
