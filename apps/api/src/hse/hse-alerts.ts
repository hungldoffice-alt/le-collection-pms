import type { Prisma } from '@lc/db';
import type { IsoDate } from '@lc/shared';
import { certAlertsTx } from './certificates';
import { chemicalAlertsTx } from './chemicals';
import type { Db } from './common';
import { incidentAlertsTx } from './incidents';
import { coverageAlertsTx } from './safety-coverage';

/** Kiểu cảnh báo an toàn lao động trong hr_alerts (hiện ở trang Nhân sự và chuông của quản lý) */
export const HSE_ALERT_KINDS = ['HSE_CERT_EXPIRING', 'HSE_CERT_MISSING', 'SAFETY_COVERAGE_GAP', 'SAFETY_DRILL_DUE', 'SDS_REVIEW_DUE', 'PPE_DUE', 'HSE_ACTION_OVERDUE', 'SAFETY_INCIDENT_SERIOUS'] as const;

/** Phase 169–172: gom cảnh báo an toàn lao động cho lượt quét nhân sự (mỗi cảnh báo một ref_key, không tạo trùng) */
export async function hseAlertsTx(db: Db, pids: string[], today: IsoDate): Promise<Prisma.HrAlertCreateManyInput[]> {
  if (!pids.length) return [];
  const parts = await Promise.all([certAlertsTx(db, pids, today), coverageAlertsTx(db, pids, today), chemicalAlertsTx(db, pids, today), incidentAlertsTx(db, pids, today)]);
  return parts.flat().map((a) => ({ ...a, detail: a.detail as Prisma.InputJsonValue }));
}
