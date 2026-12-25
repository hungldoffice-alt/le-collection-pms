'use client';
import { reinstate, undoCheckOut } from '@/app/reservations/actions';
import { setHkStatus } from '@/app/hk/actions';
import { ticketDone } from '@/app/kitchen/actions';
import type { UndoKey } from '@/lib/notice';

/** Nút Hoàn tác trên thông báo: key trong notice.undo → server action đảo lại (máy chủ vẫn kiểm quyền và điều kiện). */
export const UNDO: Record<UndoKey, (...args: string[]) => Promise<unknown>> = {
  undoCheckOut: (id) => undoCheckOut(id, 'Hoàn tác ngay trên thông báo trả phòng'),
  reinstate: (id) => reinstate(id),
  ticketReopen: (id, label) => ticketDone(id, false, label),
  hkStatus: (roomId, prev, room) => setHkStatus(roomId, prev, room || undefined, undefined, true),
};
