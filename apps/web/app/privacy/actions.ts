'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/privacy');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export const anonymize = async (id: string, reason: string) => run(() => api(`/privacy/guests/${id}/anonymize`, { method: 'POST', body: JSON.stringify({ reason }) }));
export const setConsent = async (id: string, consent: boolean) => run(() => api(`/privacy/guests/${id}/consent`, { method: 'PUT', body: JSON.stringify({ consent }) }));
export const retention = async (months: number, dryRun: boolean) => run(() => api<{ cutoff: string; candidates: number; anonymized: number }>('/privacy/retention', { method: 'POST', body: JSON.stringify({ months, dryRun }) }));
export const createPrivacyRequest = async (guestId: string, kind: string, channel: string, note: string) => run(() => api('/privacy/requests', { method: 'POST', body: JSON.stringify({ guestId, kind, channel, note: note || undefined }) }));
export const completePrivacyRequest = async (id: string, resultNote: string) => run(() => api(`/privacy/requests/${id}/complete`, { method: 'POST', body: JSON.stringify({ resultNote }) }));
export const rejectPrivacyRequest = async (id: string, resultNote: string) => run(() => api(`/privacy/requests/${id}/reject`, { method: 'POST', body: JSON.stringify({ resultNote }) }));
