'use server';
import type { CashierShift } from '@/lib/api';
import { api } from '@/lib/server-api';

/**
 * Người đang đăng nhập đã mở ca thu ngân tại cơ sở chưa. Không đọc được (không có quyền thu ngân, mất mạng) thì trả null:
 * lời nhắc chỉ hiện khi chắc chắn là chưa mở ca.
 */
export async function hasOpenShift(at: { propertyId: string } | { reservationId: string }): Promise<boolean | null> {
  try {
    const pid = 'propertyId' in at ? at.propertyId : (await api<{ propertyId: string }>(`/reservations/${at.reservationId}`)).propertyId;
    return !!(await api<CashierShift | null>(`/properties/${pid}/shifts/current`));
  } catch {
    return null;
  }
}
