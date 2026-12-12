/**
 * Kiểm tra sẵn sàng chuyển sang vận hành thật (cutover). CHỈ ĐỌC: không ghi gì vào CSDL.
 *   pnpm --filter @lc/db validate:cutover
 *   docker compose run --rm migrate node_modules/.bin/tsx prisma/validate-cutover.ts   (trên máy chủ)
 * Kết quả: bảng ĐẠT / CẢNH BÁO / LỖI theo từng cơ sở. Có LỖI thì thoát mã 1 (không nên chuyển).
 * Không in dữ liệu cá nhân của khách: chỉ in mã đặt phòng và số đếm.
 */
import { PrismaClient } from '@prisma/client';

type Level = 'OK' | 'WARN' | 'FAIL';
const rows: { scope: string; check: string; level: Level; detail: string }[] = [];
const add = (scope: string, check: string, level: Level, detail = '') => rows.push({ scope, check, level, detail });
const iso = (d: Date) => d.toISOString().slice(0, 10);

async function main() {
  const db = new PrismaClient();
  try {
    const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    // ---------------------------------------------------------------- công ty, cấu hình chung
    const co = await db.companyProfile.findUnique({ where: { id: 'company' } });
    add('Công ty', 'Thông tin pháp nhân (tên, MST, địa chỉ)', co?.name && co.taxCode && co.address ? 'OK' : 'FAIL', co ? `${co.name} · MST ${co.taxCode}` : 'chưa nhập');
    add('Công ty', 'Email, tài khoản ngân hàng công ty', co?.email && co.bankInfo ? 'OK' : 'WARN', co?.email && co.bankInfo ? '' : 'thiếu, in trên hoá đơn / phiếu');
    const env = process.env;
    add('Cấu hình', 'JWT_SECRET đủ mạnh (≥ 32 ký tự)', env.JWT_SECRET && env.JWT_SECRET.length >= 32 && env.JWT_SECRET !== 'change-me' ? 'OK' : env.NODE_ENV === 'production' ? 'FAIL' : 'WARN', env.JWT_SECRET ? '' : 'không đọc được biến môi trường ở nơi chạy script');
    add('Cấu hình', 'Tài khoản nhận VietQR', env.VIETQR_ACCOUNT_NO ? 'OK' : 'WARN', env.VIETQR_ACCOUNT_NO ? '' : 'VIETQR_ACCOUNT_NO trống: khách không quét QR trả được');
    add('Cấu hình', 'Webhook ngân hàng (SePay / Casso)', env.SEPAY_WEBHOOK_API_KEY || env.SEPAY_WEBHOOK_SECRET || env.CASSO_WEBHOOK_SECRET ? 'OK' : 'WARN', 'không có thì gạch nợ chuyển khoản bằng tay');

    const agents = await db.salesAgent.count({ where: { isActive: true } });
    add('Công ty', 'Đối tác công nợ (OTA, đại lý, công ty)', agents > 0 ? 'OK' : 'WARN', `${agents} đối tác`);
    const neverLogged = await db.user.count({ where: { isActive: true, lastLoginAt: null } });
    add('Tài khoản', 'Tài khoản đang mở nhưng chưa từng đăng nhập', neverLogged === 0 ? 'OK' : 'WARN', `${neverLogged} tài khoản: khoá tài khoản thử / chưa dùng`);
    const unmatched = await db.bankTransaction.count({ where: { status: 'UNMATCHED' } });
    add('Kế toán', 'Giao dịch ngân hàng chưa khớp', unmatched === 0 ? 'OK' : 'WARN', `${unmatched} giao dịch`);
    const einvBad = await db.eInvoice.count({ where: { status: { in: ['FAILED', 'PENDING'] } } });
    add('Kế toán', 'Hoá đơn điện tử lỗi / chờ gửi', einvBad === 0 ? 'OK' : 'WARN', `${einvBad} hoá đơn`);

    // ---------------------------------------------------------------- từng cơ sở có phòng
    const props = await db.property.findMany({ where: { status: 'ACTIVE' }, orderBy: { id: 'asc' } });
    for (const p of props) {
      const s = p.id;
      if (!p.address) add(s, 'Địa chỉ cơ sở', 'WARN', 'trống: in trên hoá đơn, phiếu đăng ký');
      if (p.kind === 'SPA' || p.kind === 'RESTAURANT') continue;
      const bd = iso(p.businessDate);
      add(s, 'Ngày kinh doanh khớp hôm nay', bd === todayIso ? 'OK' : bd < todayIso ? 'FAIL' : 'WARN', `ngày KD ${bd}, hôm nay ${todayIso}${bd < todayIso ? ': chạy Kiểm toán đêm cho kịp ngày' : ''}`);
      const rooms = await db.room.count({ where: { propertyId: p.id, isActive: true, roomType: { isSellable: true } } });
      add(s, 'Phòng bán được', rooms > 0 ? 'OK' : 'FAIL', `${rooms} phòng`);
      const zeroRate = await db.roomType.count({ where: { propertyId: p.id, isSellable: true, baseRate: { lte: 0 }, rooms: { some: { isActive: true } } } });
      if (zeroRate) add(s, 'Hạng phòng có giá gốc', 'WARN', `${zeroRate} hạng giá 0`);
      const plans = await db.ratePlan.count({ where: { propertyId: p.id, isActive: true } });
      add(s, 'Mã giá đang dùng', plans > 0 ? 'OK' : 'WARN', `${plans} mã giá`);
      const series = await db.eInvoiceSeries.findUnique({ where: { propertyId: p.id } });
      add(s, 'Ký hiệu hoá đơn điện tử', series?.isActive ? (series.provider === 'DEMO' ? 'WARN' : 'OK') : 'FAIL', series ? `${series.template}C..M${series.suffix} · ${series.provider}` : 'chưa cấu hình');
      const dirty = await db.room.count({ where: { propertyId: p.id, isActive: true, hkStatus: 'DIRTY' } });
      if (rooms && dirty / rooms > 0.3) add(s, 'Phòng bẩn', 'WARN', `${dirty}/${rooms} phòng bẩn: chỉ nhận khách vào phòng sạch`);
      const overdue = await db.reservation.findMany({ where: { propertyId: p.id, status: 'CHECKED_IN', checkOut: { lt: p.businessDate } }, select: { code: true }, take: 20 });
      add(s, 'Khách quá ngày đi chưa trả phòng', overdue.length ? 'FAIL' : 'OK', overdue.length ? overdue.map((r) => r.code).join(', ') : '');
      const missedArr = await db.reservation.count({ where: { propertyId: p.id, status: 'CONFIRMED', checkIn: { lt: p.businessDate } } });
      if (missedArr) add(s, 'Khách đến ngày cũ chưa nhận phòng / chưa đánh không đến', 'WARN', `${missedArr} đặt phòng`);
      const openOld = await db.folio.count({ where: { propertyId: p.id, status: 'OPEN', reservationId: null, createdAt: { lt: new Date(Date.now() - 7 * 864e5) } } });
      if (openOld) add(s, 'Folio vãng lai mở quá 7 ngày', 'WARN', `${openOld} folio`);
    }

    const w = { scope: 12, check: 52 };
    const icon: Record<Level, string> = { OK: 'ĐẠT ', WARN: 'CẢNH', FAIL: 'LỖI ' };
    for (const r of rows) console.log(`${icon[r.level]}  ${r.scope.padEnd(w.scope).slice(0, w.scope)}  ${r.check.padEnd(w.check).slice(0, w.check)}  ${r.detail}`);
    const fails = rows.filter((r) => r.level === 'FAIL').length;
    const warns = rows.filter((r) => r.level === 'WARN').length;
    console.log(`\n${rows.length} mục: ${fails} lỗi, ${warns} cảnh báo.${fails ? ' CHƯA nên chuyển sang vận hành thật.' : ' Có thể chuyển, xem lại các cảnh báo.'}`);
    process.exitCode = fails ? 1 : 0;
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
