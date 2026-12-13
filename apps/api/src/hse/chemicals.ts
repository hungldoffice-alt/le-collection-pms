import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import {
  addDays, CHEM_AREAS, deptAreas, fmtDate, fromDbDate, GHS_HAZARDS, PPE_LABEL, PPE_TYPES, ppeState, requiredPpeFor, sdsReviewDue, toDbDate,
  type IsoDate, type PpeState, type PpeType,
} from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CHEM_VIEW, DATE, ON_ROLL, sdsReviewMonths, todayVN, type Db } from './common';

export class SdsDto {
  @IsOptional() @IsUUID() stockItemId?: string;
  @IsString() @MinLength(2) @MaxLength(160) name!: string;
  @IsOptional() @IsString() @MaxLength(160) supplier?: string;
  @IsOptional() @IsString() @MaxLength(200) casNumbers?: string;
  @IsArray() @ArrayMaxSize(9) @IsIn(GHS_HAZARDS, { each: true }) hazards!: string[];
  @IsArray() @ArrayMinSize(1, { message: 'Chọn ít nhất một khu dùng hoá chất' }) @IsIn(CHEM_AREAS, { each: true }) areas!: string[];
  @IsArray() @ArrayMaxSize(9) @IsIn(PPE_TYPES, { each: true }) ppe!: string[];
  @IsString() @MinLength(3) @MaxLength(300) sdsRef!: string;
  @Matches(DATE) revisionDate!: string;
  @IsOptional() @IsString() @MaxLength(1000) firstAid?: string;
  @IsOptional() @IsString() @MaxLength(500) storage?: string;
}
export class WithdrawDto {
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}
class PpeLine {
  @IsIn(PPE_TYPES) ppeType!: PpeType;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) qty!: number;
  @IsOptional() @IsString() @MaxLength(20) size?: string;
}
export class PpeIssueDto {
  @IsUUID() employeeId!: string;
  @Matches(DATE) issuedOn!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @ValidateNested({ each: true }) @Type(() => PpeLine) items!: PpeLine[];
  @IsBoolean() signed!: boolean;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class SdsQuery {
  @IsOptional() @IsIn(['active', 'all']) view?: 'active' | 'all';
}

type SdsRow = { id: string; areas: string[]; ppe: string[] };
async function activeSds(db: Db, propertyId: string): Promise<SdsRow[]> {
  return db.chemicalSds.findMany({ where: { withdrawnAt: null, OR: [{ propertyId }, { propertyId: null }] }, select: { id: true, areas: true, ppe: true } });
}

/** Bảng đồ bảo hộ: mỗi nhân viên ở bộ phận có dùng hoá chất × loại đồ bảo hộ phiếu SDS yêu cầu, lần cấp gần nhất và hạn thay */
export async function ppeMatrixTx(db: Db, propertyId: string, today: IsoDate) {
  const sds = await activeSds(db, propertyId);
  const emps = await db.employee.findMany({ where: { propertyId, status: { in: ON_ROLL } }, select: { id: true, code: true, fullName: true, department: true }, orderBy: [{ department: 'asc' }, { code: 'asc' }] });
  const relevant = emps.filter((e) => deptAreas(e.department).length);
  const issues = relevant.length ? await db.ppeIssue.groupBy({ by: ['employeeId', 'ppeType'], where: { employeeId: { in: relevant.map((e) => e.id) } }, _max: { issuedOn: true } }) : [];
  return relevant.map((e) => {
    const need = requiredPpeFor(e.department, sds);
    const items = need.map((t) => {
      const last = issues.find((i) => i.employeeId === e.id && i.ppeType === t)?._max.issuedOn ?? null;
      const lastOn = last ? fromDbDate(last) : null;
      return { type: t, label: PPE_LABEL[t], lastOn, ...ppeState(lastOn, t, today) };
    });
    return { ...e, items, missing: items.filter((i) => i.state === 'NEVER' || i.state === 'OVERDUE').length };
  });
}

/** Phase 171: phiếu an toàn hoá chất (SDS) và sổ cấp đồ bảo hộ theo người */
@Injectable()
export class ChemicalService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async board(pid: string, q: SdsQuery, now = new Date()) {
    const today = todayVN(now);
    const months = sdsReviewMonths();
    const [sheets, ppe, unlisted] = await Promise.all([
      this.prisma.chemicalSds.findMany({ where: { OR: [{ propertyId: pid }, { propertyId: null }], ...(q.view === 'all' ? {} : { withdrawnAt: null }) }, include: { stockItem: { select: { code: true, name: true } } }, orderBy: [{ withdrawnAt: 'asc' }, { name: 'asc' }] }),
      ppeMatrixTx(this.prisma, pid, today),
      this.unlistedChemicals(pid),
    ]);
    return {
      today, reviewMonths: months,
      sheets: sheets.map((s) => ({ ...s, revisionDate: fromDbDate(s.revisionDate), review: sdsReviewDue(fromDbDate(s.revisionDate), today, months) })),
      ppe, unlisted,
      summary: { sheets: sheets.filter((s) => !s.withdrawnAt).length, reviewDue: sheets.filter((s) => !s.withdrawnAt && sdsReviewDue(fromDbDate(s.revisionDate), today, months).due).length, ppeMissing: ppe.reduce((a, r) => a + r.missing, 0), unlisted: unlisted.length },
    };
  }

  /** Hoá chất làm sạch / giặt là, hoá chất spa đang còn trong kho của cơ sở mà chưa có phiếu SDS đang dùng */
  async unlistedChemicals(pid: string) {
    const rows = await this.prisma.$queryRaw<{ id: string; code: string; name: string; qty: string }[]>`
      SELECT i.id, i.code, i.name, sum(b.qty)::text AS qty
      FROM stock_balances b JOIN warehouses w ON w.id = b.warehouse_id JOIN stock_items i ON i.id = b.item_id
      WHERE w.property_id = ${pid} AND b.qty > 0 AND i."group" IN ('CLEANING', 'SPA') AND i.is_active
        AND NOT EXISTS (SELECT 1 FROM chemical_sds s WHERE s.stock_item_id = i.id AND s.withdrawn_at IS NULL AND (s.property_id = ${pid} OR s.property_id IS NULL))
      GROUP BY i.id, i.code, i.name ORDER BY i.name LIMIT 200`;
    return rows;
  }

  async createSds(pid: string, dto: SdsDto, u: AuthUser, now = new Date()) {
    const rev = dto.revisionDate as IsoDate;
    if (rev > todayVN(now)) throw new BadRequestException('Ngày ban hành phiếu SDS không được sau hôm nay');
    if (dto.stockItemId) {
      const item = await this.prisma.stockItem.findUnique({ where: { id: dto.stockItemId }, select: { id: true } });
      if (!item) throw new BadRequestException('Không có mặt hàng kho này');
      const dup = await this.prisma.chemicalSds.findFirst({ where: { stockItemId: dto.stockItemId, withdrawnAt: null, propertyId: pid } });
      if (dup) throw new BadRequestException({ statusCode: 400, code: 'HSE_SDS_EXISTS', message: `Mặt hàng đã có phiếu SDS đang dùng (${dup.name}): ngừng bản cũ trước khi ghi bản mới` });
    }
    const hazards = [...new Set(dto.hazards)], areas = [...new Set(dto.areas)], ppe = [...new Set(dto.ppe)];
    if (hazards.some((h) => h === 'CORROSIVE' || h === 'TOXIC') && !ppe.length) throw new BadRequestException('Hoá chất ăn mòn / độc phải ghi đồ bảo hộ bắt buộc');
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.chemicalSds.create({ data: { propertyId: pid, stockItemId: dto.stockItemId ?? null, name: dto.name.trim(), supplier: dto.supplier?.trim() || null, casNumbers: dto.casNumbers?.trim() || null, hazards, areas, ppe, sdsRef: dto.sdsRef.trim(), revisionDate: toDbDate(rev), firstAid: dto.firstAid?.trim() || null, storage: dto.storage?.trim() || null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'hse.sds.create', entity: 'chemical_sds', entityId: s.id, after: { name: s.name, hazards, areas, ppe, revisionDate: rev } });
      return { ...s, revisionDate: rev };
    });
  }

  async withdrawSds(u: AuthUser, id: string, reason: string) {
    const s = await this.prisma.chemicalSds.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không có phiếu SDS');
    if (!hasPerm(u, 'HSE.CHEM', s.propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền hoá chất, đồ bảo hộ (HSE.CHEM)');
    if (s.withdrawnAt) return s;
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.chemicalSds.update({ where: { id }, data: { withdrawnAt: new Date(), withdrawnBy: u.username, withdrawReason: reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId ?? undefined, action: 'hse.sds.withdraw', entity: 'chemical_sds', entityId: id, after: { name: s.name, reason: reason.trim() } });
      return r;
    });
  }

  async issuePpe(pid: string, dto: PpeIssueDto, u: AuthUser, now = new Date()) {
    const today = todayVN(now);
    const on = dto.issuedOn as IsoDate;
    if (on > today || on < addDays(today, -30)) throw new BadRequestException('Ngày cấp trong 30 ngày qua, không sau hôm nay');
    const e = await this.prisma.employee.findUnique({ where: { id: dto.employeeId }, select: { id: true, code: true, propertyId: true, status: true } });
    if (!e || e.propertyId !== pid) throw new BadRequestException('Nhân viên không thuộc cơ sở này');
    if (!ON_ROLL.includes(e.status)) throw new BadRequestException('Nhân viên đã nghỉ việc');
    const types = dto.items.map((i) => i.ppeType);
    if (new Set(types).size !== types.length) throw new BadRequestException('Mỗi loại đồ bảo hộ ghi một dòng');
    return this.prisma.$transaction(async (tx) => {
      const rows = [];
      for (const i of dto.items) rows.push(await tx.ppeIssue.create({ data: { propertyId: pid, employeeId: e.id, ppeType: i.ppeType, qty: i.qty, size: i.size?.trim() || null, issuedOn: toDbDate(on), signed: dto.signed, note: dto.note?.trim() || null, issuedBy: u.username } }));
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'hse.ppe.issue', entity: 'ppe_issue', entityId: rows[0].id, after: { employee: e.code, issuedOn: on, items: dto.items.map((i) => `${i.ppeType}×${i.qty}`), signed: dto.signed } });
      return { count: rows.length, issuedOn: on };
    });
  }

  async ppeHistory(u: AuthUser, employeeId: string) {
    const e = await this.prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, code: true, fullName: true, propertyId: true } });
    if (!e) throw new NotFoundException('Không có nhân viên');
    if (!hasPerm(u, 'HSE.CHEM', e.propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền hoá chất, đồ bảo hộ (HSE.CHEM)');
    const rows = await this.prisma.ppeIssue.findMany({ where: { employeeId }, orderBy: { issuedOn: 'desc' }, take: 100 });
    return { employee: e, rows: rows.map((r) => ({ ...r, issuedOn: fromDbDate(r.issuedOn) })) };
  }
}

/** Cảnh báo: phiếu SDS đến hạn xem lại, nhân viên chưa được cấp / quá hạn thay đồ bảo hộ (gộp theo cơ sở mỗi tháng) */
export async function chemicalAlertsTx(db: Db, pids: string[], today: IsoDate) {
  const out: { propertyId: string; kind: string; refKey: string; title: string; detail: object }[] = [];
  const months = sdsReviewMonths();
  const sheets = await db.chemicalSds.findMany({ where: { withdrawnAt: null, propertyId: { in: pids } }, select: { id: true, propertyId: true, name: true, revisionDate: true } });
  for (const s of sheets) {
    const r = sdsReviewDue(fromDbDate(s.revisionDate), today, months);
    if (r.due) out.push({ propertyId: s.propertyId!, kind: 'SDS_REVIEW_DUE', refKey: `SDS_REVIEW_DUE:${s.id}:${r.dueOn}`, title: `Phiếu SDS "${s.name}" đến hạn xem lại từ ${fmtDate(r.dueOn)}: xin bản mới của nhà cung cấp`, detail: { sdsId: s.id, dueOn: r.dueOn } });
  }
  for (const pid of pids) {
    const rows = await ppeMatrixTx(db, pid, today);
    const people = rows.filter((r) => r.missing > 0);
    if (!people.length) continue;
    const states: PpeState[] = ['NEVER', 'OVERDUE'];
    const items = people.reduce((a, r) => a + r.items.filter((i) => states.includes(i.state)).length, 0);
    out.push({ propertyId: pid, kind: 'PPE_DUE', refKey: `PPE_DUE:${pid}:${today.slice(0, 7)}`, title: `${people.length} nhân viên thiếu ${items} món đồ bảo hộ (chưa cấp hoặc quá hạn thay)`, detail: { people: people.length, items } });
  }
  return out;
}

@Controller()
export class ChemicalController {
  constructor(private readonly svc: ChemicalService) {}

  @Allow(CHEM_VIEW, 'param:propertyId')
  @Get('properties/:propertyId/hse/chemicals')
  board(@Param('propertyId') pid: string, @Query() q: SdsQuery) {
    return this.svc.board(pid, q);
  }

  @Allow(CHEM_VIEW, 'param:propertyId')
  @Perm('HSE.CHEM')
  @Post('properties/:propertyId/hse/sds')
  create(@Param('propertyId') pid: string, @Body() dto: SdsDto, @CurrentUser() u: AuthUser) {
    return this.svc.createSds(pid, dto, u);
  }

  @Allow(CHEM_VIEW, 'any')
  @Perm('HSE.CHEM')
  @Post('hse/sds/:id/withdraw')
  withdraw(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: WithdrawDto) {
    return this.svc.withdrawSds(u, id, dto.reason);
  }

  @Allow(CHEM_VIEW, 'param:propertyId')
  @Perm('HSE.CHEM')
  @Post('properties/:propertyId/hse/ppe')
  issue(@Param('propertyId') pid: string, @Body() dto: PpeIssueDto, @CurrentUser() u: AuthUser) {
    return this.svc.issuePpe(pid, dto, u);
  }

  @Allow(CHEM_VIEW, 'any')
  @Perm('HSE.CHEM')
  @Get('hse/employees/:employeeId/ppe')
  history(@CurrentUser() u: AuthUser, @Param('employeeId', ParseUUIDPipe) id: string) {
    return this.svc.ppeHistory(u, id);
  }
}
