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
  /** Phase 107: thiết bị còn bảo hành lúc báo hỏng: hạn hãng phải phản hồi */
  warrantyRespondBy?: string | null;
  /** Phase 151: HIGH = ưu tiên cao (khoá cửa pin yếu / mất kết nối sát giờ khách đến) */
  priority?: 'NORMAL' | 'HIGH';
  asset: { code: string; name: string; location: string | null } | null;
}
/** Phase 107: phụ tùng thiết yếu của thiết bị */
export interface SpareRow {
  id: string;
  asset: { id: string; code: string; name: string; location: string | null; isCritical: boolean };
  item: { id: string; code: string; name: string; unit: string };
  minSpareQty: number;
  onHand: number;
  shortfall: number;
  note: string | null;
}
export interface Coverage {
  asset: { id: string; code: string; name: string; serialNo: string | null; location: string | null };
  warranty: { active: boolean; expiresAt: string | null; supplier: { id: string; code: string; name: string; phone: string | null; email: string | null } | null; slaHours: number | null; contact: string | null; respondBy: string | null };
  spares: SpareRow[];
}
export const WO_KIND_LABEL: Record<WorkOrderRow['kind'], string> = { CORRECTIVE: 'Sửa chữa', PREVENTIVE_INSPECTION: 'Kiểm tra phòng ngừa (tự động)', SCHEDULED_SERVICE: 'Bảo dưỡng định kỳ' };
export const WO_STATUS_LABEL: Record<WorkOrderRow['status'], string> = { OPEN: 'Mới mở', IN_PROGRESS: 'Đang làm', DONE: 'Hoàn tất', CANCELLED: 'Huỷ' };
