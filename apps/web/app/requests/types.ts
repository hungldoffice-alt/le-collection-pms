export interface StaffRequest {
  id: string;
  propertyId: string;
  kind: string;
  preset: string | null;
  label: string | null;
  message: string | null;
  preferredTime: string | null;
  language: string;
  status: 'NEW' | 'ACKNOWLEDGED' | 'DONE' | 'CANCELLED';
  staffNote: string | null;
  room: string;
  reservationCode: string;
  guest: string;
  createdAt: string;
  minutesOpen: number | null;
  acknowledgedBy: string | null;
  doneBy: string | null;
  /** Phase 116: hạn tiếp nhận, đã báo quản lý trực */
  slaDueAt?: string;
  escalatedAt?: string | null;
  sla?: 'ON_TIME' | 'DUE_SOON' | 'OVERDUE' | 'MET' | 'MISSED';
}
export interface RequestBoard {
  propertyId: string;
  summary: { open: number; new: number; overdue?: number; byKind: Record<string, number> };
  items: StaffRequest[];
}
export interface FeedbackRow {
  id: string;
  businessDate: string;
  room: string;
  rating: number;
  comment: string | null;
  needsAttention: boolean;
  handledAt: string | null;
  handledBy: string | null;
  handleNote: string | null;
  reservationCode: string;
  guest: string;
}
export interface FeedbackBoard {
  summary: { responses: number; average: number | null; low: number; unhandled: number };
  items: FeedbackRow[];
}
export interface RoomQr {
  id: string;
  number: string;
  kind: string;
  roomType: string;
  qrToken: string;
  path: string;
}
export const KIND_LABEL: Record<string, string> = { HOUSEKEEPING: 'Buồng phòng', MAINTENANCE: 'Kỹ thuật', FNB: 'Ẩm thực', SPA: 'Spa', FRONT_DESK: 'Lễ tân' };
/** Phase 116: tỷ lệ tiếp nhận đúng hạn theo loại yêu cầu */
export interface SlaReport {
  from: string;
  to: string;
  totals: { total: number; met: number; missed: number; overdue: number; escalated: number; metPct: number | null };
  kinds: { kind: string; total: number; met: number; missed: number; open: number; overdue: number; escalated: number; slaMinutes: number; metPct: number | null; medianAckMinutes: number | null }[];
}
