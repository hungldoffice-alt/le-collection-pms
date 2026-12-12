'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<R<T>> {
  try {
    const data = await fn();
    revalidatePath('/announcements');
    revalidatePath('/announcements/speakers');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T,>(path: string, body: unknown, method = 'POST') => api<T>(path, { method, body: JSON.stringify(body) });

export const sendAnnouncement = async (pid: string, body: { department: string; text: string; toGuestArea?: boolean; urgent?: boolean; repeatCount?: number; scheduledAt?: string }) =>
  run(() => send<{ id: string; status: string; targets: number }>(`/properties/${pid}/announcements`, body));
export const cancelAnnouncement = async (pid: string, id: string) => run(() => send(`/properties/${pid}/announcements/${id}/cancel`, {}));
export const setVoiceRule = async (pid: string, type: string, enabled: boolean) => run(() => send(`/properties/${pid}/voice-rules`, { type, enabled }, 'PUT'));
export const pairSpeaker = async (pid: string, body: { code: string; name: string; area: string; departments: string[] }) => run(() => send<{ id: string; name: string }>(`/properties/${pid}/speakers`, body));
export const updateSpeaker = async (pid: string, id: string, body: { name?: string; area?: string; departments?: string[] }) => run(() => send(`/properties/${pid}/speakers/${id}`, body, 'PATCH'));
export const revokeSpeaker = async (pid: string, id: string) => run(() => send(`/properties/${pid}/speakers/${id}/revoke`, {}));
export const testSpeaker = async (pid: string, id: string) => run(() => send<{ sent: boolean; online: boolean }>(`/properties/${pid}/speakers/${id}/test`, {}));
