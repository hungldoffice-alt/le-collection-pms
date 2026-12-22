'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, timeOf, withNotice } from '@/lib/notice';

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
  withNotice(run(() => send<{ id: string; status: string; targets: number }>(`/properties/${pid}/announcements`, body)), (d) => [`${body.scheduledAt ? `Đã hẹn phát thông báo lúc ${timeOf(body.scheduledAt)}` : `Đã phát thông báo ra ${d?.targets ?? 0} loa`}`, `"${body.text}"`]);
export const cancelAnnouncement = async (pid: string, id: string) => withNotice(run(() => send(`/properties/${pid}/announcements/${id}/cancel`, {})), () => 'Đã huỷ thông báo chưa phát');
export const setVoiceRule = async (pid: string, type: string, enabled: boolean) => withNotice(run(() => send(`/properties/${pid}/voice-rules`, { type, enabled }, 'PUT')), () => `Đã ${enabled ? 'bật' : 'tắt'} một loại thông báo tự động ra loa`);
export const pairSpeaker = async (pid: string, body: { code: string; name: string; area: string; departments: string[] }) => withNotice(run(() => send<{ id: string; name: string }>(`/properties/${pid}/speakers`, body)), () => `Đã ghép loa "${body.name}"`);
export const updateSpeaker = async (pid: string, id: string, body: { name?: string; area?: string; departments?: string[] }) => withNotice(run(() => send(`/properties/${pid}/speakers/${id}`, body, 'PATCH')), (d) => `Đã cập nhật loa${tag(d, body)}`);
export const revokeSpeaker = async (pid: string, id: string) => withNotice(run(() => send(`/properties/${pid}/speakers/${id}/revoke`, {})), (d) => `Đã ngắt loa${tag(d)}, loa phải ghép lại mới phát được`);
export const testSpeaker = async (pid: string, id: string) => withNotice(run(() => send<{ sent: boolean; online: boolean }>(`/properties/${pid}/speakers/${id}/test`, {})), (d) => d?.online ? 'Đã phát thử ra loa' : 'Loa đang mất kết nối, chưa phát thử được');
