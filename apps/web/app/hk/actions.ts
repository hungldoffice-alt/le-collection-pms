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
