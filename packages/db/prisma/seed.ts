/* Dữ liệu nền: 5 cơ sở của chuỗi Le Collection, hạng phòng và phòng mẫu.
   LE_JARDIN có biệt thự bán nguyên căn hoặc từng phòng (Linked Room). Chạy lại nhiều lần không sinh trùng. */
import { PrismaClient, PropertyKind, Role, RoomKind } from '@prisma/client';
import { randomBytes } from 'crypto';
import { hashPassword } from '../src/password';

const prisma = new PrismaClient();
const today = new Date(new Date().toLocaleString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 10) + 'T00:00:00Z');

const PROPERTIES: { id: string; name: string; kind: PropertyKind }[] = [
  { id: 'LE_BOUTIQUE', name: 'Le Boutique Hotel Phú Quốc', kind: 'HOTEL' },
  { id: 'LE_GARDEN', name: 'Le Garden Resort & Spa Phú Quốc', kind: 'RESORT' },
  { id: 'LE_LODGE', name: 'Le Lodge & Glamping Cây Sao', kind: 'GLAMPING' },
  { id: 'LE_JARDIN', name: 'Le Boutique Villa Jardin Phú Quốc', kind: 'VILLA' },
  { id: 'LE_HARMONY', name: 'Le Harmony Spa & Wellness', kind: 'SPA' },
];

/* Hạng phòng mẫu: giá đã gồm 5% phí phục vụ và VAT. Sửa theo thực tế trước khi chạy thật. */
const ROOM_TYPES: Record<string, { code: string; name: string; rate: bigint; rooms: string[]; maxAdults?: number }[]> = {
  LE_BOUTIQUE: [
    { code: 'DLX', name: 'Deluxe', rate: 1_500_000n, rooms: ['101', '102', '103', '201', '202', '203'] },
    { code: 'STE', name: 'Suite', rate: 2_800_000n, rooms: ['301', '302'] },
  ],
  LE_GARDEN: [
    { code: 'GDN', name: 'Garden View', rate: 1_800_000n, rooms: ['G01', 'G02', 'G03', 'G04'] },
    { code: 'BGL', name: 'Bungalow', rate: 3_200_000n, rooms: ['B01', 'B02'] },
  ],
  LE_LODGE: [{ code: 'TNT', name: 'Glamping Tent', rate: 1_200_000n, rooms: ['T01', 'T02', 'T03'] }],
  LE_JARDIN: [],
};

async function main() {
  for (const p of PROPERTIES) {
    await prisma.property.upsert({ where: { id: p.id }, update: { name: p.name, kind: p.kind }, create: { ...p, businessDate: today } });
  }
  for (const [pid, types] of Object.entries(ROOM_TYPES)) {
    for (const t of types) {
      const rt = await prisma.roomType.upsert({
        where: { propertyId_code: { propertyId: pid, code: t.code } },
        update: { name: t.name, baseRate: t.rate },
        create: { propertyId: pid, code: t.code, name: t.name, baseRate: t.rate, maxAdults: t.maxAdults ?? 2 },
      });
      for (const n of t.rooms) {
        await prisma.room.upsert({ where: { propertyId_number: { propertyId: pid, number: n } }, update: {}, create: { propertyId: pid, roomTypeId: rt.id, number: n } });
      }
    }
  }
  /* Villa Jardin: V1 nguyên căn 3 phòng ngủ, bán lẻ V1-R1..R3 */
  const whole = await prisma.roomType.upsert({
    where: { propertyId_code: { propertyId: 'LE_JARDIN', code: 'VWH' } },
    update: {},
    create: { propertyId: 'LE_JARDIN', code: 'VWH', name: 'Whole Villa 3 phòng ngủ', baseRate: 9_000_000n, maxAdults: 6 },
  });
  const byRoom = await prisma.roomType.upsert({
    where: { propertyId_code: { propertyId: 'LE_JARDIN', code: 'VBR' } },
    update: {},
    create: { propertyId: 'LE_JARDIN', code: 'VBR', name: 'Villa Bedroom', baseRate: 3_200_000n },
  });
  for (const v of ['V1', 'V2']) {
    const parent = await prisma.room.upsert({
      where: { propertyId_number: { propertyId: 'LE_JARDIN', number: v } },
      update: {},
      create: { propertyId: 'LE_JARDIN', roomTypeId: whole.id, number: v, kind: RoomKind.WHOLE_VILLA },
    });
    for (const r of ['R1', 'R2', 'R3']) {
      const child = await prisma.room.upsert({
        where: { propertyId_number: { propertyId: 'LE_JARDIN', number: `${v}-${r}` } },
        update: {},
        create: { propertyId: 'LE_JARDIN', roomTypeId: byRoom.id, number: `${v}-${r}`, kind: RoomKind.VILLA_ROOM },
      });
      await prisma.roomRelationship.upsert({
        where: { parentRoomId_childRoomId: { parentRoomId: parent.id, childRoomId: child.id } },
        update: {},
        create: { parentRoomId: parent.id, childRoomId: child.id },
      });
    }
  }
  /* Le Harmony Spa: menu chính thức (12/2026). Mỗi dịch vụ × thời lượng là một dòng giá, mã <code>_<phút>.
     Giá niêm yết đã gồm phí phục vụ 5% và VAT (anh HungLD xác nhận 08/12/2026). resourceKind: FOOT ghế massage chân, HAIR giường gội, ROOM phòng trị liệu. */
  const SPA = 'LE_HARMONY';
  const MENU: [string, string, string, string, [number, number][]][] = [
    ['F1', 'FOOT', 'FOOT', 'Herbal Foot Soak & Foot Treatment', [[60, 450], [90, 580]]],
    ['F2', 'FOOT', 'FOOT', 'Herbal Foot Soak & Reflexology Therapy', [[60, 500], [90, 630]]],
    ['B1', 'BODY', 'ROOM', 'Aroma Oil Massage', [[60, 540], [90, 720], [120, 850]]],
    ['B2', 'BODY', 'ROOM', 'Hot Stone Massage', [[60, 590], [90, 770], [120, 900]]],
    ['B3', 'BODY', 'ROOM', 'Prenatal Treatment', [[60, 540], [90, 720], [120, 850]]],
    ['B4', 'BODY', 'ROOM', 'Tiger Balm Massage (Non-oil)', [[60, 590], [90, 770], [120, 900]]],
    ['B5', 'BODY', 'ROOM', 'Sun Burn Care', [[60, 540], [90, 720], [120, 850]]],
    ['B6', 'BODY', 'ROOM', 'Kids Treatment (ages 3-10)', [[60, 450], [90, 580], [120, 700]]],
    ['B7', 'BODY', 'ROOM', 'Body Scrub (Exfoliation)', [[60, 750]]],
    ['H1', 'FACE_HAIR', 'HAIR', 'Therapeutic Hair Wash', [[30, 250], [60, 400], [90, 550]]],
    ['H2', 'FACE_HAIR', 'ROOM', 'Relaxing Facial Care', [[30, 300], [60, 450]]],
    ['H3', 'FACE_HAIR', 'ROOM', 'Aloe After-Sun Skin Recovery', [[30, 350], [60, 450]]],
    ['H4', 'FACE_HAIR', 'HAIR', 'Combo: Healing Head Spa + Relaxing Facial', [[60, 550], [90, 650]]],
    ['H5', 'FACE_HAIR', 'HAIR', 'Shaving & Ear Cleaning', [[30, 350], [60, 550]]],
    ['H6', 'FACE_HAIR', 'HAIR', "Men's Grooming Combo (Shaving, Ear Cleaning, Facial, Hair Wash)", [[90, 750], [120, 950]]],
    ['D1', 'ORIENTAL', 'ROOM', 'Neck & Shoulder Acupressure Therapy', [[60, 540], [90, 720]]],
    ['D2', 'ORIENTAL', 'ROOM', 'Cupping Therapy + Therapeutic Back', [[60, 540], [90, 720]]],
    ['D3', 'ORIENTAL', 'ROOM', 'Full-Body Therapeutic Wellness', [[90, 820], [120, 1000]]],
    ['S1', 'SIGNATURE', 'ROOM', 'Le Harmony Signature', [[120, 950]]],
    ['S2', 'SIGNATURE', 'ROOM', 'Le Harmony Premium Signature', [[150, 1290]]],
    ['S3', 'SIGNATURE', 'ROOM', 'East-West Fusion', [[120, 950]]],
    ['S4', 'SIGNATURE', 'ROOM', 'Le Harmony Balance', [[120, 990]]],
  ];
  const menuCodes: string[] = [];
  for (const [code, category, resourceKind, name, prices] of MENU) {
    for (const [min, k] of prices) {
      const c = `${code}_${min}`;
      menuCodes.push(c);
      const data = { name: `${code} ${name} · ${min}'`, category, resourceKind, durationMin: min, price: BigInt(k) * 1000n, isActive: true };
      await prisma.spaService.upsert({ where: { propertyId_code: { propertyId: SPA, code: c } }, update: data, create: { propertyId: SPA, code: c, ...data } });
    }
  }
  // Dịch vụ cũ không còn trong menu: ngừng bán (giữ lại vì lịch hẹn cũ còn tham chiếu)
  await prisma.spaService.updateMany({ where: { propertyId: SPA, code: { notIn: menuCodes } }, data: { isActive: false } });
  const RES: [string, string][] = [['Phòng đơn 1', 'ROOM'], ['Phòng đơn 2', 'ROOM'], ['Phòng đôi A', 'ROOM'], ['Phòng đôi B', 'ROOM'], ['Khu massage chân', 'FOOT'], ['Giường gội đầu dưỡng sinh', 'HAIR']];
  for (const [name, kind] of RES) {
    await prisma.spaResource.upsert({ where: { propertyId_name: { propertyId: SPA, name } }, update: { kind }, create: { propertyId: SPA, name, kind } });
  }
  if ((await prisma.spaTherapist.count({ where: { propertyId: SPA } })) === 0) {
    await prisma.spaTherapist.createMany({ data: [
      { propertyId: SPA, name: 'Linh', gender: 'F' },
      { propertyId: SPA, name: 'Hương', gender: 'F' },
      { propertyId: SPA, name: 'Trang', gender: 'F' },
      { propertyId: SPA, name: 'Minh', gender: 'M' },
    ] });
  }
  /* Tài khoản quản trị đầu tiên: chỉ tạo khi chưa có. Mật khẩu lấy từ SEED_ADMIN_PASSWORD, không có thì sinh ngẫu nhiên và in ra một lần. */
  if (!(await prisma.user.findUnique({ where: { username: 'admin' } }))) {
    const pw = process.env.SEED_ADMIN_PASSWORD ?? randomBytes(9).toString('base64url');
    await prisma.user.create({ data: { username: 'admin', fullName: 'Quản trị hệ thống', passwordHash: hashPassword(pw), roles: { create: [{ role: Role.ADMIN }] } } });
    if (!process.env.SEED_ADMIN_PASSWORD) console.log('Tài khoản admin, mật khẩu (đổi ngay sau khi đăng nhập):', pw);
  }
  console.log('Đã tạo dữ liệu nền cho', PROPERTIES.length, 'cơ sở');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
