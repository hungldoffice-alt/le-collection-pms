/** Phase 123: dấu hiệu phòng có người ở mà PMS ghi trống / huỷ / không đến / đã trả */
export interface SignalRow {
  id: string; room: string; kind: string; label: string; severity: 'CRITICAL' | 'HIGH' | 'MEDIUM'; occurredAt: string; businessDate: string;
  pmsState: string; pmsLabel: string; reservationId: string | null; reservationCode: string | null; detail: Record<string, unknown>;
  alerted: boolean; status: 'OPEN' | 'CLEARED'; clearedBy: string | null; clearedAt: string | null; clearNote: string | null;
}
export interface SignalList { from: string; to: string; lockEvents: number; rows: SignalRow[] }
export interface LockEventIn { roomNumber: string; occurredAt: string; cardKind?: 'GUEST' | 'STAFF' | 'MASTER' | 'UNKNOWN'; credentialRef?: string }

const KIND: Record<string, LockEventIn['cardKind']> = { guest: 'GUEST', khach: 'GUEST', 'khách': 'GUEST', staff: 'STAFF', 'nhân viên': 'STAFF', 'nhan vien': 'STAFF', master: 'MASTER', 'tổng': 'MASTER', tong: 'MASTER' };
/**
 * Đọc tệp CSV lượt mở khoá: phòng, giờ (yyyy-mm-dd hh:mm hoặc dd/mm/yyyy hh:mm, giờ Việt Nam), loại thẻ, mã thẻ.
 * Dòng tiêu đề (có chữ "phòng" / "room") được bỏ qua. Trả về các dòng đọc được và các dòng lỗi.
 */
export function parseLockCsv(text: string): { events: LockEventIn[]; errors: string[] } {
  const events: LockEventIn[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const cols = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (!cols[0] || /^(phòng|phong|room)$/i.test(cols[0])) return;
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/.exec(cols[1] ?? '') ?? (() => { const d = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{1,2}):(\d{2})/.exec(cols[1] ?? ''); return d ? [d[0], d[3], d[2].padStart(2, '0'), d[1].padStart(2, '0'), d[4], d[5]] : null; })();
    if (!m) { errors.push(`Dòng ${i + 1}: giờ không đọc được "${cols[1] ?? ''}"`); return; }
    const iso = `${m[1]}-${m[2]}-${m[3]}T${String(m[4]).padStart(2, '0')}:${m[5]}:00+07:00`;
    events.push({ roomNumber: cols[0], occurredAt: iso, cardKind: KIND[(cols[2] ?? '').toLowerCase()] ?? 'UNKNOWN', credentialRef: cols[3] || undefined });
  });
  return { events, errors };
}
