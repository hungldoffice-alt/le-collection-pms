'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string };
const call = async (path: string, body: unknown, paths: string[]): Promise<R> => {
  try {
    await api(path, { method: 'POST', body: JSON.stringify(body) });
    for (const p of ['/no-show-risk', ...paths]) revalidatePath(p);
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
/** Phase 118: ghi kết quả gọi xác nhận lại; quét lại danh sách khách rủi ro cao cần gọi */
export const reconfirm = async (id: string, outcome: 'CONFIRMED' | 'NO_RESPONSE', note?: string) => withNotice(call(`/reservations/${id}/reconfirm`, { outcome, ...(note ? { note } : {}) }, [`/reservations/${id}`]), () => `Đã ghi kết quả gọi khách: ${outcome === 'CONFIRMED' ? 'khách xác nhận sẽ đến' : 'không liên lạc được'}`);
export const scanRisk = async (pid: string) => withNotice(call(`/properties/${pid}/arrivals/risk/scan`, {}, []), () => 'Đã quét lại khách sắp đến có rủi ro không đến');
