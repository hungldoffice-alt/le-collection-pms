import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AssetStatus, Role, type Asset, type AssetDepreciation, type VoucherType } from '@lc/db';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { R } from '../auth/decorators';
import { LedgerService, type PostLine } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { EXPENSE_PREFIXES, KIND_ACCOUNTS, type AssetDto, type DisposeDto, type TransferAssetDto, type UpdateAssetDto } from './dto';
import { lastDay, monthsBetween, monthlyAmount, prevPeriod } from './period';

const ACQUIRE: Record<string, { account: string; voucher: VoucherType } | null> = {
  OPENING: null, // số dư đầu kỳ đã có trên sổ
  STOCK: null, // CCDC xuất kho: phiếu xuất kho đã ghi Nợ 242 / Có 153
  CASH: { account: '1111', voucher: 'PC' },
  BANK: { account: '1121', voucher: 'BN' },
  PAYABLE: { account: '331', voucher: 'TH' },
};
export const SRC_ASSET = 'ASSET';
export const SRC_DEP = 'DEPRECIATION';

type WithDeps = Asset & { depreciations: AssetDepreciation[] };
export type PlanLine = { assetId: string; code: string; name: string; propertyId: string; amount: bigint; skip?: string };

/**
 * Tài sản theo Smile BO: TSCĐ hữu hình/vô hình (211/213, hao mòn 2141/2143), công cụ dụng cụ và chi phí trả trước (242).
 * Khấu hao / phân bổ đường thẳng theo tháng, ghi sổ một chứng từ TH mỗi cơ sở mỗi lần chạy (Nợ TK chi phí theo bộ phận / Có 214x hoặc 242).
 * Thanh lý: Nợ 214x (luỹ kế), Nợ 811 (giá trị còn lại) / Có 211; tiền thu Nợ 111/112 / Có 711.
 */
@Injectable()
export class AssetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  private assert(u: AuthUser, propertyId: string) {
    if (!can(u, R.FINANCE, propertyId)) throw new ForbiddenException(`Bạn không có quyền tài sản tại ${propertyId}`);
  }
  /** Cơ sở người dùng được xem; null = toàn chuỗi */
  private visible(u: AuthUser): string[] | null {
    const ok = (r: Role) => r === Role.ADMIN || r === Role.VIEWER || (R.FINANCE as Role[]).includes(r);
    if (u.roles.some((r) => r.propertyId === null && ok(r.role))) return null;
    return [...new Set(u.roles.filter((r) => r.propertyId && ok(r.role)).map((r) => r.propertyId as string))];
  }
  private scope(u: AuthUser, propertyId?: string) {
    const v = this.visible(u);
    if (propertyId) {
      if (v && !v.includes(propertyId)) throw new ForbiddenException(`Bạn không xem được tài sản tại ${propertyId}`);
      return propertyId;
    }
    return v ? { in: v } : undefined;
  }

  private async assertAccount(code: string, what: string, prefixes?: string[]) {
    if (prefixes && !prefixes.some((p) => code.startsWith(p))) throw new BadRequestException(`${what} phải thuộc nhóm ${prefixes.join(', ')}`);
    const a = await this.prisma.ledgerAccount.findUnique({ where: { code } });
    if (!a?.isPostable || !a.isActive) throw new BadRequestException(`${what}: TK ${code} không có hoặc là tài khoản tổng hợp`);
  }

  private async assertRoom(roomId: string, propertyId: string) {
    const r = await this.prisma.room.findUnique({ where: { id: roomId }, select: { propertyId: true } });
    if (!r || r.propertyId !== propertyId) throw new BadRequestException('Phòng không thuộc cơ sở của tài sản');
  }

  private view(a: WithDeps) {
    const posted = a.depreciations.reduce((s, d) => s + d.amount, 0n);
    const accum = a.openingAccum + posted;
    const last = a.depreciations.map((d) => d.period).sort().at(-1) ?? null;
    return { ...a, acquiredOn: fromDbDate(a.acquiredOn), disposedOn: a.disposedOn ? fromDbDate(a.disposedOn) : null, warrantyExpiresAt: a.warrantyExpiresAt ? fromDbDate(a.warrantyExpiresAt) : null, accumulated: accum, bookValue: a.cost - accum, monthsPosted: a.depreciations.length, lastPeriod: last, depreciations: undefined };
  }

  async list(u: AuthUser, q: { propertyId?: string; status?: AssetStatus; kind?: string }) {
    const rows = await this.prisma.asset.findMany({
      where: { propertyId: this.scope(u, q.propertyId), status: q.status, kind: q.kind as Asset['kind'] | undefined },
      include: { depreciations: true },
      orderBy: [{ propertyId: 'asc' }, { code: 'asc' }],
    });
    return rows.map((a) => this.view(a));
  }

  async get(u: AuthUser, id: string) {
    const a = await this.prisma.asset.findUnique({ where: { id }, include: { depreciations: { orderBy: { period: 'asc' } } } });
    if (!a) throw new NotFoundException('Không có tài sản');
    this.scope(u, a.propertyId);
    const entries = await this.prisma.glEntry.findMany({ where: { id: { in: [a.acquireEntryId, a.disposeEntryId, ...a.depreciations.map((d) => d.glEntryId)].filter((x): x is string => !!x) } }, select: { id: true, voucherNo: true } });
    const no = new Map(entries.map((e) => [e.id, e.voucherNo]));
    return {
      ...this.view(a),
      acquireVoucher: a.acquireEntryId ? no.get(a.acquireEntryId) : null,
      disposeVoucher: a.disposeEntryId ? no.get(a.disposeEntryId) : null,
      schedule: a.depreciations.map((d) => ({ period: d.period, amount: d.amount, voucherNo: no.get(d.glEntryId) ?? null })),
    };
  }

  async create(dto: AssetDto, u: AuthUser) {
    this.assert(u, dto.propertyId);
    if (await this.prisma.asset.findUnique({ where: { code: dto.code } })) throw new ConflictException(`Mã tài sản ${dto.code} đã có`);
    const def = KIND_ACCOUNTS[dto.kind];
    const assetAccount = dto.assetAccount ?? def.asset;
    const accumAccount = def.accum ? (dto.accumAccount ?? def.accum) : null;
    if (!assetAccount.startsWith(def.asset)) throw new BadRequestException(`TK nguyên giá của loại ${dto.kind} phải thuộc ${def.asset}`);
    if (def.accum && accumAccount && !accumAccount.startsWith(def.accum)) throw new BadRequestException(`TK hao mòn phải thuộc ${def.accum}`);
    await this.assertAccount(assetAccount, 'TK nguyên giá');
    if (accumAccount) await this.assertAccount(accumAccount, 'TK hao mòn');
    await this.assertAccount(dto.expenseAccount, 'TK chi phí', EXPENSE_PREFIXES);
    const cost = BigInt(dto.cost);
    const vat = BigInt(dto.vat ?? '0');
    const openingAccum = BigInt(dto.openingAccum ?? '0');
    if (cost <= 0n) throw new BadRequestException('Nguyên giá phải lớn hơn 0');
    if (openingAccum > cost) throw new BadRequestException('Hao mòn luỹ kế đầu kỳ không vượt nguyên giá');
    if (openingAccum > 0n && dto.source !== 'OPENING') throw new BadRequestException('Chỉ tài sản đưa vào sổ đầu kỳ (OPENING) mới có hao mòn luỹ kế đầu kỳ');
    const acq = ACQUIRE[dto.source];
    if (vat > 0n && !acq) throw new BadRequestException('Thuế GTGT chỉ ghi khi mua mới (tiền mặt, ngân hàng, ghi nợ NCC)');
    let supplierName: string | null = null;
    if (dto.source === 'PAYABLE') {
      if (!dto.supplierId) throw new BadRequestException('Ghi nợ nhà cung cấp cần chọn nhà cung cấp');
      const s = await this.prisma.supplier.findUnique({ where: { id: dto.supplierId } });
      if (!s) throw new BadRequestException('Không có nhà cung cấp');
      supplierName = s.name;
    }
    const acquiredOn = dto.acquiredOn.slice(0, 10) as IsoDate;
    const startMonth = dto.startMonth ?? acquiredOn.slice(0, 7);
    if (startMonth < acquiredOn.slice(0, 7) && dto.source !== 'OPENING') throw new BadRequestException('Tháng bắt đầu khấu hao không trước tháng mua');
    if (dto.roomId) await this.assertRoom(dto.roomId, dto.propertyId);

    return this.prisma.$transaction(async (tx) => {
      const a = await tx.asset.create({
        data: {
          code: dto.code,
          name: dto.name,
          kind: dto.kind,
          propertyId: dto.propertyId,
          usaliDept: dto.usaliDept ?? null,
          location: dto.location ?? null,
          assetAccount,
          accumAccount,
          expenseAccount: dto.expenseAccount,
          cost,
          openingAccum,
          months: dto.months,
          startMonth,
          acquiredOn: toDbDate(acquiredOn),
          source: dto.source,
          supplierId: dto.supplierId ?? null,
          status: openingAccum === cost ? AssetStatus.FULLY_DEPRECIATED : AssetStatus.ACTIVE,
          note: dto.note ?? null,
          category: dto.category ?? null,
          roomId: dto.roomId ?? null,
          serialNo: dto.serialNo?.trim() || null,
          warrantyExpiresAt: dto.warrantyExpiresAt ? toDbDate(dto.warrantyExpiresAt.slice(0, 10) as IsoDate) : null,
          isCritical: dto.isCritical ?? false,
          equipmentType: dto.equipmentType ?? null,
          serviceIntervalDays: dto.serviceIntervalDays ?? 90,
          lastServicedAt: dto.lastServicedAt ? toDbDate(dto.lastServicedAt.slice(0, 10) as IsoDate) : null,
          createdBy: u.username,
        },
      });
      let voucherNo: string | null = null;
      if (acq) {
        const credit: PostLine = { account: acq.account, credit: cost + vat, description: `${a.code} ${a.name}` };
        if (dto.source === 'PAYABLE') Object.assign(credit, { partnerType: 'SUPPLIER', partnerId: dto.supplierId });
        const e = await this.ledger.postTx(tx, {
          voucherType: acq.voucher,
          postingDate: acquiredOn,
          propertyId: a.propertyId,
          description: `Mua tài sản ${a.code}: ${a.name}`,
          counterparty: supplierName,
          source: SRC_ASSET,
          sourceRef: `ASSET:${a.id}`,
          actor: u.username,
          lines: [{ account: assetAccount, debit: cost, description: `${a.code} ${a.name}`, usaliDept: a.usaliDept }, ...(vat > 0n ? [{ account: '1331', debit: vat, description: `Thuế GTGT ${a.code}` }] : []), credit],
        });
        voucherNo = e.voucherNo;
        await tx.asset.update({ where: { id: a.id }, data: { acquireEntryId: e.id } });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'asset.create', entity: 'asset', entityId: a.id, after: { ...a, voucherNo } });
      return { ...a, voucherNo };
    });
  }

  async update(id: string, dto: UpdateAssetDto, u: AuthUser) {
    const a = await this.prisma.asset.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không có tài sản');
    this.assert(u, a.propertyId);
    if (dto.expenseAccount) await this.assertAccount(dto.expenseAccount, 'TK chi phí', EXPENSE_PREFIXES);
    if (dto.roomId) await this.assertRoom(dto.roomId, a.propertyId);
    const { warrantyExpiresAt, lastServicedAt, ...rest } = dto;
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.asset.update({ where: { id }, data: { ...rest, ...(warrantyExpiresAt !== undefined ? { warrantyExpiresAt: warrantyExpiresAt ? toDbDate(warrantyExpiresAt.slice(0, 10) as IsoDate) : null } : {}), ...(lastServicedAt !== undefined ? { lastServicedAt: lastServicedAt ? toDbDate(lastServicedAt.slice(0, 10) as IsoDate) : null } : {}) } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'asset.update', entity: 'asset', entityId: id, before: a, after: n });
      return n;
    });
  }

  // ------------------------------------------------------------ khấu hao / phân bổ

  /** Số khấu hao của một tài sản trong kỳ, hoặc lý do bỏ qua */
  private planOne(a: WithDeps, period: string): PlanLine {
    const base = { assetId: a.id, code: a.code, name: a.name, propertyId: a.propertyId, amount: 0n };
    if (a.status === AssetStatus.DISPOSED) return { ...base, skip: 'đã thanh lý' };
    if (period < a.startMonth) return { ...base, skip: `bắt đầu từ ${a.startMonth}` };
    if (a.depreciations.some((d) => d.period === period)) return { ...base, skip: 'đã ghi kỳ này' };
    if (a.depreciations.some((d) => d.period > period)) return { ...base, skip: 'đã ghi kỳ sau' };
    const remaining = a.cost - a.openingAccum - a.depreciations.reduce((s, d) => s + d.amount, 0n);
    if (remaining <= 0n) return { ...base, skip: 'đã hết giá trị' };
    const idx = monthsBetween(a.startMonth, period);
    if (a.depreciations.length < idx) return { ...base, skip: `chưa ghi kỳ ${prevPeriod(period)}` };
    const amount = monthlyAmount(a.cost, a.openingAccum, a.months, idx, remaining);
    return amount > 0n ? { ...base, amount } : { ...base, skip: 'số tiền tháng bằng 0' };
  }

  async preview(u: AuthUser, period: string, propertyId?: string) {
    const assets = await this.prisma.asset.findMany({ where: { propertyId: this.scope(u, propertyId), status: { not: AssetStatus.DISPOSED } }, include: { depreciations: true }, orderBy: [{ propertyId: 'asc' }, { code: 'asc' }] });
    const lines = assets.map((a) => this.planOne(a, period));
    return { period, postingDate: lastDay(period), total: lines.reduce((s, l) => s + l.amount, 0n), lines };
  }

  /** Ghi khấu hao / phân bổ kỳ: mỗi cơ sở một chứng từ TH vào ngày cuối tháng. Chạy lại chỉ ghi các tài sản còn thiếu. */
  async run(u: AuthUser, period: string, propertyId?: string) {
    const props = propertyId ? [propertyId] : (await this.prisma.asset.findMany({ where: { propertyId: this.scope(u), status: { not: AssetStatus.DISPOSED } }, distinct: ['propertyId'], select: { propertyId: true } })).map((p) => p.propertyId);
    for (const p of props) this.assert(u, p);
    const date = lastDay(period);
    const out: { propertyId: string; voucherNo: string | null; total: bigint; assets: number; skipped: PlanLine[] }[] = [];
    for (const pid of props) {
      const r = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'dep:' + pid}))`;
        const assets = await tx.asset.findMany({ where: { propertyId: pid, status: { not: AssetStatus.DISPOSED } }, include: { depreciations: true }, orderBy: { code: 'asc' } });
        const plan = assets.map((a) => ({ a, l: this.planOne(a, period) }));
        const todo = plan.filter((x) => x.l.amount > 0n);
        const skipped = plan.filter((x) => x.l.amount === 0n && x.l.skip !== 'đã ghi kỳ này' && x.l.skip !== `bắt đầu từ ${x.a.startMonth}` && x.l.skip !== 'đã hết giá trị').map((x) => x.l);
        if (!todo.length) return { propertyId: pid, voucherNo: null, total: 0n, assets: 0, skipped };
        const n = await tx.glEntry.count({ where: { sourceRef: { startsWith: `DEP:${pid}:${period}:` } } });
        const lines: PostLine[] = [];
        for (const { a, l } of todo) {
          const d = `${a.kind === 'TOOL' || a.kind === 'PREPAID' ? 'Phân bổ' : 'Khấu hao'} ${period} ${a.code} ${a.name}`;
          lines.push({ account: a.expenseAccount, debit: l.amount, description: d, usaliDept: a.usaliDept });
          lines.push({ account: a.accumAccount ?? a.assetAccount, credit: l.amount, description: d });
        }
        const total = todo.reduce((s, x) => s + x.l.amount, 0n);
        const e = await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: date, propertyId: pid, description: `Khấu hao, phân bổ tháng ${period.slice(5)}/${period.slice(0, 4)}`, source: SRC_DEP, sourceRef: `DEP:${pid}:${period}:${n + 1}`, actor: u.username, lines });
        await tx.assetDepreciation.createMany({ data: todo.map(({ a, l }) => ({ assetId: a.id, period, amount: l.amount, glEntryId: e.id })) });
        for (const { a, l } of todo) {
          const left = a.cost - a.openingAccum - a.depreciations.reduce((s, d) => s + d.amount, 0n) - l.amount;
          if (left === 0n) await tx.asset.update({ where: { id: a.id }, data: { status: AssetStatus.FULLY_DEPRECIATED } });
        }
        await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'asset.depreciation.run', entity: 'gl_entry', entityId: e.id, after: { period, total, assets: todo.length, voucherNo: e.voucherNo } });
        return { propertyId: pid, voucherNo: e.voucherNo, total, assets: todo.length, skipped };
      });
      out.push(r);
    }
    return { period, postingDate: date, runs: out };
  }

  async runs(u: AuthUser, propertyId?: string) {
    const es = await this.prisma.glEntry.findMany({
      where: { source: SRC_DEP, reversalOfId: null, propertyId: this.scope(u, propertyId) },
      include: { lines: { select: { debit: true } }, reversedBy: { select: { voucherNo: true } } },
      orderBy: [{ postingDate: 'desc' }, { voucherNo: 'desc' }],
      take: 200,
    });
    return es.map((e) => ({ id: e.id, voucherNo: e.voucherNo, propertyId: e.propertyId, postingDate: fromDbDate(e.postingDate), period: e.sourceRef?.split(':')[2] ?? null, total: e.lines.reduce((s, l) => s + l.debit, 0n), reversedBy: e.reversedBy?.voucherNo ?? null, createdBy: e.createdBy }));
  }

  /** Huỷ một lần chạy: lập chứng từ đảo, xoá dòng khấu hao để chạy lại. Chặn nếu tài sản đã ghi kỳ sau hoặc đã thanh lý. */
  async reverseRun(u: AuthUser, entryId: string, date: string, reason: string) {
    const e = await this.prisma.glEntry.findUnique({ where: { id: entryId }, include: { reversedBy: true } });
    if (!e || e.source !== SRC_DEP || e.reversalOfId) throw new NotFoundException('Không có lần chạy khấu hao này');
    if (e.reversedBy) throw new ConflictException(`Đã huỷ bằng ${e.reversedBy.voucherNo}`);
    this.assert(u, e.propertyId as string);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'dep:' + e.propertyId}))`;
      const rows = await tx.assetDepreciation.findMany({ where: { glEntryId: entryId }, include: { asset: { include: { depreciations: true } } } });
      for (const r of rows) {
        if (r.asset.status === AssetStatus.DISPOSED) throw new ConflictException(`Tài sản ${r.asset.code} đã thanh lý`);
        if (r.asset.depreciations.some((d) => d.period > r.period)) throw new ConflictException(`Tài sản ${r.asset.code} đã ghi kỳ sau ${r.period}: huỷ kỳ sau trước`);
      }
      const rev = await this.ledger.reverseTx(tx, entryId, date.slice(0, 10) as IsoDate, `huỷ khấu hao: ${reason}`, u.username, SRC_DEP);
      await tx.assetDepreciation.deleteMany({ where: { glEntryId: entryId } });
      await tx.asset.updateMany({ where: { id: { in: rows.map((r) => r.assetId) }, status: AssetStatus.FULLY_DEPRECIATED }, data: { status: AssetStatus.ACTIVE } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId ?? undefined, action: 'asset.depreciation.reverse', entity: 'gl_entry', entityId: entryId, after: { reversal: rev.voucherNo, reason, assets: rows.length } });
      return { reversal: rev.voucherNo, assets: rows.length };
    });
  }

  // ------------------------------------------------------------ thanh lý

  async dispose(u: AuthUser, id: string, dto: DisposeDto) {
    const date = dto.date.slice(0, 10) as IsoDate;
    const proceeds = BigInt(dto.proceeds ?? '0');
    if (proceeds > 0n && !dto.proceedsMethod) throw new BadRequestException('Có tiền thu thanh lý thì chọn tiền mặt hoặc ngân hàng');
    const pre = await this.prisma.asset.findUnique({ where: { id } });
    if (!pre) throw new NotFoundException('Không có tài sản');
    this.assert(u, pre.propertyId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'dep:' + pre.propertyId}))`;
      const a = await tx.asset.findUniqueOrThrow({ where: { id }, include: { depreciations: true } });
      if (a.status === AssetStatus.DISPOSED) throw new ConflictException('Tài sản đã thanh lý');
      if (date < fromDbDate(a.acquiredOn)) throw new BadRequestException('Ngày thanh lý trước ngày mua');
      const late = a.depreciations.find((d) => d.period > date.slice(0, 7));
      if (late) throw new ConflictException(`Đã ghi khấu hao kỳ ${late.period} sau ngày thanh lý: huỷ lần chạy đó trước`);
      const accum = a.openingAccum + a.depreciations.reduce((s, d) => s + d.amount, 0n);
      const nbv = a.cost - accum;
      const d = `Thanh lý ${a.code} ${a.name}`;
      const lines: PostLine[] = [];
      if (a.accumAccount) {
        lines.push({ account: a.accumAccount, debit: accum, description: d });
        lines.push({ account: '811', debit: nbv, description: d, usaliDept: a.usaliDept });
        lines.push({ account: a.assetAccount, credit: a.cost, description: d });
      } else {
        lines.push({ account: '811', debit: nbv, description: d, usaliDept: a.usaliDept });
        lines.push({ account: a.assetAccount, credit: nbv, description: d });
      }
      if (proceeds > 0n) {
        lines.push({ account: dto.proceedsMethod === 'BANK' ? '1121' : '1111', debit: proceeds, description: `Thu thanh lý ${a.code}` });
        lines.push({ account: '711', credit: proceeds, description: `Thu thanh lý ${a.code}` });
      }
      let entryId: string | null = null;
      let voucherNo: string | null = null;
      if (lines.some((l) => (l.debit ?? 0n) > 0n || (l.credit ?? 0n) > 0n)) {
        const e = await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: date, propertyId: a.propertyId, description: `${d}: ${dto.reason}`, source: SRC_ASSET, sourceRef: `DISPOSE:${a.id}`, actor: u.username, lines });
        entryId = e.id;
        voucherNo = e.voucherNo;
      }
      const n = await tx.asset.update({ where: { id }, data: { status: AssetStatus.DISPOSED, disposedOn: toDbDate(date), disposeEntryId: entryId } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'asset.dispose', entity: 'asset', entityId: id, before: { status: a.status }, after: { status: n.status, date, nbv, proceeds, reason: dto.reason, voucherNo } });
      return { ...n, bookValue: nbv, voucherNo };
    });
  }

  /**
   * Phase 53: chuyển tài sản sang cơ sở khác cùng công ty. Bút toán chuyển nguyên giá và hao mòn luỹ kế theo cơ sở
   * (cùng tài khoản, khác cơ sở); khấu hao các kỳ sau ghi cho cơ sở mới. Cần quyền kế toán ở cả hai cơ sở; nhật ký.
   */
  async transfer(u: AuthUser, id: string, dto: TransferAssetDto) {
    const date = dto.date.slice(0, 10) as IsoDate;
    const pre = await this.prisma.asset.findUnique({ where: { id } });
    if (!pre) throw new NotFoundException('Không có tài sản');
    this.assert(u, pre.propertyId);
    this.assert(u, dto.toPropertyId);
    if (pre.propertyId === dto.toPropertyId) throw new BadRequestException('Cơ sở nhận phải khác cơ sở hiện tại');
    if (!(await this.prisma.property.findUnique({ where: { id: dto.toPropertyId }, select: { id: true } }))) throw new BadRequestException('Không có cơ sở nhận');
    if (dto.roomId) await this.assertRoom(dto.roomId, dto.toPropertyId);
    return this.prisma.$transaction(async (tx) => {
      for (const pid of [pre.propertyId, dto.toPropertyId].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'dep:' + pid}))`;
      const a = await tx.asset.findUniqueOrThrow({ where: { id }, include: { depreciations: true } });
      if (a.propertyId !== pre.propertyId) throw new ConflictException('Tài sản vừa được chuyển');
      if (a.status === AssetStatus.DISPOSED) throw new ConflictException('Tài sản đã thanh lý');
      if (date < fromDbDate(a.acquiredOn)) throw new BadRequestException('Ngày chuyển trước ngày mua');
      const late = a.depreciations.find((d) => d.period >= date.slice(0, 7));
      if (late) throw new ConflictException(`Đã ghi khấu hao kỳ ${late.period} ở cơ sở cũ: chuyển từ tháng sau hoặc huỷ lần chạy đó`);
      const accum = a.openingAccum + a.depreciations.reduce((s, d) => s + d.amount, 0n);
      const d = `Chuyển ${a.code} ${a.name}: ${a.propertyId} → ${dto.toPropertyId}`;
      // Có TK hao mòn: chuyển nguyên giá và hao mòn; công cụ / trả trước (242): chuyển giá trị còn lại
      const lines: PostLine[] = a.accumAccount
        ? [
            { account: a.assetAccount, debit: a.cost, description: d, propertyId: dto.toPropertyId },
            { account: a.assetAccount, credit: a.cost, description: d, propertyId: a.propertyId },
            ...(accum > 0n ? [{ account: a.accumAccount, debit: accum, description: d, propertyId: a.propertyId }, { account: a.accumAccount, credit: accum, description: d, propertyId: dto.toPropertyId }] : []),
          ]
        : [
            { account: a.assetAccount, debit: a.cost - accum, description: d, propertyId: dto.toPropertyId },
            { account: a.assetAccount, credit: a.cost - accum, description: d, propertyId: a.propertyId },
          ];
      let entryId: string | null = null;
      let voucherNo: string | null = null;
      if (lines.some((l) => (l.debit ?? 0n) > 0n)) {
        const e = await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: date, propertyId: dto.toPropertyId, description: `${d}: ${dto.reason}`, source: SRC_ASSET, sourceRef: `TRANSFER:${a.id}:${date}`, actor: u.username, lines });
        entryId = e.id;
        voucherNo = e.voucherNo;
      }
      const t = await tx.assetTransfer.create({ data: { assetId: a.id, fromPropertyId: a.propertyId, toPropertyId: dto.toPropertyId, transferDate: toDbDate(date), cost: a.cost, accumulated: accum, glEntryId: entryId, reason: dto.reason.trim(), createdBy: u.username } });
      const n = await tx.asset.update({ where: { id }, data: { propertyId: dto.toPropertyId, roomId: dto.roomId ?? null } });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.toPropertyId, action: 'asset.transfer', entity: 'asset', entityId: id, before: { propertyId: a.propertyId, roomId: a.roomId }, after: { propertyId: n.propertyId, roomId: n.roomId, date, reason: dto.reason, voucherNo, transferId: t.id }, sensitive: true });
      return { ...n, voucherNo, accumulated: accum, bookValue: a.cost - accum };
    });
  }
}
