'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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
export const startAudit = async (pid: string, templateId: string, note?: string) => call<{ id: string }>(`/properties/${pid}/qa/audits`, 'POST', { templateId, ...(note ? { note } : {}) });
export const saveScores = async (id: string, items: { id: string; score?: number | null; notApplicable?: boolean; note?: string; photoId?: string | null }[]) => call(`/qa/audits/${id}/scores`, 'PUT', { items });
export const submitAudit = async (id: string) => call<{ score: number; capasCreated: number }>(`/qa/audits/${id}/submit`, 'POST');
export const discardAudit = async (id: string) => call(`/qa/audits/${id}/discard`, 'POST');
export const resolveCapa = async (id: string, body: { rootCause: string; correctiveAction: string; preventiveAction: string; evidencePhotoId: string }) => call(`/qa/capas/${id}/resolve`, 'POST', body);
export const verifyCapa = async (id: string) => call(`/qa/capas/${id}/verify`, 'POST');
export const reopenCapa = async (id: string, note: string) => call(`/qa/capas/${id}/reopen`, 'POST', { note });
