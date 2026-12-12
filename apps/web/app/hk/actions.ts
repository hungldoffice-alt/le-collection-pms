'use server';
import { revalidatePath } from 'next/cache';
import { HK_VI, type Notice } from '@/lib/notice';
import { api, ApiError } from '@/lib/server-api';

/** Đổi trạng thái buồng phòng. Truyền số phòng và trạng thái cũ để câu báo rõ ràng và có nút Hoàn tác. */
export async function setHkStatus(roomId: string, status: string, room?: string, prev?: string, revert = false): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/rooms/${roomId}/hk-status`, { method: 'POST', body: JSON.stringify(revert ? { status, revert } : { status }) });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/hk');
  revalidatePath('/hotel-status');
  const label = room ? `Phòng ${room}` : 'Phòng';
  return {
    notice: {
      text: revert ? `${label}: đã hoàn tác, trở lại ${HK_VI[status] ?? status}` : `${label}: ${prev ? `${HK_VI[prev] ?? prev} → ` : ''}${HK_VI[status] ?? status}`,
      undo: !revert && prev && prev !== status ? { key: 'hkStatus', args: [roomId, prev, room ?? ''] } : undefined,
    },
  };
}

/** Nhận / xong yêu cầu của khách ngay trên thẻ phòng */
export async function setGuestRequest(id: string, status: 'ACKNOWLEDGED' | 'DONE', room: string, text: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/guest-requests/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/hk');
  revalidatePath('/requests');
  return { notice: { text: `Phòng ${room}: ${status === 'DONE' ? 'đã xong' : 'đã nhận'} yêu cầu "${text}"` } };
}

/** Ghi đồ thất lạc tìm thấy khi dọn phòng */
export async function reportLost(propertyId: string, room: string, description: string, storedAt?: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api('/lost-items', { method: 'POST', body: JSON.stringify({ propertyId, location: `Phòng ${room}`, roomNumber: room, description, ...(storedAt ? { storedAt } : {}) }) });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/guest-services');
  return { notice: { text: `Đã ghi đồ thất lạc phòng ${room}` } };
}

/** Giao phòng cho nhân viên buồng phòng trong ngày kinh doanh (userId null = bỏ giao) */
export async function assignRooms(propertyId: string, roomIds: string[], userId: string | null, who?: string, rooms?: string[]): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/properties/${propertyId}/housekeeping/assign`, { method: 'POST', body: JSON.stringify({ roomIds, userId }) });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/hk');
  revalidatePath('/hk/assign');
  revalidatePath('/hotel-status');
  const list = rooms?.length ? `phòng ${rooms.slice(0, 6).join(', ')}${rooms.length > 6 ? ` và ${rooms.length - 6} phòng khác` : ''}` : `${roomIds.length} phòng`;
  return { notice: { text: userId ? `Đã giao ${list} cho ${who ?? 'nhân viên'}` : `Đã bỏ giao ${list}` } };
}

/** Phase 90: kết quả kiểm phòng khi khách trả phòng (không dùng gì, hoặc minibar / bồi thường ghi folio) */
export async function departureCheck(reservationId: string, body: { roomId: string; noConsumption?: boolean; minibar?: { description: string; gross: string }[]; damages?: { description: string; gross: string }[]; photoId?: string; note?: string }): Promise<{ error?: string }> {
  try {
    await api(`/reservations/${reservationId}/departure-check`, { method: 'POST', body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
  revalidatePath('/hk');
  revalidatePath('/front-desk');
  return {};
}

export async function hkSocketTicket(): Promise<string | null> {
  try {
    return (await api<{ ticket: string }>('/auth/socket-ticket', { method: 'POST' })).ticket;
  } catch {
    return null;
  }
}
