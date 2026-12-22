'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { EVENT_VI, span, tag, vnd, withNotice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/mice', 'layout');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createEvent = async (propertyId: string, body: Record<string, unknown>) => withNotice(run(() => send<{ id: string; code: string }>(`/properties/${propertyId}/events`, 'POST', body)), (d) => `Đã tạo sự kiện${tag(d, body)}`);
export const updateEvent = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/events/${id}`, 'PATCH', body)), (d) => `Đã cập nhật sự kiện${tag(d, body)}`);
export const setEventStatus = async (id: string, status: string, reason?: string) => withNotice(run(() => send(`/events/${id}/status`, 'POST', { status, reason })), (d) => `Đã chuyển sự kiện${tag(d)} sang "${EVENT_VI[status] ?? status}"`);
export const addSession = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/events/${id}/sessions`, 'POST', body)), (d) => `Đã thêm buổi${tag(d, body)} vào sự kiện`);
export const updateSession = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/event-sessions/${id}`, 'PUT', body)), (d) => `Đã cập nhật buổi${tag(d, body)} của sự kiện`);
export const cancelSession = async (id: string) => withNotice(run(() => send(`/event-sessions/${id}/cancel`, 'POST')), (d) => `Đã huỷ một buổi của sự kiện${tag(d)}`);
export const addItem = async (sessionId: string, body: Record<string, unknown>) => withNotice(run(() => send(`/event-sessions/${sessionId}/items`, 'POST', body)), (d) => `Đã thêm hạng mục${tag(d, body)} vào buổi`);
export const deleteItem = async (id: string) => withNotice(run(() => send(`/event-items/${id}`, 'DELETE')), () => 'Đã xoá hạng mục khỏi buổi');
export const setBlock = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/events/${id}/blocks`, 'PUT', body)), () => `Đã lưu số phòng giữ cho đoàn${span(body)}`);
export const bookFromBlock = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send<{ code: string; block: { overNights: string[] } }>(`/events/${id}/reservations`, 'POST', body)), (d) => `Đã tạo đặt phòng ${d?.code ?? ''} từ phòng giữ của đoàn${d?.block?.overNights?.length ? ` (vượt ${d.block.overNights.length} đêm)` : ''}`);
export const postCharges = async (id: string) => withNotice(run(() => send<{ lines: number; gross: string }>(`/events/${id}/post`, 'POST')), (d) => `${d?.lines ? `Đã ghi ${d.lines} dòng, ${vnd(d.gross)} vào folio tổng của sự kiện` : 'Chưa có buổi nào tới ngày để ghi phí'}`);
export const issueBeo = async (id: string) => withNotice(run(() => send<{ version: number }>(`/events/${id}/beo`, 'POST')), (d) => `Đã phát hành phiếu tổ chức sự kiện (BEO) bản ${d?.version ?? ''}`);
export const setEventBilling = async (id: string, roomBilling: string, applyToExisting: boolean) => withNotice(run(() => send<{ reservationsChanged: number }>(`/events/${id}/billing`, 'PUT', { roomBilling, applyToExisting })), (d) => `Đã đổi cách tính tiền phòng đoàn${applyToExisting ? `, áp cho ${d?.reservationsChanged ?? 0} đặt phòng đã có` : ''}`);
export const setReservationBilling = async (id: string, billingRoute: string) => withNotice(run(() => send(`/reservations/${id}/billing`, 'PUT', { billingRoute })), (d) => `Đã đổi nơi tính tiền của đặt phòng${tag(d)}`);
export type RoomingRow = { line: number; fullName: string; roomType: string | null; roomNumber: string | null; checkIn: string; checkOut: string; rate: string | null; error: string | null; reservation?: { id: string; code: string } | null };
export const roomingList = async (id: string, rows: Record<string, unknown>[], dryRun: boolean) => withNotice(run(() => send<{ created: boolean; errors: number; rows: RoomingRow[] }>(`/events/${id}/rooming-list`, 'POST', { rows, dryRun })), (d) => `${dryRun ? `Đã kiểm danh sách phòng đoàn: ${d?.rows.length ?? 0} dòng, ${d?.errors ?? 0} lỗi` : `Đã tạo ${d?.rows.length ?? 0} đặt phòng từ danh sách đoàn`}`);
export const groupCheckIn = async (id: string) => withNotice(run(() => send<{ done: string[]; failed: { code: string; error: string }[] }>(`/events/${id}/check-in`, 'POST', {})), (d) => [`Đã nhận phòng cho ${d?.done.length ?? 0} đặt phòng của đoàn${d?.failed.length ? `, ${d.failed.length} chưa nhận được` : ''}`, (d?.failed ?? []).slice(0, 3).map((x) => `${x.code}: ${x.error}`).join('. ')]);
export const groupCheckOut = async (id: string) => withNotice(run(() => send<{ done: string[]; failed: { code: string; error: string }[] }>(`/events/${id}/check-out`, 'POST', {})), (d) => [`Đã trả phòng cho ${d?.done.length ?? 0} đặt phòng của đoàn${d?.failed.length ? `, ${d.failed.length} chưa trả được` : ''}`, (d?.failed ?? []).slice(0, 3).map((x) => `${x.code}: ${x.error}`).join('. ')]);
export const setMilestones = async (id: string, milestones: { label: string; dueDate: string; amount: string }[]) => withNotice(run(() => send(`/events/${id}/deposit-milestones`, 'PUT', { milestones })), () => `Đã lưu ${milestones.length} đợt đặt cọc của sự kiện`);
export const completeTask = async (id: string) => withNotice(run(() => send(`/event-tasks/${id}/done`, 'POST')), (d) => `Đã xong việc${tag(d)} của sự kiện`);
