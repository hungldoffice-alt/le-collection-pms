'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R<T = unknown> = { error?: string; data?: T };
const call = async <T,>(path: string, method: string, body?: unknown): Promise<R<T>> => {
  try {
    const data = await api<T>(path, { method, body: JSON.stringify(body ?? {}) });
    revalidatePath('/qa', 'layout');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
/** Phase 119: lượt kiểm định chất lượng và phiếu khắc phục (CAPA) */
export const startAudit = async (pid: string, templateId: string, note?: string) => withNotice(call<{ id: string }>(`/properties/${pid}/qa/audits`, 'POST', { templateId, ...(note ? { note } : {}) }), () => 'Đã mở lượt kiểm định chất lượng mới');
export const saveScores = async (id: string, items: { id: string; score?: number | null; notApplicable?: boolean; note?: string; photoId?: string | null }[]) => withNotice(call(`/qa/audits/${id}/scores`, 'PUT', { items }), () => `Đã lưu nháp điểm kiểm định của ${items.length} mục`);
export const submitAudit = async (id: string) => withNotice(call<{ score: number; capasCreated: number }>(`/qa/audits/${id}/submit`, 'POST'), (d) => `Đã nộp lượt kiểm định: ${d?.score ?? 0} điểm, ${d?.capasCreated ?? 0} phiếu khắc phục`);
export const discardAudit = async (id: string) => withNotice(call(`/qa/audits/${id}/discard`, 'POST'), () => 'Đã bỏ lượt kiểm định nháp');
export const resolveCapa = async (id: string, body: { rootCause: string; correctiveAction: string; preventiveAction: string; evidencePhotoId: string }) => withNotice(call(`/qa/capas/${id}/resolve`, 'POST', body), () => 'Đã nộp kết quả khắc phục, chờ kiểm tra lại');
export const verifyCapa = async (id: string) => withNotice(call(`/qa/capas/${id}/verify`, 'POST'), () => 'Đã xác nhận phiếu khắc phục đạt');
export const reopenCapa = async (id: string, note: string) => withNotice(call(`/qa/capas/${id}/reopen`, 'POST', { note }), () => ['Đã mở lại phiếu khắc phục', `Lý do: ${note}`]);
