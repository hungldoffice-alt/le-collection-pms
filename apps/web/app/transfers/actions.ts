'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, TRANSFER_VI, withNotice } from '@/lib/notice';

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
export const createTransfer = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/transfers`, 'POST', body)), () => `Đã tạo chuyến đưa đón${tag(body)}`);
export const assignTransfer = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/transfers/${id}/assign`, 'POST', body)), () => 'Đã phân xe, tài xế cho chuyến đưa đón');
export const setTransferStatus = async (id: string, status: string, reason?: string, odometer?: { odometerStart: number; odometerEnd: number }) => withNotice(run(() => send(`/transfers/${id}/status`, 'POST', { status, ...(reason ? { reason } : {}), ...(odometer ?? {}) })), () => `Đã chuyển chuyến đưa đón sang "${TRANSFER_VI[status] ?? status}"`);
export const addVehicle = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/vehicles`, 'POST', body)), () => `Đã thêm xe${tag(body)}`);
