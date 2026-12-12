/// <reference types="multer" />
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { LocalPurchaseCategory, LocalPurchaseStatus, MediaCategory, MediaStatus, Prisma, Role, StockDocStatus } from '@lc/db';
import { addDays, CCCD_RE, cashNotDeductible, fmtDate, fromDbDate, LOCAL_PURCHASE_CATEGORIES, LOCAL_PURCHASE_CATEGORY_LABEL, maskCccd, toDbDate, type IsoDate, type LocalPurchaseCategoryCode } from '@lc/shared';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import type { Response } from 'express';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { noncashThreshold } from '../accounting/payables.service';
import { AuditService } from '../common/audit.service';
import { ExportService } from '../common/export.service';
import { MediaService } from '../media/media.service';
import { uploadInterceptor } from '../media/media.controller';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from './inventory.service';

const QTY = /^\d{1,12}(\.\d{1,3})?$/;
const MONEY = /^[1-9]\d{0,14}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export class LocalPurchaseLineDto {
  @IsUUID() itemId!: string;
  @Matches(QTY, { message: 'Số lượng tối đa 3 số lẻ' }) qty!: string;
  @Matches(MONEY, { message: 'Đơn giá là số nguyên VND lớn hơn 0' }) unitPrice!: string;
  @IsOptional() @IsString() @MaxLength(40) lotNo?: string;
  @IsOptional() @IsDateString() expiryDate?: string;
}

export class LocalPurchaseDto {
  @IsUUID() warehouseId!: string;
  /** Mặc định = ngày kinh doanh */
  @IsOptional() @IsDateString() purchaseDate?: string;
  @IsIn(LOCAL_PURCHASE_CATEGORIES) category!: LocalPurchaseCategoryCode;
  @IsString() @MinLength(3) @MaxLength(120) sellerName!: string;
  @IsString() @MinLength(5) @MaxLength(300) sellerAddress!: string;
  @Matches(CCCD_RE, { message: 'Số căn cước / định danh cá nhân gồm 12 chữ số' }) sellerIdNumber!: string;
  @IsOptional() @Matches(/^[0-9+ .-]{8,20}$/, { message: 'Số điện thoại không hợp lệ' }) sellerPhone?: string;
  /** Nơi tổ chức thu mua (chợ, bến cá, vườn) */
  @IsString() @MinLength(3) @MaxLength(200) purchasePlace!: string;
  /** Người phụ trách thu mua */
  @IsString() @MinLength(3) @MaxLength(120) buyerName!: string;
  @IsIn(['CASH', 'BANK']) payMethod!: 'CASH' | 'BANK';
  /** Chuyển khoản: mã giao dịch ngân hàng (bắt buộc). Tiền mặt: số phiếu chi lấy theo bút toán tự sinh. */
  @IsOptional() @IsString() @MinLength(4) @MaxLength(60) bankRef?: string;
  /** Ảnh nhận hàng (tải trước qua /local-purchases/photo) */
  @IsUUID() photoId!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Trả tiền mặt cùng người bán cùng ngày từ ngưỡng: xác nhận đã biết khoản này không được trừ khi tính thuế TNDN */
  @IsOptional() @IsBoolean() acknowledgeCashNotDeductible?: boolean;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => LocalPurchaseLineDto) lines!: LocalPurchaseLineDto[];
}

export class VoidLocalPurchaseDto {
  @IsString() @MinLength(10, { message: 'Lý do huỷ ít nhất 10 ký tự' }) @MaxLength(300) reason!: string;
}

export class LocalPurchaseListQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class TndnQuery {
  @Matches(MONTH, { message: 'Tháng dạng YYYY-MM' }) month!: string;
  /** Pháp nhân: id tổ chức, hoặc 'default' = công ty chính (cơ sở chưa gắn pháp nhân riêng) */
  @IsOptional() @Matches(/^(default|[0-9a-f-]{36})$/i) org?: string;
  @IsOptional() @IsIn(['xlsx', 'csv']) format?: string;
}

const monthRange = (m: string) => {
  const from = `${m}-01` as IsoDate;
  const [y, mo] = m.split('-').map(Number);
  const to = addDays(`${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}-01` as IsoDate, -1);
  return { from, to };
};

/**
 * Phase 122: mua hàng của người trực tiếp sản xuất, đánh bắt không có hoá đơn (hải sản, rau quả ở chợ, bến cá).
 * Ghi đủ người bán (họ tên, địa chỉ, số căn cước), chứng từ trả tiền và ảnh nhận hàng thì mới tạo phiếu nhập kho (cùng một giao dịch).
 * Cuối tháng lập Bảng kê 02/TNDN theo từng pháp nhân để chi phí được trừ khi tính thuế TNDN.
 */
@Injectable()
export class LocalPurchaseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
  ) {}

  private need(u: AuthUser, code: string, pid: string) {
    if (!hasPerm(u, code, pid)) throw new ForbiddenException(`Cần quyền ${code}`);
  }

  async uploadPhoto(pid: string, file: { buffer: Buffer; originalname?: string } | undefined, u: AuthUser) {
    this.need(u, 'IV.LOCAL_PURCHASE', pid);
    const m = await this.media.store(pid, file, { category: 'LOCAL_PURCHASE', title: `Ảnh nhận hàng ${new Date().toISOString().slice(0, 10)}`, status: MediaStatus.APPROVED }, u);
    return { photoId: m.id };
  }

  async create(pid: string, dto: LocalPurchaseDto, u: AuthUser) {
    this.need(u, 'IV.LOCAL_PURCHASE', pid);
    if (dto.payMethod === 'BANK' && !dto.bankRef?.trim()) throw new BadRequestException('Chuyển khoản cần mã giao dịch ngân hàng');
    const prop = await this.prisma.property.findUnique({ where: { id: pid }, select: { businessDate: true, organizationId: true, organization: { select: { isActive: true } } } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const wh = await this.prisma.warehouse.findUnique({ where: { id: dto.warehouseId }, select: { propertyId: true, isActive: true } });
    if (!wh || wh.propertyId !== pid || !wh.isActive) throw new BadRequestException('Kho không thuộc cơ sở này hoặc đã ngừng');
    const photo = await this.prisma.mediaAsset.findFirst({ where: { id: dto.photoId, propertyId: pid, category: MediaCategory.LOCAL_PURCHASE }, select: { id: true } });
    if (!photo) throw new BadRequestException('Chưa có ảnh nhận hàng (chụp ảnh hàng lúc nhận trước khi nhập kho)');
    if (await this.prisma.localPurchase.findFirst({ where: { photoId: dto.photoId }, select: { id: true } })) throw new ConflictException('Ảnh nhận hàng này đã dùng cho phiếu khác');
    const bd = fromDbDate(prop.businessDate);
    const date = (dto.purchaseDate?.slice(0, 10) ?? bd) as IsoDate;
    if (date > bd) throw new BadRequestException(`Ngày mua không sau ngày kinh doanh ${fmtDate(bd)}`);
    if (new Set(dto.lines.map((l) => l.itemId)).size !== dto.lines.length) throw new BadRequestException('Mỗi mặt hàng chỉ một dòng');
    const items = new Map((await this.prisma.stockItem.findMany({ where: { id: { in: dto.lines.map((l) => l.itemId) } }, select: { id: true, code: true, name: true, unit: true } })).map((i) => [i.id, i]));
    const lines = dto.lines.map((l) => {
      const it = items.get(l.itemId);
      if (!it) throw new BadRequestException('Có mặt hàng không tồn tại');
      const amount = BigInt(new Prisma.Decimal(l.qty).mul(l.unitPrice).toFixed(0, Prisma.Decimal.ROUND_HALF_UP));
      if (amount <= 0n) throw new BadRequestException(`${it.name}: thành tiền phải lớn hơn 0`);
      return { ...l, it, amount };
    });
    const total = lines.reduce((a, l) => a + l.amount, 0n);
    const orgId = prop.organizationId && prop.organization?.isActive ? prop.organizationId : null;
    // cùng người bán, cùng ngày, cùng pháp nhân (kể cả lần này)
    const prior = await this.prisma.localPurchase.aggregate({ where: { sellerIdNumber: dto.sellerIdNumber, purchaseDate: toDbDate(date), organizationId: orgId, status: LocalPurchaseStatus.POSTED }, _sum: { total: true } });
    const sameDay = (prior._sum.total ?? 0n) + total;
    const threshold = noncashThreshold();
    const notDeductible = cashNotDeductible(dto.payMethod, sameDay, threshold);
    if (notDeductible && !dto.acknowledgeCashNotDeductible) {
      throw new ConflictException({
        statusCode: 409,
        code: 'CASH_NOT_DEDUCTIBLE',
        message: `Mua của người bán này trong ngày ${fmtDate(date)} tổng ${sameDay.toLocaleString('vi-VN')}đ, từ ${threshold.toLocaleString('vi-VN')}đ phải chuyển khoản mới được trừ khi tính thuế TNDN. Chuyển khoản, hoặc xác nhận trả tiền mặt và chấp nhận không được trừ.`,
      });
    }
    const ymd = date.slice(2).replace(/-/g, '');
    const out = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'local_purchase:' + pid + ':' + ymd}))`;
      const n = await tx.localPurchase.count({ where: { propertyId: pid, purchaseDate: toDbDate(date) } });
      const purchaseNo = `${pid}-MK${ymd}-${String(n + 1).padStart(3, '0')}`;
      const docId = await this.inventory.postDocTx(
        tx,
        { type: 'RECEIPT', warehouseId: dto.warehouseId, docDate: date, description: `Mua không hoá đơn ${purchaseNo} của ${dto.sellerName.trim()}`, payMethod: dto.payMethod, lines: dto.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, unitPrice: l.unitPrice, lotNo: l.lotNo, expiryDate: l.expiryDate })) },
        u,
      );
      const doc = await tx.stockDoc.findUniqueOrThrow({ where: { id: docId }, select: { docNo: true, glEntryId: true } });
      const gl = doc.glEntryId ? await tx.glEntry.findUnique({ where: { id: doc.glEntryId }, select: { voucherNo: true } }) : null;
      const paymentRef = dto.payMethod === 'BANK' ? dto.bankRef!.trim() : (gl?.voucherNo ?? doc.docNo);
      const p = await tx.localPurchase.create({
        data: {
          propertyId: pid, organizationId: orgId, purchaseNo, purchaseDate: toDbDate(date), category: dto.category as LocalPurchaseCategory,
          sellerName: dto.sellerName.trim(), sellerAddress: dto.sellerAddress.trim(), sellerIdNumber: dto.sellerIdNumber, sellerPhone: dto.sellerPhone?.trim() || null,
          purchasePlace: dto.purchasePlace.trim(), buyerName: dto.buyerName.trim(), payMethod: dto.payMethod, paymentRef, total, deductible: !notDeductible,
          photoId: dto.photoId, warehouseId: dto.warehouseId, stockDocId: docId, note: dto.note?.trim() || null, createdBy: u.username,
          lines: { create: lines.map((l) => ({ itemId: l.itemId, itemName: l.it.name, unit: l.it.unit, qty: l.qty, unitPrice: BigInt(l.unitPrice), amount: l.amount })) },
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'local_purchase.create', entity: 'local_purchase', entityId: p.id, after: { purchaseNo, docNo: doc.docNo, seller: dto.sellerName.trim(), sellerIdNumber: maskCccd(dto.sellerIdNumber), total, payMethod: dto.payMethod, paymentRef, deductible: !notDeductible }, sensitive: true });
      return { id: p.id, purchaseNo, docNo: doc.docNo, paymentRef, total: total.toString(), deductible: !notDeductible };
    });
    return out;
  }

  async list(pid: string, q: LocalPurchaseListQuery, u: AuthUser) {
    if (!hasPerm(u, 'IV.LOCAL_PURCHASE', pid) && !hasPerm(u, 'TAX.LOCAL_PURCHASE', pid)) throw new ForbiddenException('Cần quyền IV.LOCAL_PURCHASE');
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: pid }, select: { businessDate: true } });
    const to = (q.to?.slice(0, 10) ?? fromDbDate(prop.businessDate)) as IsoDate;
    const from = (q.from?.slice(0, 10) ?? addDays(to, -30)) as IsoDate;
    const rows = await this.prisma.localPurchase.findMany({ where: { propertyId: pid, purchaseDate: { gte: toDbDate(from), lte: toDbDate(to) } }, include: { lines: true }, orderBy: [{ purchaseDate: 'desc' }, { purchaseNo: 'desc' }], take: 500 });
    const docs = new Map((await this.prisma.stockDoc.findMany({ where: { id: { in: rows.map((r) => r.stockDocId) } }, select: { id: true, docNo: true } })).map((d) => [d.id, d.docNo]));
    return {
      from, to,
      threshold: noncashThreshold().toString(),
      rows: rows.map((r) => ({
        id: r.id, purchaseNo: r.purchaseNo, purchaseDate: fromDbDate(r.purchaseDate), category: r.category, categoryLabel: LOCAL_PURCHASE_CATEGORY_LABEL[r.category as LocalPurchaseCategoryCode],
        sellerName: r.sellerName, sellerAddress: r.sellerAddress, sellerIdNumber: maskCccd(r.sellerIdNumber), sellerPhone: r.sellerPhone, purchasePlace: r.purchasePlace, buyerName: r.buyerName,
        payMethod: r.payMethod, paymentRef: r.paymentRef, total: r.total.toString(), deductible: r.deductible, docNo: docs.get(r.stockDocId) ?? null,
        photoId: r.photoId, status: r.status, voidReason: r.voidReason, note: r.note, createdBy: r.createdBy,
        lines: r.lines.map((l) => ({ itemName: l.itemName, unit: l.unit, qty: l.qty.toString(), unitPrice: l.unitPrice.toString(), amount: l.amount.toString() })),
      })),
    };
  }

  /** Huỷ: huỷ phiếu nhập kho (đảo bút toán) rồi đánh dấu phiếu mua đã huỷ. Gọi lại an toàn nếu bước sau lỗi. */
  async void(id: string, dto: VoidLocalPurchaseDto, u: AuthUser) {
    const p = await this.prisma.localPurchase.findUnique({ where: { id }, select: { id: true, propertyId: true, purchaseNo: true, status: true, stockDocId: true } });
    if (!p) throw new NotFoundException('Không có phiếu mua');
    this.need(u, 'TAX.LOCAL_PURCHASE', p.propertyId);
    if (p.status === LocalPurchaseStatus.VOIDED) throw new ConflictException('Phiếu đã huỷ');
    const doc = await this.prisma.stockDoc.findUniqueOrThrow({ where: { id: p.stockDocId }, select: { status: true } });
    if (doc.status !== StockDocStatus.CANCELLED) await this.inventory.cancelDoc(p.stockDocId, { reason: `Huỷ mua không hoá đơn ${p.purchaseNo}: ${dto.reason}`.slice(0, 300) }, u);
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.localPurchase.updateMany({ where: { id, status: LocalPurchaseStatus.POSTED }, data: { status: LocalPurchaseStatus.VOIDED, voidedBy: u.username, voidedAt: new Date(), voidReason: dto.reason.trim() } });
      if (n.count !== 1) throw new ConflictException('Phiếu đã huỷ');
      await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: 'local_purchase.void', entity: 'local_purchase', entityId: id, after: { purchaseNo: p.purchaseNo, reason: dto.reason.trim() } });
    });
    return { id, status: 'VOIDED' };
  }

  /** Pháp nhân người dùng được lập bảng kê (theo quyền TAX.LOCAL_PURCHASE ở các cơ sở của pháp nhân đó) */
  async entities(u: AuthUser) {
    const props = await this.prisma.property.findMany({ select: { id: true, name: true, organizationId: true, organization: { select: { id: true, name: true, isActive: true } } } });
    const company = await this.prisma.companyProfile.findUnique({ where: { id: 'company' }, select: { name: true } });
    const m = new Map<string, { org: string; name: string; properties: string[] }>();
    for (const p of props) {
      if (!hasPerm(u, 'TAX.LOCAL_PURCHASE', p.id)) continue;
      const key = p.organization?.isActive ? p.organization.id : 'default';
      const name = p.organization?.isActive ? p.organization.name : (company?.name ?? 'Công ty chính');
      const e = m.get(key) ?? { org: key, name, properties: [] };
      e.properties.push(p.name);
      m.set(key, e);
    }
    return [...m.values()];
  }

  /** Bảng kê 02/TNDN một tháng của một pháp nhân: mỗi dòng hàng một dòng, đủ số căn cước (nhạy cảm, có ghi nhật ký) */
  async tndn(q: TndnQuery, u: AuthUser) {
    const org = !q.org || q.org === 'default' ? null : q.org;
    const props = await this.prisma.property.findMany({ where: org ? { organizationId: org } : { OR: [{ organizationId: null }, { organization: { isActive: false } }] }, select: { id: true, name: true } });
    const allowed = props.filter((p) => hasPerm(u, 'TAX.LOCAL_PURCHASE', p.id));
    if (!allowed.length) throw new ForbiddenException('Cần quyền TAX.LOCAL_PURCHASE ở ít nhất một cơ sở của pháp nhân này');
    const { from, to } = monthRange(q.month);
    const rows = await this.prisma.localPurchase.findMany({
      where: { organizationId: org, propertyId: { in: allowed.map((p) => p.id) }, status: LocalPurchaseStatus.POSTED, purchaseDate: { gte: toDbDate(from), lte: toDbDate(to) } },
      include: { lines: { orderBy: { id: 'asc' } } },
      orderBy: [{ purchaseDate: 'asc' }, { purchaseNo: 'asc' }],
    });
    // cùng người bán cùng ngày: tổng từ ngưỡng thì phần trả tiền mặt không được trừ (tính lại theo cả ngày, kể cả phiếu ghi trước khi chạm ngưỡng)
    const threshold = noncashThreshold();
    const dayTotal = new Map<string, bigint>();
    for (const r of rows) { const k = `${r.sellerIdNumber}|${fromDbDate(r.purchaseDate)}`; dayTotal.set(k, (dayTotal.get(k) ?? 0n) + r.total); }
    const entity = org ? await this.prisma.organization.findUnique({ where: { id: org }, select: { name: true, taxCode: true, address: true, phone: true } }) : await this.prisma.companyProfile.findUnique({ where: { id: 'company' }, select: { name: true, taxCode: true, address: true, phone: true } });
    let total = 0n;
    let nonDeductible = 0n;
    const lines = rows.flatMap((r) => {
      const nd = cashNotDeductible(r.payMethod as 'CASH' | 'BANK', dayTotal.get(`${r.sellerIdNumber}|${fromDbDate(r.purchaseDate)}`) ?? 0n, threshold);
      total += r.total;
      if (nd) nonDeductible += r.total;
      return r.lines.map((l) => ({
        purchaseDate: fromDbDate(r.purchaseDate), purchaseNo: r.purchaseNo, sellerName: r.sellerName, sellerAddress: r.sellerAddress, sellerIdNumber: r.sellerIdNumber, sellerPhone: r.sellerPhone,
        itemName: l.itemName, unit: l.unit, qty: l.qty.toString(), unitPrice: l.unitPrice.toString(), amount: l.amount.toString(),
        note: [r.payMethod === 'CASH' ? `Phiếu chi ${r.paymentRef}` : `Chuyển khoản ${r.paymentRef}`, nd ? 'Tiền mặt từ ngưỡng: không được trừ' : null].filter(Boolean).join('; '),
        deductible: !nd,
      }));
    });
    await this.audit.log(this.prisma, { actor: u.username, action: 'local_purchase.tndn_view', entity: 'local_purchase', entityId: org ?? 'default', after: { month: q.month, rows: lines.length, properties: allowed.map((p) => p.id) }, sensitive: true });
    return {
      month: q.month, from, to, org: org ?? 'default',
      entity: { name: entity?.name ?? 'Le Collection', taxCode: entity?.taxCode ?? '', address: entity?.address ?? '', phone: entity?.phone ?? null },
      properties: allowed.map((p) => p.name),
      partial: allowed.length < props.length,
      purchasePlaces: [...new Set(rows.map((r) => r.purchasePlace))],
      buyers: [...new Set(rows.map((r) => r.buyerName))],
      threshold: threshold.toString(),
      lines,
      total: total.toString(),
      nonDeductible: nonDeductible.toString(),
      deductible: (total - nonDeductible).toString(),
      firstPropertyId: allowed[0].id,
    };
  }

  async tndnGrid(q: TndnQuery, u: AuthUser) {
    const r = await this.tndn(q, u);
    const grid: unknown[][] = [
      ['STT', 'Ngày mua', 'Tên người bán', 'Địa chỉ', 'Số căn cước / định danh', 'Điện thoại', 'Tên hàng', 'Đơn vị', 'Số lượng', 'Đơn giá', 'Thành tiền', 'Ghi chú'],
      ...r.lines.map((l, i) => [i + 1, fmtDate(l.purchaseDate), l.sellerName, l.sellerAddress, l.sellerIdNumber, l.sellerPhone ?? '', l.itemName, l.unit, l.qty, l.unitPrice, l.amount, l.note]),
      ['', '', '', '', '', '', 'Tổng cộng', '', '', '', r.total, r.nonDeductible !== '0' ? `Trong đó không được trừ ${r.nonDeductible}` : ''],
    ];
    return { ...r, grid, filename: `BANG_KE_02TNDN_${r.org}_${q.month}.csv` };
  }
}

const LP: Role[] = [Role.STOREKEEPER, Role.ACCOUNTANT, Role.MANAGER];

@Controller()
export class LocalPurchaseController {
  constructor(private readonly svc: LocalPurchaseService, private readonly ex: ExportService) {}

  @Allow(LP, 'param:propertyId') @Perm('IV.LOCAL_PURCHASE') @Post('properties/:propertyId/local-purchases/photo')
  @UseInterceptors(uploadInterceptor())
  photo(@Param('propertyId') pid: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.uploadPhoto(pid, file, u);
  }

  @Allow(LP, 'param:propertyId') @Perm('IV.LOCAL_PURCHASE') @Post('properties/:propertyId/local-purchases')
  create(@Param('propertyId') pid: string, @Body() dto: LocalPurchaseDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(pid, dto, u);
  }

  @Allow(LP, 'param:propertyId') @Get('properties/:propertyId/local-purchases')
  list(@Param('propertyId') pid: string, @Query() q: LocalPurchaseListQuery, @CurrentUser() u: AuthUser) {
    return this.svc.list(pid, q, u);
  }

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any') @Post('local-purchases/:id/void')
  void(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidLocalPurchaseDto, @CurrentUser() u: AuthUser) {
    return this.svc.void(id, dto, u);
  }

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any') @Get('local-purchases/entities')
  entities(@CurrentUser() u: AuthUser) {
    return this.svc.entities(u);
  }

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any') @Get('local-purchases/tndn')
  tndn(@Query() q: TndnQuery, @CurrentUser() u: AuthUser) {
    return this.svc.tndn(q, u);
  }

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any') @Get('local-purchases/tndn/export')
  async export(@Query() q: TndnQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.tndnGrid(q, u);
    const [y, m] = q.month.split('-');
    return this.ex.send(res, u, q.format, { module: 'BANG_KE_02TNDN', propertyId: f.firstPropertyId, title: 'Bảng kê thu mua hàng hoá, dịch vụ mua vào không có hoá đơn (Mẫu 02/TNDN)', subtitle: `Tháng ${m}/${y} · ${f.entity.name}${f.entity.taxCode ? ` · MST ${f.entity.taxCode}` : ''}`, date: f.to, grid: f.grid, csvName: f.filename });
  }
}
