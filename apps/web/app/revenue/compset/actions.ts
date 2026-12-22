'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string };
const call = async (path: string, method: string, body?: unknown): Promise<R> => {
  try {
    await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    revalidatePath('/revenue/compset');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const addCompset = async (pid: string, name: string, reference: string) => withNotice(call(`/properties/${pid}/compset`, 'POST', { name, reference: reference || undefined }), () => `Đã thêm đối thủ "${name}" vào nhóm so giá`);
export const toggleCompset = async (pid: string, id: string, isActive: boolean) => withNotice(call(`/properties/${pid}/compset/${id}`, 'PATCH', { isActive }), () => `Đã ${isActive ? 'theo dõi lại' : 'ngừng theo dõi'} đối thủ`);
export const saveCompsetRates = async (pid: string, rates: { compsetId: string; stayDate: string; rate: string }[], source: 'MANUAL' | 'CSV') => withNotice(call(`/properties/${pid}/compset/rates`, 'PUT', { rates, source }), () => `Đã lưu ${rates.length} giá của đối thủ${source === 'CSV' ? ' từ file CSV' : ''}`);
