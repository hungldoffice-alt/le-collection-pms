/**
 * Phase 84: từ điển bản in cho khách (vi / en). Mọi nhãn trên bản in cho khách lấy từ đây, không gõ cứng trong thành phần in.
 * Thêm khoá: thêm vào PRINT_VI, TypeScript bắt buộc PRINT_EN có đủ (kiểu PrintDict), test kiểm không có chuỗi rỗng.
 */
export type PrintLang = 'vi' | 'en';
export type PrintLangMode = PrintLang | 'both';

export const PRINT_VI = {
  // khung in chung
  taxCode: 'MST',
  phone: 'ĐT',
  docNo: 'Số',
  date: 'Ngày',
  signHint: '(Ký, ghi rõ họ tên)',
  printedAt: 'In lúc',
  page: 'Trang',
  // chứng từ
  proformaTitle: 'Folio tạm tính',
  regCardTitle: 'Phiếu đăng ký lưu trú',
  depositReceiptTitle: 'Phiếu thu tiền đặt cọc',
  // thông tin đặt phòng
  guest: 'Khách',
  confirmation: 'Mã đặt phòng',
  arrivalDeparture: 'Đến – Đi',
  arrival: 'Ngày đến',
  departure: 'Ngày đi',
  nights: 'đêm',
  room: 'Phòng',
  roomType: 'Hạng phòng',
  ratePlan: 'Mã giá',
  mealPlan: 'Bữa ăn',
  company: 'Đối tác',
  adults: 'Người lớn',
  children: 'Trẻ em',
  ratePerNight: 'Giá mỗi đêm (VND)',
  // bảng tiền
  description: 'Nội dung',
  amountVnd: 'Số tiền (VND)',
  estimated: 'dự kiến',
  noCharges: 'Chưa có phát sinh',
  posted: 'Đã phát sinh',
  estimatedToDeparture: 'Dự kiến đến ngày đi',
  total: 'Tổng cộng',
  paid: 'Đã thanh toán',
  balanceDue: 'Còn phải trả',
  businessDate: 'Ngày kinh doanh',
  taxIncludedNote: 'Giá đã bao gồm phí phục vụ 5% và VAT.',
  proformaNote: 'Đây là bảng tạm tính, không phải hoá đơn; số tiền cuối cùng theo folio khi trả phòng.',
  // phiếu đăng ký
  fullName: 'Họ và tên',
  nationality: 'Quốc tịch',
  idDocument: 'Số CCCD / Hộ chiếu',
  dateOfBirth: 'Ngày sinh',
  address: 'Địa chỉ',
  email: 'Email',
  eta: 'Giờ đến dự kiến',
  vehicle: 'Biển số xe (nếu có)',
  specialRequest: 'Yêu cầu đặc biệt',
  regCardTerms1: 'Giờ nhận phòng 14:00, trả phòng 12:00. Trả phòng muộn tính phí theo bảng giá của khách sạn.',
  regCardTerms2: 'Khách sạn không chịu trách nhiệm với tiền và tài sản quý không gửi tại quầy lễ tân hoặc két an toàn.',
  regCardTerms3: 'Không hút thuốc trong phòng. Khách chịu chi phí sửa chữa nếu làm hư hỏng tài sản.',
  regCardTerms4: 'Tôi đồng ý cho khách sạn xử lý thông tin cá nhân để khai báo lưu trú theo quy định pháp luật.',
  // phiếu đăng ký theo đoàn
  regGroupTitle: 'Phiếu đăng ký lưu trú theo đoàn',
  groupName: 'Tên đoàn',
  groupLeader: 'Trưởng đoàn',
  lineNo: 'STT',
  signature: 'Ký tên',
  guestSignature: 'Khách',
  frontDesk: 'Lễ tân',
  // phiếu thu cọc
  receivedFrom: 'Nhận của',
  amount: 'Số tiền',
  amountInWords: 'Bằng chữ',
  method: 'Hình thức',
  reference: 'Tham chiếu',
  purpose: 'Lý do',
  depositPurpose: 'Đặt cọc cho đặt phòng',
  foreignAmount: 'Ngoại tệ',
  depositNote: 'Tiền đặt cọc được trừ vào hoá đơn khi trả phòng. Điều kiện hoàn / huỷ theo chính sách giá đã xác nhận.',
  payer: 'Người nộp',
  cashier: 'Người thu',
  noDeposit: 'Đặt phòng chưa có khoản đặt cọc.',
  mealRO: 'Không ăn sáng',
  mealBB: 'Kèm ăn sáng',
  mealHB: 'Ăn sáng + 1 bữa',
  mealFB: 'Ăn 3 bữa',
  stayPassTitle: 'Dịch vụ phòng qua QR',
  stayPassScan: 'Quét mã bằng camera điện thoại để gọi dịch vụ phòng, xem yêu cầu đã gửi và đánh giá kỳ nghỉ. Không cần cài ứng dụng.',
  stayPassValid: 'Mã dùng được đến khi trả phòng. Đổi phòng hoặc làm mất phiếu, lễ tân cấp mã mới.',
  stayPassKeep: 'Vui lòng không chia sẻ mã này.',
  // folio bản chốt (khách đã trả phòng) hoặc bảng kê folio đang mở
  folioTitle: 'Folio',
  folioAccount: 'Folio',
  charges: 'Phát sinh',
  payments: 'Thanh toán',
  totalCharges: 'Tổng phát sinh',
  totalPayments: 'Tổng thanh toán',
  balance: 'Số dư',
  settled: 'Đã thanh toán đủ',
  creditBalance: 'Khách còn dư',
  depositLabel: 'Đặt cọc',
  refund: 'Hoàn tiền',
  einvoice: 'Hoá đơn điện tử',
  einvoiceSerial: 'Ký hiệu',
  checkedOutAt: 'Trả phòng lúc',
  folioOpenNote: 'Folio đang mở: số liệu tính đến ngày kinh doanh in trên phiếu, chưa gồm tiền phòng các đêm còn lại.',
  folioNote: 'Giá đã bao gồm phí phục vụ và thuế. Folio là bảng kê phát sinh và thanh toán của kỳ lưu trú, không thay thế hoá đơn GTGT.',
  billTo: 'Đơn vị thanh toán',
  einvoiceLookup: 'Mã tra cứu',
  taxSummary: 'Tổng hợp thuế, phí',
  vatRate: 'Thuế suất GTGT',
  netAmount: 'Trước thuế, phí',
  serviceCharge: 'Phí phục vụ',
  vatAmount: 'Thuế GTGT',
  otherTaxes: 'Thuế, phí khác',
  reprint: 'Bản in lại',
  printCount: 'lần in thứ',
  // xác nhận đặt phòng gửi khách / đối tác
  confirmTitle: 'Xác nhận đặt phòng',
  confirmGreeting: 'Kính gửi Quý khách {guest}. {property} xin cảm ơn Quý khách đã lựa chọn và xác nhận đặt phòng như sau.',
  confirmGreetingTentative: 'Kính gửi Quý khách {guest}. {property} đang giữ tạm các phòng dưới đây cho Quý khách; đặt phòng được đảm bảo khi khách sạn xác nhận hoặc nhận tiền đặt cọc.',
  status: 'Trạng thái',
  statusCONFIRMED: 'Đã xác nhận',
  statusTENTATIVE: 'Chờ xác nhận (chưa đảm bảo)',
  holdUntil: 'Giữ chỗ đến (giờ Việt Nam)',
  statusCHECKED_IN: 'Đang lưu trú',
  statusCHECKED_OUT: 'Đã trả phòng',
  contact: 'Liên hệ',
  guests: 'Số khách',
  adultsCount: 'người lớn',
  childrenCount: 'trẻ em',
  arrivalFlight: 'Chuyến bay đến',
  airportPickup: 'Đón sân bay',
  yes: 'Có',
  roomsCount: 'Số phòng',
  nightsCount: 'Số đêm',
  extraBed: 'Giường phụ',
  roomTotal: 'Tổng tiền phòng',
  balanceEstimated: 'Còn lại (tạm tính)',
  paidViaPartner: 'Tiền phòng thanh toán qua đối tác đặt phòng.',
  complimentary: 'Phòng không tính tiền.',
  cancelPolicy: 'Chính sách huỷ',
  cancelNonRefundable: 'Giá không hoàn huỷ: huỷ hoặc không đến thu toàn bộ tiền phòng.',
  cancelFree: 'Huỷ miễn phí đến hết ngày {date}.',
  cancelLate: 'Huỷ sau thời hạn trên thu {late} đêm đầu; không đến thu {noShow} đêm đầu.',
  cancelContract: 'Đặt phòng theo hợp đồng {code}: điều kiện huỷ theo hợp đồng.',
  checkInOutTimes: 'Nhận phòng từ 14:00, trả phòng trước 12:00.',
  confirmIdNote: 'Vui lòng xuất trình CCCD hoặc hộ chiếu khi nhận phòng để khai báo lưu trú.',
  reservationsDept: 'Bộ phận đặt phòng',
} as const;

export type PrintKey = keyof typeof PRINT_VI;
export type PrintDict = Record<PrintKey, string>;

export const PRINT_EN: PrintDict = {
  taxCode: 'Tax code',
  phone: 'Tel',
  docNo: 'No.',
  date: 'Date',
  signHint: '(Signature, full name)',
  printedAt: 'Printed at',
  page: 'Page',
  proformaTitle: 'Pro-forma folio',
  regCardTitle: 'Registration card',
  depositReceiptTitle: 'Deposit receipt',
  guest: 'Guest',
  confirmation: 'Confirmation',
  arrivalDeparture: 'Arrival – Departure',
  arrival: 'Arrival',
  departure: 'Departure',
  nights: 'nights',
  room: 'Room',
  roomType: 'Room type',
  ratePlan: 'Rate plan',
  mealPlan: 'Meal plan',
  company: 'Company',
  adults: 'Adults',
  children: 'Children',
  ratePerNight: 'Rate per night (VND)',
  description: 'Description',
  amountVnd: 'Amount (VND)',
  estimated: 'estimated',
  noCharges: 'No charges yet',
  posted: 'Posted',
  estimatedToDeparture: 'Estimated to departure',
  total: 'Total',
  paid: 'Paid',
  balanceDue: 'Balance due',
  businessDate: 'Business date',
  taxIncludedNote: 'Prices include 5% service charge and VAT.',
  proformaNote: 'This is a pro-forma statement, not a tax invoice; final amounts follow the folio at check-out.',
  fullName: 'Full name',
  nationality: 'Nationality',
  idDocument: 'ID / Passport no.',
  dateOfBirth: 'Date of birth',
  address: 'Address',
  email: 'Email',
  eta: 'Estimated arrival time',
  vehicle: 'Vehicle plate (if any)',
  specialRequest: 'Special requests',
  regCardTerms1: 'Check-in 14:00, check-out 12:00. Late check-out is charged per the hotel tariff.',
  regCardTerms2: 'The hotel is not liable for cash or valuables not deposited at the front desk or in the safe.',
  regCardTerms3: 'No smoking in rooms. Guests bear the cost of repairing any damage to hotel property.',
  regCardTerms4: 'I consent to the hotel processing my personal data for residence registration as required by law.',
  regGroupTitle: 'Group registration card',
  groupName: 'Group name',
  groupLeader: 'Group leader',
  lineNo: 'No.',
  signature: 'Signature',
  guestSignature: 'Guest',
  frontDesk: 'Front desk',
  receivedFrom: 'Received from',
  amount: 'Amount',
  amountInWords: 'In words',
  method: 'Method',
  reference: 'Reference',
  purpose: 'For',
  depositPurpose: 'Deposit for booking',
  foreignAmount: 'Foreign currency',
  depositNote: 'The deposit is deducted from the final bill at check-out. Refunds and cancellations follow the confirmed rate policy.',
  payer: 'Payer',
  cashier: 'Cashier',
  noDeposit: 'This booking has no deposit yet.',
  mealRO: 'Room only',
  mealBB: 'Bed & breakfast',
  mealHB: 'Half board',
  mealFB: 'Full board',
  stayPassTitle: 'In-room service by QR',
  stayPassScan: 'Scan with your phone camera to request in-room service, follow your requests and rate your stay. No app needed.',
  stayPassValid: 'Valid until check-out. If you change rooms or lose this card, the front desk will issue a new code.',
  stayPassKeep: 'Please do not share this code.',
  folioTitle: 'Guest folio',
  folioAccount: 'Folio',
  charges: 'Charges',
  payments: 'Payments',
  totalCharges: 'Total charges',
  totalPayments: 'Total payments',
  balance: 'Balance',
  settled: 'Paid in full',
  creditBalance: 'Credit to guest',
  depositLabel: 'Deposit',
  refund: 'Refund',
  einvoice: 'E-invoice',
  einvoiceSerial: 'Serial',
  checkedOutAt: 'Checked out',
  folioOpenNote: 'Open folio: figures as of the business date shown; remaining nights are not included yet.',
  folioNote: 'Prices include service charge and taxes. This folio lists the charges and payments of the stay and does not replace the VAT invoice.',
  billTo: 'Bill to',
  einvoiceLookup: 'Lookup code',
  taxSummary: 'Tax summary',
  vatRate: 'VAT rate',
  netAmount: 'Net',
  serviceCharge: 'Service charge',
  vatAmount: 'VAT',
  otherTaxes: 'Other taxes, levies',
  reprint: 'Reprint',
  printCount: 'print no.',
  confirmTitle: 'Booking confirmation',
  confirmGreeting: 'Dear {guest}, thank you for choosing {property}. We are pleased to confirm your reservation as follows.',
  confirmGreetingTentative: 'Dear {guest}, {property} is holding the rooms below for you on a tentative basis; the booking is guaranteed once confirmed by the hotel or a deposit is received.',
  status: 'Status',
  statusCONFIRMED: 'Confirmed',
  statusTENTATIVE: 'Tentative (not guaranteed)',
  holdUntil: 'Held until (Vietnam time)',
  statusCHECKED_IN: 'In house',
  statusCHECKED_OUT: 'Checked out',
  contact: 'Contact',
  guests: 'Guests',
  adultsCount: 'adult(s)',
  childrenCount: 'child(ren)',
  arrivalFlight: 'Arrival flight',
  airportPickup: 'Airport pickup',
  yes: 'Yes',
  roomsCount: 'Rooms',
  nightsCount: 'Nights',
  extraBed: 'Extra bed',
  roomTotal: 'Total room charges',
  balanceEstimated: 'Balance (estimated)',
  paidViaPartner: 'Room charges are paid via the booking partner.',
  complimentary: 'Complimentary stay.',
  cancelPolicy: 'Cancellation policy',
  cancelNonRefundable: 'Non-refundable rate: cancellation or no-show is charged the full stay.',
  cancelFree: 'Free cancellation until the end of {date}.',
  cancelLate: 'Later cancellation is charged the first {late} night(s); no-show is charged the first {noShow} night(s).',
  cancelContract: 'Booked under contract {code}: cancellation terms follow the contract.',
  checkInOutTimes: 'Check-in from 14:00, check-out by 12:00.',
  confirmIdNote: 'Please present your ID card or passport at check-in for residence registration.',
  reservationsDept: 'Reservations',
};

export const PRINT_DICT: Record<PrintLang, PrintDict> = { vi: PRINT_VI, en: PRINT_EN };

export function parsePrintLang(v: unknown, fallback: PrintLangMode = 'both'): PrintLangMode {
  return v === 'vi' || v === 'en' || v === 'both' ? v : fallback;
}

/** Nhãn theo chế độ: 'both' => "Khách / Guest" (như mẫu song ngữ hiện tại) */
export function printLabel(lang: PrintLangMode, key: PrintKey): string {
  if (lang === 'both') return PRINT_VI[key] === PRINT_EN[key] ? PRINT_VI[key] : `${PRINT_VI[key]} / ${PRINT_EN[key]}`;
  return PRINT_DICT[lang][key];
}

/** Hai dòng (tiếng Việt rồi tiếng Anh) cho đoạn văn dài khi in song ngữ */
export function printLines(lang: PrintLangMode, key: PrintKey): string[] {
  return lang === 'both' ? [PRINT_VI[key], PRINT_EN[key]] : [PRINT_DICT[lang][key]];
}

const PAYMENT_METHOD: Record<string, [string, string]> = {
  CASH: ['Tiền mặt', 'Cash'],
  CARD: ['Thẻ', 'Card'],
  BANK: ['Chuyển khoản', 'Bank transfer'],
  BANK_TRANSFER: ['Chuyển khoản', 'Bank transfer'],
  VIETQR: ['Chuyển khoản VietQR', 'VietQR transfer'],
  CITY_LEDGER: ['Công nợ', 'City ledger'],
  OTA: ['OTA thu hộ', 'Collected by OTA'],
  VOUCHER: ['Phiếu quà tặng', 'Gift voucher'],
};
export function printPaymentMethod(lang: PrintLangMode, method: string): string {
  const m = PAYMENT_METHOD[method];
  if (!m) return method;
  return lang === 'both' ? `${m[0]} / ${m[1]}` : m[lang === 'vi' ? 0 : 1];
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function under1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} hundred`);
  if (r) parts.push(r < 20 ? ONES[r] : TENS[Math.floor(r / 10)] + (r % 10 ? `-${ONES[r % 10]}` : ''));
  return parts.join(' and ');
}
/** Số tiền bằng chữ tiếng Anh: 1250000 => "One million two hundred fifty thousand dong" */
export function vndWordsEn(value: string | number | bigint): string {
  let n = BigInt(value);
  const neg = n < 0n;
  if (neg) n = -n;
  if (n === 0n) return 'Zero dong';
  const scales = ['', 'thousand', 'million', 'billion', 'trillion'];
  const out: string[] = [];
  let i = 0;
  while (n > 0n && i < scales.length) {
    const chunk = Number(n % 1000n);
    if (chunk) out.unshift(under1000(chunk) + (scales[i] ? ` ${scales[i]}` : ''));
    n /= 1000n;
    i++;
  }
  const s = `${neg ? 'minus ' : ''}${out.join(' ')} dong`;
  return s[0].toUpperCase() + s.slice(1);
}
