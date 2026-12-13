import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { IcInvoiceStatus, IcService, Role } from '@lc/db';
import { addDays, fromDbDate, IC_DEFAULT_RECEIVER_DEPT, IC_RECEIVER_DEPTS, IC_SERVICE_LABEL, IC_SOURCE, icImbalance, icInvoiceNo, icRateAt, isInterCompanyEntry, nightsBetween, toDbDate, type IsoDate } from '@lc/shared';
import { can, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { LedgerService } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FIN: Role[] = [Role.ACCOUNTANT, Role.MANAGER];
const TZ = 7 * 3_600_000;
const vnDay = (d: Date) => new Date(d.getTime() + TZ).toISOString().slice(0, 10);

export class IcRateDto {
  @IsString() providerPropertyId!: string;
  @IsIn(['WATER_20L', 'LAUNDRY_PIECE']) service!: IcService;
  /** '*' hoặc mã loại đồ vải */
  @IsOptional() @IsString() @MaxLength(60) itemKey?: string;
  @Matches(/^\d{1,9}$/, { message: 'Đơn giá là số đồng' }) unitPrice!: string;
  @IsOptional() @IsIn([...IC_RECEIVER_DEPTS]) receiverDept?: string;
  @Matches(DATE) effectiveFrom!: string;
}
export class IcGenerateDto {
  @IsString() fromPropertyId!: string;
  @Matches(DATE) periodFrom!: string;
  @Matches(DATE) periodTo!: string;
}
export class IcVoidDto {
  @IsString() @MinLength(10, { message: 'Lý do tối thiểu 10 ký tự' }) @MaxLength(300) reason!: string;
}
export class IcListQuery {
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsIn(['DRAFT', 'ISSUED', 'VOID']) status?: IcInvoiceStatus;
}
export class IcMatrixQuery {
  @Matches(DATE) from!: string;
  @Matches(DATE) to!: string;
}

type Line = { service: IcService; itemKey: string; description: string; quantity: number; unitPrice: bigint; receiverDept: string };

/**
 * Phase 109: hoá đơn nội bộ từ cơ sở có xưởng (nước bình 20L, giặt là) sang cơ sở chị em cùng pháp nhân.
 * Lập theo kỳ từ chứng từ gốc (lượt giao bình đầy trong sổ vỏ bình, phiếu giặt đã nhận về), mỗi chứng từ chỉ lên một hoá đơn.
 * Phát hành: Nợ 632 bên nhận (theo bộ phận) / Có 5113 bên giao, nguồn INTERCOMPANY; huỷ: đảo bút toán (vẫn nguồn INTERCOMPANY).
 * Khác pháp nhân thì không dùng hoá đơn nội bộ (phải xuất hoá đơn GTGT thật qua công nợ).
 */
@Injectable()
export class IntercompanyService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: LedgerService, private readonly audit: AuditService) {}

  private assertBoth(u: AuthUser, a: string, b?: string) {
    for (const pid of [a, b].filter((x): x is string => !!x)) if (!can(u, FIN, pid)) throw new ForbiddenException(`Không có quyền kế toán tại ${pid}`);
  }

  async rates(providerPropertyId?: string) {
    const rows = await this.prisma.icServiceRate.findMany({ where: providerPropertyId ? { providerPropertyId } : {}, orderBy: [{ providerPropertyId: 'asc' }, { service: 'asc' }, { itemKey: 'asc' }, { effectiveFrom: 'desc' }] });
    return rows.map((r) => ({ ...r, effectiveFrom: fromDbDate(r.effectiveFrom) }));
  }

  async addRate(dto: IcRateDto, u: AuthUser) {
    this.assertBoth(u, dto.providerPropertyId);
    const itemKey = (dto.itemKey ?? '*').trim() || '*';
    if (itemKey !== '*') {
      if (dto.service !== 'LAUNDRY_PIECE') throw new BadRequestException('Giá theo loại chỉ dùng cho đồ vải');
      if (!(await this.prisma.linenItem.findUnique({ where: { code: itemKey } }))) throw new BadRequestException(`Không có loại đồ vải mã ${itemKey}`);
    }
    if (!(await this.prisma.property.findUnique({ where: { id: dto.providerPropertyId } }))) throw new NotFoundException('Không có cơ sở');
    return this.prisma.$transaction(async (tx) => {
      const dup = await tx.icServiceRate.findFirst({ where: { providerPropertyId: dto.providerPropertyId, service: dto.service, itemKey, effectiveFrom: toDbDate(dto.effectiveFrom) } });
      if (dup) throw new ConflictException('Đã có giá cùng ngày hiệu lực; chọn ngày khác');
      const r = await tx.icServiceRate.create({ data: { providerPropertyId: dto.providerPropertyId, service: dto.service, itemKey, unitPrice: BigInt(dto.unitPrice), receiverDept: dto.receiverDept ?? IC_DEFAULT_RECEIVER_DEPT[dto.service], effectiveFrom: toDbDate(dto.effectiveFrom), createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.providerPropertyId, action: 'ic.rate_create', entity: 'ic_service_rate', entityId: r.id, after: r });
      return { ...r, effectiveFrom: fromDbDate(r.effectiveFrom) };
    });
  }

  async list(q: IcListQuery, u: AuthUser) {
    const rows = await this.prisma.icInvoice.findMany({
      where: { ...(q.status ? { status: q.status } : {}), ...(q.propertyId ? { OR: [{ fromPropertyId: q.propertyId }, { toPropertyId: q.propertyId }] } : {}) },
      orderBy: [{ periodTo: 'desc' }, { invoiceNo: 'asc' }],
      take: 200,
      include: { _count: { select: { lines: true } } },
    });
    return rows.filter((r) => can(u, FIN, r.fromPropertyId) || can(u, FIN, r.toPropertyId)).map((r) => ({ ...r, periodFrom: fromDbDate(r.periodFrom), periodTo: fromDbDate(r.periodTo), lines: r._count.lines }));
  }

  async get(id: string, u: AuthUser) {
    const r = await this.prisma.icInvoice.findUnique({ where: { id }, include: { lines: { orderBy: [{ service: 'asc' }, { itemKey: 'asc' }] }, _count: { select: { sources: true } } } });
    if (!r || !(can(u, FIN, r.fromPropertyId) || can(u, FIN, r.toPropertyId))) throw new NotFoundException('Không có hoá đơn nội bộ');
    const gl = r.glEntryId ? await this.prisma.glEntry.findUnique({ where: { id: r.glEntryId }, select: { voucherNo: true, reversedBy: { select: { voucherNo: true } } } }) : null;
    return { ...r, periodFrom: fromDbDate(r.periodFrom), periodTo: fromDbDate(r.periodTo), sources: r._count.sources, voucherNo: gl?.voucherNo ?? null, reversalVoucherNo: gl?.reversedBy?.voucherNo ?? null };
  }

  /** Lập hoá đơn nháp cho kỳ: gom chứng từ gốc chưa lập, nhân giá nội bộ hiệu lực cuối kỳ; mỗi cơ sở nhận một hoá đơn */
  async generate(dto: IcGenerateDto, u: AuthUser) {
    if (dto.periodFrom > dto.periodTo) throw new BadRequestException('Từ ngày phải trước đến ngày');
    if (nightsBetween(dto.periodFrom as IsoDate, addDays(dto.periodTo as IsoDate, 1)).length > 62) throw new BadRequestException('Kỳ lập tối đa 62 ngày');
    this.assertBoth(u, dto.fromPropertyId);
    const provider = await this.prisma.property.findUnique({ where: { id: dto.fromPropertyId }, select: { id: true, name: true, organizationId: true } });
    if (!provider) throw new NotFoundException('Không có cơ sở');
    const tStart = new Date(Date.parse(`${dto.periodFrom}T00:00:00Z`) - TZ);
    const tEnd = new Date(Date.parse(`${addDays(dto.periodTo as IsoDate, 1)}T00:00:00Z`) - TZ);
    return this.prisma.serializable(async (tx) => {
      const billed = async (keys: string[]) => new Set((await tx.icBilledSource.findMany({ where: { sourceKey: { in: keys } }, select: { sourceKey: true } })).map((b) => b.sourceKey));
      // nước: lượt giao bình đầy cho cơ sở chị em trong kỳ
      const moves = await tx.containerMove.findMany({
        where: { kind: 'DELIVER', moveDate: { gte: toDbDate(dto.periodFrom), lte: toDbDate(dto.periodTo) }, account: { plantPropertyId: provider.id, counterpartyPropertyId: { not: null } } },
        select: { id: true, qty: true, account: { select: { counterpartyPropertyId: true, containerType: true } } },
      });
      // giặt: phiếu gửi xưởng của cơ sở này, đã nhận về trong kỳ
      const manifests = await tx.linenManifest.findMany({
        where: { counterpartPropertyId: provider.id, status: 'RECEIVED_VERIFIED', receivedAt: { gte: tStart, lt: tEnd } },
        select: { id: true, propertyId: true, lines: { select: { receivedCleanQty: true, item: { select: { code: true, name: true } } } } },
      });
      const done = await billed([...moves.map((m) => `CM:${m.id}`), ...manifests.map((m) => `LM:${m.id}`)]);
      const rates = (await tx.icServiceRate.findMany({ where: { providerPropertyId: provider.id } })).map((r) => ({ ...r, effectiveFrom: fromDbDate(r.effectiveFrom) }));
      const byReceiver = new Map<string, { lines: Map<string, Line>; sources: string[] }>();
      const missing = new Set<string>();
      const addLine = (to: string, src: string, svc: IcService, itemKey: string, label: string, qty: number) => {
        if (qty <= 0) return;
        const rate = icRateAt(rates, svc, itemKey, dto.periodTo);
        if (!rate) { missing.add(`${IC_SERVICE_LABEL[svc]}${itemKey !== '*' ? ` (${label})` : ''}`); return; }
        const b = byReceiver.get(to) ?? byReceiver.set(to, { lines: new Map(), sources: [] }).get(to)!;
        const key = `${svc}|${rate.itemKey === '*' ? itemKey : rate.itemKey}|${rate.unitPrice}`;
        const l = b.lines.get(key) ?? { service: svc, itemKey: rate.itemKey === '*' ? itemKey : rate.itemKey, description: svc === 'WATER_20L' ? IC_SERVICE_LABEL[svc] : `Giặt: ${label}`, quantity: 0, unitPrice: rate.unitPrice, receiverDept: rate.receiverDept };
        l.quantity += qty;
        b.lines.set(key, l);
        if (!b.sources.includes(src)) b.sources.push(src);
      };
      for (const m of moves) if (!done.has(`CM:${m.id}`) && m.account.counterpartyPropertyId && m.account.containerType === '20L') addLine(m.account.counterpartyPropertyId, `CM:${m.id}`, 'WATER_20L', '*', '20L', m.qty);
      for (const m of manifests) if (!done.has(`LM:${m.id}`)) for (const l of m.lines) addLine(m.propertyId, `LM:${m.id}`, 'LAUNDRY_PIECE', l.item.code, l.item.name, l.receivedCleanQty ?? 0);
      if (missing.size) throw new BadRequestException(`Chưa có giá nội bộ hiệu lực đến ${dto.periodTo.split('-').reverse().join('/')} cho: ${[...missing].join(', ')}`);
      const receivers = await tx.property.findMany({ where: { id: { in: [...byReceiver.keys()] } }, select: { id: true, name: true, organizationId: true } });
      const created: { id: string; invoiceNo: string; toPropertyId: string; total: string; lines: number }[] = [];
      const skipped: { toPropertyId: string; reason: string }[] = [];
      for (const [to, b] of byReceiver) {
        const r = receivers.find((x) => x.id === to);
        if (!r) continue;
        if ((r.organizationId ?? null) !== (provider.organizationId ?? null)) {
          skipped.push({ toPropertyId: to, reason: 'Khác pháp nhân: phải xuất hoá đơn GTGT thật qua công nợ, không dùng hoá đơn nội bộ' });
          continue;
        }
        const lines = [...b.lines.values()];
        const total = lines.reduce((a, l) => a + l.unitPrice * BigInt(l.quantity), 0n);
        const n = (await tx.icInvoice.count({ where: { fromPropertyId: provider.id, toPropertyId: to, invoiceNo: { startsWith: icInvoiceNo(provider.id, to, dto.periodTo, 0).slice(0, -1) } } })) + 1;
        const inv = await tx.icInvoice.create({
          data: {
            invoiceNo: icInvoiceNo(provider.id, to, dto.periodTo, n), fromPropertyId: provider.id, toPropertyId: to, periodFrom: toDbDate(dto.periodFrom), periodTo: toDbDate(dto.periodTo), total, createdBy: u.username,
            lines: { create: lines.map((l) => ({ service: l.service, itemKey: l.itemKey, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.unitPrice * BigInt(l.quantity), receiverDept: l.receiverDept })) },
            sources: { create: b.sources.map((sourceKey) => ({ sourceKey })) },
          },
        });
        await this.audit.log(tx, { actor: u.username, propertyId: provider.id, action: 'ic.generate', entity: 'ic_invoice', entityId: inv.id, after: { invoiceNo: inv.invoiceNo, to, total, sources: b.sources.length } });
        created.push({ id: inv.id, invoiceNo: inv.invoiceNo, toPropertyId: to, total: total.toString(), lines: lines.length });
      }
      return { created, skipped };
    });
  }

  private async load(tx: Tx, id: string, u: AuthUser) {
    const inv = await tx.icInvoice.findUnique({ where: { id }, include: { lines: true } });
    if (!inv) throw new NotFoundException('Không có hoá đơn nội bộ');
    this.assertBoth(u, inv.fromPropertyId, inv.toPropertyId);
    return inv;
  }

  /** Phát hành: ghi sổ hai cơ sở trong một chứng từ nguồn INTERCOMPANY (ngày hạch toán = cuối kỳ) */
  async issue(id: string, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      const inv = await this.load(tx, id, u);
      if (inv.status !== 'DRAFT') throw new ConflictException('Chỉ phát hành hoá đơn nháp');
      if (inv.total <= 0n) throw new BadRequestException('Hoá đơn không có số tiền');
      const props = await tx.property.findMany({ where: { id: { in: [inv.fromPropertyId, inv.toPropertyId] } }, select: { id: true, name: true } });
      const name = (pid: string) => props.find((p) => p.id === pid)?.name ?? pid;
      const byDept = new Map<string, bigint>();
      for (const l of inv.lines) byDept.set(l.receiverDept, (byDept.get(l.receiverDept) ?? 0n) + l.amount);
      const e = await this.ledger.postTx(tx, {
        voucherType: 'TH', postingDate: fromDbDate(inv.periodTo), propertyId: null, source: IC_SOURCE, sourceRef: `ICINV:${inv.id}`, actor: u.username,
        description: `Hoá đơn nội bộ ${inv.invoiceNo}: ${name(inv.fromPropertyId)} → ${name(inv.toPropertyId)}`,
        lines: [
          ...[...byDept].map(([dept, amt]) => ({ account: '632', debit: amt, propertyId: inv.toPropertyId, usaliDept: dept, description: `Chi phí nội bộ nhận từ ${name(inv.fromPropertyId)}` })),
          { account: '5113', credit: inv.total, propertyId: inv.fromPropertyId, usaliDept: 'OOD', description: `Doanh thu nội bộ cho ${name(inv.toPropertyId)}` },
        ],
      });
      const n = await tx.icInvoice.update({ where: { id }, data: { status: 'ISSUED', glEntryId: e.id, issuedAt: new Date(), issuedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: inv.fromPropertyId, action: 'ic.issue', entity: 'ic_invoice', entityId: id, after: { invoiceNo: inv.invoiceNo, voucherNo: e.voucherNo, total: inv.total } });
      return { ...n, voucherNo: e.voucherNo };
    });
  }

  /** Huỷ: nháp thì bỏ; đã phát hành thì lập chứng từ đảo (nguồn INTERCOMPANY, ngày hôm nay). Chứng từ gốc được lập lại ở hoá đơn khác. */
  async void(id: string, dto: IcVoidDto, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      const inv = await this.load(tx, id, u);
      if (inv.status === 'VOID') throw new ConflictException('Hoá đơn đã huỷ');
      let reversal: string | null = null;
      if (inv.status === 'ISSUED' && inv.glEntryId) {
        const r = await this.ledger.reverseTx(tx, inv.glEntryId, vnDay(new Date()) as IsoDate, `huỷ hoá đơn nội bộ ${inv.invoiceNo}: ${dto.reason.trim()}`, u.username, IC_SOURCE);
        reversal = r.voucherNo;
      }
      await tx.icBilledSource.deleteMany({ where: { invoiceId: id } });
      const n = await tx.icInvoice.update({ where: { id }, data: { status: 'VOID', voidedAt: new Date(), voidedBy: u.username, voidReason: dto.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: inv.fromPropertyId, action: 'ic.void', entity: 'ic_invoice', entityId: id, before: { status: inv.status }, after: { reason: dto.reason.trim(), reversal }, sensitive: true });
      return { ...n, reversalVoucherNo: reversal };
    });
  }

  /**
   * Ma trận nội bộ trong kỳ (theo sổ cái): doanh thu nội bộ (511, bên giao) và chi phí nội bộ (632, bên nhận) từng cơ sở,
   * tổng hai bên phải bằng nhau. Kèm hoá đơn nội bộ đã phát hành theo cặp bên giao → bên nhận.
   */
  async matrix(q: IcMatrixQuery) {
    if (q.from > q.to) throw new BadRequestException('Từ ngày phải trước đến ngày');
    const lines = await this.prisma.glLine.findMany({
      where: { postingDate: { gte: toDbDate(q.from), lte: toDbDate(q.to) }, OR: [{ accountCode: { startsWith: '511' } }, { accountCode: { startsWith: '632' } }], entry: { OR: [{ source: IC_SOURCE }, { reversalOf: { source: IC_SOURCE } }] } },
      select: { accountCode: true, debit: true, credit: true, propertyId: true, entry: { select: { source: true, reversalOf: { select: { source: true } } } } },
    });
    const props = await this.prisma.property.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
    const by = new Map<string, { icRevenue: bigint; icCost: bigint }>();
    for (const l of lines) {
      if (!isInterCompanyEntry(l.entry)) continue;
      const k = l.propertyId ?? '(không gắn cơ sở)';
      const a = by.get(k) ?? by.set(k, { icRevenue: 0n, icCost: 0n }).get(k)!;
      if (l.accountCode.startsWith('511')) a.icRevenue += l.credit - l.debit;
      else a.icCost += l.debit - l.credit;
    }
    const rows = [...by].map(([pid, a]) => ({ propertyId: pid, name: props.find((p) => p.id === pid)?.name ?? pid, ...a, net: a.icRevenue - a.icCost }));
    const icRevenue = rows.reduce((s, r) => s + r.icRevenue, 0n);
    const icCost = rows.reduce((s, r) => s + r.icCost, 0n);
    const pairs = await this.prisma.icInvoice.groupBy({ by: ['fromPropertyId', 'toPropertyId'], where: { status: 'ISSUED', periodTo: { gte: toDbDate(q.from), lte: toDbDate(q.to) } }, _sum: { total: true }, _count: { _all: true } });
    return {
      from: q.from, to: q.to, rows, icRevenue, icCost, imbalance: icImbalance(icRevenue, icCost),
      pairs: pairs.map((p) => ({ from: p.fromPropertyId, to: p.toPropertyId, invoices: p._count._all, total: p._sum.total ?? 0n })),
    };
  }
}

@Controller()
export class IntercompanyController {
  constructor(private readonly svc: IntercompanyService) {}

  @Get('intercompany/rates') @Allow(FIN, 'any') @Perm('GL.INTERCOMPANY')
  rates(@Query('propertyId') pid?: string) {
    return this.svc.rates(pid);
  }

  @Post('intercompany/rates') @Allow(FIN, 'any') @Perm('GL.INTERCOMPANY')
  addRate(@Body() dto: IcRateDto, @CurrentUser() u: AuthUser) {
    return this.svc.addRate(dto, u);
  }

  @Get('intercompany/invoices') @Allow(FIN, 'any') @Perm('GL.INTERCOMPANY')
  list(@Query() q: IcListQuery, @CurrentUser() u: AuthUser) {
    return this.svc.list(q, u);
  }

  @Get('intercompany/matrix') @Allow(FIN, 'any') @Perm('GL.INTERCOMPANY')
  matrix(@Query() q: IcMatrixQuery) {
    return this.svc.matrix(q);
  }

  @Get('intercompany/invoices/:id') @Allow(FIN, 'any') @Perm('GL.INTERCOMPANY')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.get(id, u);
  }

  @Post('intercompany/invoices/generate') @Allow(FIN, 'any') @Perm('GL.INTERCOMPANY')
  generate(@Body() dto: IcGenerateDto, @CurrentUser() u: AuthUser) {
    return this.svc.generate(dto, u);
  }

  @Post('intercompany/invoices/:id/issue') @Allow(FIN, 'any') @Perm('GL.INTERCOMPANY')
  issue(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.issue(id, u);
  }

  @Post('intercompany/invoices/:id/void') @Allow(FIN, 'any') @Perm('GL.INTERCOMPANY')
  void(@Param('id', ParseUUIDPipe) id: string, @Body() dto: IcVoidDto, @CurrentUser() u: AuthUser) {
    return this.svc.void(id, dto, u);
  }
}

@Module({ controllers: [IntercompanyController], providers: [IntercompanyService] })
export class IntercompanyModule {}
