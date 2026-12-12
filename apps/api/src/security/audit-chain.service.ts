import { runsBackground } from '../common/runtime-role';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

type VerifyRow = { checked: bigint; head_seq: bigint | null; head_hash: string | null; bad_seq: bigint | null; reason: string | null };

/**
 * Phase 39: niêm phong nhật ký thành chuỗi băm SHA-256 (hàm audit_chain_seal trong CSDL).
 * Chạy ngoài giao dịch nghiệp vụ, mỗi phút một lần, nên không khoá hay làm chậm thao tác gốc.
 * Kiểm tra: audit_chain_verify() tính lại từng băm; cũng chạy được ngoài API bằng `pnpm --filter @lc/db verify:audit-chain`.
 */
@Injectable()
export class AuditChainService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(AuditChainService.name);
  private timer?: NodeJS.Timeout;
  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
    const ms = Number(process.env.AUDIT_CHAIN_SEAL_MS ?? 60_000);
    if (process.env.NODE_ENV !== 'test' && ms > 0) this.timer = setInterval(() => void this.seal().catch((e) => this.log.error(e)), ms);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Niêm phong tới khi hết dòng chưa niêm phong (mỗi lượt tối đa 5.000 dòng) */
  async seal(batch = 5000) {
    let total = 0;
    for (;;) {
      const [{ n }] = await this.prisma.$queryRaw<{ n: number }[]>`SELECT audit_chain_seal(${batch}::int) AS n`;
      total += n;
      if (n < batch) return { sealed: total };
    }
  }

  async verify() {
    const [r] = await this.prisma.$queryRaw<VerifyRow[]>`SELECT * FROM audit_chain_verify()`;
    return {
      ok: r.bad_seq === null,
      checked: Number(r.checked),
      headSeq: r.head_seq === null ? null : Number(r.head_seq),
      headHash: r.head_hash,
      badSeq: r.bad_seq === null ? null : Number(r.bad_seq),
      reason: r.reason,
    };
  }

  async status() {
    const [unsealed, verify] = await Promise.all([this.prisma.auditLog.count({ where: { chainSeq: null } }), this.verify()]);
    return { ...verify, unsealed, verifiedAt: new Date().toISOString() };
  }
}
