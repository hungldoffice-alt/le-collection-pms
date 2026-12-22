'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, tag, withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/hse');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body?: unknown) => api(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
const p = (pid: string) => `/properties/${pid}/hse`;

export const createCert = async (body: { employeeId: string; kind: string; issuedOn: string; expiresOn?: string; issuer?: string; certificateNo?: string; result?: string; restriction?: string }) => withNotice(run(() => post('/hse/certificates', body)), () => `Đã thêm giấy chứng nhận an toàn, sức khoẻ${body.expiresOn ? `, hết hạn ${dayOf(body.expiresOn)}` : ''}`);
export const revokeCert = async (id: string, reason: string) => withNotice(run(() => post(`/hse/certificates/${id}/revoke`, { reason })), () => ['Đã huỷ giấy chứng nhận', `Lý do: ${reason}`]);
export const saveCoverageRule = async (pid: string, body: { role: string; minPerShift: number; windowStart: string | null; windowEnd: string | null; isActive: boolean }) => withNotice(run(() => post(`${p(pid)}/coverage-rules`, body)), () => `Đã lưu quy định trực: tối thiểu ${body.minPerShift} người mỗi ca`);
export const recordDrill = async (pid: string, body: { kind: string; heldOn: string; durationMin: number; participantIds: string[]; scenario: string; findings?: string; authorityPresent: boolean }) => withNotice(run(() => post(`${p(pid)}/drills`, body)), () => `Đã ghi buổi diễn tập ngày ${dayOf(body.heldOn)}, ${body.participantIds.length} người tham gia`);
export const createSds = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => post(`${p(pid)}/sds`, body)), (d) => `Đã thêm phiếu an toàn hoá chất${tag(d, body)}`);
export const withdrawSds = async (id: string, reason: string) => withNotice(run(() => post(`/hse/sds/${id}/withdraw`, { reason })), (d) => [`Đã rút phiếu an toàn hoá chất${tag(d)}`, `Lý do: ${reason}`]);
export const issuePpe = async (pid: string, body: { employeeId: string; issuedOn: string; items: { ppeType: string; qty: number; size?: string }[]; signed: boolean; note?: string }) => withNotice(run(() => post(`${p(pid)}/ppe`, body)), () => `Đã cấp ${body.items.reduce((a, i) => a + i.qty, 0)} đồ bảo hộ ngày ${dayOf(body.issuedOn)}${body.signed ? ', đã ký nhận' : ', chưa ký nhận'}`);
export const reportIncident = async (body: Record<string, unknown>) => withNotice(run(() => post('/hse/incidents', body)), (d) => `Đã báo tai nạn, sự cố lao động${tag(d)}`);
export const investigateIncident = async (id: string, body: Record<string, unknown>) => withNotice(run(() => post(`/hse/incidents/${id}/investigate`, body)), (d) => `Đã lưu kết quả điều tra sự cố${tag(d)}`);
export const addIncidentAction = async (id: string, body: { kind: string; description: string; owner: string; dueDate: string }) => withNotice(run(() => post(`/hse/incidents/${id}/actions`, body)), () => [`Đã giao việc khắc phục cho ${body.owner}, hạn ${dayOf(body.dueDate)}`, body.description]);
export const doneIncidentAction = async (id: string, note: string) => withNotice(run(() => post(`/hse/incident-actions/${id}/done`, { note })), () => ['Đã làm xong việc khắc phục', `Ghi chú: ${note}`]);
export const verifyIncidentAction = async (id: string) => withNotice(run(() => post(`/hse/incident-actions/${id}/verify`)), () => 'Đã xác nhận việc khắc phục đạt');
export const tickIncidentDuty = async (id: string, item: string, note?: string) => withNotice(run(() => post(`/hse/incidents/${id}/duties`, { item, note })), () => 'Đã đánh dấu xong một việc phải làm sau sự cố');
export const closeIncident = async (id: string, closeNote: string, noActionReason?: string) => withNotice(run(() => post(`/hse/incidents/${id}/close`, { closeNote, noActionReason })), (d) => [`Đã đóng sự cố${tag(d)}`, `Kết luận: ${closeNote}`]);
