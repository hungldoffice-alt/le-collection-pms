'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/transfers', 'layout');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });

/** Phase 114: tuyến chuẩn, chuyến xe, đổ nhiên liệu, định mức xe */
export const saveRoute = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/fleet/routes`, 'PUT', body));
export const addTrip = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/fleet/trips`, 'POST', body));
export const voidTrip = async (id: string, reason: string) => run(() => send(`/fleet/trips/${id}/void`, 'POST', { reason }));
export const addFuel = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/fleet/fuel`, 'POST', body));
export const voidFuel = async (id: string, reason: string) => run(() => send(`/fleet/fuel/${id}/void`, 'POST', { reason }));
export const updateVehicle = async (id: string, body: Record<string, unknown>) => run(() => send(`/vehicles/${id}`, 'PUT', body));
