import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CapexBudgetType, CapexGate, CapexMilestoneStatus, CapexRoomImpact, CapexStatus, HousekeepingStatus, MediaCategory, MediaStatus, Prisma, PurchaseInvoiceStatus } from '@lc/db';
import { addMonthsIso, CAPEX_GATE_LABEL, capexAccountOk, fromDbDate, gateBlocker, needsQuietRoom, RETENTION_BP_MAX, RETENTION_BP_MIN, retentionAmount, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { MediaService } from '../media/media.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import type { CapexCertifyDto, CapexMilestoneDto, CapexProjectDto, CapexProjectUpdateDto, CapexRoomsDto, CapexStatusDto } from './dto';

const OOS_PREFIX = 'Cải tạo ';
const ACTIVE_STATUSES: CapexStatus[] = [CapexStatus.PLANNED, CapexStatus.ACTIVE];
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
/** Phase 163: mức giữ lại mặc định cho dự án mới (điểm cơ bản; 500 = 5%). 0 = không giữ lại */
export const capexRetentionBp = () => {
  const v = Number(process.env.CAPEX_RETENTION_BP ?? 500);
  return Number.isInteger(v) && (v === 0 || (v >= RETENTION_BP_MIN && v <= RETENTION_BP_MAX)) ? v : 500;
};
/** Phase 161: 'off' = hoá đơn nhà thầu được ghi cả vào tài khoản chi phí vận hành */
const capexGlGuardOn = () => (process.env.CAPEX_GL_GUARD ?? 'on').toLowerCase() !== 'off';

/**
 * Phase 85: dự án cải tạo / đầu tư. Ngân sách chia theo mốc; hoá đơn nhà thầu gắn với mốc bị giữ (không trả được) đến khi có biên bản
 * nghiệm thu đã ký (CERTIFIED). Phòng thi công (WORK_ZONE) tạm ngừng khi bắt đầu thi công; phòng sát công trình (NOISE_BUFFER) không xếp
 * khách VIP / cần yên tĩnh (xem room-guard.ts).
 */
@Injectable()
export class CapexService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly media: MediaService) {}

  private view(p: Prisma.CapexProjectGetPayload<{ include: { milestones: true; rooms: true } }>, roomNo: Map<string, string>) {
    const planned = p.milestones.reduce((a, m) => a + m.amount, 0n);
    const certified = p.milestones.filter((m) => m.status === CapexMilestoneStatus.CERTIFIED).reduce((a, m) => a + m.amount, 0n);
    return {
      ...p,
      startDate: fromDbDate(p.startDate),
      endDate: fromDbDate(p.endDate),
      finalAcceptedOn: p.finalAcceptedOn ? fromDbDate(p.finalAcceptedOn) : null,
      dlpEndsOn: p.dlpEndsOn ? fromDbDate(p.dlpEndsOn) : null,
      milestones: p.milestones.sort((a, b) => a.seq - b.seq).map((m) => ({ ...m, dueDate: m.dueDate ? fromDbDate(m.dueDate) : null })),
      rooms: p.rooms.map((r) => ({ ...r, number: roomNo.get(r.roomId) ?? '?' })),
      totals: { budget: p.budget, planned, certified, unplanned: p.budget - planned },
    };
  }

  async list(propertyId: string) {
    const rows = await this.prisma.capexProject.findMany({ where: { propertyId }, include: { milestones: true, rooms: true }, orderBy: [{ status: 'asc' }, { startDate: 'desc' }] });
    const rooms = await this.prisma.room.findMany({ where: { propertyId }, select: { id: true, number: true }, orderBy: { number: 'asc' } });
    const map = new Map(rooms.map((r) => [r.id, r.number]));
    const suppliers = await this.prisma.supplier.findMany({ where: { id: { in: rows.map((r) => r.supplierId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
    return { projects: rows.map((p) => ({ ...this.view(p, map), supplier: suppliers.find((s) => s.id === p.supplierId) ?? null })), rooms, defaultRetentionBp: capexRetentionBp() };
  }

  private async project(propertyId: string, id: string, tx: Tx | PrismaService = this.prisma) {
    const p = await tx.capexProject.findFirst({ where: { id, propertyId }, include: { milestones: true, rooms: true } });
    if (!p) throw new NotFoundException('Không tìm thấy dự án');
    return p;
  }

  async create(propertyId: string, dto: CapexProjectDto, u: AuthUser) {
    if (dto.endDate < dto.startDate) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    if (dto.supplierId && !(await this.prisma.supplier.findUnique({ where: { id: dto.supplierId } }))) throw new BadRequestException('Không có nhà thầu này trong danh sách nhà cung cấp');
    const retentionBp = dto.retentionBp ?? capexRetentionBp();
    if (retentionBp !== 0 && (retentionBp < RETENTION_BP_MIN || retentionBp > RETENTION_BP_MAX)) throw new BadRequestException('Tiền giữ lại bảo hành: 0 (không giữ) hoặc 5–10% mỗi hoá đơn');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const p = await tx.capexProject.create({ data: { propertyId, code: dto.code, name: dto.name.trim(), budget: BigInt(dto.budget), supplierId: dto.supplierId ?? null, startDate: toDbDate(dto.startDate), endDate: toDbDate(dto.endDate), note: dto.note?.trim() || null, createdBy: u.username, budgetType: (dto.budgetType ?? 'RENOVATION') as CapexBudgetType, retentionBp, defectLiabilityMonths: dto.defectLiabilityMonths ?? 12 } });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'capex.create', entity: 'capex_project', entityId: p.id, after: { ...dto } });
        return p;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Mã dự án đã có ở cơ sở này');
      throw e;
    }
  }

  async update(propertyId: string, id: string, dto: CapexProjectUpdateDto, u: AuthUser) {
    const p = await this.project(propertyId, id);
    if (p.status === CapexStatus.COMPLETED || p.status === CapexStatus.CANCELLED) throw new ConflictException('Dự án đã đóng');
    const planned = p.milestones.reduce((a, m) => a + m.amount, 0n);
    if (dto.budget && BigInt(dto.budget) < planned) throw new BadRequestException(`Ngân sách không được nhỏ hơn tổng các mốc đã lập (${planned})`);
    const start = dto.startDate ?? fromDbDate(p.startDate);
    const end = dto.endDate ?? fromDbDate(p.endDate);
    if (end < start) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.capexProject.update({ where: { id }, data: { name: dto.name?.trim(), budget: dto.budget ? BigInt(dto.budget) : undefined, startDate: toDbDate(start), endDate: toDbDate(end), note: dto.note === undefined ? undefined : dto.note.trim() || null } });
      if (p.status === CapexStatus.ACTIVE && dto.endDate) await tx.room.updateMany({ where: { id: { in: p.rooms.filter((x) => x.impact === CapexRoomImpact.WORK_ZONE).map((x) => x.roomId) }, oosReason: `${OOS_PREFIX}${p.code}` }, data: { oosUntil: toDbDate(end) } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'capex.update', entity: 'capex_project', entityId: id, before: { budget: p.budget, startDate: fromDbDate(p.startDate), endDate: fromDbDate(p.endDate) }, after: dto });
      return r;
    });
  }

  async addMilestone(propertyId: string, id: string, dto: CapexMilestoneDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM capex_projects WHERE id = ${id}::uuid FOR UPDATE`;
      const p = await this.project(propertyId, id, tx);
      if (p.status === CapexStatus.COMPLETED || p.status === CapexStatus.CANCELLED) throw new ConflictException('Dự án đã đóng');
      const planned = p.milestones.reduce((a, m) => a + m.amount, 0n);
      const amount = BigInt(dto.amount);
      if (planned + amount > p.budget) throw new BadRequestException(`Vượt ngân sách: còn ${p.budget - planned} ₫ chưa phân bổ`);
      // Phase 161: dự án trước khai trương: mỗi mốc là một cổng nghiệm thu chuẩn, mỗi cổng một lần
      if (p.budgetType === CapexBudgetType.PRE_OPENING && !dto.gate) throw new BadRequestException({ statusCode: 400, code: 'CAPEX_GATE_REQUIRED', message: 'Dự án trước khai trương: chọn cổng nghiệm thu cho mốc (bàn giao mặt bằng, hoàn thiện 50%, chạy thử cơ điện, nghiệm thu hoàn thành)' });
      if (dto.gate && p.milestones.some((m) => m.gate === dto.gate)) throw new ConflictException({ statusCode: 409, code: 'CAPEX_GATE_DUPLICATE', message: `Dự án đã có mốc ${CAPEX_GATE_LABEL[dto.gate]}` });
      const seq = Math.max(0, ...p.milestones.map((m) => m.seq)) + 1;
      const m = await tx.capexMilestone.create({ data: { projectId: id, seq, name: dto.name.trim(), amount, dueDate: dto.dueDate ? toDbDate(dto.dueDate) : null, gate: (dto.gate ?? null) as CapexGate | null } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'capex.milestone.create', entity: 'capex_milestone', entityId: m.id, after: { project: p.code, seq, name: m.name, amount, gate: dto.gate ?? null } });
      return m;
    });
  }

  private async milestone(propertyId: string, id: string, mid: string) {
    const p = await this.project(propertyId, id);
    const m = p.milestones.find((x) => x.id === mid);
    if (!m) throw new NotFoundException('Không tìm thấy mốc');
    return { p, m };
  }

  /** Gắn hoá đơn nhà thầu vào mốc: hoá đơn bị giữ (không trả) đến khi mốc được nghiệm thu */
  async linkInvoice(propertyId: string, id: string, mid: string, invoiceId: string, u: AuthUser) {
    const { p, m } = await this.milestone(propertyId, id, mid);
    if (m.purchaseInvoiceId) throw new ConflictException('Mốc đã gắn hoá đơn');
    const inv = await this.prisma.purchaseInvoice.findUnique({ where: { id: invoiceId }, select: { id: true, supplierId: true, status: true, total: true, serial: true, invoiceNo: true, propertyId: true, expenseAccount: true } });
    if (!inv || inv.status !== PurchaseInvoiceStatus.POSTED) throw new BadRequestException('Hoá đơn không tồn tại hoặc đã huỷ');
    if (p.supplierId && inv.supplierId !== p.supplierId) throw new BadRequestException('Hoá đơn không phải của nhà thầu dự án');
    if (inv.propertyId && inv.propertyId !== propertyId) throw new BadRequestException('Hoá đơn thuộc cơ sở khác');
    if (inv.total > m.amount) throw new BadRequestException(`Hoá đơn ${inv.total} ₫ lớn hơn giá trị mốc ${m.amount} ₫`);
    // Phase 161: chi phí dự án ngoài P&L vận hành (XDCB dở dang 241, trả trước 242, TSCĐ 211 / 213)
    if (capexGlGuardOn() && !capexAccountOk(inv.expenseAccount)) throw new BadRequestException({ statusCode: 400, code: 'CAPEX_OPERATING_ACCOUNT', message: `Hoá đơn ghi tài khoản ${inv.expenseAccount} (chi phí vận hành): hoá đơn dự án phải ghi 241 / 242 / 211 / 213. Huỷ hoá đơn và nhập lại đúng tài khoản.` });
    // Phase 163: giữ lại bảo hành trên tổng hoá đơn (gồm thuế)
    const retention = retentionAmount(inv.total, p.retentionBp);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const r = await tx.capexMilestone.update({ where: { id: mid }, data: { purchaseInvoiceId: inv.id, retentionAmount: retention } });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'capex.milestone.invoice', entity: 'capex_milestone', entityId: mid, after: { project: p.code, invoice: `${inv.serial}/${inv.invoiceNo}`, total: inv.total, retention } });
        return r;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Hoá đơn đã gắn với mốc khác');
      throw e;
    }
  }

  async uploadCertificate(propertyId: string, id: string, mid: string, file: { buffer: Buffer } | undefined, u: AuthUser) {
    const { p, m } = await this.milestone(propertyId, id, mid);
    const a = await this.media.store(propertyId, file, { category: 'CERTIFICATE', title: `Nghiệm thu ${p.code} mốc ${m.seq}`, status: MediaStatus.APPROVED }, u);
    return { certificateAssetId: a.id };
  }

  /** Nghiệm thu: số biên bản, người ký bên nhà thầu, bản scan đã tải lên. Không đảo ngược được. */
  async certify(propertyId: string, id: string, mid: string, dto: CapexCertifyDto, u: AuthUser) {
    const { p, m } = await this.milestone(propertyId, id, mid);
    if (m.status === CapexMilestoneStatus.CERTIFIED) throw new ConflictException('Mốc đã nghiệm thu');
    if (p.status === CapexStatus.CANCELLED) throw new ConflictException('Dự án đã huỷ');
    const doc = await this.prisma.mediaAsset.findFirst({ where: { id: dto.certificateAssetId, propertyId, category: MediaCategory.CERTIFICATE } });
    if (!doc) throw new BadRequestException('Chưa tải lên bản scan biên bản nghiệm thu');
    // Phase 161: cổng nghiệm thu theo thứ tự
    const block = gateBlocker(m, p.milestones);
    if (block) throw new ConflictException({ statusCode: 409, code: 'CAPEX_GATE_ORDER', message: block });
    const final = m.gate === CapexGate.FINAL_ACCEPTANCE;
    const today = todayVN();
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.capexMilestone.update({ where: { id: mid }, data: { status: CapexMilestoneStatus.CERTIFIED, certificateNo: dto.certificateNo.trim(), contractorSignedBy: dto.contractorSignedBy.trim(), certificateAssetId: doc.id, certifiedBy: u.username, certifiedAt: new Date() } });
      // Phase 163: nghiệm thu hoàn thành bắt đầu thời hạn bảo hành công trình
      if (final) await tx.capexProject.update({ where: { id }, data: { finalAcceptedOn: toDbDate(today), dlpEndsOn: toDbDate(addMonthsIso(today, p.defectLiabilityMonths) as IsoDate) } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'capex.milestone.certify', entity: 'capex_milestone', entityId: mid, after: { project: p.code, seq: m.seq, amount: m.amount, certificateNo: dto.certificateNo, contractorSignedBy: dto.contractorSignedBy, purchaseInvoiceId: m.purchaseInvoiceId } });
      return r;
    });
  }

  async setRooms(propertyId: string, id: string, dto: CapexRoomsDto, u: AuthUser) {
    const p = await this.project(propertyId, id);
    if (p.status === CapexStatus.COMPLETED || p.status === CapexStatus.CANCELLED) throw new ConflictException('Dự án đã đóng');
    if (p.status === CapexStatus.ACTIVE) throw new ConflictException('Đang thi công: đổi vùng phòng bằng cách hoàn tất dự án hoặc lập dự án mới');
    const ids = [...new Set(dto.rooms.map((r) => r.roomId))];
    if (ids.length !== dto.rooms.length) throw new BadRequestException('Một phòng chỉ chọn một vai trò');
    const found = await this.prisma.room.count({ where: { id: { in: ids }, propertyId } });
    if (found !== ids.length) throw new BadRequestException('Có phòng không thuộc cơ sở này');
    return this.prisma.$transaction(async (tx) => {
      await tx.capexRoom.deleteMany({ where: { projectId: id } });
      if (dto.rooms.length) await tx.capexRoom.createMany({ data: dto.rooms.map((r) => ({ projectId: id, roomId: r.roomId, impact: r.impact as CapexRoomImpact })) });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'capex.rooms', entity: 'capex_project', entityId: id, after: { workZone: dto.rooms.filter((r) => r.impact === 'WORK_ZONE').length, noiseBuffer: dto.rooms.filter((r) => r.impact === 'NOISE_BUFFER').length } });
      return { ok: true, conflicts: await this.conflicts(tx, id) };
    });
  }

  /** Đặt phòng đã xếp vào phòng của dự án trong kỳ thi công: phòng thi công (mọi khách) và phòng sát công trình (khách cần yên tĩnh) */
  async conflicts(tx: Tx | PrismaService, id: string) {
    const p = await tx.capexProject.findUniqueOrThrow({ where: { id }, include: { rooms: true } });
    if (!p.rooms.length) return [];
    const nights = await tx.roomNight.findMany({
      where: { roomId: { in: p.rooms.map((r) => r.roomId) }, night: { gte: p.startDate, lte: p.endDate }, reservationRoomId: { not: null } },
      select: { roomId: true, room: { select: { number: true } }, reservationRoom: { select: { reservation: { select: { id: true, code: true, specialRequest: true, guest: { select: { fullName: true, vip: true, tags: true, preferences: true } } } } } } },
      distinct: ['roomId', 'reservationRoomId'],
    });
    const out: { reservationId: string; code: string; room: string; impact: CapexRoomImpact; reason: string }[] = [];
    for (const n of nights) {
      const res = n.reservationRoom?.reservation;
      if (!res) continue;
      const impact = p.rooms.find((r) => r.roomId === n.roomId)!.impact;
      if (impact === CapexRoomImpact.WORK_ZONE) out.push({ reservationId: res.id, code: res.code, room: n.room.number, impact, reason: 'phòng thi công' });
      else {
        const q = needsQuietRoom(res.guest, res.specialRequest);
        if (q.quiet) out.push({ reservationId: res.id, code: res.code, room: n.room.number, impact, reason: q.reason! });
      }
    }
    return out;
  }

  async setStatus(propertyId: string, id: string, dto: CapexStatusDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM capex_projects WHERE id = ${id}::uuid FOR UPDATE`;
      const p = await this.project(propertyId, id, tx);
      const work = p.rooms.filter((r) => r.impact === CapexRoomImpact.WORK_ZONE).map((r) => r.roomId);
      const reason = `${OOS_PREFIX}${p.code}`;
      if (dto.status === 'ACTIVE') {
        if (p.status !== CapexStatus.PLANNED) throw new ConflictException('Chỉ dự án đang lập kế hoạch mới bắt đầu thi công được');
        const c = await this.conflicts(tx, id);
        if (c.length) throw new ConflictException(`Còn ${c.length} đặt phòng trong vùng thi công / sát công trình (${c.slice(0, 5).map((x) => `${x.code} phòng ${x.room}`).join(', ')}): đổi phòng trước khi bắt đầu`);
        // phòng thi công: tạm ngừng (không đè phòng đang hỏng OOO)
        await tx.room.updateMany({ where: { id: { in: work }, hkStatus: { not: HousekeepingStatus.OUT_OF_ORDER } }, data: { hkStatus: HousekeepingStatus.OUT_OF_SERVICE, oosReason: reason, oosUntil: p.endDate } });
      } else {
        if (!ACTIVE_STATUSES.includes(p.status)) throw new ConflictException('Dự án đã đóng');
        if (dto.status === 'COMPLETED') {
          // Phase 161: dự án có cổng nghiệm thu chỉ hoàn tất khi đã nghiệm thu hoàn thành
          const gated = p.budgetType === CapexBudgetType.PRE_OPENING || p.milestones.some((m) => m.gate);
          const fin = p.milestones.find((m) => m.gate === CapexGate.FINAL_ACCEPTANCE);
          if (gated && fin?.status !== CapexMilestoneStatus.CERTIFIED) throw new ConflictException({ statusCode: 409, code: 'CAPEX_FINAL_ACCEPTANCE_REQUIRED', message: 'Dự án có cổng nghiệm thu: cần mốc Nghiệm thu hoàn thành đã nghiệm thu trước khi hoàn tất' });
          // không có cổng: thời hạn bảo hành tính từ ngày hoàn tất
          if (!gated && !p.dlpEndsOn) {
            const today = todayVN();
            await tx.capexProject.update({ where: { id }, data: { finalAcceptedOn: toDbDate(today), dlpEndsOn: toDbDate(addMonthsIso(today, p.defectLiabilityMonths) as IsoDate) } });
          }
        }
        // trả phòng về bán: cần dọn sau thi công
        await tx.room.updateMany({ where: { id: { in: work }, oosReason: reason }, data: { hkStatus: HousekeepingStatus.DIRTY, oosReason: null, oosUntil: null } });
      }
      const r = await tx.capexProject.update({ where: { id }, data: { status: dto.status as CapexStatus, note: dto.note ? `${p.note ? `${p.note}\n` : ''}${dto.note.trim()}` : undefined } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: `capex.${dto.status.toLowerCase()}`, entity: 'capex_project', entityId: id, before: { status: p.status }, after: { status: dto.status, workZoneRooms: work.length, note: dto.note } });
      return r;
    });
  }
}
