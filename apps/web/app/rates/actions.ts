'use server';
import { revalidatePath } from 'next/cache';
import type { RateQuote } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>, paths: string[] = ['/rates']): Promise<Result<T>> {
  try {
    const data = await fn();
    for (const p of paths) revalidatePath(p);
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createPlan = async (propertyId: string, body: { code: string; name: string; mealPlan: string; refundable: boolean; description?: string }) => run(() => send(`/properties/${propertyId}/rate-plans`, 'POST', body));
export const updatePlan = async (id: string, body: Record<string, unknown>) => run(() => send(`/rate-plans/${id}`, 'PATCH', body));
export const addPrice = async (id: string, body: { roomTypeId: string; fromDate: string; toDate: string; price: string }) => run(() => send(`/rate-plans/${id}/prices`, 'POST', body));
export const deletePrice = async (priceId: string) => run(() => send(`/rate-plan-prices/${priceId}`, 'DELETE'));
export const setPackages = async (id: string, packages: { department: string; name: string; adultAmount: string; childAmount?: string; perStay?: boolean; deliveryPropertyId?: string | null; entitlementQty?: number }[]) => run(() => send(`/rate-plans/${id}/packages`, 'PUT', { packages }));
export const setExchangeRate = async (body: { currency: string; date: string; rate: string }) => run(() => send('/exchange-rates', 'PUT', body));
export const createService = async (propertyId: string, body: { code: string; name: string; price: string; department: string; forHousekeeping: boolean }) => run(() => send(`/properties/${propertyId}/special-services`, 'POST', body));
export const updateService = async (id: string, body: Record<string, unknown>) => run(() => send(`/special-services/${id}`, 'PATCH', body));
export const quote = async (propertyId: string, q: { ratePlanId: string; roomTypeId: string; checkIn: string; checkOut: string; promo?: string }) =>
  run(() => api<RateQuote>(`/properties/${propertyId}/rate-quote?${new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v))).toString()}`), []);
export const createPromotion = async (propertyId: string, body: Record<string, unknown>) => run(() => send(`/properties/${propertyId}/promotions`, 'POST', body));
export const updatePromotion = async (id: string, body: Record<string, unknown>) => run(() => send(`/promotions/${id}`, 'PATCH', body));
export type RestrictionWarning = { code: string; date: string; message: string };
export const restrictionCheck = async (propertyId: string, q: { roomTypeId: string; checkIn: string; checkOut: string }) =>
  run(() => api<{ warnings: RestrictionWarning[] }>(`/properties/${propertyId}/restriction-check?${new URLSearchParams(q).toString()}`), []);
export const setRestrictions = async (
  propertyId: string,
  body: { roomTypeIds: string[]; from: string; to: string; weekdays?: number[]; minStay?: number | null; maxStay?: number | null; cta?: boolean; ctd?: boolean; closed?: boolean; clear?: boolean },
) => run(() => send<{ changed: number; days: number }>(`/properties/${propertyId}/restrictions`, 'PUT', body), ['/revenue']);
export const setDailyPrice = async (ratePlanId: string, body: { roomTypeId: string; from: string; to: string; price: string }) =>
  run(() => send(`/rate-plans/${ratePlanId}/daily-prices`, 'PUT', body), ['/revenue', '/rates']);
