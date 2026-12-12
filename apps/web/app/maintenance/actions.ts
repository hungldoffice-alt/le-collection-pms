'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string };
const call = async (path: string, method: string, body?: unknown): Promise<R> => {
  try {
    await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    revalidatePath('/maintenance');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};

export const openWorkOrder = async (pid: string, body: { assetId?: string; kind: string; title: string; description?: string }) => call(`/properties/${pid}/work-orders`, 'POST', body);
export const startWorkOrder = async (pid: string, id: string) => call(`/properties/${pid}/work-orders/${id}/start`, 'POST');
export const completeWorkOrder = async (pid: string, id: string, resultNote: string, serviced?: boolean) => call(`/properties/${pid}/work-orders/${id}/complete`, 'POST', { resultNote, serviced });
export const cancelWorkOrder = async (pid: string, id: string, resultNote: string) => call(`/properties/${pid}/work-orders/${id}/cancel`, 'POST', { resultNote });
export const scanHealth = async (pid: string) => call(`/properties/${pid}/equipment-health/scan`, 'POST');
export const setEquipment = async (assetId: string, body: { isCritical: boolean; equipmentType?: string | null; serviceIntervalDays?: number; lastServicedAt?: string | null }) => call(`/assets/${assetId}`, 'PATCH', body);

// Phase 107: phụ tùng thiết yếu, bảo hành
export const assetCoverage = async (pid: string, assetId: string) => {
  try {
    return { data: await api<import('./types').Coverage>(`/properties/${pid}/assets/${assetId}/coverage`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const setAssetSpares = async (pid: string, assetId: string, items: { itemId: string; minSpareQty: number; note?: string }[]) => {
  const r = await call(`/properties/${pid}/assets/${assetId}/spare-parts`, 'PUT', { items });
  revalidatePath('/maintenance/spares');
  return r;
};
export const setAssetWarranty = async (pid: string, assetId: string, body: { warrantySupplierId: string | null; warrantySlaHours: number | null; warrantyContact: string | null; warrantyExpiresAt?: string | null }) => {
  const r = await call(`/properties/${pid}/assets/${assetId}/warranty`, 'PUT', body);
  revalidatePath('/maintenance/spares');
  return r;
};
