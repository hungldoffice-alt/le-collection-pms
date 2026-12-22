'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/capex');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });
const base = (pid: string) => `/properties/${pid}/capex`;

export const createProject = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(base(pid), 'POST', body)), (d) => `Đã tạo dự án cải tạo${tag(d, body)}`);
export const addMilestone = async (pid: string, id: string, body: Record<string, unknown>) => withNotice(run(() => send(`${base(pid)}/${id}/milestones`, 'POST', body)), () => `Đã thêm mốc${tag(body)} vào dự án`);
export const linkInvoice = async (pid: string, id: string, mid: string, purchaseInvoiceId: string) => withNotice(run(() => send(`${base(pid)}/${id}/milestones/${mid}/invoice`, 'POST', { purchaseInvoiceId })), () => 'Đã gắn hoá đơn đầu vào với mốc dự án');
export const certify = async (pid: string, id: string, mid: string, body: Record<string, unknown>) => withNotice(run(() => send(`${base(pid)}/${id}/milestones/${mid}/certify`, 'POST', body)), () => 'Đã nghiệm thu mốc dự án');
export const setRooms = async (pid: string, id: string, rooms: { roomId: string; impact: string }[]) => withNotice(run(() => send(`${base(pid)}/${id}/rooms`, 'PUT', { rooms })), () => `Đã lưu ${rooms.length} phòng bị ảnh hưởng bởi dự án`);
export const setStatus = async (pid: string, id: string, status: string, note?: string) => withNotice(run(() => send(`${base(pid)}/${id}/status`, 'POST', { status, note })), (d) => `Đã đổi trạng thái dự án${tag(d)}`);
export const addSnag = async (pid: string, id: string, body: Record<string, unknown>) => withNotice(run(() => send(`${base(pid)}/${id}/snags`, 'POST', body)), () => `Đã thêm lỗi cần nhà thầu sửa${tag(body)}`);
export const closeSnag = async (pid: string, id: string, sid: string, status: 'FIXED' | 'WAIVED', note: string) => withNotice(run(() => send(`${base(pid)}/${id}/snags/${sid}/close`, 'POST', { status, note })), () => [status === 'FIXED' ? 'Nhà thầu đã sửa xong lỗi' : 'Đã chấp nhận bỏ qua lỗi', `Ghi chú: ${note}`]);
export const releaseRetention = async (pid: string, id: string, note: string) => withNotice(run(() => send(`${base(pid)}/${id}/retention/release`, 'POST', { note })), () => ['Đã trả tiền giữ lại bảo hành cho nhà thầu', `Ghi chú: ${note}`]);
