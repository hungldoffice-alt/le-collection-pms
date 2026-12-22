'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import type { HkAutoAssignPlan, HkRoomHistory, MinibarPostResult } from '@/lib/api';
import { HK_VI, type Notice, vnd } from '@/lib/notice';
import { noticeDetail } from '@lc/shared';

/** Đổi trạng thái buồng phòng. Truyền số phòng và trạng thái cũ để câu báo rõ ràng và có nút Hoàn tác. */
export async function setHkStatus(roomId: string, status: string, room?: string, prev?: string, revert = false): Promise<{ error?: string; code?: string; notice?: Notice }> {
  try {
    await api(`/rooms/${roomId}/hk-status`, { method: 'POST', body: JSON.stringify(revert ? { status, revert } : { status }) });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message, code: e.code };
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
export async function departureCheck(reservationId: string, body: { roomId: string; noConsumption?: boolean; minibar?: { description: string; gross: string }[]; damages?: { description: string; gross: string }[]; photoId?: string; note?: string }): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/reservations/${reservationId}/departure-check`, { method: 'POST', body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
  revalidatePath('/hk');
  revalidatePath('/front-desk');
  return { notice: { text: `Đã kiểm phòng khách trả: ${(body.minibar?.length ?? 0) + (body.damages?.length ?? 0) ? `${body.minibar?.length ?? 0} món minibar, ${body.damages?.length ?? 0} khoản bồi thường ghi vào folio` : 'không phát sinh'}` } };
}

export async function hkSocketTicket(): Promise<string | null> {
  try {
    return (await api<{ ticket: string }>('/auth/socket-ticket', { method: 'POST' })).ticket;
  } catch {
    return null;
  }
}

/** Phase 121: vé mở WebSocket để màn hình buồng phòng tự xếp lại khi giờ đến / VIP / phân công đổi */
export async function socketTicket(): Promise<string | null> {
  try {
    return (await api<{ ticket: string }>('/auth/socket-ticket', { method: 'POST' })).ticket;
  } catch {
    return null;
  }
}

const msg = (e: unknown) => (e instanceof ApiError ? (Array.isArray(e.message) ? e.message.join(', ') : e.message) : null);

/** Phase 121: xem trước (apply=false) hoặc áp dụng chia phòng cân bằng theo điểm công */
export async function autoAssignHk(propertyId: string, apply: boolean): Promise<{ error?: string; notice?: Notice; plan?: HkAutoAssignPlan }> {
  try {
    const plan = await api<HkAutoAssignPlan>(`/properties/${propertyId}/housekeeping/auto-assign`, { method: 'POST', body: JSON.stringify({ apply }) });
    if (apply) {
      revalidatePath('/hk');
      revalidatePath('/hk/assign');
    }
    return { plan, notice: { text: apply ? 'Đã chia phòng cho buồng phòng theo điểm công' : 'Đã tính thử chia phòng, chưa áp dụng' } };
  } catch (e) {
    const m = msg(e);
    if (m) return { error: m };
    throw e;
  }
}

/** Phase 121: điểm công từng loại việc của cơ sở */
export async function saveHkCredits(propertyId: string, items: { taskType: string; credits: number }[]): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/properties/${propertyId}/housekeeping/credits`, { method: 'PUT', body: JSON.stringify({ items }) });
  } catch (e) {
    const m = msg(e);
    if (m) return { error: m };
    throw e;
  }
  revalidatePath('/hk/assign');
  return { notice: { text: `Đã lưu điểm công của ${items.length} loại việc` } };
}

/** Phase 121: đánh dấu / bỏ đánh dấu cần tổng vệ sinh cho các phòng đã chọn */
export async function setDeepClean(roomIds: string[], due: boolean): Promise<{ error?: string; notice?: Notice }> {
  try {
    for (const id of roomIds) await api(`/rooms/${id}/deep-clean`, { method: 'POST', body: JSON.stringify({ due }) });
  } catch (e) {
    const m = msg(e);
    if (m) return { error: m };
    throw e;
  }
  revalidatePath('/hk');
  revalidatePath('/hk/assign');
  return { notice: { text: `Đã ${due ? 'đánh dấu' : 'bỏ đánh dấu'} tổng vệ sinh cho ${roomIds.length} phòng` } };
}

/** Phase 123: phòng trống trên PMS mà buồng phòng thấy đã có người ở (giường nằm, khăn dùng, rác): báo ngay cho quản lý */
export async function reportFoundUsed(roomId: string, note: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/rooms/${roomId}/found-used`, { method: 'POST', body: JSON.stringify({ note }) });
  } catch (e) {
    const m = msg(e);
    if (m) return { error: m };
    throw e;
  }
  return { notice: { text: 'Đã báo quản lý: phòng trống có dấu hiệu đã sử dụng', detail: noticeDetail(`Ghi chú: ${note}`) } };
}

// ---------------------------------------------------------------- 13/12/2026: ảnh, video kiểm tra phòng, báo lỗi phòng

export type RoomDefectInput = { category: string; severity: string; location?: string; note: string; mediaIds: string[] };

/** Lưu kiểm tra phòng (ảnh, video đã tải lên từng tệp) kèm lỗi phòng thấy lúc kiểm */
export async function submitRoomCheck(propertyId: string, dto: { roomId: string; result: 'OK' | 'ISSUES'; note?: string; mediaIds: string[]; defects?: RoomDefectInput[] }, room: string): Promise<{ error?: string; notice?: Notice; defects?: number }> {
  try {
    const r = await api<{ defects: unknown[] }>(`/properties/${propertyId}/hk/room-checks`, { method: 'POST', body: JSON.stringify(dto) });
    revalidatePath('/hk');
    revalidatePath('/maintenance');
    const n = r.defects.length;
    return { defects: n, notice: { text: `Phòng ${room}: đã lưu kiểm tra (${dto.mediaIds.length} tệp)${n ? `, mở ${n} phiếu kỹ thuật` : ''}` } };
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
}

/** Báo lỗi phòng bằng ảnh: tự mở phiếu kỹ thuật */
export async function submitRoomDefect(propertyId: string, dto: RoomDefectInput & { roomId: string }, room: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/properties/${propertyId}/hk/room-defects`, { method: 'POST', body: JSON.stringify(dto) });
    revalidatePath('/hk');
    revalidatePath('/maintenance');
    return { notice: { text: `Phòng ${room}: đã báo lỗi, kỹ thuật nhận phiếu` } };
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
}

/** Lịch sử kiểm tra, lỗi phòng (30 ngày, kèm lỗi còn đang sửa) */
export async function loadRoomHistory(propertyId: string, roomId: string): Promise<{ error?: string; data?: HkRoomHistory }> {
  try {
    return { data: await api<HkRoomHistory>(`/properties/${propertyId}/hk/rooms/${roomId}/history`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
}

/** Cài đặt kiểm tra trước khi dọn và số ngày giữ video (quyền HK.ROOMCHECK.CONFIG) */
export async function saveRoomCheckSettings(propertyId: string, precleanMode: string, videoRetentionDays: number): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/properties/${propertyId}/hk/settings`, { method: 'PUT', body: JSON.stringify({ precleanMode, videoRetentionDays }) });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/hk');
  revalidatePath('/hk/assign');
  return { notice: { text: `Đã lưu cài đặt kiểm tra phòng, giữ video ${videoRetentionDays} ngày` } };
}

/**
 * Bản web (13/12/2026): đổi trạng thái nhiều phòng một lần (Dọn xong, Kiểm đạt). Từng phòng vẫn đi qua API thường nên
 * quyền, thứ tự trạng thái và quy định chụp kiểm tra trước khi dọn được kiểm lại; phòng không đổi được thì báo lý do.
 */
export async function bulkHkStatus(rooms: { id: string; number: string }[], status: 'CLEAN' | 'INSPECTED'): Promise<{ error?: string; notice?: Notice; failed?: { number: string; error: string }[] }> {
  const ok: string[] = [];
  const failed: { number: string; error: string }[] = [];
  for (const r of rooms.slice(0, 200)) {
    try {
      await api(`/rooms/${r.id}/hk-status`, { method: 'POST', body: JSON.stringify({ status }) });
      ok.push(r.number);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      failed.push({ number: r.number, error: Array.isArray(e.message) ? e.message.join(', ') : e.message });
    }
  }
  if (ok.length) {
    revalidatePath('/hk');
    revalidatePath('/hotel-status');
  }
  const list = (xs: string[]) => `${xs.slice(0, 8).join(', ')}${xs.length > 8 ? ` và ${xs.length - 8} phòng khác` : ''}`;
  if (!ok.length) return { error: `Không đổi được phòng nào: ${failed.map((f) => `${f.number} (${f.error})`).slice(0, 3).join('; ')}`, failed };
  return {
    notice: { text: `${HK_VI[status]}: phòng ${list(ok)}`, ...(failed.length ? { tone: 'warning' as const, detail: `Chưa đổi: ${failed.slice(0, 5).map((f) => `${f.number} (${f.error})`).join('; ')}${failed.length > 5 ? ` và ${failed.length - 5} phòng khác` : ''}` } : {}) },
    failed,
  };
}

/** Ghi minibar khi khách đang ở (đơn giá x số lượng từng món); requestId chống ghi trùng khi bấm hai lần */
export async function postMinibar(reservationId: string, body: { roomId: string; requestId: string; items: { description: string; unitPrice: string; quantity: number }[]; note?: string }): Promise<{ error?: string; notice?: Notice; result?: MinibarPostResult }> {
  let result: MinibarPostResult;
  try {
    result = await api<MinibarPostResult>(`/reservations/${reservationId}/minibar`, { method: 'POST', body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
  revalidatePath('/hk/minibar');
  revalidatePath(`/reservations/${reservationId}`);
  revalidatePath('/front-desk');
  return { result, notice: { text: `${result.duplicate ? `Phòng ${result.room}: lần ghi này đã có trên folio, không ghi thêm` : `Đã ghi ${result.items} món minibar, ${vnd(result.total)} vào folio phòng ${result.room}`}` } };
}
