/** Phase 97: yêu cầu của chủ thể dữ liệu (NĐ 13/2023) */
export type PrivacyRequestKind = 'ERASURE' | 'ACCESS' | 'WITHDRAW_CONSENT';
export interface PrivacyRequestRow {
  id: string;
  guestId: string;
  guestName: string;
  kind: PrivacyRequestKind;
  channel: string;
  status: 'OPEN' | 'DONE' | 'REJECTED';
  requestedAt: string;
  dueAt: string;
  note: string | null;
  receivedBy: string;
  handledBy: string | null;
  handledAt: string | null;
  resultNote: string | null;
  overdue: boolean;
  hoursLeft: number | null;
}
export const CHANNEL_LABEL: Record<string, string> = { EMAIL: 'Email', PHONE: 'Điện thoại', FRONT_DESK: 'Tại quầy', LETTER: 'Thư / văn bản', WEB: 'Trang web' };
