'use server';
import { revalidatePath } from 'next/cache';
import type { Grid } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/sales');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createAgent = (body: Record<string, unknown>) => run(() => send('/sales/agents', 'POST', body));
export const updateAgent = (id: string, body: Record<string, unknown>) => run(() => send(`/sales/agents/${id}`, 'PATCH', body));
export const createContract = (propertyId: string, body: Record<string, unknown>) => run(() => send(`/properties/${propertyId}/contracts`, 'POST', body));
export const updateContract = (id: string, body: Record<string, unknown>) => run(() => send(`/contracts/${id}`, 'PATCH', body));
export const setAllotment = (id: string, body: Record<string, unknown>) => run(() => send<{ nights: number }>(`/contracts/${id}/allotments`, 'PUT', body));
export const bookForContract = (id: string, body: Record<string, unknown>) => run(() => send<{ code: string; allotment: { covered: boolean } }>(`/contracts/${id}/reservations`, 'POST', body));
export const accrue = (propertyId: string) => run(() => send<{ accrued: number }>(`/properties/${propertyId}/commissions/accrue`, 'POST'));
export const payCommissions = (propertyId: string, ids: string[], paidRef: string) => run(() => send<{ paid: number; total: string }>(`/properties/${propertyId}/commissions/pay`, 'POST', { ids, paidRef }));

/** Phòng trống suốt kỳ lưu trú, thuộc các hạng phòng cho trước. */
export async function freeRooms(propertyId: string, checkIn: string, checkOut: string, roomTypeIds: string[]) {
  return run(async () => {
    const g = await api<Grid>(`/properties/${propertyId}/grid?from=${checkIn}&to=${checkOut}`);
    return g.rooms.filter((r) => roomTypeIds.includes(r.roomType.id) && r.nights.every((n) => n.state === 'FREE')).map((r) => ({ id: r.id, number: r.number, type: r.roomType.code, roomTypeId: r.roomType.id }));
  });
}
export const hardBlockStatement = (id: string, from: string, to: string) =>
  run(() => api<{ lines: { night: string; roomType: string; rooms: number; used: number; unused: number; rate: string; amount: string }[]; unusedNights: number; total: string }>(`/contracts/${id}/hard-block-statement?from=${from}&to=${to}`));
export const upsertSource = (propertyId: string, body: Record<string, unknown>) => run(() => send(`/properties/${propertyId}/booking-sources`, 'POST', body));
export const upsertSegment = (propertyId: string, body: Record<string, unknown>) => run(() => send(`/properties/${propertyId}/market-segments`, 'POST', body));

/** Phase 74: giá theo mùa của hợp đồng; job nhả allotment */
export type ContractSeason = { id?: string; roomTypeId: string; name: string; startDate: string; endDate: string; rate: string };
export const getSeasons = async (id: string) => {
  try {
    return { data: await api<ContractSeason[]>(`/contracts/${id}/seasons`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const setSeasons = (id: string, seasons: ContractSeason[]) => run(() => send<ContractSeason[]>(`/contracts/${id}/seasons`, 'PUT', { seasons: seasons.map(({ id: _id, ...x }) => ({ roomTypeId: x.roomTypeId, name: x.name, startDate: x.startDate, endDate: x.endDate, rate: x.rate })) }));
export const runRelease = (propertyId: string) => run(() => send<{ releasedCells: number; releasedRooms: number; expiredContracts: string[] }>(`/properties/${propertyId}/allotments/release`, 'POST'));
