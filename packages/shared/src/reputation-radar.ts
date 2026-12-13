/**
 * Phase 142: trung tâm danh tiếng. Gom đánh giá Google, OTA (nhập tay / CSV, không tự lấy từ kênh) và khảo sát sau lưu trú,
 * phân loại theo chủ đề vận hành và mở việc khôi phục 30 phút khi điểm thấp.
 */
export const REPUTATION_TOPICS = ['CLEANLINESS', 'SERVICE', 'FACILITIES', 'FNB', 'SPA'] as const;
export type ReputationTopic = (typeof REPUTATION_TOPICS)[number];
export const REPUTATION_TOPIC_LABEL: Record<ReputationTopic, string> = {
  CLEANLINESS: 'Vệ sinh, sạch sẽ',
  SERVICE: 'Thái độ, phục vụ',
  FACILITIES: 'Cơ sở vật chất',
  FNB: 'Ăn uống',
  SPA: 'Spa',
};

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const has = (text: string, kw: string) => new RegExp(`(^|[^a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i').test(text);

/** Từ khoá đã bỏ dấu (tiếng Việt) và tiếng Anh, khớp nguyên từ / cụm từ */
export const TOPIC_KEYWORDS: Record<ReputationTopic, string[]> = {
  // tránh từ một âm tiết dễ nhầm sau khi bỏ dấu ("ban": bẩn / bạn / bàn, "hoi": hôi / hỏi / hơi, "kien": kiến / ý kiến)
  CLEANLINESS: ['do ban', 'rat ban', 'hoi ban', 'ban thiu', 'sach se', 'khong sach', 've sinh', 'don phong', 'don dep', 'con gian', 'con kien', 'con muoi', 'am moc', 'mui hoi', 'boc mui', 'soi toc', 'vet ban', 'ga giuong', 'khan tam', 'dirty', 'clean', 'cleanliness', 'dust', 'dusty', 'stain', 'stained', 'smell', 'smelly', 'mold', 'mould', 'hair', 'cockroach', 'bed bug', 'bedbug', 'housekeeping', 'towel', 'towels', 'sheets', 'filthy'],
  SERVICE: ['nhan vien', 'le tan', 'phuc vu', 'thai do', 'nhiet tinh', 'than thien', 'cham soc', 'cho lau', 'quan ly', 'nhan phong', 'tra phong', 'staff', 'service', 'reception', 'receptionist', 'friendly', 'rude', 'helpful', 'unhelpful', 'welcoming', 'manager', 'waited'],
  FACILITIES: ['giuong cung', 'giuong nho', 'dieu hoa', 'may lanh', 'nong lanh', 'voi sen', 'nuoc nong', 'wifi', 'mang yeu', 'mat mang', 'thang may', 'ho boi', 'be boi', 'tieng on', 'on ao', 'cach am', 'tivi', 'ban cong', 'bi hong', 'cu ky', 'xuong cap', 'phong tam', 'mattress', 'uncomfortable bed', 'air conditioning', 'aircon', 'shower', 'hot water', 'pool', 'elevator', 'lift', 'noise', 'noisy', 'broken', 'outdated', 'tv', 'balcony', 'bathroom'],
  FNB: ['an sang', 'do an', 'mon an', 'nha hang', 'buffet', 'do uong', 'ca phe', 'quay bar', 'dau bep', 'an ngon', 'breakfast', 'food', 'restaurant', 'dinner', 'lunch', 'drink', 'drinks', 'coffee', 'bar', 'menu', 'tasty', 'delicious', 'meal'],
  SPA: ['spa', 'massage', 'mat xa', 'tri lieu', 'ky thuat vien', 'xong hoi', 'goi dau', 'treatment', 'therapist', 'sauna', 'facial'],
};

/** Từ một âm tiết CÓ DẤU, khớp trên chữ gốc (giữ dấu) nên không nhầm "bẩn" với "bạn / bàn", "hôi" với "hỏi / hơi" */
export const TOPIC_KEYWORDS_ACCENTED: Partial<Record<ReputationTopic, string[]>> = {
  CLEANLINESS: ['bẩn', 'dơ', 'hôi'],
};
const hasAccented = (text: string, kw: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${kw}([^\\p{L}\\p{N}]|$)`, 'u').test(text);

/** Chủ đề của một đánh giá; không khớp gì → [] (người ghi tự chọn) */
export function classifyTopics(title: string | null | undefined, body: string): ReputationTopic[] {
  const raw = `${title ?? ''} ${body}`.normalize('NFC').toLowerCase();
  const text = strip(raw);
  return REPUTATION_TOPICS.filter((t) => TOPIC_KEYWORDS[t].some((k) => has(text, k)) || (TOPIC_KEYWORDS_ACCENTED[t] ?? []).some((k) => hasAccented(raw, k)));
}

export const RECOVERY_STATUSES = ['UNANSWERED', 'OUTREACH_SENT', 'RESOLVED'] as const;
export type RecoveryStatus = (typeof RECOVERY_STATUSES)[number];
export const RECOVERY_STATUS_LABEL: Record<RecoveryStatus, string> = { UNANSWERED: 'Chưa liên hệ', OUTREACH_SENT: 'Đã liên hệ khách', RESOLVED: 'Đã xử lý xong' };

/**
 * Điểm thấp cần khôi phục: thang 5 dưới 4,0; thang 10 dưới 7,5 (so trên điểm gốc của kênh, không so sau quy đổi).
 * Ngưỡng đổi được (REPUTATION_RECOVERY_BELOW_5 / _10).
 */
export function needsRecovery(rating: number, scale: 5 | 10, opts: { below5?: number; below10?: number } = {}): boolean {
  return scale === 10 ? rating < (opts.below10 ?? 7.5) : rating < (opts.below5 ?? 4);
}

/** Hạn liên hệ khách: reviewedAt hoặc lúc ghi nhận (lấy muộn hơn) + số phút SLA (mặc định 30) */
export function recoveryDueAt(recordedAt: Date, slaMinutes = 30): Date {
  return new Date(recordedAt.getTime() + slaMinutes * 60_000);
}
