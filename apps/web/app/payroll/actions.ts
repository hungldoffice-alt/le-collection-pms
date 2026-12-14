'use server';
import { revalidatePath } from 'next/cache';
import type { PayrollConfig } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/payroll');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const computePayroll = async (pid: string, month: string) => run(() => send<{ lineCount: number; skipped: { code: string; fullName: string; reason: string }[] }>(`/properties/${pid}/payroll`, 'POST', { month }));
export const setPayrollLine = async (id: string, bonus: string, note: string, advance?: string, adjustment?: string) => run(() => send(`/payroll-lines/${id}`, 'PATCH', { bonus, note, ...(advance !== undefined ? { advance } : {}), ...(adjustment !== undefined ? { adjustment } : {}) }));
export const approvePayroll = async (id: string) => run(() => send<{ voucherNo: string | null }>(`/payroll/${id}/approve`, 'POST'));
export const payPayroll = async (id: string, method: 'BANK' | 'CASH', date: string) => run(() => send<{ payVoucherNo: string | null }>(`/payroll/${id}/pay`, 'POST', { method, date }));
export const cancelPayroll = async (id: string, reason: string) => run(() => send<{ reversalVoucherNo: string | null }>(`/payroll/${id}/cancel`, 'POST', { reason }));
export const saveSettings = async (config: Partial<PayrollConfig>) => run(() => send('/payroll-settings', 'PUT', { config }));
