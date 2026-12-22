'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
const call = async (path: string, method: string, body?: unknown): Promise<R> => {
  try {
    const data = await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    revalidatePath('/revenue/channels');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
/** Phase 117: hoa hồng kênh, quy tắc đóng kênh theo công suất, đánh dấu đã đóng / mở lại trên kênh */
export const setCommission = async (pid: string, name: string, commissionBp: number | null) => withNotice(call(`/properties/${pid}/channels/commission`, 'PUT', { name, commissionBp }), () => `Đã lưu hoa hồng kênh ${name}: ${commissionBp == null ? 'để trống' : `${commissionBp / 100}%`}`);
export const createRule = async (pid: string, body: { occupancyPct: number; minCommissionBp: number; action: 'CLOSE' | 'MIN_STAY'; minStay?: number; horizonDays?: number; note?: string }) => withNotice(call(`/properties/${pid}/channel-throttle/rules`, 'POST', body), () => [`Đã thêm quy tắc: công suất từ ${body.occupancyPct}% thì ${body.action === 'CLOSE' ? 'đóng kênh' : `đặt ở tối thiểu ${body.minStay ?? ''} đêm`}`, `Áp cho kênh có hoa hồng từ ${body.minCommissionBp / 100}%. Đã quét lại lịch đóng kênh.`]);
export const deactivateRule = async (pid: string, id: string) => withNotice(call(`/properties/${pid}/channel-throttle/rules/${id}/deactivate`, 'POST', {}), () => 'Đã ngừng quy tắc đóng kênh');
export const scanChannels = async (pid: string) => withNotice(call(`/properties/${pid}/channel-throttle/scan`, 'POST', {}), () => 'Đã quét lại lịch đóng, mở kênh theo công suất');
export const markApplied = async (pid: string, ids: string[], kind: 'CLOSE' | 'LIFT') => withNotice(call(`/properties/${pid}/channel-throttle/applied`, 'POST', { ids, kind }), () => `Đã đánh dấu ${ids.length} dòng ${kind === 'CLOSE' ? 'đã đóng' : 'đã mở lại'} trên kênh`);
