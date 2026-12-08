import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { BuyerType, EInvoiceKind as K, EInvoiceStatus as S, FolioStatus, Prisma, Role } from '@lc/db';
import { randomBytes } from 'crypto';
import { can, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { buildLines, paymentLabel, symbolFor, vatNote, type InvLine } from './build';
import type { AdjustDto, BuyerDto, CompanyDto, ReplaceDto, SeriesDto } from './dto';

const TZ_MS = 7 * 3_600_000;
const vnDay = (d: string, add = 0) => new Date(Date.parse(`${d}T00:00:00Z`) - TZ_MS + add * 86_400_000);
const webUrl = () => (process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/**
 * Hoá đơn điện tử khởi tạo từ máy tính tiền (NĐ 70/2025, NĐ 254/2026): lập cho từng giao dịch khi folio đóng
 * (trả phòng, thanh toán spa, nhà hàng). Khách không lấy thông tin thì hệ thống tự lập "Bán cho người tiêu dùng" sau
 * EINVOICE_AUTO_DELAY_MIN phút. Hoá đơn đã có mã không sửa, không huỷ: sai thì lập hoá đơn thay thế hoặc điều chỉnh.
 *
 * Nhà cung cấp: hiện có DEMO (cấp số và mã thử nghiệm trong PMS). Nhà cung cấp thật (VNPT, Viettel, MISA, BKAV…)
 * thêm bằng một lớp cài issue() và khai báo trong PROVIDERS.
 */
@Injectable()
export class EInvoiceService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('EInvoice');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    const every = +(process.env.EINVOICE_INTERVAL_MS ?? 300_000);
    if (every > 0) this.timer = setInterval(() => void this.run().catch((e) => this.log.error(e)), every);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private get delayMs() {
    return +(process.env.EINVOICE_AUTO_DELAY_MIN ?? 30) * 60_000;
  }

  // ------------------------------------------------------------ người bán, ký hiệu

  company() {
    return this.prisma.companyProfile.findUnique({ where: { id: 'company' } });
  }

  async saveCompany(dto: CompanyDto, user: AuthUser) {
    if (!can(user, [], null)) throw new ForbiddenException('Chỉ quản trị hệ thống sửa thông tin người bán');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.companyProfile.findUnique({ where: { id: 'company' } });
      const data = { name: dto.name.trim(), taxCode: dto.taxCode, address: dto.address.trim(), phone: dto.phone ?? null, email: dto.email ?? null, bankInfo: dto.bankInfo ?? null, updatedBy: user.username };
      const out = await tx.companyProfile.upsert({ where: { id: 'company' }, create: { id: 'company', ...data }, update: data });
      await this.audit.log(tx, { actor: user.username, action: 'company.update', entity: 'company_profile', entityId: 'company', before, after: out });
      return out;
    });
  }

  series() {
    return this.prisma.eInvoiceSeries.findMany({ orderBy: { propertyId: 'asc' } });
  }

  async saveSeries(propertyId: string, dto: SeriesDto, user: AuthUser) {
    if (!(await this.prisma.property.findUnique({ where: { id: propertyId } }))) throw new NotFoundException('Không có cơ sở');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.eInvoiceSeries.findUnique({ where: { propertyId } });
      const data = { suffix: dto.suffix, provider: dto.provider ?? before?.provider ?? 'DEMO', isActive: dto.isActive ?? before?.isActive ?? true, updatedBy: user.username };
      const out = await tx.eInvoiceSeries.upsert({ where: { propertyId }, create: { propertyId, ...data }, update: data });
      await this.audit.log(tx, { actor: user.username, propertyId, action: 'einvoice_series.update', entity: 'einvoice_series', entityId: propertyId, before, after: out });
      return out;
    });
  }

  // ------------------------------------------------------------ lập hoá đơn từ folio

  private async folioSource(folioId: string) {
    const f = await this.prisma.folio.findUnique({
      where: { id: folioId },
      include: {
        lines: true,
        payments: { include: { agent: { select: { name: true, taxCode: true, address: true, email: true } } } },
        reservation: { select: { code: true, guest: { select: { fullName: true, email: true } } } },
      },
    });
    if (!f) throw new NotFoundException('Không có folio');
    return f;
  }

  private build(f: Awaited<ReturnType<EInvoiceService['folioSource']>>) {
    try {
      return buildLines(f.lines);
    } catch (e) {
      throw new ConflictException((e as Error).message);
    }
  }

  /** Người mua gợi ý: folio chuyển công nợ cho đối tác có MST thì xuất cho đối tác, còn lại bán cho người tiêu dùng */
  private suggestBuyer(f: Awaited<ReturnType<EInvoiceService['folioSource']>>): BuyerDto {
    const agent = f.payments.find((p) => p.method === 'CITY_LEDGER' && p.agent?.taxCode)?.agent;
    if (agent) return { buyerType: BuyerType.BUSINESS, buyerCompany: agent.name, buyerTaxCode: agent.taxCode!, buyerAddress: agent.address ?? undefined, buyerEmail: agent.email ?? undefined };
    return { buyerType: BuyerType.CONSUMER };
  }

  private buyerData(dto: BuyerDto) {
    const t = (v?: string) => v?.trim() || null;
    if (dto.buyerType === BuyerType.BUSINESS) {
      if (!t(dto.buyerCompany) || !dto.buyerTaxCode || !t(dto.buyerAddress)) throw new BadRequestException('Xuất cho tổ chức, hộ kinh doanh cần tên đơn vị, mã số thuế và địa chỉ');
    }
    if (dto.buyerType === BuyerType.INDIVIDUAL) {
      if (!t(dto.buyerName)) throw new BadRequestException('Cần họ tên người mua');
      if (!dto.buyerIdNumber && !(dto.buyerPassport && dto.buyerNationality)) throw new BadRequestException('Cần số định danh cá nhân, hoặc số hộ chiếu kèm quốc tịch với khách nước ngoài');
    }
    const consumer = dto.buyerType === BuyerType.CONSUMER;
    return {
      buyerType: dto.buyerType,
      buyerName: consumer ? null : t(dto.buyerName),
      buyerCompany: dto.buyerType === BuyerType.BUSINESS ? t(dto.buyerCompany) : null,
      buyerTaxCode: dto.buyerType === BuyerType.BUSINESS ? dto.buyerTaxCode! : null,
      buyerAddress: consumer ? null : t(dto.buyerAddress),
      buyerIdNumber: consumer ? null : (dto.buyerIdNumber ?? null),
      buyerPassport: consumer ? null : (dto.buyerPassport?.toUpperCase() ?? null),
      buyerNationality: consumer ? null : (dto.buyerNationality ?? null),
      buyerBudgetCode: consumer ? null : (dto.buyerBudgetCode ?? null),
      buyerEmail: t(dto.buyerEmail),
    };
  }

  private async seriesFor(propertyId: string) {
    const s = await this.prisma.eInvoiceSeries.findUnique({ where: { propertyId } });
    if (!s || !s.isActive) throw new ConflictException(`Cơ sở ${propertyId} chưa bật ký hiệu hoá đơn máy tính tiền`);
    if (!(await this.company())) throw new ConflictException('Chưa nhập thông tin người bán (tên công ty, mã số thuế, địa chỉ)');
    return s;
  }

  /** Xem trước hoá đơn của folio: dòng hàng, tổng tiền, người mua gợi ý */
  async preview(folioId: string) {
    const f = await this.folioSource(folioId);
    const b = this.build(f);
    const existing = await this.prisma.eInvoice.findMany({ where: { folioId }, select: { id: true, kind: true, status: true, symbol: true, number: true }, orderBy: { createdAt: 'asc' } });
    return { folioId, label: f.label, status: f.status, reservationCode: f.reservation?.code ?? null, guest: f.reservation?.guest.fullName ?? null, ...b, paymentMethod: paymentLabel(f.payments.map((p) => p.method)), suggestedBuyer: this.suggestBuyer(f), invoices: existing };
  }

  private async create(tx: Tx, data: { propertyId: string; folioId: string | null; kind: K; relatedId?: string; template: string; symbol: string; provider: string; paymentMethod: string; lines: InvLine[]; net: bigint; vat: bigint; total: bigint; excluded?: bigint; reason?: string; auto?: boolean; actor: string } & ReturnType<EInvoiceService['buyerData']>) {
    const { lines, actor, ...rest } = data;
    return tx.eInvoice.create({
      data: { ...rest, note: vatNote(lines), lookupCode: randomBytes(10).toString('hex').toUpperCase(), createdBy: actor, lines: { create: lines.map(({ lineNo, ...l }) => ({ lineNo, ...l })) } },
    });
  }

  async issue(folioId: string, dto: BuyerDto, user: AuthUser) {
    const f = await this.folioSource(folioId);
    if (f.status !== FolioStatus.CLOSED) throw new ConflictException('Thu đủ tiền và đóng folio (trả phòng) trước khi xuất hoá đơn');
    const s = await this.seriesFor(f.propertyId);
    const b = this.build(f);
    if (b.total <= 0n) throw new ConflictException('Folio không có khoản nào phải xuất hoá đơn');
    const buyer = this.buyerData(dto);
    let inv;
    try {
      inv = await this.prisma.$transaction(async (tx) => {
        const out = await this.create(tx, { propertyId: f.propertyId, folioId, kind: K.ORIGINAL, template: s.template, symbol: symbolFor(new Date(), s.suffix), provider: s.provider, paymentMethod: paymentLabel(f.payments.map((p) => p.method)), ...b, ...buyer, actor: user.username });
        await this.audit.log(tx, { actor: user.username, propertyId: f.propertyId, action: 'einvoice.create', entity: 'einvoice', entityId: out.id, after: { folioId, buyerType: buyer.buyerType, total: b.total } });
        return out;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Folio này đã có hoá đơn. Sai thông tin thì lập hoá đơn thay thế.');
      throw e;
    }
    await this.dispatch(inv.id);
    return this.get(inv.id);
  }

  /** Lập hoá đơn thay thế (sai tên, MST, địa chỉ người mua, hoặc khách cần thông tin công ty sau khi đã xuất cho người tiêu dùng) */
  async replace(id: string, dto: ReplaceDto, user: AuthUser) {
    const o = await this.prisma.eInvoice.findUnique({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!o) throw new NotFoundException('Không có hoá đơn');
    if (o.status !== S.ISSUED) throw new ConflictException('Chỉ thay thế hoá đơn đã có mã của cơ quan thuế');
    if (o.kind === K.ADJUSTMENT) throw new ConflictException('Không thay thế hoá đơn điều chỉnh; lập điều chỉnh khác cho hoá đơn gốc');
    const open = await this.prisma.eInvoice.findFirst({ where: { relatedId: id, kind: K.REPLACEMENT, status: { in: [S.PENDING, S.FAILED] } } });
    if (open) throw new ConflictException('Đang có hoá đơn thay thế chờ cấp mã cho hoá đơn này');
    const s = await this.seriesFor(o.propertyId);
    const buyer = this.buyerData(dto);
    const lines = o.lines.map(({ lineNo, name, unit, quantity, unitPrice, net, vatBp, vat, amount }) => ({ lineNo, name, unit, quantity, unitPrice, net, vatBp, vat, amount }));
    const inv = await this.prisma.$transaction(async (tx) => {
      const out = await this.create(tx, { propertyId: o.propertyId, folioId: o.folioId, kind: K.REPLACEMENT, relatedId: id, template: s.template, symbol: symbolFor(new Date(), s.suffix), provider: s.provider, paymentMethod: o.paymentMethod, lines, net: o.net, vat: o.vat, total: o.total, excluded: o.excluded, reason: dto.reason.trim(), ...buyer, actor: user.username });
      await this.audit.log(tx, { actor: user.username, propertyId: o.propertyId, action: 'einvoice.replace', entity: 'einvoice', entityId: out.id, before: { id, symbol: o.symbol, number: o.number }, after: { reason: dto.reason, buyerType: buyer.buyerType } });
      return out;
    });
    await this.dispatch(inv.id);
    return this.get(inv.id);
  }

  /** Lập hoá đơn điều chỉnh tăng (dòng dương) hoặc giảm (dòng âm) cho hoá đơn đã có mã */
  async adjust(id: string, dto: AdjustDto, user: AuthUser) {
    const o = await this.prisma.eInvoice.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('Không có hoá đơn');
    if (o.status !== S.ISSUED || o.kind === K.ADJUSTMENT) throw new ConflictException('Chỉ điều chỉnh hoá đơn gốc hoặc thay thế đã có mã của cơ quan thuế');
    const s = await this.seriesFor(o.propertyId);
    const lines: InvLine[] = dto.lines.map((l, i) => {
      const net = BigInt(l.unitPrice) * BigInt(l.quantity);
      const vat = (net * BigInt(l.vatBp) + (net >= 0n ? 5000n : -5000n)) / 10000n;
      return { lineNo: i + 1, name: l.name.trim(), unit: l.unit?.trim() || 'Lần', quantity: l.quantity, unitPrice: BigInt(l.unitPrice), net, vatBp: l.vatBp, vat, amount: net + vat };
    });
    const net = lines.reduce((a, l) => a + l.net, 0n);
    const vat = lines.reduce((a, l) => a + l.vat, 0n);
    if (net + vat === 0n) throw new BadRequestException('Hoá đơn điều chỉnh phải làm thay đổi số tiền');
    const prior = await this.prisma.eInvoice.aggregate({ where: { relatedId: id, kind: K.ADJUSTMENT, status: S.ISSUED }, _sum: { total: true } });
    if (o.total + (prior._sum.total ?? 0n) + net + vat < 0n) throw new BadRequestException('Điều chỉnh giảm vượt quá giá trị hoá đơn');
    const buyer = { buyerType: o.buyerType, buyerName: o.buyerName, buyerCompany: o.buyerCompany, buyerTaxCode: o.buyerTaxCode, buyerAddress: o.buyerAddress, buyerIdNumber: o.buyerIdNumber, buyerPassport: o.buyerPassport, buyerNationality: o.buyerNationality, buyerBudgetCode: o.buyerBudgetCode, buyerEmail: o.buyerEmail };
    const inv = await this.prisma.$transaction(async (tx) => {
      const out = await this.create(tx, { propertyId: o.propertyId, folioId: o.folioId, kind: K.ADJUSTMENT, relatedId: id, template: s.template, symbol: symbolFor(new Date(), s.suffix), provider: s.provider, paymentMethod: o.paymentMethod, lines, net, vat, total: net + vat, reason: dto.reason.trim(), ...buyer, actor: user.username });
      await this.audit.log(tx, { actor: user.username, propertyId: o.propertyId, action: 'einvoice.adjust', entity: 'einvoice', entityId: out.id, before: { id, symbol: o.symbol, number: o.number }, after: { reason: dto.reason, net, vat } });
      return out;
    });
    await this.dispatch(inv.id);
    return this.get(inv.id);
  }

  async retry(id: string, user: AuthUser) {
    const o = await this.prisma.eInvoice.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('Không có hoá đơn');
    if (o.status !== S.FAILED) throw new ConflictException('Chỉ gửi lại hoá đơn lỗi');
    const s = await this.prisma.eInvoiceSeries.findUnique({ where: { propertyId: o.propertyId } });
    await this.prisma.$transaction(async (tx) => {
      await tx.eInvoice.update({ where: { id }, data: { status: S.PENDING, error: null, attempts: 0, provider: s?.provider ?? o.provider } });
      await this.audit.log(tx, { actor: user.username, propertyId: o.propertyId, action: 'einvoice.retry', entity: 'einvoice', entityId: id });
    });
    await this.dispatch(id);
    return this.get(id);
  }

  // ------------------------------------------------------------ gửi nhà cung cấp, cấp số, mã

  /** Cấp số và mã. DEMO: số liên tục theo ký hiệu (khoá theo ký hiệu để không trùng, không nhảy số). */
  async dispatch(id: string) {
    const inv = await this.prisma.eInvoice.findUnique({ where: { id }, include: { lines: true } });
    if (!inv || inv.status !== S.PENDING) return inv?.status;
    if (inv.provider !== 'DEMO') {
      await this.prisma.eInvoice.update({ where: { id }, data: { status: S.FAILED, attempts: { increment: 1 }, error: `Chưa kết nối nhà cung cấp hoá đơn ${inv.provider}` } });
      return S.FAILED;
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'einvoice:' + inv.template + inv.symbol}))`;
      const fresh = await tx.eInvoice.findUniqueOrThrow({ where: { id } });
      if (fresh.status !== S.PENDING) return;
      const last = await tx.eInvoice.aggregate({ where: { template: inv.template, symbol: inv.symbol }, _max: { number: true } });
      const number = (last._max.number ?? 0) + 1;
      const issuedAt = new Date();
      const code = `DEMO-M${inv.template}-${inv.symbol.slice(1, 3)}-${inv.symbol.slice(4)}${randomBytes(2).toString('hex').toUpperCase()}-${String(number).padStart(11, '0')}`;
      await tx.eInvoice.update({ where: { id }, data: { status: S.ISSUED, number, issuedAt, taxAuthorityCode: code, providerRef: `demo:${inv.symbol}:${number}`, lookupUrl: `${webUrl()}/invoice/${inv.lookupCode}`, attempts: { increment: 1 }, error: null } });
      if (inv.kind === K.REPLACEMENT && inv.relatedId) await tx.eInvoice.update({ where: { id: inv.relatedId }, data: { status: S.REPLACED } });
      await this.audit.log(tx, { propertyId: inv.propertyId, action: 'einvoice.issued', entity: 'einvoice', entityId: id, after: { symbol: inv.symbol, number, taxAuthorityCode: code } });
    });
    return S.ISSUED;
  }

  /** Tác vụ nền: tự lập hoá đơn "Bán cho người tiêu dùng" cho folio đã đóng quá hạn chờ, rồi gửi các hoá đơn đang chờ */
  async run(now = new Date(), propertyId?: string) {
    const unlock = await this.redis.tryLock('einvoice', 120_000);
    if (!unlock) return { created: 0, issued: 0, failed: 0, busy: true };
    try {
      let created = 0;
      if (await this.company()) {
        const series = await this.prisma.eInvoiceSeries.findMany({ where: { isActive: true, ...(propertyId ? { propertyId } : {}) } });
        for (const s of series) {
          const due = await this.prisma.folio.findMany({
            where: { propertyId: s.propertyId, status: FolioStatus.CLOSED, closedAt: { not: null, lte: new Date(now.getTime() - this.delayMs) }, einvoices: { none: { kind: K.ORIGINAL } } },
            select: { id: true },
            take: 200,
          });
          for (const { id } of due) {
            try {
              const f = await this.folioSource(id);
              const b = buildLines(f.lines);
              if (b.total <= 0n) continue;
              const buyer = this.buyerData(this.suggestBuyer(f));
              await this.prisma.$transaction((tx) =>
                this.create(tx, { propertyId: f.propertyId, folioId: id, kind: K.ORIGINAL, template: s.template, symbol: symbolFor(now, s.suffix), provider: s.provider, paymentMethod: paymentLabel(f.payments.map((p) => p.method)), ...b, ...buyer, auto: true, actor: 'system' }),
              );
              created++;
            } catch (e) {
              // folio có tổng âm hoặc vừa được nhân viên xuất tay: bỏ qua, nhân viên xử lý ở màn hình Hoá đơn
              if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) this.log.warn(`Folio ${id}: ${(e as Error).message}`);
            }
          }
        }
      }
      const pending = await this.prisma.eInvoice.findMany({ where: { status: S.PENDING, ...(propertyId ? { propertyId } : {}) }, select: { id: true }, orderBy: { createdAt: 'asc' }, take: 500 });
      let issued = 0;
      let failed = 0;
      for (const p of pending) {
        const st = await this.dispatch(p.id);
        if (st === S.ISSUED) issued++;
        else if (st === S.FAILED) failed++;
      }
      return { created, issued, failed };
    } finally {
      await unlock();
    }
  }

  // ------------------------------------------------------------ tra cứu

  async get(id: string) {
    const inv = await this.prisma.eInvoice.findUnique({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } }, folio: { select: { label: true, reservation: { select: { code: true } } } } } });
    if (!inv) throw new NotFoundException('Không có hoá đơn');
    const related = await this.prisma.eInvoice.findMany({ where: { OR: [{ relatedId: id }, ...(inv.relatedId ? [{ id: inv.relatedId }] : [])] }, select: { id: true, kind: true, status: true, symbol: true, number: true, total: true, reason: true, createdAt: true }, orderBy: { createdAt: 'asc' } });
    return { ...inv, related };
  }

  /** Folio đã đóng chưa có hoá đơn, kèm giờ hệ thống sẽ tự xuất cho người tiêu dùng */
  async pending(propertyId: string) {
    const rows = await this.prisma.folio.findMany({
      where: { propertyId, status: FolioStatus.CLOSED, closedAt: { not: null }, einvoices: { none: { kind: K.ORIGINAL } } },
      include: { lines: true, reservation: { select: { code: true, guest: { select: { fullName: true } } } } },
      orderBy: { closedAt: 'desc' },
      take: 100,
    });
    return rows
      .map((f) => {
        let total = 0n;
        try {
          total = buildLines(f.lines).total;
        } catch {
          total = -1n;
        }
        return { folioId: f.id, label: f.label, reservationCode: f.reservation?.code ?? null, guest: f.reservation?.guest.fullName ?? null, closedAt: f.closedAt, autoAt: new Date(f.closedAt!.getTime() + this.delayMs), total, problem: total < 0n ? 'Tổng âm sau giảm trừ, cần kế toán xem lại' : null };
      })
      .filter((r) => r.total !== 0n);
  }

  async list(propertyId: string, from: string, to: string, status?: S) {
    if (from > to) throw new BadRequestException('Khoảng ngày không hợp lệ');
    const where = { propertyId, createdAt: { gte: vnDay(from), lt: vnDay(to, 1) } };
    const [rows, byStatus] = await Promise.all([
      this.prisma.eInvoice.findMany({ where: { ...where, ...(status ? { status } : {}) }, orderBy: { createdAt: 'desc' }, take: 500 }),
      this.prisma.eInvoice.groupBy({ by: ['status'], where, _count: true }),
    ]);
    const issued = await this.prisma.eInvoice.aggregate({ where: { ...where, status: S.ISSUED }, _sum: { net: true, vat: true, total: true }, _count: true });
    return {
      propertyId, from, to,
      summary: { ...Object.fromEntries(Object.values(S).map((s) => [s, byStatus.find((b) => b.status === s)?._count ?? 0])), net: issued._sum.net ?? 0n, vat: issued._sum.vat ?? 0n, total: issued._sum.total ?? 0n },
      items: rows.map((r) => ({
        id: r.id, kind: r.kind, status: r.status, symbol: r.symbol, template: r.template, number: r.number, issuedAt: r.issuedAt, createdAt: r.createdAt, taxAuthorityCode: r.taxAuthorityCode,
        buyerType: r.buyerType, buyer: r.buyerCompany ?? r.buyerName ?? 'Người tiêu dùng', buyerTaxCode: r.buyerTaxCode, net: r.net, vat: r.vat, total: r.total, error: r.error, auto: r.auto, folioId: r.folioId, relatedId: r.relatedId, lookupUrl: r.lookupUrl,
      })),
    };
  }

  /** Bảng kê hoá đơn bán ra (đối chiếu tờ khai 01/GTGT): dòng theo thuế suất */
  async csvRows(propertyId: string, from: string, to: string) {
    const rows = await this.prisma.eInvoice.findMany({ where: { propertyId, status: { in: [S.ISSUED, S.REPLACED] }, issuedAt: { gte: vnDay(from), lt: vnDay(to, 1) } }, include: { lines: true }, orderBy: [{ symbol: 'asc' }, { number: 'asc' }] });
    const out: unknown[][] = [['Mẫu số', 'Ký hiệu', 'Số', 'Ngày lập', 'Mã CQT', 'Loại', 'Trạng thái', 'Người mua', 'MST người mua', 'Thuế suất', 'Tiền chưa thuế', 'Tiền thuế', 'Tổng thanh toán', 'Hoá đơn liên quan']];
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const r of rows) {
      const rates = new Map<number, { net: bigint; vat: bigint }>();
      for (const l of r.lines) {
        const x = rates.get(l.vatBp) ?? { net: 0n, vat: 0n };
        x.net += l.net;
        x.vat += l.vat;
        rates.set(l.vatBp, x);
      }
      const rel = r.relatedId ? byId.get(r.relatedId) : undefined;
      const day = r.issuedAt ? new Date(r.issuedAt.getTime() + TZ_MS).toISOString().slice(0, 10) : '';
      for (const [bp, x] of rates) out.push([r.template, r.symbol, r.number, day, r.taxAuthorityCode, r.kind, r.status, r.buyerCompany ?? r.buyerName ?? 'Người tiêu dùng', r.buyerTaxCode ?? '', `${bp / 100}%`, x.net, x.vat, x.net + x.vat, rel ? `${rel.symbol}-${rel.number}` : r.relatedId ?? '']);
    }
    return out;
  }

  /** Bản thể hiện cho khách tra cứu (mã tra cứu ngẫu nhiên in trên phiếu, QR) */
  async publicView(code: string) {
    if (!/^[A-F0-9]{20}$/.test(code)) throw new NotFoundException('Không tìm thấy hoá đơn');
    const inv = await this.prisma.eInvoice.findUnique({ where: { lookupCode: code }, include: { lines: { orderBy: { lineNo: 'asc' } }, folio: { select: { property: { select: { name: true, address: true } } } } } });
    if (!inv || (inv.status !== S.ISSUED && inv.status !== S.REPLACED)) throw new NotFoundException('Không tìm thấy hoá đơn');
    const [seller, related] = await Promise.all([this.company(), inv.relatedId ? this.prisma.eInvoice.findUnique({ where: { id: inv.relatedId }, select: { template: true, symbol: true, number: true, issuedAt: true } }) : null]);
    const replacedBy = inv.status === S.REPLACED ? await this.prisma.eInvoice.findFirst({ where: { relatedId: inv.id, kind: K.REPLACEMENT, status: S.ISSUED }, select: { template: true, symbol: true, number: true, lookupCode: true } }) : null;
    return {
      seller, store: inv.folio?.property ?? null,
      invoice: {
        kind: inv.kind, status: inv.status, template: inv.template, symbol: inv.symbol, number: inv.number, issuedAt: inv.issuedAt, taxAuthorityCode: inv.taxAuthorityCode, demo: inv.provider === 'DEMO',
        buyerType: inv.buyerType, buyerName: inv.buyerName, buyerCompany: inv.buyerCompany, buyerTaxCode: inv.buyerTaxCode, buyerAddress: inv.buyerAddress, buyerBudgetCode: inv.buyerBudgetCode,
        buyerIdNumber: inv.buyerIdNumber ? `********${inv.buyerIdNumber.slice(-4)}` : null, buyerPassport: inv.buyerPassport ? `****${inv.buyerPassport.slice(-3)}` : null, buyerNationality: inv.buyerNationality,
        paymentMethod: inv.paymentMethod, currency: inv.currency, net: inv.net, vat: inv.vat, total: inv.total, note: inv.note, reason: inv.reason,
        lines: inv.lines.map(({ lineNo, name, unit, quantity, unitPrice, net, vatBp, vat, amount }) => ({ lineNo, name, unit, quantity, unitPrice, net, vatBp, vat, amount })),
        related, replacedBy,
      },
    };
  }

  /** Quyền xem hoá đơn của cơ sở dùng ở controller khác (ví dụ in từ folio) */
  canIssue(user: AuthUser, propertyId: string) {
    return can(user, [Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER, Role.SPA, Role.FNB], propertyId);
  }
}
