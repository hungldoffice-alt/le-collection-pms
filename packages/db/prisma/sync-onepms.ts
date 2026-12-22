/* Đồng bộ đặt phòng OTA của Le Boutique Villa Jardin, Le Lodge từ OnePMS (kênh Channex, cms.onepms.net) sang PMS.
   Một chiều OnePMS -> PMS, OnePMS chỉ đọc. File có tên khách nên chỉ để trên máy chủ, không đưa vào git / project files.
     tsx prisma/sync-onepms.ts /import/onepms-export.json            # chạy thử
     tsx prisma/sync-onepms.ts /import/onepms-export.json --apply    # ghi (sao lưu trước)
   File: { exportedAt, bookings: [ { property: 'J' | 'L', ota, code, status: 'new'|'modified'|'cancelled', arrival, departure,
           amount, guest, email, phone, rooms: [ { roomType: <tên hạng trên OnePMS>, adults, children, amount } ] } ] }
   Quy tắc:
   - Mã PMS = OCMS-<EXP|AGO|CTR|BKG|ABB|OTA>-<mã OTA> (giống các đặt phòng OnePMS đã nhập trước đây). Chạy lại không sinh trùng.
   - Hạng phòng ghép theo tên (OnePMS và PMS cùng tên). Xếp phòng trống đầu tiên của hạng, theo luật nguyên căn của PMS
     (bán nguyên căn thì khoá phòng con bằng VIRTUAL_BLOCK; phòng con có khách thì nguyên căn không bán).
   - Huỷ trên OnePMS: huỷ trên PMS và nhả đêm phòng. Đổi ngày: giữ lại đêm theo ngày mới.
   - Chỉ sửa đặt phòng do OnePMS tạo (mã OCMS-) và chưa có giao dịch folio; còn lại chỉ báo.
   - OTA đã thu (payment_collect = ota) nên ota_collect = true. Giá / đêm = tổng / số đêm. Ăn sáng theo meal (RO/BB, mặc định BB), mã giá BAR-<meal>. Đặt trực tiếp trên OnePMS PMS (source di) có mã DIR.
   - Không in tên / liên lạc khách. */
import { MealPlan, Prisma, PrismaClient, ReservationStatus, RoomKind, RoomNightKind } from '@prisma/client';
import { readFileSync } from 'fs';
import { emailNorm, nameKey, phoneE164 } from '@lc/shared';

const PROP: Record<string, string> = { J: 'LE_JARDIN', L: 'LE_LODGE' };
const OTA: Record<string, string> = { di: 'DIR', direct: 'DIR', expedia: 'EXP', agoda: 'AGO', ctrip: 'CTR', 'trip.com': 'CTR', 'booking.com': 'BKG', bookingcom: 'BKG', booking: 'BKG', airbnb: 'ABB' };
const CHANNEL: Record<string, string> = { DIR: 'DIRECT', EXP: 'Expedia', AGO: 'Agoda', CTR: 'Trip.com', BKG: 'Booking.com', ABB: 'Airbnb' };
const ACTOR = 'import-onepms';
const DAY = 86_400_000;

type Room = { roomType: string; adults: number; children: number; amount: string | number };
type Bk = { property: 'J' | 'L'; ota: string; code: string; status: string; arrival: string; departure: string; amount: string | number; guest?: string; email?: string; phone?: string; collect?: string; meal?: 'RO' | 'BB'; rooms: Room[] };
type Tx = Prisma.TransactionClient;

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const APPLY = args.includes('--apply');
if (!file) throw new Error('Thiếu đường dẫn file: tsx prisma/sync-onepms.ts <onepms-export.json> [--apply]');
const prisma = new PrismaClient();

const day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const nightsOf = (a: Date, b: Date) => { const o: Date[] = []; for (let d = new Date(a); d < b; d = new Date(d.getTime() + DAY)) o.push(d); return o; };
const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const otaKey = (o: string) => OTA[clean(o).toLowerCase()] ?? 'OTA';

/** Phòng + phòng liên kết (cha / con) đều trống các đêm này (bỏ qua đêm của chính đặt phòng). */
async function free(tx: Tx | PrismaClient, roomId: string, ns: Date[], own: string[]) {
  const r = await tx.room.findUnique({ where: { id: roomId }, select: { parents: { select: { parentRoomId: true } }, children: { select: { childRoomId: true } } } });
  const ids = [roomId, ...(r?.parents.map((p) => p.parentRoomId) ?? []), ...(r?.children.map((c) => c.childRoomId) ?? [])];
  return !(await tx.roomNight.findFirst({ where: { roomId: { in: ids }, night: { in: ns }, NOT: { reservationRoomId: { in: own } } } }));
}

async function hold(tx: Tx, propertyId: string, roomId: string, rrId: string, ns: Date[]) {
  const r = await tx.room.findUniqueOrThrow({ where: { id: roomId }, select: { kind: true, children: { select: { childRoomId: true } } } });
  const rows: Prisma.RoomNightCreateManyInput[] = ns.map((night) => ({ propertyId, roomId, night, kind: RoomNightKind.OCCUPIED, reservationRoomId: rrId }));
  if (r.kind === RoomKind.WHOLE_VILLA) for (const c of r.children) for (const night of ns) rows.push({ propertyId, roomId: c.childRoomId, night, kind: RoomNightKind.VIRTUAL_BLOCK, reservationRoomId: rrId });
  await tx.roomNight.createMany({ data: rows });
}

async function pick(tx: Tx | PrismaClient, propertyId: string, typeName: string, ns: Date[], own: string[], used: Set<string>, prefer?: string) {
  if (prefer && !used.has(prefer) && (await free(tx, prefer, ns, own))) return prefer;
  const rooms = await tx.room.findMany({ where: { propertyId, isActive: true, roomType: { name: { equals: typeName, mode: 'insensitive' } } }, orderBy: { number: 'asc' }, select: { id: true } });
  for (const r of rooms) if (!used.has(r.id) && (await free(tx, r.id, ns, own))) return r.id;
  return null;
}

async function main() {
  const data = JSON.parse(readFileSync(file!, 'utf8')) as { exportedAt: string; bookings: Bk[] };
  const st = { created: 0, updated: 0, unchanged: 0, skipped: 0, errors: 0 };
  const out: string[] = [], warn: string[] = [];

  // huỷ trước để nhả phòng cho đặt phòng mới cùng ngày
  const ordered = [...data.bookings].sort((a, b) => Number(b.status === 'cancelled') - Number(a.status === 'cancelled'));
  for (const b of ordered) {
    const propertyId = PROP[b.property];
    const k = otaKey(b.ota);
    const code = `OCMS-${k}-${clean(b.code)}`;
    if (!propertyId) { warn.push(`${code}: cơ sở lạ ${b.property}`); st.errors++; continue; }
    const cancelled = b.status === 'cancelled';
    const status: ReservationStatus = cancelled ? 'CANCELLED' : 'CONFIRMED';
    const checkIn = day(b.arrival), checkOut = day(b.departure), ns = nightsOf(checkIn, checkOut);
    const rooms = b.rooms ?? [];
    const adults = rooms.reduce((s, r) => s + (r.adults || 0), 0) || 1;
    const children = rooms.reduce((s, r) => s + (r.children || 0), 0);
    const channel = CHANNEL[k] ?? (clean(b.ota) || 'OTA');
    const ex = await prisma.reservation.findUnique({ where: { code }, include: { rooms: { include: { room: true, nights: { select: { id: true } } } }, folios: { include: { _count: { select: { lines: true, payments: true } } } } } });

    try {
      if (!ex) {
        if (cancelled) { st.unchanged++; continue; } // huỷ mà chưa từng có trên PMS: không cần tạo
        const meal = b.meal === 'RO' ? MealPlan.RO : MealPlan.BB;
        const ratePlan = await prisma.ratePlan.findFirst({ where: { propertyId, code: `BAR-${meal}` } });
        if (APPLY) {
          await prisma.$transaction(async (tx) => {
            const name = clean(b.guest) || `Khách ${channel}`;
            const guest = await tx.guest.create({ data: { fullName: name, nameKey: nameKey(name), email: clean(b.email) || null, emailNorm: emailNorm(clean(b.email)), phone: clean(b.phone) || null, phoneE164: phoneE164(clean(b.phone)) } });
            const res = await tx.reservation.create({
              data: { code, propertyId, guestId: guest.id, status, channel, checkIn, checkOut, adults, children, agentRef: `${k}-${clean(b.code)}`, createdBy: ACTOR,
                otaCollect: b.collect === 'ota', mealPlan: meal, ratePlanId: ratePlan?.id ?? null,
                note: `Nhập từ OnePMS (${channel} ${clean(b.code)}); tổng ${BigInt(Math.round(Number(b.amount))).toLocaleString('vi-VN')}đ${b.collect === 'ota' ? '; OTA thu' : ''}` },
            });
            const used = new Set<string>();
            for (const r of rooms) {
              const roomId = await pick(tx, propertyId, r.roomType, ns, [], used);
              const per = ns.length ? BigInt(Math.round(Number(r.amount || 0))) / BigInt(ns.length) : 0n;
              const fallback = roomId ?? (await tx.room.findFirst({ where: { propertyId, roomType: { name: { equals: r.roomType, mode: 'insensitive' } } }, orderBy: { number: 'asc' } }))?.id;
              if (!fallback) { warn.push(`${code}: PMS không có hạng "${r.roomType}"`); continue; }
              const rr = await tx.reservationRoom.create({ data: { reservationId: res.id, roomId: fallback, ratePerNight: per } });
              if (roomId) { used.add(roomId); await hold(tx, propertyId, roomId, rr.id, ns); } else warn.push(`${code}: hết phòng trống hạng "${r.roomType}", KHÔNG giữ đêm`);
            }
            await tx.folio.create({ data: { propertyId, reservationId: res.id, label: 'Khách' } });
          });
        }
        out.push(`+ ${code} ${b.arrival}..${b.departure} ${rooms.map((r) => r.roomType).join(', ')}`);
        st.created++;
        continue;
      }

      if (!ex.code.startsWith('OCMS-')) { st.skipped++; continue; }
      if (ex.folios.some((f) => f._count.lines > 0 || f._count.payments > 0)) { warn.push(`${code}: đã có giao dịch folio trên PMS, không sửa (OnePMS: ${b.status} ${b.arrival}..${b.departure})`); st.skipped++; continue; }
      const diff: string[] = [];
      if (ex.status !== status && !(ex.status === 'CHECKED_IN' || ex.status === 'CHECKED_OUT')) diff.push(`trạng thái ${ex.status}->${status}`);
      if (iso(ex.checkIn) !== b.arrival || iso(ex.checkOut) !== b.departure) diff.push(`ngày ${iso(ex.checkIn)}..${iso(ex.checkOut)}->${b.arrival}..${b.departure}`);
      const held = ex.rooms.reduce((n, r) => n + r.nights.length, 0);
      if (!cancelled && ex.status !== 'CANCELLED' && held === 0 && ex.rooms.length) diff.push('chưa giữ đêm phòng');
      if (!diff.length) { st.unchanged++; continue; }
      out.push(`~ ${code}: ${diff.join('; ')}`);
      st.updated++;
      if (!APPLY) continue;
      await prisma.$transaction(async (tx) => {
        const own = ex.rooms.map((r) => r.id);
        await tx.roomNight.deleteMany({ where: { reservationRoomId: { in: own } } });
        await tx.reservation.update({ where: { id: ex.id }, data: { status: diff.some((d) => d.startsWith('trạng thái')) ? status : ex.status, checkIn, checkOut,
          ...(cancelled && ex.status !== 'CANCELLED' ? { cancelledAt: new Date(), cancelledBy: ACTOR, cancelReason: `Huỷ trên ${channel} (OnePMS)` } : {}) } });
        if (cancelled) return;
        const used = new Set<string>();
        for (const rr of ex.rooms) {
          const roomId = await pick(tx, propertyId, rr.room.roomTypeId ? (await tx.roomType.findUniqueOrThrow({ where: { id: rr.room.roomTypeId } })).name : '', ns, own, used, rr.roomId);
          if (!roomId) { warn.push(`${code}: hết phòng trống cho ngày mới, KHÔNG giữ đêm`); continue; }
          used.add(roomId);
          await tx.reservationRoom.update({ where: { id: rr.id }, data: { roomId } });
          await hold(tx, propertyId, roomId, rr.id, ns);
        }
      });
    } catch (e) {
      st.errors++;
      warn.push(`${code}: LỖI ${(e as Error).message.split('\n').slice(-1)[0]}`);
    }
  }

  console.log(`${APPLY ? 'ĐÃ GHI' : 'CHẠY THỬ (thêm --apply để ghi)'} — OnePMS lúc ${data.exportedAt}, ${data.bookings.length} đặt phòng`);
  console.log(`Mới ${st.created} · cập nhật ${st.updated} · không đổi ${st.unchanged} · bỏ qua ${st.skipped} · lỗi ${st.errors}`);
  for (const l of out) console.log('  ' + l);
  for (const w of warn) console.log('  ! ' + w);
  if (st.errors) process.exitCode = 1;
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
