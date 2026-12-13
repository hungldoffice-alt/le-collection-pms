import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, QcStatus } from '@lc/db';
import { addDays, classifyRun, DEFAULT_WATER_QC, evaluateWaterQc, fmtDate, fmtDateTime, fromDbDate, TARIFF_LABEL, toDbDate, type IsoDate, type TariffWindow } from '@lc/shared';
import { hasPerm } from '../auth/auth.types';
import { touConfig } from './tou';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { InventoryService } from '../inventory/inventory.service';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { WaterTraceService } from './water-trace';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import type { BatchDto, ContainerAccountDto, ContainerAccountPatchDto, ContainerMoveDto, WaterQcDto } from './dto';
import { containerBalance, defaultTargetBp, yieldBp } from './yield';

const D = Prisma.Decimal;
const envNum = (k: string, d: number) => { const v = Number(process.env[k]); return Number.isFinite(v) && process.env[k] !== '' && process.env[k] != null ? v : d; };
/** Ngưỡng kiểm tra nước (Phase 86). Mặc định theo QCVN 6-1:2010/BYT; chỉnh bằng WATER_QC_*. */
export const waterQcLimits = () => ({ phMin: envNum('WATER_QC_PH_MIN', DEFAULT_WATER_QC.phMin), phMax: envNum('WATER_QC_PH_MAX', DEFAULT_WATER_QC.phMax), tdsMaxPpm: envNum('WATER_QC_TDS_MAX', DEFAULT_WATER_QC.tdsMaxPpm) });
const PLANT_LABEL = { LAUNDRY: 'Xưởng giặt', WATER: 'Xưởng nước' } as const;

/**
 * Phase 69: xưởng giặt / nước đóng chai.
 * - Mỗi mẻ ghi thành phẩm và phế phẩm; hiệu suất dưới mục tiêu được đánh dấu và báo qua webhook production.yield.
 * - Có chọn kho thì nguyên liệu (dòng có mặt hàng) được xuất kho bằng phiếu xuất thường, cùng transaction.
 * - Sổ vỏ bình 20L: giao / nhận vỏ / mất vỏ theo từng nơi nhận; nhận về không vượt số đang nằm ở nơi nhận.
 *   Ký quỹ vỏ chỉ theo dõi trên sổ và báo cáo, không tự ghi sổ cái (kế toán hạch toán 3386 theo chứng từ thu).
 */
@Injectable()
export class ProductionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly inv: InventoryService,
    @Optional() private readonly hooks?: OutboundWebhookService,
    @Optional() private readonly trace?: WaterTraceService,
  ) {}

  private async businessDate(tx: Tx | PrismaService, propertyId: string): Promise<IsoDate> {
    const p = await tx.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    return fromDbDate(p.businessDate);
  }

  private static day(d: string | undefined, bd: IsoDate, what: string): IsoDate {
    const v = (d?.slice(0, 10) ?? bd) as IsoDate;
    if (v > bd) throw new BadRequestException(`${what} không sau ngày kinh doanh ${fmtDate(bd)}`);
    if (v < addDays(bd, -62)) throw new BadRequestException(`${what} quá cũ (hơn 2 tháng trước ngày kinh doanh)`);
    return v;
  }

  // ------------------------------------------------------------ mẻ sản xuất

  async batches(propertyId: string, q: { from?: string; to?: string; plant?: string }) {
    const rows = await this.prisma.productionBatch.findMany({
      where: {
        propertyId,
        plant: q.plant === 'LAUNDRY' || q.plant === 'WATER' ? q.plant : undefined,
        runDate: { gte: q.from ? toDbDate(q.from) : undefined, lte: q.to ? toDbDate(q.to) : undefined },
      },
      orderBy: [{ runDate: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    return rows.map((b) => ProductionService.batchView(b));
  }

  static batchView<T extends { runDate: Date; outputQty: { toString(): string }; scrapQty: { toString(): string }; qcPh?: { toString(): string } | null }>(b: T) {
    return { ...b, runDate: fromDbDate(b.runDate), outputQty: b.outputQty.toString(), scrapQty: b.scrapQty.toString(), qcPh: b.qcPh == null ? null : Number(b.qcPh.toString()) };
  }

  async createBatch(propertyId: string, dto: BatchDto, u: AuthUser) {
    const output = new D(dto.outputQty);
    const scrap = new D(dto.scrapQty ?? '0');
    if (output.add(scrap).lte(0)) throw new BadRequestException('Mẻ phải có thành phẩm hoặc phế phẩm');
    const inputs = (dto.inputs ?? []).map((i) => ({ itemId: i.itemId ?? null, name: i.name.trim(), qty: i.qty, unit: i.unit.trim(), ...(i.lotNo?.trim() ? { lotNo: i.lotNo.trim() } : {}) }));
    const stockLines = inputs.filter((i) => i.itemId);
    if (stockLines.length && !dto.warehouseId) throw new BadRequestException('Nguyên liệu lấy từ kho: chọn kho xuất');
    const y = yieldBp(output, scrap);
    const target = dto.targetYieldBp ?? defaultTargetBp(dto.plant);
    const below = y < target;
    // Phase 103: khung giá điện của lần chạy máy
    let tou: ReturnType<typeof classifyRun> | null = null;
    if (dto.startedAt || dto.endedAt) {
      if (!dto.startedAt || !dto.endedAt) throw new BadRequestException('Ghi cả giờ bắt đầu và giờ kết thúc mẻ');
      const st = new Date(dto.startedAt), en = new Date(dto.endedAt);
      if (en <= st) throw new BadRequestException('Giờ kết thúc phải sau giờ bắt đầu');
      if (en.getTime() - st.getTime() > 24 * 3_600_000) throw new BadRequestException('Một mẻ không quá 24 giờ');
      tou = classifyRun(st, en, touConfig());
    }
    const override = dto.peakOverrideReason?.trim() || null;
    if (override && tou?.window !== 'PEAK') throw new BadRequestException('Chỉ ghi lý do khẩn khi mẻ chạy vào giờ cao điểm');
    if (override && !hasPerm(u, 'IV.PRODUCTION.PEAK', propertyId)) throw new ForbiddenException('Chạy giờ cao điểm cần quản lý cho phép (quyền IV.PRODUCTION.PEAK)');

    const row = await this.prisma.$transaction(async (tx) => {
      const bd = await this.businessDate(tx, propertyId);
      const runDate = ProductionService.day(dto.runDate, bd, 'Ngày sản xuất');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'production:' + propertyId}))`;
      const prefix = `SX${dto.plant === 'WATER' ? 'N' : 'G'}${runDate.replace(/-/g, '').slice(2)}`;
      const n = await tx.productionBatch.count({ where: { batchNo: { startsWith: prefix } } });
      const batchNo = `${prefix}-${String(n + 1).padStart(3, '0')}`;
      let stockDocId: string | null = null;
      if (stockLines.length && dto.warehouseId) {
        const wh = await tx.warehouse.findUnique({ where: { id: dto.warehouseId }, select: { propertyId: true } });
        if (!wh || wh.propertyId !== propertyId) throw new BadRequestException('Kho không thuộc cơ sở này');
        stockDocId = await this.inv.postDocTx(tx, { type: 'ISSUE', warehouseId: dto.warehouseId, docDate: runDate, description: `Nguyên liệu mẻ ${batchNo} ${dto.product}`, expenseAccount: dto.expenseAccount ?? '632', lines: stockLines.map((l) => ({ itemId: l.itemId!, qty: l.qty })) }, u);
      }
      const b = await tx.productionBatch.create({
        data: { batchNo, propertyId, plant: dto.plant, product: dto.product.trim(), runDate: toDbDate(runDate), unit: dto.unit.trim(), inputs: inputs as unknown as Prisma.InputJsonValue, outputQty: output, scrapQty: scrap, yieldBp: y, targetYieldBp: target, belowTarget: below, stockDocId, plasticAvoidedPerUnit: dto.plant === 'WATER' ? (dto.plasticAvoidedPerUnit ?? null) : null, qcStatus: dto.plant === 'WATER' ? QcStatus.QC_PENDING : null, note: dto.note?.trim() || null, createdBy: u.username,
          ...(tou ? { startedAt: new Date(dto.startedAt!), endedAt: new Date(dto.endedAt!), tariffWindow: tou.window, peakMinutes: tou.minutes.PEAK, peakOverrideReason: override } : {}) },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'production.batch', entity: 'production_batch', entityId: b.id, after: { batchNo, plant: dto.plant, product: b.product, output: output.toString(), scrap: scrap.toString(), yieldBp: y, targetYieldBp: target, stockDocId, tariffWindow: tou?.window ?? null, peakMinutes: tou?.minutes.PEAK ?? null, peakOverrideReason: override } });
      return b;
    }, { timeout: 20_000 });

    if (below) {
      await this.hooks?.enqueue('production.yield', process.env.PRODUCTION_ALERT_WEBHOOK_URL, {
        text: `${PLANT_LABEL[dto.plant]}: mẻ ${row.batchNo} (${row.product}) đạt ${(y / 100).toFixed(2)}%, dưới mục tiêu ${(target / 100).toFixed(2)}%`,
        propertyId, batchNo: row.batchNo, yieldBp: y, targetYieldBp: target,
      }).catch(() => undefined);
    }
    if (tou?.window === 'PEAK' && !override) await this.alertPeak(row);
    return ProductionService.batchView(await this.prisma.productionBatch.findUniqueOrThrow({ where: { id: row.id } }));
  }

  /** Phase 103: mẻ chạy giờ cao điểm không có lý do khẩn: báo trưởng xưởng (webhook), ghi mốc đã báo */
  private async alertPeak(b: { id: string; batchNo: string; propertyId: string; plant: 'LAUNDRY' | 'WATER'; product: string; startedAt: Date | null; endedAt: Date | null; peakMinutes: number | null }) {
    const text = `${PLANT_LABEL[b.plant]}: mẻ ${b.batchNo} (${b.product}) chạy ${b.peakMinutes} phút giờ cao điểm giá điện (${fmtDateTime(b.startedAt)} - ${fmtDateTime(b.endedAt)}), không có lý do khẩn`;
    const url = process.env.PRODUCTION_ALERT_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
    if (url) await this.hooks?.enqueue('production.peak_tariff', url, { text, title: text, severity: 'MEDIUM', propertyId: b.propertyId, batchNo: b.batchNo, peakMinutes: b.peakMinutes }).catch(() => undefined);
    await this.prisma.productionBatch.update({ where: { id: b.id }, data: { peakAlertedAt: new Date() } });
  }

  /** Phase 103: điện theo khung giá (công tơ 3 giá) và giờ chạy mẻ theo khung giá trong khoảng ngày */
  async touReport(propertyId: string, fromIn?: string, toIn?: string) {
    const bd = await this.businessDate(this.prisma, propertyId);
    const to = (toIn?.slice(0, 10) ?? bd) as IsoDate;
    const from = (fromIn?.slice(0, 10) ?? addDays(to, -29)) as IsoDate;
    const [readings, batches] = await Promise.all([
      this.prisma.utilityReading.groupBy({ by: ['tariffWindow'], where: { propertyId, meter: 'ELECTRIC', tariffWindow: { not: null }, readingDate: { gte: toDbDate(from), lte: toDbDate(to) } }, _sum: { usage: true, amount: true } }),
      this.prisma.productionBatch.findMany({ where: { propertyId, runDate: { gte: toDbDate(from), lte: toDbDate(to) }, startedAt: { not: null } }, select: { id: true, batchNo: true, plant: true, product: true, startedAt: true, endedAt: true, tariffWindow: true, peakMinutes: true, peakOverrideReason: true, peakAlertedAt: true }, orderBy: { startedAt: 'desc' } }),
    ]);
    const windows: TariffWindow[] = ['OFF_PEAK', 'STANDARD', 'PEAK'];
    const kwh = windows.map((w) => {
      const r = readings.find((x) => x.tariffWindow === w);
      return { window: w, label: TARIFF_LABEL[w], usage: r?._sum.usage?.toString() ?? '0', amount: (r?._sum.amount ?? 0n).toString() };
    });
    const total = kwh.reduce((a, x) => a + Number(x.usage), 0);
    return {
      propertyId, from, to, config: touConfig(),
      electricity: kwh.map((x) => ({ ...x, pct: total ? Math.round((Number(x.usage) / total) * 1000) / 10 : null })),
      runs: windows.map((w) => ({ window: w, label: TARIFF_LABEL[w], count: batches.filter((b) => b.tariffWindow === w).length })),
      peakRuns: batches.filter((b) => b.tariffWindow === 'PEAK'),
    };
  }

  /**
   * Phase 86: kiểm chất lượng lô nước (pH, TDS, tiệt trùng UV / ozone). Đạt => được giao (bình đầy); không đạt => loại, không giao.
   * Mỗi lô chỉ kết luận một lần (lô loại muốn giao phải sản xuất lại).
   */
  async waterQc(propertyId: string, id: string, dto: WaterQcDto, u: AuthUser) {
    const ev = evaluateWaterQc({ ph: dto.ph, tdsPpm: dto.tdsPpm, sterilization: dto.sterilization, sterilizationOk: dto.sterilizationOk }, waterQcLimits());
    const passed = ev.passed && dto.decision !== 'REJECT';
    if (!passed && !ev.issues.length && !dto.note?.trim()) throw new BadRequestException('Loại lô: ghi rõ lý do');
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM production_batches WHERE id = ${id}::uuid FOR UPDATE`;
      const b = await tx.productionBatch.findFirst({ where: { id, propertyId } });
      if (!b) throw new NotFoundException('Không tìm thấy mẻ');
      if (b.plant !== 'WATER') throw new BadRequestException('Chỉ lô nước cần kiểm chất lượng');
      if (b.qcStatus !== QcStatus.QC_PENDING) throw new ConflictException(`Lô ${b.batchNo} đã kết luận ${b.qcStatus === QcStatus.QC_PASSED ? 'đạt' : 'không đạt'}`);
      // Phase 158: gắn nhật ký xử lý nước (RO / UV / ozone) của ngày chạy mẻ; lô đạt phải có nhật ký đạt
      await this.trace?.linkTreatmentTx(tx, b, passed);
      const r = await tx.productionBatch.update({
        where: { id },
        data: { qcStatus: passed ? QcStatus.QC_PASSED : QcStatus.QC_REJECTED, qcPh: new D(dto.ph), qcTdsPpm: dto.tdsPpm, qcSterilization: dto.sterilization, qcSterilizationOk: dto.sterilizationOk, qcIssues: ev.issues, qcNote: dto.note?.trim() || null, qcBy: u.username, qcAt: new Date() },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: passed ? 'production.qc_pass' : 'production.qc_reject', entity: 'production_batch', entityId: id, after: { batchNo: b.batchNo, ph: dto.ph, tdsPpm: dto.tdsPpm, sterilization: dto.sterilization, sterilizationOk: dto.sterilizationOk, issues: ev.issues, note: dto.note } });
      return r;
    });
    if (!passed) {
      await this.hooks?.enqueue('production.qc_reject', process.env.PRODUCTION_ALERT_WEBHOOK_URL, { text: `Xưởng nước: lô ${row.batchNo} KHÔNG ĐẠT (${[...ev.issues, dto.note?.trim()].filter(Boolean).join('; ')}), không được giao`, propertyId, batchNo: row.batchNo }).catch(() => undefined);
    }
    return ProductionService.batchView(row);
  }

  /** Tổng hợp hiệu suất theo xưởng và sản phẩm trong kỳ (hiệu suất gộp tính trên tổng số lượng, không lấy trung bình các mẻ) */
  async yieldReport(propertyId: string, from: string, to: string) {
    const rows = await this.prisma.productionBatch.findMany({ where: { propertyId, runDate: { gte: toDbDate(from), lte: toDbDate(to) } }, orderBy: { runDate: 'asc' } });
    const groups = new Map<string, { plant: string; product: string; unit: string; batches: number; output: Prisma.Decimal; scrap: Prisma.Decimal; below: number; targetYieldBp: number }>();
    for (const b of rows) {
      const k = `${b.plant}|${b.product}|${b.unit}`;
      const g = groups.get(k) ?? { plant: b.plant, product: b.product, unit: b.unit, batches: 0, output: new D(0), scrap: new D(0), below: 0, targetYieldBp: b.targetYieldBp };
      g.batches++;
      g.output = g.output.add(b.outputQty);
      g.scrap = g.scrap.add(b.scrapQty);
      if (b.belowTarget) g.below++;
      g.targetYieldBp = b.targetYieldBp;
      groups.set(k, g);
    }
    return {
      from, to,
      rows: [...groups.values()].map((g) => ({ ...g, output: g.output.toString(), scrap: g.scrap.toString(), yieldBp: yieldBp(g.output, g.scrap) })),
    };
  }

  // ------------------------------------------------------------ vỏ bình ký quỹ

  async containerAccounts(plantPropertyId: string) {
    const accs = await this.prisma.containerAccount.findMany({ where: { plantPropertyId }, include: { moves: { select: { kind: true, qty: true, depositAmount: true } } }, orderBy: { createdAt: 'asc' } });
    return accs.map(({ moves, ...a }) => ({ ...a, ...containerBalance(moves) }));
  }

  async createContainerAccount(plantPropertyId: string, dto: ContainerAccountDto, u: AuthUser) {
    const prop = dto.counterpartyPropertyId?.trim() || null;
    const cust = dto.customerName?.trim().replace(/\s+/g, ' ') || null;
    if (!!prop === !!cust) throw new BadRequestException('Chọn một nơi nhận: cơ sở trong chuỗi hoặc tên khách sỉ');
    if (prop) {
      const p = await this.prisma.property.findUnique({ where: { id: prop }, select: { id: true } });
      if (!p) throw new BadRequestException('Không có cơ sở nhận');
      if (prop === plantPropertyId) throw new BadRequestException('Nơi nhận phải khác cơ sở có xưởng');
    }
    const containerType = (dto.containerType?.trim() || '20L').toUpperCase();
    const counterpartyKey = prop ? `property:${prop}` : `customer:${cust!.toLowerCase()}`;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const a = await tx.containerAccount.create({ data: { plantPropertyId, containerType, counterpartyKey, counterpartyPropertyId: prop, customerName: cust, depositPerUnit: BigInt(dto.depositPerUnit), createdBy: u.username } });
        await this.audit.log(tx, { actor: u.username, propertyId: plantPropertyId, action: 'container.account.create', entity: 'container_account', entityId: a.id, after: { containerType, counterpartyKey, depositPerUnit: dto.depositPerUnit } });
        return a;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Nơi nhận này đã có sổ vỏ bình loại này');
      throw e;
    }
  }

  private async account(plantPropertyId: string, id: string, tx: Tx | PrismaService = this.prisma) {
    const a = await tx.containerAccount.findUnique({ where: { id } });
    if (!a || a.plantPropertyId !== plantPropertyId) throw new NotFoundException('Không có sổ vỏ bình ở cơ sở này');
    return a;
  }

  async patchContainerAccount(plantPropertyId: string, id: string, dto: ContainerAccountPatchDto, u: AuthUser) {
    const a = await this.account(plantPropertyId, id);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.containerAccount.update({ where: { id }, data: { depositPerUnit: dto.depositPerUnit !== undefined ? BigInt(dto.depositPerUnit) : undefined, isActive: dto.isActive } });
      await this.audit.log(tx, { actor: u.username, propertyId: plantPropertyId, action: 'container.account.update', entity: 'container_account', entityId: id, before: { depositPerUnit: a.depositPerUnit.toString(), isActive: a.isActive }, after: { depositPerUnit: r.depositPerUnit.toString(), isActive: r.isActive } });
      return r;
    });
  }

  async moves(plantPropertyId: string, id: string) {
    const a = await this.account(plantPropertyId, id);
    const rows = await this.prisma.containerMove.findMany({ where: { accountId: id }, orderBy: [{ moveDate: 'asc' }, { createdAt: 'asc' }] });
    let running = 0;
    return {
      account: a,
      moves: rows.map((m) => {
        running += m.kind === 'DELIVER' ? m.qty : -m.qty;
        return { ...m, moveDate: fromDbDate(m.moveDate), outstandingAfter: running };
      }),
      ...containerBalance(rows),
    };
  }

  /** Giao / nhận / mất vỏ. Khoá sổ của nơi nhận để hai người ghi cùng lúc không nhận vỏ vượt số đang giữ. */
  async addMove(plantPropertyId: string, id: string, dto: ContainerMoveDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM container_accounts WHERE id = ${id}::uuid FOR UPDATE`;
      const a = await this.account(plantPropertyId, id, tx);
      if (!a.isActive && dto.kind === 'DELIVER') throw new BadRequestException('Sổ vỏ bình đã ngừng, không giao thêm');
      const bd = await this.businessDate(tx, plantPropertyId);
      const moveDate = ProductionService.day(dto.moveDate, bd, 'Ngày giao nhận');
      const bal = containerBalance(await tx.containerMove.findMany({ where: { accountId: id }, select: { kind: true, qty: true, depositAmount: true } }));
      if (dto.kind !== 'DELIVER' && dto.qty > bal.outstanding) throw new BadRequestException(`Nơi nhận chỉ còn giữ ${bal.outstanding} vỏ, không ${dto.kind === 'RETURN' ? 'nhận về' : 'ghi mất'} ${dto.qty}`);
      if (dto.kind === 'LOSS' && !dto.note?.trim()) throw new BadRequestException('Ghi mất / vỡ vỏ cần ghi chú lý do');
      // Ký quỹ: giao thu theo đơn giá hiện hành; nhận vỏ hoàn theo bình quân ký quỹ đang giữ (đổi đơn giá giữa chừng không hoàn sai)
      // Mất vỏ: phần ký quỹ bình quân của số vỏ đó chuyển sang "giữ lại", không hoàn
      const depositAmount =
        dto.kind === 'DELIVER' ? a.depositPerUnit * BigInt(dto.qty)
        : bal.outstanding > 0 ? (bal.depositHeld * BigInt(dto.qty)) / BigInt(bal.outstanding)
        : 0n;
      // Phase 86: bình đầy chỉ giao từ lô nước đã đạt kiểm tra, không giao quá số lượng của lô
      let batchId: string | null = null;
      if (dto.kind === 'DELIVER') {
        if (!dto.batchId) throw new BadRequestException('Giao bình đầy: chọn lô nước đã đạt kiểm tra chất lượng');
        await tx.$executeRaw`SELECT 1 FROM production_batches WHERE id = ${dto.batchId}::uuid FOR UPDATE`;
        const b = await tx.productionBatch.findFirst({ where: { id: dto.batchId, propertyId: plantPropertyId, plant: 'WATER' } });
        if (!b) throw new BadRequestException('Không có lô nước này ở xưởng');
        if (b.recalledAt) throw new ConflictException({ code: 'BATCH_RECALLED', message: `Lô ${b.batchNo} đang bị thu hồi, không được giao` });
        if (b.qcStatus !== QcStatus.QC_PASSED) throw new ConflictException(`Lô ${b.batchNo} ${b.qcStatus === QcStatus.QC_REJECTED ? 'không đạt kiểm tra, không được giao' : 'đang chờ kiểm tra chất lượng (pH, TDS, tiệt trùng)'}`);
        const left = Math.floor(Number(b.outputQty.toString())) - b.dispatchedQty;
        if (dto.qty > left) throw new BadRequestException(`Lô ${b.batchNo} chỉ còn ${left} đơn vị chưa giao`);
        await tx.productionBatch.update({ where: { id: b.id }, data: { dispatchedQty: { increment: dto.qty } } });
        batchId = b.id;
      }
      const m = await tx.containerMove.create({ data: { accountId: id, moveDate: toDbDate(moveDate), kind: dto.kind, qty: dto.qty, depositAmount, ref: dto.ref?.trim() || null, note: dto.note?.trim() || null, batchId, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: plantPropertyId, action: `container.${dto.kind.toLowerCase()}`, entity: 'container_move', entityId: m.id, after: { accountId: id, qty: dto.qty, depositAmount: m.depositAmount.toString(), outstandingBefore: bal.outstanding } });
      return { ...m, moveDate: fromDbDate(m.moveDate) };
    });
  }

  /** Báo cáo ký quỹ vỏ bình: số vỏ đang ở từng nơi nhận, ký quỹ đang giữ (nợ phải hoàn) và ký quỹ giữ lại do mất vỏ */
  async containerReport(plantPropertyId: string) {
    const accs = await this.prisma.containerAccount.findMany({ where: { plantPropertyId }, include: { moves: { select: { kind: true, qty: true, depositAmount: true } } } });
    const rows = accs.map((a) => {
      return { id: a.id, containerType: a.containerType, counterparty: a.customerName ?? a.counterpartyPropertyId, isActive: a.isActive, ...containerBalance(a.moves) };
    });
    return {
      rows,
      totals: {
        outstanding: rows.reduce((s, r) => s + r.outstanding, 0),
        depositHeld: rows.reduce((s, r) => s + r.depositHeld, 0n),
        forfeited: rows.reduce((s, r) => s + r.forfeited, 0n),
      },
    };
  }
}
