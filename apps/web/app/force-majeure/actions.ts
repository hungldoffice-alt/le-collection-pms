'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, tag, vnd, withNotice } from '@/lib/notice';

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

export const declareEvent = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/force-majeure`, body)), (d) => `Đã khai sự kiện bất khả kháng${tag(d, body)}`);
export const endEvent = async (pid: string, id: string) => withNotice(run(() => send(`/properties/${pid}/force-majeure/${id}/end`, {})), (d) => `Đã kết thúc sự kiện bất khả kháng${tag(d)}`);
export const fmCancel = async (pid: string, eventId: string, code: string, kind: 'CANCEL' | 'NO_SHOW', feeAmount: string, reason: string) =>
  withNotice(run(async () => {
    const id = await resId(pid, code);
    return send(`/reservations/${id}/${kind === 'CANCEL' ? 'cancel' : 'no-show'}`, { reason, feeAmount: feeAmount || '0', forceMajeureEventId: eventId });
  }), () => `Đã ${kind === 'CANCEL' ? 'huỷ' : 'đánh dấu không đến'} đặt phòng ${code} do bất khả kháng, phí ${vnd(feeAmount || '0')}`);
export const fmDefer = async (pid: string, eventId: string, code: string, reason: string) => withNotice(run(async () => send(`/properties/${pid}/force-majeure/${eventId}/defer-deposit`, { reservationId: await resId(pid, code), reason })), () => [`Đã bảo lưu tiền cọc của đặt phòng ${code}`, `Lý do: ${reason}`]);
export const fmExtend = async (pid: string, eventId: string, code: string, checkOut: string, rate: string, reason: string) =>
  withNotice(run(async () => send(`/properties/${pid}/force-majeure/${eventId}/extend`, { reservationId: await resId(pid, code), checkOut, rate, reason })), () => [`Đã gia hạn đặt phòng ${code} tới ${dayOf(checkOut)}, giá ${vnd(rate)}/đêm`, `Lý do: ${reason}`]);
