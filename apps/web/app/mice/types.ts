export type EventStatus = 'INQUIRY' | 'TENTATIVE' | 'DEFINITE' | 'COMPLETED' | 'CANCELLED' | 'LOST';
export type Setup = 'THEATRE' | 'CLASSROOM' | 'BANQUET' | 'U_SHAPE' | 'BOARDROOM' | 'COCKTAIL';
export type BillingRoute = 'GUEST' | 'ROOM' | 'ALL';
export const BILLING_LABEL: Record<BillingRoute, string> = { GUEST: 'Khách tự trả', ROOM: 'Tiền phòng vào folio tổng', ALL: 'Mọi khoản vào folio tổng' };
export const BILLING_HINT: Record<BillingRoute, string> = {
  GUEST: 'Mỗi phòng tự thanh toán khi trả phòng.',
  ROOM: 'Tiền phòng, giường phụ, nhận sớm, trả muộn ghi vào folio tổng; nhà hàng, spa, minibar khách tự trả.',
  ALL: 'Mọi khoản kể cả nhà hàng, spa ghi vào phòng đều vào folio tổng; khách trả phòng không phải thanh toán.',
};
export type BeoCategory = 'FOOD' | 'BEVERAGE' | 'ALCOHOL' | 'ROOM_RENTAL' | 'AV' | 'DECOR' | 'OTHER';

export interface FunctionSpace { id: string; code: string; name: string; areaM2: number | null; capacity: Partial<Record<Setup, number>>; halfDayRate: string; fullDayRate: string; outdoor: boolean; isActive: boolean; setupMinutes: number; teardownMinutes: number }
export interface EventRow {
  id: string; code: string; name: string; kind: string; status: EventStatus; contactName: string; contactPhone: string | null; pax: number;
  startDate: string; endDate: string; optionDate: string | null; depositRequired: string; depositPaid: string; optionExpired: boolean;
  agent: { code: string; name: string } | null; sessionCount: number; roomNights: number; estimate: { beo: string; rooms: string; total: string };
}
export interface EventItem { id: string; category: BeoCategory; description: string; quantity: number; unitPrice: string; amount: string; note: string | null; folioLineId: string | null; department: string }
export interface EventSession { id: string; title: string; date: string; start: string; end: string; setup: Setup; pax: number; setupMinutes: number; teardownMinutes: number; holdsSpace: boolean; cancelled: boolean; note: string | null; space: { id: string; code: string; name: string }; items: EventItem[] }
export interface BlockCell { eventId: string; roomTypeId: string; night: string; rooms: number; rate: string; picked: number; released: boolean; past: boolean; outstanding: number; roomType?: { id: string; code: string; name: string } }
export interface EventDetail extends Omit<EventRow, 'sessionCount' | 'roomNights' | 'estimate'> {
  propertyId: string; contactEmail: string | null; blockCutoff: string | null; note: string | null; lostReason: string | null; beoVersion: number; businessDate: string;
  agent: { id: string; code: string; name: string } | null;
  sessions: EventSession[]; blocks: BlockCell[];
  beos: { version: number; issuedAt: string; issuedBy: string }[]; changedSinceIssue: boolean | null;
  roomBilling: BillingRoute;
  reservations: { id: string; code: string; status: string; checkIn: string; checkOut: string; billingRoute: BillingRoute; guest: { fullName: string }; rooms: { room: { number: string } }[] }[];
  folio: { id: string; status: string; charged: string; paid: string; balance: string } | null;
  estimate: { byCategory: Partial<Record<BeoCategory, string>>; beo: string; rooms: string; total: string };
  nextStatuses: EventStatus[];
  depositMilestones: DepositMilestone[];
  tasks: EventTask[];
}
export type MilestoneStatus = 'PAID' | 'PARTIAL' | 'DUE' | 'OVERDUE';
export interface DepositMilestone { seq: number; label: string; dueDate: string; amount: string; covered: string; status: MilestoneStatus }
export const MILESTONE_LABEL: Record<MilestoneStatus, string> = { PAID: 'Đã đủ', PARTIAL: 'Thu một phần', DUE: 'Chưa đến hạn', OVERDUE: 'Quá hạn' };
export type TaskDept = 'FNB' | 'AV_ENGINEERING' | 'SETUP' | 'OTHER';
export const TASK_DEPT_LABEL: Record<TaskDept, string> = { FNB: 'Bếp / F&B', AV_ENGINEERING: 'Kỹ thuật, âm thanh ánh sáng', SETUP: 'Dựng / dọn, trang trí', OTHER: 'Khác' };
export interface EventTask { id: string; department: TaskDept; departmentLabel: string; title: string; detail: string | null; due: string; dueAt: string; status: 'OPEN' | 'DONE' | 'CANCELLED'; beoVersion: number; doneBy: string | null; doneAt: string | null; event?: { id: string; code: string; name: string }; session?: { title: string; space: { name: string } } | null }
export interface Diary { from: string; to: string; spaces: FunctionSpace[]; sessions: { id: string; spaceId: string; title: string; date: string; start: string; end: string; setup: Setup; pax: number; holdsSpace: boolean; event: { id: string; code: string; name: string; status: EventStatus } }[] }
export interface BeoDoc {
  version: number | null; issuedAt: string | null; issuedBy: string | null; propertyId: string;
  data: { code: string; name: string; kind: string; status: EventStatus; agent: string | null; contact: { name: string; phone: string | null; email: string | null }; pax: number; startDate: string; endDate: string; note: string | null;
    sessions: { title: string; date: string; start: string; end: string; space: string; setup: Setup; pax: number; note: string | null; items: { category: BeoCategory; description: string; quantity: number; unitPrice: string; amount: string; note: string | null }[] }[];
    rooms: { night: string; roomType: string; rooms: number; rate: string }[] };
}

export const STATUS_LABEL: Record<EventStatus, string> = { INQUIRY: 'Mới hỏi', TENTATIVE: 'Giữ chỗ', DEFINITE: 'Đã chốt', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã huỷ', LOST: 'Không chốt được' };
export const STATUS_ACTION: Record<EventStatus, string> = { INQUIRY: 'Mới hỏi', TENTATIVE: 'Giữ chỗ', DEFINITE: 'Chốt sự kiện', COMPLETED: 'Hoàn tất', CANCELLED: 'Huỷ sự kiện', LOST: 'Đánh dấu không chốt được' };
export const SETUP_LABEL: Record<Setup, string> = { THEATRE: 'Rạp hát', CLASSROOM: 'Lớp học', BANQUET: 'Bàn tròn', U_SHAPE: 'Chữ U', BOARDROOM: 'Bàn họp', COCKTAIL: 'Tiệc đứng' };
export const CATEGORY_LABEL: Record<BeoCategory, string> = { FOOD: 'Đồ ăn', BEVERAGE: 'Đồ uống', ALCOHOL: 'Bia, rượu', ROOM_RENTAL: 'Thuê không gian', AV: 'Âm thanh, hình ảnh', DECOR: 'Trang trí', OTHER: 'Khác' };
export const KIND_LABEL: Record<string, string> = { MEETING: 'Họp', CONFERENCE: 'Hội nghị', WEDDING: 'Tiệc cưới', GALA: 'Gala, tiệc', INCENTIVE: 'Incentive', TEAM_BUILDING: 'Team building', OTHER: 'Khác' };
/** Bộ phận nhận phần việc trên BEO theo loại dòng */
export const CATEGORY_DEPT: Record<BeoCategory, string> = { FOOD: 'Bếp', BEVERAGE: 'Bar, phục vụ', ALCOHOL: 'Bar, phục vụ', ROOM_RENTAL: 'Banquet', AV: 'Kỹ thuật', DECOR: 'Banquet', OTHER: 'Banquet' };
