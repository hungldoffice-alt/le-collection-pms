import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Role } from '@lc/db';
import { BRAND_SPEC_CATEGORIES, BRAND_SPEC_CODE_RE, specStatusOf, validSpecAttributes, type SpecStatus } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';

export class SpecAttrDto {
  @IsString() @MinLength(1) @MaxLength(40) key!: string;
  @IsString() @MinLength(1) @MaxLength(120) value!: string;
}
export class BrandSpecDto {
  @Matches(BRAND_SPEC_CODE_RE, { message: 'Mã quy chuẩn: chữ hoa, số, gạch ngang, 3–40 ký tự (vd LIN-SHEET-K-T300)' }) code!: string;
  @IsIn([...BRAND_SPEC_CATEGORIES]) category!: string;
  @IsString() @MinLength(3) @MaxLength(160) name!: string;
  @IsString() @MinLength(10, { message: 'Mô tả quy chuẩn ít nhất 10 ký tự (chất liệu, kích thước, mã màu…)' }) @MaxLength(2000) specText!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => SpecAttrDto) attributes?: SpecAttrDto[];
  @IsOptional() @IsString() @MaxLength(300) approvedSuppliers?: string;
}
export class ReviseSpecDto {
  @IsString() @MinLength(3) @MaxLength(160) name!: string;
  @IsString() @MinLength(10) @MaxLength(2000) specText!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => SpecAttrDto) attributes?: SpecAttrDto[];
  @IsOptional() @IsString() @MaxLength(300) approvedSuppliers?: string;
  @IsString() @MinLength(10, { message: 'Ghi lý do đổi quy chuẩn ít nhất 10 ký tự' }) @MaxLength(300) reason!: string;
}
export class RetireSpecDto {
  @IsString() @MinLength(10, { message: 'Ghi lý do ngừng ít nhất 10 ký tự' }) @MaxLength(300) reason!: string;
}
export class ItemSpecDto {
  @IsOptional() @IsString() @MaxLength(40) brandSpecCode?: string | null;
  @IsOptional() @IsIn([...BRAND_SPEC_CATEGORIES, '']) specCategory?: string | null;
}
export class SpecQuery {
  @IsOptional() @IsIn([...BRAND_SPEC_CATEGORIES]) category?: string;
  @IsOptional() @IsIn(['ACTIVE', 'RETIRED', 'ALL']) status?: string;
  @IsOptional() @IsString() @MaxLength(60) q?: string;
}

/** Đối chiếu các mặt hàng với danh mục quy chuẩn đang áp dụng (dùng khi lập yêu cầu mua) */
export async function specCheckTx(tx: Tx, itemIds: string[]) {
  const items = await tx.stockItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, code: true, name: true, brandSpecCode: true, specCategory: true } });
  const codes = [...new Set(items.map((i) => i.brandSpecCode).filter((c): c is string => !!c))];
  const active = codes.length ? await tx.brandSpec.findMany({ where: { code: { in: codes }, status: 'ACTIVE' }, select: { id: true, code: true } }) : [];
  const activeId = new Map(active.map((s) => [s.code, s.id]));
  const set = new Set(activeId.keys());
  return new Map(items.map((i) => {
    const status: SpecStatus = specStatusOf(i, set);
    return [i.id, { status, brandSpecId: status === 'ON_SPEC' ? activeId.get(i.brandSpecCode!) ?? null : null, code: i.code, name: i.name, brandSpecCode: i.brandSpecCode, specCategory: i.specCategory }];
  }));
}

const VIEW: Role[] = [Role.STOREKEEPER, Role.ACCOUNTANT, Role.MANAGER, Role.HOUSEKEEPING, Role.FNB, Role.SPA];

/**
 * Phase 147: danh mục quy chuẩn thương hiệu chung chuỗi. Chỉ quản trị hoặc tài khoản cấp chuỗi có PC.SPEC sửa danh mục
 * (quyền gắn một cơ sở không đủ vì quy chuẩn áp cho mọi cơ sở). Nội dung một phiên bản không sửa được (trigger), đổi = phiên bản mới.
 */
@Injectable()
export class BrandSpecService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private need(u: AuthUser) {
    if (u.roles.some((r) => r.role === Role.ADMIN)) return;
    if (!u.roles.some((r) => r.propertyId === null) || !hasPerm(u, 'PC.SPEC', null)) throw new ForbiddenException('Danh mục quy chuẩn áp cho cả chuỗi: chỉ quản trị hoặc tài khoản cấp chuỗi có quyền PC.SPEC sửa được');
  }

  private attrs(a?: SpecAttrDto[]) {
    const list = (a ?? []).map((x) => ({ key: x.key.trim(), value: x.value.trim() }));
    if (!validSpecAttributes(list)) throw new BadRequestException('Thuộc tính quy chuẩn: tên không trùng, tối đa 20 dòng');
    return list;
  }

  async list(q: SpecQuery) {
    const status = q.status === 'ALL' ? undefined : q.status ?? 'ACTIVE';
    const term = q.q?.trim();
    const specs = await this.prisma.brandSpec.findMany({
      where: { category: q.category, status, ...(term ? { OR: [{ code: { contains: term.toUpperCase() } }, { name: { contains: term, mode: 'insensitive' } }] } : {}) },
      orderBy: [{ category: 'asc' }, { code: 'asc' }, { version: 'desc' }],
      take: 500,
    });
    const codes = [...new Set(specs.map((s) => s.code))];
    const items = codes.length ? await this.prisma.stockItem.findMany({ where: { brandSpecCode: { in: codes } }, select: { id: true, code: true, name: true, unit: true, brandSpecCode: true, isActive: true } }) : [];
    const byCode = new Map<string, typeof items>();
    for (const i of items) byCode.set(i.brandSpecCode!, [...(byCode.get(i.brandSpecCode!) ?? []), i]);
    return specs.map((s) => ({ ...s, items: s.status === 'ACTIVE' ? byCode.get(s.code) ?? [] : [] }));
  }

  async create(dto: BrandSpecDto, u: AuthUser) {
    this.need(u);
    const attributes = this.attrs(dto.attributes);
    const out = await this.prisma.$transaction(async (tx) => {
      const prev = await tx.brandSpec.findFirst({ where: { code: dto.code }, orderBy: { version: 'desc' } });
      if (prev?.status === 'ACTIVE') throw new ConflictException({ code: 'BRAND_SPEC_EXISTS', message: `Mã ${dto.code} đang có quy chuẩn áp dụng: dùng "Phiên bản mới" để đổi` });
      const row = await tx.brandSpec.create({ data: { code: dto.code, version: (prev?.version ?? 0) + 1, category: dto.category, name: dto.name.trim(), specText: dto.specText.trim(), attributes, approvedSuppliers: dto.approvedSuppliers?.trim() || null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'brand_spec.create', entity: 'brand_spec', entityId: row.id, after: { code: row.code, version: row.version, category: row.category, name: row.name } });
      return row;
    });
    return out;
  }

  async revise(id: string, dto: ReviseSpecDto, u: AuthUser) {
    this.need(u);
    const attributes = this.attrs(dto.attributes);
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.brandSpec.findUnique({ where: { id } });
      if (!old) throw new NotFoundException('Không có quy chuẩn này');
      if (old.status !== 'ACTIVE') throw new ConflictException({ code: 'BRAND_SPEC_LOCKED', message: 'Quy chuẩn đã ngừng: lập mới theo mã này' });
      await tx.brandSpec.update({ where: { id }, data: { status: 'RETIRED', retiredAt: new Date(), retiredBy: u.username, retiredReason: `Thay bằng phiên bản ${old.version + 1}: ${dto.reason.trim()}` } });
      const row = await tx.brandSpec.create({ data: { code: old.code, version: old.version + 1, category: old.category, name: dto.name.trim(), specText: dto.specText.trim(), attributes, approvedSuppliers: dto.approvedSuppliers?.trim() || null, supersedesId: old.id, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'brand_spec.revise', entity: 'brand_spec', entityId: row.id, before: { id: old.id, version: old.version, name: old.name, specText: old.specText }, after: { version: row.version, name: row.name, specText: row.specText, reason: dto.reason.trim() } });
      return row;
    });
  }

  async retire(id: string, dto: RetireSpecDto, u: AuthUser) {
    this.need(u);
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.brandSpec.findUnique({ where: { id } });
      if (!old) throw new NotFoundException('Không có quy chuẩn này');
      if (old.status !== 'ACTIVE') throw new ConflictException({ code: 'BRAND_SPEC_LOCKED', message: 'Quy chuẩn đã ngừng rồi' });
      const row = await tx.brandSpec.update({ where: { id }, data: { status: 'RETIRED', retiredAt: new Date(), retiredBy: u.username, retiredReason: dto.reason.trim() } });
      const affected = await tx.stockItem.count({ where: { brandSpecCode: old.code, isActive: true } });
      await this.audit.log(tx, { actor: u.username, action: 'brand_spec.retire', entity: 'brand_spec', entityId: id, after: { code: old.code, version: old.version, reason: row.retiredReason, itemsNowOffSpec: affected }, sensitive: true });
      return { ...row, itemsNowOffSpec: affected };
    });
  }

  /** Gắn mặt hàng kho với mã quy chuẩn / nhóm quy chuẩn (bỏ trống = gỡ) */
  async mapItem(itemId: string, dto: ItemSpecDto, u: AuthUser) {
    this.need(u);
    const code = dto.brandSpecCode?.trim() ? dto.brandSpecCode.trim().toUpperCase() : null;
    const category = dto.specCategory?.trim() ? dto.specCategory.trim() : null;
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.stockItem.findUnique({ where: { id: itemId }, select: { id: true, code: true, brandSpecCode: true, specCategory: true } });
      if (!item) throw new NotFoundException('Không có mặt hàng');
      let cat = category;
      if (code) {
        const spec = await tx.brandSpec.findFirst({ where: { code, status: 'ACTIVE' }, select: { category: true } });
        if (!spec) throw new BadRequestException(`Không có quy chuẩn đang áp dụng mã ${code}`);
        cat = cat ?? spec.category;
      }
      const row = await tx.stockItem.update({ where: { id: itemId }, data: { brandSpecCode: code, specCategory: cat }, select: { id: true, code: true, name: true, brandSpecCode: true, specCategory: true } });
      await this.audit.log(tx, { actor: u.username, action: 'stock_item.spec', entity: 'stock_item', entityId: itemId, before: { brandSpecCode: item.brandSpecCode, specCategory: item.specCategory }, after: { brandSpecCode: code, specCategory: cat } });
      return row;
    });
  }

  /** Mặt hàng thuộc danh mục quy chuẩn và trạng thái; dòng yêu cầu mua lệch quy chuẩn 90 ngày gần nhất */
  async compliance(u: AuthUser, propertyId?: string) {
    const items = await this.prisma.stockItem.findMany({ where: { isActive: true, OR: [{ specCategory: { not: null } }, { brandSpecCode: { not: null } }] }, select: { id: true, code: true, name: true, unit: true, brandSpecCode: true, specCategory: true }, orderBy: { code: 'asc' } });
    const check = await specCheckTx(this.prisma as unknown as Tx, items.map((i) => i.id));
    const mine = u.roles.some((r) => r.propertyId === null) ? null : [...new Set(u.roles.map((r) => r.propertyId!).filter(Boolean))];
    if (propertyId && mine && !mine.includes(propertyId)) throw new ForbiddenException('Bạn không xem được cơ sở này');
    const since = new Date(Date.now() - 90 * 86_400_000);
    const lines = await this.prisma.purchaseRequestLine.findMany({
      where: { specStatus: 'OFF_SPEC', request: { createdAt: { gte: since }, ...(propertyId ? { propertyId } : mine ? { propertyId: { in: mine } } : {}) } },
      select: { id: true, qty: true, itemId: true, request: { select: { id: true, requestNo: true, propertyId: true, status: true, createdAt: true, capexProjectId: true, offSpecReason: true, offSpecWaivedBy: true, capexProject: { select: { code: true, name: true } } } } },
      orderBy: { request: { createdAt: 'desc' } },
      take: 300,
    });
    const names = new Map((await this.prisma.stockItem.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.itemId))] } }, select: { id: true, code: true, name: true } })).map((i) => [i.id, i]));
    return {
      items: items.map((i) => ({ ...i, status: check.get(i.id)?.status ?? 'NOT_GOVERNED' })),
      offSpecLines: lines.map((l) => ({ ...l, qty: l.qty.toString(), item: names.get(l.itemId) ?? null })),
    };
  }
}

@Controller()
export class BrandSpecController {
  constructor(private readonly svc: BrandSpecService) {}

  @Get('brand-specs')
  @Allow(VIEW, 'any')
  list(@Query() q: SpecQuery) {
    return this.svc.list(q);
  }

  @Get('brand-specs/compliance')
  @Allow(VIEW, 'any')
  compliance(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId?: string) {
    return this.svc.compliance(u, propertyId || undefined);
  }

  @Post('brand-specs')
  @Allow([Role.MANAGER, Role.STOREKEEPER], 'any')
  @Perm('PC.SPEC')
  create(@Body() dto: BrandSpecDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(dto, u);
  }

  @Post('brand-specs/:id/revise')
  @Allow([Role.MANAGER, Role.STOREKEEPER], 'any')
  @Perm('PC.SPEC')
  revise(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviseSpecDto, @CurrentUser() u: AuthUser) {
    return this.svc.revise(id, dto, u);
  }

  @Post('brand-specs/:id/retire')
  @Allow([Role.MANAGER, Role.STOREKEEPER], 'any')
  @Perm('PC.SPEC')
  @HttpCode(200)
  retire(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RetireSpecDto, @CurrentUser() u: AuthUser) {
    return this.svc.retire(id, dto, u);
  }

  @Put('stock-items/:id/spec')
  @Allow([Role.MANAGER, Role.STOREKEEPER], 'any')
  @Perm('PC.SPEC')
  mapItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ItemSpecDto, @CurrentUser() u: AuthUser) {
    return this.svc.mapItem(id, dto, u);
  }
}
