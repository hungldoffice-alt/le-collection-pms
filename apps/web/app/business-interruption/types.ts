/** Phase 120: dữ liệu báo cáo thiệt hại gián đoạn kinh doanh (số tiền là chuỗi VND nguyên) */
export type Advisory = {
  id: string; kind: string; kindLabel: string; title: string; level: string | null; source: string; reference: string;
  startsAt: string; endsAt: string | null; outageHours: number | null; forceMajeureEventId: string | null; forceMajeureTitle: string | null;
  recordedBy: string; recordedAt: string; verifiedBy: string | null; verifiedAt: string | null; voidedBy: string | null; voidedAt: string | null; voidReason: string | null;
};
export type FmEvent = { id: string; title: string; startDate: string; endDate: string; status: string };
export type Totals = { waivedFees: string; lostRoomRevenue: string; distressDiscount: string; deferredDeposits: string; reservations: number };
export type LossReport = {
  property: { id: string; name: string }; from: string; to: string; days: number; baselineDays: number; eventId: string | null;
  advisories: Advisory[];
  events: (FmEvent & { kind: string; reason: string; verified: boolean; declaredBy: string })[];
  lines: { eventId: string; event: string; verified: boolean; reservation: string; status: string; action: string; actionLabel: string; amount: string; lostRoomRevenue: string; reason: string; actor: string; at: string }[];
  utilities: { meter: string; meterLabel: string; meterCode: string; actual: string; baseline: string; surge: string; baselineReadings: number }[];
  outageHours: number; verified: Totals; unverified: Totals; utilitySurge: string; unverifiedAdvisories: number;
};
export const vnd = (s: string) => Number(s).toLocaleString('vi-VN');
export const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const UUID = /^[0-9a-f-]{36}$/i;
/** Tham số báo cáo: theo sự kiện, hoặc khoảng ngày (mặc định 30 ngày đến hôm nay) */
export const reportQuery = (sp: { ev?: string; from?: string; to?: string }, today: string) => {
  if (sp.ev && UUID.test(sp.ev)) return { eventId: sp.ev, qs: `eventId=${sp.ev}` };
  const to = sp.to && DATE.test(sp.to) ? sp.to : today;
  const from = sp.from && DATE.test(sp.from) ? sp.from : new Date(Date.parse(`${to}T00:00:00Z`) - 29 * 86400_000).toISOString().slice(0, 10);
  return { from, to, qs: `from=${from}&to=${to}` };
};
