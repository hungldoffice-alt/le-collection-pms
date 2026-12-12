import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { AssetStatus } from '@lc/db';
import { fromDbDate, spareShortfall, toDbDate, warrantyActive, warrantyRespondBy } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { AssetSparesDto, AssetWarrantyDto } from './dto';

const todayVN = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

/**
 * Phase 107: phụ tùng thiết yếu và bảo hành thiết bị.
 * - Mỗi thiết bị khai báo phụ tùng thay thế (mã hàng trong kho) với mức tồn tối thiểu >= 1; tồn tính trên mọi kho của cơ sở.
 *   Thiếu thì báo trên màn hình kỹ thuật và webhook (mỗi cơ sở một lần mỗi ngày), để cơ sở đảo xa luôn có sẵn đồ thay.
 * - Nhà cung cấp bảo hành, số giờ cam kết phản hồi, đầu mối liên hệ. Mở phiếu báo hỏng cho thiết bị còn bảo hành thì
 *   phiếu ghi hạn phản hồi và màn hình hiện ngay thông tin bảo hành để kỹ thuật gọi hãng thay vì tự sửa.
 */
@Injectable()
export class SparesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('SpareParts');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly realtime?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = Number(process.env.SPARE_PARTS_INTERVAL_MS || 6 * 3_600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.alertShortages().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async asset(propertyId: string, id: string) {
    const a = await this.prisma.asset.findUnique({ where: { id } });
    if (!a || a.propertyId !== propertyId) throw new NotFoundException('Không có thiết bị ở cơ sở này');
    return a;
  }

  /** Phụ tùng của các thiết bị trong cơ sở, tồn hiện có trên mọi kho của cơ sở, thiếu lên đầu */
  async list(propertyId: string, assetId?: string) {
    const parts = await this.prisma.assetSparePart.findMany({
      where: { asset: { propertyId, status: { not: AssetStatus.DISPOSED } }, ...(assetId ? { assetId } : {}) },
      include: { asset: { select: { id: true, code: true, name: true, location: true, isCritical: true } }, item: { select: { id: true, code: true, name: true, unit: true } } },
    });
    const bal = parts.length
      ? await this.prisma.stockBalance.groupBy({ by: ['itemId'], where: { itemId: { in: [...new Set(parts.map((p) => p.itemId))] }, warehouse: { propertyId } }, _sum: { qty: true } })
      : [];
    const onHand = new Map(bal.map((b) => [b.itemId, Number(b._sum.qty ?? 0)]));
    return parts
      .map((p) => {
        const qty = onHand.get(p.itemId) ?? 0;
        return { id: p.id, asset: p.asset, item: p.item, minSpareQty: p.minSpareQty, onHand: qty, shortfall: spareShortfall(qty, p.minSpareQty), note: p.note };
      })
      .sort((a, b) => b.shortfall - a.shortfall || a.asset.code.localeCompare(b.asset.code));
  }

  async setSpares(propertyId: string, assetId: string, dto: AssetSparesDto, u: AuthUser) {
    const a = await this.asset(propertyId, assetId);
    const ids = dto.items.map((i) => i.itemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Một mã hàng bị khai hai lần');
    const items = await this.prisma.stockItem.findMany({ where: { id: { in: ids } }, select: { id: true, isActive: true } });
    if (items.length !== ids.length) throw new BadRequestException('Có mã hàng không tồn tại');
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.assetSparePart.findMany({ where: { assetId }, select: { itemId: true, minSpareQty: true } });
      await tx.assetSparePart.deleteMany({ where: { assetId } });
      if (dto.items.length) await tx.assetSparePart.createMany({ data: dto.items.map((i) => ({ assetId, itemId: i.itemId, minSpareQty: i.minSpareQty, note: i.note?.trim() || null, createdBy: u.username })) });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'maintenance.spares_set', entity: 'asset', entityId: assetId, before, after: { asset: a.code, items: dto.items.map((i) => ({ itemId: i.itemId, minSpareQty: i.minSpareQty })) } });
    });
    return this.list(propertyId, assetId);
  }

  async setWarranty(propertyId: string, assetId: string, dto: AssetWarrantyDto, u: AuthUser) {
    const a = await this.asset(propertyId, assetId);
    if (dto.warrantySupplierId) {
      const s = await this.prisma.supplier.findUnique({ where: { id: dto.warrantySupplierId }, select: { id: true } });
      if (!s) throw new BadRequestException('Không có nhà cung cấp này');
    }
    const data = {
      warrantySupplierId: dto.warrantySupplierId ?? null,
      warrantySlaHours: dto.warrantySlaHours ?? null,
      warrantyContact: dto.warrantyContact?.trim() || null,
      ...(dto.warrantyExpiresAt !== undefined ? { warrantyExpiresAt: dto.warrantyExpiresAt ? toDbDate(dto.warrantyExpiresAt) : null } : {}),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.asset.update({ where: { id: assetId }, data });
      await this.audit.log(tx, {
        actor: u.username,
        propertyId,
        action: 'maintenance.warranty_set',
        entity: 'asset',
        entityId: assetId,
        before: { warrantySupplierId: a.warrantySupplierId, warrantySlaHours: a.warrantySlaHours, warrantyExpiresAt: a.warrantyExpiresAt },
        after: data,
      });
    });
    return this.coverage(propertyId, assetId);
  }

  /** Bảo hành và phụ tùng của một thiết bị: hiện khi kỹ thuật chọn thiết bị để báo hỏng */
  async coverage(propertyId: string, assetId: string, at = new Date()) {
    const a = await this.prisma.asset.findUnique({ where: { id: assetId }, include: { warrantySupplier: { select: { id: true, code: true, name: true, phone: true, email: true } } } });
    if (!a || a.propertyId !== propertyId) throw new NotFoundException('Không có thiết bị ở cơ sở này');
    const active = warrantyActive(a.warrantyExpiresAt, at);
    return {
      asset: { id: a.id, code: a.code, name: a.name, serialNo: a.serialNo, location: a.location },
      warranty: {
        active,
        expiresAt: a.warrantyExpiresAt ? fromDbDate(a.warrantyExpiresAt) : null,
        supplier: a.warrantySupplier,
        slaHours: a.warrantySlaHours,
        contact: a.warrantyContact,
        respondBy: active ? warrantyRespondBy(at, a.warrantySlaHours) : null,
      },
      spares: await this.list(propertyId, assetId),
    };
  }

  /** Báo thiếu phụ tùng: mỗi cơ sở một lần mỗi ngày (giờ Việt Nam) */
  async alertShortages(propertyId?: string) {
    const props = await this.prisma.assetSparePart.findMany({ where: { asset: { status: { not: AssetStatus.DISPOSED }, ...(propertyId ? { propertyId } : {}) } }, select: { asset: { select: { propertyId: true } } }, distinct: ['assetId'] });
    const day = todayVN();
    const out: { propertyId: string; short: number }[] = [];
    for (const pid of [...new Set(props.map((p) => p.asset.propertyId))]) {
      const short = (await this.list(pid)).filter((p) => p.shortfall > 0);
      if (!short.length) continue;
      const key = `${pid}:${day}`;
      if (await this.prisma.auditLog.findFirst({ where: { action: 'maintenance.spare_shortage', entityId: key }, select: { id: true } })) continue;
      const payload = { propertyId: pid, date: day, items: short.map((s) => ({ asset: s.asset.code, assetName: s.asset.name, item: s.item.code, itemName: s.item.name, onHand: s.onHand, min: s.minSpareQty, shortfall: s.shortfall })) };
      try {
        this.realtime?.emit([`property:${pid}`], 'maintenance.spare_shortage', payload);
      } catch {
        /* realtime không bắt buộc */
      }
      const url = process.env.MAINTENANCE_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
      if (url) await this.hooks?.enqueue('maintenance.spare_shortage', url, payload).catch((e) => this.log.warn((e as Error).message));
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: 'system:spare-parts', propertyId: pid, action: 'maintenance.spare_shortage', entity: 'property', entityId: key, after: { count: short.length } }));
      out.push({ propertyId: pid, short: short.length });
    }
    return out;
  }
}
