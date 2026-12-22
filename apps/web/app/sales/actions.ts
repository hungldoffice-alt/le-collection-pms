'use server';
import { revalidatePath } from 'next/cache';
import type { Grid } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { span, tag, vnd, withNotice } from '@/lib/notice';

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

export const createAgent = async (body: Record<string, unknown>) => withNotice(run(() => send('/sales/agents', 'POST', body)), (d) => `Đã thêm đối tác${tag(d, body)}`);
export const updateAgent = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/sales/agents/${id}`, 'PATCH', body)), (d) => `Đã cập nhật đối tác${tag(d, body)}`);
export const createContract = async (propertyId: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${propertyId}/contracts`, 'POST', body)), (d) => `Đã tạo hợp đồng${tag(d, body)}`);
export const updateContract = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/contracts/${id}`, 'PATCH', body)), (d) => `Đã cập nhật hợp đồng${tag(d, body)}`);
export const setAllotment = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send<{ nights: number }>(`/contracts/${id}/allotments`, 'PUT', body)), (d) => `Đã đặt quỹ phòng cho ${d?.nights ?? 0} đêm${span(body)}`);
export const bookForContract = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send<{ code: string; allotment: { covered: boolean } }>(`/contracts/${id}/reservations`, 'POST', body)), (d) => `Đã tạo đặt phòng ${d?.code ?? ''} theo hợp đồng${d && !d.allotment?.covered ? ' (ngoài quỹ phòng)' : ''}`);
export const accrue = async (propertyId: string) => withNotice(run(() => send<{ accrued: number }>(`/properties/${propertyId}/commissions/accrue`, 'POST')), (d) => `Đã trích hoa hồng cho ${d?.accrued ?? 0} đặt phòng`);
export const payCommissions = async (propertyId: string, ids: string[], paidRef: string) => withNotice(run(() => send<{ paid: number; total: string }>(`/properties/${propertyId}/commissions/pay`, 'POST', { ids, paidRef })), (d) => [`Đã trả ${d?.paid ?? ids.length} khoản hoa hồng, tổng ${vnd(d?.total)}`, `Chứng từ ${paidRef}`]);

/** Phòng trống suốt kỳ lưu trú, thuộc các hạng phòng cho trước. */
export async function freeRooms(propertyId: string, checkIn: string, checkOut: string, roomTypeIds: string[]) {
  return run(async () => {
    const g = await api<Grid>(`/properties/${propertyId}/grid?from=${checkIn}&to=${checkOut}`);
    return g.rooms.filter((r) => roomTypeIds.includes(r.roomType.id) && r.nights.every((n) => n.state === 'FREE')).map((r) => ({ id: r.id, number: r.number, type: r.roomType.code, roomTypeId: r.roomType.id }));
  });
}
export const hardBlockStatement = async (id: string, from: string, to: string) =>
  run(() => api<{ lines: { night: string; roomType: string; rooms: number; used: number; unused: number; rate: string; amount: string }[]; unusedNights: number; total: string }>(`/contracts/${id}/hard-block-statement?from=${from}&to=${to}`));
export const upsertSource = async (propertyId: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${propertyId}/booking-sources`, 'POST', body)), (d) => `Đã lưu nguồn đặt phòng${tag(d, body)}`);
export const upsertSegment = async (propertyId: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${propertyId}/market-segments`, 'POST', body)), (d) => `Đã lưu phân khúc khách${tag(d, body)}`);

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
export const setSeasons = async (id: string, seasons: ContractSeason[]) => withNotice(run(() => send<ContractSeason[]>(`/contracts/${id}/seasons`, 'PUT', { seasons: seasons.map(({ id: _id, ...x }) => ({ roomTypeId: x.roomTypeId, name: x.name, startDate: x.startDate, endDate: x.endDate, rate: x.rate })) })), () => `Đã lưu ${seasons.length} mức giá theo mùa của hợp đồng`);
export const runRelease = async (propertyId: string) => withNotice(run(() => send<{ releasedCells: number; releasedRooms: number; expiredContracts: string[] }>(`/properties/${propertyId}/allotments/release`, 'POST')), (d) => `Đã nhả ${d?.releasedRooms ?? 0} phòng quỹ quá hạn về bán chung${d?.expiredContracts?.length ? `, ${d.expiredContracts.length} hợp đồng hết hạn` : ''}`);
