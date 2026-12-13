'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/freight');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (method: string, path: string, body?: unknown) => api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const post = (path: string, body?: unknown) => send('POST', path, body);

export const createShipment = async (body: Record<string, unknown>) => run(() => post('/freight/shipments', body));
export const updateShipment = async (id: string, body: Record<string, unknown>) => run(() => send('PUT', `/freight/shipments/${id}`, body));
export const addOrder = async (id: string, orderId: string) => run(() => post(`/freight/shipments/${id}/orders`, { orderId }));
export const updateLine = async (lineId: string, body: { loadedQty?: string; weightKg?: string | null; packages?: number | null }) => run(() => send('PUT', `/freight/lines/${lineId}`, body));
export const removeLine = async (lineId: string) => run(() => send('DELETE', `/freight/lines/${lineId}`));
export const departShipment = async (id: string, body: { departedOn: string; etaAt?: string | null }) => run(() => post(`/freight/shipments/${id}/depart`, body));
export const reviseEta = async (id: string, etaAt: string, reason: string) => run(() => post(`/freight/shipments/${id}/eta`, { etaAt, reason }));
export const arriveShipment = async (id: string) => run(() => post(`/freight/shipments/${id}/arrive`, {}));
export const cancelShipment = async (id: string, reason: string) => run(() => post(`/freight/shipments/${id}/cancel`, { reason }));
export const unloadShipment = async (id: string, body: Record<string, unknown>) => run(() => post(`/freight/shipments/${id}/unload`, body));
export const settleClaim = async (id: string, body: { kind: string; amount: string; reason?: string }) => run(() => post(`/freight/claims/${id}/settle`, body));
export const createPackagingType = async (body: { code: string; name: string; kind: string; supplierId: string; depositPerUnit: string }) => run(() => post('/freight/packaging/types', body));
export const togglePackagingType = async (id: string, isActive: boolean) => run(() => send('PUT', `/freight/packaging/types/${id}`, { isActive }));
export const receivePackaging = async (pid: string, body: { typeId: string; qty: number; moveDate?: string; ref?: string; note?: string }) => run(() => post(`/properties/${pid}/packaging/receive`, body));
export const returnPackaging = async (pid: string, body: { typeId: string; qty: number; dispatchedOn?: string; carrierName?: string; waybill?: string; note?: string }) => run(() => post(`/properties/${pid}/packaging/returns`, body));
export const settlePackagingReturn = async (id: string, body: { creditedQty: number; rejectedQty: number; kind: 'OFFSET' | 'BANK'; note?: string }) => run(() => post(`/freight/packaging/returns/${id}/settle`, body));
export const losePackaging = async (pid: string, body: { typeId: string; qty: number; reason: string }) => run(() => post(`/properties/${pid}/packaging/loss`, body));
