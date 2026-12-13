'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; message?: string };
const run = async (path: string, body: unknown, ok?: (x: unknown) => string): Promise<R> => {
  try {
    const x = await api<unknown>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
    revalidatePath('/sales/econtracts');
    return { message: ok ? ok(x) : undefined };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const createEContract = async (pid: string, body: unknown) => run(`/properties/${pid}/econtracts`, body, (x) => `Đã lập ${(x as { contractNo: string }).contractNo}`);
export const sendEContract = async (id: string) => run(`/econtracts/${id}/send`, {}, () => 'Đã chuyển sang chờ đối tác ký');
export const voidEContract = async (id: string, reason: string) => run(`/econtracts/${id}/void`, { reason }, () => 'Đã huỷ');
export const runEContractScan = async () => run('/econtracts/run-scan', {}, (x) => { const r = x as { expired: number; applied: number }; return `Hết hạn ${r.expired}, áp hạn mức ${r.applied}`; });
