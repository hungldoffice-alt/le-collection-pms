import { VoiceAnnouncer } from '../announcements/voice-announcer.service';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { AssetStatus, Prisma, WorkOrderKind, WorkOrderStatus } from '@lc/db';
import { EQUIPMENT_LABEL, HEALTH_THRESHOLD, fromDbDate, healthScore, warrantyActive, warrantyRespondBy, type EquipmentType } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import type { WorkOrderDto } from './dto';

const DAY = 864e5;
const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) ? v : d;
};
export const healthThreshold = () => envNum('EQUIPMENT_HEALTH_THRESHOLD', HEALTH_THRESHOLD);
const monthsBetween = (a: Date, b: Date) => (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
const ACTIVE_WO: WorkOrderStatus[] = [WorkOrderStatus.OPEN, WorkOrderStatus.IN_PROGRESS];

/**
 * Phase 98: điểm sức khoẻ thiết bị trọng yếu (0-100) và phiếu công việc kỹ thuật.
 * Điểm = 100 − tuổi so với thời gian khấu hao − mức quá hạn bảo dưỡng − số lần hỏng 90 ngày (phiếu sửa chữa).
 * Dưới EQUIPMENT_HEALTH_THRESHOLD (mặc định 60) => tự mở phiếu KIỂM TRA PHÒNG NGỪA (mỗi thiết bị tối đa một phiếu đang mở),
 * báo màn hình kỹ thuật và webhook. Hoàn tất phiếu bảo dưỡng / kiểm tra cập nhật ngày bảo dưỡng gần nhất.
 */
@Injectable()
export class MaintenanceService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('EquipmentHealth');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    @Optional() private readonly realtime?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
    @Optional() private readonly voice?: VoiceAnnouncer,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = envNum('EQUIPMENT_HEALTH_INTERVAL_MS', 6 * 3_600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scan('system:equipment-health').catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Điểm sức khoẻ các thiết bị trọng yếu của cơ sở, thấp nhất lên đầu */
  async health(propertyId: string | undefined, now = new Date()) {
    const assets = await this.prisma.asset.findMany({
      where: { isCritical: true, status: { not: AssetStatus.DISPOSED }, ...(propertyId ? { propertyId } : {}) },
      select: { id: true, code: true, name: true, propertyId: true, equipmentType: true, acquiredOn: true, months: true, serviceIntervalDays: true, lastServicedAt: true, location: true },
    });
    if (!assets.length) return [];
    const since = new Date(now.getTime() - 90 * DAY);
    const faults = await this.prisma.workOrder.groupBy({ by: ['assetId'], where: { assetId: { in: assets.map((a) => a.id) }, kind: WorkOrderKind.CORRECTIVE, openedAt: { gte: since }, status: { not: WorkOrderStatus.CANCELLED } }, _count: { _all: true } });
    const open = await this.prisma.workOrder.findMany({ where: { assetId: { in: assets.map((a) => a.id) }, status: { in: ACTIVE_WO } }, select: { id: true, assetId: true, kind: true, title: true, status: true } });
    const threshold = healthThreshold();
    return assets
      .map((a) => {
        const served = a.lastServicedAt ?? a.acquiredOn;
        const f = faults.find((x) => x.assetId === a.id)?._count._all ?? 0;
        const h = healthScore({ ageMonths: monthsBetween(a.acquiredOn, now), lifeMonths: a.months, daysSinceService: Math.floor((now.getTime() - served.getTime()) / DAY), intervalDays: a.serviceIntervalDays, faults90: f });
        const nextService = new Date(served.getTime() + a.serviceIntervalDays * DAY);
        return {
          assetId: a.id, code: a.code, name: a.name, propertyId: a.propertyId, location: a.location,
          equipmentType: a.equipmentType, equipmentLabel: a.equipmentType ? EQUIPMENT_LABEL[a.equipmentType as EquipmentType] : null,
          score: h.score, parts: h.parts, faults90: f, lastServicedAt: a.lastServicedAt ? fromDbDate(a.lastServicedAt) : null,
          nextServiceDue: fromDbDate(nextService), serviceOverdue: nextService.getTime() < now.getTime(),
          belowThreshold: h.score < threshold, openWorkOrders: open.filter((o) => o.assetId === a.id),
        };
      })
      .sort((x, y) => x.score - y.score);
  }

  /** Quét toàn chuỗi (hoặc một cơ sở): thiết bị dưới ngưỡng chưa có phiếu kiểm tra phòng ngừa đang mở => mở phiếu */
  async scan(actor: string, propertyId?: string, now = new Date()) {
    const unlock = await this.redis.tryLock('equipment-health-scan', 120_000);
    if (!unlock) return { created: 0, busy: true };
    try {
      const rows = (await this.health(propertyId, now)).filter((r) => r.belowThreshold && !r.openWorkOrders.some((o) => o.kind === WorkOrderKind.PREVENTIVE_INSPECTION));
      const created: { id: string; code: string; score: number }[] = [];
      for (const r of rows) {
        try {
          const wo = await this.prisma.$transaction(async (tx) => {
            const w = await tx.workOrder.create({
              data: {
                propertyId: r.propertyId, assetId: r.assetId, kind: WorkOrderKind.PREVENTIVE_INSPECTION, healthScore: r.score, openedBy: actor,
                title: `Kiểm tra phòng ngừa ${r.code} ${r.name} (điểm ${r.score})`,
                description: `Điểm sức khoẻ ${r.score} dưới ngưỡng ${healthThreshold()}: tuổi −${r.parts.age}, bảo dưỡng −${r.parts.service}, hỏng 90 ngày −${r.parts.faults} (${r.faults90} lần).`,
              },
            });
            await this.audit.log(tx, { actor, propertyId: r.propertyId, action: 'maintenance.preventive_open', entity: 'work_order', entityId: w.id, after: { assetId: r.assetId, score: r.score, parts: r.parts } });
            return w;
          });
          created.push({ id: wo.id, code: r.code, score: r.score });
          await this.notify(r.propertyId, { workOrderId: wo.id, assetId: r.assetId, code: r.code, name: r.name, score: r.score, title: wo.title });
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue; // phiếu đã có (chạy song song)
          throw e;
        }
      }
      return { created: created.length, workOrders: created };
    } finally {
      await unlock();
    }
  }

  private async notify(propertyId: string, p: { workOrderId: string; assetId: string; code: string; name: string; score: number; title: string }) {
    try {
      this.realtime?.emit([`property:${propertyId}`], 'maintenance.preventive', { propertyId, ...p });
    } catch {
      /* realtime không bắt buộc */
    }
    const url = process.env.MAINTENANCE_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
    if (!url) return;
    try {
      await this.hooks?.enqueue('maintenance.preventive', url, { propertyId, ...p, severity: p.score < 40 ? 'HIGH' : 'MEDIUM' });
    } catch (e) {
      this.log.warn(`Không gửi được cảnh báo thiết bị: ${(e as Error).message}`);
    }
  }

  // ------------------------------------------------------------ phiếu công việc

  list(propertyId: string, status?: string) {
    const where: Prisma.WorkOrderWhereInput = { propertyId, ...(status === 'ACTIVE' ? { status: { in: ACTIVE_WO } } : status ? { status: status as WorkOrderStatus } : {}) };
    return this.prisma.workOrder.findMany({ where, include: { asset: { select: { code: true, name: true, location: true } } }, orderBy: [{ status: 'asc' }, { openedAt: 'desc' }], take: 500 });
  }

  async create(propertyId: string, dto: WorkOrderDto, u: AuthUser) {
    const now = new Date();
    let respondBy: Date | null = null;
    if (dto.assetId) {
      const a = await this.prisma.asset.findUnique({ where: { id: dto.assetId }, select: { propertyId: true, status: true, warrantyExpiresAt: true, warrantySlaHours: true } });
      if (!a || a.propertyId !== propertyId) throw new BadRequestException('Thiết bị không thuộc cơ sở này');
      if (a.status === AssetStatus.DISPOSED) throw new BadRequestException('Thiết bị đã thanh lý');
      // Phase 107: báo hỏng thiết bị còn bảo hành -> ghi hạn nhà cung cấp phải phản hồi
      if (dto.kind === WorkOrderKind.CORRECTIVE && warrantyActive(a.warrantyExpiresAt, now)) respondBy = warrantyRespondBy(now, a.warrantySlaHours);
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const w = await tx.workOrder.create({ data: { propertyId, assetId: dto.assetId ?? null, kind: dto.kind, title: dto.title.trim(), description: dto.description?.trim() || null, openedBy: u.username, openedAt: now, warrantyRespondBy: respondBy } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'maintenance.work_order_open', entity: 'work_order', entityId: w.id, after: w });
      return w;
    });
    // loa kỹ thuật (nếu bật đọc tự động): có phiếu báo hỏng mới
    void this.voice?.workOrder(created);
    return created;
  }

  private async load(propertyId: string, id: string) {
    const w = await this.prisma.workOrder.findFirst({ where: { id, propertyId } });
    if (!w) throw new NotFoundException('Không có phiếu công việc');
    return w;
  }

  async start(propertyId: string, id: string, u: AuthUser) {
    const w = await this.load(propertyId, id);
    if (w.status !== WorkOrderStatus.OPEN) throw new ConflictException('Phiếu không ở trạng thái mới mở');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.workOrder.update({ where: { id }, data: { status: WorkOrderStatus.IN_PROGRESS, startedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'maintenance.work_order_start', entity: 'work_order', entityId: id });
      return n;
    });
  }

  async complete(propertyId: string, id: string, resultNote: string, serviced: boolean | undefined, u: AuthUser) {
    const w = await this.load(propertyId, id);
    if (!ACTIVE_WO.includes(w.status)) throw new ConflictException('Phiếu đã đóng');
    const markServiced = !!w.assetId && (serviced ?? w.kind !== WorkOrderKind.CORRECTIVE);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.workOrder.update({ where: { id }, data: { status: WorkOrderStatus.DONE, doneAt: now, doneBy: u.username, startedAt: w.startedAt ?? now, resultNote: resultNote.trim() } });
      if (markServiced) await tx.asset.update({ where: { id: w.assetId! }, data: { lastServicedAt: new Date(fromDbDate(new Date(now.getTime() + 7 * 3_600_000)) + 'T00:00:00Z') } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'maintenance.work_order_done', entity: 'work_order', entityId: id, after: { kind: w.kind, serviced: markServiced, resultNote } });
      return n;
    });
  }

  async cancel(propertyId: string, id: string, resultNote: string, u: AuthUser) {
    const w = await this.load(propertyId, id);
    if (!ACTIVE_WO.includes(w.status)) throw new ConflictException('Phiếu đã đóng');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.workOrder.update({ where: { id }, data: { status: WorkOrderStatus.CANCELLED, doneAt: new Date(), doneBy: u.username, resultNote: resultNote.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'maintenance.work_order_cancel', entity: 'work_order', entityId: id, after: { kind: w.kind, resultNote } });
      return n;
    });
  }
}
