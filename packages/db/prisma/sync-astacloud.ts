/* Đồng bộ đặt phòng + khách của Le Boutique, Le Garden từ ASTA Cloud sang PMS (một chiều ASTA -> PMS, ASTA chỉ đọc).
   File xuất có thông tin khách nên KHÔNG để trong git / project files: chỉ để trên máy chủ, truyền đường dẫn khi chạy.
     tsx prisma/sync-astacloud.ts /import/asta-export.json            # chạy thử: chỉ in sẽ đổi gì, không ghi
     tsx prisma/sync-astacloud.ts /import/asta-export.json --apply    # ghi vào CSDL (sao lưu trước)
   File xuất (JSON): { exportedAt, bookings: [ { property: 'B' | 'G', ...bản ghi reservations/bookings của ASTA } ],
                       guests: { <guestProfileId>: { email, phone, idType, idNumber, dateOfBirth, gender } } }
   Quy tắc:
   - Mã đặt phòng PMS = AST-<B|G>-<mã xác nhận ASTA>, giống import-astacloud-bookings.ts, nên đặt phòng đã nạp được cập nhật, không sinh trùng.
   - Chỉ sửa đặt phòng do script nhập tạo (createdBy import-astacloud). Đặt phòng đã có giao dịch folio / thanh toán trên PMS thì
     không đụng tới, chỉ báo (lễ tân PMS đã làm việc trên đó). Thêm --cap-nhat-co-folio thì vẫn cập nhật theo ASTA, không sửa folio.
   - Khách: chỉ điền ô còn trống, không ghi đè dữ liệu lễ tân đã sửa.
   - Phòng: theo số phòng ASTA. Phòng ASTA là phòng nội bộ (không bán) mà đặt phòng không phải nội bộ thì giữ phòng PMS đang xếp.
     Phòng đã bị đặt phòng khác chiếm thì chọn phòng trống cùng hạng; hết phòng thì báo và giữ nguyên phòng cũ.
   - Huỷ / không đến: nhả đêm phòng. Đặt lại từ huỷ: giữ lại đêm phòng.
   - Không nạp tiền phòng, thanh toán vào folio (ghi trong ghi chú). Giá mỗi đêm = tổng ASTA / (số đêm x số phòng), đã gồm SC + VAT.
   - Nội bộ: chỉ đặt phòng giá 0 trên hạng HU của ASTA. Đặt phòng giá 0 khác vẫn là phòng bán.
   - Ăn sáng: giá ASTA gồm ăn sáng (anh HungLD xác nhận 12/12) nên đặt phòng mới là BB, gắn mã giá BB của cơ sở nếu có.
   - Không in tên / liên lạc của khách: chỉ in mã đặt phòng. */
import { MealPlan, Prisma, PrismaClient, ReservationStatus, RoomNightKind } from '@prisma/client';
import { readFileSync } from 'fs';
import { encryptPii, idBlindIndex } from '../src/pii';
import { emailNorm, nameKey, phoneE164 } from '@lc/shared';

const PROP: Record<string, string> = { B: 'LE_BOUTIQUE', G: 'LE_GARDEN' };
const STATUS: Record<string, ReservationStatus> = {
  PENDING: 'CONFIRMED',
  CONFIRMED: 'CONFIRMED',
  IN_HOUSE: 'CHECKED_IN',
  CHECKED_OUT: 'CHECKED_OUT',
  CANCELLED: 'CANCELLED',
  NO_SHOW: 'NO_SHOW',
};
const HOLDS = new Set<ReservationStatus>(['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'TENTATIVE']);
const ACTOR = 'import-astacloud';
const DAY = 86_400_000;

type AstaBooking = {
  property: 'B' | 'G';
  confirmationCode: string;
  otaCode: string | null;
  status: string;
  arrivalDate: string;
  departureDate: string;
  guestProfileId: string | null;
  guestName: string | null;
  source: { name: string } | null;
  roomTypes: { code: string; roomCount: number; roomNumbers: string[] }[];
  occupancy: { adults: number; children: number; infants: number } | null;
  commercial: { grandTotalAmount: number } | null;
  settlement: { amountPaid: number; balanceDueAmount: number } | null;
  updatedAt: string;
  /** dòng phòng chi tiết của ASTA (bookings/{id}.rooms): đổi phòng giữa kỳ ở là nhiều dòng nối tiếp; dòng huỷ bị bỏ */
  segments?: { type: string; number: string | null; status: string; arrival: string; departure: string }[];
};
type AstaGuest = { email?: string | null; phone?: string | null; idType?: string | null; idNumber?: string | null; dateOfBirth?: string | null; gender?: string | null };
type Export = { exportedAt: string; bookings: AstaBooking[]; guests: Record<string, AstaGuest> };

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const APPLY = args.includes('--apply');
// --cap-nhat-co-folio: cả đặt phòng đã có giao dịch folio cũng theo ASTA (trạng thái, ngày, phòng); dòng tiền folio giữ nguyên (anh HungLD chọn 21/12)
const WITH_FOLIO = args.includes('--cap-nhat-co-folio');
// --xep-lai: nhả hết đêm phòng của đặt phòng AST-* (đi từ hôm nay trở đi) rồi xếp lại, ưu tiên đúng số phòng ASTA trước,
// để các đặt phòng tạm xếp phòng khác không chặn nhau (anh HungLD duyệt 21/12)
const REPACK = args.includes('--xep-lai');
if (!file) throw new Error('Thiếu đường dẫn file: tsx prisma/sync-astacloud.ts <asta-export.json> [--apply]');
const prisma = new PrismaClient();

const day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
function nightsOf(from: Date, to: Date) {
  const out: Date[] = [];
  for (let d = new Date(from); d < to; d = new Date(d.getTime() + DAY)) out.push(d);
  return out;
}
const vndText = (n: bigint) => `${n.toLocaleString('vi-VN')}đ`;
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const GENDER: Record<string, 'MALE' | 'FEMALE' | 'OTHER'> = { MALE: 'MALE', FEMALE: 'FEMALE', M: 'MALE', F: 'FEMALE', OTHER: 'OTHER' };

/** Phòng mong muốn theo ASTA: mỗi phần tử là một phòng (số phòng hoặc rỗng nếu ASTA chưa gán). */
function wantedRooms(b: AstaBooking) {
  const out: { type: string; number: string | null }[] = [];
  for (const t of b.roomTypes ?? []) {
    const nums = t.roomNumbers ?? [];
    for (const n of nums) out.push({ type: t.code, number: n });
    for (let i = nums.length; i < (t.roomCount ?? nums.length); i++) out.push({ type: t.code, number: null });
  }
  return out;
}

type Seg = { type: string; number: string | null; nights: Date[] };
type Slot = { type: string; number: string | null; segs: Seg[] };
/** Mỗi slot là một phòng của đặt phòng suốt kỳ ở; đổi phòng giữa kỳ = nhiều đoạn nối tiếp (đi đoạn trước = đến đoạn sau). */
function slotsOf(b: AstaBooking): Slot[] {
  const live = (b.segments ?? []).filter((x) => !['CANCELLED', 'NO_SHOW'].includes(x.status)).sort((x, y) => x.arrival.localeCompare(y.arrival));
  if (!live.length) {
    const ns = nightsOf(day(b.arrivalDate), day(b.departureDate));
    return wantedRooms(b).map((w) => ({ ...w, segs: [{ ...w, nights: ns }] }));
  }
  const slots: (Slot & { end: string })[] = [];
  for (const x of live) {
    const seg = { type: x.type, number: x.number, nights: nightsOf(day(x.arrival), day(x.departure)) };
    const a = x.arrival.slice(0, 10);
    const prev = slots.find((sl) => sl.end === a) ?? slots.find((sl) => sl.end < a); // nối tiếp, hoặc sau một quãng trống
    if (prev) { prev.segs.push(seg); prev.end = x.departure.slice(0, 10); prev.type = x.type; prev.number = x.number; }
    else slots.push({ type: x.type, number: x.number, segs: [seg], end: x.departure.slice(0, 10) });
  }
  return slots.map(({ end: _e, ...sl }) => sl);
}

type Tx = Prisma.TransactionClient;

async function freeFor(tx: Tx | PrismaClient, roomId: string, ns: Date[], ownRrIds: string[]) {
  const taken = await tx.roomNight.findFirst({ where: { roomId, night: { in: ns }, NOT: { reservationRoomId: { in: ownRrIds } } } });
  return !taken;
}

async function pickRoom(tx: Tx, propertyId: string, w: { type: string; number: string | null }, ns: Date[], ownRrIds: string[], used: Set<string>, houseUse: boolean, keep?: string) {
  // 1. phòng ASTA ghi, nếu bán được (hoặc đặt phòng nội bộ) và còn trống
  if (w.number) {
    const r = await tx.room.findUnique({ where: { propertyId_number: { propertyId, number: w.number } }, include: { roomType: true } });
    if (r && !used.has(r.id) && (houseUse || (r.roomType.isSellable && r.isActive)) && (await freeFor(tx, r.id, ns, ownRrIds))) return { room: r, note: null as string | null };
  }
  // 2. phòng PMS đang xếp cho đặt phòng này
  if (keep && !used.has(keep) && (await freeFor(tx, keep, ns, ownRrIds))) {
    const r = await tx.room.findUnique({ where: { id: keep }, include: { roomType: true } });
    if (r && (houseUse || (r.isActive && r.roomType.isSellable))) return { room: r, note: w.number && w.number !== r.number ? `giữ phòng ${r.number} (ASTA ${w.number})` : null };
  }
  // 3. phòng trống cùng hạng
  const cands = await tx.room.findMany({ where: { propertyId, roomType: { code: w.type, ...(houseUse ? {} : { isSellable: true }) }, isActive: true }, include: { roomType: true }, orderBy: { number: 'asc' } });
  for (const c of cands) if (!used.has(c.id) && (await freeFor(tx, c.id, ns, ownRrIds))) return { room: c, note: `tạm xếp ${c.number}${w.number ? ` (ASTA ${w.number} đã có khách khác)` : ' (ASTA chưa gán phòng)'}` };
  return null;
}

/** Giữ đêm cho một slot theo từng đoạn. exactOnly: chỉ nhận đúng phòng ASTA (pha 1 của --xep-lai). Trả phòng của đoạn cuối. */
async function holdSlot(tx: Tx, propertyId: string, slot: Slot, rrId: string, houseUse: boolean, keep: string | undefined, exactOnly = false) {
  let last: { id: string; number: string } | null = null;
  const notes: string[] = [];
  for (const seg of slot.segs) {
    if (!seg.nights.length) continue;
    let pick: { room: { id: string; number: string }; note: string | null } | null;
    if (exactOnly) {
      const r = seg.number ? await tx.room.findUnique({ where: { propertyId_number: { propertyId, number: seg.number } }, include: { roomType: true } }) : null;
      pick = r && (houseUse || (r.isActive && r.roomType.isSellable)) && (await freeFor(tx, r.id, seg.nights, [])) ? { room: r, note: null } : null;
    } else pick = await pickRoom(tx, propertyId, seg, seg.nights, [], new Set(), houseUse, last?.id ?? keep);
    if (!pick) return { room: last, ok: false, notes };
    await tx.roomNight.createMany({ data: seg.nights.map((night) => ({ propertyId, roomId: pick!.room.id, night, kind: RoomNightKind.OCCUPIED, reservationRoomId: rrId })) });
    if (pick.note) notes.push(pick.note);
    last = pick.room;
  }
  return { room: last, ok: true, notes };
}

/** Pha 1 của --xep-lai: nhả đêm rồi giữ đúng phòng ASTA cho mọi đặt phòng có số phòng ASTA. Phần còn lại vòng chính xử lý. */
async function repack(data: Export) {
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const props = [...new Set(data.bookings.map((b) => PROP[b.property]).filter(Boolean))];
  const rrIds = (await prisma.reservationRoom.findMany({ where: { reservation: { propertyId: { in: props }, code: { startsWith: 'AST-' }, createdBy: ACTOR, checkOut: { gt: today } } }, select: { id: true } })).map((r) => r.id);
  const freed = await prisma.roomNight.deleteMany({ where: { reservationRoomId: { in: rrIds } } });
  let exact = 0;
  for (const b of data.bookings) {
    const propertyId = PROP[b.property];
    const status = STATUS[b.status];
    if (!propertyId || !status || !HOLDS.has(status) || day(b.departureDate) <= today) continue;
    const code = `AST-${b.property}-${String(b.confirmationCode).replace(/^#/, 'X')}`;
    const ex = await prisma.reservation.findUnique({ where: { code }, include: { rooms: { include: { room: true } } } });
    const slots = slotsOf(b);
    if (!ex || ex.createdBy !== ACTOR || ex.rooms.length !== slots.length) continue;
    await prisma.$transaction(async (tx) => {
      const rest = [...ex.rooms];
      for (const sl of slots) {
        if (!sl.segs.every((g) => g.number)) continue;
        let i = rest.findIndex((x) => x.room.number === sl.number);
        if (i < 0) i = rest.findIndex((x) => !slots.some((y) => y.number === x.room.number));
        if (i < 0) continue;
        const rr = rest[i];
        const h = await holdSlot(tx, propertyId, sl, rr.id, ex.houseUse, undefined, true);
        if (!h.ok || !h.room) { await tx.roomNight.deleteMany({ where: { reservationRoomId: rr.id } }); continue; }
        rest.splice(i, 1);
        if (rr.roomId !== h.room.id) await tx.reservationRoom.update({ where: { id: rr.id }, data: { roomId: h.room.id } });
        exact++;
      }
    });
  }
  console.log(`Xếp lại: nhả ${freed.count} đêm, giữ lại đúng phòng ASTA cho ${exact} phòng; phần còn lại xếp ở bước sau`);
}

async function main() {
  const data = JSON.parse(readFileSync(file!, 'utf8')) as Export;
  const stats = { created: 0, updated: 0, unchanged: 0, skippedPms: 0, errors: 0 };
  const warnings: string[] = [];
  const changes: string[] = [];

  const ratePlanBB: Record<string, string | null> = {};
  const sourceSeg: Record<string, Map<string, string | null>> = {};
  for (const pid of Object.values(PROP)) {
    ratePlanBB[pid] = (await prisma.ratePlan.findFirst({ where: { propertyId: pid, isActive: true, mealPlan: 'BB' }, orderBy: { sort: 'asc' } }))?.id ?? null;
    sourceSeg[pid] = new Map((await prisma.bookingSource.findMany({ where: { propertyId: pid } })).map((s) => [s.name, s.defaultSegment]));
  }

  if (REPACK) {
    if (!APPLY) console.log('  (--xep-lai chỉ có tác dụng khi --apply)');
    else await repack(data);
  }

  const seen = new Set<string>();
  for (const b of data.bookings) {
    const propertyId = PROP[b.property];
    const status = STATUS[b.status];
    const code = `AST-${b.property}-${String(b.confirmationCode).replace(/^#/, 'X')}`;
    if (!propertyId || !status) { warnings.push(`${code}: trạng thái ASTA lạ "${b.status}", bỏ qua`); stats.errors++; continue; }
    seen.add(code);

    const checkIn = day(b.arrivalDate), checkOut = day(b.departureDate);
    const ns = nightsOf(checkIn, checkOut);
    const slots = slotsOf(b);
    const wanted = slots.map((sl) => ({ type: sl.type, number: sl.number }));
    const total = BigInt(Math.round(b.commercial?.grandTotalAmount ?? 0));
    const paid = BigInt(Math.round(b.settlement?.amountPaid ?? 0));
    const perNight = ns.length && wanted.length ? total / BigInt(ns.length * wanted.length) : 0n;
    const holds = HOLDS.has(status);
    const houseUse = total === 0n && wanted.length > 0 && wanted.every((w) => w.type === 'HU'); // giá 0 trên hạng Nội bộ (HU) của ASTA
    const channel = clean(b.source?.name) || 'DIRECT';
    const note = [`Nhập từ ASTA Cloud, mã ${b.confirmationCode}${b.otaCode ? `, OTA ${b.otaCode}` : ''}`, `tổng ${vndText(total)}`, paid ? `đã thu ${vndText(paid)}` : '', `cập nhật ASTA ${b.updatedAt?.slice(0, 16).replace('T', ' ')}`].filter(Boolean).join('; ');
    const g = (b.guestProfileId && data.guests?.[b.guestProfileId]) || {};
    const guestData = {
      email: clean(g.email) || null,
      phone: clean(g.phone) || null,
      idType: clean(g.idType) || null,
      idNumber: clean(g.idNumber) || null,
      dateOfBirth: g.dateOfBirth ? day(g.dateOfBirth) : null,
      gender: g.gender ? GENDER[g.gender.toUpperCase()] ?? null : null,
    };

    const existing = await prisma.reservation.findUnique({
      where: { code },
      include: { guest: true, rooms: { include: { room: true, nights: { select: { id: true } } } }, folios: { include: { _count: { select: { lines: true, payments: true } } } } },
    });

    try {
      if (!existing) {
        if (APPLY) {
          await prisma.$transaction(async (tx) => {
            const guest = await tx.guest.create({
              data: {
                fullName: clean(b.guestName) || 'Khách ASTA',
                nameKey: nameKey(clean(b.guestName)),
                email: guestData.email, emailNorm: emailNorm(guestData.email),
                phone: guestData.phone, phoneE164: phoneE164(guestData.phone),
                idType: guestData.idType, idNumber: guestData.idNumber ? encryptPii(guestData.idNumber) : null, idNumberNorm: idBlindIndex(guestData.idNumber),
                dateOfBirth: guestData.dateOfBirth, gender: guestData.gender,
              },
            });
            const res = await tx.reservation.create({
              data: {
                code, propertyId, guestId: guest.id, status, channel, segment: sourceSeg[propertyId].get(channel) ?? null,
                checkIn, checkOut, adults: b.occupancy?.adults || 1, children: (b.occupancy?.children ?? 0) + (b.occupancy?.infants ?? 0),
                agentRef: b.otaCode || String(b.confirmationCode), note, createdBy: ACTOR,
                mealPlan: MealPlan.BB, ratePlanId: ratePlanBB[propertyId], houseUse,
                ...(status === 'CANCELLED' ? { cancelledAt: new Date(), cancelledBy: ACTOR, cancelReason: 'Huỷ trên ASTA' } : {}),
                ...(status === 'CHECKED_OUT' ? { checkedOutAt: checkOut, checkedOutOn: checkOut } : {}),
              },
            });
            for (const sl of slots) {
              const any = await tx.room.findFirst({ where: { propertyId, roomType: { code: sl.type } }, orderBy: { number: 'asc' } });
              if (!any) { warnings.push(`${code}: không có phòng hạng ${sl.type} trên PMS`); continue; }
              const rr = await tx.reservationRoom.create({ data: { reservationId: res.id, roomId: any.id, ratePerNight: perNight } });
              if (!holds) continue;
              const h = await holdSlot(tx, propertyId, sl, rr.id, houseUse, undefined);
              if (h.room) await tx.reservationRoom.update({ where: { id: rr.id }, data: { roomId: h.room.id } });
              for (const n of h.notes) warnings.push(`${code}: ${n}`);
              if (!h.ok) warnings.push(`${code}: hết phòng trống hạng ${sl.type} cho ${iso(checkIn)}..${iso(checkOut)}, KHÔNG giữ đủ đêm`);
            }
            await tx.folio.create({ data: { propertyId, reservationId: res.id, label: 'Khách' } });
          }, { timeout: 30_000 });
        }
        changes.push(`+ ${code} ${b.status} ${b.arrivalDate}..${b.departureDate} ${wanted.map((w) => w.number ?? w.type).join(',')}`);
        stats.created++;
        continue;
      }

      // ---- đã có trên PMS
      if (existing.createdBy !== ACTOR) { warnings.push(`${code}: đặt phòng tạo trên PMS, không sửa`); stats.skippedPms++; continue; }
      const activity = existing.folios.some((f) => f._count.lines > 0 || f._count.payments > 0);
      if (activity && !WITH_FOLIO) { warnings.push(`${code}: đã có giao dịch folio trên PMS, không sửa (ASTA: ${b.status} ${b.arrivalDate}..${b.departureDate})`); stats.skippedPms++; continue; }

      const diff: string[] = [];
      if (existing.status !== status) diff.push(`trạng thái ${existing.status}->${status}`);
      if (iso(existing.checkIn) !== iso(checkIn) || iso(existing.checkOut) !== iso(checkOut)) diff.push(`ngày ${iso(existing.checkIn)}..${iso(existing.checkOut)}->${b.arrivalDate}..${b.departureDate}`);
      if (existing.channel !== channel) diff.push(`nguồn ${existing.channel}->${channel}`);
      const adults = b.occupancy?.adults || 1, children = (b.occupancy?.children ?? 0) + (b.occupancy?.infants ?? 0);
      if (existing.adults !== adults || existing.children !== children) diff.push(`số khách`);
      const curNums = existing.rooms.map((r) => r.room.number);
      // phòng ASTA ghi mà PMS chưa xếp: chỉ tính là khác khi chuyển được (phòng có, bán được, còn trống); không thì giữ phòng PMS đang xếp
      let roomsDiffer = existing.rooms.length !== wanted.length;
      if (!roomsDiffer && holds) {
        const ownRr = existing.rooms.map((r) => r.id);
        for (const w of wanted) {
          if (!w.number || curNums.includes(w.number)) continue;
          const r = await prisma.room.findUnique({ where: { propertyId_number: { propertyId, number: w.number } }, include: { roomType: true } });
          if (r && (existing.houseUse || r.roomType.isSellable) && (await freeFor(prisma, r.id, ns, ownRr))) { roomsDiffer = true; break; }
        }
      }
      if (roomsDiffer) diff.push(`phòng ${curNums.join(',')}->${wanted.map((w) => w.number ?? w.type).join(',')}`);
      const nightsExpected = holds ? slots.reduce((n, sl) => n + sl.segs.reduce((m, g) => m + g.nights.length, 0), 0) : 0;
      const nightsNow = existing.rooms.reduce((s, r) => s + r.nights.length, 0);
      const nightsWrong = nightsNow !== nightsExpected;
      if (nightsWrong && !diff.length) diff.push(`đêm phòng ${nightsNow}->${nightsExpected}`);
      const rateChanged = existing.rooms.some((r) => r.ratePerNight !== perNight);
      if (rateChanged) diff.push('giá');
      const guestFill: Record<string, unknown> = {};
      if (!existing.guest.email && guestData.email) Object.assign(guestFill, { email: guestData.email, emailNorm: emailNorm(guestData.email) });
      if (!existing.guest.phone && guestData.phone) Object.assign(guestFill, { phone: guestData.phone, phoneE164: phoneE164(guestData.phone) });
      if (!existing.guest.idNumber && guestData.idNumber) Object.assign(guestFill, { idType: existing.guest.idType ?? guestData.idType, idNumber: encryptPii(guestData.idNumber), idNumberNorm: idBlindIndex(guestData.idNumber) });
      if (!existing.guest.dateOfBirth && guestData.dateOfBirth) guestFill.dateOfBirth = guestData.dateOfBirth;
      if (!existing.guest.gender && guestData.gender) guestFill.gender = guestData.gender;
      if (!existing.guest.nameKey) guestFill.nameKey = nameKey(existing.guest.fullName);
      if (Object.keys(guestFill).some((k) => k !== 'nameKey')) diff.push('bổ sung thông tin khách');

      if (!diff.length) { stats.unchanged++; continue; }
      changes.push(`~ ${code}: ${diff.join('; ')}${activity ? ' (có folio, giữ nguyên dòng tiền)' : ''}`);
      stats.updated++;
      if (!APPLY) continue;

      await prisma.$transaction(async (tx) => {
        if (Object.keys(guestFill).length) await tx.guest.update({ where: { id: existing.guestId }, data: guestFill });
        await tx.reservation.update({
          where: { id: existing.id },
          data: {
            status, checkIn, checkOut, channel, adults, children, note,
            ...(existing.channel !== channel ? { segment: sourceSeg[propertyId].get(channel) ?? existing.segment } : {}),
            ...(status === 'CANCELLED' && existing.status !== 'CANCELLED' ? { cancelledAt: new Date(), cancelledBy: ACTOR, cancelReason: 'Huỷ trên ASTA' } : {}),
            ...(status !== 'CANCELLED' && existing.status === 'CANCELLED' ? { cancelledAt: null, cancelledBy: null, cancelReason: null } : {}),
            ...(status === 'CHECKED_OUT' && !existing.checkedOutAt ? { checkedOutAt: checkOut, checkedOutOn: checkOut } : {}),
          },
        });
        const ownRr = existing.rooms.map((r) => r.id);
        // nhả hết đêm cũ rồi giữ lại theo ASTA (trong cùng giao dịch: lỗi thì không đổi gì)
        await tx.roomNight.deleteMany({ where: { reservationRoomId: { in: ownRr } } });
        if (!holds) { if (rateChanged) await tx.reservationRoom.updateMany({ where: { id: { in: ownRr } }, data: { ratePerNight: perNight } }); return; }

        const rrs = [...existing.rooms];
        for (const sl of slots) {
          // ghép slot ASTA với dòng phòng PMS: cùng số phòng trước, rồi dòng còn lại
          let idx = rrs.findIndex((r) => r.room.number === sl.number);
          if (idx < 0) idx = rrs.findIndex((r) => !slots.some((x) => x.number === r.room.number));
          const rr = idx >= 0 ? rrs.splice(idx, 1)[0] : null;
          const rrId = rr ? rr.id : (await tx.reservationRoom.create({ data: { reservationId: existing.id, roomId: (await tx.room.findFirstOrThrow({ where: { propertyId, roomType: { code: sl.type } } })).id, ratePerNight: perNight } })).id;
          const h = await holdSlot(tx, propertyId, sl, rrId, existing.houseUse, rr?.roomId);
          for (const n of h.notes) warnings.push(`${code}: ${n}`);
          if (!h.ok) warnings.push(`${code}: hết phòng trống hạng ${sl.type} cho ${b.arrivalDate}..${b.departureDate}, KHÔNG giữ đủ đêm`);
          await tx.reservationRoom.update({ where: { id: rrId }, data: { ratePerNight: perNight, ...(h.room ? { roomId: h.room.id } : {}) } });
        }
        // ASTA bớt phòng: xoá dòng phòng thừa (chưa có giao dịch nên không mất gì); có folio thì giữ dòng, chỉ nhả đêm
        if (rrs.length && !activity) await tx.reservationRoom.deleteMany({ where: { id: { in: rrs.map((r) => r.id) } } });
      }, { timeout: 30_000 });
    } catch (e) {
      stats.errors++;
      warnings.push(`${code}: LỖI ${(e as Error).message.split('\n').slice(-1)[0]}`);
    }
  }

  // đặt phòng AST-* trên PMS không còn trong file xuất (chỉ báo, không xoá)
  const props = new Set(data.bookings.map((b) => b.property));
  for (const p of props) {
    const gone = await prisma.reservation.findMany({ where: { code: { startsWith: `AST-${p}-` }, status: { notIn: ['CANCELLED', 'CHECKED_OUT'] } }, select: { code: true } });
    for (const r of gone) if (!seen.has(r.code)) warnings.push(`${r.code}: có trên PMS nhưng không thấy trong ASTA, giữ nguyên`);
  }

  console.log(`${APPLY ? 'ĐÃ GHI' : 'CHẠY THỬ (chưa ghi, thêm --apply để ghi)'} — file xuất ASTA lúc ${data.exportedAt}, ${data.bookings.length} đặt phòng`);
  console.log(`Mới ${stats.created} · cập nhật ${stats.updated} · không đổi ${stats.unchanged} · bỏ qua (PMS đã làm việc) ${stats.skippedPms} · lỗi ${stats.errors}`);
  for (const c of changes) console.log('  ' + c);
  for (const w of warnings) console.log('  ! ' + w);
  if (stats.errors) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
