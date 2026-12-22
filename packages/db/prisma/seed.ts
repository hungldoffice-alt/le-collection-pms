/* Dữ liệu nền: 5 cơ sở của chuỗi Le Collection, hạng phòng và phòng mẫu.
   LE_JARDIN có biệt thự bán nguyên căn hoặc từng phòng (Linked Room). Chạy lại nhiều lần không sinh trùng. */
import { PrismaClient, PropertyKind, Role, RoomKind, StockGroup } from '@prisma/client';
import { randomBytes } from 'crypto';
import { hashPassword } from '../src/password';
import { CHART_TT99, parentOf } from '../../shared/src/accounts';
import { UNIT_BRANDS } from '../../shared/src/brand';
import { K_COFFEE_MENU } from './k-coffee';

const prisma = new PrismaClient();
const today = new Date(new Date().toLocaleString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 10) + 'T00:00:00Z');

/* Tên, tên ngắn, địa chỉ theo quy chuẩn thương hiệu 1.0 (packages/shared/src/brand.ts) */
const brand = (id: string) => ({ name: UNIT_BRANDS[id].name, shortName: UNIT_BRANDS[id].short, address: UNIT_BRANDS[id].address });
const PROPERTIES: { id: string; name: string; shortName: string; address: string; kind: PropertyKind }[] = [
  { id: 'LE_BOUTIQUE', ...brand('LE_BOUTIQUE'), kind: 'HOTEL' },
  { id: 'LE_GARDEN', ...brand('LE_GARDEN'), kind: 'RESORT' },
  { id: 'LE_LODGE', ...brand('LE_LODGE'), kind: 'GLAMPING' },
  { id: 'LE_JARDIN', ...brand('LE_JARDIN'), kind: 'VILLA' },
  { id: 'LE_HARMONY', ...brand('LE_HARMONY'), kind: 'SPA' },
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

const DEFAULT_SOURCES: [string, 'DIRECT' | 'WALK_IN' | 'OTA' | 'AGENT' | 'OTHER', string, number][] = [
  ['DIRECT', 'DIRECT', 'Retail', 1],
  ['Walk-in', 'WALK_IN', 'Retail', 2],
  ['Website', 'DIRECT', 'Retail', 3],
  ['WEB', 'DIRECT', 'Retail', 4],
  ['Booking.com', 'OTA', 'Retail', 10],
  ['Agoda', 'OTA', 'Retail', 11],
  ['Expedia', 'OTA', 'Retail', 12],
  ['Traveloka', 'OTA', 'Retail', 13],
  ['Trip.com', 'OTA', 'Retail', 14],
  ['Airbnb', 'OTA', 'Retail', 15],
  ['GROUP', 'OTHER', 'Tour group', 20],
  ['TA', 'AGENT', 'Wholesale', 30],
  ['TO', 'AGENT', 'Tour group', 31],
  ['CORPORATE', 'AGENT', 'Corporate', 32],
  ['OTA', 'OTA', 'Retail', 33],
];

async function main() {
  for (const p of PROPERTIES) {
    await prisma.property.upsert({ where: { id: p.id }, update: { name: p.name, shortName: p.shortName, address: p.address, kind: p.kind }, create: { ...p, businessDate: today } });
    if (p.kind === 'SPA') continue;
    // Danh mục nguồn đặt và phân khúc mặc định (giống migration 20261216010000_front_office_sales)
    for (const [i, name] of ['Retail', 'Corporate', 'Corporate group', 'Contract', 'Tour group', 'Wholesale', 'MICE', 'Complimentary', 'House use'].entries())
      await prisma.marketSegment.upsert({ where: { propertyId_name: { propertyId: p.id, name } }, update: {}, create: { propertyId: p.id, name, sortOrder: i + 1 } });
    for (const [name, kind, defaultSegment, sortOrder] of DEFAULT_SOURCES)
      await prisma.bookingSource.upsert({ where: { propertyId_name: { propertyId: p.id, name } }, update: {}, create: { propertyId: p.id, name, kind, defaultSegment, sortOrder } });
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
    // Phase 125: phòng đôi có 2 giường (liệu trình đôi); chỉ đặt khi tạo mới, không ghi đè cấu hình quản lý đã sửa
    await prisma.spaResource.upsert({ where: { propertyId_name: { propertyId: SPA, name } }, update: { kind }, create: { propertyId: SPA, name, kind, capacity: name.startsWith('Phòng đôi') ? 2 : 1 } });
  }
  if ((await prisma.spaTherapist.count({ where: { propertyId: SPA } })) === 0) {
    await prisma.spaTherapist.createMany({ data: [
      { propertyId: SPA, name: 'Linh', gender: 'F' },
      { propertyId: SPA, name: 'Hương', gender: 'F' },
      { propertyId: SPA, name: 'Trang', gender: 'F' },
      { propertyId: SPA, name: 'Minh', gender: 'M' },
    ] });
  }
  /* F&B: điểm bán, bàn, thực đơn MẪU (giá đã gồm phí phục vụ và VAT). Thay bằng thực đơn thật của từng điểm bán. */
  const FNB_MENU: [string, string, string, string, number][] = [
    ['APP01', 'Khai vị', 'FB_FOOD', 'Gỏi cuốn tôm thịt', 120],
    ['APP02', 'Khai vị', 'FB_FOOD', 'Chả giò hải sản', 140],
    ['APP03', 'Khai vị', 'FB_FOOD', 'Gỏi xoài khô mực', 150],
    ['MAIN01', 'Món chính', 'FB_FOOD', 'Phở bò', 150],
    ['MAIN02', 'Món chính', 'FB_FOOD', 'Bún quậy Phú Quốc', 120],
    ['MAIN03', 'Món chính', 'FB_FOOD', 'Cơm chiên hải sản', 180],
    ['MAIN04', 'Món chính', 'FB_FOOD', 'Cá mú hấp Hồng Kông', 450],
    ['MAIN05', 'Món chính', 'FB_FOOD', 'Mì Ý sốt bò bằm', 190],
    ['DES01', 'Tráng miệng', 'FB_FOOD', 'Chè khúc bạch', 80],
    ['DES02', 'Tráng miệng', 'FB_FOOD', 'Đĩa trái cây nhiệt đới', 120],
    ['DRK01', 'Đồ uống', 'FB_BEVERAGE', 'Cà phê sữa đá', 60],
    ['DRK02', 'Đồ uống', 'FB_BEVERAGE', 'Nước dừa tươi', 70],
    ['DRK03', 'Đồ uống', 'FB_BEVERAGE', 'Sinh tố xoài', 80],
    ['DRK04', 'Đồ uống', 'FB_BEVERAGE', 'Nước suối', 30],
    ['BAR01', 'Bia, rượu', 'FB_ALCOHOL', 'Bia Saigon Special', 50],
    ['BAR02', 'Bia, rượu', 'FB_ALCOHOL', 'Bia Heineken', 60],
    ['BAR03', 'Bia, rượu', 'FB_ALCOHOL', 'Rượu sim Phú Quốc (ly)', 90],
    ['BAR04', 'Bia, rượu', 'FB_ALCOHOL', 'Mojito', 150],
    ['BAR05', 'Bia, rượu', 'FB_ALCOHOL', 'Vang đỏ (ly)', 180],
  ];
  const OUTLETS: [string, string, string, 'RESTAURANT' | 'BAR' | 'ROOM_SERVICE' | 'CAFE', string[]][] = [
    ['LE_BOUTIQUE', 'BISTRO', 'Le Bistro', 'RESTAURANT', ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8']],
    ['LE_GARDEN', 'GARDEN', 'Garden Restaurant', 'RESTAURANT', ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G10']],
    ['LE_GARDEN', 'POOLBAR', 'Pool Bar', 'BAR', ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']],
    ['LE_LODGE', 'BBQ', 'Lodge BBQ', 'RESTAURANT', ['L1', 'L2', 'L3', 'L4', 'L5', 'L6']],
    ['LE_JARDIN', 'INVILLA', 'In-villa Dining', 'ROOM_SERVICE', []],
    ['LE_HARMONY', 'KCOFFEE', 'K Coffee', 'CAFE', []],
  ];
  for (const [pid, code, name, kind, tables] of OUTLETS) {
    const o = await prisma.fnbOutlet.upsert({ where: { propertyId_code: { propertyId: pid, code } }, update: { name, kind }, create: { propertyId: pid, code, name, kind } });
    for (const [i, t] of tables.entries()) {
      await prisma.fnbTable.upsert({ where: { outletId_name: { outletId: o.id, name: t } }, update: {}, create: { outletId: o.id, name: t, sort: i, seats: kind === 'BAR' ? 2 : 4 } });
    }
    for (const [i, [c, category, department, n, k]] of FNB_MENU.entries()) {
      if (kind === 'BAR' && department === 'FB_FOOD' && category !== 'Khai vị') continue;
      if (kind === 'CAFE') continue; // K Coffee: thực đơn thật bên dưới
      await prisma.fnbMenuItem.upsert({ where: { outletId_code: { outletId: o.id, code: c } }, update: {}, create: { outletId: o.id, code: c, name: n, category, department, price: BigInt(k) * 1000n, sort: i } });
    }
  }
  const kcoffee = await prisma.fnbOutlet.findUniqueOrThrow({ where: { propertyId_code: { propertyId: 'LE_HARMONY', code: 'KCOFFEE' } } });
  for (const [i, [code, category, name, k]] of K_COFFEE_MENU.entries()) {
    await prisma.fnbMenuItem.upsert({ where: { outletId_code: { outletId: kcoffee.id, code } }, update: {}, create: { outletId: kcoffee.id, code, name, category, department: 'FB_BEVERAGE', price: BigInt(k) * 1000n, sort: i } });
  }
  /* Bậc nhân viên và hệ số chia quỹ phí phục vụ (mẫu, chỉnh theo quy chế lương của công ty) */
  const GRADES: [string, string, number][] = [
    ['B1', 'Thử việc, thời vụ', 8000],
    ['B2', 'Nhân viên', 10000],
    ['B3', 'Nhân viên lâu năm, ca trưởng', 12000],
    ['B4', 'Giám sát', 15000],
    ['B5', 'Trưởng bộ phận', 20000],
  ];
  for (const [code, name, coefBp] of GRADES) {
    await prisma.scGrade.upsert({ where: { code }, update: {}, create: { code, name, coefBp } });
  }
  /* Không gian sự kiện (MICE): dữ liệu mẫu, kinh doanh cập nhật diện tích, sức chứa, giá thuê thật. Không ghi đè dữ liệu đã sửa. */
  const SPACES: [string, string, string, number | null, Record<string, number>, number, number, boolean][] = [
    ['LE_BOUTIQUE', 'MTG1', 'Phòng họp Lagoon', 60, { BOARDROOM: 16, U_SHAPE: 20, CLASSROOM: 24, THEATRE: 40 }, 3_500_000, 6_000_000, false],
    ['LE_GARDEN', 'BALL', 'Sảnh Garden Ballroom', 220, { THEATRE: 200, CLASSROOM: 120, BANQUET: 150, U_SHAPE: 50, COCKTAIL: 220 }, 12_000_000, 20_000_000, false],
    ['LE_GARDEN', 'LAWN', 'Bãi cỏ trung tâm', 600, { BANQUET: 250, COCKTAIL: 350, THEATRE: 300 }, 15_000_000, 25_000_000, true],
    ['LE_GARDEN', 'POOL', 'Khu hồ bơi', null, { COCKTAIL: 120 }, 8_000_000, 12_000_000, true],
    ['LE_LODGE', 'CAMP', 'Khu lửa trại Cây Sao', null, { BANQUET: 80, COCKTAIL: 120, THEATRE: 100 }, 6_000_000, 10_000_000, true],
    ['LE_JARDIN', 'GARD', 'Vườn villa Jardin', 300, { BANQUET: 60, COCKTAIL: 80 }, 8_000_000, 12_000_000, true],
  ];
  for (const [propertyId, code, name, areaM2, capacity, half, full, outdoor] of SPACES) {
    await prisma.functionSpace.upsert({
      where: { propertyId_code: { propertyId, code } },
      update: {},
      create: { propertyId, code, name, areaM2, capacity, halfDayRate: BigInt(half), fullDayRate: BigInt(full), outdoor },
    });
  }
  /* Hệ thống tài khoản TT99: tài khoản có tài khoản con thì không hạch toán trực tiếp (trừ 1388). Không ghi đè tài khoản kế toán đã sửa tên. */
  const codes = new Set(CHART_TT99.map((a) => a.code));
  const KIND = { A: 'ASSET', L: 'LIABILITY', E: 'EQUITY', R: 'REVENUE', X: 'EXPENSE', Z: 'RESULT' } as const;
  for (const a of [...CHART_TT99].sort((x, y) => x.code.length - y.code.length)) {
    const hasChild = CHART_TT99.some((b) => b.code !== a.code && parentOf(b.code, codes) === a.code);
    await prisma.ledgerAccount.upsert({
      where: { code: a.code },
      update: {},
      create: { code: a.code, name: a.name, parentCode: parentOf(a.code, codes), kind: KIND[a.kind], normalSide: a.side === 'D' ? 'DEBIT' : 'CREDIT', isPostable: !hasChild || !!a.postable, isCustom: !!a.custom },
    });
  }
  /* Mã giá mẫu (sửa sau): BAR chỉ phòng, BB kèm ăn sáng (tách 150.000/người lớn khi Night Audit), NRF không hoàn huỷ giảm 10%. Dịch vụ đặc biệt mẫu. */
  const year = new Date().getUTCFullYear();
  for (const p of PROPERTIES.filter((x) => x.kind !== 'SPA')) {
    const types = await prisma.roomType.findMany({ where: { propertyId: p.id } });
    const plans: [string, string, 'RO' | 'BB', boolean, number, (b: bigint) => bigint][] = [
      ['BAR', 'Giá công bố (chỉ phòng)', 'RO', true, 1, (b) => b],
      ['BB', 'Giá kèm ăn sáng', 'BB', true, 2, (b) => b + 300_000n],
      ['NRF', 'Không hoàn huỷ (giảm 10%)', 'RO', false, 3, (b) => (b * 9n) / 10n],
    ];
    for (const [code, name, mealPlan, refundable, sort, price] of plans) {
      if (await prisma.ratePlan.findUnique({ where: { propertyId_code: { propertyId: p.id, code } } })) continue;
      await prisma.ratePlan.create({
        data: {
          propertyId: p.id, code, name, mealPlan, refundable, sort,
          prices: { create: types.map((t) => ({ roomTypeId: t.id, fromDate: new Date(Date.UTC(year, 0, 1)), toDate: new Date(Date.UTC(year + 1, 11, 31)), price: price(t.baseRate) })) },
          packages: mealPlan === 'BB' ? { create: [{ department: 'FB_FOOD', name: 'Ăn sáng', adultAmount: 150_000n, childAmount: 75_000n }] } : undefined,
        },
      });
    }
    const SVC: [string, string, number, string][] = [
      ['WELCOME', 'Nước, trái cây chào mừng', 0, 'MISC'],
      ['FRUIT', 'Giỏ trái cây', 250_000, 'FB_FOOD'],
      ['FLOWER', 'Hoa tươi trong phòng', 300_000, 'MISC'],
      ['CAKE', 'Bánh sinh nhật', 450_000, 'FB_FOOD'],
      ['HONEYMOON', 'Trang trí trăng mật', 500_000, 'MISC'],
    ];
    for (const [code, name, price, department] of SVC) await prisma.specialService.upsert({ where: { propertyId_code: { propertyId: p.id, code } }, update: {}, create: { propertyId: p.id, code, name, price: BigInt(price), department } });
  }
  /* Kho mẫu (cập nhật sau theo thực tế): mỗi cơ sở một kho chính; khách sạn có thêm kho bar và kho buồng. Danh mục hàng mẫu. */
  const WH: [string, string, string, string][] = [];
  for (const p of PROPERTIES) {
    const short = p.id.replace('LE_', '');
    WH.push([p.id, `${short}-MAIN`, 'Kho chính', p.id === 'LE_HARMONY' ? 'SPA' : 'FB']);
    if (p.kind === 'HOTEL' || p.kind === 'RESORT') WH.push([p.id, `${short}-BAR`, 'Kho bar', 'FB'], [p.id, `${short}-HK`, 'Kho buồng phòng', 'ROOMS']);
  }
  // Ca làm việc mẫu cho mọi cơ sở (sửa theo thực tế ở màn Nhân sự)
  const SHIFTS: [string, string, string, string, number, number][] = [
    ['S', 'Ca sáng', '06:00', '14:00', 30, 1],
    ['C', 'Ca chiều', '14:00', '22:00', 30, 1],
    ['D', 'Ca đêm', '22:00', '06:00', 30, 1],
    ['HC', 'Hành chính', '08:00', '17:00', 60, 1],
    // 15/12: mã ca theo ký hiệu chấm công của công ty
    ['W', 'Làm việc đủ ngày (W)', '08:00', '17:00', 60, 1],
    ['W/2', 'Làm việc nửa ngày (W/2)', '08:00', '12:00', 0, 0.5],
    ['N', 'Ca đêm (N)', '22:00', '06:00', 30, 1],
    ['N/2', 'Nửa ca đêm (N/2)', '22:00', '02:00', 0, 0.5],
  ];
  for (const p of PROPERTIES)
    for (const [code, name, startTime, endTime, breakMinutes, workDays] of SHIFTS)
      await prisma.shift.upsert({ where: { propertyId_code: { propertyId: p.id, code } }, update: {}, create: { propertyId: p.id, code, name, startTime, endTime, breakMinutes, workDays } });
  for (const [propertyId, code, name, usaliDept] of WH) await prisma.warehouse.upsert({ where: { code }, update: {}, create: { propertyId, code, name, usaliDept } });
  const ITEMS: [string, string, string, StockGroup, string, string, string | null][] = [
    ['BEV-COKE', 'Coca-Cola lon 330ml', 'lon', 'BEVERAGE', '156', '632', '48'],
    ['BEV-WATER', 'Nước suối 500ml', 'chai', 'BEVERAGE', '156', '632', '96'],
    ['BEV-BEER', 'Bia Saigon lon 330ml', 'lon', 'BEVERAGE', '156', '632', '48'],
    ['BEV-WINE-RED', 'Vang đỏ (chai 750ml)', 'chai', 'BEVERAGE', '156', '632', '6'],
    ['FOOD-RICE', 'Gạo thơm', 'kg', 'FOOD', '152', '632', '20'],
    ['FOOD-EGG', 'Trứng gà', 'quả', 'FOOD', '152', '632', '60'],
    ['FOOD-COFFEE', 'Cà phê hạt', 'kg', 'FOOD', '152', '632', '2'],
    ['AMN-SHAMPOO', 'Dầu gội 30ml', 'chai', 'AMENITY', '152', '632', '200'],
    ['AMN-SOAP', 'Xà phòng 30g', 'bánh', 'AMENITY', '152', '632', '200'],
    ['AMN-TOOTH', 'Bộ bàn chải kem đánh răng', 'bộ', 'AMENITY', '152', '632', '200'],
    ['SPA-OIL', 'Tinh dầu massage', 'lít', 'SPA', '152', '632', '2'],
    ['CLN-DETERGENT', 'Bột giặt công nghiệp', 'kg', 'CLEANING', '152', '632', '10'],
    ['OFF-PAPER', 'Giấy A4', 'ram', 'OFFICE', '152', '6423', '5'],
  ];
  for (const [code, name, unit, group, inventoryAccount, expenseAccount, reorder] of ITEMS) {
    await prisma.stockItem.upsert({ where: { code }, update: {}, create: { code, name, unit, group, inventoryAccount, expenseAccount, reorderLevel: reorder } });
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
