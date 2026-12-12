'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/force-majeure');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });

/** Tìm đặt phòng theo mã (đúng mã) ở cơ sở */
async function resId(pid: string, code: string) {
  const r = await api<{ rows: { id: string; code: string }[] }>(`/properties/${pid}/reservations?q=${encodeURIComponent(code.trim())}`);
  const hit = r.rows.find((x) => x.code.toUpperCase() === code.trim().toUpperCase());
  if (!hit) throw new ApiError(404, `Không thấy đặt phòng mã ${code}`);
  return hit.id;
}

export const declareEvent = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/force-majeure`, body));
export const endEvent = async (pid: string, id: string) => run(() => send(`/properties/${pid}/force-majeure/${id}/end`, {}));
export const fmCancel = async (pid: string, eventId: string, code: string, kind: 'CANCEL' | 'NO_SHOW', feeAmount: string, reason: string) =>
  run(async () => {
    const id = await resId(pid, code);
    return send(`/reservations/${id}/${kind === 'CANCEL' ? 'cancel' : 'no-show'}`, { reason, feeAmount: feeAmount || '0', forceMajeureEventId: eventId });
  });
export const fmDefer = async (pid: string, eventId: string, code: string, reason: string) => run(async () => send(`/properties/${pid}/force-majeure/${eventId}/defer-deposit`, { reservationId: await resId(pid, code), reason }));
export const fmExtend = async (pid: string, eventId: string, code: string, checkOut: string, rate: string, reason: string) =>
  run(async () => send(`/properties/${pid}/force-majeure/${eventId}/extend`, { reservationId: await resId(pid, code), checkOut, rate, reason }));
