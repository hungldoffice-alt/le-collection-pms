/** Yêu cầu nhanh do API trả về (nguồn: packages/shared/src/concierge.ts) */
export interface ConciergePreset { code: string; kind: string; vi: string; en: string; askTime?: boolean }

export interface GuestRequestView {
  id: string;
  kind: string;
  preset: string | null;
  message: string | null;
  preferredTime: string | null;
  status: 'NEW' | 'ACKNOWLEDGED' | 'DONE' | 'CANCELLED';
  createdAt: string;
  staffNote: string | null;
}

export interface ConciergeView {
  property: { id: string; name: string };
  room: { number: string; type: string };
  active: boolean;
  stay: { checkIn: string; checkOut: string; nights: number; departsToday: boolean } | null;
  businessDate: string;
  requests: GuestRequestView[];
  feedbackToday: { rating: number; comment: string | null } | null;
  presets: ConciergePreset[];
}
