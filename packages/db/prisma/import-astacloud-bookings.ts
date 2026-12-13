/* Nạp đặt phòng và khách của Le Boutique, Le Garden từ file xuất ASTA Cloud (chỉ đọc, 11/12/2026).
   File dữ liệu có thông tin khách nên KHÔNG để trong git: chỉ để trên máy chủ, truyền đường dẫn khi chạy.
     tsx prisma/import-astacloud-bookings.ts /import/astacloud-bookings.tsv
   Chạy sau import-astacloud.ts (cần phòng thật). Chạy lại không sinh trùng (mã đặt phòng AST-<cơ sở>-<mã ASTA>).
   Mỗi dòng: cơ sở(B/G)|mã|mã OTA|trạng thái(CO/IN/CH/CA)|đến yymmdd|đi yymmdd|tên khách|nguồn|NL|TE|HẠNG:PHÒNG,...|giá/đêm (nghìn)|tổng (nghìn)|đã thu (nghìn)|email|điện thoại|giấy tờ
   - Chỉ nạp đặt phòng, khách, phòng và đêm chiếm phòng; không nạp tiền phòng, thanh toán (để trong ghi chú).
   - Đặt phòng chưa gán phòng: tự chọn phòng trống cùng hạng; không còn phòng trống thì báo, vẫn nạp đặt phòng. */
import { PrismaClient, ReservationStatus, RoomNightKind } from '@prisma/client';
import { readFileSync } from 'fs';
import { encryptPii, idBlindIndex } from '../src/pii';

const PROP: Record<string, string> = { B: 'LE_BOUTIQUE', G: 'LE_GARDEN' };
const STATUS: Record<string, ReservationStatus> = { CO: 'CONFIRMED', IN: 'CHECKED_IN', CH: 'CHECKED_OUT', CA: 'CANCELLED' };
const ACTOR = 'import-astacloud';

const file = process.argv[2];
if (!file) throw new Error('Thiếu đường dẫn file: tsx prisma/import-astacloud-bookings.ts <file.tsv>');
const prisma = new PrismaClient();

const day = (s: string) => new Date(`20${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}T00:00:00Z`);
function nights(from: Date, to: Date) {
  const out: Date[] = [];
  for (let d = new Date(from); d < to; d = new Date(d.getTime() + 86_400_000)) out.push(d);
  return out;
}
const vnd = (k: string) => BigInt(Math.round(Number(k || 0) * 1000));

async function main() {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim());
  let created = 0, skipped = 0;
  const warnings: string[] = [];
  for (const line of lines) {
    const [p, ref, ota, st, inS, outS, name, src, adults, children, roomsS, , totalK, paidK, email, phone, idNumber] = line.split('|');
    const propertyId = PROP[p];
    const status = STATUS[st];
    if (!propertyId || !status) throw new Error(`Dòng không hợp lệ: ${line.slice(0, 60)}`);
    const code = `AST-${p}-${ref.replace(/^#/, 'X')}`;
    if (await prisma.reservation.findUnique({ where: { code } })) { skipped++; continue; }

    const checkIn = day(inS), checkOut = day(outS);
    const ns = nights(checkIn, checkOut);
    const wanted = roomsS.split(',').map((x) => { const [type, number] = x.split(':'); return { type, number }; });
    const total = vnd(totalK);
    const perNight = ns.length && wanted.length ? total / BigInt(ns.length * wanted.length) : 0n;
    const holdsNights = status !== 'CANCELLED';

    await prisma.$transaction(async (tx) => {
      const guest = await tx.guest.create({ data: { fullName: name, email: email || null, phone: phone || null, idNumber: idNumber ? encryptPii(idNumber) : null, idNumberNorm: idBlindIndex(idNumber) } });
      const note = [`Nhập từ ASTA Cloud, mã ${ref}${ota ? `, OTA ${ota}` : ''}`, `tổng ${total.toLocaleString('vi-VN')}đ`, paidK ? `đã thu ${vnd(paidK).toLocaleString('vi-VN')}đ` : ''].filter(Boolean).join('; ');
      const res = await tx.reservation.create({
        data: { code, propertyId, guestId: guest.id, status, channel: src || 'DIRECT', checkIn, checkOut, adults: Number(adults) || 1, children: Number(children) || 0, agentRef: ref, note, createdBy: ACTOR },
      });
      for (const w of wanted) {
        let room = w.number ? await tx.room.findUnique({ where: { propertyId_number: { propertyId, number: w.number } } }) : null;
        if (!room && holdsNights) {
          // chưa gán phòng bên ASTA: chọn phòng cùng hạng còn trống cả kỳ
          const candidates = await tx.room.findMany({ where: { propertyId, roomType: { code: w.type } }, orderBy: [{ isActive: 'desc' }, { number: 'asc' }] });
          for (const c of candidates) {
            if (!(await tx.roomNight.findFirst({ where: { roomId: c.id, night: { in: ns } } }))) { room = c; break; }
          }
        }
        if (!room) room = await tx.room.findFirst({ where: { propertyId, roomType: { code: w.type } }, orderBy: { number: 'asc' } });
        if (!room) { warnings.push(`${code}: không có phòng hạng ${w.type}`); continue; }
        const rr = await tx.reservationRoom.create({ data: { reservationId: res.id, roomId: room.id, ratePerNight: perNight } });
        if (!holdsNights) continue;
        const r = await tx.roomNight.createMany({ data: ns.map((night) => ({ propertyId, roomId: room!.id, night, kind: RoomNightKind.OCCUPIED, reservationRoomId: rr.id })), skipDuplicates: true });
        if (r.count < ns.length) warnings.push(`${code} phòng ${room.number}: ${ns.length - r.count}/${ns.length} đêm đã có đặt phòng khác`);
        if (!w.number) warnings.push(`${code}: ASTA chưa gán phòng, tạm xếp ${room.number}`);
      }
      await tx.folio.create({ data: { propertyId, reservationId: res.id, label: 'Khách' } });
    });
    created++;
  }
  console.log(`Đã nạp ${created} đặt phòng, bỏ qua ${skipped} đã có.`);
  for (const w of warnings) console.log('  ! ' + w);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
