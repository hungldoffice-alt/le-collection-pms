'use server';
import { revalidatePath } from 'next/cache';
import type { GiftVoucher, GiftVoucherDetail } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/gift-vouchers');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export const sellVoucher = async (propertyId: string, body: { faceValue: string; expiresOn?: string; buyerName?: string; recipient?: string; note?: string; payments: { method: string; amount: string; reference?: string }[]; kind?: string; serviceName?: string; participatingPropertyIds?: string[] }) =>
  run(() => api<GiftVoucher>(`/properties/${propertyId}/gift-vouchers`, { method: 'POST', body: JSON.stringify(body) }));
export const voidVoucher = async (propertyId: string, id: string, reason: string) =>
  run(() => api<GiftVoucher & { refunded: string }>(`/properties/${propertyId}/gift-vouchers/${id}/void`, { method: 'POST', body: JSON.stringify({ reason }) }));
export const lookupVoucher = async (propertyId: string, code: string) =>
  run(() => api<GiftVoucherDetail>(`/properties/${propertyId}/gift-vouchers/lookup?code=${encodeURIComponent(code.trim())}`));
export const reinstateVoucher = async (propertyId: string, id: string, body: { expiresOn: string; reason: string }) =>
  run(() => api<GiftVoucher & { reversalVoucherNo: string }>(`/properties/${propertyId}/gift-vouchers/${id}/reinstate`, { method: 'POST', body: JSON.stringify(body) }));
