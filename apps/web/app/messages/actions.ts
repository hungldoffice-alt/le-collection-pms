'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/messages');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
}

export async function retryMessage(id: string) {
  return run(() => api<{ status: string; error: string | null }>(`/guest-messages/${id}/retry`, { method: 'POST' }));
}

export async function runNow(propertyId: string) {
  return run(() => api<{ planned: { queued: number; skipped: number }; sent: number; failed: number; busy?: boolean }>(`/properties/${propertyId}/messaging/run`, { method: 'POST' }));
}

export async function handleSurvey(id: string, note: string) {
  return run(() => api(`/surveys/${id}/handle`, { method: 'POST', body: JSON.stringify({ note }) }));
}

export async function saveTemplate(id: string, patch: { providerTemplate?: string; subject?: string; body?: string; isActive?: boolean }) {
  return run(() => api(`/message-templates/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }));
}

/** Phase 30: liên kết đánh giá công khai mời khách hài lòng */
export async function saveReviewLinks(propertyId: string, links: Record<string, string>) {
  const body = Object.fromEntries(Object.entries(links).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]));
  return run(() => api(`/properties/${propertyId}/review-links`, { method: 'PUT', body: JSON.stringify(body) }));
}
