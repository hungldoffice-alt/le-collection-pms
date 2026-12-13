export type ConvoRow = {
  id: string;
  channel: 'ZALO' | 'WHATSAPP' | 'WEBCHAT';
  status: 'OPEN' | 'WAITING' | 'CLOSED';
  propertyId: string | null;
  displayName: string | null;
  phone: string | null;
  unread: number;
  assignedTo: string | null;
  lastMessageAt: string;
  last: { direction: string; body: string; createdAt: string } | null;
  guest: { id: string; fullName: string; vip: string | null; blacklisted: boolean } | null;
  optOut: boolean;
  activeHold: string | null;
  window: { open: boolean; closesAt: string | null };
};
export type ConvoList = { counts: Record<string, number>; conversations: ConvoRow[] };
export type ConvoMessage = { id: string; direction: 'IN' | 'OUT' | 'NOTE'; body: string; status: string; error: string | null; sentBy: string | null; createdAt: string };
export type ConvoView = {
  conversation: ConvoRow & { externalId: string; email: string | null; language: string; phoneE164: string | null; linkedBy: string | null; optOutAt: string | null; consentAt: string | null; lastInboundAt: string | null };
  messages: ConvoMessage[];
  guest: null | {
    id: string; fullName: string; phone: string | null; email: string | null; nationality: string | null; vip: string | null; blacklisted: boolean; blacklistReason: string | null; marketingOptOutAt: string | null;
    profile: null | { stays: number; nights: number; properties: { id: string; name: string; stays: number; nights: number }[]; lastStay: { checkOut: string; property: string } | null; nextStay: string | null; ltv: { net: string }; allergies: { id: string; value: string }[] };
    upcoming: { id: string; code: string; status: string; checkIn: string; checkOut: string; property: string }[];
  };
  candidates: { id: string; fullName: string; phone: string | null; email: string | null; nationality: string | null; vip: string | null; reservations: number }[];
  holds: { id: string; status: string; deposit: string; total: string; expiresAt: string; paymentRef: string | null; reservation: { code: string; status: string; checkIn: string; checkOut: string; propertyId: string } }[];
};
export type Avail = { roomTypeId: string; code: string; name: string; maxAdults: number; ratePerNight: string; nights: number; total: string; available: number };
export type HoldRow = {
  id: string; status: 'ACTIVE' | 'CONVERTED' | 'EXPIRED' | 'RELEASED'; deposit: string; total: string; expiresAt: string; paymentRef: string | null; createdBy: string; createdAt: string; closedAt: string | null; closeReason: string | null; conversationId: string | null;
  reservation: { id: string; code: string; status: string; checkIn: string; checkOut: string; guest: string; room: string | null; roomType: string | null };
};
export type HoldList = { summary: { created: number; active: number; converted: number; expired: number; released: number; conversionPct: number | null; depositConverted: string }; holds: HoldRow[]; minutes: number };
