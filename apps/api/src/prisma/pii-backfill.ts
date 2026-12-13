import { Logger } from '@nestjs/common';
import { Prisma, encryptPii, idBlindIndex, normalizeIdNumber } from '@lc/db';
import type { PrismaService } from './prisma.service';

const log = new Logger('PiiBackfill');

/**
 * Mã hoá lại số giấy tờ còn lưu chữ thường (dữ liệu trước migration 20270303010000_guest_pii_encryption) và đổi chuẩn hoá cũ
 * trong promo_redemptions sang chỉ mục mù. Chạy khi API khởi động; chạy lại an toàn (chỉ đụng dòng chưa chuyển), theo lô,
 * dừng giữa chừng thì lần sau làm tiếp. Nhiều tiến trình chạy cùng lúc không giẫm nhau (FOR UPDATE SKIP LOCKED). Không đóng dấu lại id_verified_at.
 */
export async function backfillGuestPii(prisma: PrismaService, batch = 500): Promise<{ guests: number; occupants: number; redemptions: number }> {
  const done = { guests: 0, occupants: 0, redemptions: 0 };
  for (const table of ['guests', 'stay_occupants'] as const) {
    for (;;) {
      const n = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('lc.pii_backfill', 'on', true)`;
        const rows = await tx.$queryRaw<{ id: string; id_number: string }[]>`
          SELECT id::text, id_number FROM ${Prisma.raw(`"${table}"`)}
           WHERE id_number IS NOT NULL AND id_number NOT LIKE 'pii1:%' ORDER BY id LIMIT ${batch} FOR UPDATE SKIP LOCKED`;
        for (const r of rows) {
          const enc = encryptPii(r.id_number);
          const idx = idBlindIndex(r.id_number);
          await tx.$executeRaw`UPDATE ${Prisma.raw(`"${table}"`)} SET id_number = ${enc}, id_number_norm = ${idx} WHERE id = ${r.id}::uuid`;
        }
        return rows.length;
      });
      if (table === 'guests') done.guests += n;
      else done.occupants += n;
      if (n < batch) break;
    }
  }
  for (;;) {
    const n = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; id_number_norm: string }[]>`
        SELECT id::text, id_number_norm FROM promo_redemptions
         WHERE id_number_norm IS NOT NULL AND id_number_norm !~ '^[0-9a-f]{64}$' ORDER BY id LIMIT ${batch} FOR UPDATE SKIP LOCKED`;
      for (const r of rows) {
        await tx.$executeRaw`UPDATE promo_redemptions SET id_number_norm = ${idBlindIndex(normalizeIdNumber(r.id_number_norm))} WHERE id = ${r.id}::uuid`;
      }
      return rows.length;
    });
    done.redemptions += n;
    if (n < batch) break;
  }
  if (done.guests || done.occupants || done.redemptions) log.log(`Đã mã hoá số giấy tờ: ${done.guests} khách, ${done.occupants} người ở cùng, ${done.redemptions} lượt khuyến mãi`);
  return done;
}
