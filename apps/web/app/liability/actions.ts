'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

const msg = (e: unknown) => {
  if (e instanceof ApiError) return Array.isArray(e.message) ? e.message.join(', ') : e.message;
  throw e;
};
async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/liability');
    return { data };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Phase 133: hồ sơ sự cố khách: nháp → nộp (niêm phong) → phụ lục */
export async function createIncident(propertyId: string) {
  return run(() => api<{ id: string }>(`/properties/${propertyId}/liability-incidents`, { method: 'POST', body: JSON.stringify({ occurredAt: new Date().toISOString() }) }));
}
export async function saveIncident(id: string, body: Record<string, unknown>) {
  return run(() => api<{ submitErrors: string[] }>(`/liability-incidents/${id}`, { method: 'PATCH', body: JSON.stringify(body) }));
}
export async function submitIncident(id: string) {
  return run(() => api(`/liability-incidents/${id}/submit`, { method: 'POST', body: '{}' }));
}
export async function detachFile(id: string, mediaId: string) {
  return run(() => api(`/liability-incidents/${id}/files/${mediaId}/detach`, { method: 'POST', body: '{}' }));
}
export async function addAddendum(id: string, kind: string, body: string) {
  return run(() => api(`/liability-incidents/${id}/addenda`, { method: 'POST', body: JSON.stringify({ kind, body }) }));
}
export type VerifyResult = { ok: boolean; sealOk: boolean; sealHash: string; files: { mediaId: string; where: string; ok: boolean; reason?: string }[]; checkedAt: string };
export async function verifyIncident(id: string) {
  try {
    return { data: await api<VerifyResult>(`/liability-incidents/${id}/verify`) };
  } catch (e) {
    return { error: msg(e) };
  }
}
