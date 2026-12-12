export type InvStatus = 'PENDING' | 'ISSUED' | 'FAILED' | 'REPLACED';
export type InvKind = 'ORIGINAL' | 'REPLACEMENT' | 'ADJUSTMENT';
export type BuyerType = 'CONSUMER' | 'INDIVIDUAL' | 'BUSINESS';

export interface Buyer {
  buyerType: BuyerType;
  buyerName?: string;
  buyerCompany?: string;
  buyerTaxCode?: string;
  buyerAddress?: string;
  buyerIdNumber?: string;
  buyerPassport?: string;
  buyerNationality?: string;
  buyerBudgetCode?: string;
  buyerEmail?: string;
}
export interface PendingFolio {
  folioId: string;
  label: string;
  reservationCode: string | null;
  guest: string | null;
  closedAt: string;
  autoAt: string;
  total: string;
  problem: string | null;
}
export interface InvoiceRow {
  id: string;
  kind: InvKind;
  status: InvStatus;
  symbol: string;
  template: string;
  number: number | null;
  issuedAt: string | null;
  createdAt: string;
  taxAuthorityCode: string | null;
  buyerType: BuyerType;
  buyer: string;
  buyerTaxCode: string | null;
  net: string;
  vat: string;
  total: string;
  error: string | null;
  auto: boolean;
  folioId: string | null;
  relatedId: string | null;
  lookupUrl: string | null;
  provider: string;
  /** Phase 93: bản XML đã gửi (sha256) và lần gửi đầu */
  xmlSha256: string | null;
  submittedAt: string | null;
  hasEmail: boolean;
  emailedAt: string | null;
  emailError: string | null;
}
export interface InvoiceList {
  summary: Record<InvStatus, number> & { net: string; vat: string; total: string };
  items: InvoiceRow[];
}
/** Phase 93: hoá đơn chưa có mã CQT quá hạn trong ngày */
export interface LateInvoice {
  id: string;
  symbol: string;
  status: InvStatus;
  total: string;
  createdAt: string;
  attempts: number;
  error: string | null;
  sla: 'LATE' | 'FAILED' | 'MISSED_DAY';
}
export interface Preview {
  folioId: string;
  label: string;
  guest: string | null;
  reservationCode: string | null;
  lines: { lineNo: number; name: string; unit: string; quantity: number; unitPrice: string; net: string; vatBp: number; vat: string; amount: string; taxCategory?: string }[];
  net: string;
  vat: string;
  total: string;
  excluded: string;
  paymentMethod: string;
  suggestedBuyer: Buyer;
}
export interface Company {
  name: string;
  taxCode: string;
  address: string;
  phone: string | null;
  email: string | null;
  bankInfo: string | null;
  nameEn?: string | null;
  shortName?: string | null;
  website?: string | null;
  legalRep?: string | null;
  legalRepTitle?: string | null;
  charterCapital?: string | null;
  regAuthority?: string | null;
  regFirstDate?: string | null;
  regChangeNo?: number | null;
  regChangeDate?: string | null;
}
export interface Series {
  propertyId: string;
  template: string;
  suffix: string;
  provider: string;
  providerPattern: string | null;
  isActive: boolean;
  vnptConfigured: boolean;
}

export const STATUS_LABEL: Record<InvStatus, string> = { PENDING: 'Chờ cấp mã', ISSUED: 'Đã cấp mã', FAILED: 'Lỗi', REPLACED: 'Đã bị thay thế' };
export const KIND_LABEL: Record<InvKind, string> = { ORIGINAL: 'Gốc', REPLACEMENT: 'Thay thế', ADJUSTMENT: 'Điều chỉnh' };
export const BUYER_LABEL: Record<BuyerType, string> = { CONSUMER: 'Người tiêu dùng', INDIVIDUAL: 'Cá nhân', BUSINESS: 'Công ty, hộ kinh doanh' };
