/* Nạp dữ liệu thật của Le Boutique và Le Garden lấy từ ASTA Cloud PMS (chỉ đọc, 11/12/2026):
   địa chỉ, hạng phòng, giá "Giá chuẩn" (có ăn sáng), danh sách phòng.
   Chạy sau seed, trên máy chủ chạy thử hoặc máy thật: pnpm --filter @lc/db import:astacloud
   - Hạng phòng và phòng được tạo hoặc cập nhật theo mã; chạy lại nhiều lần không sinh trùng.
   - Phòng mẫu cũ của 2 cơ sở (101, G01...) không bị xoá (có thể còn đặt phòng tham chiếu) mà chuyển sang ngừng bán.
   - Phòng hạng "Nội bộ" (HU) cũng để ngừng bán: không hiện trên web đặt phòng, không tính vào phòng khả dụng.
   File seed.ts giữ nguyên dữ liệu mẫu vì bộ test dùng dữ liệu đó. */
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'fs';
import { join } from 'path';

type RoomTypeIn = { code: string; name: string; maxAdults: number; rate: number; houseUse?: boolean };
type PropertyIn = { address: string; roomTypes: RoomTypeIn[]; rooms: { number: string; floor: number; type: string }[]; sources?: string[]; marketSegments?: string[] };

const OTA = new Set(['Agoda', 'Airbnb', 'Booking.com', 'Expedia', 'Hotels.com', 'Klook', 'Other OTA', 'Traveloka', 'Trip.com']);
const kindOf = (s: string) => (OTA.has(s) ? 'OTA' : s === 'Walk-in' ? 'WALK_IN' : s === 'Direct' ? 'DIRECT' : 'AGENT') as 'OTA' | 'WALK_IN' | 'DIRECT' | 'AGENT';

const FILE = process.argv[2] ?? join(__dirname, 'data', 'astacloud-2026-12-11.json');
const data = JSON.parse(readFileSync(FILE, 'utf8')) as { properties: Record<string, PropertyIn> };
const prisma = new PrismaClient();

async function main() {
  for (const [pid, p] of Object.entries(data.properties)) {
    const exists = await prisma.property.findUnique({ where: { id: pid } });
    if (!exists) throw new Error(`Chưa có cơ sở ${pid}: chạy seed trước`);
    await prisma.property.update({ where: { id: pid }, data: { address: p.address } });

    const typeId = new Map<string, string>();
    const houseUse = new Set<string>();
    for (const t of p.roomTypes) {
      const row = await prisma.roomType.upsert({
        where: { propertyId_code: { propertyId: pid, code: t.code } },
        update: { name: t.name, baseRate: BigInt(t.rate), maxAdults: t.maxAdults },
        create: { propertyId: pid, code: t.code, name: t.name, baseRate: BigInt(t.rate), maxAdults: t.maxAdults },
      });
      typeId.set(t.code, row.id);
      if (t.houseUse) houseUse.add(t.code);
    }

    const numbers: string[] = [];
    for (const r of p.rooms) {
      const roomTypeId = typeId.get(r.type);
      if (!roomTypeId) throw new Error(`${pid} phòng ${r.number}: không có hạng ${r.type}`);
      const isActive = !houseUse.has(r.type);
      await prisma.room.upsert({
        where: { propertyId_number: { propertyId: pid, number: r.number } },
        update: { roomTypeId, isActive },
        create: { propertyId: pid, roomTypeId, number: r.number, isActive },
      });
      numbers.push(r.number);
    }
    const off = await prisma.room.updateMany({ where: { propertyId: pid, number: { notIn: numbers }, isActive: true }, data: { isActive: false } });
    const active = await prisma.room.count({ where: { propertyId: pid, isActive: true } });
    // Nguồn đặt và phân khúc như ASTA (nguồn không phải OTA/Direct/Walk-in là đại lý, ví dụ ANEX TOUR)
    for (const [i, name] of (p.marketSegments ?? []).entries())
      await prisma.marketSegment.upsert({ where: { propertyId_name: { propertyId: pid, name } }, update: {}, create: { propertyId: pid, name, sortOrder: 10 + i } });
    for (const [i, name] of (p.sources ?? []).entries()) {
      const kind = kindOf(name);
      const defaultSegment = kind === 'AGENT' ? 'Wholesale' : 'Retail';
      const old = await prisma.bookingSource.findUnique({ where: { propertyId_name: { propertyId: pid, name } } });
      if (old) await prisma.bookingSource.update({ where: { id: old.id }, data: { kind, defaultSegment: old.defaultSegment ?? defaultSegment } });
      else await prisma.bookingSource.create({ data: { propertyId: pid, name, kind, defaultSegment, sortOrder: 40 + i } });
    }
    // đặt phòng cũ chưa có phân khúc: lấy phân khúc mặc định của nguồn
    for (const src of await prisma.bookingSource.findMany({ where: { propertyId: pid, defaultSegment: { not: null } } }))
      await prisma.reservation.updateMany({ where: { propertyId: pid, channel: src.name, segment: null }, data: { segment: src.defaultSegment } });
    console.log(`${pid}: ${p.roomTypes.length} hạng, ${numbers.length} phòng (${active} đang bán), ngừng bán ${off.count} phòng mẫu cũ`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
