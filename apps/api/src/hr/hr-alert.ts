import { addDays, type IsoDate } from '@lc/shared';

/** Số ngày báo trước khi hợp đồng hết hạn (HR_CONTRACT_ALERT_DAYS, mặc định 30) */
export const contractAlertDays = () => Math.min(Math.max(Number(process.env.HR_CONTRACT_ALERT_DAYS ?? 30) || 30, 1), 120);
/** Nhân viên đi làm quá số ngày này mà chưa tham gia BHXH thì báo (HR_SI_GRACE_DAYS, mặc định 30) */
export const siGraceDays = () => Math.min(Math.max(Number(process.env.HR_SI_GRACE_DAYS ?? 30) || 30, 0), 365);

export interface HeadcountRow { department: string; approved: number | null; active: number }

/** Bộ phận vượt định biên: chỉ bộ phận đã khai định biên */
export function overBudget(rows: HeadcountRow[]) {
  return rows.filter((r) => r.approved !== null && r.active > r.approved);
}

/** Hợp đồng còn hiệu lực có ngày kết thúc trong [hôm nay, hôm nay + n] */
export function expiringSoon<T extends { endDate: IsoDate | null }>(rows: T[], today: IsoDate, days = contractAlertDays()) {
  const until = addDays(today, days);
  return rows.filter((c) => c.endDate !== null && c.endDate >= today && c.endDate <= until);
}
