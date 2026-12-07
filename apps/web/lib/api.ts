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
