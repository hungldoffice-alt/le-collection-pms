'use server';
import { revalidatePath } from 'next/cache';
import type { Availability, FolioDetail, FolioPrints, PaymentRequest, ReservationOverview } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, methodVi, timeOf, vnd, type Notice } from '@/lib/notice';

/** "phòng 101, 102 · Nguyễn Văn A" cho câu báo; lỗi thì bỏ qua (câu chung) */
type ResLite = { code: string; guest?: { fullName?: string } | null; rooms?: { room?: { number?: string } | null }[]; folios?: { id: string; label: string }[] };
async function who(id: string) {
  const r = await api<ResLite>(`/reservations/${id}`);
  const rooms = (r.rooms ?? []).map((x) => x.room?.number).filter(Boolean).join(', ');
  const guest = r.guest?.fullName ?? '';
  return {
    code: r.code, guest, rooms: rooms ? `phòng ${rooms}` : r.code,
    /** "đặt phòng LC-0012, phòng 101, khách Nguyễn Văn A" */
    full: [`đặt phòng ${r.code}`, rooms && `phòng ${rooms}`, guest && `khách ${guest}`].filter(Boolean).join(', '),
    folio: (fid?: string) => { const l = r.folios?.find((f) => f.id === fid)?.label; return l ? `folio ${l}` : 'folio'; },
  };
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const neg = (v?: string) => !!v?.startsWith('-');
/** Câu phụ sau khi ghi tiền: của ai, đặt phòng nào, folio còn phải thu bao nhiêu */
async function folioDetailLine(w: Awaited<ReturnType<typeof who>>, folioId: string) {
  const f = await api<FolioDetail>(`/folios/${folioId}`).catch(() => null);
  const b = f?.totals.balance;
  const left = b == null ? '' : neg(b) ? `Khách trả dư ${vnd(b.slice(1))}.` : b === '0' ? 'Đã thu đủ, folio hết nợ.' : `Còn phải thu ${vnd(b)}.`;
  return `${w.guest ? `Khách ${w.guest}, đặt` : 'Đặt'} phòng ${w.code}. ${left}`.trim();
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
export const createReservation = async (body: Record<string, unknown>) => run(() => send<{ id: string; code: string }>('/reservations', 'POST', body), [], async (d) => { const w = await who(d.id); return { text: `Đã tạo đặt phòng ${d.code}${w.guest ? ` cho khách ${w.guest}` : ''}`, detail: w.rooms === w.code ? undefined : cap(w.rooms) }; });
export const updateReservation = async (id: string, body: Record<string, unknown>) => run(() => send(`/reservations/${id}`, 'PATCH', body), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã lưu thay đổi của ${w.full}` }; });
/** Rà giao diện 13/12: mã VietQR động đúng bằng số dư folio, mở trang /pay/<mã> cho khách quét */
export const folioVietQr = async (folioId: string) => run(() => send<PaymentRequest>(`/folios/${folioId}/payment-requests`, 'POST'), [], (d) => ({ text: `Đã tạo mã VietQR ${vnd(d.amount)}`, detail: `Mã thanh toán ${d.paymentRef}. Đưa khách quét, tiền về thì folio tự ghi.` }));
export const checkIn = async (id: string, dirtyReason?: string, idReason?: string) => run(() => send(`/reservations/${id}/check-in`, 'POST', dirtyReason || idReason ? { dirtyReason, idReason } : undefined), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã nhận ${w.rooms}${w.guest ? ` cho khách ${w.guest}` : ''}`, detail: `Đặt phòng ${w.code}` }; });
export const checkOut = async (id: string, payments: { folioId: string; method: string; amount: string; reference?: string }[] = [], ackOpenIncidents = false, waiveRoomNightReason?: string) => run(() => send(`/reservations/${id}/check-out`, 'POST', { payments, ...(ackOpenIncidents ? { ackOpenIncidents: true } : {}), ...(waiveRoomNightReason ? { waiveRoomNightReason } : {}) }), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã trả ${w.rooms}${w.guest ? `, khách ${w.guest}` : ''}`, detail: `${payments.length ? `Đã thu ${payments.map((p) => `${vnd(p.amount)} ${methodVi(p.method)}`).join(', ')}. ` : ''}Đặt phòng ${w.code}. Phòng chuyển sang Bẩn để buồng phòng dọn.`, undo: { key: 'undoCheckOut', args: [id], perm: 'FO.CHECKOUT.UNDO' } }; });
/** Dữ liệu cho hộp "Thu tiền và trả phòng" mở từ Quầy lễ tân và ô tìm kiếm: folio, đêm chưa ghi tiền, số sự cố còn mở. Chỉ đọc. */
export const checkoutContext = async (id: string): Promise<Result<{ r: ReservationOverview; openIncidents: number }>> => {
  try {
    const [r, incidents] = await Promise.all([api<ReservationOverview>(`/reservations/${id}/overview`), api<{ status: string }[]>(`/reservations/${id}/incidents`).catch(() => null)]);
    return { data: { r, openIncidents: r.status === 'CHECKED_IN' ? incidents?.filter((i) => i.status !== 'RESOLVED').length ?? 0 : 0 } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
/** Ghi tiền phòng các đêm chưa ghi (khách đi trước kiểm toán đêm): đủ, hoặc một phần kèm lý do */
export const chargeRoomNights = async (id: string, body: { mode: 'FULL' | 'PARTIAL'; amount?: string; reason?: string }) => run(() => send<{ charged: string }>(`/reservations/${id}/room-night-charge`, 'POST', body), [`/reservations/${id}`], async (d) => { const w = await who(id); return { text: `Đã ghi ${vnd(d.charged)} tiền phòng vào folio`, detail: `${cap(w.full)}. Thu tiền rồi trả phòng.` }; });
export const undoCheckOut = async (id: string, reason?: string) => run(() => send(`/reservations/${id}/undo-check-out`, 'POST', reason ? { reason } : undefined), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã huỷ trả phòng, ${w.rooms} trở lại đang ở`, detail: cap(w.full) }; });
export const addFolio = async (id: string, label: string) => run(() => send(`/reservations/${id}/folios`, 'POST', { label }), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã thêm folio "${label}" cho ${w.full}` }; });
export const voidLine = async (lineId: string, resId: string, reason: string) => run(() => send<{ gross?: string; folioId?: string } | null>(`/folio-lines/${lineId}/void`, 'POST', { reason }), [`/reservations/${resId}`], async (d) => { const w = await who(resId); return { text: `Đã huỷ khoản phí${d?.gross ? ` ${vnd(d.gross.replace('-', ''))}` : ''} trên ${w.folio(d?.folioId)}, ${w.rooms}`, detail: `${cap(w.full)}. Lý do: ${reason}` }; });
export const voidPayment = async (folioId: string, paymentId: string, resId: string, reason: string) => run(() => send<{ amount?: string; method?: string } | null>(`/folios/${folioId}/payments/${paymentId}/void`, 'POST', { reason }), [`/reservations/${resId}`], async (d) => { const w = await who(resId); return { text: `Đã huỷ khoản thu${d?.amount ? ` ${vnd(d.amount.replace('-', ''))}` : ''}${d?.method ? ` ${methodVi(d.method)}` : ''} trên ${w.folio(folioId)}, ${w.rooms}`, detail: `${await folioDetailLine(w, folioId)} Lý do: ${reason}` }; });
export const transferItems = async (folioId: string, resId: string, body: { toFolioId: string; lineIds: string[]; paymentIds: string[]; reason?: string }) => run(() => send<{ moved: number; reposted: number }>(`/folios/${folioId}/transfer`, 'POST', body), [`/reservations/${resId}`], async (d) => { const w = await who(resId); return { text: `Đã chuyển ${d.moved + d.reposted} khoản từ ${w.folio(folioId)} sang ${w.folio(body.toFolioId)}`, detail: cap(w.full) }; });
export const cancelReservation = async (id: string, reason: string, feeAmount?: string) => run(() => send(`/reservations/${id}/cancel`, 'POST', { reason, feeAmount }), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã huỷ đặt phòng ${w.code}${w.guest ? ` của khách ${w.guest}` : ''}`, detail: feeAmount && feeAmount !== '0' ? `Phí huỷ ${vnd(feeAmount)} đã ghi vào folio.` : undefined, undo: { key: 'reinstate', args: [id], perm: 'FO.RES.REINSTATE', label: 'Khôi phục' } }; });
export const noShow = async (id: string, reason?: string, feeAmount?: string) => run(() => send(`/reservations/${id}/no-show`, 'POST', { reason, feeAmount }), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã đánh dấu không đến: ${w.code}${w.guest ? `, khách ${w.guest}` : ''}`, detail: feeAmount && feeAmount !== '0' ? `Phí no-show ${vnd(feeAmount)} đã ghi vào folio.` : undefined }; });
export type FeeQuote = { kind: 'CANCEL' | 'NO_SHOW'; amount: string; nights: number; free: boolean; policy: string };
export const cancelFee = async (id: string, kind: 'CANCEL' | 'NO_SHOW') => run(() => api<FeeQuote>(`/reservations/${id}/cancel-fee?kind=${kind}`));
export const moveRoom = async (id: string, body: { reservationRoomId: string; roomId: string; ratePerNight?: string; reason?: string; dirtyReason?: string }) => run(() => send<{ from: string; to: string; fromDate: string }>(`/reservations/${id}/move-room`, 'POST', body), [`/reservations/${id}`], async (d) => { const w = await who(id); return { text: `Đã chuyển ${w.guest ? `khách ${w.guest}` : 'khách'} từ phòng ${d.from} sang phòng ${d.to}`, detail: `Đặt phòng ${w.code}, từ đêm ${dayOf(d.fromDate)}` }; });
export const changeDates = async (id: string, checkIn: string, checkOut: string) => run(() => send<{ added: number; released: number }>(`/reservations/${id}/change-dates`, 'POST', { checkIn, checkOut }), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã đổi ngày ở của ${w.rooms}: ${dayOf(checkIn)} đến ${dayOf(checkOut)}`, detail: cap(w.full) }; });
export const setRate = async (id: string, reservationRoomId: string, ratePerNight: string, reason: string) => run(() => send(`/reservations/${id}/rate`, 'POST', { reservationRoomId, ratePerNight, reason }), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã đổi giá ${w.rooms} thành ${vnd(ratePerNight)}/đêm`, detail: `${cap(w.full)}. Lý do: ${reason}` }; });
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
/** Folio điều chỉnh sau trả phòng (kế toán, quản lý; lý do bắt buộc) */
export const openAdjustmentFolio = async (id: string, reason: string) => run(() => send(`/reservations/${id}/adjustment-folios`, 'POST', { reason }), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã mở folio điều chỉnh sau trả phòng cho ${w.full}` }; });
export const addAdjustment = async (folioId: string, resId: string, body: { department: string; gross: string; description: string; serviceDate?: string }, idemKey?: string) => run(() => send(`/folios/${folioId}/adjustments`, 'POST', body, idemKey), [`/reservations/${resId}`], async () => { const w = await who(resId); return { text: `Đã ghi điều chỉnh ${body.description}: ${body.gross.startsWith('-') ? '−' + vnd(body.gross.slice(1)) : vnd(body.gross)} vào ${w.folio(folioId)}` }; });
export const closeAdjustment = async (folioId: string, resId: string) => run(() => send(`/folios/${folioId}/close-adjustment`, 'POST', {}), [`/reservations/${resId}`], async () => { const w = await who(resId); return { text: `Đã đóng ${w.folio(folioId)}` }; });
export const addCharge = async (folioId: string, resId: string, body: { department: string; gross: string; description: string }, idemKey?: string) => run(() => send(`/folios/${folioId}/charges`, 'POST', body, idemKey), [`/reservations/${resId}`], async () => { const w = await who(resId); return { text: `Đã ghi phí ${body.description}: ${vnd(body.gross)} vào ${w.folio(folioId)}, ${w.rooms}`, detail: await folioDetailLine(w, folioId) }; });
export const fxAdjust = async (folioId: string, resId: string, reason: string) => run(() => send(`/folios/${folioId}/fx-adjust`, 'POST', { reason }), [`/reservations/${resId}`], async () => { const w = await who(resId); return { text: `Đã khép chênh lệch tỷ giá, ${w.folio(folioId)} về 0`, detail: cap(w.full) }; });
export const addPayment = async (folioId: string, resId: string, body: { method: string; agentId?: string; amount?: string; currency?: string; foreignAmount?: string; vndAmount?: string; reference?: string; voucherCode?: string; isDeposit?: boolean; reason?: string; cardScheme?: string }, idemKey?: string) => run(() => send(`/folios/${folioId}/payments`, 'POST', body, idemKey), [`/reservations/${resId}`], async () => {
  const w = await who(resId);
  const fx = !!body.currency && body.currency !== 'VND';
  const refund = neg(fx ? body.foreignAmount : body.amount);
  const sum = fx ? `${body.foreignAmount?.replace('-', '') ?? ''} ${body.currency}` : vnd(body.amount?.replace('-', ''));
  const how = `${methodVi(body.method)}${body.reference ? ` (mã ${body.reference})` : ''}`;
  return { text: `${refund ? 'Đã hoàn' : body.isDeposit ? 'Đã nhận cọc' : 'Đã thu'} ${sum} ${how} ${refund ? 'từ' : 'vào'} ${w.folio(folioId)}, ${w.rooms}`, detail: await folioDetailLine(w, folioId) };
});
export const addWaitlist = async (body: Record<string, unknown>) => run(() => send<{ id: string; code: string }>('/reservations/waitlist', 'POST', body), [], (d) => ({ text: `Đã thêm ${d.code} vào danh sách chờ` }));
export const createOverbook = async (body: Record<string, unknown>) => run(() => send<{ id: string; code: string }>('/reservations/overbook', 'POST', body), [], (d) => ({ text: `Đã nhận đặt phòng bán vượt ${d.code}`, detail: 'Chưa xếp phòng: xếp phòng trước ngày đến, hoặc chuyển khách nếu hết phòng thật.' }));
export const walkReservation = async (id: string, body: { destinationPropertyId?: string; destination: string; reason: string; compensation?: string; skipReason?: string }) => run(() => send<{ code: string; walkedTo: string }>(`/reservations/${id}/walk`, 'POST', body), [`/reservations/${id}`], (d) => ({ text: `Đã chuyển khách ${d.code} sang ${d.walkedTo}` }));
/** Phase 118: lưu cụm và thứ tự cơ sở chị em nhận khách */
export const saveWalkPlan = async (propertyId: string, body: { cluster: string; sisters: { propertyId: string; note?: string }[] }) => run(() => send<{ cluster: string }>(`/properties/${propertyId}/walk-plan`, 'PUT', body), ['/overbook'], (d) => ({ text: `Đã lưu kế hoạch chuyển khách cụm ${d.cluster}` }));
export const setOverbookLimit = async (propertyId: string, body: { roomTypeId: string; from: string; to: string; limit: number; reason: string }) => run(() => send<{ nights: number }>(`/properties/${propertyId}/overbook-limits`, 'POST', body), ['/overbook'], (d) => ({ text: `Đã đặt giới hạn bán vượt ${body.limit} phòng cho ${d.nights} đêm` }));
export const confirmTentative = async (id: string, note?: string) => run(() => send(`/reservations/${id}/confirm`, 'POST', note ? { note } : {}), [`/reservations/${id}`, '/reservations'], async () => { const w = await who(id); return { text: `Đã xác nhận ${w.full}` }; });
export const setTentativeOption = async (id: string, optionUntil: string, reason?: string) => run(() => send(`/reservations/${id}/option`, 'POST', { optionUntil, ...(reason ? { reason } : {}) }), [`/reservations/${id}`, '/reservations'], async () => { const w = await who(id); return { text: `Đã giữ chỗ ${w.rooms} tới ${timeOf(optionUntil)}`, detail: cap(w.full) }; });
export const confirmWaitlist = async (id: string, roomIds?: string[]) => run(() => send(`/reservations/${id}/confirm-waitlist`, 'POST', roomIds?.length ? { roomIds } : {}), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã chuyển từ danh sách chờ sang xác nhận: ${w.full}` }; });
export const reinstate = async (id: string) => run(() => send(`/reservations/${id}/reinstate`, 'POST'), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã khôi phục ${w.full}` }; });
export const copyReservation = async (id: string, checkIn: string, checkOut: string) => run(() => send<{ id: string; code: string }>(`/reservations/${id}/copy`, 'POST', { checkIn, checkOut }), [], (d) => ({ text: `Đã sao chép thành đặt phòng ${d.code}, ${dayOf(checkIn)} đến ${dayOf(checkOut)}` }));
export const setExtraBed = async (id: string, body: { reservationRoomId: string; extraBeds: number; extraBedRate?: string }) => run(() => send(`/reservations/${id}/extra-bed`, 'POST', body), [`/reservations/${id}`], async () => { const w = await who(id); return { text: body.extraBeds ? `Đã đặt ${body.extraBeds} giường phụ${body.extraBedRate ? `, ${vnd(body.extraBedRate)}/đêm` : ''}` : 'Đã bỏ giường phụ', detail: cap(w.full) }; });
export const addSharer = async (id: string, body: { fullName: string; nationality?: string; roomId?: string; ownFolio?: boolean }) => run(() => send(`/reservations/${id}/sharers`, 'POST', body), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã thêm khách ở cùng ${body.fullName}${body.ownFolio ? ', có folio riêng' : ''}`, detail: cap(w.full) }; });
export const breakShare = async (id: string, occupantId: string) => run(() => send(`/reservations/${id}/sharers/${occupantId}/break`, 'POST'), [`/reservations/${id}`], async () => { const w = await who(id); return { text: 'Đã tách khách ở cùng', detail: cap(w.full) }; });

// Phase 30: sự cố trong kỳ ở
export const addIncident = async (id: string, input: { category: string; severity: string; description: string; roomNumber?: string }) =>
  run(() => send(`/reservations/${id}/incidents`, 'POST', input), [`/reservations/${id}`, '/requests'], async () => { const w = await who(id); return { text: 'Đã ghi sự cố trong kỳ ở', detail: `${cap(w.full)}. ${input.description}` }; });
export const updateIncident = async (resId: string, incidentId: string, input: { status: string; recoveryNote?: string; compensation?: string }) =>
  run(() => send(`/incidents/${incidentId}`, 'PATCH', input), [`/reservations/${resId}`, '/requests'], async () => { const w = await who(resId); return { text: input.status === 'RESOLVED' ? 'Đã xử lý xong sự cố' : 'Đã cập nhật sự cố', detail: `${cap(w.full)}${input.recoveryNote ? `. ${input.recoveryNote}` : ''}` }; });
// Phase 31: thẻ phòng
/** Phase 116: cấp lại QR dịch vụ phòng của lượt ở (QR cũ hết hiệu lực ngay) */
export const reissueStayPasses = async (id: string) => run(() => send<{ passes: { revokedAt: string | null }[] }>(`/reservations/${id}/stay-passes/reissue`, 'POST', {}), [`/reservations/${id}`], async () => { const w = await who(id); return { text: `Đã cấp QR mới cho ${w.rooms}, QR cũ không dùng được nữa`, detail: cap(w.full) }; });
export const reissueKeys = async (id: string, reason: string) => run(() => send<{ revoked: number; issued: number }>(`/reservations/${id}/keys/reissue`, 'POST', { reason }), [`/reservations/${id}`], async (d) => { const w = await who(id); return { text: `Đã thu hồi ${d.revoked} thẻ, cấp ${d.issued} thẻ mới cho ${w.rooms}`, detail: cap(w.full) }; });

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
export const endFolioRoute = async (resId: string, ruleId: string) => run(() => send(`/reservations/${resId}/folio-routes/${ruleId}/end`, 'POST', {}), [`/reservations/${resId}`], async () => { const w = await who(resId); return { text: 'Đã kết thúc quy tắc định tuyến folio', detail: cap(w.full) }; });
