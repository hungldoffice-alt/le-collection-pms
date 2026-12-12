/**
 * Phase 39: kiểm tra chuỗi băm nhật ký hệ thống (chạy ngoài API, cho kế toán / kiểm toán / thanh tra thuế).
 *   pnpm --filter @lc/db verify:audit-chain            kiểm tra, in số dòng và băm đầu chuỗi
 *   pnpm --filter @lc/db verify:audit-chain -- --seal  niêm phong các dòng mới trước khi kiểm tra
 * Thoát mã 1 nếu chuỗi hỏng. Ghi lại "băm đầu chuỗi" in ra (vd. vào biên bản kiểm toán) để lần sau đối chiếu:
 * nếu ai đó viết lại toàn bộ chuỗi bằng quyền quản trị CSDL, băm tại số thứ tự cũ sẽ khác.
 */
import { PrismaClient } from '@prisma/client';

async function main() {
  const db = new PrismaClient();
  try {
    if (process.argv.includes('--seal')) {
      const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT audit_chain_seal(1000000) AS n`;
      console.log(`Đã niêm phong thêm ${n} dòng`);
    }
    const at = process.argv.find((a) => a.startsWith('--at='));
    const [r] = await db.$queryRaw<{ checked: bigint; head_seq: bigint | null; head_hash: string | null; bad_seq: bigint | null; reason: string | null }[]>`SELECT * FROM audit_chain_verify()`;
    const unsealed = await db.auditLog.count({ where: { chainSeq: null } });
    if (r.bad_seq !== null) {
      console.error(`CHUỖI HỎNG tại dòng số ${r.bad_seq}: ${r.reason}. Đã xét ${r.checked} dòng trước đó.`);
      process.exitCode = 1;
      return;
    }
    console.log(`Chuỗi nhật ký nguyên vẹn: ${r.checked} dòng, đầu chuỗi #${r.head_seq} băm ${r.head_hash}. Chưa niêm phong: ${unsealed}.`);
    if (at) {
      // --at=<số thứ tự>:<băm đã ghi lại> : đối chiếu với mốc ghi trong biên bản lần trước
      const [seq, hash] = at.slice(5).split(':');
      const row = await db.auditLog.findUnique({ where: { chainSeq: BigInt(seq) }, select: { entryHash: true } });
      if (!row || row.entryHash !== hash) {
        console.error(`Mốc #${seq} KHÔNG khớp băm đã ghi lại (${row?.entryHash ?? 'không có dòng'}).`);
        process.exitCode = 1;
      } else console.log(`Mốc #${seq} khớp băm đã ghi lại.`);
    }
  } finally {
    await db.$disconnect();
  }
}
void main();
