import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { MediaCategory, Prisma, PropertyStatus } from '@lc/db';
import { allocateInfraCost, COLD_CATEGORIES, COMPRESSIBLE_CATEGORIES, fitWithin, tierAction } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { SELLABLE_ROOM } from '../common/sellable';
import { copyToCold, mediaColdRoot, readMedia, recompressImage, removeHot, writeMedia } from '../media/media-storage';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import type { FinopsCostDto } from './dto';

const envInt = (k: string, d: number, min = 0, max = Number.MAX_SAFE_INTEGER) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : d;
};
export const tierConfig = () => ({
  compressAfterDays: envInt('MEDIA_COMPRESS_AFTER_DAYS', 60, 7, 3650),
  coldAfterDays: envInt('MEDIA_COLD_AFTER_DAYS', 365, 30, 36500),
  minCompressBytes: envInt('MEDIA_COMPRESS_MIN_BYTES', 300_000, 10_000),
  maxEdge: envInt('MEDIA_COMPRESS_MAX_EDGE', 1600, 640, 6000),
  quality: envInt('MEDIA_COMPRESS_QUALITY', 75, 40, 95),
  batch: envInt('STORAGE_TIER_BATCH', 200, 1, 5000),
  // mặc định tắt: nén là thay tệp (không lấy lại bản gốc), quản trị bấm Chạy ngay hoặc đặt 86400000 = mỗi 24 giờ
  intervalMs: envInt('STORAGE_TIER_INTERVAL_MS', 0, 0),
  coldEnabled: !!mediaColdRoot(),
});
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const vnMonth = (offset = 0) => {
  const d = new Date(Date.now() + 7 * 3600_000);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + offset);
  return d.toISOString().slice(0, 7);
};
const STORAGE_COST_CATS = ['STORAGE', 'BACKUP'];

/**
 * Phase 144: vòng đời lưu trữ tệp. Ảnh vận hành (kiểm định thương hiệu, kiểm tra thiết bị) cũ hơn 60 ngày: thu nhỏ còn cạnh dài
 * 1600px, JPEG chất lượng 75, giữ kích thước và mã băm gốc. Chứng từ có giá trị pháp lý, thuế cũ hơn 365 ngày: chép nguyên vẹn
 * sang kho lạnh (MEDIA_COLD_DIR), đọc lại kiểm SHA-256, ghi tầng COLD rồi mới xoá bản nóng. Chưa đặt MEDIA_COLD_DIR thì không chuyển.
 */
@Injectable()
export class StorageTierService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('StorageTier');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = tierConfig().intervalMs;
    if (every > 0) {
      this.timer = setInterval(() => void this.run('system').catch((e) => this.log.error(e)), every);
      this.timer.unref();
      this.log.log(`Nén ảnh cũ / chuyển kho lạnh mỗi ${Math.round(every / 3_600_000)} giờ`);
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Tệp đang chờ nén / chuyển lạnh (đếm, không làm) */
  async pending() {
    const c = tierConfig();
    const now = Date.now();
    const [compress, cold] = await Promise.all([
      this.prisma.mediaAsset.aggregate({ where: this.compressWhere(c, now), _count: true, _sum: { sizeBytes: true } }),
      this.prisma.mediaAsset.aggregate({ where: this.coldWhere(c, now), _count: true, _sum: { sizeBytes: true } }),
    ]);
    return { compress: compress._count, compressBytes: compress._sum.sizeBytes ?? 0, cold: cold._count, coldBytes: cold._sum.sizeBytes ?? 0 };
  }

  private compressWhere(c: ReturnType<typeof tierConfig>, now: number): Prisma.MediaAssetWhereInput {
    return { tier: 'HOT', compressedAt: null, category: { in: COMPRESSIBLE_CATEGORIES as unknown as MediaCategory[] }, mime: { in: ['image/jpeg', 'image/png'] }, sizeBytes: { gte: c.minCompressBytes }, createdAt: { lte: new Date(now - c.compressAfterDays * 86400_000) } };
  }
  private coldWhere(c: ReturnType<typeof tierConfig>, now: number): Prisma.MediaAssetWhereInput {
    return { tier: 'HOT', category: { in: COLD_CATEGORIES as unknown as MediaCategory[] }, createdAt: { lte: new Date(now - c.coldAfterDays * 86400_000) } };
  }

  /** Một lượt: tối đa STORAGE_TIER_BATCH tệp mỗi loại. Khoá Redis để hai tiến trình không chạy chồng. */
  async run(actor: string) {
    const unlock = await this.redis.tryLock('storage-tier:run', 30 * 60_000);
    if (!unlock) throw new ConflictException({ code: 'STORAGE_TIER_BUSY', message: 'Đang có một lượt nén / chuyển kho lạnh chạy' });
    const c = tierConfig();
    const run = await this.prisma.storageTierRun.create({ data: { actor } });
    let compressed = 0, saved = 0n, moved = 0, coldBytes = 0n, errors = 0;
    const notes: string[] = [];
    try {
      const now = new Date();
      const opts = { compressAfterDays: c.compressAfterDays, coldAfterDays: c.coldAfterDays, minCompressBytes: c.minCompressBytes };
      const toCompress = await this.prisma.mediaAsset.findMany({ where: this.compressWhere(c, now.getTime()), orderBy: { createdAt: 'asc' }, take: c.batch });
      for (const m of toCompress) {
        if (tierAction({ ...m, tier: m.tier as 'HOT' | 'COLD' }, now, opts) !== 'COMPRESS') continue;
        try {
          const r = await this.compressOne(m, c, actor);
          if (r !== null) {
            compressed++;
            saved += BigInt(r);
          }
        } catch (e) {
          errors++;
          this.log.warn(`Nén ${m.id}: ${(e as Error).message}`);
        }
      }
      if (c.coldEnabled) {
        const toCold = await this.prisma.mediaAsset.findMany({ where: this.coldWhere(c, now.getTime()), orderBy: { createdAt: 'asc' }, take: c.batch });
        for (const m of toCold) {
          if (tierAction({ ...m, tier: m.tier as 'HOT' | 'COLD' }, now, opts) !== 'COLD') continue;
          try {
            if (await this.coldOne(m, actor)) {
              moved++;
              coldBytes += BigInt(m.sizeBytes);
            } else errors++;
          } catch (e) {
            errors++;
            this.log.warn(`Chuyển lạnh ${m.id}: ${(e as Error).message}`);
          }
        }
      } else notes.push('Chưa đặt MEDIA_COLD_DIR: không chuyển kho lạnh');
    } finally {
      await unlock();
    }
    return this.prisma.storageTierRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), compressed, savedBytes: saved, movedCold: moved, coldBytes, errors, note: notes.join('; ') || null } });
  }

  /** Trả số byte tiết kiệm được (0 nếu ảnh nén không nhỏ hơn 90% bản gốc, vẫn đánh dấu đã xét); null nếu bỏ qua */
  private async compressOne(m: Prisma.MediaAssetGetPayload<object>, c: ReturnType<typeof tierConfig>, actor: string): Promise<number | null> {
    const data = await readMedia(m.storageKey);
    if (sha(data) !== m.sha256) throw new Error('SHA-256 không khớp bản ghi, không nén');
    const out = recompressImage(data, m.mime, (w, h) => fitWithin(w, h, c.maxEdge), c.quality);
    const at = new Date();
    if (!out || out.data.length >= data.length * 0.9) {
      await this.prisma.mediaAsset.updateMany({ where: { id: m.id, compressedAt: null }, data: { compressedAt: at, originalSizeBytes: m.sizeBytes, originalSha256: m.sha256 } });
      return 0;
    }
    const base = m.storageKey.replace(/\.[A-Za-z0-9]+$/, '');
    const key = `${base}.c.jpg`;
    await writeMedia(key, out.data);
    const newSha = sha(out.data);
    const done = await this.prisma.$transaction(async (tx) => {
      const r = await tx.mediaAsset.updateMany({
        where: { id: m.id, compressedAt: null, storageKey: m.storageKey },
        data: { storageKey: key, ext: 'jpg', mime: 'image/jpeg', sizeBytes: out.data.length, sha256: newSha, width: out.width, height: out.height, originalSizeBytes: m.sizeBytes, originalSha256: m.sha256, compressedAt: at },
      });
      if (r.count) await this.audit.log(tx, { actor, propertyId: m.propertyId ?? undefined, action: 'media.compress', entity: 'media_asset', entityId: m.id, before: { storageKey: m.storageKey, sizeBytes: m.sizeBytes, sha256: m.sha256, mime: m.mime }, after: { storageKey: key, sizeBytes: out.data.length, sha256: newSha, width: out.width, height: out.height } });
      return r.count > 0;
    });
    if (!done) {
      await removeHot(key);
      return null;
    }
    if (key !== m.storageKey) await removeHot(m.storageKey);
    return m.sizeBytes - out.data.length;
  }

  private async coldOne(m: Prisma.MediaAssetGetPayload<object>, actor: string): Promise<boolean> {
    if (!(await copyToCold(m.storageKey, m.sha256, sha))) return false;
    const ok = await this.prisma.$transaction(async (tx) => {
      const r = await tx.mediaAsset.updateMany({ where: { id: m.id, tier: 'HOT' }, data: { tier: 'COLD', coldAt: new Date() } });
      if (r.count) await this.audit.log(tx, { actor, propertyId: m.propertyId ?? undefined, action: 'media.cold', entity: 'media_asset', entityId: m.id, after: { storageKey: m.storageKey, sizeBytes: m.sizeBytes, sha256: m.sha256, category: m.category } });
      return r.count > 0;
    });
    if (ok) await removeHot(m.storageKey);
    return ok;
  }
}

/** Phase 144: chi phí hạ tầng tháng (nhập tay theo hoá đơn), chia cho cơ sở theo dung lượng tệp và số phòng */
@Injectable()
export class FinopsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tier: StorageTierService,
  ) {}

  private async footprint() {
    const props = await this.prisma.property.findMany({ where: { status: { in: [PropertyStatus.ACTIVE, PropertyStatus.SETUP] } }, select: { id: true, name: true }, orderBy: { id: 'asc' } });
    const rooms = await this.prisma.room.groupBy({ by: ['propertyId'], where: SELLABLE_ROOM, _count: true });
    const media = await this.prisma.mediaAsset.groupBy({ by: ['propertyId', 'tier'], _sum: { sizeBytes: true }, _count: true });
    const savedRows = await this.prisma.$queryRaw<{ property_id: string | null; saved: bigint }[]>`SELECT property_id, COALESCE(SUM(original_size_bytes - size_bytes), 0)::bigint AS saved FROM media_assets WHERE compressed_at IS NOT NULL AND original_size_bytes IS NOT NULL GROUP BY property_id`;
    const roomOf = new Map(rooms.map((r) => [r.propertyId, r._count]));
    const bytes = (pid: string | null, tier: string) => BigInt(media.find((m) => m.propertyId === pid && m.tier === tier)?._sum.sizeBytes ?? 0);
    const files = (pid: string | null) => media.filter((m) => m.propertyId === pid).reduce((a, m) => a + m._count, 0);
    return {
      properties: props.map((p) => ({ propertyId: p.id, name: p.name, rooms: roomOf.get(p.id) ?? 0, hotBytes: bytes(p.id, 'HOT'), coldBytes: bytes(p.id, 'COLD'), files: files(p.id), savedBytes: savedRows.find((s) => s.property_id === p.id)?.saved ?? 0n })),
      shared: { hotBytes: bytes(null, 'HOT'), coldBytes: bytes(null, 'COLD'), files: files(null) },
    };
  }

  private async costs(month: string) {
    const rows = await this.prisma.finopsCost.findMany({ where: { month }, orderBy: [{ voidedAt: { sort: 'asc', nulls: 'first' } }, { category: 'asc' }, { createdAt: 'asc' }] });
    const live = rows.filter((r) => !r.voidedAt);
    const storage = live.filter((r) => STORAGE_COST_CATS.includes(r.category)).reduce((a, r) => a + r.amount, 0n);
    const other = live.filter((r) => !STORAGE_COST_CATS.includes(r.category)).reduce((a, r) => a + r.amount, 0n);
    const byCategory: Record<string, bigint> = {};
    for (const r of live) byCategory[r.category] = (byCategory[r.category] ?? 0n) + r.amount;
    return { rows, storage, other, total: storage + other, byCategory };
  }

  private async allocation(month: string) {
    const fp = await this.footprint();
    const c = await this.costs(month);
    const alloc = allocateInfraCost(fp.properties.map((p) => ({ propertyId: p.propertyId, rooms: p.rooms, bytes: p.hotBytes + p.coldBytes })), c.storage, c.other);
    const rows = fp.properties.map((p, i) => ({ ...p, storageCost: alloc[i].storageCost, otherCost: alloc[i].otherCost, cost: alloc[i].cost, costPerRoom: alloc[i].costPerRoom }));
    const rooms = rows.reduce((a, r) => a + r.rooms, 0);
    return { fp, c, rows, rooms, chainCostPerRoom: rooms > 0 ? c.total / BigInt(rooms) : null };
  }

  async overview(month = vnMonth()) {
    const a = await this.allocation(month);
    const snapshots = await this.prisma.finopsSnapshot.findMany({ where: { month }, orderBy: { propertyId: 'asc' } });
    const from = vnMonth(-5);
    const hist = await this.prisma.finopsSnapshot.groupBy({ by: ['month'], where: { month: { gte: from } }, _sum: { cost: true, rooms: true, hotBytes: true, coldBytes: true }, orderBy: { month: 'asc' } });
    const runs = await this.prisma.storageTierRun.findMany({ orderBy: { startedAt: 'desc' }, take: 10 });
    const [db] = await this.prisma.$queryRaw<{ size: bigint }[]>`SELECT pg_database_size(current_database())::bigint AS size`;
    const c = tierConfig();
    return {
      month,
      costs: a.c.rows,
      totals: { storage: a.c.storage, other: a.c.other, total: a.c.total, byCategory: a.c.byCategory },
      allocation: a.rows,
      rooms: a.rooms,
      chainCostPerRoom: a.chainCostPerRoom,
      shared: a.fp.shared,
      databaseBytes: db?.size ?? 0n,
      snapshots,
      history: hist.map((h) => ({ month: h.month, cost: h._sum.cost ?? 0n, rooms: h._sum.rooms ?? 0, costPerRoom: (h._sum.rooms ?? 0) > 0 ? (h._sum.cost ?? 0n) / BigInt(h._sum.rooms ?? 1) : null, bytes: (h._sum.hotBytes ?? 0n) + (h._sum.coldBytes ?? 0n) })),
      pending: await this.tier.pending(),
      runs,
      config: { compressAfterDays: c.compressAfterDays, coldAfterDays: c.coldAfterDays, maxEdge: c.maxEdge, quality: c.quality, coldEnabled: c.coldEnabled, intervalMs: c.intervalMs, compressCategories: COMPRESSIBLE_CATEGORIES, coldCategories: COLD_CATEGORIES },
    };
  }

  async createCost(dto: FinopsCostDto, u: AuthUser) {
    if (dto.month > vnMonth()) throw new BadRequestException('Không nhập chi phí cho tháng chưa tới');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.finopsCost.create({ data: { month: dto.month, category: dto.category, vendor: dto.vendor.trim(), amount: BigInt(dto.amount), note: dto.note?.trim() || null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'finops.cost', entity: 'finops_cost', entityId: r.id, after: { month: r.month, category: r.category, vendor: r.vendor, amount: r.amount.toString() } });
      return r;
    });
  }

  async voidCost(id: string, reason: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.finopsCost.findUnique({ where: { id } });
      if (!c) throw new NotFoundException('Không có khoản chi phí');
      if (c.voidedAt) throw new ConflictException({ code: 'FINOPS_COST_LOCKED', message: 'Khoản này đã huỷ' });
      const r = await tx.finopsCost.update({ where: { id }, data: { voidedAt: new Date(), voidedBy: u.username, voidReason: reason.trim() } });
      await this.audit.log(tx, { actor: u.username, action: 'finops.cost_void', entity: 'finops_cost', entityId: id, before: { amount: c.amount.toString(), vendor: c.vendor }, after: { reason: r.voidReason } });
      return r;
    });
  }

  /** Chốt số tháng (tháng này hoặc tháng trước, khi hoá đơn hạ tầng về): lưu dung lượng, chi phí, chi phí mỗi phòng từng cơ sở */
  async snapshot(month: string, u: AuthUser) {
    if (month !== vnMonth() && month !== vnMonth(-1)) throw new BadRequestException('Chỉ chốt được tháng này hoặc tháng trước (dung lượng, số phòng lấy theo hiện tại)');
    const a = await this.allocation(month);
    if (a.c.total <= 0n) throw new BadRequestException('Tháng này chưa có chi phí hạ tầng nào');
    return this.prisma.$transaction(async (tx) => {
      for (const r of a.rows) {
        const data = { rooms: r.rooms, hotBytes: r.hotBytes, coldBytes: r.coldBytes, savedBytes: r.savedBytes, storageCost: r.storageCost, otherCost: r.otherCost, cost: r.cost, costPerRoom: r.costPerRoom, computedAt: new Date(), computedBy: u.username };
        await tx.finopsSnapshot.upsert({ where: { month_propertyId: { month, propertyId: r.propertyId } }, create: { month, propertyId: r.propertyId, ...data }, update: data });
      }
      await this.audit.log(tx, { actor: u.username, action: 'finops.snapshot', entity: 'finops_snapshot', entityId: month, after: { total: a.c.total.toString(), rooms: a.rooms, costPerRoom: a.chainCostPerRoom?.toString() ?? null } });
      return { month, total: a.c.total, rooms: a.rooms, chainCostPerRoom: a.chainCostPerRoom, rows: a.rows.length };
    });
  }

  async grid(month: string) {
    const o = await this.overview(month);
    const mb = (b: bigint) => Number(b / 1024n) / 1024;
    return [
      ['Cơ sở', 'Số phòng', 'Kho nóng (MB)', 'Kho lạnh (MB)', 'Đã tiết kiệm nhờ nén (MB)', 'Chi phí lưu trữ', 'Chi phí khác', 'Tổng chi phí', 'Chi phí mỗi phòng'],
      ...o.allocation.map((r) => [r.name, r.rooms, mb(r.hotBytes), mb(r.coldBytes), mb(r.savedBytes), Number(r.storageCost), Number(r.otherCost), Number(r.cost), r.costPerRoom === null ? '' : Number(r.costPerRoom)]),
      ['Toàn chuỗi', o.rooms, '', '', '', Number(o.totals.storage), Number(o.totals.other), Number(o.totals.total), o.chainCostPerRoom === null ? '' : Number(o.chainCostPerRoom)],
    ];
  }
}
