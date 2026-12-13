import { EmploymentStatus, Prisma, Role } from '@lc/db';
import type { IsoDate } from '@lc/shared';
import type { PrismaService } from '../prisma/prisma.service';

export type Db = PrismaService | Prisma.TransactionClient;
export const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
export const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Nhân viên còn trong biên chế: đang làm, nghỉ phép, tạm đình chỉ */
export const ON_ROLL: EmploymentStatus[] = [EmploymentStatus.ACTIVE, EmploymentStatus.ON_LEAVE, EmploymentStatus.SUSPENDED];
/** Mọi vai trò nhân viên (báo sự cố an toàn): trừ chỉ xem và kiểm toán độc lập */
export const STAFF = [Role.MANAGER, Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.HOUSEKEEPING, Role.SPA, Role.FNB, Role.SALES, Role.STOREKEEPER, Role.HR];
export const HSE_VIEW = [Role.MANAGER, Role.HR];
export const CHEM_VIEW = [Role.MANAGER, Role.HR, Role.HOUSEKEEPING, Role.STOREKEEPER];

const num = (name: string, def: number, min: number, max: number) => {
  const v = Math.floor(Number(process.env[name] ?? def));
  return Number.isFinite(v) && v >= min && v <= max ? v : def;
};
/** Báo trước khi giấy sức khoẻ / chứng chỉ hết hạn (ngày) */
export const certAlertDays = () => num('HSE_CERT_ALERT_DAYS', 30, 1, 120);
/** Xem trước bao nhiêu ngày lịch ca để tìm ca thiếu người trực an toàn */
export const coverageDays = () => num('SAFETY_COVERAGE_DAYS', 7, 1, 31);
/** Chu kỳ diễn tập (tháng) */
export const drillMonths = () => num('SAFETY_DRILL_MONTHS', 12, 1, 24);
/** Chu kỳ xem lại phiếu SDS (tháng, chính sách nội bộ) */
export const sdsReviewMonths = () => num('SDS_REVIEW_MONTHS', 36, 6, 120);
