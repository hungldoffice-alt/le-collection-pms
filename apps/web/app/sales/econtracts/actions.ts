'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { after, withNotice } from '@/lib/notice';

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
export const createEContract = async (pid: string, body: unknown) => withNotice(run(`/properties/${pid}/econtracts`, body, (x) => `Đã lập ${(x as { contractNo: string }).contractNo}`), (_, r) => `Đã lập hợp đồng điện tử${after(r.message, 'Đã lập')}`);
export const sendEContract = async (id: string) => withNotice(run(`/econtracts/${id}/send`, {}, () => 'Đã chuyển sang chờ đối tác ký'), () => 'Đã chuyển hợp đồng điện tử sang chờ đối tác ký');
export const voidEContract = async (id: string, reason: string) => withNotice(run(`/econtracts/${id}/void`, { reason }, () => 'Đã huỷ'), () => ['Đã huỷ hợp đồng điện tử', `Lý do: ${reason}`]);
export const runEContractScan = async () => withNotice(run('/econtracts/run-scan', {}, (x) => { const r = x as { expired: number; applied: number }; return `Hết hạn ${r.expired}, áp hạn mức ${r.applied}`; }), (_, r) => `Đã quét hợp đồng điện tử${after(r.message)}`);
