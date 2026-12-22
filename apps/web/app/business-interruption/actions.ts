'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

type R = { error?: string };
const call = async (path: string, body: unknown): Promise<R> => {
  try {
    await api(path, { method: 'POST', body: JSON.stringify(body) });
    revalidatePath('/business-interruption');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
/** Phase 120: ghi / xác minh / gắn sự kiện / huỷ bản tin gián đoạn */
export const recordAdvisory = async (pid: string, body: Record<string, unknown>) => withNotice(call(`/properties/${pid}/disruptions`, body), () => `Đã ghi bản tin gián đoạn${tag(body)}, chờ quản lý xác minh`);
export const verifyAdvisory = async (id: string) => withNotice(call(`/disruptions/${id}/verify`, {}), () => 'Đã xác minh bản tin gián đoạn');
export const linkAdvisory = async (id: string, forceMajeureEventId: string | null) => withNotice(call(`/disruptions/${id}/link`, { forceMajeureEventId }), () => `Đã ${forceMajeureEventId ? 'gắn bản tin với' : 'bỏ gắn bản tin khỏi'} sự kiện bất khả kháng`);
export const voidAdvisory = async (id: string, reason: string) => withNotice(call(`/disruptions/${id}/void`, { reason }), () => ['Đã huỷ bản tin gián đoạn', `Lý do: ${reason}`]);
