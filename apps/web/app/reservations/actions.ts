'use server';
import { revalidatePath } from 'next/cache';
import type { Availability, FolioDetail, FolioPrints, PaymentRequest } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { vnd, type Notice } from '@/lib/notice';

/** "phòng 101, 102 · Nguyễn Văn A" cho câu báo; lỗi thì bỏ qua (câu chung) */
type ResLite = { code: string; guest?: { fullName?: string } | null; rooms?: { room?: { number?: string } | null }[] };
async function who(id: string) {
  const r = await api<ResLite>(`/reservations/${id}`);
  const rooms = (r.rooms ?? []).map((x) => x.room?.number).filter(Boolean).join(', ');
  return { code: r.code, guest: r.guest?.fullName ?? '', rooms: rooms ? `phòng ${rooms}` : r.code };
}

type Result<T = unknown> = { error?: string; data?: T; notice?: Notice };
async function run<T>(fn: () => Promise<T>, paths: string[] = [], notice?: (data: T) => Promise<Notice | undefined> | Notice | undefined): Promise<Result<T>> {
  try {
    const data = await fn();
    for (const p of ['/reservations', '/front-desk', '/tape-chart', ...paths]) revalidatePath(p);
    let n: Notice | undefined;
    try { n = notice ? await notice(data) : undefined; } catch { n = undefined; }
    return n ? { data, notice: n } : { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown, idemKey?: string) => api<T>(path, { method, body: JSON.stringify(body ?? {}), headers: idemKey ? { 'Idempotency-Key': idemKey } : undefined });

export type SisterAvailability = { from: string; to: string; nights: number; properties: { propertyId: string; name: string; available: number; roomTypes: { code: string; name: string; maxAdults: number; baseRate: string; available: number; totalRooms: number }[] }[] };
export const sisterAvailability = async (propertyId: string, from: string, to: string) => {
  try {
    return { data: await api<SisterAvailability>(`/properties/${propertyId}/sister-availability?from=${from}&to=${to}`) };
  } catch (e) {
    return { error: e instanceof ApiError ? (Array.isArray(e.message) ? e.message.join(', ') : e.message) : 'Không tải được phòng trống cơ sở chị em' };
  }
};

/** Phase 118: cơ sở chị em theo thứ tự ưu tiên nhận khách (kế hoạch chuyển khách của cụm) và số phòng còn trống */
export type WalkOptions = { reservationId: string; code: string; rooms: number; cluster: string | null; firstWithRooms: string | null; options: { propertyId: string; name: string; rank: number; note: string | null; available: number; enough: boolean }[] };
export const walkOptions = async (id: string) => {
  try {
    return { data: await api<WalkOptions>(`/reservations/${id}/walk-options`) };
  } catch (e) {
    return { error: e instanceof ApiError ? (Array.isArray(e.message) ? e.message.join(', ') : e.message) : 'Không tải được kế hoạch chuyển khách' };
  }
};

export const availability = async (propertyId: string, from: string, to: string) => {
  try {
    return { data: await api<Availability>(`/properties/${propertyId}/availability?from=${from}&to=${to}`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const createReservation = async (body: Record<string, unknown>) => run(() => send<{ id: string; code: string }>('/reservations', 'POST', body), [], (d) => ({ text: `Đã tạo đặt phòng ${d.code}` }));
export const updateReservation = async (id: string, body: Record<string, unknown>) => run(() => send(`/reservations/${id}`, 'PATCH', body), [`/reservations/${id}`]);
/** Rà giao diện 13/12: mã VietQR động đúng bằng số dư folio, mở trang /pay/<mã> cho khách quét */
export const folioVietQr = async (folioId: string) => run(() => send<PaymentRequest>(`/folios/${folioId}/payment-requests`, 'POST'));
export const checkIn = async (id: string, dirtyReason?: string, idReason?: string) => run(() => send(`/reservations/${id}/check-in`, 'POST', dirtyReason || idReason ? { dirtyReason, idReason } : undefined), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã nhận ${w.rooms}${w.guest ? ` cho khách ${w.guest}` : ''}` }; });
export const checkOut = async (id: string, payments: { folioId: string; method: string; amount: string; reference?: string }[] = [], ackOpenIncidents = false) => run(() => send(`/reservations/${id}/check-out`, 'POST', { payments, ...(ackOpenIncidents ? { ackOpenIncidents: true } : {}) }), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã trả ${w.rooms}${w.guest ? `, khách ${w.guest}` : ''}`, detail: 'Phòng chuyển sang Bẩn để buồng phòng dọn.', undo: { key: 'undoCheckOut', args: [id], perm: 'FO.CHECKOUT.UNDO' } }; });
export const undoCheckOut = async (id: string, reason?: string) => run(() => send(`/reservations/${id}/undo-check-out`, 'POST', reason ? { reason } : undefined), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã huỷ trả phòng, ${w.rooms} trở lại đang ở` }; });
export const addFolio = async (id: string, label: string) => run(() => send(`/reservations/${id}/folios`, 'POST', { label }), [`/reservations/${id}`], () => ({ text: `Đã thêm folio "${label}"` }));
export const voidLine = async (lineId: string, resId: string, reason: string) => run(() => send(`/folio-lines/${lineId}/void`, 'POST', { reason }), [`/reservations/${resId}`], () => ({ text: 'Đã huỷ khoản phí' }));
export const voidPayment = async (folioId: string, paymentId: string, resId: string, reason: string) => run(() => send(`/folios/${folioId}/payments/${paymentId}/void`, 'POST', { reason }), [`/reservations/${resId}`], () => ({ text: 'Đã huỷ khoản thanh toán' }));
export const transferItems = async (folioId: string, resId: string, body: { toFolioId: string; lineIds: string[]; paymentIds: string[]; reason?: string }) => run(() => send<{ moved: number; reposted: number }>(`/folios/${folioId}/transfer`, 'POST', body), [`/reservations/${resId}`], (d) => ({ text: `Đã chuyển ${d.moved + d.reposted} khoản sang folio khác` }));
export const cancelReservation = async (id: string, reason: string, feeAmount?: string) => run(() => send(`/reservations/${id}/cancel`, 'POST', { reason, feeAmount }), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã huỷ đặt phòng ${w.code}${w.guest ? ` của khách ${w.guest}` : ''}`, detail: feeAmount && feeAmount !== '0' ? `Phí huỷ ${vnd(feeAmount)} đã ghi vào folio.` : undefined, undo: { key: 'reinstate', args: [id], perm: 'FO.RES.REINSTATE', label: 'Khôi phục' } }; });
export const noShow = async (id: string, reason?: string, feeAmount?: string) => run(() => send(`/reservations/${id}/no-show`, 'POST', { reason, feeAmount }), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã đánh dấu không đến: ${w.code}${w.guest ? `, khách ${w.guest}` : ''}`, detail: feeAmount && feeAmount !== '0' ? `Phí no-show ${vnd(feeAmount)} đã ghi vào folio.` : undefined }; });
export type FeeQuote = { kind: 'CANCEL' | 'NO_SHOW'; amount: string; nights: number; free: boolean; policy: string };
export const cancelFee = async (id: string, kind: 'CANCEL' | 'NO_SHOW') => run(() => api<FeeQuote>(`/reservations/${id}/cancel-fee?kind=${kind}`));
export const moveRoom = async (id: string, body: { reservationRoomId: string; roomId: string; ratePerNight?: string; reason?: string; dirtyReason?: string }) => run(() => send<{ from: string; to: string; fromDate: string }>(`/reservations/${id}/move-room`, 'POST', body), [`/reservations/${id}`], (d) => ({ text: `Đã chuyển khách từ phòng ${d.from} sang phòng ${d.to}` }));
export const changeDates = async (id: string, checkIn: string, checkOut: string) => run(() => send<{ added: number; released: number }>(`/reservations/${id}/change-dates`, 'POST', { checkIn, checkOut }), [`/reservations/${id}`], () => ({ text: `Đã đổi ngày ở: ${checkIn} → ${checkOut}` }));
export const setRate = async (id: string, reservationRoomId: string, ratePerNight: string, reason: string) => run(() => send(`/reservations/${id}/rate`, 'POST', { reservationRoomId, ratePerNight, reason }), [`/reservations/${id}`], () => ({ text: `Đã đổi giá phòng thành ${vnd(ratePerNight)}/đêm` }));
export const folioDetail = async (folioId: string) => {
  try {
    return { data: await api<FolioDetail>(`/folios/${folioId}`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
/** Ghi nhật ký một lần in folio giao khách (không làm mới trang) */
export const recordFolioPrint = async (folioId: string, lang: string) => {
  try {
    return { data: await send<FolioPrints>(`/folios/${folioId}/prints`, 'POST', { lang }) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
/** Phase 131: ví điểm thưởng của khách gắn với folio (để thu bằng điểm) */
export type FolioLoyalty = { enabled: boolean; pointValue: number; member: { guestId: string | null; fullName: string; phone: string; points: string; value: string; nextExpiry: { date: string; points: string } | null } };
export const folioLoyalty = async (folioId: string) => {
  try {
    return { data: await api<FolioLoyalty>(`/folios/${folioId}/loyalty`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const addCharge = async (folioId: string, resId: string, body: { department: string; gross: string; description: string }, idemKey?: string) => run(() => send(`/folios/${folioId}/charges`, 'POST', body, idemKey), [`/reservations/${resId}`], () => ({ text: `Đã ghi phí ${body.description}: ${vnd(body.gross)}` }));
export const fxAdjust = async (folioId: string, resId: string, reason: string) => run(() => send(`/folios/${folioId}/fx-adjust`, 'POST', { reason }), [`/reservations/${resId}`], () => ({ text: 'Đã khép chênh lệch tỷ giá, folio về 0' }));
export const addPayment = async (folioId: string, resId: string, body: { method: string; agentId?: string; amount?: string; currency?: string; foreignAmount?: string; vndAmount?: string; reference?: string; voucherCode?: string; isDeposit?: boolean; reason?: string; cardScheme?: string }, idemKey?: string) => run(() => send(`/folios/${folioId}/payments`, 'POST', body, idemKey), [`/reservations/${resId}`], () => ({ text: `${body.isDeposit ? 'Đã nhận tiền cọc' : 'Đã thu'} ${body.currency && body.currency !== 'VND' ? `${body.foreignAmount ?? ''} ${body.currency}` : vnd(body.amount)}` }));
export const addWaitlist = async (body: Record<string, unknown>) => run(() => send<{ id: string; code: string }>('/reservations/waitlist', 'POST', body));
export const createOverbook = async (body: Record<string, unknown>) => run(() => send<{ id: string; code: string }>('/reservations/overbook', 'POST', body), [], (d) => ({ text: `Đã nhận đặt phòng bán vượt ${d.code}`, detail: 'Chưa xếp phòng: xếp phòng trước ngày đến, hoặc chuyển khách nếu hết phòng thật.' }));
export const walkReservation = async (id: string, body: { destinationPropertyId?: string; destination: string; reason: string; compensation?: string; skipReason?: string }) => run(() => send<{ code: string; walkedTo: string }>(`/reservations/${id}/walk`, 'POST', body), [`/reservations/${id}`], (d) => ({ text: `Đã chuyển khách ${d.code} sang ${d.walkedTo}` }));
/** Phase 118: lưu cụm và thứ tự cơ sở chị em nhận khách */
export const saveWalkPlan = async (propertyId: string, body: { cluster: string; sisters: { propertyId: string; note?: string }[] }) => run(() => send<{ cluster: string }>(`/properties/${propertyId}/walk-plan`, 'PUT', body), ['/overbook'], (d) => ({ text: `Đã lưu kế hoạch chuyển khách cụm ${d.cluster}` }));
export const setOverbookLimit = async (propertyId: string, body: { roomTypeId: string; from: string; to: string; limit: number; reason: string }) => run(() => send<{ nights: number }>(`/properties/${propertyId}/overbook-limits`, 'POST', body), ['/overbook'], (d) => ({ text: `Đã đặt giới hạn bán vượt ${body.limit} phòng cho ${d.nights} đêm` }));
export const confirmTentative = async (id: string, note?: string) => run(() => send(`/reservations/${id}/confirm`, 'POST', note ? { note } : {}), [`/reservations/${id}`, '/reservations']);
export const setTentativeOption = async (id: string, optionUntil: string, reason?: string) => run(() => send(`/reservations/${id}/option`, 'POST', { optionUntil, ...(reason ? { reason } : {}) }), [`/reservations/${id}`, '/reservations']);
export const confirmWaitlist = async (id: string, roomIds?: string[]) => run(() => send(`/reservations/${id}/confirm-waitlist`, 'POST', roomIds?.length ? { roomIds } : {}), [`/reservations/${id}`]);
export const reinstate = async (id: string) => run(() => send(`/reservations/${id}/reinstate`, 'POST'), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã khôi phục đặt phòng ${w.code}` }; });
export const copyReservation = async (id: string, checkIn: string, checkOut: string) => run(() => send<{ id: string; code: string }>(`/reservations/${id}/copy`, 'POST', { checkIn, checkOut }), [], (d) => ({ text: `Đã sao chép thành đặt phòng ${d.code}` }));
export const setExtraBed = async (id: string, body: { reservationRoomId: string; extraBeds: number; extraBedRate?: string }) => run(() => send(`/reservations/${id}/extra-bed`, 'POST', body), [`/reservations/${id}`]);
export const addSharer = async (id: string, body: { fullName: string; nationality?: string; roomId?: string; ownFolio?: boolean }) => run(() => send(`/reservations/${id}/sharers`, 'POST', body), [`/reservations/${id}`]);
export const breakShare = async (id: string, occupantId: string) => run(() => send(`/reservations/${id}/sharers/${occupantId}/break`, 'POST'), [`/reservations/${id}`]);

// Phase 30: sự cố trong kỳ ở
export const addIncident = async (id: string, input: { category: string; severity: string; description: string; roomNumber?: string }) =>
  run(() => send(`/reservations/${id}/incidents`, 'POST', input), [`/reservations/${id}`, '/requests'], () => ({ text: 'Đã ghi sự cố' }));
export const updateIncident = async (resId: string, incidentId: string, input: { status: string; recoveryNote?: string; compensation?: string }) =>
  run(() => send(`/incidents/${incidentId}`, 'PATCH', input), [`/reservations/${resId}`, '/requests'], () => ({ text: input.status === 'RESOLVED' ? 'Đã đóng sự cố' : 'Đã cập nhật sự cố' }));
// Phase 31: thẻ phòng
/** Phase 116: cấp lại QR dịch vụ phòng của lượt ở (QR cũ hết hiệu lực ngay) */
export const reissueStayPasses = async (id: string) => run(() => send<{ passes: { revokedAt: string | null }[] }>(`/reservations/${id}/stay-passes/reissue`, 'POST', {}), [`/reservations/${id}`], () => ({ text: 'Đã cấp QR mới, QR cũ không dùng được nữa' }));
export const reissueKeys = async (id: string, reason: string) => run(() => send<{ revoked: number; issued: number }>(`/reservations/${id}/keys/reissue`, 'POST', { reason }), [`/reservations/${id}`], (d) => ({ text: `Đã thu hồi ${d.revoked} thẻ, cấp ${d.issued} thẻ mới` }));

/** Quy tắc định tuyến folio của đặt phòng (bản sửa 4 sau đánh giá kiến trúc) */
export type FolioRoute = { id: string; targetFolioId: string; departments: string[]; allDepartments: boolean; departmentNames: string[]; note: string | null; createdBy: string; createdAt: string; endedBy: string | null; endedAt: string | null; targetFolio: { id: string; label: string; status: string } };
export const folioRoutes = async (resId: string) => {
  try {
    return { data: await api<FolioRoute[]>(`/reservations/${resId}/folio-routes`) };
  } catch (e) {
    return { error: e instanceof ApiError ? (Array.isArray(e.message) ? e.message.join(', ') : e.message) : 'Không tải được quy tắc định tuyến' };
  }
};
export const addFolioRoute = async (resId: string, body: { targetFolioId?: string; newFolioLabel?: string; departments?: string[]; allDepartments?: boolean; note?: string }) =>
  run(() => send<FolioRoute>(`/reservations/${resId}/folio-routes`, 'POST', body), [`/reservations/${resId}`], () => ({ text: 'Đã đặt quy tắc định tuyến folio', detail: 'Áp cho các khoản ghi từ bây giờ. Khoản đã ghi thì dùng "Chuyển dòng".' }));
export const endFolioRoute = async (resId: string, ruleId: string) => run(() => send(`/reservations/${resId}/folio-routes/${ruleId}/end`, 'POST', {}), [`/reservations/${resId}`], () => ({ text: 'Đã kết thúc quy tắc định tuyến' }));
