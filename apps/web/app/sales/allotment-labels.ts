import type { AllotmentKindCode } from '@lc/shared';

/** Nhãn dùng chung cho trang máy chủ và tệp client: để ngoài tệp 'use client' */
export const ALLOTMENT_KIND: Record<AllotmentKindCode, string> = { SOFT: 'Giữ mềm', COMMIT: 'Cam kết', HARD: 'Mua đứt' };
export const periodText = (p: string) => (p === 'CONTRACT' ? 'cả hợp đồng' : `tháng ${p.slice(5)}/${p.slice(0, 4)}`);

export function kindTerms(c: { allotmentKind: AllotmentKindCode; cutoffDays: number; commitBp: number | null; commitBasis: string; penaltyBp: number }) {
  const pen = c.penaltyBp === 10000 ? 'đủ giá hợp đồng' : `${c.penaltyBp / 100}% giá hợp đồng`;
  if (c.allotmentKind === 'HARD') return `không tự nhả, phòng không dùng trả ${pen}`;
  if (c.allotmentKind === 'COMMIT') return `bảo đảm dùng ${(c.commitBp ?? 0) / 100}% quỹ ${c.commitBasis === 'MONTH' ? 'mỗi tháng' : 'cả hợp đồng'}, thiếu trả ${pen}, nhả phòng trước ${c.cutoffDays} ngày`;
  return `nhả phòng giữ trước ${c.cutoffDays} ngày`;
}
