import { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

const log = new Logger('NameSearch');

/** Thoát ký tự đại diện của LIKE (% _ \\) để Prisma `contains` tìm đúng chữ người dùng gõ */
export const likeSafe = (t: string) => t.replace(/[\\%_]/g, (c) => `\\${c}`);
let warned = false;

/**
 * Id khách có tên khớp từ khoá khi bỏ dấu tiếng Việt và không phân biệt hoa thường
 * ("nguyen van hung" ra "Nguyễn Văn Hùng"). Cần extension unaccent (migration 20270105010000_unaccent);
 * thiếu extension thì trả rỗng để vẫn tìm có dấu như cũ.
 */
export async function guestIdsByName(prisma: PrismaService, term: string, limit = 500): Promise<string[]> {
  const t = term.trim();
  if (t.length < 2 || !/\p{L}/u.test(t)) return [];
  const like = `%${likeSafe(t)}%`;
  try {
    const rows = await prisma.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM guests WHERE unaccent(lower(full_name)) LIKE unaccent(lower(${like})) LIMIT ${limit}`;
    return rows.map((r) => r.id);
  } catch (e) {
    if (!warned) log.warn(`Tìm không dấu chưa bật (thiếu extension unaccent?): ${(e as Error).message}`);
    warned = true;
    return [];
  }
}
