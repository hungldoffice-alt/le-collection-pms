/** Phase 98: điểm sức khoẻ thiết bị và phiếu công việc kỹ thuật */
export interface HealthRow {
  assetId: string;
  code: string;
  name: string;
  location: string | null;
  equipmentLabel: string | null;
  score: number;
  parts: { age: number; service: number; faults: number };
  faults90: number;
  lastServicedAt: string | null;
  nextServiceDue: string;
  serviceOverdue: boolean;
  belowThreshold: boolean;
  openWorkOrders: { id: string; kind: string; title: string; status: string }[];
}
export interface WorkOrderRow {
  id: string;
  kind: 'CORRECTIVE' | 'PREVENTIVE_INSPECTION' | 'SCHEDULED_SERVICE';
  status: 'OPEN' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED';
  title: string;
  description: string | null;
  healthScore: number | null;
  openedBy: string;
  openedAt: string;
  doneAt: string | null;
  doneBy: string | null;
  resultNote: string | null;
  asset: { code: string; name: string; location: string | null } | null;
}
export const WO_KIND_LABEL: Record<WorkOrderRow['kind'], string> = { CORRECTIVE: 'Sửa chữa', PREVENTIVE_INSPECTION: 'Kiểm tra phòng ngừa (tự động)', SCHEDULED_SERVICE: 'Bảo dưỡng định kỳ' };
export const WO_STATUS_LABEL: Record<WorkOrderRow['status'], string> = { OPEN: 'Mới mở', IN_PROGRESS: 'Đang làm', DONE: 'Hoàn tất', CANCELLED: 'Huỷ' };
