import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { MediaStatus, Prisma, Role, WorkOrderKind } from '@lc/db';
import {
  addDays,
  effectiveLimits,
  fmtDate,
  fromDbDate,
  HAZ_CATEGORY_LABEL,
  HAZ_STATUS_LABEL,
  hazStatus,
  toDbDate,
  WW_PARAM_LABEL,
  WW_PARAM_UNIT,
  wwExceedances,
  wwHasLabReadings,
  type HazCategory,
  type IsoDate,
  type WwColumn,
  type WwLimits,
  type WwStandard,
} from '@lc/shared';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import type { HazardousDto, HazTransferDto, PlantDto, WwLogDto } from './dto';

const D = Prisma.Decimal;
const dec = (v: number | null | undefined) => (v === null || v === undefined ? null : new D(String(v)));
const n = (v: Prisma.Decimal | null) => (v === null ? null : Number(v));
const envInt = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : d;
};
/** Số ngày lưu giữ CTNH tối đa (NĐ 08/2022: 1 năm) và số ngày báo trước */
export const hazMaxDays = () => envInt('HAZWASTE_MAX_STORE_DAYS', 365);
export const hazWarnDays = () => envInt('HAZWASTE_WARN_DAYS', 30);

type PlantRow = Prisma.WastewaterPlantGetPayload<object>;
const limitsOf = (p: PlantRow): WwLimits => ({ phMin: n(p.phMin), phMax: n(p.phMax), bod5: n(p.bod5Max), cod: n(p.codMax), tss: n(p.tssMax), nh4: n(p.nh4Max), totalN: n(p.totalNMax), totalP: n(p.totalPMax), coliform: n(p.coliformMax), oilGrease: n(p.oilGreaseMax) });

/**
 * Phase 137: nhật ký trạm xử lý nước thải (lưu lượng, pH, COD, TSS, hoá chất) và chứng từ chất thải nguy hại.
 * Vượt giới hạn: mở sự cố, mở phiếu công việc kỹ thuật, báo realtime và webhook ngay khi ghi.
 */
@Injectable()
export class EnvironmentService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Environment');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly media: MediaService,
    private readonly redis: RedisService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = envInt('ENV_CHECK_INTERVAL_MS', 3 * 3600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.runCheck('system').catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async businessDate(propertyId: string): Promise<IsoDate> {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    return fromDbDate(p.businessDate);
  }
  private assertManager(u: AuthUser, propertyId: string) {
    if (!can(u, [Role.MANAGER], propertyId) || !hasPerm(u, 'HK.ENV', propertyId)) throw new ForbiddenException('Chỉ quản lý có quyền môi trường khai báo trạm, huỷ chứng từ');
  }

  // ------------------------------------------------------------ tổng quan

  async overview(propertyId: string) {
    const bd = await this.businessDate(propertyId);
    const [plants, logs, open, manifests] = await Promise.all([
      this.prisma.wastewaterPlant.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { code: 'asc' }] }),
      this.prisma.wastewaterLog.findMany({ where: { propertyId, logDate: { gte: toDbDate(addDays(bd, -31)) } }, include: { plant: { select: { code: true, name: true } } }, orderBy: [{ logDate: 'desc' }, { createdAt: 'desc' }], take: 400 }),
      this.prisma.envExceedance.findMany({ where: { propertyId, status: 'OPEN' }, include: { plant: { select: { code: true, name: true } }, log: { select: { logDate: true } } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.hazardousWasteManifest.findMany({ where: { propertyId }, orderBy: [{ status: 'asc' }, { storedFrom: 'asc' }], take: 300 }),
    ]);
    const corrected = new Set(logs.filter((l) => l.correctsId).map((l) => l.correctsId!));
    const yesterday = addDays(bd, -1);
    return {
      businessDate: bd,
      maxStoreDays: hazMaxDays(),
      plants: plants.map((p) => {
        const today = logs.find((l) => l.plantId === p.id && fromDbDate(l.logDate) === bd && !corrected.has(l.id));
        const prev = logs.find((l) => l.plantId === p.id && fromDbDate(l.logDate) === yesterday);
        return { ...this.plantView(p), loggedToday: !!today, loggedYesterday: !!prev, openExceedances: open.filter((e) => e.plantId === p.id).length };
      }),
      logs: logs.map((l) => ({
        id: l.id, plantId: l.plantId, plant: l.plant, logDate: fromDbDate(l.logDate), dischargeM3: n(l.dischargeM3), influentPh: n(l.influentPh), effluentPh: n(l.effluentPh),
        bod5: n(l.bod5), cod: n(l.cod), tss: n(l.tss), nh4: n(l.nh4), totalN: n(l.totalN), totalP: n(l.totalP), coliform: n(l.coliform), oilGrease: n(l.oilGrease),
        labRef: l.labRef, chemicals: l.chemicals, exceeded: l.exceeded, note: l.note, correctsId: l.correctsId, correctionReason: l.correctionReason,
        superseded: corrected.has(l.id), recordedBy: l.recordedBy, createdAt: l.createdAt,
      })),
      exceedances: open.map((e) => ({ id: e.id, plant: e.plant, logDate: fromDbDate(e.log.logDate), parameter: e.parameter, label: WW_PARAM_LABEL[e.parameter as keyof typeof WW_PARAM_LABEL] ?? e.parameter, unit: WW_PARAM_UNIT[e.parameter as keyof typeof WW_PARAM_UNIT] ?? '', value: Number(e.value), limit: e.limitText, workOrderId: e.workOrderId, createdAt: e.createdAt })),
      manifests: manifests.map((m) => this.manifestView(m, bd)),
    };
  }

  private plantView(p: PlantRow) {
    return { id: p.id, code: p.code, name: p.name, kind: p.kind, standard: p.standard, column: p.column, designCapacityM3: n(p.designCapacityM3), permitRef: p.permitRef, isActive: p.isActive, limits: limitsOf(p) };
  }

  private manifestView(m: Prisma.HazardousWasteManifestGetPayload<object>, today: IsoDate) {
    const st = m.status === 'VOID' ? null : hazStatus({ storedFrom: fromDbDate(m.storedFrom), transferDate: m.transferDate ? fromDbDate(m.transferDate) : null, returnedCopyAt: m.returnedCopyAt ? fromDbDate(m.returnedCopyAt) : null }, today, hazMaxDays(), hazWarnDays());
    return {
      id: m.id, code: m.code, category: m.category, categoryLabel: HAZ_CATEGORY_LABEL[m.category as HazCategory] ?? m.category, wasteCode: m.wasteCode, description: m.description,
      quantityKg: Number(m.quantityKg), unitCount: m.unitCount, storedFrom: fromDbDate(m.storedFrom), storageLocation: m.storageLocation, status: m.status,
      transferDate: m.transferDate ? fromDbDate(m.transferDate) : null, collectorName: m.collectorName, collectorLicenseNo: m.collectorLicenseNo, manifestNo: m.manifestNo,
      returnedCopyAt: m.returnedCopyAt ? fromDbDate(m.returnedCopyAt) : null, hasScan: !!m.scanMediaId, voidReason: m.voidReason,
      state: st ? { ...st, label: HAZ_STATUS_LABEL[st.code] } : null, createdBy: m.createdBy,
    };
  }

  // ------------------------------------------------------------ trạm xử lý

  private limitColumns(dto: PlantDto) {
    const lim = effectiveLimits(dto.standard as WwStandard, (dto.column ?? 'B') as WwColumn, {
      phMin: dto.phMin ?? null, phMax: dto.phMax ?? null, bod5: dto.bod5Max ?? null, cod: dto.codMax ?? null, tss: dto.tssMax ?? null, nh4: dto.nh4Max ?? null,
      totalN: dto.totalNMax ?? null, totalP: dto.totalPMax ?? null, coliform: dto.coliformMax ?? null, oilGrease: dto.oilGreaseMax ?? null,
    });
    if (dto.standard === 'CUSTOM' && !Object.values(lim).some((v) => v !== null)) throw new BadRequestException('Trạm theo giấy phép môi trường phải khai ít nhất một giới hạn');
    if (dto.standard === 'CUSTOM' && !dto.permitRef?.trim()) throw new BadRequestException('Ghi số giấy phép môi trường cho giới hạn tự khai');
    if (lim.phMin !== null && lim.phMax !== null && lim.phMin > lim.phMax) throw new BadRequestException('pH tối thiểu lớn hơn pH tối đa');
    return {
      phMin: dec(lim.phMin), phMax: dec(lim.phMax), bod5Max: dec(lim.bod5), codMax: dec(lim.cod), tssMax: dec(lim.tss), nh4Max: dec(lim.nh4),
      totalNMax: dec(lim.totalN), totalPMax: dec(lim.totalP), coliformMax: dec(lim.coliform), oilGreaseMax: dec(lim.oilGrease),
    };
  }

  async createPlant(propertyId: string, dto: PlantDto, u: AuthUser) {
    this.assertManager(u, propertyId);
    await this.businessDate(propertyId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const p = await tx.wastewaterPlant.create({
          data: { propertyId, code: dto.code, name: dto.name.trim(), kind: dto.kind, standard: dto.standard, column: dto.standard === 'QCVN14_2025' ? (dto.column ?? 'B') : null, designCapacityM3: dec(dto.designCapacityM3), permitRef: dto.permitRef?.trim() || null, createdBy: u.username, ...this.limitColumns(dto) },
        });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'env.plant_create', entity: 'wastewater_plant', entityId: p.id, after: this.plantView(p) });
        return this.plantView(p);
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException(`Đã có trạm mã ${dto.code}`);
      throw e;
    }
  }

  async updatePlant(id: string, dto: PlantDto, u: AuthUser) {
    const cur = await this.prisma.wastewaterPlant.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không có trạm');
    this.assertManager(u, cur.propertyId);
    if (dto.code !== cur.code) throw new BadRequestException('Không đổi mã trạm');
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.wastewaterPlant.update({
        where: { id },
        data: { name: dto.name.trim(), kind: dto.kind, standard: dto.standard, column: dto.standard === 'QCVN14_2025' ? (dto.column ?? 'B') : null, designCapacityM3: dec(dto.designCapacityM3), permitRef: dto.permitRef?.trim() || null, isActive: dto.isActive ?? cur.isActive, updatedBy: u.username, ...this.limitColumns(dto) },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: cur.propertyId, action: 'env.plant_update', entity: 'wastewater_plant', entityId: id, before: this.plantView(cur), after: this.plantView(p) });
      return this.plantView(p);
    });
  }

  // ------------------------------------------------------------ nhật ký ngày

  async recordLog(plantId: string, dto: WwLogDto, u: AuthUser) {
    const plant = await this.prisma.wastewaterPlant.findUnique({ where: { id: plantId } });
    if (!plant) throw new NotFoundException('Không có trạm');
    if (!hasPerm(u, 'HK.ENV', plant.propertyId)) throw new ForbiddenException('Cần quyền môi trường (HK.ENV) ở cơ sở này');
    if (!plant.isActive) throw new ConflictException('Trạm đã ngừng');
    const bd = await this.businessDate(plant.propertyId);
    if (dto.logDate > bd) throw new BadRequestException(`Ngày nhật ký không sau ngày kinh doanh ${fmtDate(bd)}`);
    if (dto.logDate < addDays(bd, -62)) throw new BadRequestException('Ngày nhật ký quá cũ (hơn 2 tháng)');
    const reading = { dischargeM3: dto.dischargeM3, effluentPh: dto.effluentPh ?? null, bod5: dto.bod5 ?? null, cod: dto.cod ?? null, tss: dto.tss ?? null, nh4: dto.nh4 ?? null, totalN: dto.totalN ?? null, totalP: dto.totalP ?? null, coliform: dto.coliform ?? null, oilGrease: dto.oilGrease ?? null };
    if (wwHasLabReadings(reading) && !dto.labRef?.trim()) throw new BadRequestException({ statusCode: 400, code: 'LAB_REF_REQUIRED', message: 'Có số đo phòng thí nghiệm (BOD5, COD, TSS…) thì ghi số phiếu kết quả' });
    if (!!dto.correctsId !== !!dto.correctionReason) throw new BadRequestException('Bản sửa cần chọn bản gốc và ghi lý do (từ 10 ký tự)');
    const limits = limitsOf(plant);
    const exceeded = wwExceedances(reading, limits, n(plant.designCapacityM3));

    const out = await this.prisma.$transaction(async (tx) => {
      if (dto.correctsId) {
        const orig = await tx.wastewaterLog.findUnique({ where: { id: dto.correctsId }, include: { correctedBy: { select: { id: true } } } });
        if (!orig || orig.plantId !== plantId) throw new BadRequestException('Bản gốc không thuộc trạm này');
        if (orig.correctsId) throw new BadRequestException('Chỉ sửa bản gốc; bản sửa đã có thì ghi lại từ bản gốc không được');
        if (orig.correctedBy) throw new ConflictException('Bản gốc đã có bản sửa');
        if (fromDbDate(orig.logDate) !== dto.logDate) throw new BadRequestException('Bản sửa phải cùng ngày với bản gốc');
      }
      let log;
      try {
        log = await tx.wastewaterLog.create({
          data: {
            plantId, propertyId: plant.propertyId, logDate: toDbDate(dto.logDate), dischargeM3: new D(String(dto.dischargeM3)), influentPh: dec(dto.influentPh), effluentPh: dec(dto.effluentPh),
            bod5: dec(dto.bod5), cod: dec(dto.cod), tss: dec(dto.tss), nh4: dec(dto.nh4), totalN: dec(dto.totalN), totalP: dec(dto.totalP), coliform: dec(dto.coliform), oilGrease: dec(dto.oilGrease),
            labRef: dto.labRef?.trim() || null, chemicals: (dto.chemicals ?? []).map((c) => ({ name: c.name.trim(), qty: c.qty, unit: c.unit.trim() })), limits: limits as unknown as Prisma.InputJsonValue,
            exceeded: exceeded as unknown as Prisma.InputJsonValue, note: dto.note?.trim() || null, correctsId: dto.correctsId ?? null, correctionReason: dto.correctionReason?.trim() || null, recordedBy: u.username,
          },
        });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException(`Trạm ${plant.code} đã có nhật ký ngày ${fmtDate(dto.logDate)}; sai thì ghi bản sửa`);
        throw e;
      }
      let workOrderId: string | null = null;
      if (exceeded.length) {
        const text = exceeded.map((x) => `${WW_PARAM_LABEL[x.parameter]} ${x.value}${WW_PARAM_UNIT[x.parameter] ? ' ' + WW_PARAM_UNIT[x.parameter] : ''} (giới hạn ${x.limit})`).join('; ');
        const wo = await tx.workOrder.create({ data: { propertyId: plant.propertyId, kind: WorkOrderKind.CORRECTIVE, title: `Nước thải vượt chuẩn: trạm ${plant.code} ngày ${fmtDate(dto.logDate)}`.slice(0, 200), description: `${text}. Kiểm tra vận hành, liều hoá chất, lấy mẫu lại; ghi biện pháp khắc phục trên sổ môi trường.`, openedBy: u.username } });
        workOrderId = wo.id;
        for (const x of exceeded) await tx.envExceedance.create({ data: { propertyId: plant.propertyId, plantId, logId: log.id, parameter: x.parameter, value: new D(String(x.value)), limitText: x.limit, workOrderId: wo.id } });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: plant.propertyId, action: dto.correctsId ? 'env.log_correct' : 'env.log', entity: 'wastewater_log', entityId: log.id, after: { plant: plant.code, logDate: dto.logDate, dischargeM3: dto.dischargeM3, exceeded, correctsId: dto.correctsId ?? null, reason: dto.correctionReason ?? null, workOrderId } });
      return { id: log.id, exceeded, workOrderId };
    });
    if (out.exceeded.length) await this.alertExceedance(plant.propertyId, { plant: plant.code, plantName: plant.name, logDate: dto.logDate, exceeded: out.exceeded, workOrderId: out.workOrderId });
    return out;
  }

  private async alertExceedance(propertyId: string, p: { plant: string; plantName: string; logDate: IsoDate; exceeded: ReturnType<typeof wwExceedances>; workOrderId: string | null }) {
    const title = `Nước thải vượt chuẩn ở trạm ${p.plant} ngày ${fmtDate(p.logDate)}: ${p.exceeded.map((x) => WW_PARAM_LABEL[x.parameter]).join(', ')}`;
    const payload = { kind: 'env.exceedance', propertyId, ...p, severity: 'HIGH', title };
    try {
      this.rt?.emit([`property:${propertyId}`], 'env.exceedance', payload);
    } catch {
      /* realtime không bắt buộc */
    }
    const url = process.env.ENV_WEBHOOK_URL || process.env.MAINTENANCE_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
    if (url) await this.hooks?.enqueue('env.exceedance', url, payload).catch((e) => this.log.warn(`Không gửi được cảnh báo nước thải: ${(e as Error).message}`));
  }

  async resolveExceedance(id: string, correctiveAction: string, u: AuthUser) {
    const e = await this.prisma.envExceedance.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Không có sự cố');
    if (!hasPerm(u, 'HK.ENV', e.propertyId)) throw new ForbiddenException('Cần quyền môi trường (HK.ENV) ở cơ sở này');
    if (e.status !== 'OPEN') throw new ConflictException('Sự cố đã đóng');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.envExceedance.updateMany({ where: { id, status: 'OPEN' }, data: { status: 'RESOLVED', correctiveAction: correctiveAction.trim(), resolvedBy: u.username, resolvedAt: new Date() } });
      if (!r.count) throw new ConflictException('Sự cố đã đóng');
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'env.exceedance_resolve', entity: 'env_exceedance', entityId: id, after: { parameter: e.parameter, correctiveAction: correctiveAction.trim() } });
      return { id, status: 'RESOLVED' };
    });
  }

  /** Sổ nhật ký vận hành tháng (bản gốc đã thay bằng bản sửa nếu có) */
  async logsGrid(propertyId: string, month: string) {
    const [y, mo] = month.split('-').map(Number);
    const from = `${month}-01` as IsoDate;
    const to = (mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`) as IsoDate;
    const rows = await this.prisma.wastewaterLog.findMany({ where: { propertyId, logDate: { gte: toDbDate(from), lt: toDbDate(to) } }, include: { plant: { select: { code: true } }, correctedBy: { select: { id: true } } }, orderBy: [{ plant: { code: 'asc' } }, { logDate: 'asc' }] });
    const cur = rows.filter((r) => !r.correctedBy);
    const v = (x: Prisma.Decimal | null) => (x === null ? '' : Number(x));
    return {
      grid: [
        ['Trạm', 'Ngày', 'Lưu lượng (m³)', 'pH vào', 'pH ra', 'BOD5', 'COD', 'TSS', 'Amoni', 'Tổng N', 'Tổng P', 'Coliform', 'Dầu mỡ', 'Số phiếu kết quả', 'Hoá chất', 'Vượt chuẩn', 'Người ghi', 'Ghi chú'],
        ...cur.map((r) => [
          r.plant.code, fmtDate(fromDbDate(r.logDate)), v(r.dischargeM3), v(r.influentPh), v(r.effluentPh), v(r.bod5), v(r.cod), v(r.tss), v(r.nh4), v(r.totalN), v(r.totalP), v(r.coliform), v(r.oilGrease), r.labRef ?? '',
          ((r.chemicals as { name: string; qty: number; unit: string }[]) ?? []).map((c) => `${c.name} ${c.qty} ${c.unit}`).join('; '),
          ((r.exceeded as { parameter: keyof typeof WW_PARAM_LABEL }[]) ?? []).map((x) => WW_PARAM_LABEL[x.parameter]).join(', '),
          r.recordedBy, [r.note, r.correctionReason ? `Bản sửa: ${r.correctionReason}` : null].filter(Boolean).join(' · '),
        ]),
      ],
      last: addDays(to, -1),
    };
  }

  // ------------------------------------------------------------ chất thải nguy hại

  private async nextCode(tx: Prisma.TransactionClient, at: IsoDate) {
    const ym = at.slice(2, 4) + at.slice(5, 7);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ctnh:' + ym}))`;
    const c = await tx.hazardousWasteManifest.count({ where: { code: { startsWith: `CTNH${ym}-` } } });
    return `CTNH${ym}-${String(c + 1).padStart(4, '0')}`;
  }

  async createManifest(propertyId: string, dto: HazardousDto, u: AuthUser) {
    if (!hasPerm(u, 'HK.ENV', propertyId)) throw new ForbiddenException('Cần quyền môi trường (HK.ENV) ở cơ sở này');
    const bd = await this.businessDate(propertyId);
    if (dto.storedFrom > bd) throw new BadRequestException('Ngày bắt đầu lưu giữ không sau ngày kinh doanh');
    return this.prisma.$transaction(async (tx) => {
      const code = await this.nextCode(tx, bd);
      const m = await tx.hazardousWasteManifest.create({ data: { code, propertyId, category: dto.category, wasteCode: dto.wasteCode, description: dto.description.trim(), quantityKg: new D(String(dto.quantityKg)), unitCount: dto.unitCount ?? null, storedFrom: toDbDate(dto.storedFrom), storageLocation: dto.storageLocation?.trim() || null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'env.haz_create', entity: 'hazardous_waste_manifest', entityId: m.id, after: { code, category: dto.category, wasteCode: dto.wasteCode, quantityKg: dto.quantityKg, storedFrom: dto.storedFrom } });
      return this.manifestView(m, bd);
    });
  }

  private async loadManifest(id: string, u: AuthUser) {
    const m = await this.prisma.hazardousWasteManifest.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Không có chứng từ');
    if (!hasPerm(u, 'HK.ENV', m.propertyId)) throw new ForbiddenException('Cần quyền môi trường (HK.ENV) ở cơ sở này');
    return m;
  }

  async transfer(id: string, dto: HazTransferDto, u: AuthUser) {
    const m = await this.loadManifest(id, u);
    if (m.status !== 'STORED') throw new ConflictException('Chỉ chuyển giao lô đang lưu giữ');
    const bd = await this.businessDate(m.propertyId);
    if (dto.transferDate > bd) throw new BadRequestException('Ngày chuyển giao không sau ngày kinh doanh');
    if (dto.transferDate < fromDbDate(m.storedFrom)) throw new BadRequestException('Ngày chuyển giao trước ngày bắt đầu lưu giữ');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.hazardousWasteManifest.updateMany({ where: { id, status: 'STORED' }, data: { status: 'TRANSFERRED', transferDate: toDbDate(dto.transferDate), collectorName: dto.collectorName.trim(), collectorLicenseNo: dto.collectorLicenseNo.trim(), manifestNo: dto.manifestNo.trim(), transferredBy: u.username } });
      if (!r.count) throw new ConflictException('Lô đã được chuyển giao');
      await this.audit.log(tx, { actor: u.username, propertyId: m.propertyId, action: 'env.haz_transfer', entity: 'hazardous_waste_manifest', entityId: id, after: { code: m.code, ...dto } });
      return this.manifestView(await tx.hazardousWasteManifest.findUniqueOrThrow({ where: { id } }), bd);
    });
  }

  async returned(id: string, date: IsoDate, u: AuthUser) {
    const m = await this.loadManifest(id, u);
    if (m.status !== 'TRANSFERRED' || !m.transferDate) throw new ConflictException('Lô chưa chuyển giao');
    if (m.returnedCopyAt) throw new ConflictException('Đã ghi ngày nhận lại liên chứng từ');
    const bd = await this.businessDate(m.propertyId);
    if (date > bd || date < fromDbDate(m.transferDate)) throw new BadRequestException('Ngày nhận lại phải từ ngày chuyển giao đến ngày kinh doanh');
    return this.prisma.$transaction(async (tx) => {
      await tx.hazardousWasteManifest.update({ where: { id }, data: { returnedCopyAt: toDbDate(date) } });
      await this.audit.log(tx, { actor: u.username, propertyId: m.propertyId, action: 'env.haz_returned', entity: 'hazardous_waste_manifest', entityId: id, after: { code: m.code, returnedCopyAt: date } });
      return this.manifestView(await tx.hazardousWasteManifest.findUniqueOrThrow({ where: { id } }), bd);
    });
  }

  async voidManifest(id: string, reason: string, u: AuthUser) {
    const m = await this.loadManifest(id, u);
    this.assertManager(u, m.propertyId);
    if (m.status !== 'STORED') throw new ConflictException('Chỉ huỷ lô đang lưu giữ (ghi nhầm)');
    const bd = await this.businessDate(m.propertyId);
    return this.prisma.$transaction(async (tx) => {
      await tx.hazardousWasteManifest.update({ where: { id }, data: { status: 'VOID', voidReason: reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: m.propertyId, action: 'env.haz_void', entity: 'hazardous_waste_manifest', entityId: id, after: { code: m.code, reason: reason.trim() }, sensitive: true });
      return this.manifestView(await tx.hazardousWasteManifest.findUniqueOrThrow({ where: { id } }), bd);
    });
  }

  /** Bản scan chứng từ CTNH (một lần; sau đó không thay) */
  async attachScan(id: string, file: { buffer: Buffer; originalname?: string } | undefined, u: AuthUser) {
    const m = await this.loadManifest(id, u);
    if (m.scanMediaId) throw new ConflictException('Chứng từ đã có bản scan');
    if (m.status === 'VOID') throw new ConflictException('Chứng từ đã huỷ');
    const media = await this.media.store(m.propertyId, file, { category: 'ENVIRONMENT', title: `${m.code} chứng từ chất thải nguy hại`, status: MediaStatus.APPROVED }, u);
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.hazardousWasteManifest.updateMany({ where: { id, scanMediaId: null }, data: { scanMediaId: media.id, scanSha256: media.sha256 } });
      if (!r.count) throw new ConflictException('Chứng từ đã có bản scan');
      await this.audit.log(tx, { actor: u.username, propertyId: m.propertyId, action: 'env.haz_scan', entity: 'hazardous_waste_manifest', entityId: id, after: { code: m.code, mediaId: media.id, sha256: media.sha256 } });
    });
    return { id, hasScan: true };
  }

  async scanFile(id: string, u: AuthUser) {
    const m = await this.loadManifest(id, u);
    if (!m.scanMediaId) throw new NotFoundException('Chưa có bản scan');
    const f = await this.media.sealedFile(m.propertyId, m.scanMediaId);
    await this.audit.log(this.prisma, { actor: u.username, propertyId: m.propertyId, action: 'env.haz_scan_view', entity: 'hazardous_waste_manifest', entityId: id, after: { code: m.code, intact: f.sha256 === m.scanSha256 } });
    return f;
  }

  // ------------------------------------------------------------ quét định kỳ

  /** Trạm chưa ghi nhật ký hôm qua; CTNH sắp / quá 1 năm lưu giữ, quá 6 tháng chưa nhận lại chứng từ. Mỗi việc báo một lần. */
  async runCheck(actor: string, propertyId?: string) {
    const unlock = await this.redis.tryLock('environment-check', 120_000);
    if (!unlock) return { busy: true, alerts: 0 };
    try {
      const props = await this.prisma.property.findMany({ where: propertyId ? { id: propertyId } : { status: { not: 'CLOSED' } }, select: { id: true, businessDate: true } });
      let alerts = 0;
      for (const p of props) {
        const bd = fromDbDate(p.businessDate);
        const y = addDays(bd, -1);
        const plants = await this.prisma.wastewaterPlant.findMany({ where: { propertyId: p.id, isActive: true, createdAt: { lt: toDbDate(bd) } } });
        for (const pl of plants) {
          const has = await this.prisma.wastewaterLog.count({ where: { plantId: pl.id, logDate: toDbDate(y) } });
          if (has) continue;
          if (await this.once(actor, p.id, 'env.log_missing_alert', `${pl.id}:${y}`, { plant: pl.code, date: y })) {
            alerts++;
            await this.notify(p.id, 'env.log_missing', { plant: pl.code, date: y, severity: 'MEDIUM', title: `Trạm ${pl.code} chưa ghi nhật ký vận hành ngày ${fmtDate(y)}` });
          }
        }
        const ms = await this.prisma.hazardousWasteManifest.findMany({ where: { propertyId: p.id, OR: [{ status: 'STORED' }, { status: 'TRANSFERRED', returnedCopyAt: null }] } });
        for (const m of ms) {
          const st = hazStatus({ storedFrom: fromDbDate(m.storedFrom), transferDate: m.transferDate ? fromDbDate(m.transferDate) : null, returnedCopyAt: null }, bd, hazMaxDays(), hazWarnDays());
          if (st.code !== 'STORED_WARN' && st.code !== 'STORED_OVERDUE' && st.code !== 'COPY_OVERDUE') continue;
          if (await this.once(actor, p.id, 'env.haz_alert', `${m.id}:${st.code}`, { code: m.code, state: st.code })) {
            alerts++;
            await this.notify(p.id, 'env.hazwaste', { code: m.code, state: st.code, daysStored: st.daysStored, severity: st.code === 'STORED_WARN' ? 'MEDIUM' : 'HIGH', title: `${m.code} ${HAZ_CATEGORY_LABEL[m.category as HazCategory] ?? m.category}: ${HAZ_STATUS_LABEL[st.code]}` });
          }
        }
      }
      return { busy: false, alerts };
    } finally {
      await unlock();
    }
  }

  private async once(actor: string, propertyId: string, action: string, key: string, after: object) {
    const seen = await this.prisma.auditLog.count({ where: { action, entityId: key } });
    if (seen) return false;
    await this.audit.log(this.prisma, { actor, propertyId, action, entity: 'environment', entityId: key, after });
    return true;
  }

  private async notify(propertyId: string, event: string, payload: Record<string, unknown>) {
    try {
      this.rt?.emit([`property:${propertyId}`], event, { kind: event, propertyId, ...payload });
    } catch {
      /* realtime không bắt buộc */
    }
    const url = process.env.ENV_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
    if (url) await this.hooks?.enqueue(event, url, { kind: event, propertyId, ...payload }).catch((e) => this.log.warn(`Không gửi được cảnh báo môi trường: ${(e as Error).message}`));
  }
}
