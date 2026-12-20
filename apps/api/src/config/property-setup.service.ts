import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OpeningReadinessService } from './opening-readiness';
import { Prisma, PropertyKind, PropertyStatus, Role } from '@lc/db';
import {
  LEGACY_PROPERTY_CODES,
  BLUEPRINT_GROUP_INFO, BLUEPRINT_GROUPS, BLUEPRINT_ISOLATED, blueprintApplies, blueprintGroupsFor, cloneClockPolicy, fromDbDate, hasRooms, propertyShort,
  PROPERTY_TRANSITIONS, remapCode, remapTemplateLines, taxRulesToClone, type BlueprintGroup, type IsoDate, type PropertyStatusCode,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { ApplyBlueprintDto, CreatePropertyDto, PropertyStatusDto } from './dto';

type Tx = Prisma.TransactionClient;
const SKIP = new Set(['id', 'propertyId', 'createdAt', 'updatedAt', 'updatedBy']);

/** Bản sao một dòng danh mục: bỏ khoá, cơ sở, thời điểm tạo và các quan hệ (chỉ giữ giá trị đơn) */
function plain<T extends object>(row: T, parentKey?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (SKIP.has(k) || k === parentKey) continue;
    if (v === null || typeof v !== 'object' || v instanceof Date || Prisma.Decimal.isDecimal(v)) out[k] = v;
    else if (Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object')) out[k] = v;
  }
  return out;
}

/** "101-110, 201-203, V1" -> 101..110, 201..203, V1 (giữ số 0 ở đầu và tiền tố chữ: G01-G04) */
export function expandRooms(spec: string): string[] {
  const out: string[] = [];
  for (const part of spec.split(/[,;\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean)) {
    const m = part.match(/^([A-Z]*)(\d+)-([A-Z]*)(\d+)$/);
    if (!m) {
      if (!/^[A-Z0-9-]{1,12}$/.test(part)) throw new BadRequestException(`Số phòng không hợp lệ: ${part}`);
      out.push(part);
      continue;
    }
    const [, p1, a, p2, b] = m;
    if (p2 && p2 !== p1) throw new BadRequestException(`Khoảng phòng ${part}: hai đầu phải cùng tiền tố`);
    const from = +a, to = +b;
    if (to < from || to - from > 300) throw new BadRequestException(`Khoảng phòng ${part} không hợp lệ (tối đa 300 phòng)`);
    for (let n = from; n <= to; n++) out.push(`${p1}${String(n).padStart(a.length, '0')}`);
  }
  if (new Set(out).size !== out.length) throw new BadRequestException('Danh sách phòng có số trùng');
  return out;
}

/**
 * Thêm cơ sở mới cho chuỗi (thuê thêm khách sạn, nhà hàng, spa): tạo cơ sở ở trạng thái Đang thiết lập,
 * sao chép danh mục từ cơ sở có sẵn, tạo hạng phòng và phòng hàng loạt. Kích hoạt, tạm ngưng, đóng có lý do và ghi nhật ký.
 * Chỉ quản trị toàn chuỗi được làm. Không xoá cơ sở: cơ sở đã đóng giữ dữ liệu để báo cáo, đối chiếu.
 */
@Injectable()
export class PropertySetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly readiness: OpeningReadinessService,
  ) {}

  private chainAdmin(u: AuthUser) {
    if (!u.roles.some((r) => r.role === Role.ADMIN && r.propertyId === null)) throw new ForbiddenException('Chỉ quản trị toàn chuỗi được thêm hoặc đổi trạng thái cơ sở');
  }

  async create(d: CreatePropertyDto, u: AuthUser) {
    this.chainAdmin(u);
    // 20/12/2026: mã cũ (GARDEN, HOTEL, VILLA, CAYSAO, SPA…) đã quy về LE_*: không cho dùng lại làm mã cơ sở mới
    if (LEGACY_PROPERTY_CODES[d.id]) throw new BadRequestException(`${d.id} là mã cũ của ${LEGACY_PROPERTY_CODES[d.id]}, hãy dùng mã dạng LE_<TÊN>`);
    if (await this.prisma.property.findUnique({ where: { id: d.id }, select: { id: true } })) throw new ConflictException(`Mã cơ sở ${d.id} đã có`);
    const kind = d.kind as PropertyKind;
    if (d.roomTypes?.length && !hasRooms(kind)) throw new BadRequestException('Nhà hàng, spa không có phòng lưu trú');
    const from = d.copyFrom ? await this.prisma.property.findUnique({ where: { id: d.copyFrom } }) : null;
    if (d.copyFrom && !from) throw new NotFoundException(`Không có cơ sở mẫu ${d.copyFrom}`);
    const copy = new Set(from ? d.copy ?? [] : []);
    const rooms = (d.roomTypes ?? []).map((t) => ({ ...t, numbers: t.rooms ? expandRooms(t.rooms) : [] }));
    const all = rooms.flatMap((t) => t.numbers);
    if (new Set(all).size !== all.length) throw new BadRequestException('Số phòng trùng giữa các hạng phòng');
    if (new Set(rooms.map((t) => t.code)).size !== rooms.length) throw new BadRequestException('Mã hạng phòng trùng');
    const businessDate = d.businessDate ? new Date(`${d.businessDate}T00:00:00Z`) : from?.businessDate ?? new Date(new Date().toISOString().slice(0, 10));

    return this.prisma.$transaction(async (tx) => {
      await tx.property.create({
        data: {
          id: d.id,
          name: d.name.trim(),
          shortName: d.shortName?.trim() || null,
          kind,
          address: d.address?.trim() || null,
          businessDate,
          serviceChargeBp: d.serviceChargeBp ?? from?.serviceChargeBp ?? 500,
          defaultVatBp: d.defaultVatBp ?? from?.defaultVatBp ?? 800,
          timezone: from?.timezone ?? 'Asia/Ho_Chi_Minh',
          status: PropertyStatus.SETUP,
        },
      });
      const copied: Record<string, number> = {};
      // Kho chính để mua hàng, xuất dùng (trước khi chép kho phụ của cơ sở mẫu)
      const short = propertyShort(d.id);
      await tx.warehouse.create({ data: { propertyId: d.id, code: `${short}-MAIN`, name: 'Kho chính', usaliDept: kind === 'SPA' ? 'SPA' : 'FB' } });
      // Phase 177: chép theo nhóm từ cơ sở mẫu (chỉ danh mục, quy tắc; không chép sổ sách vận hành)
      if (from) Object.assign(copied, (await this.applyGroups(tx, { id: from.id, businessDate: from.businessDate }, { id: d.id, businessDate }, blueprintGroupsFor(kind, [...copy]), u.username)).copied);
      // Danh mục mặc định cho cơ sở lưu trú khi không sao chép (giống dữ liệu nền)
      if (hasRooms(kind) && !copy.has('SALES')) Object.assign(copied, await this.defaultSales(tx, d.id));

      let roomCount = 0;
      for (const t of rooms) {
        const rt = await tx.roomType.create({ data: { propertyId: d.id, code: t.code, name: t.name.trim(), maxAdults: t.maxAdults, baseRate: BigInt(t.baseRate) } });
        if (t.numbers.length) await tx.room.createMany({ data: t.numbers.map((number) => ({ propertyId: d.id, roomTypeId: rt.id, number })) });
        roomCount += t.numbers.length;
      }
      if (d.einvoiceSuffix) await tx.eInvoiceSeries.create({ data: { propertyId: d.id, suffix: d.einvoiceSuffix, updatedBy: u.username } });

      const summary = { kind, copyFrom: from?.id ?? null, copied, roomTypes: rooms.length, rooms: roomCount, einvoiceSuffix: d.einvoiceSuffix ?? null };
      await this.audit.log(tx, { actor: u.username, propertyId: d.id, action: 'property.create', entity: 'property', entityId: d.id, after: { name: d.name, status: 'SETUP', ...summary } });
      return { id: d.id, status: 'SETUP' as const, ...summary };
    });
  }

  async setStatus(id: string, d: PropertyStatusDto, u: AuthUser) {
    this.chainAdmin(u);
    const p = await this.prisma.property.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    if (!PROPERTY_TRANSITIONS[p.status as PropertyStatusCode].includes(d.status)) throw new BadRequestException(`Không chuyển được từ trạng thái ${p.status} sang ${d.status}`);
    if (d.status === 'CLOSED') {
      const inHouse = await this.prisma.reservation.count({ where: { propertyId: id, status: 'CHECKED_IN' } });
      if (inHouse) throw new BadRequestException(`Còn ${inHouse} đặt phòng đang ở, trả phòng hết trước khi đóng cơ sở`);
      const future = await this.prisma.reservation.count({ where: { propertyId: id, status: { in: ['CONFIRMED', 'TENTATIVE', 'WAITLIST'] }, checkOut: { gt: p.businessDate } } });
      if (future) throw new BadRequestException(`Còn ${future} đặt phòng sắp tới, huỷ hoặc chuyển cơ sở trước khi đóng`);
    }
    if (d.status === 'ACTIVE' && hasRooms(p.kind) && !(await this.prisma.room.count({ where: { propertyId: id, isActive: true } })))
      throw new BadRequestException('Cơ sở lưu trú chưa có phòng nào: thêm hạng phòng và phòng trước khi kích hoạt');
    // Phase 162: khai trương lần đầu cần mọi hạng mục sẵn sàng bắt buộc đã được quản trị toàn chuỗi ký
    if (d.status === 'ACTIVE' && p.status === 'SETUP') {
      const block = await this.readiness.blockers(id);
      if (block.length) throw new ConflictException({ statusCode: 409, code: 'READINESS_GATE_BLOCKED', message: `Chưa đủ điều kiện khai trương: ${block.join('; ')}` });
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.property.update({
        where: { id },
        data: { status: d.status, openedOn: d.status === 'ACTIVE' && !p.openedOn ? p.businessDate : undefined, closedOn: d.status === 'CLOSED' ? p.businessDate : undefined },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: id, action: `property.status.${d.status.toLowerCase()}`, entity: 'property', entityId: id, before: { status: p.status }, after: { status: d.status, reason: d.reason } });
      return { id, status: d.status };
    });
  }

  // ---------------------------------------------------------------- Phase 177: nhân bản thiết lập từ cơ sở mẫu

  /** Sổ sách vận hành của cơ sở: phải bằng 0 mới được áp mẫu (cơ sở mới, chưa phát sinh) */
  async footprint(db: Tx | PrismaService, pid: string) {
    const [reservations, folios, payments, glLines, stockDocs, purchaseOrders, arInvoices, payrollRuns, einvoices] = await Promise.all([
      db.reservation.count({ where: { propertyId: pid } }),
      db.folio.count({ where: { propertyId: pid } }),
      db.payment.count({ where: { propertyId: pid } }),
      db.glLine.count({ where: { propertyId: pid } }),
      db.stockDoc.count({ where: { propertyId: pid } }),
      db.purchaseOrder.count({ where: { propertyId: pid } }),
      db.arInvoice.count({ where: { propertyId: pid } }),
      db.payrollRun.count({ where: { propertyId: pid } }),
      db.eInvoice.count({ where: { propertyId: pid } }),
    ]);
    return { reservations, folios, payments, glLines, stockDocs, purchaseOrders, arInvoices, payrollRuns, einvoices };
  }

  /** Xem trước mẫu: số mục của từng nhóm ở cơ sở mẫu, các phần dùng chung toàn chuỗi, các sổ sách không bao giờ chép */
  async blueprint(from: string, u: AuthUser) {
    this.chainAdmin(u);
    const p = await this.prisma.property.findUnique({ where: { id: from }, select: { id: true, name: true, kind: true, status: true, businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở mẫu');
    const w = { propertyId: from };
    const [segments, sources, services, ratePlans, outlets, menuItems, recipeLines, spaServices, spaResources, shifts, taxRules, scWeights, earnRates, templates, readiness, checkpoints, coverage, warehouses, hkCredits, messageTemplates, automations, voiceRules, clock, qaTemplates, chainTaxRules] = await Promise.all([
      this.prisma.marketSegment.count({ where: w }), this.prisma.bookingSource.count({ where: w }), this.prisma.specialService.count({ where: w }), this.prisma.ratePlan.count({ where: w }),
      this.prisma.fnbOutlet.count({ where: { ...w, isActive: true } }), this.prisma.fnbMenuItem.count({ where: { isActive: true, outlet: { ...w, isActive: true } } }), this.prisma.menuRecipeLine.count({ where: { menuItem: { isActive: true, outlet: { ...w, isActive: true } } } }),
      this.prisma.spaService.count({ where: w }), this.prisma.spaResource.count({ where: w }), this.prisma.shift.count({ where: w }),
      this.prisma.chargeTaxRule.count({ where: { ...w, retiredAt: null } }), this.prisma.scDeptWeight.count({ where: w }), this.prisma.loyaltyEarnRate.count({ where: w }), this.prisma.journalTemplate.count({ where: { ...w, isActive: true } }),
      this.prisma.propertyReadinessItem.count({ where: w }), this.prisma.inspectionCheckpoint.count({ where: { ...w, isActive: true } }), this.prisma.safetyCoverageRule.count({ where: { ...w, isActive: true } }),
      this.prisma.warehouse.count({ where: { ...w, isActive: true, NOT: { code: `${propertyShort(from)}-MAIN` } } }), this.prisma.hkCreditWeight.count({ where: w }), this.prisma.messageTemplate.count({ where: w }),
      this.prisma.automationRule.count({ where: { ...w, isActive: true } }), this.prisma.voiceAutoRule.count({ where: w }), this.prisma.clockPolicy.count({ where: w }),
      this.prisma.qaTemplate.count({ where: { isActive: true } }), this.prisma.chargeTaxRule.count({ where: { propertyId: null, retiredAt: null } }),
    ]);
    const items: Record<BlueprintGroup, Record<string, number>> = {
      SALES: { segments, sources, services, ratePlans },
      FNB: { outlets, menuItems, recipeLines },
      SPA: { spaServices, spaResources },
      HR: { shifts },
      FINANCE: { taxRules, scWeights, earnRates, templates },
      QA: { readiness, checkpoints, coverage },
      OPS: { warehouses, hkCredits, messageTemplates, automations, voiceRules, clockPolicy: clock },
    };
    return {
      property: { id: p.id, name: p.name, kind: p.kind, status: p.status, businessDate: fromDbDate(p.businessDate) },
      groups: BLUEPRINT_GROUPS.map((g) => ({ group: g, ...BLUEPRINT_GROUP_INFO[g], appliesToSource: blueprintApplies(g, p.kind), items: items[g], total: Object.values(items[g]).reduce((a, b) => a + b, 0) })),
      chainShared: { qaTemplates, chainTaxRules },
      isolated: BLUEPRINT_ISOLATED,
    };
  }

  /**
   * Áp mẫu cho cơ sở đã tạo (đang thiết lập, chưa có sổ sách): chỉ thêm mục còn thiếu, không ghi đè mục đã có.
   * Dùng khi tạo cơ sở mà chưa chọn sao chép, hoặc cần thêm nhóm sau.
   */
  async applyBlueprint(target: string, d: ApplyBlueprintDto, u: AuthUser) {
    this.chainAdmin(u);
    if (d.copyFrom === target) throw new BadRequestException('Cơ sở mẫu trùng cơ sở nhận');
    const [to, from] = await Promise.all([
      this.prisma.property.findUnique({ where: { id: target }, select: { id: true, kind: true, status: true, businessDate: true } }),
      this.prisma.property.findUnique({ where: { id: d.copyFrom }, select: { id: true, businessDate: true } }),
    ]);
    if (!to) throw new NotFoundException('Không có cơ sở nhận');
    if (!from) throw new NotFoundException(`Không có cơ sở mẫu ${d.copyFrom}`);
    if (to.status !== PropertyStatus.SETUP) throw new ConflictException({ statusCode: 409, code: 'BLUEPRINT_TARGET_ACTIVE', message: 'Chỉ áp mẫu cho cơ sở đang thiết lập (chưa kích hoạt)' });
    const groups = blueprintGroupsFor(to.kind, d.copy);
    if (!groups.length) throw new BadRequestException('Không có nhóm nào áp dụng được cho loại cơ sở này');
    return this.prisma.$transaction(async (tx) => {
      // khoá cơ sở nhận: không cho ghi sổ chen vào giữa lúc kiểm và chép
      await tx.$queryRaw`SELECT id FROM properties WHERE id = ${target} FOR UPDATE`;
      const fp = await this.footprint(tx, target);
      const used = Object.entries(fp).filter(([, n]) => n > 0);
      if (used.length) throw new ConflictException({ statusCode: 409, code: 'BLUEPRINT_TARGET_HAS_LEDGER', message: `Cơ sở nhận đã có sổ sách vận hành (${used.map(([k, n]) => `${k} ${n}`).join(', ')}): không áp mẫu`, footprint: fp });
      const r = await this.applyGroups(tx, from, { id: target, businessDate: to.businessDate }, groups, u.username);
      await this.audit.log(tx, { actor: u.username, propertyId: target, action: 'property.blueprint', entity: 'property', entityId: target, after: { copyFrom: from.id, groups, copied: r.copied, skipped: r.skipped } });
      return { id: target, copyFrom: from.id, groups, ...r };
    }, { timeout: 60_000, maxWait: 20_000 });
  }

  /** Chép các nhóm; trả số mục đã chép và số mục bỏ qua vì cơ sở nhận đã có (theo mã / tên) */
  private async applyGroups(tx: Tx, from: { id: string; businessDate: Date }, to: { id: string; businessDate: Date }, groups: BlueprintGroup[], actor: string) {
    const copied: Record<string, number> = {};
    const skipped: Record<string, number> = {};
    const add = (r: Record<string, [number, number]>) => {
      for (const [k, [c, s]] of Object.entries(r)) {
        copied[k] = (copied[k] ?? 0) + c;
        if (s) skipped[k] = (skipped[k] ?? 0) + s;
      }
    };
    for (const g of groups) {
      if (g === 'SALES') add(await this.copySales(tx, from.id, to.id));
      else if (g === 'FNB') add(await this.copyFnb(tx, from.id, to.id));
      else if (g === 'SPA') add({ spaServices: await this.copyRows(tx, 'spaService', from.id, to.id), spaResources: await this.copyRows(tx, 'spaResource', from.id, to.id) });
      else if (g === 'HR') add({ shifts: await this.copyRows(tx, 'shift', from.id, to.id) });
      else if (g === 'FINANCE') add(await this.copyFinance(tx, from, to, actor));
      else if (g === 'QA') add(await this.copyQa(tx, from.id, to.id, actor));
      else if (g === 'OPS') add(await this.copyOps(tx, from.id, to.id, actor));
    }
    return { copied, skipped };
  }

  /** Chép danh mục có khoá duy nhất theo cơ sở (mã / tên): mục đã có ở cơ sở nhận thì bỏ qua. Trả [đã chép, bỏ qua] */
  private async copyRows(tx: Tx, model: 'marketSegment' | 'bookingSource' | 'specialService' | 'shift' | 'spaService' | 'spaResource' | 'scDeptWeight' | 'loyaltyEarnRate' | 'hkCreditWeight' | 'voiceAutoRule' | 'safetyCoverageRule' | 'messageTemplate', from: string, to: string, extra: Record<string, unknown> = {}, where: Record<string, unknown> = {}): Promise<[number, number]> {
    const delegate = tx[model] as unknown as { findMany(a: object): Promise<object[]>; createMany(a: object): Promise<{ count: number }> };
    const rows = await delegate.findMany({ where: { propertyId: from, ...where } });
    if (!rows.length) return [0, 0];
    const n = (await delegate.createMany({ data: rows.map((r) => ({ ...plain(r), ...extra, propertyId: to })), skipDuplicates: true })).count;
    return [n, rows.length - n];
  }

  private async copySales(tx: Tx, from: string, to: string): Promise<Record<string, [number, number]>> {
    const segments = await this.copyRows(tx, 'marketSegment', from, to);
    const sources = await this.copyRows(tx, 'bookingSource', from, to);
    const services = await this.copyRows(tx, 'specialService', from, to);
    // Mã giá: chép tên, điều kiện, gói kèm; giá theo hạng phòng nhập lại vì hạng phòng khác nhau
    const have = new Set((await tx.ratePlan.findMany({ where: { propertyId: to }, select: { code: true } })).map((x) => x.code));
    const plans = await tx.ratePlan.findMany({ where: { propertyId: from }, include: { packages: true } });
    const todo = plans.filter((p) => !have.has(p.code));
    for (const p of todo) await tx.ratePlan.create({ data: { ...(plain(p) as Prisma.RatePlanUncheckedCreateInput), propertyId: to, packages: { create: p.packages.map((k) => plain(k, 'ratePlanId') as Prisma.RatePlanPackageCreateWithoutRatePlanInput) } } });
    return { segments, sources, services, ratePlans: [todo.length, plans.length - todo.length] };
  }

  private async copyFnb(tx: Tx, from: string, to: string): Promise<Record<string, [number, number]>> {
    const have = new Set((await tx.fnbOutlet.findMany({ where: { propertyId: to }, select: { code: true } })).map((x) => x.code));
    const outlets = await tx.fnbOutlet.findMany({ where: { propertyId: from, isActive: true }, include: { items: { where: { isActive: true }, include: { recipe: true } }, tables: true } });
    const todo = outlets.filter((o) => !have.has(o.code));
    let items = 0, recipes = 0;
    for (const o of todo) {
      await tx.fnbOutlet.create({
        data: {
          ...(plain(o) as Prisma.FnbOutletUncheckedCreateInput),
          propertyId: to,
          // Phase 177: định lượng món (công thức trừ kho) đi kèm món; mã hàng kho dùng chung toàn chuỗi
          items: { create: o.items.map((i) => ({ ...(plain(i, 'outletId') as Prisma.FnbMenuItemCreateWithoutOutletInput), recipe: { create: i.recipe.map((r) => ({ itemId: r.itemId, qty: r.qty })) } })) },
          tables: { create: o.tables.map((t) => plain(t, 'outletId') as Prisma.FnbTableCreateWithoutOutletInput) },
        },
      });
      items += o.items.length;
      recipes += o.items.reduce((a, i) => a + i.recipe.length, 0);
    }
    return { outlets: [todo.length, outlets.length - todo.length], menuItems: [items, 0], recipeLines: [recipes, 0] };
  }

  /** Thuế theo bộ phận (quy tắc riêng cơ sở), tỉ trọng phí phục vụ, tỉ lệ tích điểm, bút toán định kỳ mẫu */
  private async copyFinance(tx: Tx, from: { id: string; businessDate: Date }, to: { id: string; businessDate: Date }, actor: string): Promise<Record<string, [number, number]>> {
    const rules = await tx.chargeTaxRule.findMany({ where: { propertyId: from.id, retiredAt: null } });
    const haveDept = new Set((await tx.chargeTaxRule.findMany({ where: { propertyId: to.id, retiredAt: null }, select: { department: true } })).map((x) => x.department));
    const pick = taxRulesToClone(rules.map((r) => ({ ...r, effectiveFrom: fromDbDate(r.effectiveFrom), retired: false })), fromDbDate(from.businessDate), fromDbDate(to.businessDate) as IsoDate).filter((r) => !haveDept.has(r.department));
    for (const r of pick) {
      const { cloneFrom, retired: _r, effectiveFrom: _e, retiredAt: _a, retiredBy: _b, createdBy: _c, ...rest } = r;
      await tx.chargeTaxRule.create({ data: { ...(plain(rest) as Prisma.ChargeTaxRuleUncheckedCreateInput), propertyId: to.id, effectiveFrom: new Date(`${cloneFrom}T00:00:00Z`), createdBy: actor, note: `Chép từ ${from.id}${r.note ? `: ${r.note}` : ''}`.slice(0, 500) } });
    }
    const taxSkipped = rules.length && haveDept.size ? new Set(rules.filter((r) => haveDept.has(r.department)).map((r) => r.department)).size : 0;
    const scWeights = await this.copyRows(tx, 'scDeptWeight', from.id, to.id, { updatedBy: actor });
    const earnRates = await this.copyRows(tx, 'loyaltyEarnRate', from.id, to.id, { updatedBy: actor });
    // bút toán mẫu: mã duy nhất toàn chuỗi -> đổi tiền tố cơ sở; dòng gắn cơ sở mẫu chuyển sang cơ sở mới
    const tpls = await tx.journalTemplate.findMany({ where: { propertyId: from.id, isActive: true } });
    const codes = tpls.map((t) => remapCode(t.code, from.id, to.id));
    const taken = new Set((await tx.journalTemplate.findMany({ where: { code: { in: codes } }, select: { code: true } })).map((x) => x.code));
    let tCopied = 0;
    for (const [i, t] of tpls.entries()) {
      if (taken.has(codes[i])) continue;
      const lines = remapTemplateLines((Array.isArray(t.lines) ? t.lines : []) as { propertyId?: string | null }[], from.id, to.id);
      await tx.journalTemplate.create({ data: { code: codes[i], name: t.name, voucherType: t.voucherType, propertyId: to.id, description: t.description, lines: lines as Prisma.InputJsonValue, createdBy: actor } });
      tCopied++;
    }
    return { taxRules: [pick.length, taxSkipped], scWeights, earnRates, templates: [tCopied, tpls.length - tCopied] };
  }

  /** Hạng mục sẵn sàng khai trương (mở lại từ đầu), điểm tuần tra (mã QR mới), định mức trực an toàn */
  private async copyQa(tx: Tx, from: string, to: string, actor: string): Promise<Record<string, [number, number]>> {
    const items = await tx.propertyReadinessItem.findMany({ where: { propertyId: from }, orderBy: { createdAt: 'asc' } });
    const r = items.length ? (await tx.propertyReadinessItem.createMany({ data: items.map((x) => ({ propertyId: to, code: x.code, title: x.title, mandatory: x.mandatory, owner: x.owner, status: 'OPEN', createdBy: actor })), skipDuplicates: true })).count : 0;
    const have = new Set((await tx.inspectionCheckpoint.findMany({ where: { propertyId: to }, select: { code: true } })).map((x) => x.code));
    const cps = (await tx.inspectionCheckpoint.findMany({ where: { propertyId: from, isActive: true } })).filter((c) => !have.has(c.code));
    if (cps.length) await tx.inspectionCheckpoint.createMany({ data: cps.map((c) => ({ propertyId: to, code: c.code, name: c.name, kind: c.kind, location: c.location, frequency: c.frequency, requiresPhoto: c.requiresPhoto, qrToken: randomBytes(18).toString('base64url'), createdBy: actor })) });
    const coverage = await this.copyRows(tx, 'safetyCoverageRule', from, to, { updatedBy: actor }, { isActive: true });
    return { readiness: [r, items.length - r], checkpoints: [cps.length, have.size ? (await tx.inspectionCheckpoint.count({ where: { propertyId: from, isActive: true } })) - cps.length : 0], coverage };
  }

  /** Kho phụ (không tồn kho), điểm công buồng phòng, mẫu tin nhắn, quy tắc tự động (tắt), loa tự động, chấm công (bỏ vị trí cũ) */
  private async copyOps(tx: Tx, from: string, to: string, actor: string): Promise<Record<string, [number, number]>> {
    const whs = await tx.warehouse.findMany({ where: { propertyId: from, isActive: true, NOT: { code: `${propertyShort(from)}-MAIN` } } });
    const codes = whs.map((w) => remapCode(w.code, from, to));
    const taken = new Set((await tx.warehouse.findMany({ where: { code: { in: codes } }, select: { code: true } })).map((x) => x.code));
    const wTodo = whs.map((w, i) => ({ w, code: codes[i] })).filter((x) => !taken.has(x.code));
    if (wTodo.length) await tx.warehouse.createMany({ data: wTodo.map(({ w, code }) => ({ propertyId: to, code, name: w.name, usaliDept: w.usaliDept })) });
    const hkCredits = await this.copyRows(tx, 'hkCreditWeight', from, to, { updatedBy: actor });
    const messageTemplates = await this.copyRows(tx, 'messageTemplate', from, to, { updatedBy: actor });
    const voiceRules = await this.copyRows(tx, 'voiceAutoRule', from, to, { updatedBy: actor });
    // quy tắc tự động: bản mới nhất đang bật của từng mã, chép ở trạng thái TẮT để quản lý cơ sở mới kiểm rồi bật
    const haveRules = new Set((await tx.automationRule.findMany({ where: { propertyId: to }, select: { code: true } })).map((x) => x.code));
    const latest = new Map<string, Awaited<ReturnType<typeof tx.automationRule.findMany>>[number]>();
    for (const r of await tx.automationRule.findMany({ where: { propertyId: from, isActive: true }, orderBy: [{ code: 'asc' }, { version: 'desc' }] })) if (!latest.has(r.code)) latest.set(r.code, r);
    const rTodo = [...latest.values()].filter((r) => !haveRules.has(r.code));
    if (rTodo.length) await tx.automationRule.createMany({ data: rTodo.map((r) => ({ propertyId: to, code: r.code, version: 1, name: r.name, trigger: r.trigger, match: r.match, conditions: r.conditions as Prisma.InputJsonValue, actions: r.actions as Prisma.InputJsonValue, maxRunsPerDay: r.maxRunsPerDay, isActive: false, createdBy: actor })) });
    let clock: [number, number] = [0, 0];
    const cp = await tx.clockPolicy.findUnique({ where: { propertyId: from } });
    if (cp) {
      const exists = await tx.clockPolicy.findUnique({ where: { propertyId: to }, select: { propertyId: true } });
      if (exists) clock = [0, 1];
      else {
        const c = cloneClockPolicy({ ...cp, lat: cp.lat, lng: cp.lng });
        await tx.clockPolicy.create({ data: { propertyId: to, enforce: c.enforce, allowedCidrs: c.allowedCidrs, allowedBssids: c.allowedBssids, lat: null, lng: null, radiusM: null, requireCheckpoint: c.requireCheckpoint, maxAccuracyM: c.maxAccuracyM, updatedBy: actor } });
        clock = [1, 0];
      }
    }
    return { warehouses: [wTodo.length, whs.length - wTodo.length], hkCredits, messageTemplates, automations: [rTodo.length, latest.size - rTodo.length], voiceRules, clockPolicy: clock };
  }

  /** Phân khúc và nguồn khách mặc định (như dữ liệu nền) */
  private async defaultSales(tx: Tx, to: string) {
    const segs = ['Retail', 'Corporate', 'Corporate group', 'Contract', 'Tour group', 'Wholesale', 'MICE', 'Complimentary', 'House use'];
    await tx.marketSegment.createMany({ data: segs.map((name, i) => ({ propertyId: to, name, sortOrder: i + 1 })) });
    const src: [string, 'DIRECT' | 'WALK_IN' | 'OTA' | 'AGENT' | 'OTHER', string][] = [
      ['DIRECT', 'DIRECT', 'Retail'], ['Walk-in', 'WALK_IN', 'Retail'], ['Website', 'DIRECT', 'Retail'], ['Booking.com', 'OTA', 'Retail'], ['Agoda', 'OTA', 'Retail'],
      ['Expedia', 'OTA', 'Retail'], ['Traveloka', 'OTA', 'Retail'], ['Trip.com', 'OTA', 'Retail'], ['GROUP', 'OTHER', 'Tour group'], ['TA', 'AGENT', 'Wholesale'], ['CORPORATE', 'AGENT', 'Corporate'],
    ];
    await tx.bookingSource.createMany({ data: src.map(([name, kind, defaultSegment], i) => ({ propertyId: to, name, kind, defaultSegment, sortOrder: i + 1 })) });
    return { segments: segs.length, sources: src.length };
  }
}
