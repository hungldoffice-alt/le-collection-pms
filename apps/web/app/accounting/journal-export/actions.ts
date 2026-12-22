'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    await fn();
    revalidatePath('/accounting/journal-export');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const saveMapping = async (body: { target: string; accountCode: string; usaliDept: string; exportCode: string; note?: string }) => withNotice(run(() => api('/accounting/coa-mappings', { method: 'PUT', body: JSON.stringify(body) })), () => `Đã lưu mã xuất tài khoản ${body.accountCode} sang ${body.exportCode}`);
export const deleteMapping = async (id: string) => withNotice(run(() => api(`/accounting/coa-mappings/${id}`, { method: 'DELETE' })), () => 'Đã xoá một dòng đổi mã tài khoản');
