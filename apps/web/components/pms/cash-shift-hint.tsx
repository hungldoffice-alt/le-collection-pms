'use client';
import { useEffect, useState } from 'react';
import { hasOpenShift } from '@/app/shift-actions';

/**
 * Nhắc khi sắp thu tiền mặt mà người thu chưa mở ca (chủ dự án duyệt 26/12/2026: chỉ nhắc, không chặn).
 * Đặt cạnh ô chọn hình thức thanh toán; `cash` = đang chọn tiền mặt.
 */
export function CashShiftHint({ cash, propertyId, reservationId }: { cash: boolean; propertyId?: string; reservationId?: string }) {
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    if (!cash || (!propertyId && !reservationId)) return;
    let live = true;
    void hasOpenShift(propertyId ? { propertyId } : { reservationId: reservationId! }).then((x) => { if (live) setOpen(x); });
    return () => { live = false; };
  }, [cash, propertyId, reservationId]);
  if (!cash || open !== false) return null;
  return (
    <p role="status" data-testid="cash-shift-hint" className="rounded-md border border-warning/40 bg-warning/5 p-2 text-xs">
      Bạn chưa mở ca thu ngân. Vẫn thu được, nhưng tiền mặt thu lúc này sẽ không nằm trong số đếm cuối ca. Nên mở ca trước (ở Quầy lễ tân, Nhà hàng hoặc Lịch spa).
    </p>
  );
}
