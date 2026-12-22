'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { monthOf, tag, vnd, withNotice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/assets', 'layout');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createAsset = async (body: Record<string, unknown>) => withNotice(run(() => send<{ code: string; voucherNo: string | null }>('/assets', 'POST', body)), (d) => `Đã ghi tăng tài sản${tag(d, body)}${d?.voucherNo ? `, chứng từ ${d.voucherNo}` : ''}`);
export const updateAsset = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/assets/${id}`, 'PATCH', body)), (d) => `Đã cập nhật tài sản${tag(d, body)}`);
export const disposeAsset = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send<{ voucherNo: string | null }>(`/assets/${id}/dispose`, 'POST', body)), (d) => `Đã ghi giảm, thanh lý tài sản${d?.voucherNo ? `, chứng từ ${d.voucherNo}` : ''}`);
export const transferAsset = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send<{ voucherNo: string | null }>(`/assets/${id}/transfer`, 'POST', body)), (d) => `Đã điều chuyển tài sản sang cơ sở khác${d?.voucherNo ? `, chứng từ ${d.voucherNo}` : ''}`);
export const runDepreciation = async (period: string, propertyId?: string) => withNotice(run(() => send<{ runs: { propertyId: string; voucherNo: string | null; total: string; assets: number; skipped: { code: string; skip?: string }[] }[] }>('/assets/depreciation', 'POST', { period, ...(propertyId ? { propertyId } : {}) })), (d) => `Đã trích khấu hao kỳ ${monthOf(period)}: ${(d?.runs ?? []).reduce((a, r) => a + r.assets, 0)} tài sản, ${vnd((d?.runs ?? []).reduce((a, r) => a + BigInt(r.total), 0n))}`);
export const reverseRun = async (id: string, date: string, reason: string) => withNotice(run(() => send<{ reversal: string }>(`/assets/depreciation/runs/${id}/reverse`, 'POST', { date, reason })), (d) => [`Đã đảo bút toán khấu hao, chứng từ ${d?.reversal ?? ''}`, `Lý do: ${reason}`]);
export const createTemplate = async (body: Record<string, unknown>) => withNotice(run(() => send<{ code: string }>('/journal-templates', 'POST', body)), (d) => `Đã tạo mẫu bút toán${tag(d, body)}`);
export const updateTemplate = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/journal-templates/${id}`, 'PATCH', body)), (d) => `Đã cập nhật mẫu bút toán${tag(d, body)}`);
export const postTemplate = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send<{ voucherNo: string }>(`/journal-templates/${id}/post`, 'POST', body)), (d) => `Đã ghi sổ theo mẫu, chứng từ ${d?.voucherNo ?? ''}`);
export const createRule = async (body: Record<string, unknown>) => withNotice(run(() => send<{ code: string }>('/allocation-rules', 'POST', body)), (d) => `Đã tạo quy tắc phân bổ chi phí${tag(d, body)}`);
export const updateRule = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/allocation-rules/${id}`, 'PATCH', body)), (d) => `Đã cập nhật quy tắc phân bổ chi phí${tag(d, body)}`);
export const runRule = async (id: string, period: string) => withNotice(run(() => send<{ voucherNo: string }>(`/allocation-rules/${id}/run`, 'POST', { period })), (d) => `Đã ghi phân bổ chi phí kỳ ${monthOf(period)}, chứng từ ${d?.voucherNo ?? ''}`);
