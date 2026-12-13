import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Optional, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Prisma, QcStatus, Role } from '@lc/db';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumberString, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { createHash } from 'node:crypto';
import {
  fromDbDate, RECALL_CLASS_LABEL, RECALL_CLASSES, RECALL_LINE_STATUS_LABEL, RECALL_LINE_STATUSES, recallLineClosed, recallRecipients, toDbDate, TREATMENT_LIMITS_DEFAULT,
  TREATMENT_SHIFT_LABEL, TREATMENT_SHIFTS, treatmentIssues, type IsoDate, type RecallClass, type RecallLineStatus, type TreatmentLimits, type TreatmentShift,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const VIEW = [Role.STOREKEEPER, Role.HOUSEKEEPING, Role.MANAGER, Role.ACCOUNTANT];
const PLANT = [Role.STOREKEEPER, Role.MANAGER];
const n = (k: string, d: number) => { const v = Number(process.env[k]); return Number.isFinite(v) && v >= 0 ? v : d; };
export const treatmentLimits = (): TreatmentLimits => ({
  roPermeateTdsMax: n('WATER_RO_PERMEATE_TDS_MAX', TREATMENT_LIMITS_DEFAULT.roPermeateTdsMax),
  roRejectionMinPct: n('WATER_RO_REJECTION_MIN_PCT', TREATMENT_LIMITS_DEFAULT.roRejectionMinPct),
  ozoneMin: n('WATER_OZONE_MIN', TREATMENT_LIMITS_DEFAULT.ozoneMin),
  ozoneMax: n('WATER_OZONE_MAX', TREATMENT_LIMITS_DEFAULT.ozoneMax),
  uvLampHoursMax: n('WATER_UV_LAMP_HOURS_MAX', TREATMENT_LIMITS_DEFAULT.uvLampHoursMax),
});
/** Phase 158: bật mặc định; 'off' = không buộc nhật ký xử lý nước đạt trước khi kết luận lô đạt */
export const waterTraceGuardOn = () => (process.env.WATER_TRACE_GUARD ?? 'on').toLowerCase() !== 'off';

export class TreatmentLogDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) logDate!: string;
  @IsIn(TREATMENT_SHIFTS) shift!: TreatmentShift;
  @IsString() @MinLength(2) @MaxLength(80) operator!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(5000) roFeedTds!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(5000) roPermeateTds!: number;
  @IsOptional() @IsNumberString() roPressureBar?: string;
  @IsBoolean() uvOk!: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) uvLampHours?: number;
  @IsNumberString() ozonePpm!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class RecallDto {
  @IsIn(RECALL_CLASSES) recallClass!: RecallClass;
  @IsString() @MinLength(10) @MaxLength(1000) reason!: string;
}
export class RecallLineDto {
  @IsIn(RECALL_LINE_STATUSES) status!: RecallLineStatus;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) retrievedQty?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class RecallCloseDto {
  @IsString() @MinLength(5) @MaxLength(1000) note!: string;
}

type Batch = Prisma.ProductionBatchGetPayload<object>;
const vnDate = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);

/**
 * Phase 158: truy xuất hai chiều lô nước đóng chai và thu hồi một lần bấm.
 * - Ngược dòng: nhật ký xử lý nước của ngày chạy mẻ (RO / UV / ozone), lô vật tư đã xuất kho cho mẻ (phôi, nắp, nhãn), kết luận kiểm nghiệm.
 * - Xuôi dòng: mọi lần giao bình đầy theo lô (cơ sở trong chuỗi, khách sỉ) từ sổ vỏ bình.
 * - Tra ngược: một lô vật tư đã dùng cho những mẻ nào, mẻ đó đã giao cho ai.
 * - Thu hồi: khoá số còn lại của lô (không giao thêm, trigger CSDL), lập danh sách nơi nhận kèm mã băm, báo cơ sở nhận.
 */
@Injectable()
export class WaterTraceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  private async plantBatch(pid: string, id: string, tx: Tx | PrismaService = this.prisma) {
    const b = await tx.productionBatch.findFirst({ where: { id, propertyId: pid } });
    if (!b) throw new NotFoundException('Không có mẻ ở xưởng này');
    if (b.plant !== 'WATER') throw new BadRequestException('Chỉ truy xuất lô nước đóng chai');
    return b;
  }

  // ------------------------------------------------------------ nhật ký xử lý nước
  async logs(pid: string, from?: string, to?: string) {
    const rows = await this.prisma.waterTreatmentLog.findMany({ where: { propertyId: pid, logDate: { gte: from ? toDbDate(from) : undefined, lte: to ? toDbDate(to) : undefined } }, orderBy: [{ logDate: 'desc' }, { createdAt: 'desc' }], take: 300 });
    return { limits: treatmentLimits(), rows: rows.map((r) => this.logView(r)) };
  }
  private logView(r: Prisma.WaterTreatmentLogGetPayload<object>) {
    return { ...r, logDate: fromDbDate(r.logDate), shiftLabel: TREATMENT_SHIFT_LABEL[r.shift as TreatmentShift] ?? r.shift, ozonePpm: Number(r.ozonePpm.toString()), roPressureBar: r.roPressureBar === null ? null : Number(r.roPressureBar.toString()) };
  }
  async addLog(pid: string, dto: TreatmentLogDto, u: AuthUser) {
    const today = vnDate(new Date());
    if (dto.logDate > today) throw new BadRequestException('Ngày nhật ký không được sau hôm nay');
    const ozone = Number(dto.ozonePpm);
    if (!Number.isFinite(ozone) || ozone < 0 || ozone > 10) throw new BadRequestException('Ozone dư 0–10 mg/L');
    const issues = treatmentIssues({ roFeedTds: dto.roFeedTds, roPermeateTds: dto.roPermeateTds, uvOk: dto.uvOk, uvLampHours: dto.uvLampHours ?? null, ozonePpm: ozone }, treatmentLimits());
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.waterTreatmentLog.create({
        data: { propertyId: pid, logDate: toDbDate(dto.logDate), shift: dto.shift, operator: dto.operator.trim(), roFeedTds: dto.roFeedTds, roPermeateTds: dto.roPermeateTds, roPressureBar: dto.roPressureBar ? new Prisma.Decimal(dto.roPressureBar) : null, uvOk: dto.uvOk, uvLampHours: dto.uvLampHours ?? null, ozonePpm: new Prisma.Decimal(dto.ozonePpm), issues, ok: !issues.length, note: dto.note?.trim() || null, createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'water.treatment_log', entity: 'water_treatment_log', entityId: r.id, after: { logDate: dto.logDate, shift: dto.shift, issues } });
      return this.logView(r);
    });
  }

  /** Gắn nhật ký xử lý nước của ngày chạy mẻ vào lô (gọi khi kết luận kiểm nghiệm); bật kiểm soát thì phải có ít nhất một nhật ký đạt */
  async linkTreatmentTx(tx: Tx, b: Batch, passed: boolean) {
    const logs = await tx.waterTreatmentLog.findMany({ where: { propertyId: b.propertyId, logDate: b.runDate }, select: { id: true, ok: true } });
    if (passed && waterTraceGuardOn()) {
      if (!logs.length) throw new ConflictException({ statusCode: 409, code: 'WATER_NO_TREATMENT_LOG', message: `Ngày chạy mẻ ${fromDbDate(b.runDate)} chưa có nhật ký xử lý nước (RO, UV, ozone): ghi nhật ký ca trước khi kết luận lô đạt` });
      if (!logs.some((l) => l.ok)) throw new ConflictException({ statusCode: 409, code: 'WATER_TREATMENT_FAILED', message: 'Nhật ký xử lý nước ngày chạy mẻ đều có chỉ số không đạt: không kết luận lô đạt' });
    }
    await tx.productionBatch.update({ where: { id: b.id }, data: { treatmentLogIds: logs.map((l) => l.id) } });
    return logs.length;
  }

  // ------------------------------------------------------------ truy xuất
  async trace(pid: string, id: string) {
    const b = await this.plantBatch(pid, id);
    const [logs, lots, moves, recall] = await Promise.all([
      b.treatmentLogIds.length
        ? this.prisma.waterTreatmentLog.findMany({ where: { id: { in: b.treatmentLogIds } }, orderBy: { createdAt: 'asc' } })
        : this.prisma.waterTreatmentLog.findMany({ where: { propertyId: pid, logDate: b.runDate }, orderBy: { createdAt: 'asc' } }),
      b.stockDocId
        ? this.prisma.$queryRaw<{ lotId: string; lotNo: string | null; expiryDate: Date | null; itemCode: string; itemName: string; qty: Prisma.Decimal }[]>`
            SELECT l.id AS "lotId", l.lot_no AS "lotNo", l.expiry_date AS "expiryDate", i.code AS "itemCode", i.name AS "itemName", -m.qty AS qty
              FROM stock_lot_moves m JOIN stock_lots l ON l.id = m.lot_id JOIN stock_items i ON i.id = l.item_id
             WHERE m.doc_id = ${b.stockDocId}::uuid AND m.qty < 0 ORDER BY i.code, l.lot_no`
        : Promise.resolve([]),
      this.deliveries(b.id),
      this.prisma.batchRecall.findUnique({ where: { batchId: b.id }, include: { lines: { orderBy: { deliveredQty: 'desc' } } } }),
    ]);
    const inputs = (Array.isArray(b.inputs) ? b.inputs : []) as { itemId?: string | null; name: string; qty: string; unit: string; lotNo?: string | null }[];
    const output = Math.floor(Number(b.outputQty.toString()));
    return {
      batch: { id: b.id, batchNo: b.batchNo, product: b.product, runDate: fromDbDate(b.runDate), unit: b.unit, outputQty: output, dispatchedQty: b.dispatchedQty, remainingQty: Math.max(0, output - b.dispatchedQty), recalledAt: b.recalledAt },
      upstream: {
        treatment: logs.map((l) => this.logView(l)),
        materialLots: lots.map((l) => ({ ...l, expiryDate: l.expiryDate ? fromDbDate(l.expiryDate) : null, qty: l.qty.toString() })),
        inputs,
        qc: { status: b.qcStatus, ph: b.qcPh === null ? null : Number(b.qcPh.toString()), tdsPpm: b.qcTdsPpm, sterilization: b.qcSterilization, sterilizationOk: b.qcSterilizationOk, issues: b.qcIssues, by: b.qcBy, at: b.qcAt, note: b.qcNote },
      },
      downstream: { deliveries: moves, recipients: recallRecipients(moves) },
      recall: recall ? this.recallView(recall) : null,
    };
  }

  private async deliveries(batchId: string) {
    const rows = await this.prisma.$queryRaw<{ id: string; accountId: string; counterpartyPropertyId: string | null; customerName: string | null; propertyName: string | null; moveDate: Date; qty: number; ref: string | null }[]>`
      SELECT m.id, m.account_id AS "accountId", a.counterparty_property_id AS "counterpartyPropertyId", a.customer_name AS "customerName", p.name AS "propertyName", m.move_date AS "moveDate", m.qty, m.ref
        FROM container_moves m JOIN container_accounts a ON a.id = m.account_id LEFT JOIN properties p ON p.id = a.counterparty_property_id
       WHERE m.batch_id = ${batchId}::uuid AND m.kind = 'DELIVER' ORDER BY m.move_date, m.created_at`;
    return rows.map((r) => ({ id: r.id, accountId: r.accountId, label: r.propertyName ?? r.customerName ?? 'Không rõ', counterpartyPropertyId: r.counterpartyPropertyId, customerName: r.customerName, moveDate: fromDbDate(r.moveDate), qty: r.qty, ref: r.ref }));
  }

  /** Tra ngược: lô vật tư (số lô hoặc mã lô kho) đã vào những mẻ nước nào, mẻ đó giao cho ai */
  async byMaterialLot(pid: string, lotNo: string) {
    const key = lotNo.trim();
    if (key.length < 2) throw new BadRequestException('Nhập số lô vật tư');
    const batches = await this.prisma.$queryRaw<{ id: string; batchNo: string; runDate: Date; product: string; recalledAt: Date | null; qcStatus: string | null; lotNo: string | null; itemName: string }[]>`
      SELECT DISTINCT b.id, b.batch_no AS "batchNo", b.run_date AS "runDate", b.product, b.recalled_at AS "recalledAt", b.qc_status::text AS "qcStatus", l.lot_no AS "lotNo", i.name AS "itemName"
        FROM production_batches b JOIN stock_lot_moves m ON m.doc_id = b.stock_doc_id JOIN stock_lots l ON l.id = m.lot_id JOIN stock_items i ON i.id = l.item_id
       WHERE b.property_id = ${pid} AND b.plant = 'WATER' AND (l.lot_no = ${key} OR l.id::text = ${key})
      UNION
      SELECT DISTINCT b.id, b.batch_no, b.run_date, b.product, b.recalled_at, b.qc_status::text, x->>'lotNo', x->>'name'
        FROM production_batches b, jsonb_array_elements(b.inputs) x
       WHERE b.property_id = ${pid} AND b.plant = 'WATER' AND x->>'lotNo' = ${key}
       ORDER BY 3 DESC`;
    const out = [];
    for (const b of batches) {
      const moves = await this.deliveries(b.id);
      out.push({ ...b, runDate: fromDbDate(b.runDate), recipients: recallRecipients(moves) });
    }
    return { lotNo: key, batches: out };
  }

  // ------------------------------------------------------------ thu hồi
  private recallView(r: Prisma.BatchRecallGetPayload<{ include: { lines: true } }>) {
    return {
      ...r,
      classLabel: RECALL_CLASS_LABEL[r.recallClass as RecallClass] ?? r.recallClass,
      lines: r.lines.map((l) => ({ ...l, firstDeliveredOn: fromDbDate(l.firstDeliveredOn), lastDeliveredOn: fromDbDate(l.lastDeliveredOn), statusLabel: RECALL_LINE_STATUS_LABEL[l.status as RecallLineStatus] ?? l.status })),
      open: r.lines.filter((l) => !recallLineClosed(l.status)).length,
    };
  }

  async recalls(pid: string) {
    const rows = await this.prisma.batchRecall.findMany({ where: { OR: [{ propertyId: pid }, { lines: { some: { counterpartyPropertyId: pid } } }] }, include: { lines: { orderBy: { deliveredQty: 'desc' } }, batch: { select: { batchNo: true, product: true, runDate: true } } }, orderBy: { initiatedAt: 'desc' }, take: 100 });
    return rows.map((r) => ({ ...this.recallView(r), batch: { ...r.batch, runDate: fromDbDate(r.batch.runDate) }, isPlant: r.propertyId === pid }));
  }

  /** Thu hồi một lần bấm: khoá số còn lại, lập danh sách nơi nhận (mã băm), báo các cơ sở nhận và webhook */
  async recall(pid: string, id: string, dto: RecallDto, u: AuthUser) {
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM production_batches WHERE id = ${id}::uuid FOR UPDATE`;
      const b = await this.plantBatch(pid, id, tx);
      if (b.recalledAt) throw new ConflictException({ statusCode: 409, code: 'BATCH_RECALLED', message: `Lô ${b.batchNo} đã thu hồi` });
      const moves = await this.deliveries(b.id);
      const recipients = recallRecipients(moves);
      const output = Math.floor(Number(b.outputQty.toString()));
      const quarantined = Math.max(0, output - b.dispatchedQty);
      const now = new Date();
      const ym = vnDate(now).slice(2, 7).replace('-', '');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'recall:' + ym}))`;
      const nth = await tx.batchRecall.count({ where: { recallNo: { startsWith: `TH${ym}-` } } });
      const recallNo = `TH${ym}-${String(nth + 1).padStart(3, '0')}`;
      const manifest = { recallNo, batchNo: b.batchNo, product: b.product, runDate: fromDbDate(b.runDate), recallClass: dto.recallClass, reason: dto.reason.trim(), quarantinedQty: quarantined, dispatchedQty: b.dispatchedQty, recipients: recipients.map((x) => ({ label: x.label, propertyId: x.counterpartyPropertyId, customer: x.customerName, qty: x.deliveredQty, first: x.firstDeliveredOn, last: x.lastDeliveredOn })), initiatedBy: u.username, initiatedAt: now.toISOString() };
      const manifestSha256 = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
      await tx.productionBatch.update({ where: { id: b.id }, data: { recalledAt: now } });
      const rec = await tx.batchRecall.create({
        data: {
          recallNo, batchId: b.id, propertyId: pid, recallClass: dto.recallClass, reason: dto.reason.trim(), quarantinedQty: quarantined, dispatchedQty: b.dispatchedQty, manifest: manifest as unknown as Prisma.InputJsonValue, manifestSha256, initiatedBy: u.username, initiatedAt: now,
          lines: { create: recipients.map((x) => ({ accountId: x.accountId, label: x.label, counterpartyPropertyId: x.counterpartyPropertyId, customerName: x.customerName, deliveredQty: x.deliveredQty, firstDeliveredOn: toDbDate(x.firstDeliveredOn as IsoDate), lastDeliveredOn: toDbDate(x.lastDeliveredOn as IsoDate) })) },
        },
        include: { lines: true },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'water.recall', entity: 'batch_recall', entityId: rec.id, after: { recallNo, batchNo: b.batchNo, recallClass: dto.recallClass, reason: dto.reason.trim(), quarantined, recipients: recipients.length, manifestSha256 }, sensitive: true });
      return { rec, batchNo: b.batchNo };
    });
    const text = `THU HỒI lô nước ${r.batchNo} (${r.rec.recallNo}, ${RECALL_CLASS_LABEL[dto.recallClass]}): ${dto.reason.trim()}. Ngừng dùng, để riêng và báo xưởng số còn lại.`;
    const rooms = [...new Set([pid, ...r.rec.lines.map((l) => l.counterpartyPropertyId).filter((x): x is string => !!x)])].map((p) => `property:${p}`);
    this.rt?.emit(rooms, 'water.recall', { kind: 'water.recall', severity: 'HIGH', title: text, recallNo: r.rec.recallNo, batchNo: r.batchNo });
    await this.hooks?.enqueue('water.recall', process.env.PRODUCTION_ALERT_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL, { text, title: text, severity: 'HIGH', recallNo: r.rec.recallNo, batchNo: r.batchNo, recipients: r.rec.lines.length }).catch(() => undefined);
    return this.recallView(r.rec);
  }

  /** Ghi kết quả thu hồi từng nơi nhận: xưởng (người có quyền thu hồi) hoặc chính cơ sở nhận (quản lý cơ sở đó) */
  async updateLine(lineId: string, dto: RecallLineDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM batch_recall_lines WHERE id = ${lineId}::uuid FOR UPDATE`;
      const l = await tx.batchRecallLine.findUnique({ where: { id: lineId }, include: { recall: true } });
      if (!l) throw new NotFoundException('Không có dòng thu hồi');
      const plantOk = can(u, PLANT, l.recall.propertyId) && hasPerm(u, 'IV.RECALL', l.recall.propertyId);
      const recipientOk = !!l.counterpartyPropertyId && can(u, [Role.MANAGER], l.counterpartyPropertyId);
      if (!plantOk && !recipientOk) throw new ForbiddenException('Chỉ xưởng (quyền IV.RECALL) hoặc quản lý cơ sở nhận ghi kết quả thu hồi');
      if (l.recall.status === 'CLOSED') throw new ConflictException({ statusCode: 409, code: 'RECALL_LOCKED', message: 'Đợt thu hồi đã đóng' });
      const retrieved = dto.retrievedQty ?? l.retrievedQty;
      if (retrieved < l.retrievedQty) throw new BadRequestException('Số đã thu về không giảm');
      if (retrieved > l.deliveredQty) throw new BadRequestException(`Nơi nhận chỉ nhận ${l.deliveredQty}`);
      if (dto.status === 'RETRIEVED' && retrieved <= 0) throw new BadRequestException('Đã thu về: ghi số lượng thu về');
      if ((dto.status === 'CONSUMED' || dto.status === 'DESTROYED') && !dto.note?.trim()) throw new BadRequestException('Ghi chú cách xác nhận (đã dùng hết / huỷ tại chỗ có biên bản)');
      const r = await tx.batchRecallLine.update({ where: { id: lineId }, data: { status: dto.status, retrievedQty: retrieved, note: dto.note?.trim() || l.note, updatedBy: u.username, updatedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: l.counterpartyPropertyId ?? l.recall.propertyId, action: 'water.recall_line', entity: 'batch_recall_line', entityId: lineId, before: { status: l.status, retrievedQty: l.retrievedQty }, after: { recallNo: l.recall.recallNo, status: dto.status, retrievedQty: retrieved, note: dto.note } });
      return r;
    });
  }

  async close(pid: string, recallId: string, dto: RecallCloseDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.batchRecall.findFirst({ where: { id: recallId, propertyId: pid }, include: { lines: true } });
      if (!r) throw new NotFoundException('Không có đợt thu hồi ở xưởng này');
      if (r.status === 'CLOSED') throw new ConflictException({ statusCode: 409, code: 'RECALL_LOCKED', message: 'Đợt thu hồi đã đóng' });
      const open = r.lines.filter((l) => !recallLineClosed(l.status));
      if (open.length) throw new ConflictException({ statusCode: 409, code: 'RECALL_OPEN_LINES', message: `Còn ${open.length} nơi nhận chưa có kết quả thu hồi: ${open.map((l) => l.label).join(', ')}` });
      await tx.batchRecall.update({ where: { id: recallId }, data: { status: 'CLOSED', closedBy: u.username, closedAt: new Date(), closeNote: dto.note.trim() } });
      const retrieved = r.lines.reduce((a, l) => a + l.retrievedQty, 0);
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'water.recall_close', entity: 'batch_recall', entityId: recallId, after: { recallNo: r.recallNo, retrieved, delivered: r.dispatchedQty, quarantined: r.quarantinedQty, note: dto.note.trim() }, sensitive: true });
      return { ok: true, retrieved };
    });
  }
}

@Controller()
export class WaterTraceController {
  constructor(private readonly svc: WaterTraceService) {}

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/water/treatment-logs')
  logs(@Param('propertyId') pid: string, @Query('from') from?: string, @Query('to') to?: string) {
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    if ((from && !iso.test(from)) || (to && !iso.test(to))) throw new BadRequestException('Ngày không hợp lệ');
    return this.svc.logs(pid, from, to);
  }

  @Allow(PLANT, 'param:propertyId')
  @Perm('IV.WATER.TRACE')
  @Post('properties/:propertyId/water/treatment-logs')
  addLog(@Param('propertyId') pid: string, @Body() dto: TreatmentLogDto, @CurrentUser() u: AuthUser) {
    return this.svc.addLog(pid, dto, u);
  }

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/water/batches/:id/trace')
  trace(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.trace(pid, id);
  }

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/water/material-lot')
  byLot(@Param('propertyId') pid: string, @Query('lotNo') lotNo = '') {
    return this.svc.byMaterialLot(pid, lotNo);
  }

  @Allow([...VIEW, Role.FRONT_OFFICE, Role.FNB], 'param:propertyId')
  @Get('properties/:propertyId/water/recalls')
  recalls(@Param('propertyId') pid: string) {
    return this.svc.recalls(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('IV.RECALL')
  @Sensitive()
  @Post('properties/:propertyId/water/batches/:id/recall')
  recall(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RecallDto, @CurrentUser() u: AuthUser) {
    return this.svc.recall(pid, id, dto, u);
  }

  @Allow([...PLANT, Role.MANAGER], 'any')
  @HttpCode(200)
  @Post('water/recall-lines/:id')
  line(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RecallLineDto, @CurrentUser() u: AuthUser) {
    return this.svc.updateLine(id, dto, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('IV.RECALL')
  @HttpCode(200)
  @Post('properties/:propertyId/water/recalls/:id/close')
  close(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RecallCloseDto, @CurrentUser() u: AuthUser) {
    return this.svc.close(pid, id, dto, u);
  }
}
