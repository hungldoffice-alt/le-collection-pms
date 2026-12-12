export type MsgStatus = 'QUEUED' | 'SENT' | 'FAILED' | 'SKIPPED';
export type MsgChannel = 'ZNS' | 'WHATSAPP' | 'EMAIL';
export type MsgKind = 'PRE_ARRIVAL' | 'POST_STAY' | 'BOOKING_CONFIRMED' | 'DEPOSIT_REMINDER' | 'RECONFIRM_REQUEST';

export interface OutboxItem {
  id: string;
  kind: MsgKind;
  channel: MsgChannel;
  status: MsgStatus;
  recipient: string | null;
  language: string;
  error: string | null;
  attempts: number;
  scheduledFor: string;
  sentAt: string | null;
  createdAt: string;
  reservationCode: string;
  guest: string;
  checkIn: string;
  checkOut: string;
}
export interface Outbox {
  propertyId: string;
  channels: Record<MsgChannel, boolean>;
  summary: Record<MsgStatus, number>;
  items: OutboxItem[];
}
export interface SurveyRow {
  id: string;
  submittedAt: string;
  rating: number | null;
  recommend: number | null;
  comment: string | null;
  needsAttention: boolean;
  handledAt: string | null;
  handledBy: string | null;
  handleNote: string | null;
  reservationCode: string;
  checkOut: string;
  guest: string;
  nationality: string | null;
}
export interface SurveyBoard {
  summary: { invitationsSent: number; responses: number; average: number | null; nps: number | null; unhandled: number };
  items: SurveyRow[];
}
export interface Template {
  id: string;
  kind: MsgKind;
  channel: MsgChannel;
  propertyId: string;
  language: string;
  providerTemplate: string | null;
  subject: string | null;
  body: string | null;
  isActive: boolean;
  updatedAt: string;
  updatedBy: string | null;
}

export const KIND_LABEL: Record<MsgKind, string> = { BOOKING_CONFIRMED: 'Xác nhận đặt phòng', DEPOSIT_REMINDER: 'Nhắc đặt cọc', RECONFIRM_REQUEST: 'Xin xác nhận lại', PRE_ARRIVAL: 'Trước khi đến', POST_STAY: 'Sau khi đi' };
export const CHANNEL_LABEL: Record<MsgChannel, string> = { ZNS: 'Zalo ZNS', WHATSAPP: 'WhatsApp', EMAIL: 'Email' };
export const TEMPLATE_VARS = ['guest_name', 'property_name', 'reservation_code', 'check_in', 'check_out', 'nights', 'room_type', 'hotline', 'survey_url'] as const;
