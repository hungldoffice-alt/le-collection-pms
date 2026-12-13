/**
 * Bản in cho khách (folio, folio tạm tính): bỏ cả hai vế của dòng đã huỷ hoặc chuyển hết sang folio khác, tức dòng gốc
 * (cancelled) và mọi dòng âm trỏ về nó (reversalOfId). Hai vế cộng lại bằng 0 nên tổng không đổi. Trước đây chỉ bỏ dòng gốc,
 * dòng âm vẫn in ra làm tổng phát sinh / đã thu bị lệch đúng bằng số đã huỷ. Giảm trừ một phần (dòng gốc chưa hết) vẫn in cả hai.
 */
export function printableRows<T extends { id: string; reversalOfId: string | null; cancelled: boolean }>(rows: T[]): T[] {
  const gone = new Set(rows.filter((r) => r.cancelled).map((r) => r.id));
  return rows.filter((r) => !r.cancelled && !(r.reversalOfId && gone.has(r.reversalOfId)));
}
