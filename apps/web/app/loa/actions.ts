'use server';
import { API_URL } from '@/lib/api';

/**
 * Máy loa gọi API công khai của loa từ máy chủ Next (không cần CORS, không có token nhân viên).
 * Khoá máy chỉ nằm trên máy loa (localStorage) và đi kèm từng lần gọi.
 */
type Out<T> = { data?: T; error?: string; status?: number };
const KEY_RE = /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{32,64}$/;

async function call<T>(path: string, init: { method?: string; key?: string; body?: unknown } = {}): Promise<Out<T>> {
  if (init.key !== undefined && !KEY_RE.test(init.key)) return { error: 'Khoá máy loa không hợp lệ', status: 401 };
  try {
    const r = await fetch(API_URL + path, {
      method: init.method ?? 'GET',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(init.key ? { 'X-Speaker-Key': init.key } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { error: Array.isArray(j?.message) ? j.message.join('; ') : (j?.message ?? `Lỗi ${r.status}`), status: r.status };
    return { data: j as T };
  } catch {
    return { error: 'Mất kết nối tới máy chủ PMS', status: 0 };
  }
}

export type SpeakerConfig = { id: string; name: string; propertyId: string; propertyName: string; area: 'STAFF' | 'GUEST'; departments: string[]; departmentLabels: string[] };
export type Announce = { id: string; propertyId: string; department: string; departmentLabel: string; text: string; urgent: boolean; repeatCount: number; kind: string; autoType: string | null; sentAt: string; test?: boolean };

export async function requestPairCode(userAgent: string) {
  return call<{ requestId: string; code: string; secret: string; expiresAt: string }>('/speakers/pair-requests', { method: 'POST', body: { userAgent: userAgent.slice(0, 300) } });
}

export async function pairStatus(requestId: string, secret: string) {
  if (!/^[0-9a-f-]{36}$/.test(requestId)) return { error: 'Mã ghép không hợp lệ', status: 400 };
  return call<{ status: 'PENDING' | 'PAIRED' | 'EXPIRED' | 'REVOKED'; speakerId?: string; expiresAt?: string }>(`/speakers/pair-requests/${requestId}/status`, { method: 'POST', body: { secret } });
}

export async function speakerMe(key: string) {
  return call<SpeakerConfig>('/speakers/me', { key });
}

export async function speakerHeartbeat(key: string, body: { voiceName?: string; voiceOk?: boolean; userAgent?: string }) {
  return call<{ ok: boolean; serverTime: string }>('/speakers/me/heartbeat', { method: 'POST', key, body });
}

export async function speakerPending(key: string) {
  return call<Announce[]>('/speakers/me/pending', { key });
}

export async function speakerAck(key: string, announcementId: string, played: boolean) {
  if (!/^[0-9a-f-]{36}$/.test(announcementId)) return { data: { ok: true } };
  return call<{ ok: boolean }>('/speakers/me/ack', { method: 'POST', key, body: { announcementId, played } });
}
