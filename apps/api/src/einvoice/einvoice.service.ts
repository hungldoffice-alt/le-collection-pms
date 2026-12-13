import { runsBackground } from '../common/runtime-role';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { BuyerType, EInvoiceKind as K, EInvoiceStatus as S, FolioStatus, Prisma, Role } from '@lc/db';
import { createHash, randomBytes } from 'crypto';
import { einvoiceSla, fmtDateTime, type EInvoiceTaxCategory } from '@lc/shared';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { can, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { legalEntityFor } from '../common/legal-entity';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { EmailProvider } from '../messaging/providers';
import { shadowObserve } from '../common/shadow-run';
import { RedisService } from '../redis/redis.service';
import { buildLines, paymentLabel, symbolFor, vatNote, type InvLine } from './build';
import type { AdjustDto, BuyerDto, CompanyDto, ReplaceDto, SeriesDto } from './dto';
import { changeXml, publishXml, VnptClient, vnptConfig, VnptTransportError, type VnptInvoice, type VnptResult } from './providers/vnpt';
import { vndWords } from './words';

const TZ_MS = 7 * 3_600_000;
const vnDay = (d: string, add = 0) => new Date(Date.parse(`${d}T00:00:00Z`) - TZ_MS + add * 86_400_000);
const webUrl = () => (process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/**
 * Hoá đơn điện tử khởi tạo từ máy tính tiền (NĐ 70/2025, NĐ 254/2026): lập cho từng giao dịch khi folio đóng
 * (trả phòng, thanh toán spa, nhà hàng). Khách không lấy thông tin thì hệ thống tự lập "Bán cho người tiêu dùng" sau
 * EINVOICE_AUTO_DELAY_MIN phút. Hoá đơn đã có mã không sửa, không huỷ: sai thì lập hoá đơn thay thế hoặc điều chỉnh.
 *
 * Nhà cung cấp theo từng cơ sở: DEMO (cấp số và mã thử nghiệm trong PMS) hoặc VNPT (providers/vnpt.ts, cấu hình VNPT_* trong .env).
 * Hoá đơn có email người mua được gửi cho khách sau khi có số (kèm PDF của VNPT nếu lấy được).
 */
@Injectable()
export class EInvoiceService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('EInvoice');
  private timer?: NodeJS.Timeout;
  private readonly mailer = new EmailProvider();
  /** Số lần gửi VNPT tối đa khi lỗi mạng trước khi chuyển "Lỗi" để nhân viên xem */
  private static readonly MAX_ATTEMPTS = 5;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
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

  /** Tiêu đề chuẩn cho bản in, file tải về. */
  async printHeader(propertyId: string | null) {
    const [c, p, le] = await Promise.all([
      this.prisma.companyProfile.findUnique({ where: { id: 'company' }, select: { name: true, nameEn: true, taxCode: true, address: true, phone: true, email: true, website: true } }),
      propertyId ? this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true, name: true, address: true } }) : Promise.resolve(null),
      legalEntityFor(this.prisma, propertyId),
    ]);
    // Phase 56: cơ sở thuộc pháp nhân riêng in tên, MST, địa chỉ của pháp nhân đó
    if (le.organizationId) return { company: { name: le.name, nameEn: null, taxCode: le.taxCode, address: le.address, phone: le.phone, email: le.email, website: null }, property: p, logoPath: le.logoPath };
    return { company: c ?? { name: 'Le Collection', nameEn: null, taxCode: '', address: '', phone: null, email: null, website: null }, property: p };
  }

  async saveCompany(dto: CompanyDto, user: AuthUser) {
    if (!can(user, [], null)) throw new ForbiddenException('Chỉ quản trị hệ thống sửa thông tin người bán');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.companyProfile.findUnique({ where: { id: 'company' } });
      // Trường pháp nhân: không gửi = giữ nguyên, gửi chuỗi rỗng = xoá
      const t = (v?: string) => (v === undefined ? undefined : v.trim() || null);
      const d = (v?: string) => (v === undefined ? undefined : v ? new Date(`${v}T00:00:00Z`) : null);
      const data = {
        name: dto.name.trim(), taxCode: dto.taxCode, address: dto.address.trim(), phone: dto.phone ?? null, email: dto.email ?? null, bankInfo: dto.bankInfo ?? null,
        nameEn: t(dto.nameEn), shortName: t(dto.shortName), website: t(dto.website), legalRep: t(dto.legalRep), legalRepTitle: t(dto.legalRepTitle),
        charterCapital: dto.charterCapital === undefined ? undefined : dto.charterCapital ? BigInt(dto.charterCapital) : null, regAuthority: t(dto.regAuthority),
        regFirstDate: d(dto.regFirstDate), regChangeNo: dto.regChangeNo, regChangeDate: d(dto.regChangeDate),
        updatedBy: user.username,
      };
      const out = await tx.companyProfile.upsert({ where: { id: 'company' }, create: { id: 'company', ...data }, update: data });
      await this.audit.log(tx, { actor: user.username, action: 'company.update', entity: 'company_profile', entityId: 'company', before, after: out });
      return out;
    });
  }

  async series() {
    const rows = await this.prisma.eInvoiceSeries.findMany({ orderBy: { propertyId: 'asc' } });
    const vnptConfigured = !!vnptConfig();
    return rows.map((r) => ({ ...r, vnptConfigured }));
  }

  async saveSeries(propertyId: string, dto: SeriesDto, user: AuthUser) {
    if (!(await this.prisma.property.findUnique({ where: { id: propertyId } }))) throw new NotFoundException('Không có cơ sở');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.eInvoiceSeries.findUnique({ where: { propertyId } });
      const provider = dto.provider ?? before?.provider ?? 'DEMO';
      if (provider === 'VNPT' && before?.provider !== 'VNPT' && !vnptConfig()) throw new BadRequestException('Chưa cấu hình kết nối VNPT (VNPT_URL, VNPT_ACCOUNT, VNPT_ACPASS, VNPT_USERNAME, VNPT_PASSWORD trong .env của API)');
      const providerPattern = dto.providerPattern !== undefined ? dto.providerPattern.trim() || null : (before?.providerPattern ?? null);
      const data = { suffix: dto.suffix, provider, providerPattern, isActive: dto.isActive ?? before?.isActive ?? true, updatedBy: user.username };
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
      const out = buildLines(f.lines);
      shadowObserve('einvoice-lines', f.lines, out); // Phase 104: bộ tách dòng / thuế mới chạy song song nếu bật
      return out;
    } catch (e) {
      throw new ConflictException((e as Error).message);
    }
  }

  /** Người mua gợi ý: folio chuyển công nợ cho đối tác có MST thì xuất cho đối tác, còn lại bán cho người tiêu dùng */
  private suggestBuyer(f: Awaited<ReturnType<EInvoiceService['folioSource']>>): BuyerDto {
    const agent = f.payments.find((p) => p.method === 'CITY_LEDGER' && p.agent?.taxCode)?.agent;
    if (agent) return { buyerType: BuyerType.BUSINESS, buyerCompany: agent.name, buyerTaxCode: agent.taxCode!, buyerAddress: agent.address ?? undefined, buyerEmail: agent.email ?? undefined };
    // Khách không lấy thông tin vẫn nhận bản hoá đơn qua email đã để lại khi đặt phòng
    return { buyerType: BuyerType.CONSUMER, buyerEmail: f.reservation?.guest.email ?? undefined };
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
    // Phase 56: cơ sở thuộc pháp nhân riêng phải có tài khoản hoá đơn của pháp nhân đó, không xuất dưới MST công ty chính
    const le = await legalEntityFor(this.prisma, propertyId);
    if (le.organizationId && !le.einvoiceReady) throw new ConflictException(`Cơ sở thuộc pháp nhân ${le.name} (MST ${le.taxCode}) chưa bật hoá đơn điện tử riêng: không xuất hoá đơn dưới MST công ty chính`);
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
    await this.emailIfDue(inv.id);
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
    const lines = o.lines.map(({ lineNo, name, unit, quantity, unitPrice, net, vatBp, vat, amount, taxCategory }) => ({ lineNo, name, unit, quantity, unitPrice, net, vatBp, vat, amount, taxCategory: (taxCategory ?? 'OTHER_SERVICES') as EInvoiceTaxCategory }));
    const inv = await this.prisma.$transaction(async (tx) => {
      const out = await this.create(tx, { propertyId: o.propertyId, folioId: o.folioId, kind: K.REPLACEMENT, relatedId: id, template: s.template, symbol: symbolFor(new Date(), s.suffix), provider: s.provider, paymentMethod: o.paymentMethod, lines, net: o.net, vat: o.vat, total: o.total, excluded: o.excluded, reason: dto.reason.trim(), ...buyer, actor: user.username });
      await this.audit.log(tx, { actor: user.username, propertyId: o.propertyId, action: 'einvoice.replace', entity: 'einvoice', entityId: out.id, before: { id, symbol: o.symbol, number: o.number }, after: { reason: dto.reason, buyerType: buyer.buyerType } });
      return out;
    });
    await this.dispatch(inv.id);
    await this.emailIfDue(inv.id);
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
      return { lineNo: i + 1, name: l.name.trim(), unit: l.unit?.trim() || 'Lần', quantity: l.quantity, unitPrice: BigInt(l.unitPrice), net, vatBp: l.vatBp, vat, amount: net + vat, taxCategory: (l.taxCategory ?? 'OTHER_SERVICES') as EInvoiceTaxCategory };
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
    await this.emailIfDue(inv.id);
    return this.get(inv.id);
  }

  async retry(id: string, user: AuthUser) {
    const o = await this.prisma.eInvoice.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('Không có hoá đơn');
    if (o.status !== S.FAILED) throw new ConflictException('Chỉ gửi lại hoá đơn lỗi');
    const s = await this.prisma.eInvoiceSeries.findUnique({ where: { propertyId: o.propertyId } });
    await this.prisma.$transaction(async (tx) => {
      // Đã gửi VNPT ít nhất một lần thì giữ VNPT: lần gửi lại sẽ hỏi VNPT trước để không phát hành trùng
      const provider = o.providerRef?.startsWith('vnpt:') ? o.provider : (s?.provider ?? o.provider);
      await tx.eInvoice.update({ where: { id }, data: { status: S.PENDING, error: null, attempts: 0, provider } });
      await this.audit.log(tx, { actor: user.username, propertyId: o.propertyId, action: 'einvoice.retry', entity: 'einvoice', entityId: id });
    });
    await this.dispatch(id);
    await this.emailIfDue(id);
    return this.get(id);
  }

  // ------------------------------------------------------------ gửi nhà cung cấp, cấp số, mã

  /** Gửi hoá đơn đang chờ cho nhà cung cấp để cấp số (DEMO cấp ngay trong PMS, VNPT qua web service) */
  async dispatch(id: string) {
    const inv = await this.prisma.eInvoice.findUnique({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!inv || inv.status !== S.PENDING) return inv?.status;
    if (inv.provider === 'DEMO') return this.dispatchDemo(inv);
    if (inv.provider === 'VNPT') return this.dispatchVnpt(inv);
    await this.prisma.eInvoice.update({ where: { id }, data: { status: S.FAILED, attempts: { increment: 1 }, error: `Chưa kết nối nhà cung cấp hoá đơn ${inv.provider}` } });
    return S.FAILED;
  }

  /** DEMO: số liên tục theo ký hiệu (khoá theo ký hiệu để không trùng, không nhảy số) */
  private async dispatchDemo(inv: NonNullable<Awaited<ReturnType<EInvoiceService['loadForSend']>>>) {
    const id = inv.id;
    // Phase 93: chế độ thử nghiệm cũng lưu bản XML (cùng cấu trúc gửi VNPT) để đối chiếu
    await this.archiveXml(inv, publishXml(await this.vnptBody(inv)));
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'einvoice:' + inv.template + inv.symbol}))`;
      const fresh = await tx.eInvoice.findUniqueOrThrow({ where: { id } });
      if (fresh.status !== S.PENDING) return;
      const last = await tx.eInvoice.aggregate({ where: { template: inv.template, symbol: inv.symbol }, _max: { number: true } });
      const number = (last._max.number ?? 0) + 1;
      const code = `DEMO-M${inv.template}-${inv.symbol.slice(1, 3)}-${inv.symbol.slice(4)}${randomBytes(2).toString('hex').toUpperCase()}-${String(number).padStart(11, '0')}`;
      await this.markIssued(tx, fresh, { number, taxAuthorityCode: code, providerRef: `demo:${inv.symbol}:${number}` });
    });
    return S.ISSUED;
  }

  private async markIssued(tx: Tx, inv: { id: string; propertyId: string; kind: K; relatedId: string | null; symbol: string; lookupCode: string }, r: { number: number; taxAuthorityCode: string | null; providerRef: string }) {
    const now = new Date();
    await tx.eInvoice.update({ where: { id: inv.id }, data: { status: S.ISSUED, number: r.number, issuedAt: now, cqtReceivedAt: r.taxAuthorityCode ? now : null, taxAuthorityCode: r.taxAuthorityCode, providerRef: r.providerRef, lookupUrl: `${webUrl()}/invoice/${inv.lookupCode}`, attempts: { increment: 1 }, error: null } });
    if (inv.kind === K.REPLACEMENT && inv.relatedId) await tx.eInvoice.update({ where: { id: inv.relatedId }, data: { status: S.REPLACED } });
    await this.audit.log(tx, { propertyId: inv.propertyId, action: 'einvoice.issued', entity: 'einvoice', entityId: inv.id, after: { symbol: inv.symbol, number: r.number, taxAuthorityCode: r.taxAuthorityCode, providerRef: r.providerRef } });
  }

  /**
   * VNPT: mã tra cứu (lookupCode) làm fkey. Trước mỗi lần gửi lại hỏi VNPT xem fkey đã được phát hành chưa (lần trước có thể
   * mất kết nối sau khi VNPT đã cấp số), nên không phát hành trùng. Lỗi mạng: giữ "Chờ", thử lại ở lượt sau, quá 5 lần thì "Lỗi".
   * Lỗi dữ liệu, tài khoản, hết số: "Lỗi" ngay, nhân viên sửa cấu hình rồi bấm "Gửi lại".
   */
  private async dispatchVnpt(inv: NonNullable<Awaited<ReturnType<EInvoiceService['loadForSend']>>>) {
    const id = inv.id;
    const cfg = vnptConfig();
    if (!cfg) return this.failSend(id, 'Chưa cấu hình kết nối VNPT (VNPT_URL, VNPT_ACCOUNT, VNPT_ACPASS, VNPT_USERNAME, VNPT_PASSWORD)', true);
    const unlock = await this.redis.tryLock(`einvoice:${id}`, 120_000);
    if (!unlock) return S.PENDING;
    try {
      const s = await this.prisma.eInvoiceSeries.findUnique({ where: { propertyId: inv.propertyId } });
      const pattern = s?.providerPattern || inv.template;
      const client = new VnptClient(cfg);
      const sentBefore = inv.providerRef?.startsWith('vnpt:') ?? false;
      const ref = `vnpt:${pattern};${inv.symbol};${inv.lookupCode}`;
      if (!sentBefore) await this.prisma.eInvoice.update({ where: { id }, data: { providerRef: ref } });
      let res: VnptResult | null = null;
      try {
        if (sentBefore) {
          const found = await client.findNumber(inv.lookupCode, new Date(inv.createdAt.getTime() - 86_400_000), new Date(Date.now() + 86_400_000));
          if (found) res = { ok: true, pattern, serial: inv.symbol, number: found.number, raw: 'found' };
        }
        if (!res) {
          const body = await this.vnptBody(inv);
          await this.archiveXml(inv, inv.kind === K.ORIGINAL ? publishXml(body) : changeXml(inv.kind as 'REPLACEMENT' | 'ADJUSTMENT', body));
          if (inv.kind === K.ORIGINAL) res = await client.publish(body, pattern, inv.symbol);
          else {
            const orig = await this.prisma.eInvoice.findUniqueOrThrow({ where: { id: inv.relatedId! }, select: { lookupCode: true, provider: true } });
            if (orig.provider !== 'VNPT') return this.failSend(id, 'Hoá đơn gốc không lập trên VNPT (chế độ thử nghiệm), không thay thế hoặc điều chỉnh qua VNPT được', true);
            res = await client.change(inv.kind, body, orig.lookupCode);
          }
        }
      } catch (e) {
        if (!(e instanceof VnptTransportError)) throw e;
        return this.failSend(id, e.message, inv.attempts + 1 >= EInvoiceService.MAX_ATTEMPTS);
      }
      if (!res.ok) return this.failSend(id, res.error, res.permanent || inv.attempts + 1 >= EInvoiceService.MAX_ATTEMPTS);
      if (res.serial && res.serial !== inv.symbol) this.log.warn(`VNPT trả ký hiệu ${res.serial} khác ${inv.symbol} (hoá đơn ${id})`);
      const number = res.number;
      try {
        await this.prisma.$transaction(async (tx) => {
          const fresh = await tx.eInvoice.findUniqueOrThrow({ where: { id } });
          if (fresh.status !== S.PENDING) return;
          await this.markIssued(tx, fresh, { number, taxAuthorityCode: null, providerRef: ref });
        });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
          return this.failSend(id, `VNPT đã cấp số ${number} nhưng ký hiệu ${inv.symbol} trong PMS đã có hoá đơn số này (thường do hoá đơn chế độ thử nghiệm cùng ký hiệu). Cần kế toán đối chiếu với VNPT.`, true);
        throw e;
      }
      return S.ISSUED;
    } finally {
      await unlock();
    }
  }

  /**
   * Phase 93: lưu nguyên văn bản XML gửi đi (mỗi nội dung khác nhau một bản, không sửa, không xoá) và mốc gửi lần đầu.
   */
  private async archiveXml(inv: { id: string; provider: string; attempts: number; submittedAt: Date | null }, xml: string) {
    const sha256 = createHash('sha256').update(xml, 'utf8').digest('hex');
    await this.prisma.eInvoiceXmlArchive.createMany({ data: [{ invoiceId: inv.id, attempt: inv.attempts + 1, provider: inv.provider, xml, sha256 }], skipDuplicates: true });
    await this.prisma.eInvoice.update({ where: { id: inv.id }, data: { xmlSha256: sha256, ...(inv.submittedAt ? {} : { submittedAt: new Date() }) } });
  }

  /** Bản XML đã gửi của một hoá đơn (mới nhất trước) */
  async xmlArchives(id: string) {
    const inv = await this.prisma.eInvoice.findUnique({ where: { id }, select: { id: true, propertyId: true } });
    if (!inv) throw new NotFoundException('Không có hoá đơn');
    return this.prisma.eInvoiceXmlArchive.findMany({ where: { invoiceId: id }, orderBy: { createdAt: 'desc' } });
  }

  private get alertAfterMin() {
    return +(process.env.EINVOICE_ALERT_AFTER_MIN ?? 60);
  }

  /** Phase 93: hoá đơn chưa có mã của cơ quan thuế quá hạn trong ngày (chậm, lỗi, sang ngày) */
  async slaIssues(propertyId: string | undefined, now = new Date()) {
    const rows = await this.prisma.eInvoice.findMany({
      where: { status: { in: [S.PENDING, S.FAILED] }, createdAt: { gte: new Date(now.getTime() - 31 * 86_400_000) }, ...(propertyId ? { propertyId } : {}) },
      select: { id: true, propertyId: true, kind: true, status: true, symbol: true, total: true, createdAt: true, submittedAt: true, attempts: true, error: true, alertedAt: true, provider: true },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    return rows.map((r) => ({ ...r, sla: einvoiceSla(r, now, this.alertAfterMin) })).filter((r) => r.sla !== 'OK');
  }

  /** Báo một lần cho mỗi hoá đơn trễ: sự kiện thời gian thực cho cơ sở và webhook (EINVOICE_ALERT_WEBHOOK_URL hoặc ALERT_WEBHOOK_URL) */
  async alertLate(now = new Date()) {
    const issues = (await this.slaIssues(undefined, now)).filter((r) => !r.alertedAt);
    const url = process.env.EINVOICE_ALERT_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
    for (const r of issues) {
      const n = await this.prisma.eInvoice.updateMany({ where: { id: r.id, alertedAt: null }, data: { alertedAt: now } });
      if (!n.count) continue;
      const title = r.sla === 'MISSED_DAY' ? `Hoá đơn ${r.symbol} lập ${fmtDateTime(r.createdAt)} chưa có mã CQT, đã sang ngày` : r.sla === 'FAILED' ? `Hoá đơn ${r.symbol} gửi lỗi: ${r.error ?? ''}` : `Hoá đơn ${r.symbol} chưa có mã CQT sau ${this.alertAfterMin} phút`;
      const payload = { kind: 'einvoice.late', invoiceId: r.id, propertyId: r.propertyId, sla: r.sla, status: r.status, attempts: r.attempts, createdAt: r.createdAt, severity: r.sla === 'LATE' ? 'MEDIUM' : 'HIGH', title };
      this.rt?.emit([`property:${r.propertyId}`], 'EINVOICE_ALERT', payload);
      if (url) await this.hooks?.enqueue('einvoice.late', url, payload).catch((e) => this.log.warn(`Không gửi được cảnh báo hoá đơn: ${(e as Error).message}`));
    }
    return issues.length;
  }

  private loadForSend(id: string) {
    return this.prisma.eInvoice.findUnique({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
  }

  private async failSend(id: string, error: string, final: boolean) {
    await this.prisma.eInvoice.update({ where: { id }, data: { status: final ? S.FAILED : S.PENDING, attempts: { increment: 1 }, error } });
    if (final) this.log.warn(`Hoá đơn ${id}: ${error}`);
    return final ? S.FAILED : S.PENDING;
  }

  /** Dữ liệu gửi VNPT. Điều chỉnh giảm: gửi số dương kèm loại "giảm" như cách VNPT quy định */
  private async vnptBody(inv: NonNullable<Awaited<ReturnType<EInvoiceService['loadForSend']>>>): Promise<VnptInvoice> {
    const decrease = inv.kind === K.ADJUSTMENT && inv.total < 0n;
    const sign = (v: bigint) => (decrease ? -v : v);
    return {
      fkey: inv.lookupCode,
      issuedAt: new Date(),
      buyerType: inv.buyerType,
      buyerName: inv.buyerName,
      buyerCompany: inv.buyerCompany,
      buyerTaxCode: inv.buyerTaxCode,
      buyerAddress: inv.buyerAddress,
      buyerIdNumber: inv.buyerIdNumber,
      buyerPassport: inv.buyerPassport,
      buyerBudgetCode: inv.buyerBudgetCode,
      buyerEmail: inv.buyerEmail,
      paymentMethod: inv.paymentMethod,
      currency: inv.currency,
      net: sign(inv.net),
      vat: sign(inv.vat),
      total: sign(inv.total),
      amountInWords: vndWords(String(sign(inv.total))),
      note: [inv.note, inv.reason].filter(Boolean).join('. ') || null,
      adjustType: inv.kind === K.ADJUSTMENT ? (decrease ? 3 : 2) : undefined,
      lines: inv.lines.map((l) => ({ name: l.name, unit: l.unit, quantity: l.quantity, unitPrice: sign(l.unitPrice), net: sign(l.net), vatBp: l.vatBp, vat: sign(l.vat), amount: sign(l.amount) })),
    };
  }

  // ------------------------------------------------------------ gửi hoá đơn cho khách qua email

  /** Gửi tự động sau khi có số, nếu có email người mua và đã cấu hình SMTP */
  private async emailIfDue(id: string) {
    if (!this.mailer.configured()) return;
    const inv = await this.prisma.eInvoice.findUnique({ where: { id } });
    if (inv && inv.status === S.ISSUED && inv.buyerEmail && !inv.sentToBuyerAt && inv.emailAttempts < 3) await this.deliver(inv, inv.buyerEmail);
  }

  /** Nhân viên gửi (lại) hoá đơn qua email; nhập email khác thì lưu làm email người mua */
  async sendEmail(id: string, to: string | undefined, user: AuthUser) {
    const inv = await this.prisma.eInvoice.findUnique({ where: { id } });
    if (!inv) throw new NotFoundException('Không có hoá đơn');
    if (inv.status !== S.ISSUED) throw new ConflictException('Chỉ gửi hoá đơn đã có số, chưa bị thay thế');
    const email = to?.trim() || inv.buyerEmail;
    if (!email) throw new BadRequestException('Nhập email người nhận');
    if (!this.mailer.configured()) throw new ConflictException('Chưa cấu hình máy chủ gửi email (SMTP_URL)');
    if (email !== inv.buyerEmail) await this.prisma.eInvoice.update({ where: { id }, data: { buyerEmail: email } });
    const r = await this.deliver(inv, email);
    await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: user.username, propertyId: inv.propertyId, action: 'einvoice.email', entity: 'einvoice', entityId: id, after: { ok: r.ok, error: r.ok ? undefined : r.error } }));
    if (!r.ok) throw new ConflictException(`Gửi email không được: ${r.error}`);
    return this.get(id);
  }

  private async deliver(inv: { id: string; provider: string; lookupCode: string; lookupUrl: string | null; template: string; symbol: string; number: number | null; issuedAt: Date | null; total: bigint; kind: K; propertyId: string }, to: string) {
    const [seller, prop] = await Promise.all([this.company(), this.prisma.property.findUnique({ where: { id: inv.propertyId }, select: { name: true } })]);
    const day = inv.issuedAt ? new Date(inv.issuedAt.getTime() + TZ_MS).toISOString().slice(0, 10).split('-').reverse().join('/') : '';
    const money = `${inv.total.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} đ`;
    const kind = inv.kind === K.REPLACEMENT ? 'hoá đơn thay thế' : inv.kind === K.ADJUSTMENT ? 'hoá đơn điều chỉnh' : 'hoá đơn điện tử';
    const url = inv.lookupUrl ?? `${webUrl()}/invoice/${inv.lookupCode}`;
    const portal = inv.provider === 'VNPT' ? process.env.VNPT_PORTAL_URL : undefined;
    const subject = `Hoá đơn ${inv.template}${inv.symbol}-${inv.number} | E-invoice from ${prop?.name ?? seller?.name ?? 'Le Collection'}`;
    const text = [
      'Kính gửi Quý khách,',
      '',
      `${seller?.name ?? 'Le Collection'} gửi Quý khách ${kind}:`,
      `- Mẫu số, ký hiệu: ${inv.template}${inv.symbol}`,
      `- Số: ${inv.number}`,
      `- Ngày: ${day}`,
      `- Tổng thanh toán: ${money}`,
      '',
      `Xem và in hoá đơn: ${url}`,
      ...(portal ? [`Tra cứu trên cổng VNPT: ${portal} (mã tra cứu: ${inv.lookupCode})`] : []),
      '',
      'Dear guest, thank you for staying with us. Your Vietnamese e-invoice is available at the link above.',
      '',
      'Trân trọng / Best regards,',
      prop?.name ?? seller?.name ?? 'Le Collection',
    ].join('\n');
    let pdf: Buffer | null = null;
    const cfg = inv.provider === 'VNPT' ? vnptConfig() : null;
    if (cfg) pdf = await new VnptClient(cfg).pdf(inv.lookupCode).catch(() => null);
    const r = await this.mailer.send(to, subject, text, pdf ? [{ filename: `hoa-don-${inv.symbol}-${inv.number}.pdf`, content: pdf }] : undefined);
    await this.prisma.eInvoice.update({ where: { id: inv.id }, data: r.ok ? { sentToBuyerAt: new Date(), emailError: null, emailAttempts: { increment: 1 } } : { emailError: r.error ?? 'Lỗi gửi email', emailAttempts: { increment: 1 } } });
    return r;
  }

  /** Tác vụ nền: tự lập hoá đơn "Bán cho người tiêu dùng" cho folio đã đóng quá hạn chờ, rồi gửi các hoá đơn đang chờ */
  async run(now = new Date(), propertyId?: string) {
    const unlock = await this.redis.tryLock('einvoice', 120_000);
    if (!unlock) return { created: 0, issued: 0, failed: 0, emailed: 0, busy: true };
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
      let emailed = 0;
      if (this.mailer.configured()) {
        const due = await this.prisma.eInvoice.findMany({ where: { status: S.ISSUED, buyerEmail: { not: null }, sentToBuyerAt: null, emailAttempts: { lt: 3 }, issuedAt: { gte: new Date(now.getTime() - 7 * 86_400_000) }, ...(propertyId ? { propertyId } : {}) }, take: 100 });
        for (const inv of due) if ((await this.deliver(inv, inv.buyerEmail!)).ok) emailed++;
      }
      const alerted = await this.alertLate(now).catch((e) => (this.log.warn(`Cảnh báo hoá đơn trễ: ${(e as Error).message}`), 0));
      return { created, issued, failed, emailed, alerted };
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
        provider: r.provider, xmlSha256: r.xmlSha256, submittedAt: r.submittedAt, hasEmail: !!r.buyerEmail, emailedAt: r.sentToBuyerAt, emailError: r.emailError,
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
    const inv = await this.prisma.eInvoice.findUnique({ where: { lookupCode: code }, include: { lines: { orderBy: { lineNo: 'asc' } }, folio: { select: { property: { select: { id: true, name: true, address: true } } } } } });
    if (!inv || (inv.status !== S.ISSUED && inv.status !== S.REPLACED)) throw new NotFoundException('Không tìm thấy hoá đơn');
    const [seller, related] = await Promise.all([this.company(), inv.relatedId ? this.prisma.eInvoice.findUnique({ where: { id: inv.relatedId }, select: { template: true, symbol: true, number: true, issuedAt: true } }) : null]);
    const replacedBy = inv.status === S.REPLACED ? await this.prisma.eInvoice.findFirst({ where: { relatedId: inv.id, kind: K.REPLACEMENT, status: S.ISSUED }, select: { template: true, symbol: true, number: true, lookupCode: true } }) : null;
    return {
      seller, store: inv.folio?.property ?? null,
      invoice: {
        kind: inv.kind, status: inv.status, template: inv.template, symbol: inv.symbol, number: inv.number, issuedAt: inv.issuedAt, taxAuthorityCode: inv.taxAuthorityCode, demo: inv.provider === 'DEMO',
        provider: inv.provider, providerPortal: inv.provider === 'VNPT' ? (process.env.VNPT_PORTAL_URL ?? null) : null, lookupCode: inv.provider === 'VNPT' ? inv.lookupCode : null,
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
