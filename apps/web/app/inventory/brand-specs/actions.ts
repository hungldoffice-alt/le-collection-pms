'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/inventory/brand-specs');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T,>(path: string, method: 'POST' | 'PUT', body: unknown) => api<T>(path, { method, body: JSON.stringify(body) });

export type SpecInput = { name: string; specText: string; attributes?: { key: string; value: string }[]; approvedSuppliers?: string };

/** Phase 147: danh mục quy chuẩn thương hiệu */
export const createSpec = async (body: SpecInput & { code: string; category: string }) => run(() => send('/brand-specs', 'POST', body));
export const reviseSpec = async (id: string, body: SpecInput & { reason: string }) => run(() => send(`/brand-specs/${id}/revise`, 'POST', body));
export const retireSpec = async (id: string, reason: string) => run(() => send<{ itemsNowOffSpec: number }>(`/brand-specs/${id}/retire`, 'POST', { reason }));
export const mapItemSpec = async (itemId: string, body: { brandSpecCode?: string; specCategory?: string }) => run(() => send(`/stock-items/${itemId}/spec`, 'PUT', body));
