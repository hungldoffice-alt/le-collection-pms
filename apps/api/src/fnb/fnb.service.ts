import { VoiceAnnouncer } from '../announcements/voice-announcer.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { routeFolioTx } from '../folio/routing';
import { assertRoomChargeLimitTx } from '../folio/room-charge';
import { FnbCheck, FnbCheckItem, FnbCheckStatus as C, FnbSettlement, FolioStatus, PaymentMethod, Prisma, PropertyKind, ReservationStatus, Role } from '@lc/db';
import { allocate, DEPARTMENTS, DepartmentCode } from '@lc/shared';
import { randomBytes } from 'crypto';
import { AuthUser, can, hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { memberByPhoneTx } from '../loyalty/wallet';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { AddItemsDto, CreateMenuItemDto, CreateOutletDto, DiscountDto, OpenCheckDto, PayDto, SettleDto, SplitDto, UpdateMenuItemDto } from './dto';

/** Phục vụ, thu ngân được giảm tối đa 20%; cao hơn (tới 50%) cần quản lý */
export const FNB_STAFF_MAX_DISCOUNT_PCT = 20;
/** Bill đã tính tiền mà phiếu bếp quá ngần này phút chưa bấm Xong thì coi là phiếu sót */
const LEFTOVER_MINUTES = 60;
const DEPT_LABEL: Record<string, string> = { FB_FOOD: 'Đồ ăn', FB_BEVERAGE: 'Đồ uống', FB_ALCOHOL: 'Bia, rượu' };

type ItemLike = Pick<FnbCheckItem, 'department' | 'unitPrice' | 'quantity' | 'voidedAt'>;

/** Khu chế biến của món: theo khai báo trên thực đơn, không có thì đồ uống về bar, còn lại về bếp nóng. */
export function stationOf(m: { station: string | null; department: string }) {
  return m.station ?? (m.department === 'FB_BEVERAGE' || m.department === 'FB_ALCOHOL' ? 'BAR' : 'KITCHEN');
}

/** Tổng tiền order: giảm giá chia theo bộ phận bằng phương pháp số dư lớn nhất để tổng luôn khớp. */
export function checkTotals(items: ItemLike[], discountBp: number) {
  const live = items.filter((i) => !i.voidedAt);
  const byDept = new Map<string, bigint>();
  for (const i of live) byDept.set(i.department, (byDept.get(i.department) ?? 0n) + i.unitPrice * BigInt(i.quantity));
  const depts = [...byDept.keys()].sort();
  const subtotal = depts.reduce((a, d) => a + byDept.get(d)!, 0n);
  const discount = (subtotal * BigInt(discountBp)) / 10000n;
  const cut = allocate(discount, depts.map((d) => byDept.get(d)!));
  const departments = depts.map((d, i) => ({ department: d, subtotal: byDept.get(d)!, discount: cut[i], total: byDept.get(d)! - cut[i] }));
  return { subtotal, discount, total: subtotal - discount, departments };
}

@Injectable()
export class FnbService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly folio: FolioService,
    private readonly audit: AuditService,
    private readonly rt: RealtimeGateway,
    @Optional() private readonly voice?: VoiceAnnouncer,
  ) {}

  // ------------------------------------------------------------ điểm bán, thực đơn

  /** Điểm bán của cơ sở kèm sơ đồ bàn và order đang mở của từng bàn */
  async outlets(propertyId: string) {
    const outlets = await this.prisma.fnbOutlet.findMany({
      where: { propertyId, isActive: true },
      include: { tables: { where: { isActive: true }, orderBy: { sort: 'asc' } }, checks: { where: { status: C.OPEN }, include: { items: true } } },
      orderBy: { name: 'asc' },
    });
    // bill đã thanh toán trong 24 giờ qua: để tra lại, in lại hoặc quản lý mở lại
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    const closed = await this.prisma.fnbCheck.findMany({
      where: { outletId: { in: outlets.map((o) => o.id) }, status: C.SETTLED, settledAt: { gte: since } },
      include: { items: true, table: { select: { name: true } } },
      orderBy: { settledAt: 'desc' },
      take: 200,
    });
    return outlets.map(({ checks, ...o }) => ({
      ...o,
      closedChecks: closed.filter((c) => c.outletId === o.id).slice(0, 40).map((c) => ({ id: c.id, number: c.number, table: c.table?.name ?? null, guestName: c.guestName, settlement: c.settlement, settledAt: c.settledAt, settledBy: c.settledBy, total: checkTotals(c.items, c.discountBp).total })),
      openChecks: checks.map((c) => ({ id: c.id, number: c.number, tableId: c.tableId, covers: c.covers, guestName: c.guestName, openedAt: c.openedAt, total: checkTotals(c.items, c.discountBp).total, pending: c.items.filter((i) => !i.sentAt && !i.voidedAt && !i.held).length, held: c.items.filter((i) => !i.sentAt && !i.voidedAt && i.held).length })),
    }));
  }

  async createOutlet(propertyId: string, dto: CreateOutletDto) {
    if (await this.prisma.fnbOutlet.findUnique({ where: { propertyId_code: { propertyId, code: dto.code } } })) throw new ConflictException('Mã điểm bán đã có');
    return this.prisma.fnbOutlet.create({ data: { propertyId, ...dto } });
  }

  async menu(outletId: string) {
    const o = await this.prisma.fnbOutlet.findUnique({ where: { id: outletId }, include: { items: { orderBy: [{ sort: 'asc' }, { name: 'asc' }] } } });
    if (!o) throw new NotFoundException('Không có điểm bán');
    return o.items;
  }

  async createItem(outletId: string, dto: CreateMenuItemDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const o = await tx.fnbOutlet.findUnique({ where: { id: outletId } });
      if (!o) throw new NotFoundException('Không có điểm bán');
      if (await tx.fnbMenuItem.findUnique({ where: { outletId_code: { outletId, code: dto.code } } })) throw new ConflictException(`Mã món ${dto.code} đã có`);
      const it = await tx.fnbMenuItem.create({ data: { outletId, code: dto.code, name: dto.name, category: dto.category, department: dto.department, price: BigInt(dto.price), station: dto.station ?? null } });
      await this.audit.log(tx, { actor: u.username, propertyId: o.propertyId, action: 'fnb.item.create', entity: 'fnb_menu_item', entityId: it.id, after: it });
      return it;
    });
  }

  async updateItem(id: string, dto: UpdateMenuItemDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.fnbMenuItem.findUnique({ where: { id }, include: { outlet: true } });
      if (!before) throw new NotFoundException('Không có món');
      const it = await tx.fnbMenuItem.update({ where: { id }, data: { ...dto, price: dto.price === undefined ? undefined : BigInt(dto.price) } });
      await this.audit.log(tx, { actor: u.username, propertyId: before.outlet.propertyId, action: 'fnb.item.update', entity: 'fnb_menu_item', entityId: id, before: { ...before, outlet: undefined }, after: it });
      return it;
    });
  }

  // ------------------------------------------------------------ order

  async open(outletId: string, dto: OpenCheckDto, u: AuthUser) {
    const o = await this.prisma.fnbOutlet.findUnique({ where: { id: outletId } });
    if (!o || !o.isActive) throw new NotFoundException('Không có điểm bán');
    if (dto.tableId && !(await this.prisma.fnbTable.findFirst({ where: { id: dto.tableId, outletId, isActive: true } }))) throw new NotFoundException('Bàn không thuộc điểm bán này');
    let guestName = dto.guestName;
    if (dto.reservationId) {
      const r = await this.inHouseReservation(dto.reservationId);
      guestName ||= r.guest.fullName;
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const c = await tx.fnbCheck.create({
          data: { number: `${o.code}-${randomBytes(3).toString('hex').toUpperCase()}`, propertyId: o.propertyId, outletId, tableId: dto.tableId, covers: dto.covers ?? 1, guestName, reservationId: dto.reservationId, openedBy: u.username },
        });
        await this.audit.log(tx, { actor: u.username, propertyId: o.propertyId, action: 'fnb.check.open', entity: 'fnb_check', entityId: c.id, after: c });
        return c;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Bàn này đang có order mở');
      throw e;
    }
  }

  async get(id: string) {
    const c = await this.prisma.fnbCheck.findUnique({
      where: { id },
      include: { items: { orderBy: { createdAt: 'asc' } }, table: { select: { name: true } }, outlet: { select: { name: true, code: true, propertyId: true } }, reservation: { select: { code: true, propertyId: true, rooms: { select: { room: { select: { number: true } } } } } } },
    });
    if (!c) throw new NotFoundException('Không có order');
    const { reservation, ...rest } = c;
    return { ...rest, inHouse: reservation ? { code: reservation.code, propertyId: reservation.propertyId, rooms: reservation.rooms.map((r) => r.room.number) } : null, totals: checkTotals(c.items, c.discountBp) };
  }

  async addItems(id: string, dto: AddItemsDto, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const c = await this.lockOpen(tx, id);
      const menu = await tx.fnbMenuItem.findMany({ where: { id: { in: dto.items.map((i) => i.menuItemId) }, outletId: c.outletId, isActive: true } });
      const byId = new Map(menu.map((m) => [m.id, m]));
      for (const line of dto.items) {
        const m = byId.get(line.menuItemId);
        if (!m) throw new BadRequestException('Món không có trong thực đơn của điểm bán này');
        const course = line.course ?? 0;
        await tx.fnbCheckItem.create({ data: { checkId: id, menuItemId: m.id, name: m.name, department: m.department, unitPrice: m.price, quantity: line.quantity, note: line.note, course, held: !!line.hold && course > 0, station: stationOf(m), createdBy: u.username } });
      }
    });
    return this.get(id);
  }

  /**
   * Báo bếp/bar: các món chưa gửi (trừ món đang giữ chờ gọi lượt) tách thành phiếu theo khu chế biến và lượt,
   * mỗi phiếu phát qua WebSocket cho màn hình bếp của khu đó.
   */
  async send(id: string, u: AuthUser) {
    return this.dispatch(id, u, { held: false });
  }

  /** Gọi lượt (fire course): thả các món đang giữ của lượt này và báo bếp ngay. */
  async fire(id: string, course: number, u: AuthUser) {
    return this.dispatch(id, u, { course, release: true });
  }

  private async dispatch(id: string, u: AuthUser, f: { held?: boolean; course?: number; release?: boolean }) {
    const out = await this.prisma.$transaction(async (tx) => {
      const c = await this.lockOpen(tx, id);
      if (f.release) {
        const n = await tx.fnbCheckItem.updateMany({ where: { checkId: id, course: f.course, held: true, voidedAt: null }, data: { held: false } });
        if (!n.count) throw new ConflictException(`Không có món nào đang giữ ở lượt ${f.course}`);
      }
      const pending = await tx.fnbCheckItem.findMany({ where: { checkId: id, sentAt: null, voidedAt: null, held: false, ...(f.course !== undefined ? { course: f.course } : {}) }, orderBy: [{ course: 'asc' }, { createdAt: 'asc' }] });
      if (!pending.length) throw new ConflictException('Không có món mới để báo bếp');
      const now = new Date();
      const table = c.tableId ? await tx.fnbTable.findUnique({ where: { id: c.tableId } }) : null;
      const groups = new Map<string, FnbCheckItem[]>();
      for (const p of pending) groups.set(`${p.station}|${p.course}`, [...(groups.get(`${p.station}|${p.course}`) ?? []), p]);
      const tickets = [];
      for (const [key, items] of groups) {
        const [station, course] = key.split('|');
        const t = await tx.fnbTicket.create({ data: { propertyId: c.propertyId, outletId: c.outletId, checkId: id, station, course: Number(course), createdBy: u.username } });
        await tx.fnbCheckItem.updateMany({ where: { id: { in: items.map((p) => p.id) } }, data: { sentAt: now, ticketId: t.id } });
        tickets.push({ id: t.id, checkId: id, number: c.number, outletId: c.outletId, table: table?.name ?? null, guestName: c.guestName, covers: c.covers, station, course: t.course, sentAt: now, by: u.username, items: items.map((p) => ({ id: p.id, name: p.name, quantity: p.quantity, note: p.note, department: p.department })) });
      }
      return { propertyId: c.propertyId, tickets };
    });
    for (const t of out.tickets) {
      this.rt.emit([`property:${out.propertyId}`], 'fnb.ticket', t);
      void this.voice?.kitchenTicket(out.propertyId, t);
    }
    // giữ dạng cũ (một phiếu) cho màn hình đang dùng: gộp món của mọi phiếu
    const first = out.tickets[0];
    return { ...first, items: out.tickets.flatMap((t) => t.items), tickets: out.tickets };
  }

  /** Màn hình bếp: phiếu chưa xong của cơ sở (lọc khu chế biến, điểm bán), cũ nhất lên trước. */
  async kitchen(propertyId: string, station?: string, outletId?: string) {
    const where = { propertyId, doneAt: null, ...(station ? { station } : {}), ...(outletId ? { outletId } : {}) };
    const { active, left } = await this.leftoverSplit(propertyId);
    const find = (split: Prisma.FnbTicketWhereInput) => this.prisma.fnbTicket.findMany({
      where: { ...where, ...split },
      include: { items: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    const [now, old] = await Promise.all([find(active), find(left)]);
    const ts = [...now, ...old];
    const checks = await this.prisma.fnbCheck.findMany({ where: { id: { in: [...new Set(ts.map((t) => t.checkId))] } }, include: { table: { select: { name: true } }, outlet: { select: { name: true } } } });
    const byId = new Map(checks.map((c) => [c.id, c]));
    const counts = await this.prisma.fnbTicket.groupBy({ by: ['station'], where: { propertyId, doneAt: null, ...active, ...(outletId ? { outletId } : {}) }, _count: { _all: true } });
    const view = (t: (typeof ts)[number]) => {
      const c = byId.get(t.checkId);
      return { id: t.id, station: t.station, course: t.course, createdAt: t.createdAt, createdBy: t.createdBy, number: c?.number, outlet: c?.outlet.name, table: c?.table?.name ?? null, guestName: c?.guestName ?? null, covers: c?.covers, items: t.items.map((i) => ({ id: i.id, name: i.name, quantity: i.quantity, note: i.note, voided: !!i.voidedAt })) };
    };
    return { stations: Object.fromEntries(counts.map((c) => [c.station, c._count._all])), tickets: now.map(view), left: old.map(view) };
  }

  /**
   * Phiếu sót: bill đã tính tiền quá LEFTOVER_MINUTES phút mà bếp quên bấm Xong. Quán thu tiền trước thì phiếu vừa thu tiền
   * vẫn là phiếu đang làm, nên chỉ tính khi đã quá giờ kể từ lúc gửi bếp.
   */
  private async leftoverSplit(propertyId: string): Promise<{ active: Prisma.FnbTicketWhereInput; left: Prisma.FnbTicketWhereInput }> {
    const cutoff = new Date(Date.now() - LEFTOVER_MINUTES * 60_000);
    const open = (await this.prisma.fnbCheck.findMany({ where: { outlet: { propertyId }, status: C.OPEN }, select: { id: true } })).map((c) => c.id);
    return { active: { OR: [{ createdAt: { gte: cutoff } }, { checkId: { in: open } }] }, left: { createdAt: { lt: cutoff }, checkId: { notIn: open } } };
  }

  /** Dọn phiếu sót của cơ sở: đánh dấu đã xong một lần, không đụng tới bill hay kho. */
  async clearLeftover(propertyId: string, u: AuthUser) {
    const { left } = await this.leftoverSplit(propertyId);
    const cleared = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.fnbTicket.updateMany({ where: { propertyId, doneAt: null, ...left }, data: { doneAt: new Date(), doneBy: u.username } });
      if (count) await this.audit.log(tx, { actor: u.username, propertyId, action: 'fnb.ticket.clear_leftover', entity: 'property', entityId: propertyId, after: { count } });
      return count;
    });
    this.rt.emit([`property:${propertyId}`], 'fnb.ticket.done', { cleared });
    return { cleared };
  }

  /** Bếp bấm "Xong" khi ra đủ món của phiếu; bấm lại để mở lại phiếu (nhầm). */
  async bump(ticketId: string, done: boolean, u: AuthUser) {
    const t = await this.prisma.fnbTicket.findUnique({ where: { id: ticketId } });
    if (!t) throw new NotFoundException('Không có phiếu bếp');
    if (!can(u, [Role.FNB, Role.MANAGER, Role.FRONT_OFFICE], t.propertyId)) throw new ForbiddenException('Không có quyền ở cơ sở này');
    const v = await this.prisma.fnbTicket.update({ where: { id: ticketId }, data: done ? { doneAt: new Date(), doneBy: u.username } : { doneAt: null, doneBy: null } });
    this.rt.emit([`property:${t.propertyId}`], 'fnb.ticket.done', { id: ticketId, done });
    return v;
  }

  /** Huỷ món: món chưa báo bếp thì phục vụ tự huỷ; món đã báo bếp cần quản lý và lý do. */
  async voidItem(itemId: string, reason: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const it = await tx.fnbCheckItem.findUnique({ where: { id: itemId } });
      if (!it) throw new NotFoundException('Không có món');
      const c = await this.lockOpen(tx, it.checkId);
      if (it.voidedAt) throw new ConflictException('Món đã huỷ');
      if (it.sentAt && !can(u, [Role.MANAGER], c.propertyId)) throw new ForbiddenException('Món đã báo bếp, cần quản lý huỷ');
      const v = await tx.fnbCheckItem.update({ where: { id: itemId }, data: { voidedAt: new Date(), voidedBy: u.username, voidReason: reason } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'fnb.item.void', entity: 'fnb_check_item', entityId: itemId, before: { name: it.name, quantity: it.quantity, sent: !!it.sentAt }, after: { reason }, sensitive: !!it.sentAt });
      return v;
    });
  }

  async discount(id: string, dto: DiscountDto, u: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const c = await this.lockOpen(tx, id);
      if (dto.pct > FNB_STAFF_MAX_DISCOUNT_PCT && !can(u, [Role.MANAGER], c.propertyId)) throw new ForbiddenException(`Giảm trên ${FNB_STAFF_MAX_DISCOUNT_PCT}% cần quản lý duyệt`);
      await tx.fnbCheck.update({ where: { id }, data: { discountBp: dto.pct * 100, discountNote: dto.pct ? dto.note : null } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'fnb.check.discount', entity: 'fnb_check', entityId: id, before: { discountBp: c.discountBp }, after: { discountBp: dto.pct * 100, note: dto.note } });
    });
    return this.get(id);
  }

  async transfer(id: string, tableId: string, u: AuthUser) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const c = await this.lockOpen(tx, id);
        if (!(await tx.fnbTable.findFirst({ where: { id: tableId, outletId: c.outletId, isActive: true } }))) throw new NotFoundException('Bàn không thuộc điểm bán này');
        await tx.fnbCheck.update({ where: { id }, data: { tableId } });
        await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'fnb.check.transfer', entity: 'fnb_check', entityId: id, before: { tableId: c.tableId }, after: { tableId } });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Bàn mới đang có order mở');
      throw e;
    }
    return this.get(id);
  }

  /**
   * Huỷ cả order đã có món, bắt buộc lý do. Món chưa báo bếp: người có quyền huỷ món tự huỷ.
   * Còn món đã báo bếp: chỉ quản lý huỷ được (giống huỷ từng món), nhật ký đánh dấu nhạy cảm.
   */
  async voidCheck(id: string, reason: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.lockOpen(tx, id);
      const live = await tx.fnbCheckItem.findMany({ where: { checkId: id, voidedAt: null } });
      const sent = live.filter((i) => i.sentAt);
      if (sent.length && !can(u, [Role.MANAGER], c.propertyId)) throw new ConflictException('Order còn món đã báo bếp: cần quản lý huỷ order, hoặc huỷ từng món trước');
      await tx.fnbCheckItem.updateMany({ where: { checkId: id, voidedAt: null }, data: { voidedAt: new Date(), voidedBy: u.username, voidReason: reason } });
      const v = await tx.fnbCheck.update({ where: { id }, data: { status: C.VOID, settledAt: new Date(), settledBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'fnb.check.void', entity: 'fnb_check', entityId: id, before: { items: live.map((i) => ({ name: i.name, quantity: i.quantity, sent: !!i.sentAt })) }, after: { reason }, sensitive: sent.length > 0 });
      return v;
    });
  }

  /** Huỷ order chưa có món nào còn hiệu lực (mở nhầm bàn, khách ngồi rồi không gọi): không cần lý do, vẫn ghi nhật ký. */
  async cancelEmpty(id: string, reason: string | undefined, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.lockOpen(tx, id);
      if (await tx.fnbCheckItem.count({ where: { checkId: id, voidedAt: null } })) throw new ConflictException('Order đã có món: dùng "Huỷ order" và ghi lý do');
      const v = await tx.fnbCheck.update({ where: { id }, data: { status: C.VOID, settledAt: new Date(), settledBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'fnb.check.cancel', entity: 'fnb_check', entityId: id, before: { tableId: c.tableId, openedBy: c.openedBy }, after: { reason: reason?.trim() || 'Mở nhầm / khách không gọi món' } });
      return v;
    });
  }

  /**
   * Tính tiền: ghi mỗi bộ phận (đồ ăn, đồ uống, rượu) một dòng folio, đã trừ giảm giá, đúng một lần (sourceKey FNB:<order>:<bộ phận>).
   * ROOM: vào folio đang mở của khách đang lưu trú (cơ sở nào trong chuỗi cũng được). DIRECT: folio vãng lai tại cơ sở của điểm bán.
   */
  async settle(id: string, dto: SettleDto, u: AuthUser) {
    return this.prisma.$transaction((tx) => this.settleTx(tx, id, dto, u));
  }

  private async settleTx(tx: Tx, id: string, dto: SettleDto, u: AuthUser) {
    {
      const c = await this.lockOpen(tx, id);
      const items = await tx.fnbCheckItem.findMany({ where: { checkId: id } });
      const t = checkTotals(items, c.discountBp);
      if (t.subtotal === 0n) throw new ConflictException('Order chưa có món');
      const outlet = await tx.fnbOutlet.findUniqueOrThrow({ where: { id: c.outletId } });
      let folioId: string;
      let property;
      let routedPrefix = '';
      let reservationId = c.reservationId;
      if (dto.settlement === FnbSettlement.ROOM) {
        reservationId = dto.reservationId ?? c.reservationId;
        if (!reservationId) throw new BadRequestException('Cần chọn khách đang lưu trú để ghi vào phòng');
        const r = await tx.reservation.findUnique({ where: { id: reservationId }, include: { folios: { where: { status: FolioStatus.OPEN }, orderBy: { createdAt: 'asc' } } } });
        if (!r) throw new NotFoundException('Không có đặt phòng');
        if (r.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Khách chưa nhận phòng hoặc đã trả phòng, không ghi vào phòng được');
        if (r.noPost) throw new ConflictException('Đặt phòng này không cho ghi nợ vào phòng (No-Post): thu tiền ngay');
        await assertRoomChargeLimitTx(tx, r, t.total);
        if (!r.folios.length) throw new ConflictException('Đặt phòng không có folio đang mở');
        property = await lockPropertyShared(tx, r.propertyId);
        // Đoàn chọn "mọi khoản vào folio tổng": ghi thẳng vào folio tổng của sự kiện
        const to = await routeFolioTx(tx, r.id, 'FB_FOOD', r.folios[0].id);
        folioId = to.folioId;
        routedPrefix = to.prefix;
      } else {
        property = await lockPropertyShared(tx, c.propertyId);
        // Phase 131: bill lẻ có số điện thoại khách thành viên: gắn khách để tích điểm, trả bằng điểm
        const memberId = dto.memberPhone?.trim() ? await memberByPhoneTx(tx, dto.memberPhone) : null;
        folioId = (await tx.folio.create({ data: { propertyId: c.propertyId, label: `${outlet.name} ${c.number}`, guestId: memberId } })).id;
      }
      // món chưa báo bếp coi như phục vụ luôn lúc tính tiền
      await tx.fnbCheckItem.updateMany({ where: { checkId: id, sentAt: null, voidedAt: null }, data: { sentAt: new Date(), held: false } });
      const lines = [];
      // order đã mở lại trước đó: dòng cũ còn giữ khoá FNB:<order>:<bộ phận>, lần tính tiền mới dùng hậu tố riêng
      const prior = await tx.folioLine.count({ where: { sourceKey: { startsWith: `FNB:${id}:` } } });
      const suffix = prior ? `:${prior}` : '';
      for (const d of t.departments) {
        if (d.total <= 0n) continue;
        const desc = `${routedPrefix}${outlet.name} ${c.number}: ${DEPT_LABEL[d.department] ?? DEPARTMENTS[d.department as DepartmentCode].name}${c.discountBp ? ` · giảm ${c.discountBp / 100}% ${c.discountNote ?? ''}`.trimEnd() : ''}`;
        lines.push(await this.folio.chargeTx(tx, { folioId, property, department: d.department as DepartmentCode, gross: d.total, description: desc, sourceKey: `FNB:${id}:${d.department}${suffix}`, actor: u.username }));
      }
      const done = await tx.fnbCheck.update({ where: { id }, data: { status: C.SETTLED, settlement: dto.settlement, folioId, reservationId, settledAt: new Date(), settledBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'fnb.check.settle', entity: 'fnb_check', entityId: id, after: { settlement: dto.settlement, folioId, total: t.total, chargedProperty: property.id } });
      return { check: done, folioId, lines, totals: t };
    }
  }

  // ------------------------------------------------------------ tách, gộp bill, thanh toán nhiều hình thức

  /**
   * Tách bill: chuyển các món (toàn bộ hoặc một phần số lượng) sang order mới cùng điểm bán, không gắn bàn.
   * Order gốc phải còn ít nhất một món; muốn chuyển cả order thì dùng chuyển bàn.
   */
  async split(id: string, dto: SplitDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.lockOpen(tx, id);
      const items = await tx.fnbCheckItem.findMany({ where: { checkId: id, voidedAt: null } });
      const want = new Map<string, number>();
      for (const l of dto.items) want.set(l.itemId, (want.get(l.itemId) ?? 0) + l.quantity);
      for (const [itemId, q] of want) {
        const it = items.find((i) => i.id === itemId);
        if (!it) throw new BadRequestException('Món không thuộc order hoặc đã huỷ');
        if (q > it.quantity) throw new BadRequestException(`${it.name}: chỉ có ${it.quantity}`);
      }
      const left = items.reduce((a, i) => a + i.quantity - (want.get(i.id) ?? 0), 0);
      if (left === 0) throw new ConflictException('Order gốc phải còn ít nhất một món; muốn chuyển cả order hãy dùng chuyển bàn');
      const outlet = await tx.fnbOutlet.findUniqueOrThrow({ where: { id: c.outletId } });
      const n = await tx.fnbCheck.create({
        data: { number: `${outlet.code}-${randomBytes(3).toString('hex').toUpperCase()}`, propertyId: c.propertyId, outletId: c.outletId, covers: 1, guestName: `Tách từ ${c.number}`, reservationId: c.reservationId, discountBp: c.discountBp, discountNote: c.discountNote, splitFromId: c.id, openedBy: u.username },
      });
      for (const [itemId, q] of want) {
        const it = items.find((i) => i.id === itemId)!;
        if (q === it.quantity) await tx.fnbCheckItem.update({ where: { id: itemId }, data: { checkId: n.id } });
        else {
          await tx.fnbCheckItem.update({ where: { id: itemId }, data: { quantity: it.quantity - q } });
          const { id: _id, checkId: _c, quantity: _q, createdAt: _t, ...copy } = it;
          await tx.fnbCheckItem.create({ data: { ...copy, checkId: n.id, quantity: q } });
        }
      }
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'fnb.check.split', entity: 'fnb_check', entityId: id, after: { newCheck: n.number, items: Object.fromEntries(want) } });
      return { id: n.id, number: n.number };
    });
  }

  /** Gộp bill: mọi món của order nguồn chuyển sang order này; order nguồn chuyển trạng thái MERGED. Giảm giá theo order giữ lại. */
  async merge(id: string, fromId: string, u: AuthUser) {
    if (id === fromId) throw new BadRequestException('Không gộp order vào chính nó');
    await this.prisma.$transaction(async (tx) => {
      // khoá theo thứ tự id để hai người gộp chéo cùng lúc không deadlock
      for (const x of [id, fromId].sort()) await tx.$queryRaw`SELECT id FROM fnb_checks WHERE id = ${x}::uuid FOR UPDATE`;
      const [c, f] = await Promise.all([this.lockOpen(tx, id), this.lockOpen(tx, fromId)]);
      if (c.outletId !== f.outletId) throw new ConflictException('Chỉ gộp order cùng điểm bán');
      if (c.reservationId && f.reservationId && c.reservationId !== f.reservationId) throw new ConflictException('Hai order thuộc hai khách lưu trú khác nhau');
      const moved = await tx.fnbCheckItem.updateMany({ where: { checkId: fromId }, data: { checkId: id } });
      await tx.fnbCheck.update({ where: { id: fromId }, data: { status: C.MERGED, mergedIntoId: id, settledAt: new Date(), settledBy: u.username } });
      await tx.fnbCheck.update({ where: { id }, data: { covers: c.covers + f.covers, reservationId: c.reservationId ?? f.reservationId } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'fnb.check.merge', entity: 'fnb_check', entityId: id, after: { from: f.number, items: moved.count } });
    });
    return this.get(id);
  }

  /**
   * Thanh toán tại quầy một bước: ghi doanh thu vào folio vãng lai, ghi các khoản thanh toán (nhiều hình thức),
   * đóng folio. Khách đưa dư thì chỉ phần tiền mặt được dư; tiền thối = tổng đưa trừ số phải trả.
   */
  async pay(id: string, dto: PayDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const s = await this.settleTx(tx, id, { settlement: FnbSettlement.DIRECT, memberPhone: dto.memberPhone }, u);
      const total = s.totals.total;
      const tendered = dto.payments.reduce((a, p) => a + BigInt(p.amount), 0n);
      const cash = dto.payments.filter((p) => p.method === 'CASH').reduce((a, p) => a + BigInt(p.amount), 0n);
      if (tendered < total) throw new BadRequestException(`Còn thiếu ${total - tendered} VND`);
      const change = tendered - total;
      if (change > cash) throw new BadRequestException('Chỉ tiền mặt được đưa dư; thẻ, chuyển khoản phải đúng số');
      // Chuyển công nợ đối tác (city ledger): cần quyền AR.TRANSFER và chọn đối tác
      if (dto.payments.some((p) => p.method === 'CITY_LEDGER')) {
        if (!hasPerm(u, 'AR.TRANSFER', s.check.propertyId)) throw new ForbiddenException('Chuyển bill sang công nợ đối tác cần quyền AR.TRANSFER (thu ngân trưởng, kế toán, quản lý)');
        if (dto.payments.some((p) => p.method === 'CITY_LEDGER' && !p.agentId)) throw new BadRequestException('Chọn đối tác nhận công nợ');
      } else if (dto.payments.some((p) => p.agentId)) throw new BadRequestException('Chỉ chọn đối tác khi chuyển công nợ');
      let toReturn = change;
      for (const p of dto.payments) {
        let amount = BigInt(p.amount);
        if (p.method === 'CASH' && toReturn > 0n) {
          const cut = amount < toReturn ? amount : toReturn;
          amount -= cut;
          toReturn -= cut;
        }
        if (amount > 0n) await this.folio.payTx(tx, { folioId: s.folioId, method: p.method as PaymentMethod, amount, reference: p.reference, agentId: p.agentId, voucherCode: p.voucherCode, actor: u.username });
      }
      await tx.folio.update({ where: { id: s.folioId }, data: { status: FolioStatus.CLOSED, closedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.check.propertyId, action: 'fnb.check.pay', entity: 'fnb_check', entityId: id, after: { total, tendered, change, methods: dto.payments.map((p) => p.method) } });
      return { folioId: s.folioId, total: String(total), tendered: String(tendered), change: String(change) };
    });
  }

  /**
   * Mở lại hoá đơn đã thanh toán (Smile: reopen check): quản lý ghi lý do; doanh thu đã ghi được giảm trừ
   * (dòng âm ngày kinh doanh hiện tại), các khoản thu của bill trả tiền tại quầy được ghi huỷ, order về trạng thái mở
   * để sửa món rồi tính tiền lại. Không mở lại khi đã xuất hoá đơn điện tử, khi folio của khách đã đóng (khách đã trả phòng)
   * hoặc khi khoản chuyển công nợ đã được cấn trừ.
   */
  async reopen(id: string, reason: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM fnb_checks WHERE id = ${id}::uuid FOR UPDATE`;
      const c = await tx.fnbCheck.findUnique({ where: { id } });
      if (!c) throw new NotFoundException('Không có order');
      if (c.status !== C.SETTLED || !c.folioId) throw new ConflictException('Chỉ mở lại được hoá đơn đã thanh toán');
      const folio = await tx.folio.findUniqueOrThrow({ where: { id: c.folioId } });
      await lockPropertyShared(tx, folio.propertyId);
      const inv = await tx.eInvoice.count({ where: { folioId: folio.id, status: { in: ['PENDING', 'ISSUED'] } } });
      if (inv) throw new ConflictException('Folio đã xuất hoá đơn điện tử: điều chỉnh hoá đơn trước khi mở lại bill');
      const walkIn = c.settlement === FnbSettlement.DIRECT && !folio.reservationId;
      if (folio.status === FolioStatus.CLOSED) {
        if (!walkIn) throw new ConflictException('Folio của khách đã đóng (đã trả phòng): không mở lại bill được');
        await tx.folio.update({ where: { id: folio.id }, data: { status: FolioStatus.OPEN, closedAt: null } });
      }
      const note = `Mở lại ${c.number}: ${reason}`;
      const lines = await tx.folioLine.findMany({ where: { folioId: folio.id, sourceKey: { startsWith: `FNB:${id}:` }, type: 'CHARGE' } });
      let reversed = 0n;
      for (const l of lines) {
        const back = await tx.folioLine.aggregate({ where: { reversalOfId: l.id }, _sum: { gross: true } });
        const remain = l.gross + (back._sum.gross ?? 0n);
        if (remain <= 0n) continue;
        await this.folio.rebateTx(tx, l.id, note, undefined, u.username);
        reversed += remain;
      }
      let refunded = 0n;
      if (walkIn) {
        const pays = await tx.payment.findMany({ where: { folioId: folio.id, reversalOfId: null }, orderBy: { createdAt: 'asc' } });
        for (const p of pays) {
          const done = await tx.payment.aggregate({ where: { reversalOfId: p.id }, _sum: { amount: true } });
          const left = p.amount + (done._sum.amount ?? 0n);
          if (left === 0n) continue;
          await this.folio.payTx(tx, { folioId: folio.id, method: p.method, amount: -left, reference: `Huỷ thu: ${note}`, agentId: p.agentId ?? undefined, reversalOfId: p.id, actor: u.username });
          refunded += left;
        }
        // folio vãng lai cũ về số dư 0 và đóng lại; lần tính tiền sau mở folio mới
        await tx.folio.update({ where: { id: folio.id }, data: { status: FolioStatus.CLOSED, closedAt: new Date() } });
      }
      // bàn cũ đã có order mới thì order mở lại không gắn bàn
      const busy = c.tableId ? await tx.fnbCheck.count({ where: { tableId: c.tableId, status: C.OPEN } }) : 0;
      const v = await tx.fnbCheck.update({ where: { id }, data: { status: C.OPEN, ...(busy ? { tableId: null } : {}), settlement: null, folioId: null, settledAt: null, settledBy: null } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'fnb.check.reopen', entity: 'fnb_check', entityId: id, before: { settlement: c.settlement, folioId: c.folioId, settledBy: c.settledBy }, after: { reason, reversed, refunded }, sensitive: true });
      return { check: v, reversed: String(reversed), refunded: String(refunded) };
    });
  }

  /** Đối tác công nợ đang hoạt động, để thu ngân nhà hàng chuyển bill sang công nợ */
  arAgents() {
    return this.prisma.salesAgent.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } });
  }

  /** Khách đang lưu trú trong chuỗi (trừ spa), khách của chính cơ sở lên trước. Chỉ trả tên và số phòng. */
  async inHouse(propertyId: string, q?: string) {
    const term = q?.trim();
    const rs = await this.prisma.reservation.findMany({
      where: {
        status: ReservationStatus.CHECKED_IN,
        property: { kind: { not: PropertyKind.SPA } },
        ...(term ? { OR: [{ guest: { fullName: { contains: term, mode: Prisma.QueryMode.insensitive } } }, { rooms: { some: { room: { number: { equals: term, mode: Prisma.QueryMode.insensitive } } } } }, { code: term.toUpperCase() }] } : {}),
      },
      include: { guest: { select: { fullName: true } }, rooms: { select: { room: { select: { number: true } } } } },
      take: 200,
    });
    return rs
      // Điểm bán chỉ thấy tên che bớt (họ + chữ cái đầu) và cờ No-Post: đủ để đối chiếu với khách, không lộ hồ sơ khách
      .map((r) => ({ reservationId: r.id, code: r.code, propertyId: r.propertyId, rooms: r.rooms.map((x) => x.room.number), guestName: maskGuestName(r.guest.fullName), noPost: r.noPost }))
      .sort((a, b) => Number(b.propertyId === propertyId) - Number(a.propertyId === propertyId) || a.propertyId.localeCompare(b.propertyId) || (a.rooms[0] ?? '').localeCompare(b.rooms[0] ?? ''));
  }

  private async inHouseReservation(id: string) {
    const r = await this.prisma.reservation.findUnique({ where: { id }, include: { guest: true, property: true } });
    if (!r || r.property.kind === PropertyKind.SPA) throw new NotFoundException('Không có đặt phòng');
    if (r.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Khách chưa nhận phòng hoặc đã trả phòng');
    return r;
  }

  private async lockOpen(tx: Tx, id: string): Promise<FnbCheck> {
    await tx.$queryRaw`SELECT id FROM fnb_checks WHERE id = ${id}::uuid FOR UPDATE`;
    const c = await tx.fnbCheck.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không có order');
    if (c.status !== C.OPEN) throw new ConflictException('Order đã đóng');
    return c;
  }
}

/** "Nguyễn Văn An" -> "Nguyễn V. A." ; tên một chữ giữ chữ cái đầu. */
export function maskGuestName(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return `${parts[0][0]}.`;
  return `${parts[0]} ${parts.slice(1).map((p) => `${p[0]}.`).join(' ')}`;
}
