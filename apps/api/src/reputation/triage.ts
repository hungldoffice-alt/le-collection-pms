/**
 * Phase 43: phân loại đánh giá. Điểm quy về thang 5 nhân 10 (45 = 4,5 sao). Từ khoá tiếng Việt (có/không dấu) và tiếng Anh.
 * Đánh giá < 4,0 hoặc có vấn đề an toàn / vệ sinh: trả lời phải được quản lý duyệt, không bao giờ tự đăng.
 */
const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

export const REVIEW_TAGS: Record<string, string[]> = {
  SAFETY: ['an toan', 'nguy hiem', 'chay', 'trom', 'mat cap', 'mat do', 'bi thuong', 'chan thuong', 'dien giat', 'te nga', 'unsafe', 'danger', 'fire', 'theft', 'stolen', 'injur', 'hurt', 'electric shock', 'slipp', 'security'],
  HYGIENE: ['ban', 'do ban', 'gian', 'ret', 'rep', 'moc', 'hoi', 'mui', 'toc', 'ngo doc', 'dau bung', 'dirty', 'filthy', 'stain', 'cockroach', 'roach', 'bed bug', 'bedbug', 'mold', 'mould', 'smell', 'stink', 'hair', 'food poison', 'unclean', 'insect', 'ant'],
  STAFF: ['nhan vien', 'le tan', 'phuc vu', 'thai do', 'staff', 'reception', 'service', 'rude', 'friendly'],
  NOISE: ['on ao', 'tieng on', 'noise', 'noisy', 'loud'],
  FOOD: ['an sang', 'do an', 'mon an', 'breakfast', 'food', 'restaurant', 'dinner'],
  VALUE: ['dat', 'gia', 'khong xung', 'price', 'expensive', 'overpriced', 'value'],
  WIFI: ['wifi', 'internet', 'mang'],
};
export const CRITICAL_TAGS = ['SAFETY', 'HYGIENE'];
const NEGATIVE = ['te', 'that vong', 'kem', 'khong hai long', 'khong bao gio', 'terrible', 'awful', 'horrible', 'worst', 'disappoint', 'never again', 'poor', 'bad'];

/** Khớp nguyên từ/cụm từ (tránh "ban" khớp "ban cong", chỉ khớp ở ranh giới từ) */
const has = (text: string, kw: string) => new RegExp(`(^|[^a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text);

export function triageReview(rating10: number, title: string | null | undefined, body: string) {
  const text = strip(`${title ?? ''} ${body}`);
  const tags = Object.entries(REVIEW_TAGS).filter(([, kws]) => kws.some((k) => has(text, k))).map(([t]) => t);
  // "ban" (bẩn) quá ngắn: chỉ tính khi đứng riêng, không phải "ban cong" (ban công), "ban dem" (ban đêm), "ban be"
  if (tags.includes('HYGIENE') && !REVIEW_TAGS.HYGIENE.filter((k) => k !== 'ban').some((k) => has(text, k)) && /(^|[^a-z])ban (cong|dem|ngay|be|an|lam viec)/.test(text)) tags.splice(tags.indexOf('HYGIENE'), 1);
  const negWords = NEGATIVE.some((k) => has(text, k));
  const sentiment = rating10 >= 40 && !negWords ? 'POSITIVE' : rating10 < 30 || (negWords && rating10 < 40) ? 'NEGATIVE' : 'NEUTRAL';
  const critical = tags.filter((t) => CRITICAL_TAGS.includes(t));
  const needsApproval = rating10 < 40 || critical.length > 0;
  return { tags, sentiment, needsApproval, reasons: [...(rating10 < 40 ? [`Điểm ${rating10 / 10}/5 dưới 4,0`] : []), ...critical.map((t) => (t === 'SAFETY' ? 'Có nội dung về an toàn' : 'Có nội dung về vệ sinh'))] };
}

/** Điểm theo thang của kênh → thang 5 nhân 10 (Booking, Agoda, Expedia, Traveloka thang 10; Google, Tripadvisor, Airbnb thang 5) */
export function toRating10(rating: number, scale: 5 | 10) {
  const r = scale === 10 ? rating / 2 : rating;
  return Math.round(Math.min(5, Math.max(0, r)) * 10);
}
