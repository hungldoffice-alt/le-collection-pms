/* Dữ liệu mẫu cho BẢN DEMO ĐÀO TẠO (CSDL riêng, KHÔNG BAO GIỜ chạy trên CSDL thật).
   Chạy sau `prisma migrate deploy` + `seed.ts` trên CSDL demo trống, khi API demo đang chạy:
     DEMO_MODE=1 DEMO_API_URL=http://demo-api:4000/api SEED_ADMIN_PASSWORD=... DEMO_PASSWORD=... tsx prisma/demo-seed.ts
   Mọi nghiệp vụ có tiền (đặt phòng, nhận/trả phòng, ghi phí, thu tiền, F&B, spa, kiểm toán đêm) đi qua API thật nên sổ sách
   khớp như dùng thật. Chỉ trạng thái buồng phòng và lùi ngày kinh doanh lúc đầu là ghi thẳng vào CSDL.
   Kết quả: DEMO_DAYS ngày lịch sử (mặc định 14), khách đang ở, khách đến hôm nay chưa nhận phòng, đặt phòng 30 ngày tới,
   tài khoản demo theo vị trí (mật khẩu DEMO_PASSWORD). */
import { PrismaClient } from '@prisma/client';
import { DEMO_ACCOUNTS } from '../../shared/src/demo-mode';

const prisma = new PrismaClient();
const API = (process.env.DEMO_API_URL ?? 'http://localhost:4000/api').replace(/\/$/, '');
const DAYS = Number(process.env.DEMO_DAYS ?? 14);
const HOTELS = ['LE_BOUTIQUE', 'LE_GARDEN', 'LE_LODGE', 'LE_JARDIN'];
const SPA = 'LE_HARMONY';

/* Số ngẫu nhiên cố định theo hạt giống: mỗi lần làm mới ra cùng một bộ dữ liệu (dễ viết bài tập) */
let seed = Number(process.env.DEMO_SEED ?? 20261215);
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const todayVN = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

/* Khách mẫu: tên bịa, số điện thoại dải 0900000xxx, email @example.com (không gửi được thư thật) */
const HO = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Huỳnh', 'Phan', 'Vũ', 'Võ', 'Đặng', 'Bùi', 'Đỗ', 'Ngô', 'Dương'];
const DEM = ['Văn', 'Thị', 'Minh', 'Ngọc', 'Thanh', 'Hữu', 'Quốc', 'Thu', 'Gia', 'Bảo'];
const TEN = ['An', 'Bình', 'Châu', 'Dũng', 'Giang', 'Hà', 'Hải', 'Hạnh', 'Khoa', 'Lan', 'Long', 'Mai', 'Nam', 'Phúc', 'Quân', 'Sơn', 'Tâm', 'Trang', 'Tuấn', 'Vy'];
const FOREIGN: [string, string][] = [
  ['Emma Johnson', 'GB'], ['Liam Smith', 'AU'], ['Sophie Müller', 'DE'], ['Lucas Martin', 'FR'], ['Kim Min-jun', 'KR'], ['Park Ji-woo', 'KR'],
  ['Wang Wei', 'CN'], ['Sato Yuki', 'JP'], ['Olivia Brown', 'US'], ['Noah Wilson', 'US'], ['Anna Petrova', 'RU'], ['Lars Jensen', 'DK'],
];
const CHANNELS = ['DIRECT', 'Walk-in', 'Booking.com', 'Agoda', 'Expedia', 'Traveloka', 'Trip.com', 'Website', 'TA', 'CORPORATE'];
let guestNo = 0;
function guest() {
  guestNo++;
  const phone = `0900${String(guestNo).padStart(6, '0')}`;
  if (rnd() < 0.35) {
    const [fullName, nationality] = pick(FOREIGN);
    return { fullName, nationality, email: `guest${guestNo}@example.com` };
  }
  return { fullName: `${pick(HO)} ${pick(DEM)} ${pick(TEN)}`, nationality: 'VN', phone, email: `khach${guestNo}@example.com` };
}

/* ------------------------------------------------------------------ gọi API */
let token = '';
const stats = { ok: 0, fail: 0 };
const failures: string[] = [];
async function call<T = any>(method: string, path: string, body?: unknown, quiet = false): Promise<T | null> {
  const r = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  if (r.status >= 400) {
    stats.fail++;
    if ((!quiet || process.env.DEMO_DEBUG) && failures.length < 60) failures.push(`${method} ${path} ${r.status} ${text.slice(0, 160)}`);
    return null;
  }
  stats.ok++;
  return (text ? JSON.parse(text) : {}) as T;
}
const post = <T = any>(p: string, b?: unknown, q?: boolean) => call<T>('POST', p, b ?? {}, q);
const get = <T = any>(p: string) => call<T>('GET', p);

async function login(username: string, password: string) {
  const r = await fetch(API + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
  if (!r.ok) throw new Error(`Đăng nhập ${username} lỗi ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return ((await r.json()) as { accessToken: string }).accessToken;
}

/* ------------------------------------------------------------------ tài khoản demo theo vị trí */
const DEMO_USERS: [string, string, string, string | null][] = [
  ['demo.dieuhanh', 'Demo Ban điều hành', 'MANAGER', null],
  ['demo.quanly', 'Demo Quản lý Le Boutique', 'MANAGER', 'LE_BOUTIQUE'],
  ['demo.letan', 'Demo Lễ tân', 'FRONT_OFFICE', 'LE_BOUTIQUE'],
  ['demo.letan2', 'Demo Lễ tân Garden', 'FRONT_OFFICE', 'LE_GARDEN'],
  ['demo.buongphong', 'Demo Buồng phòng', 'HOUSEKEEPING', 'LE_BOUTIQUE'],
  ['demo.nhahang', 'Demo Nhà hàng', 'FNB', 'LE_BOUTIQUE'],
  ['demo.spa', 'Demo Lễ tân Spa', 'SPA', SPA],
  ['demo.ketoan', 'Demo Kế toán', 'ACCOUNTANT', null],
  ['demo.ketoantruong', 'Demo Kế toán trưởng', 'ACCOUNTANT', null],
  ['demo.nhansu', 'Demo Nhân sự', 'HR', null],
  ['demo.kho', 'Demo Thủ kho', 'STOREKEEPER', 'LE_BOUTIQUE'],
  ['demo.kinhdoanh', 'Demo Kinh doanh', 'SALES', null],
];

async function createUsers(password: string) {
  const names = DEMO_USERS.map((u) => u[0]).sort().join();
  if (names !== DEMO_ACCOUNTS.map((a) => a.username).sort().join()) throw new Error('DEMO_USERS lệch DEMO_ACCOUNTS (packages/shared/src/demo-mode.ts)');
  for (const [username, fullName, role, propertyId] of DEMO_USERS) {
    if (await prisma.user.findUnique({ where: { username } })) continue;
    await post('/users', { username, fullName, password, roles: [{ role, propertyId }] });
  }
}

/* ------------------------------------------------------------------ nhân sự mẫu */
const DEPTS = ['FO', 'HK', 'FB', 'KITCHEN', 'ENG', 'SEC'];
async function createEmployees(start: string) {
  let n = 0;
  for (const pid of [...HOTELS, SPA]) {
    const depts = pid === SPA ? ['SPA'] : DEPTS;
    for (const department of depts) {
      for (let i = 0; i < (department === 'HK' || department === 'SPA' ? 3 : 2); i++) {
        n++;
        const head = i === 0;
        await post(`/properties/${pid}/employees`, {
          code: `DEMO${String(n).padStart(3, '0')}`,
          fullName: `${pick(HO)} ${pick(DEM)} ${pick(TEN)}`,
          department,
          orgLevel: head ? 'HEAD' : 'STAFF',
          gradeCode: head ? 'B4' : pick(['B1', 'B2', 'B3']),
          startDate: addDays(start, -int(30, 900)),
          phone: `0911${String(n).padStart(6, '0')}`,
        });
      }
    }
    n++;
    await post(`/properties/${pid}/employees`, { code: `DEMO${String(n).padStart(3, '0')}`, fullName: `${pick(HO)} ${pick(DEM)} ${pick(TEN)}`, department: 'MGMT', orgLevel: 'MANAGER', gradeCode: 'B5', startDate: addDays(start, -int(365, 1500)) });
  }
  return n;
}

/* ------------------------------------------------------------------ lễ tân + kiểm toán đêm */
type Room = { id: string; number: string; roomTypeId: string; kind: string };
type Res = { id: string; folioId: string; pid: string; roomId: string; checkOut: string; checkedIn: boolean };
const active: Res[] = [];

async function freeRoom(pid: string, from: string, to: string): Promise<Room | null> {
  const g = await get<{ rooms: { id: string; number: string; kind?: string; nights: { state: string }[] }[] }>(`/properties/${pid}/grid?from=${from}&to=${to}`);
  if (!g) return null;
  const free = g.rooms.filter((r) => r.kind !== 'WHOLE_VILLA' && r.nights.length > 0 && r.nights.every((n) => n.state === 'FREE'));
  return free.length ? (pick(free) as unknown as Room) : null;
}

async function book(pid: string, checkIn: string, nights: number, opts: { checkInNow?: boolean } = {}) {
  const checkOut = addDays(checkIn, nights);
  const room = await freeRoom(pid, checkIn, checkOut);
  if (!room) return null;
  const adults = int(1, 2);
  const r = await post<{ id: string; folios: { id: string }[] }>('/reservations', {
    propertyId: pid, guest: guest(), checkIn, checkOut, adults, channel: pick(CHANNELS), rooms: [{ roomId: room.id }],
    specialRequest: rnd() < 0.2 ? pick(['Phòng tầng cao', 'Giường đôi', 'Trang trí sinh nhật', 'Đến muộn sau 22:00', 'Không hút thuốc']) : undefined,
  });
  if (!r) return null;
  const res: Res = { id: r.id, folioId: r.folios[0].id, pid, roomId: room.id, checkOut, checkedIn: false };
  if (opts.checkInNow) await checkIn_(res);
  return res;
}

async function checkIn_(res: Res) {
  await prisma.room.update({ where: { id: res.roomId }, data: { hkStatus: 'CLEAN' } }); // buồng phòng đã dọn
  if (await post(`/reservations/${res.id}/check-in`)) {
    res.checkedIn = true;
    active.push(res);
    // đặt cọc / thu trước một phần
    if (rnd() < 0.5) await post(`/folios/${res.folioId}/payments`, { method: pick(['CASH', 'CARD', 'VIETQR', 'BANK_TRANSFER']), amount: String(int(3, 8) * 100_000) });
  }
}

async function checkOut_(res: Res) {
  const f = await get<{ totals: { balance: string } }>(`/folios/${res.folioId}`);
  if (!f) return;
  const bal = BigInt(f.totals.balance);
  if (bal > 0n) await post(`/folios/${res.folioId}/payments`, { method: pick(['CASH', 'CARD', 'VIETQR', 'BANK_TRANSFER']), amount: bal.toString() });
  else if (bal < 0n) await post(`/folios/${res.folioId}/payments`, { method: 'CASH', amount: bal.toString() }); // hoàn tiền thu thừa
  if (await post(`/reservations/${res.id}/check-out`)) active.splice(active.indexOf(res), 1);
}

const EXTRAS: [string, number, string][] = [
  ['MINIBAR', 45_000, 'Minibar: nước suối, snack'], ['MINIBAR', 120_000, 'Minibar: bia, nước ngọt'], ['LAUNDRY', 150_000, 'Giặt ủi'],
  ['FB_FOOD', 350_000, 'Ăn tối tại nhà hàng'], ['TRANSFER', 300_000, 'Xe đưa đón sân bay'], ['TOUR', 650_000, 'Tour 4 đảo'], ['SPA', 540_000, 'Massage tinh dầu 60 phút (Le Harmony Spa)'], ['MISC', 200_000, 'Thuê xe máy'],
];

async function fnbDay(pid: string, outlets: { id: string; kind: string; tables: { id: string }[]; menu: { id: string }[] }[], inHouse: Res[]) {
  for (const o of outlets) {
    if (!o.menu.length) continue;
    for (let i = 0; i < int(2, 5); i++) {
      const stay = inHouse.length && rnd() < 0.35 ? pick(inHouse) : null;
      const c = await post<{ id: string }>(`/fnb-outlets/${o.id}/checks`, { tableId: o.tables[i]?.id, covers: int(1, 4), guestName: stay ? undefined : 'Khách lẻ', reservationId: stay?.id });
      if (!c) continue;
      const items = Array.from({ length: int(1, 4) }, () => ({ menuItemId: pick(o.menu).id, quantity: int(1, 2) }));
      const added = await post<{ totals: { total: string } }>(`/fnb-checks/${c.id}/items`, { items });
      if (!added) continue;
      if (o.kind !== 'CAFE') await post(`/fnb-checks/${c.id}/send`, {}, true);
      if (stay) await post(`/fnb-checks/${c.id}/settle`, { settlement: 'ROOM', reservationId: stay.id });
      else await post(`/fnb-checks/${c.id}/pay`, { payments: [{ method: pick(['CASH', 'CARD', 'EWALLET'] as const), amount: added.totals.total }] });
    }
  }
}

/* Spa: máy chủ không cho đặt lịch vào giờ đã qua, nên chỉ có lịch hôm nay (để học viên nhận khách, hoàn tất, thu tiền)
   và 7 ngày tới. Doanh thu spa các ngày trước nằm trong folio khách lưu trú (bộ phận SPA). */
async function spaBookings(today: string, services: { id: string }[]) {
  for (let day = 0; day <= 7; day++) {
    const d = addDays(today, day);
    for (let i = 0; i < (day === 0 ? 6 : int(2, 4)); i++) {
      const g = guest();
      await post(`/properties/${SPA}/spa/appointments`, { serviceId: pick(services).id, startsAt: `${d}T${String(9 + i * 2).padStart(2, '0')}:00:00+07:00`, guestName: g.fullName, guestPhone: g.phone ?? '0900999999' });
    }
  }
}

async function nightAudit(pid: string) {
  const pv = await get<{ pendingDepartures: { id: string }[] }>(`/properties/${pid}/night-audit/preview`);
  for (const dep of pv?.pendingDepartures ?? []) {
    const r = active.find((x) => x.id === dep.id);
    if (r) await checkOut_(r);
  }
  return post(`/properties/${pid}/night-audit`, { markNoShows: true });
}

/* ------------------------------------------------------------------ chạy */
async function main() {
  if (process.env.DEMO_MODE !== '1') throw new Error('Chỉ chạy trên bản demo: đặt DEMO_MODE=1 (CSDL demo riêng, không phải CSDL thật).');
  const pw = process.env.DEMO_PASSWORD;
  if (!pw || pw.length < 8) throw new Error('Đặt DEMO_PASSWORD (từ 8 ký tự) cho các tài khoản demo.');
  // Chặn chạy nhầm lên CSDL đang dùng thật: CSDL demo mới chỉ có tài khoản admin và chưa có đặt phòng
  const [resCount, nonDemoUsers] = await Promise.all([
    prisma.reservation.count(),
    prisma.user.count({ where: { username: { not: 'admin' }, NOT: { username: { startsWith: 'demo.' } } } }),
  ]);
  if (resCount > 0 || nonDemoUsers > 0) throw new Error(`CSDL đã có ${resCount} đặt phòng và ${nonDemoUsers} tài khoản không phải demo: dừng, chỉ chạy trên CSDL demo vừa tạo.`);

  const start = addDays(todayVN(), -DAYS);
  // Lùi ngày kinh doanh để dựng lịch sử bằng kiểm toán đêm từng ngày
  await prisma.property.updateMany({ data: { businessDate: new Date(start + 'T00:00:00Z') } });

  token = await login('admin', process.env.SEED_ADMIN_PASSWORD ?? '');
  await createUsers(pw);
  const employees = await createEmployees(start);

  const outlets: Record<string, any[]> = {};
  for (const pid of [...HOTELS, SPA]) {
    const os = (await get<any[]>(`/properties/${pid}/fnb/outlets`)) ?? [];
    outlets[pid] = [];
    for (const o of os) outlets[pid].push({ ...o, tables: o.tables ?? [], menu: ((await get<any[]>(`/fnb-outlets/${o.id}/menu`)) ?? []).filter((m) => m.isActive !== false) });
  }
  const spaServices = ((await get<{ services: { id: string; isActive: boolean }[] }>(`/properties/${SPA}/spa/catalog`))?.services ?? []).filter((s) => s.isActive);

  const roomCount: Record<string, number> = {};
  for (const pid of HOTELS) roomCount[pid] = await prisma.room.count({ where: { propertyId: pid, isActive: true, kind: { not: 'WHOLE_VILLA' } } });

  for (let day = 0; day <= DAYS; day++) {
    const d = addDays(start, day);
    const isToday = day === DAYS;
    for (const pid of HOTELS) {
      if (!roomCount[pid]) continue;
      // khách đến trong ngày: công suất mục tiêu 55–85%
      const target = Math.round(roomCount[pid] * (0.55 + rnd() * 0.3));
      const occupied = active.filter((r) => r.pid === pid).length;
      const arrivals = Math.max(1, Math.min(roomCount[pid] - occupied, Math.round((target - occupied) * 0.6) + int(0, 2)));
      for (let i = 0; i < arrivals; i++) {
        // hôm nay: một nửa khách đến để học viên tự nhận phòng
        await book(pid, d, int(1, 4), { checkInNow: !isToday || i % 2 === 0 });
      }
      const inHouse = active.filter((r) => r.pid === pid);
      for (const r of inHouse) {
        if (rnd() < 0.3) {
          const [department, gross, description] = pick(EXTRAS);
          await post(`/folios/${r.folioId}/charges`, { department, gross: String(gross), description });
        }
      }
      await fnbDay(pid, outlets[pid], inHouse);
      // khách đặt rồi huỷ (lịch sử huỷ cho báo cáo)
      if (rnd() < 0.3) {
        const c = await book(pid, addDays(d, int(3, 20)), 2);
        if (c) await post(`/reservations/${c.id}/cancel`, { reason: 'Khách đổi kế hoạch' }, true);
      }
      if (!isToday) await nightAudit(pid);
    }
    if (!isToday) await post(`/properties/${SPA}/night-audit`, { markNoShows: true }, true);
    console.log(`Ngày ${d}: ${active.length} phòng có khách, ${stats.ok} lệnh thành công, ${stats.fail} lỗi`);
  }

  if (spaServices.length) await spaBookings(addDays(start, DAYS), spaServices);
  // Đặt phòng tương lai cho sơ đồ phòng và dự báo (30 ngày tới)
  const today = addDays(start, DAYS);
  for (const pid of HOTELS) {
    if (!roomCount[pid]) continue;
    for (let i = 0; i < Math.round(roomCount[pid] * 1.5); i++) await book(pid, addDays(today, int(1, 30)), int(1, 5));
  }
  // Phòng bẩn chờ dọn cho bài tập buồng phòng: phòng có khách ở tiếp và phòng vừa trả
  const dirty = await prisma.room.count({ where: { hkStatus: 'DIRTY' } });

  console.log(JSON.stringify({ tuNgay: start, denNgay: today, taiKhoanDemo: DEMO_USERS.map((u) => u[0]), nhanVien: employees, phongDangCoKhach: active.length, phongBan: dirty, lenhThanhCong: stats.ok, lenhLoi: stats.fail }, null, 1));
  if (failures.length) console.log('Một số lệnh lỗi (bỏ qua, dữ liệu vẫn dùng được):\n  ' + failures.join('\n  '));
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
