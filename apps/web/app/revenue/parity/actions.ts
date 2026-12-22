'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string };
const call = async (path: string, method: string, body?: unknown): Promise<R> => {
  try {
    await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    revalidatePath('/revenue/parity');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const saveOtaRates = async (pid: string, rates: { roomTypeId: string; stayDate: string; channel: string; rate: string }[], source: 'MANUAL' | 'CSV') => withNotice(call(`/properties/${pid}/parity/rates`, 'PUT', { rates, source }), () => `Đã lưu ${rates.length} giá trên kênh OTA${source === 'CSV' ? ' từ file CSV' : ''}, đã quét lại cảnh báo lệch giá`);
export const ackParity = async (pid: string, id: string, note: string) => withNotice(call(`/properties/${pid}/parity/alerts/${id}/ack`, 'POST', { note }), () => ['Đã ghi nhận cảnh báo lệch giá', `Ghi chú: ${note}`]);
export const scanParity = async (pid: string) => withNotice(call(`/properties/${pid}/parity/scan`, 'POST', {}), () => 'Đã quét lại cảnh báo lệch giá giữa các kênh');
