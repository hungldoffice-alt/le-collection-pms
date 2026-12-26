import type { AllotmentKindCode } from '@lc/shared';
/* Gọi API NestJS. Số tiền trả về dạng chuỗi, đổi sang BigInt khi cần tính. */
const PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
/**
 * Trình duyệt gọi NEXT_PUBLIC_API_URL (có thể là "/api" khi web và API chung tên miền sau Caddy).
 * Máy chủ Next.js gọi thẳng API trong mạng nội bộ qua INTERNAL_API_URL (vd http://api:4000/api trong Docker).
 */
export const API_URL = typeof window === 'undefined' ? (process.env.INTERNAL_API_URL ?? PUBLIC_API_URL) : PUBLIC_API_URL;

export type NightState = 'FREE' | 'OCCUPIED' | 'VIRTUAL_BLOCK' | 'OUT_OF_ORDER' | 'LINKED_UNAVAILABLE';
export interface GridRoom {
  id: string;
  number: string;
  kind: 'STANDARD' | 'WHOLE_VILLA' | 'VILLA_ROOM';
  hkStatus: string;
  roomType: { id: string; code: string; name: string; isSellable?: boolean };
  nights: { date: string; state: NightState; reservation: GridReservation | null }[];
}
export interface GridReservation {
  id: string;
  code: string;
  guest: string;
  status: 'TENTATIVE' | 'CONFIRMED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'CANCELLED' | 'NO_SHOW';
  source: string;
  checkIn: string;
  checkOut: string;
  pax: number;
  ratePerNight: string;
  /** Dòng phòng của đặt phòng ở ô này (kéo thả đổi phòng trên Lịch phòng) */
  reservationRoomId?: string;
}
export interface Grid {
  propertyId: string;
  from: string;
  to: string;
  rooms: GridRoom[];
  /** Bán vượt chưa xếp phòng: hạng → đêm → số phòng */
  overbooked?: Record<string, Record<string, number>>;
  overbookings?: { id: string; code: string; roomTypeId: string | null; rooms: number; checkIn: string; checkOut: string; guest: string }[];
}
export interface Property {
  id: string;
  name: string;
  kind: string;
  businessDate: string;
  shortName?: string | null;
  status?: 'SETUP' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  address?: string | null;
  /** pháp nhân (null = công ty chung) */
  organizationId?: string | null;
}

export interface AuditPreview {
  businessDate: string;
  ready: boolean;
  pendingArrivals: { id: string; code: string; guest: string }[];
  pendingDepartures: { id: string; code: string; guest: string; checkOut: string }[];
  warnings: { kind: string; title: string; items: { id: string; ref: string; text: string; href?: string }[] }[];
  warningCount: number;
}
export interface NightAuditSummary {
  businessDate: string;
  noShows: string[];
  roomChargesPosted: number;
  roomsAvailable: string;
  roomsOccupied: string;
  occupancyPct: number;
  adr: string;
  revpar: string;
  revenueByUsali: Record<string, { net: string; serviceCharge: string; vat: string; gross: string }>;
  paymentsByMethod: Record<string, string>;
  /** excise, levy: Phase 111 (TTĐB, phí thu hộ); chốt ngày cũ không có */
  totals: { net: string; serviceCharge: string; vat: string; gross: string; paid: string; excise?: string; levy?: string };
}
export interface NightAuditRow {
  id: string;
  businessDate: string;
  status: string;
  completedAt: string | null;
  summary: NightAuditSummary | null;
}
export const vnd = (s: string | number) => Number(s).toLocaleString('vi-VN');

export interface PaymentRequest {
  id: string;
  paymentRef: string;
  folioId: string;
  propertyId: string;
  amount: string;
  received: string;
  status: 'PENDING' | 'PARTIAL' | 'PAID' | 'CANCELLED';
  bankBin: string;
  accountNo: string;
  accountName: string;
  qrPayload: string;
  expiresAt: string;
  expired: boolean;
  reservationCode?: string | null;
  /** Phòng chỉ được giữ chờ khoản này: quá hạn là nhả phòng */
  holdsRoom?: boolean;
  /** Đặt phòng của mã này đã huỷ hoặc đã nhả phòng */
  roomReleased?: boolean;
}
/** Gốc của API (bỏ /api) cho socket.io */
export const API_ORIGIN = API_URL.replace(/\/api\/?$/, '');

export interface Me {
  id: string;
  username: string;
  fullName: string;
  roles: { role: string; propertyId: string | null }[];
  /** Quyền chi tiết theo cơ sở (từ vai trò và chức danh) */
  perms?: { propertyId: string | null; codes: string[] }[];
  /** Phase 159: quyền thay có thời hạn đang hiệu lực (chức danh tạm giao) */
  acting?: { id: string; positionCode: string; positionName: string; propertyId: string | null; endsAt: string }[];
}
/** Quyền của tôi (GET /auth/me/access) */
export interface MyAccess {
  username: string;
  fullName: string;
  roles: { role: string; propertyId: string | null }[];
  positions: { propertyId: string | null; code: string; name: string; department: string | null }[];
  perms: { propertyId: string | null; codes: string[] }[];
}
export interface HkRoom {
  id: string;
  number: string;
  roomType: string;
  hkStatus: 'DIRTY' | 'CLEANING' | 'CLEAN' | 'INSPECTED' | 'OUT_OF_ORDER' | 'OUT_OF_SERVICE';
  frontStatus: 'VACANT' | 'OCCUPIED' | 'ARRIVAL' | 'DUE_OUT' | 'DUE_OUT_ARRIVAL' | 'OUT_OF_ORDER';
  guest: string | null;
  assignedTo: { id: string; name: string } | null;
  /** khách vừa trả phòng: dọn gấp */
  turnover?: boolean;
  /** lễ tân báo dọn gấp cho khách sắp nhận */
  rush?: boolean;
  /** Phòng loại Nội bộ (không mở bán): vẫn dọn bình thường */
  houseUse?: boolean;
  /** Yêu cầu của khách đang mở (buồng phòng, kỹ thuật) */
  requests?: { id: string; kind: 'HOUSEKEEPING' | 'MAINTENANCE'; status: 'NEW' | 'ACKNOWLEDGED'; text: string; note: string | null; preferredTime: string | null }[];
  priority: number;
  /** Phase 121: loại việc và điểm công (null = phòng không cần dọn) */
  taskType?: HkTaskType | null;
  credits?: number;
  deepCleanDue?: boolean;
  /** Khách đến hôm nay: giờ đến, VIP, xin nhận sớm (để dọn trước) */
  arrival?: { eta: string | null; vip: boolean; earlyCheckIn: boolean } | null;
  /** Khoá cửa đang lỗi (pin yếu, mất tín hiệu): hiện trên thẻ phòng buồng phòng */
  lockFault?: { kind: string; batteryPct: number | null } | null;
  /** 13/12/2026: phòng vừa trả đã chụp ảnh / quay video kiểm tra từ lúc trả; cơ sở bắt buộc mà chưa kiểm; số lỗi phòng còn đang sửa */
  precleanDone?: boolean;
  precleanRequired?: boolean;
  openDefects?: number;
}
export type HkTaskType = 'CHECKOUT_DIRTY' | 'STAY_OVER' | 'DEEP_CLEAN' | 'VILLA_TURNOVER';
export interface HkCreditWeight { taskType: HkTaskType; label: string; credits: number }
export interface HkAutoAssignPlan {
  businessDate: string;
  rosterMissing: boolean;
  corridorPct: number;
  mean: number;
  spreadPct: number;
  withinCorridor: boolean;
  applied: boolean;
  attendants: { id: string; fullName: string; credits: number; kept: string[]; rooms: { id: string; number: string; taskType: HkTaskType; credits: number }[] }[];
}
export type HotelStatusRoom = Omit<HkRoom, 'priority'> & {
  reservationCode: string | null; reservationId: string | null; inHouse: { adults: number; children: number; checkOut: string } | null;
  /** Phòng vừa trả vừa đến: đặt phòng đang trả */
  departing: { id: string; code: string; guest: string } | null;
  outOfOrderId: string | null;
  /** Cờ trên ô phòng: VIP, còn nợ, thiếu khai báo lưu trú */
  flags?: ('VIP' | 'BALANCE' | 'RESIDENCE')[];
};
export interface HotelStatus {
  propertyId: string;
  businessDate: string;
  summary: {
    total: number; occupied: number; /** Đêm phòng đã bán đêm nay (gồm khách sắp đến) / phòng mở bán không hỏng: hai số của occupancyPct */ sold: number; sellable: number; occupancyPct: number; vacantClean: number; vacantDirty: number; occupiedClean: number; occupiedDirty: number;
    outOfOrder: number; outOfService: number; arrivals: { done: number; due: number }; departures: { done: number; due: number };
    guests: { adults: number; children: number }; arrivalNotReady: number;
  };
  rooms: HotelStatusRoom[];
}
export interface HkBoard {
  propertyId: string;
  businessDate: string;
  /** 13/12/2026: kiểm tra phòng trước khi dọn: OFF | OPTIONAL | REQUIRED */
  precleanMode?: 'OFF' | 'OPTIONAL' | 'REQUIRED';
  summary: { dirty: number; cleaning: number; clean: number; inspected: number; outOfOrder: number };
  rooms: HkRoom[];
}

export type SpaStatus = 'BOOKED' | 'CHECKED_IN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
export interface SpaServiceItem { id: string; code: string; name: string; category: string; durationMin: number; price: string; isActive: boolean; pax?: number; vipOnly?: boolean }
export interface SpaTherapist { id: string; name: string; gender: string | null; isActive: boolean; serviceIds?: string[] }
export interface SpaResource { id: string; name: string; isActive: boolean; kind?: string; capacity?: number; isVip?: boolean }
export interface SpaAppointment {
  id: string;
  serviceId: string;
  therapistId: string;
  resourceId: string;
  start: string;
  end: string;
  status: SpaStatus;
  guestName: string;
  guestPhone: string | null;
  reservationId: string | null;
  listPrice: string;
  discountBp: number;
  discountNote: string | null;
  price: string;
  note: string | null;
  settlement: 'ROOM' | 'SPA' | null;
  folioId: string | null;
  folioStatus: 'OPEN' | 'CLOSED' | null;
  service: { name: string; durationMin: number };
  therapist: { name: string };
  resource: { name: string };
  inHouse: { code: string; propertyId: string; rooms: string[] } | null;
  /** Phase 125: hai lịch cùng pairId là một liệu trình đôi */
  pairId?: string | null;
  requested?: boolean;
  tipAmount?: string;
  tipMethod?: 'CASH' | 'CARD' | 'TRANSFER' | null;
}
export interface SpaDay {
  date: string;
  open: string;
  close: string;
  services: SpaServiceItem[];
  therapists: SpaTherapist[];
  resources: SpaResource[];
  appointments: SpaAppointment[];
  summary: { booked: number; completed: number; revenue: string; cancelled: number };
}
export interface InHouseGuest { reservationId: string; code: string; propertyId: string; propertyName: string; rooms: string[]; guestName: string; checkOut: string; noPost?: boolean }
export interface SpaSlot { time: string; therapistIds: string[]; resources: number }

export interface FnbTable { id: string; name: string; seats: number }
export interface FnbOpenCheck { id: string; number: string; tableId: string | null; covers: number; guestName: string | null; openedAt: string; total: string; pending: number; held?: number }
export interface FnbClosedCheck { id: string; number: string; table: string | null; guestName: string | null; settlement: 'ROOM' | 'DIRECT' | null; settledAt: string; settledBy: string | null; total: string }
export interface FnbOutlet { id: string; code: string; name: string; kind: string; propertyId: string; tables: FnbTable[]; openChecks: FnbOpenCheck[]; closedChecks: FnbClosedCheck[] }
export interface FnbMenuItem { id: string; code: string; name: string; category: string; department: string; price: string; isActive: boolean }
export interface FnbCheckItem { id: string; name: string; department: string; unitPrice: string; quantity: number; note: string | null; course: number; held: boolean; station: string; sentAt: string | null; voidedAt: string | null; voidReason: string | null }
export interface FnbCheck {
  id: string;
  number: string;
  status: 'OPEN' | 'SETTLED' | 'VOID' | 'MERGED';
  covers: number;
  guestName: string | null;
  reservationId: string | null;
  discountBp: number;
  discountNote: string | null;
  settlement: 'ROOM' | 'DIRECT' | null;
  folioId: string | null;
  openedAt: string;
  table: { name: string } | null;
  outlet: { name: string; code: string; propertyId: string };
  inHouse: { code: string; propertyId: string; rooms: string[] } | null;
  splitFromId: string | null;
  mergedIntoId: string | null;
  items: FnbCheckItem[];
  totals: { subtotal: string; discount: string; total: string; departments: { department: string; total: string }[] };
}

export interface ScGrade { id: string; code: string; name: string; coefBp: number }
export interface Employee { id: string; code: string; fullName: string; propertyId: string; department: string; position: string; orgUnit: 'HQ' | 'PROPERTY'; orgLevel: 'EXECUTIVE' | 'MANAGER' | 'HEAD' | 'STAFF'; status: 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'TERMINATED'; siEnrolled?: boolean; startDate: string; endDate: string | null; grade: ScGrade }
/** 14/12: sơ đồ tổ chức GET /org-structure */
export interface OrgPerson { id: string; code: string; fullName: string; position: string; level: Employee['orgLevel']; status: Employee['status']; propertyId: string }
export interface OrgDeptNode { code: string; name: string; heads: OrgPerson[]; staff: OrgPerson[]; total: number }
export interface OrgStructure {
  hq: { total: number; departments: OrgDeptNode[] } | null;
  properties: { id: string; name: string; shortName: string | null; total: number; managers: OrgPerson[]; departments: OrgDeptNode[] }[];
}
export interface ScPeriodRow { id: string; month: string; status: 'DRAFT' | 'APPROVED'; pool: string; collected: string }
export interface ScEntry { id: string; employeeId: string; coefBp: number; workDays: number; kpiBp: number; points: string; amount: string; note: string | null; workMinutes: number; absentDays: number; deptWeightBp: number; tipAmount: string; tipDirect: string; employee: { code: string; fullName: string; department: string; position: string; status: string; grade: { code: string; name: string } } }
export interface ScPeriod extends ScPeriodRow { propertyId: string; basis: 'DAYS' | 'HOURS'; tipCollected: string; tipPool: string; tipDirect: string; retainBp: number; retained: string; totalPoints: string; approvedAt: string | null; approvedBy: string | null; computedAt: string | null; entries: ScEntry[] }

export interface Occupant {
  id: string;
  isPrimary: boolean;
  roomId: string | null;
  room: string | null;
  kind: 'VN' | 'FOREIGN';
  fullName: string;
  gender: string | null;
  genderCode: 'MALE' | 'FEMALE' | 'OTHER' | null;
  dateOfBirth: string;
  dateOfBirthIso: string | null;
  nationality: string;
  idType: 'CCCD' | 'PASSPORT' | 'OTHER' | null;
  idTypeLabel: string | null;
  idNumber: string | null;
  /** số giấy tờ đang che 4 số cuối (thiếu quyền khai báo lưu trú FO.RESIDENCE) */
  idMasked?: boolean;
  address: string | null;
  visaType: string | null;
  entryDate: string;
  entryDateIso: string | null;
  entryPort: string | null;
  declaredAt: string | null;
  declaredBy: string | null;
  /** Phase 105: PENDING chưa khai, EXPORTED đã xuất file chưa khai trên cổng, SUBMITTED_ASM đã khai */
  exportedAt?: string | null;
  status?: 'PENDING' | 'EXPORTED' | 'SUBMITTED_ASM';
  statusLabel?: string;
  missing: string[];
  anonymized: boolean;
}
export interface ResidenceStay {
  id: string;
  code: string;
  guest: string;
  status: string;
  checkIn: string;
  checkOut: string;
  rooms: string[];
  headcount: number;
  occupants: Occupant[];
  short: number;
}
export interface ResidenceReport {
  propertyId: string;
  date: string;
  stays: ResidenceStay[];
  summary: { stays: number; people: number; declared: number; exported?: number; ready: number; incomplete: number; foreign: number };
}
export interface OccupantForm {
  reservation: { id: string; code: string; propertyId: string; status: string; adults: number; children: number };
  rooms: { id: string; number: string }[];
  occupants: Occupant[];
  suggested: Record<string, unknown>[];
}
export interface PrivacyGuest {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  idNumber: string | null;
  nationality: string | null;
  consentAt: string | null;
  anonymizedAt: string | null;
  stays: { code: string; propertyId: string; checkIn: string; checkOut: string; status: string }[];
  active: boolean;
}

export interface SalesAgent {
  id: string;
  code: string;
  name: string;
  kind: 'TA' | 'TO' | 'OTA' | 'CORPORATE';
  taxCode: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  paymentTermDays: number;
  isActive: boolean;
  _count: { contracts: number; reservations: number };
}
export interface SalesContract {
  id: string;
  code: string;
  propertyId: string;
  rateType: 'NET' | 'COMMISSION';
  allotmentKind: AllotmentKindCode;
  commitBp: number | null;
  commitBasis: 'MONTH' | 'CONTRACT';
  penaltyBp: number;
  endedOn: string | null;
  commissionBp: number;
  validFrom: string;
  validTo: string;
  cutoffDays: number;
  isActive: boolean;
  /** Phase 155: tạo khi bật kiểm soát hợp đồng điện tử: chờ hợp đồng điện tử ký đủ */
  econtractRequiredAt?: string | null;
  note: string | null;
  agent: { id: string; code: string; name: string; kind: string };
  rates: { roomTypeId: string; rate: string; roomType: { code: string; name: string; baseRate: string } }[];
  _count: { reservations: number };
}
export interface AllotmentPerformance {
  businessDate: string;
  rows: { contractId: string; code: string; agent: string; isActive: boolean; kind: AllotmentKindCode; commitBp: number | null; commitBasis: 'MONTH' | 'CONTRACT'; cutoffDays: number; contracted: number; picked: number; usedBp: number; guaranteed: number; shortfall: number; amount: string; outstanding: number; releasing: number; nextRelease: string | null }[];
  due: { contractId: string; code: string; agent: string; period: string; amount: string; shortfall: number }[];
}
export interface AllotmentBoard {
  nights: string[];
  contracts: { id: string; code: string; agent: { name: string } }[];
  types: { roomTypeId: string; code: string; name: string; nights: { night: string; free: number; held: number; publicSellable: number; allotted: number; picked: number }[] }[];
}
export interface CommissionRow {
  id: string;
  base: string;
  bp: number;
  amount: string;
  status: 'ACCRUED' | 'PAID' | 'VOID';
  paidRef: string | null;
  accruedAt: string;
  agent: { code: string; name: string };
  reservation: { code: string; agentRef: string | null; checkIn: string; checkOut: string; guest: { fullName: string } };
}

export interface LedgerAccountRow { code: string; name: string; parentCode: string | null; kind: string; normalSide: 'DEBIT' | 'CREDIT'; isPostable: boolean; isCustom: boolean; isActive: boolean }
export interface GlLineRow { id: string; lineNo: number; accountCode: string; debit: string; credit: string; description: string | null; propertyId: string | null; account: { name: string } }
export interface GlEntryRow { id: string; voucherNo: string; voucherType: string; postingDate: string; docDate: string; propertyId: string | null; description: string; counterparty: string | null; source: string; createdBy: string | null; lines: GlLineRow[]; reversedBy: { voucherNo: string } | null; reversalOfId: string | null }
export interface TrialBalance { from: string; to: string; lines: { code: string; name: string; level: number; opening: { debit: string; credit: string }; period: { debit: string; credit: string }; closing: { debit: string; credit: string } }[]; totals: { opening: { debit: string; credit: string }; period: { debit: string; credit: string }; closing: { debit: string; credit: string } } }
export interface LedgerBook { account: { code: string; name: string; normalSide: string }; opening: string; closing: string; total?: number; truncated?: boolean; totals: { debit: string; credit: string }; rows: { date: string; voucherNo: string; entryId: string; description: string; account: string; contra: string[]; debit: string; credit: string; balance: string }[] }
export interface PeriodRow { month: string; status: 'OPEN' | 'CLOSED'; closedAt: string | null; closedBy: string | null; entries: number }

// ---------------------------------------------------------------- công nợ, hoá đơn đầu vào
type DrCr = { debit: string; credit: string };
export interface Supplier { id: string; code: string; name: string; taxCode: string | null; address: string | null; phone: string | null; email: string | null; bankAccount: string | null; paymentTermDays: number; isActive: boolean }
export interface PurchaseInvoiceRow { id: string; supplierId: string; propertyId: string; serial: string; invoiceNo: string; invoiceDate: string; postingDate: string; dueDate: string; description: string; expenseAccount: string; usaliDept: string | null; net: string; vatRateBp: number | null; vat: string; total: string; status: 'POSTED' | 'CANCELLED'; cancelReason: string | null; supplier: { code: string; name: string; taxCode: string | null }; matchStatus?: PurchaseMatchStatus; taxDeductibility?: 'NOT_REQUIRED' | 'PENDING_PAYMENT' | 'DEDUCTIBLE' | 'NON_DEDUCTIBLE_TAX_ADJUSTMENT'; nonCashPaymentRef?: string | null; paidMethod?: string | null; paidAt?: string | null; paidVoucherNo?: string | null; paidVoucherPropertyId?: string | null }
/**
 * Khung Trả nhà cung cấp: vị thế công nợ so với sổ cái, hoá đơn chưa trả để tích, chứng từ chi có thể đứng tên khi ghi nhận hoá đơn đã trả.
 * unlinked = tổng hoá đơn chưa trả + tiền giữ lại của hoá đơn đã trả − số còn phải trả trên sổ cái: dương là có tiền đã trả chưa gắn hoá đơn.
 */
export interface SupplierPayables {
  supplier: { id: string; code: string; name: string; bankAccount: string | null; paymentTermDays: number };
  /** Số dư sổ cái, tổng hoá đơn chưa trả, công nợ không có hoá đơn: tính toàn công ty; null khi người xem chỉ có quyền ở một cơ sở */
  ledgerBalance: string | null;
  unpaidTotal: string | null;
  retentionOnPaid: string | null;
  unbilled: string | null;
  /** Tiền đã trả (hoặc đã giảm nợ) chưa gắn hoá đơn nào, toàn công ty; không âm */
  unlinked: string;
  threshold: string;
  /** Tổng số hoá đơn chưa trả theo cơ sở đang lọc; lớn hơn invoices.length là danh sách đã bị cắt */
  invoiceCount: number;
  invoices: { id: string; serial: string; invoiceNo: string; invoiceDate: string; dueDate: string; propertyId: string; description: string; total: string; vat: string; retention: string; payable: string; needsNonCash: boolean; blocked: string | null }[];
  payments: { entryId: string; voucherNo: string; date: string; propertyId: string | null; method: 'CASH' | 'BANK'; description: string; amount: string; remainder: string }[];
}
/** Phase 49: đối chiếu 3 chiều đơn mua / phiếu nhập / hoá đơn */
export type PurchaseMatchStatus = 'NOT_APPLICABLE' | 'MATCHED' | 'VARIANCE' | 'VARIANCE_APPROVED';
export interface MatchInvoice extends PurchaseInvoiceRow { purchaseOrder: { orderNo: string } | null; readyForPayment: boolean; varianceApprovedBy: string | null; varianceApprovedAt: string | null; varianceReason: string | null; createdBy: string | null; matchDetail: { reasons: string[]; expectedNet: string; invoiceNet: string; amountVar: string; lines: { item: string; poQty: string; grnQty: string; invQty: string; poPrice: string; invPrice: string; priceVarBp: number; flags: string[] }[]; tolerance: { priceBp: number; qtyBp: number; amountVnd: string } } | null }
export interface PartnerBalances { account: { code: string; name: string }; lines: { partnerType: string; partnerId: string | null; code: string; name: string; opening: DrCr; period: DrCr; closing: DrCr }[]; totals: { opening: DrCr; period: DrCr; closing: DrCr } }
export interface PartnerLedger { account: { code: string; name: string; normalSide: string }; partner: { partnerType: string; partnerId: string | null; name: string | null }; opening: string; closing: string; total?: number; truncated?: boolean; totals: DrCr; rows: { date: string; voucherNo: string; description: string; contra: string[]; debit: string; credit: string; balance: string }[] }
export interface AgingRow { partnerType: string; partnerId: string | null; code: string; name: string; termDays: number; balance: string; advance: string; current: string; d1_30: string; d31_60: string; d61_90: string; over90: string }
export interface Aging { account: { code: string; name: string }; asOf: string; rows: AgingRow[]; total: Record<string, string> }
export interface B01Report { asOf: string; openingDate: string; lines: { code: string; name: string; level: number; value: string; opening: string }[]; check: { assets: string; sources: string; balanced: boolean; openingBalanced: boolean }; unmapped: { account: string; balance: string }[] }
export interface B02Report { from: string; to: string; prior: { from: string; to: string }; lines: { code: string; name: string; level: number; value: string; prior: string }[] }
export interface VatPreview { period: string; from: string; to: string; rows: Record<string, string>; reducedRateAppendix: { rate: number; value: string; tax: string; reduction: string }[]; previous: { period: string; carryForward: string } | null; reconciliation: { outputLedger: string; outputReturn: string; inputLedger: string; inputReturn: string }; nonCashAdjustment?: { invoices: number; vat: string }; blockers: string[]; warnings: string[]; filed: { status: 'FILED' | 'REVOKED'; filedAt: string; filedBy: string; offsetEntryId: string | null } | null }
export interface VatReturnRow { period: string; status: 'FILED' | 'REVOKED'; payable: string; carryForward: string; filedAt: string; filedBy: string; revokeReason: string | null }

export interface Dashboard {
  propertyId: string;
  name: string;
  businessDate: string;
  days: number;
  rooms: number;
  activity: { newBookings: number; newRoomNights: number; newValue: string; cancellations: number; noShows: number; lostValue: string; waitlist: number; fullDays: number; firstFullDay: string | null };
  today: { occupied: number; available: number; occupancy: number; adr: string; revpar: string; revenue: string; arrivals: number; arrivalsDone: number; departures: number; departuresDone: number; guests: number };
  period: { from: string; to: string; occupancy: number; roomNights: number; revenue: string; adr: string; revpar: string };
  forecast: { date: string; available: number; occupied: number; occupancy: number; revenue: string; adr: string }[];
  roomTypes: { code: string; name: string; rooms: number; occupancy: number; roomNights: number; revenue: string }[];
  sources: { source: string; roomNights: number; share: number; revenue: string }[];
}

export type ReservationStatus = 'WAITLIST' | 'TENTATIVE' | 'CONFIRMED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'CANCELLED' | 'NO_SHOW';
export interface ReservationRow {
  id: string; code: string; status: ReservationStatus; channel: string; segment: string | null; agent: string | null; agentId: string | null; agentRef: string | null;
  guest: string; nationality: string | null; checkIn: string; checkOut: string; nights: number; adults: number; children: number;
  rooms: { number: string; type: string }[]; adr: string; roomTotal: string; balance: string; createdAt: string; createdBy: string | null;
  /** Chờ xác nhận: hạn giữ chỗ, lý do */
  optionUntil?: string | null; tentativeReason?: string | null;
}
export interface ReservationList { total: number; page: number; size: number; rows: ReservationRow[] }
/** Phiếu đăng ký lưu trú theo đoàn; guests: null = dòng trống cho khách tự ghi */
export interface GroupRegistration {
  propertyId: string; event: { id: string; code: string; name: string; contactName: string; contactPhone: string | null } | null; agent: string | null;
  codes: string[]; agentRefs: string[]; checkIn: string; checkOut: string; mixedDates: boolean; adults: number; children: number; mealPlan: MealPlan | null;
  rooms: { reservationId: string; code: string; room: string | null; roomType: string; checkIn: string; checkOut: string; ratePerNight: string; guests: ({ fullName: string; nationality: string | null } | null)[] }[];
}
export interface ReservationOverview {
  id: string; code: string; status: ReservationStatus; channel: string; segment: string | null; note: string | null; specialRequest: string | null; cancelReason: string | null;
  cancelNo: string | null; cancelledAt: string | null; cancelledBy: string | null; copiedFromId: string | null;
  arrival: ArrivalInfo;
  waitlist: { roomType: { id: string; code: string; name: string } | null; rooms: number } | null;
  /** Bán vượt chưa xếp phòng (giá đã chốt khi nhận) */
  overbook?: { rate: string } | null;
  walk?: { at: string; to: string | null; compensation: string } | null;
  /** Chờ xác nhận: hạn giữ chỗ, lý do; online = giữ phòng online / chờ cọc 15 phút */
  tentative?: { optionUntil: string | null; reason: string | null; online: boolean; expired: boolean } | null;
  confirmedAt?: string | null; confirmedBy?: string | null;
  sharers: { id: string; fullName: string; nationality: string; folioId: string | null; leftAt: string | null; room: string | null }[];
  agentRef: string | null; agent: { id: string; code: string; name: string } | null; contract: { id: string; code: string } | null; event: { id: string; code: string; name: string } | null;
  ratePlan: { id: string; code: string; name: string; mealPlan: MealPlan; refundable?: boolean; cancelFreeDays?: number; cancelFeeNights?: number; noShowFeeNights?: number } | null; mealPlan: MealPlan; noPost: boolean; otaCollect?: boolean; roomChargeLimit?: string | null; houseUse?: boolean;
  property: { id: string; name: string; businessDate: string };
  checkIn: string; checkOut: string; nights: number; adults: number; children: number; createdAt: string; createdBy: string | null;
  guest: { id: string; fullName: string; phone: string | null; email: string | null; nationality: string | null; hasIdDocument: boolean; vip: string | null; tags: string[]; preferences: string | null; blacklisted: boolean; blacklistReason: string | null; history?: { stays: number; nights: number; properties: number; lastStay: { checkOut: string; property: string } | null; lifetimeSpend: string; ltvNet?: string; suggestedTier?: string | null; tierReason?: string | null; allergies?: GuestPref[]; preferences?: GuestPref[] } };
  rooms: { id: string; roomId: string; number: string; hkStatus: string; type: { code: string; name: string }; ratePerNight: string; extraBeds: number; extraBedRate: string; nights: { date: string; room: string }[]; segments?: { room: string; from: string; to: string }[] }[];
  roomTotal: string; balance: string; deposit: string; checkedOutAt: string | null;
  /** Đêm chưa ghi tiền phòng nếu trả phòng lúc này (khách đi trước kiểm toán đêm) */
  pendingNights?: { date: string; amount: string }[];
  folios: { id: string; label: string; status: 'OPEN' | 'CLOSED'; /** lý do folio điều chỉnh sau trả phòng */ adjustment?: string | null; balance: string }[];
  /** Rà giao diện 13/12: đã xuất hoá đơn điện tử cho lượt ở */
  einvoiced?: boolean;
  actions: { checkIn: boolean; checkOut: boolean; undoCheckOut: boolean; edit: boolean; moveRoom: boolean; changeDates: boolean; cancel: boolean; noShow: boolean; reinstate: boolean; copy: boolean; confirmWaitlist: boolean; share: boolean; extraBed: boolean; assignOverbook?: boolean; walk?: boolean; confirm?: boolean; changeOption?: boolean };
}
export interface OverbookBoard { propertyId: string; from: string; to: string; noShowCap?: boolean; walkPlanSisters?: number; roomTypes: { id: string; code: string; name: string; rooms: number; cap: number; nights: { date: string; limit: number; used: number; left: number; expectedNoShow?: number | null; cushion?: number | null; effectiveLimit?: number }[] }[] }
/** Phase 118: cụm và thứ tự cơ sở chị em nhận khách khi chuyển khách */
export interface WalkPlan { propertyId: string; cluster: string | null; sisters: { propertyId: string; name: string; rank: number; note: string | null; updatedBy: string; updatedAt: string }[]; candidates: { propertyId: string; name: string; cluster: string | null }[] }
export interface OverbookReport { pending: { id: string; code: string; checkIn: string; checkOut: string; roomType: string | null; rooms: number }[]; walks: { id: string; code: string; checkIn: string; walkedAt: string; walkedTo: string | null; compensation: string; reason: string | null; by: string | null }[]; totalCompensation: string }
export interface ArrivalInfo { eta: string | null; etd: string | null; arrivalFlight: string | null; departureFlight: string | null; pickup: boolean; dropoff: boolean; earlyCheckIn?: boolean }
export interface WaitlistRow { id: string; code: string; guest: string; checkIn: string; checkOut: string; adults: number; children: number; channel: string; note: string | null; roomType: { id: string; code: string; name: string } | null; rooms: number; available: number; canConfirm: boolean; createdAt: string }
export interface AvailabilityRoom { id: string; number: string; kind: string; hkStatus: string }
export interface Availability { propertyId: string; from: string; to: string; nights: number; roomTypes: { id: string; code: string; name: string; maxAdults: number; maxChildren?: number | null; houseUse?: boolean; baseRate: string; totalRooms: number; available: number; rooms: AvailabilityRoom[] }[] }
export interface BookingSourceRow { id: string; name: string; kind: 'DIRECT' | 'WALK_IN' | 'OTA' | 'AGENT' | 'OTHER'; defaultSegment: string | null; isActive: boolean; sortOrder: number }
export interface BookingCatalog { propertyId: string; sources: BookingSourceRow[]; segments: { id: string; name: string; isActive: boolean; sortOrder: number }[]; agents: { id: string; code: string; name: string; kind: string }[] }
export interface Production {
  propertyId: string; from: string; to: string; by: string; days: number; pickupSince: string;
  total: { roomNights: number; revenue: string; adr: string; bookings: number };
  rows: { key: string; bookings: number; roomNights: number; revenue: string; adr: string; share: number; pickupNights: number; pickupRevenue: string }[];
}
export interface Movements {
  propertyId: string; date: string; businessDate: string;
  summary: { arrivals: number; arrivalsCheckedIn: number; noShows: number; departures: number; departuresCheckedOut: number; stayovers: number; guestsTonight: number };
  arrivals: MovementRow[]; departures: MovementRow[]; stayovers: MovementRow[];
}
export interface MovementRow { id: string; code: string; status: ReservationStatus; channel: string; guest: string; nationality: string | null; checkIn: string; checkOut: string; nights: number; adults: number; children: number; rooms: string[]; agent: string | null; agentRef: string | null; event: string | null; note: string | null; eta: string | null; etd: string | null; arrivalFlight: string | null; departureFlight: string | null; pickup: boolean; dropoff: boolean; mealPlan: MealPlan; overbooked?: boolean; roomStatus: { number: string; hkStatus: HkStatus; ready: boolean; rushRequestedAt?: string | null }[]; /** khách đi đang ở: số dư folio (dương = còn nợ); chỉ có khi vai trò được xem tiền */ balance?: string; departureCheck?: { number: string; checkedAt: string | null; by: string | null; note: string | null; result?: 'NO_CONSUMPTION' | 'CHARGED' | null; photoId?: string | null; requestedAt?: string | null }[] }
export interface FolioDetail {
  id: string; label: string; status: 'OPEN' | 'CLOSED';
  lines: { id: string; businessDate: string; type: string; department: string; description: string; quantity: number; gross: string; nightAuditId: string | null; reversalOfId: string | null; cancelled: boolean; net?: string; serviceCharge?: string; vat?: string; vatBp?: number; excise?: string; levy?: string }[];
  payments: { id: string; businessDate: string; method: string; amount: string; reference: string | null; nightAuditId: string | null; reversalOfId: string | null; isDeposit: boolean; cancelled: boolean; currency?: string; foreignAmount?: string | null; exchangeRate?: string | null }[];
  totals: { gross: string; paid: string; balance: string };
  einvoice?: { einvoiceStatus: 'NOT_ISSUED' | 'ISSUED' | 'ADJUSTED' | 'CANCELLED'; pending: boolean; einvoiceSerial: string | null; einvoiceNumber: number | null; einvoiceIssuedAt: string | null; einvoiceLookupCode?: string | null; einvoiceLookupUrl?: string | null };
  /** Đơn vị nhận công nợ (khoản chuyển công nợ còn hiệu lực gần nhất), in trên folio giao khách */
  billTo?: { name: string; taxCode: string | null; address: string | null } | null;
}
/** Nhật ký in folio: số lần đã in bản chốt */
export interface FolioPrints { final: boolean; finalPrints: number; last: { at: string; actor: string | null } | null }

export interface GuestRow { id: string; fullName: string; phone: string | null; email: string | null; nationality: string | null; vip: string | null; tags: string[]; blacklisted: boolean; stays: number; nights: number; revenue: string; lastStay: string | null; nextStay: string | null }
export interface GuestDuplicate { id: string; fullName: string; phone: string | null; email: string | null; reasons: ('PHONE' | 'EMAIL' | 'ID' | 'NAME_DOB' | 'NAME')[]; reservations: string[] }
export interface GuestDetail {
  id: string; fullName: string; phone: string | null; email: string | null; nationality: string | null; idType: string | null; idNumber: string | null; /** số giấy tờ bị che (luôn che khi mở hồ sơ, Phase 62) */ idMasked?: boolean; /** có quyền bấm xem đầy đủ (FO.GUEST.PII) */ canRevealPii?: boolean; dateOfBirth: string | null; gender: 'MALE' | 'FEMALE' | 'OTHER' | null; address: string | null;
  consentAt: string | null; anonymizedAt: string | null; createdAt: string; vip: string | null; tags: string[]; preferences: string | null; notes: string | null; blacklisted: boolean; blacklistReason: string | null; mergedAt: string | null;
  stats: { stays: number; nights: number; revenue: string; lastStay: string | null; nextStay: string | null };
  reservations: { id: string; code: string; propertyId: string; status: string; checkIn: string; checkOut: string; adults: number; children: number; channel: string; rooms: string[] }[];
  mergedFrom: { id: string; fullName: string; mergedAt: string }[];
  mergedInto: { id: string; fullName: string } | null;
  duplicates: GuestDuplicate[];
  /** Phase 112: hồ sơ hợp nhất toàn chuỗi (null khi đã ẩn danh) */
  golden?: GoldenProfile | null;
  canEditPrefs?: boolean;
}
/** Phase 112: một sở thích / dị ứng có cấu trúc, dùng chung toàn chuỗi */
export interface GuestPref { id: string; category: string; value: string; note: string | null; createdAt?: string; createdBy?: string }
export interface GoldenProfile {
  stays: number; nights: number; properties: { id: string; name: string; stays: number; nights: number }[];
  firstStay: string | null; lastStay: { checkOut: string; property: string } | null; nextStay: string | null;
  ltv: { room: string; fnb: string; spa: string; other: string; net: string; gross: string }; adr: string | null;
  vip: string | null; suggestedTier: string | null; tierReason: string | null; allergies: GuestPref[]; preferences: GuestPref[];
}
export interface DuplicateCluster { reasons: GuestDuplicate['reasons']; guests: { id: string; fullName: string; phone: string | null; email: string | null; nationality: string | null; createdAt: string; stays: number; lastStay: string | null }[] }
export interface ShiftTotals { byMethod: Record<string, { amount: string; count: number }>; cashIn: string; total: string; expectedCash: string }
export interface CashierShift { id: string; propertyId: string; outletId: string | null; username: string; fullName: string | null; businessDate: string; openedAt: string; openingFloat: string; closedAt: string | null; countedCash: string | null; expectedCash: string; variance: string | null; note: string | null; totals: ShiftTotals }

// ---------------------------------------------------------------- giá và dịch vụ
export type MealPlan = 'RO' | 'BB' | 'HB' | 'FB';
export interface RatePlanPrice { id: string; ratePlanId: string; roomTypeId: string; fromDate: string; toDate: string; price: string }
export interface RatePlanPackage { id: string; ratePlanId: string; department: string; name: string; adultAmount: string; childAmount: string; perStay?: boolean; deliveryPropertyId?: string | null; entitlementQty?: number }
export interface RatePlan { id: string; propertyId: string; code: string; name: string; mealPlan: MealPlan; refundable: boolean; description: string | null; isActive: boolean; sort: number; cancelFreeDays: number; cancelFeeNights: number; noShowFeeNights: number; archivedAt?: string | null; prices: RatePlanPrice[]; packages: RatePlanPackage[] }
export interface RateQuote { ratePlan: { id: string; code: string; name: string; mealPlan: MealPlan; refundable: boolean } | null; nights: { night: string; rate: string; baseRate?: string; discount?: string; floorApplied?: boolean }[]; total: string; average: string; packages: RatePlanPackage[]; promotions?: { code: string; name: string; stackable: boolean; priority: number }[]; floor?: string | null }
/** Mã khuyến mãi giá phòng (Phase 33) */
export interface RatePromotion { id: string; propertyId: string; code: string; name: string; kind: 'PERCENT' | 'AMOUNT'; valueBp: number; amount: string; stackable: boolean; priority: number; stayFrom: string | null; stayTo: string | null; minNights: number; isActive: boolean; archivedAt: string | null; redemptionRule?: string; validFrom?: string | null; validTo?: string | null; applicablePropertyIds?: string[] }
export interface ExchangeRateRow { currency: string; date: string; rate: string; createdBy: string | null }
export interface SpecialService { id: string; propertyId: string; code: string; name: string; price: string; department: string; forHousekeeping: boolean; isActive: boolean }
export type ReservationServiceStatus = 'PENDING' | 'DONE' | 'CANCELLED';
export interface ReservationServiceRow { id: string; reservationId: string; serviceId: string; serviceDate: string; quantity: number; note: string | null; status: ReservationServiceStatus; doneBy: string | null; doneAt: string | null; folioLineId: string | null; createdBy: string | null; service: SpecialService }
export interface ServiceTasks { date: string; tasks: (ReservationServiceRow & { reservation: { id: string; code: string; status: ReservationStatus; guest: { fullName: string }; rooms: { room: { number: string } }[] } })[] }
export type LostItemStatus = 'HELD' | 'SEALED_IN_SAFE' | 'RETURNED' | 'SHIPPED' | 'DISPOSED';
/** Phase 149: một bước trong chuỗi giao nhận (chỉ thêm) */
export interface LostItemEvent { id: string; itemId: string; kind: string; stage: string | null; location: string | null; note: string | null; actor: string; at: string }
export interface LostItem {
  id: string; itemNo: string; propertyId: string; foundAt: string; location: string; roomNumber: string | null; description: string; foundBy: string; storedAt: string | null; status: LostItemStatus; guestName: string | null; returnedTo: string | null; closedAt: string | null; closeNote: string | null;
  category?: string; estimatedValue?: string | null; highValue?: boolean; foundByUser?: string | null; reservationId?: string | null; matchKind?: string | null;
  sealNo?: string | null; sealedAt?: string | null; sealedBy?: string | null; recipientIdType?: string | null; recipientIdLast4?: string | null; releasedBy?: string | null;
  carrier?: string | null; trackingNo?: string | null; disposalMethod?: string | null; disposalRef?: string | null;
  photoStages?: string[]; photos?: { id: string; stage: string | null; at: string; actor: string }[]; events?: LostItemEvent[];
  match?: { reservationId: string; code: string; guestName: string; checkIn: string; checkOut: string; kind: string | null } | null;
  sealOverdue?: boolean;
}

// ---------------------------------------------------------------- Kho và mua hàng
export type StockGroup = 'BEVERAGE' | 'FOOD' | 'AMENITY' | 'MINIBAR' | 'SPA' | 'CLEANING' | 'ENGINEERING' | 'OFFICE' | 'OTHER';
export interface StockItem { id: string; code: string; name: string; unit: string; group: StockGroup; inventoryAccount: string; expenseAccount: string; reorderLevel: string | null; perishable?: boolean; transitLeadDays?: number | null; isActive: boolean }
export interface Warehouse { id: string; code: string; propertyId: string; name: string; usaliDept: string | null; isActive: boolean }
export interface StockBalanceRow { warehouseId: string; warehouse: { code: string; name: string; propertyId: string }; item: { id: string; code: string; name: string; unit: string; group: StockGroup; reorderLevel: string | null }; qty: string; value: string; avgCost: string; low: boolean }
export type StockDocType = 'RECEIPT' | 'ISSUE' | 'TRANSFER' | 'COUNT';
export interface StockDocRow { id: string; docNo: string; type: StockDocType; propertyId: string; warehouseId: string; toWarehouseId: string | null; docDate: string; description: string; net: string; vat: string; status: 'POSTED' | 'CANCELLED'; supplier: { code: string; name: string } | null; _count: { lines: number }; createdBy: string | null }
export interface StockDocDetail extends Omit<StockDocRow, '_count' | 'supplier'> {
  supplier: { code: string; name: string; taxCode: string | null } | null;
  purchaseOrder: { id: string; orderNo: string } | null;
  payMethod: string | null; invoiceSerial: string | null; invoiceNo: string | null; invoiceDate: string | null; vatRateBp: number | null; expenseAccount: string | null; usaliDept: string | null; cancelReason: string | null; createdAt: string;
  voucherNo: string | null; cancelVoucherNo: string | null; warehouse: { code: string; name: string } | null; toWarehouse: { code: string; name: string } | null;
  lines: { id: string; lineNo: number; itemId: string; qty: string; unitCost: string; amount: string; systemQty: string | null; countedQty: string | null; item: { code: string; name: string; unit: string } }[];
}
export interface StockCard { warehouse: { id: string; code: string; name: string }; item: StockItem; opening: { qty: string; value: string }; moves: { id: string; moveDate: string; qty: string; value: string; balanceQty: string; balanceValue: string; doc: { docNo: string; type: StockDocType; description: string; status: string } }[] }
export type PurchaseRequestStatus = 'SUBMITTED' | 'BUDGET_OVERRIDE_REQUIRED' | 'APPROVED' | 'REJECTED' | 'ORDERED' | 'CANCELLED';
/** Phase 113: ảnh chụp lần kiểm ngân sách (tiền dạng chuỗi) */
export interface BudgetCheckSnapshot { at: string; configured: boolean; ok: boolean; needed: string; unpricedLines?: number; positions: { periodKind: 'MONTH' | 'QUARTER'; periodStart: string; amount: string; actual: string; committed: string; available: string; over: boolean }[] }
export interface PurchaseQuoteRow { id: string; supplierId: string; total: string; validUntil: string | null; reference: string | null; note: string | null; createdBy: string; createdAt: string; supplier: { code: string; name: string } }
export interface PurchaseRequestRow { id: string; requestNo: string; propertyId: string; department: string; neededBy: string | null; note: string | null; status: PurchaseRequestStatus; requestedBy: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null; createdAt: string; estTotal?: string; budgetCheck?: BudgetCheckSnapshot | null; budgetOverrideBy?: string | null; budgetOverrideReason?: string | null; quotes?: PurchaseQuoteRow[]; lines: { id: string; itemId: string; qty: string; estPrice: string | null; note: string | null; specStatus?: 'ON_SPEC' | 'OFF_SPEC' | 'NOT_GOVERNED' }[]; orders: { id: string; orderNo: string; status: string }[]; capexProjectId?: string | null; offSpecLines?: number; offSpecReason?: string | null; offSpecWaivedBy?: string | null }
export type PurchaseOrderStatus = 'OPEN' | 'PARTIAL' | 'RECEIVED' | 'CANCELLED';
export interface PurchaseOrderRow { id: string; orderNo: string; propertyId: string; supplierId: string; warehouseId: string; requestId: string | null; expectedDate: string | null; vatRateBp: number | null; note: string | null; status: PurchaseOrderStatus; createdBy: string; createdAt: string; budgetOverrideReason?: string | null; rfqQuoteCount?: number | null; rfqJustification?: string | null; soleSourceExceptionId?: string | null; supplier: { code: string; name: string }; request: { requestNo: string } | null; lines: { id: string; itemId: string; qty: string; unitPrice: string; receivedQty: string }[] }
/** Phase 113: bảng ngân sách theo bộ phận của một cơ sở */
export interface BudgetView { envelopeId: string; periodStart: string; periodEnd: string; amount: string; actual: string; committed: string; available: string; usedPct: number | null; detail: { receipts: string; invoices: string; openOrders: string; approvedRequests: string } }
export interface BudgetBoard { propertyId: string; on: string; month: { start: string; end: string }; quarter: { start: string; end: string }; heldRequests: number; rows: { department: string; label: string; month: BudgetView | null; quarter: BudgetView | null }[] }
/** Phase 115: ngoại lệ mua một nguồn, điểm nhà cung cấp */
export type SoleSourceStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'USED';
export interface SoleSourceRow { id: string; propertyId: string; supplierId: string; requestId: string | null; maxAmount: string; reason: string; status: SoleSourceStatus; requestedBy: string; requestedAt: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null; supplier: { code: string; name: string }; orders: { id: string; orderNo: string; status: string }[] }
export interface VendorScoreRow { supplierId: string; code: string; name: string; isActive: boolean; deliveries: number; onTime: number; receipts: number; qualityPass: number; invoices: number; priceMatched: number; rejectedQty: string; score: number | null; onTimePct: number | null; qualityPct: number | null; priceStabilityPct: number | null; underperforming: boolean; enoughData: boolean }
export interface VendorScorecard { propertyId: string | null; days: number; threshold: number; minReceipts: number; weights: { onTime: number; quality: number; price: number }; rfq: { threshold: string; minQuotes: number; splitWindowDays: number }; rows: VendorScoreRow[] }

// ---------------------------------------------------------------- công nợ phải thu, báo cáo
export interface ArAccount { id: string; code: string; name: string; kind: string; taxCode: string | null; email: string | null; billingEmail: string | null; phone: string | null; address: string | null; isActive: boolean; paymentTermDays: number; creditLimit: string | null; outstanding: string; overdue: string; openInvoices: number; unapplied: string; available: string | null; billingCurrency: string }
export interface ArInvoiceRow { id: string; invoiceNo: string; propertyId: string; agentId: string; folioId: string; reservationId: string | null; guestName: string | null; issueDate: string; dueDate: string; amount: string; status: 'OPEN' | 'PAID' | 'VOID'; paid: string; open: string; agent: { code: string; name: string }; allocations: { id: string; amount: string; foreignAmount: string | null; fxDiff: string; receipt: { receiptNo: string; date: string } }[]; currency: string; foreignAmount: string | null; invoicedFxRate: string | null; bookedFxRate: string | null; foreignOpen: string | null }
export interface ArReceiptRow { id: string; receiptNo: string; agentId: string; propertyId: string | null; date: string; method: 'CASH' | 'BANK'; amount: string; description: string | null; createdBy: string | null; applied: string; unapplied: string; agent: { code: string; name: string }; allocations: { id: string; amount: string; receiptAmount: string | null; foreignAmount: string | null; fxDiff: string; unappliedAt: string | null; invoice: { invoiceNo: string } }[]; currency: string; foreignAmount: string | null; settledFxRate: string | null; foreignUnapplied: string | null; /** phiếu đã huỷ: chứng từ đảo trên sổ cái */ cancelled: { voucherNo: string; date: string; by: string | null } | null; /** chứng từ đã đảo nhưng còn dòng cấn trừ hiệu lực (đảo ở màn Kế toán trước đây): cần hoàn tất huỷ */ needsUnapply: boolean }
/** Khoản thu đối tác ghi ở màn Kế toán theo cách cũ, chưa có phiếu thu công nợ */
export interface ArUnlinkedReceipt { glEntryId: string; voucherNo: string; date: string; propertyId: string | null; agentId: string; method: 'CASH' | 'BANK'; amount: string; description: string; createdBy: string | null; agent: { id: string; code: string; name: string } }
export interface ArFxRevaluation { asOf: string; realizedYtd: string; rows: { kind: 'INVOICE' | 'RECEIPT'; id: string; no: string; agent: string; propertyId: string | null; date: string; currency: string; bookRate: string; openForeign: string; openVnd: string; closingRate: string | null; revaluedVnd: string | null; diff: string | null }[]; totals: { currency: string; closingRate: string | null; rateDate: string | null; gain: string; loss: string; missingRate: boolean }[] }
export interface ArStatement { agent: { id: string; code: string; name: string; taxCode: string | null; address: string | null; billingEmail: string | null }; from: string; to: string; opening: string; closing: string; outstanding: string; totals: { debit: string; credit: string }; lines: { date: string; no: string; description: string; dueDate: string | null; debit: string; credit: string; balance: string }[] }
export interface CityLedgerQueue { businessDate: string; items: { folioId: string; label: string; balance: string; reservation: { id: string; code: string; checkOut: string; agentRef: string | null; guest: string; rooms: string[] }; agent: { id: string; code: string; name: string } | null }[]; agents: { id: string; code: string; name: string; available: string | null }[] }
export interface ReportDef { key: string; group: string; title: string; description: string; params: ('property' | 'date' | 'range' | 'asOf')[]; needsProperty: boolean }
export interface ReportColumn { key: string; label: string; type?: 'text' | 'money' | 'int' | 'date' | 'percent' }
export interface ReportResult { key: string; title: string; subtitle?: string; columns: ReportColumn[]; rows: Record<string, string | number | null>[]; totals?: Record<string, string | number | null> | null; params: { pid: string | null; date: string; from: string; to: string } }
export type AssetKind = 'FIXED_TANGIBLE' | 'FIXED_INTANGIBLE' | 'TOOL' | 'PREPAID';
export type AssetStatus = 'ACTIVE' | 'FULLY_DEPRECIATED' | 'DISPOSED';
export interface AssetRow { id: string; code: string; name: string; kind: AssetKind; propertyId: string; usaliDept: string | null; location: string | null; assetAccount: string; accumAccount: string | null; expenseAccount: string; cost: string; openingAccum: string; months: number; startMonth: string; acquiredOn: string; source: string; status: AssetStatus; disposedOn: string | null; note: string | null; accumulated: string; bookValue: string; monthsPosted: number; lastPeriod: string | null; category?: string | null; roomId?: string | null; serialNo?: string | null; warrantyExpiresAt?: string | null }
export interface DepreciationPreview { period: string; postingDate: string; total: string; lines: { assetId: string; code: string; name: string; propertyId: string; amount: string; skip?: string }[] }
export interface DepreciationRun { id: string; voucherNo: string; propertyId: string | null; postingDate: string; period: string | null; total: string; reversedBy: string | null; createdBy: string | null }
export interface JournalTemplateLine { account: string; side: 'D' | 'C'; amount: string; usaliDept?: string; propertyId?: string; description?: string }
export interface JournalTemplateRow { id: string; code: string; name: string; voucherType: string; propertyId: string | null; description: string; lines: JournalTemplateLine[]; isActive: boolean }
export type AllocationBasis = 'FIXED' | 'ROOMS' | 'REVENUE';
export interface AllocationRuleRow { id: string; code: string; name: string; account: string; basis: AllocationBasis; shares: { propertyId: string; percent: number }[] | null; targets: string[]; isActive: boolean }
export interface AllocationPreview { rule: string; period: string; postingDate: string; amount: string; totalWeight: string; shares: { propertyId: string; weight: string; amount: string }[] }
export interface JournalHistoryRow { id: string; voucherNo: string; source: 'TEMPLATE' | 'ALLOC'; refId: string | null; propertyId: string | null; postingDate: string; description: string; total: string; reversedBy: string | null }
export interface WorkShift { id: string; code: string; propertyId: string; name: string; startTime: string; endTime: string; breakMinutes: number; workDays: string; isActive: boolean }
export interface Allowance { code: string; name: string; amount: string; taxable: boolean; perDay?: boolean }
export interface EmploymentContract { id: string; contractNo: string; type: 'PROBATION' | 'FIXED_TERM' | 'INDEFINITE' | 'SEASONAL'; startDate: string; endDate: string | null; baseSalary: string; insuranceSalary: string; allowances: Allowance[]; workDaysPerMonth: number; payBasis?: 'MONTHLY' | 'DAILY'; status: 'ACTIVE' | 'ENDED'; note: string | null }
export interface EmployeeProfile extends Employee { propertyId: string; phone: string | null; userId: string | null; gender: string | null; birthDate: string | null; idNumber: string | null; idIssuedOn: string | null; address: string | null; email: string | null; taxCode: string | null; insuranceNo: string | null; bankName: string | null; bankAccount: string | null; dependents: number; contracts: EmploymentContract[]; /** CCCD, MST, BHXH, số tài khoản đang che (thiếu quyền HR.EMPLOYEE.PII) */ piiMasked?: boolean }
export interface RosterView { from: string; to: string; shifts: WorkShift[]; employees: { id: string; code: string; fullName: string; department: string; position: string }[]; cells: { employeeId: string; date: string; kind: 'SHIFT' | 'OFF'; shiftId: string | null }[]; leaves: { employeeId: string; typeCode: string; fromDate: string; toDate: string; halfDay: boolean }[] }
export interface AttendanceRow { status: 'PRESENT' | 'ABSENT' | 'LEAVE' | 'OFF'; checkIn: string | null; checkOut: string | null; workedMinutes: number; lateMinutes: number; earlyMinutes: number; otMinutes: number; workDays: string; source: string; note: string | null; code?: string | null }
export interface DailyAttendance { date: string; locked: boolean; rows: { employee: { id: string; code: string; fullName: string; department: string }; roster: { kind: 'SHIFT' | 'OFF'; shift: { id: string; code: string; startTime: string; endTime: string } | null } | null; leave: { typeCode: string; halfDay: boolean } | null; attendance: AttendanceRow | null }[] }
export interface LeaveType { code: string; name: string; paid: boolean; annualQuota: string | null }
export type LeaveStatus = 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export interface LeaveRequestRow { id: string; employeeId: string; typeCode: string; fromDate: string; toDate: string; halfDay: boolean; days: string; reason: string; status: LeaveStatus; requestedBy: string; decidedBy: string | null; decisionNote: string | null; employee: { code: string; fullName: string; department: string }; type: LeaveType }
export interface TimesheetView { propertyId: string; month: string; from: string; to: string; locked: boolean; lockedBy: string | null; rows: { employee: { id: string; code: string; fullName: string; department: string; position: string; status: string }; codes?: Record<string, string>; workDays: number; presentDays: number; absentDays: number; lateCount: number; lateMinutes: number; otHours: number; paidLeave: number; unpaidLeave: number; missingCheckout: number }[] }
/** 15/12: kết quả nhập bảng chấm công từ Excel (xem trước hoặc đã nhập) */
export interface AttendanceImportResult {
  fileName: string; sheet: string; from: string | null; to: string | null; counts: Record<string, number>; toWrite: number; kept: number; committed: boolean;
  lines: { row: number; fullName: string; code: string | null; propertyId: string | null; matchedBy: 'code' | 'payroll' | 'name' | null; unit: string; position: string; days: number; workDays: number; fileWorkDays: number | null; profile: { position?: string; startDate?: string; phone?: string; orgUnit?: 'HQ' | 'PROPERTY'; orgLevel?: string; department?: string } }[];
  unmatched: { row: number; fullName: string; unit: string }[]; errors: string[]; warnings: string[];
}
export interface LeaveBalance { year: number; entitled: number; used: number; pending: number; remaining: number }
export interface MyWork { employee: { id: string; code: string; fullName: string; propertyId: string; department: string; position: string } | null; today?: string; roster?: { date: string; kind: 'SHIFT' | 'OFF'; shift: { code: string; name: string; startTime: string; endTime: string } | null }[]; attendance?: { date: string; status: string; checkIn: string | null; checkOut: string | null; lateMinutes: number; workDays: string }[]; leaves?: { id: string; typeCode: string; typeName: string; fromDate: string; toDate: string; days: string; status: LeaveStatus; reason: string }[]; balance?: LeaveBalance; comp?: CompBalance }

// ---------------------------------------------------------------- Tính lương (PR 40)
export type PayrollStatus = 'DRAFT' | 'APPROVED' | 'PAID' | 'CANCELLED';
export interface PayrollConfig {
  personalDeduction: string; dependentDeduction: string; baseSalaryRef: string;
  regionMinWage: Record<string, string>; propertyRegion: Record<string, string>; capMultiple: number;
  employee: { si: number; hi: number; ui: number }; employer: { si: number; hi: number; ui: number; union: number };
  pit: { upTo: string | null; rateBp: number }[]; flatRateBp: number; flatThreshold: string; otRateBp: number; hoursPerDay: number;
  minPaidDaysForInsurance: number; includeSc: boolean; expenseAccounts: Record<string, string>;
  nightRateBp?: number; payBeyondStd?: boolean; holidays?: string[]; holidayRateBp?: number; roundNetTo?: number;
  /** GET payroll-settings: nhóm tham số (luật định / công ty) và cảnh báo lệch quy định nhà nước */
  groups?: { statutory: string[]; company: string[] }; warnings?: string[];
}
export interface PayrollRunRow { id: string; propertyId: string; month: string; status: PayrollStatus; gross: string; net: string; employerCost: string; computedAt: string; createdBy: string; approvedAt: string | null; approvedBy: string | null; paidAt: string | null; payMethod: string | null; cancelledAt: string | null; cancelReason: string | null; source?: 'COMPUTED' | 'IMPORT'; sourceFile?: string | null }
export interface PayslipLine {
  id: string; employeeId: string; department: string; expenseAccount: string; baseSalary: string; insuranceSalary: string; stdDays: string; workDays: string; paidLeave: string;
  salary: string; allowances: { code: string; name: string; amount: string; taxable: boolean }[]; allowanceTaxable: string; allowanceExempt: string; otHours: string; otPay: string; otExempt: string;
  holidayDays?: string; holidayPay?: string; advance?: string; adjustment?: string; rounding?: string;
  bonus: string; scAmount: string; gross: string; empSi: string; empHi: string; empUi: string; taxableIncome: string; familyDeduction: string; assessable: string; pitMethod: 'PROGRESSIVE' | 'FLAT10' | 'NONE'; pit: string; net: string;
  erSi: string; erHi: string; erUi: string; erUnion: string; note: string | null;
  employee?: { code: string; fullName: string; department: string; position: string; bankName: string | null; bankAccount: string | null; dependents: number };
  run?: { month: string; status: PayrollStatus; propertyId: string };
}
/** POST payroll/import: xem trước / kết quả nhập bảng lương từ file Excel */
export interface PayrollImportResult {
  month: string; fileName: string; title: string | null; sheet: string; imported: boolean;
  properties: { propertyId: string; lines: number; fileGross: string; fileNet: string; gross: string; net: string; insurance: string; employerCost: string; pit: string; otTopUp: string; advance: string; missingBank: number; replaces: { status: string; source: string; lines: number } | null }[];
  lines: { code: string; fullName: string; kind: string; insured: boolean; insuredByPms: boolean; fileNet: string; otTopUp: string; insurance: string; pit: string; pitMethod: string; net: string }[];
  uninsuredOfficial: string[]; insureAllOfficial: boolean;
  unmatched: { row: number; code: string; fullName: string; unit: string }[];
  empty: { row: number; code: string; fullName: string }[];
  errors: string[];
  totals: { lines: number; fileGross: string; fileNet: string; net: string };
  runs?: { propertyId: string; id: string; lines: number; net: string }[];
}
export interface PayrollRunDetail extends PayrollRunRow { config: PayrollConfig; voucherNo: string | null; payVoucherNo: string | null; lines: PayslipLine[] }

// ---------------------------------------------------------------- Phân quyền (PR 41)
export interface PermModule { key: string; label: string; smile: string; description: string }
export interface PermDef { code: string; module: string; label: string; smile: string; roles: string[]; sensitive?: boolean }
export interface PermCatalog { modules: PermModule[]; permissions: PermDef[]; roles: { code: string; label: string; perms: string[] }[]; templates: { code: string; name: string; department: string; roles: string[]; perms: string[] }[] }
export interface PositionRow { id: string; code: string; name: string; department: string; roles: string[]; perms: string[]; isActive: boolean; note: string | null; userCount: number; updatedAt: string; updatedBy: string | null; /** Nhóm đặc quyền (tên tiếng Việt); rỗng = nhân viên thông thường */ privileged: string[] }
export interface UserRow {
  id: string; username: string; fullName: string; isActive: boolean; lockReason: string | null; lockedAt: string | null; lockedBy: string | null; lastLoginAt: string | null; createdAt: string;
  roles: { role: string; propertyId: string | null }[];
  positions: { id: string; propertyId: string | null; position: { id: string; code: string; name: string; department: string } }[];
  employee: { id: string; code: string; fullName: string; propertyId: string; status: string } | null;
  /** Vì sao người đang xem không sửa được tài khoản này; null = sửa được */
  lockedFor: string | null;
}
/** Nhân viên để gắn với tài khoản (GET users/linkable-employees) */
export interface LinkableEmployee { id: string; code: string; fullName: string; propertyId: string; position: string; status: string; userId: string | null }
export interface UserAccess { propertyId: string; propertyName: string; roles: string[]; perms: string[] }

/** Một nhóm việc cần làm trên chuông thông báo (GET properties/:id/inbox) */
export interface InboxItem {
  key: string;
  title: string;
  count: number;
  href: string;
  tone: 'info' | 'warn';
  /** Nhóm trên chuông: Khẩn cấp / Vận hành / Hệ thống (rà giao diện 13/12) */
  category?: 'URGENT' | 'OPS' | 'SYSTEM';
}

/** Cấu hình phòng (GET properties/:id/config/rooms) */
export interface RoomConfig {
  property: { id: string; name: string };
  roomTypes: { id: string; code: string; name: string; maxAdults: number; maxChildren?: number | null; isSellable: boolean; isActive?: boolean; archivedAt?: string | null; baseRate: string; extraBedRate: string; minRate?: string | null; rooms: { id: string; number: string; kind: string; isActive: boolean; hkStatus: string }[] }[];
}
/** Nhật ký hệ thống (GET audit-logs) */
export interface AuditLogPage {
  total: number;
  page: number;
  size: number;
  entities: string[];
  rows: { id: string; at: string; actor: string | null; propertyId: string | null; action: string; entity: string; entityId: string | null; sensitive: boolean; before: unknown; after: unknown }[];
}

/** Trang chủ phân hệ (GET properties/:id/workspace/:module) */
export interface Workspace {
  module: string;
  businessDate: string;
  stats: { key: string; label: string; value: string; sub?: string; kind?: 'count' | 'money' | 'percent' }[];
  tasks: InboxItem[];
}

export interface CompBalance { earned: number; used: number; pending: number; remaining: number; nextExpiry: string | null }
export interface TrainingRecord { id: string; employeeId: string; kind: 'INTERNAL' | 'EXTERNAL' | 'CERTIFICATE'; title: string; provider: string | null; startDate: string; endDate: string | null; hours: string; cost: string; result: string | null; certificateNo: string | null; expiresOn: string | null; note: string | null; employee?: { code: string; fullName: string; department: string } }
export interface TrainingView { year: number; records: TrainingRecord[]; summary: { courses: number; people: number; hours: number; cost: string }; expiring: (TrainingRecord & { expired: boolean })[] }
export interface GiftVoucher {
  id: string; code: string; propertyId: string; faceValue: string; balance: string; status: 'ACTIVE' | 'USED' | 'VOID' | 'EXPIRED'; expiresOn: string; buyerName: string | null; recipient: string | null; note: string | null; saleFolioId: string | null; createdAt: string; createdBy: string | null; voidedAt: string | null; voidReason: string | null;
  /** Phase 150 */
  kind?: 'STORED_VALUE' | 'SERVICE_PACKAGE'; serviceName?: string | null; participatingPropertyIds?: string[]; breakageAmount?: string; breakageAt?: string | null; reinstatedAt?: string | null; reinstatedBy?: string | null; reinstateReason?: string | null;
}
/** Phase 150: phiếu hết hạn đã ghi nhận thu nhập, phiếu sắp hết hạn */
export interface VoucherBreakageReport {
  from: string; to: string; businessDate: string; account: string;
  expired: { id: string; code: string; kind: string; serviceName: string | null; faceValue: string; breakage: string; expiresOn: string; breakageOn: string | null; voucherNo: string | null }[];
  totalBreakage: string;
  expiringSoon: { id: string; code: string; kind: string; serviceName: string | null; balance: string; expiresOn: string; recipient: string | null }[];
  expiringBalance: string;
}
export interface GiftVoucherDetail extends GiftVoucher { redemptions: { id: string; amount: string; propertyId: string; createdAt: string; createdBy: string | null; businessDate: string; folio: string }[] }
export interface GiftVoucherList { vouchers: GiftVoucher[]; summary: { sold: number; outstanding: string; activeCount: number; breakage?: string; expiredCount?: number } }
export interface BreakfastCheckRow { id: string; adults: number; children: number; extraAdults: number; extraChildren: number; extraAmount: string; by: string; at: string; note: string | null }
export interface BreakfastList {
  propertyId: string;
  date: string;
  businessDate: string;
  totals: { rooms: number; entitled: number; served: number; extra: number };
  rows: { reservationId: string; code: string; guest: string; rooms: string[]; status: string; departing: boolean; ratePlan: string | null; included: boolean; pax: { adults: number; children: number }; extraPrice: { adult: string; child: string } | null; entitled: { adults: number; children: number }; served: { adults: number; children: number }; checks: BreakfastCheckRow[] }[];
}

export interface SellRestrictionCell { minStay: number | null; maxStay: number | null; cta: boolean; ctd: boolean; closed: boolean }
export interface RateCalendar {
  propertyId: string;
  businessDate: string;
  from: string;
  days: number;
  dates: string[];
  ratePlans: { id: string; code: string; name: string }[];
  ratePlanId: string | null;
  roomTypes: { id: string; code: string; name: string; rooms: number; baseRate: string; days: { date: string; available: number; price: string; seasonal: boolean; restriction: SellRestrictionCell | null }[] }[];
}
export interface KitchenTicket { id: string; station: string; course: number; createdAt: string; createdBy: string | null; number: string; outlet: string; table: string | null; guestName: string | null; covers: number; items: { id: string; name: string; quantity: number; note: string | null; voided: boolean }[] }
/** left: phiếu sót (bill đã tính tiền quá một giờ mà bếp chưa bấm Xong), không tính vào stations */
export interface KitchenBoard { stations: Record<string, number>; tickets: KitchenTicket[]; left: KitchenTicket[] }

/** Danh mục cơ sở kèm phí phục vụ, thuế mặc định (GET config/properties) */
export interface PropertySettings { id: string; name: string; shortName?: string | null; kind: string; status: 'SETUP' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED'; openedOn?: string | null; closedOn?: string | null; address: string | null; timezone: string; businessDate: string; serviceChargeBp: number; defaultVatBp: number; /** Thuế suất đang áp cho ngày kinh doanh hiện tại */ effectiveVatBp: number }
export type ReportFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type ReportPeriod = 'PREV_DAY' | 'LAST_7_DAYS' | 'MONTH_TO_DATE' | 'PREV_MONTH' | 'NEXT_30_DAYS';
export interface ReportSchedule { id: string; reportKey: string; title: string; propertyId: string | null; frequency: ReportFrequency; weekday: number | null; monthDay: number | null; hour: number; period: ReportPeriod; periodLabel: string; email: string; isActive: boolean; lastSentOn: string | null; lastError: string | null }

/** Màn Số dư gộp (GET /reports/balances/summary): số tiền là chuỗi số nguyên VND */
export interface BalancesSummary {
  propertyId: string; name: string; businessDate: string;
  paymentMismatches?: { paymentRef: string; folioId: string; reservationCode: string | null; kind: 'UNDERPAID' | 'OVERPAID'; requested: string; received: string; difference: string }[];
  deposits: { count: number; held: string; forfeitable: number };
  inHouse: { count: number; balance: string; owing: number };
  departed: { count: number; balance: string; owing: string; refund: string };
  ar: { invoices: number; open: string; overdue: string; agents: number } | null;
  ledger: { date: string; opening: string; charges: string; payments: string; closing: string; other: string };
}

/** Nhân viên buồng phòng của cơ sở: số phòng được giao hôm nay, số phòng còn phải dọn */
export interface HkStaff { id: string; fullName: string; rooms: number; todo: number }
export type HkStatus = 'DIRTY' | 'CLEANING' | 'CLEAN' | 'INSPECTED' | 'OUT_OF_ORDER' | 'OUT_OF_SERVICE';
/** Ăn sáng / bữa ăn kèm của đặt phòng */
export const MEAL_PLAN_VI: Record<MealPlan, string> = { RO: 'Không ăn sáng', BB: 'Kèm ăn sáng', HB: 'Ăn sáng + 1 bữa', FB: 'Ăn 3 bữa' };

/** Phase 23: cảnh báo bất thường */
export interface SecurityAlert { id: string; createdAt: string; kind: string; severity: 'HIGH' | 'MEDIUM'; actor: string | null; propertyId: string | null; title: string; detail: unknown; ackAt: string | null; ackBy: string | null; ackNote: string | null }

/** Phase 25: đồ vải */
export interface LinenItem { id: string; code: string; name: string; isActive: boolean; perRoomQty?: number; parPct?: number; unitCost?: string | null; expectedLifeCycles?: number | null }
export interface LinenManifest {
  id: string; manifestNo: string; propertyId: string; counterpart: string; status: 'DISPATCHED' | 'RECEIVED_VERIFIED' | 'CANCELLED';
  dispatchedAt: string; dispatchedBy: string; receivedAt: string | null; receivedBy: string | null; hasShortage: boolean; note: string | null; receiveNote: string | null;
  /** Phase 130: xưởng xác nhận đã nhận chuyến */
  plantReceivedAt?: string | null; plantReceivedBy?: string | null;
  lines: { id: string; itemId: string; sentQty: number; receivedCleanQty: number | null; damagedQty: number | null; rewashQty?: number | null; shortageQty: number | null; item: { code: string; name: string } }[];
  totals: { sent: number; clean: number; damaged: number; shortage: number };
}

/** Phase 29: tăng ca / làm đêm chờ duyệt, điều kiện chấm công */
export interface PendingOt { id: string; date: string; employee: { code: string; fullName: string; department: string; propertyId: string }; homePropertyId: string; workedPropertyId: string; checkIn: string | null; checkOut: string | null; workedMinutes: number; otRequestedMinutes: number; nightRequestedMinutes: number }
export interface ClockPolicy { propertyId: string; enforce: boolean; allowedCidrs: string[]; lat: string | null; lng: string | null; radiusM: number | null; allowedBssids?: string[]; requireCheckpoint?: boolean; maxAccuracyM?: number | null }

/** Phase 30: sự cố trong kỳ ở */
export type IncidentStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
export interface StayIncident { id: string; propertyId: string; reservationId: string; roomNumber: string | null; category: string; severity: 'LOW' | 'MEDIUM' | 'HIGH'; description: string; status: IncidentStatus; recoveryNote: string | null; compensation: string | null; reportedBy: string; createdAt: string; resolvedAt: string | null; resolvedBy: string | null }
export const INCIDENT_CATEGORY_VI: Record<string, string> = { ROOM: 'Phòng, thiết bị', NOISE: 'Ồn', CLEANLINESS: 'Vệ sinh', SERVICE: 'Phục vụ', FNB: 'Ăn uống', BILLING: 'Thanh toán', OTHER: 'Khác' };
export const INCIDENT_STATUS_VI: Record<IncidentStatus, string> = { OPEN: 'Mới', IN_PROGRESS: 'Đang xử lý', RESOLVED: 'Đã xử lý' };

/** Phase 31: thẻ phòng */
export interface KeyCredential { id: string; roomNumber: string; provider: string; kind: string; validFrom: string; validUntil: string; status: 'ACTIVE' | 'REVOKED'; issuedBy: string | null; issuedAt: string; revokedAt: string | null; revokeReason: string | null }

/** 13/12/2026: ảnh, video kiểm tra phòng / lỗi phòng */
export interface HkMediaRef { id: string; video: boolean; mime: string; sizeBytes: number; hasThumb: boolean; purged: boolean; at: string | null }
export interface HkRoomHistory {
  room: { id: string; number: string };
  videoRetentionDays: number;
  checks: { id: string; businessDate: string; result: 'OK' | 'ISSUES'; note: string | null; checkedBy: string; createdAt: string; reservationId: string | null; media: HkMediaRef[] }[];
  defects: { id: string; checkId: string | null; category: string; severity: string; location: string | null; note: string; reportedBy: string; createdAt: string; open: boolean; workOrder: { id: string; status: string; doneAt: string | null; doneBy: string | null; resultNote: string | null } | null; media: HkMediaRef[] }[];
}
export interface HkRoomCheckSettings { propertyId: string; precleanMode: 'OFF' | 'OPTIONAL' | 'REQUIRED'; videoRetentionDays: number; updatedBy: string | null; updatedAt: string | null }

/** Ghi minibar khi khách đang ở */
export interface MinibarRoom { reservationId: string; code: string; roomId: string; number: string; guest: string; checkOut: string; hasOpenFolio: boolean }
export interface MinibarBoard { propertyId: string; rooms: MinibarRoom[]; recentItems: { description: string; unitPrice: string; count: number }[] }
export interface MinibarPostResult { duplicate: boolean; room: string; items: number; total: string; routed: number }
