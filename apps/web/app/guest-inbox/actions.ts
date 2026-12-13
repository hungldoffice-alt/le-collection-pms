'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import type { AiModeState, Avail } from './types';

type R<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>, revalidate = true): Promise<R<T>> {
  try {
    const data = await fn();
    if (revalidate) revalidatePath('/guest-inbox');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
const c = (id: string) => `/guest-conversations/${id}`;

export const replyConvo = async (id: string, text: string) => run(() => send(`${c(id)}/reply`, { text }));
export const noteConvo = async (id: string, text: string) => run(() => send(`${c(id)}/note`, { text }));
export const setConvoStatus = async (id: string, status: string) => run(() => send(`${c(id)}/status`, { status }));
export const assignConvo = async (id: string, body: { propertyId?: string | null; toMe?: boolean }) => run(() => send(`${c(id)}/assign`, body));
export const linkConvo = async (id: string, guestId: string) => run(() => send(`${c(id)}/link`, { guestId }));
export const unlinkConvo = async (id: string) => run(() => send(`${c(id)}/unlink`));
export const optOutConvo = async (id: string) => run(() => send(`${c(id)}/opt-out`));
export const convoAvailability = async (id: string, q: { propertyId: string; checkIn: string; checkOut: string }) =>
  run(() => api<Avail[]>(`${c(id)}/availability?${new URLSearchParams(q)}`), false);
export const createHold = async (body: Record<string, unknown>) =>
  run(() => send<{ id: string; reservationCode: string; payUrl: string; expiresAt: string; deposit: string; sent: boolean | null; sendError: string | null }>('/soft-holds', body));
export const releaseHold = async (id: string, reason: string) => run(() => send(`/soft-holds/${id}/release`, { reason }));
export const setAiMode = async (id: string, mode: 'AI' | 'HUMAN') => run(() => send<AiModeState>(`${c(id)}/ai-mode`, { mode }));
