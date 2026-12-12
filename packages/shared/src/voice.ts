/**
 * Phát thông báo ra loa bằng giọng nói tiếng Việt.
 *
 * Máy loa (máy tính nhỏ, TV box, điện thoại cũ cắm ampli) mở trang "Loa thông báo", đọc chữ bằng giọng có sẵn của
 * hệ điều hành (Web Speech API): miễn phí, chạy cả khi mất Internet, chữ không gửi ra ngoài.
 * Loa khu khách (sảnh, nhà hàng) chỉ đọc câu người gửi chủ động chọn phát cho khách, không bao giờ đọc tên khách hay số tiền.
 */

export const ANNOUNCE_DEPARTMENTS = ['ALL', 'FRONT_OFFICE', 'HOUSEKEEPING', 'KITCHEN', 'ENGINEERING'] as const;
export type AnnounceDepartment = (typeof ANNOUNCE_DEPARTMENTS)[number];
export const ANNOUNCE_DEPT_LABEL: Record<AnnounceDepartment, string> = {
  ALL: 'Tất cả bộ phận',
  FRONT_OFFICE: 'Lễ tân',
  HOUSEKEEPING: 'Buồng phòng',
  KITCHEN: 'Bếp',
  ENGINEERING: 'Kỹ thuật',
};

export type SpeakerArea = 'STAFF' | 'GUEST';
export const SPEAKER_AREA_LABEL: Record<SpeakerArea, string> = {
  STAFF: 'Khu nhân viên',
  GUEST: 'Khu khách (sảnh, nhà hàng)',
};

/** Độ dài tối đa một thông báo (đọc khoảng 20 giây) */
export const ANNOUNCE_MAX_CHARS = 300;
/** Máy loa mất mạng nối lại trong khoảng này vẫn phát bù thông báo chưa nhận */
export const ANNOUNCE_TTL_MINUTES = 10;
/** Máy loa báo còn sống mỗi phút; quá 3 phút không thấy thì coi là mất kết nối */
export const SPEAKER_ONLINE_SECONDS = 180;
/** Mã ghép máy loa sống 15 phút */
export const PAIR_CODE_TTL_MINUTES = 15;
/** Hẹn giờ tối đa 7 ngày */
export const ANNOUNCE_MAX_SCHEDULE_DAYS = 7;

export const VOICE_AUTO_TYPES = ['HK_CHECKOUT_CLEAN', 'GUEST_REQUEST', 'KITCHEN_NEW_ORDER', 'FO_WEB_BOOKING', 'FO_TRANSFER_RECEIVED', 'ENG_FAULT'] as const;
export type VoiceAutoType = (typeof VOICE_AUTO_TYPES)[number];
export const isVoiceAutoType = (t: string): t is VoiceAutoType => (VOICE_AUTO_TYPES as readonly string[]).includes(t);

/** Loại việc mới đọc tự động: bộ phận nhận (yêu cầu của khách thì theo loại yêu cầu) và câu mẫu */
export const VOICE_AUTO_META: Record<VoiceAutoType, { label: string; department: Exclude<AnnounceDepartment, 'ALL'> | 'BY_REQUEST'; example: string }> = {
  HK_CHECKOUT_CLEAN: { label: 'Phòng vừa trả cần dọn', department: 'HOUSEKEEPING', example: 'Phòng 203 vừa trả, cần dọn gấp, có khách nhận hôm nay.' },
  GUEST_REQUEST: { label: 'Khách gửi yêu cầu từ QR trong phòng', department: 'BY_REQUEST', example: 'Phòng 305 yêu cầu: Thêm khăn tắm.' },
  KITCHEN_NEW_ORDER: { label: 'Bếp có món mới', department: 'KITCHEN', example: 'Bếp có món mới, bàn 5: 2 phở bò, 1 cơm rang.' },
  FO_WEB_BOOKING: { label: 'Đặt phòng mới qua web', department: 'FRONT_OFFICE', example: 'Có đặt phòng mới qua web, nhận phòng ngày 15 tháng 12, 2 đêm.' },
  FO_TRANSFER_RECEIVED: { label: 'Nhận được chuyển khoản', department: 'FRONT_OFFICE', example: 'Đã nhận chuyển khoản hai triệu đồng, phòng 203.' },
  ENG_FAULT: { label: 'Báo hỏng cho kỹ thuật', department: 'ENGINEERING', example: 'Kỹ thuật có việc mới: điều hoà phòng 203 không lạnh.' },
};

/** Yêu cầu của khách (QR trong phòng) chuyển tới bộ phận nào; spa không có loa ở khách sạn */
export function guestRequestDepartment(kind: string): Exclude<AnnounceDepartment, 'ALL'> | null {
  switch (kind) {
    case 'HOUSEKEEPING': return 'HOUSEKEEPING';
    case 'MAINTENANCE': return 'ENGINEERING';
    case 'FNB': return 'KITCHEN';
    case 'FRONT_DESK': return 'FRONT_OFFICE';
    default: return null;
  }
}

/** Gọn khoảng trắng, bỏ ký tự điều khiển, cắt đúng độ dài tối đa */
export function speakable(text: string, max = ANNOUNCE_MAX_CHARS): string {
  // eslint-disable-next-line no-control-regex
  const t = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Câu có số tiền (5.000.000đ, 2 triệu, 500k, 300 nghìn đồng, VND…): không được phát ở loa khu khách */
export function containsAmount(text: string): boolean {
  const t = text.toLowerCase().normalize('NFC');
  // đơn vị phải đứng riêng (sau nó là hết câu, khoảng trắng hoặc dấu câu): "2 trẻ em", "5 kẹo" không phải số tiền
  if (/\d[\d.,]*\s*(?:đồng|triệu|nghìn|ngàn|tỷ|vnđ|vnd|usd|đ|₫|k|tr)(?=$|[\s.,;:!?)/])/u.test(t)) return true;
  if (/(?:triệu|nghìn|ngàn|tỷ)\s+đồng/u.test(t)) return true;
  return /[$₫]\s*\d/u.test(t);
}

/** Ngày đọc rõ cho giọng máy: "ngày 15 tháng 12" (đọc "15/12" thành "mười lăm trên mười hai") */
export function speakDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `ngày ${Number(m[3])} tháng ${Number(m[2])}` : iso;
}

export type VoiceVars = {
  HK_CHECKOUT_CLEAN: { rooms: string[]; arrivingToday: string[] };
  GUEST_REQUEST: { room: string; label: string; preferredTime?: string | null; message?: string | null };
  KITCHEN_NEW_ORDER: { table?: string | null; checkNumber?: string | number | null; items: { name: string; quantity: number }[]; course?: number | null };
  FO_WEB_BOOKING: { checkIn: string; nights: number; rooms: number; roomType?: string | null };
  FO_TRANSFER_RECEIVED: { amountWords: string; rooms: string[]; match?: 'MATCHED_FULL' | 'MATCHED_PARTIAL' | 'MATCHED_OVERPAID' | string | null };
  ENG_FAULT: { title: string; asset?: string | null; location?: string | null };
};

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} và ${xs[xs.length - 1]}`);

/**
 * Câu đọc tự động cho loa khu nhân viên. Không có tên khách. Số tiền chỉ có ở loại "nhận chuyển khoản" và loại này
 * không bao giờ phát ở loa khu khách (thông báo tự động không có câu cho khu khách).
 */
export function voiceAutoText<T extends VoiceAutoType>(type: T, vars: VoiceVars[T]): string {
  switch (type) {
    case 'HK_CHECKOUT_CLEAN': {
      const v = vars as VoiceVars['HK_CHECKOUT_CLEAN'];
      const rooms = v.rooms.slice(0, 6);
      const more = v.rooms.length > rooms.length ? ` và ${v.rooms.length - rooms.length} phòng khác` : '';
      const urgent = v.arrivingToday.filter((r) => v.rooms.includes(r));
      if (urgent.length) return speakable(`Phòng ${list(rooms)}${more} vừa trả, cần dọn gấp, có khách nhận hôm nay: phòng ${list(urgent.slice(0, 6))}.`);
      return speakable(`Phòng ${list(rooms)}${more} vừa trả phòng, cần dọn.`);
    }
    case 'GUEST_REQUEST': {
      const v = vars as VoiceVars['GUEST_REQUEST'];
      const when = v.preferredTime ? `, lúc ${v.preferredTime.replace(':', ' giờ ')}` : '';
      return speakable(`Phòng ${v.room} yêu cầu: ${v.label}${when}.`);
    }
    case 'KITCHEN_NEW_ORDER': {
      const v = vars as VoiceVars['KITCHEN_NEW_ORDER'];
      const where = v.table ? `, bàn ${v.table}` : v.checkNumber ? `, phiếu ${v.checkNumber}` : '';
      const items = v.items.slice(0, 5).map((i) => `${i.quantity} ${i.name}`);
      const rest = v.items.length > 5 ? `, và ${v.items.length - 5} món khác` : '';
      const course = v.course && v.course > 1 ? ` (lượt ${v.course})` : '';
      return speakable(`Bếp có món mới${where}${course}: ${items.join(', ')}${rest}.`);
    }
    case 'FO_WEB_BOOKING': {
      const v = vars as VoiceVars['FO_WEB_BOOKING'];
      const type = v.roomType ? `, ${v.roomType}` : '';
      const rooms = v.rooms > 1 ? `, ${v.rooms} phòng` : '';
      return speakable(`Có đặt phòng mới qua web, nhận phòng ${speakDate(v.checkIn)}, ${v.nights} đêm${rooms}${type}.`);
    }
    case 'FO_TRANSFER_RECEIVED': {
      const v = vars as VoiceVars['FO_TRANSFER_RECEIVED'];
      const rooms = v.rooms.length ? `, phòng ${list(v.rooms.slice(0, 4))}` : '';
      const tail = v.match === 'MATCHED_PARTIAL' ? ' Khách chuyển còn thiếu, kiểm tra folio.' : v.match === 'MATCHED_OVERPAID' ? ' Khách chuyển thừa, kiểm tra folio.' : '';
      return speakable(`Đã nhận chuyển khoản ${v.amountWords}${rooms}.${tail}`);
    }
    case 'ENG_FAULT': {
      const v = vars as VoiceVars['ENG_FAULT'];
      const at = [v.asset, v.location].filter(Boolean).join(', ');
      return speakable(`Kỹ thuật có việc mới: ${v.title}${at ? `, ${at}` : ''}.`);
    }
  }
  return '';
}

/**
 * Loa nào phát thông báo nào, đọc câu nào. Loa khu khách chỉ nhận câu dành cho khách (publicText); thông báo không
 * có câu cho khách thì loa khu khách không nhận gì (máy chủ không gửi câu nội bộ xuống máy đó).
 */
export function speakerTarget(
  s: { area: SpeakerArea; departments: readonly string[]; isActive: boolean },
  a: { department: AnnounceDepartment; publicText: string | null },
): 'text' | 'publicText' | null {
  if (!s.isActive) return null;
  const deptOk = a.department === 'ALL' || s.departments.includes('ALL') || s.departments.includes(a.department);
  if (!deptOk) return null;
  if (s.area === 'GUEST') return a.publicText ? 'publicText' : null;
  return 'text';
}

/** Máy loa còn kết nối không (báo sống trong 3 phút gần nhất) */
export function speakerOnline(lastSeenAt: Date | string | null | undefined, now = new Date()): boolean {
  if (!lastSeenAt) return false;
  return now.getTime() - new Date(lastSeenAt).getTime() <= SPEAKER_ONLINE_SECONDS * 1000;
}

/**
 * Chia câu dài thành từng đoạn ngắn để đọc (một số trình duyệt tự dừng giọng đọc sau khoảng 15 giây).
 * Cắt ở dấu câu, quá dài thì cắt ở khoảng trắng.
 */
export function splitForSpeech(text: string, max = 160): string[] {
  const parts = text.split(/(?<=[.!?;:])\s+/u).map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    let rest = p;
    while (rest.length > max) {
      const cut = rest.lastIndexOf(' ', max);
      const at = cut > max / 2 ? cut : max;
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}
