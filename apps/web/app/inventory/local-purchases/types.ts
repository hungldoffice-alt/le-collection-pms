/** Phase 122: mua hàng không hoá đơn và bảng kê 02/TNDN */
export interface LocalPurchaseRow {
  id: string;
  purchaseNo: string;
  purchaseDate: string;
  category: string;
  categoryLabel: string;
  sellerName: string;
  sellerAddress: string;
  /** đã che, chỉ 4 số cuối */
  sellerIdNumber: string;
  sellerPhone: string | null;
  purchasePlace: string;
  buyerName: string;
  payMethod: 'CASH' | 'BANK';
  paymentRef: string;
  total: string;
  deductible: boolean;
  docNo: string | null;
  photoId: string;
  status: 'POSTED' | 'VOIDED';
  voidReason: string | null;
  note: string | null;
  createdBy: string;
  lines: { itemName: string; unit: string; qty: string; unitPrice: string; amount: string }[];
}
export interface LocalPurchaseList { from: string; to: string; threshold: string; rows: LocalPurchaseRow[] }
export interface TndnEntity { org: string; name: string; properties: string[] }
export interface TndnLine {
  purchaseDate: string; purchaseNo: string; sellerName: string; sellerAddress: string; sellerIdNumber: string; sellerPhone: string | null;
  itemName: string; unit: string; qty: string; unitPrice: string; amount: string; note: string; deductible: boolean;
}
export interface TndnReport {
  month: string; from: string; to: string; org: string;
  entity: { name: string; taxCode: string; address: string; phone: string | null };
  properties: string[]; partial: boolean; purchasePlaces: string[]; buyers: string[]; threshold: string;
  lines: TndnLine[]; total: string; nonDeductible: string; deductible: string; firstPropertyId: string;
}
export const vnd = (v: string | number) => Number(v).toLocaleString('vi-VN');
/** Số lượng kiểu Việt Nam: 3,5 (tối đa 3 số lẻ) */
export const qtyVn = (q: string | number) => Number(q).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
