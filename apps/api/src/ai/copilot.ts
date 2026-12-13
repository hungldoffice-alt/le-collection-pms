import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpException, HttpStatus, Injectable, Logger, Post, Query, ServiceUnavailableException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { PropertyStatus, Role } from '@lc/db';
import {
  COPILOT_MAX_CHARS,
  COPILOT_MAX_MESSAGES,
  COPILOT_MAX_RANGE_DAYS,
  COPILOT_MAX_ROUNDS,
  COPILOT_SEARCH_KIND_LABEL,
  COPILOT_SEARCH_KINDS,
  COPILOT_SEARCH_LIMIT,
  copilotSystemPrompt,
  fromDbDate,
  guestInitials,
  safeInternalHref,
  scrubPii,
  tableForAi,
  toDbDate,
  vnToday,
  type CopilotSearchKind,
  type IsoDate,
} from '@lc/shared';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BiService } from '../bi/bi.service';
import { AuditService } from '../common/audit.service';
import { SELLABLE_ROOM } from '../common/sellable';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import { AiGatewayService } from './gateway.service';
import type { AiMessage, AiPart, AiToolCall, AiToolDef } from './providers';

/* ============================================================================================ DTO */

export class CopilotTurnDto {
  @IsIn(['user', 'assistant']) role: 'user' | 'assistant';
  @IsString() @MaxLength(COPILOT_MAX_CHARS * 3) text: string;
}
export class CopilotAskDto {
  /** Cơ sở đang chọn trên màn hình (tính token vào cơ sở này); trống = toàn chuỗi, tính vào cơ sở đầu tiên bật trợ lý */
  @IsOptional() @IsString() @Matches(/^[A-Z0-9_]{2,40}$/) propertyId?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(COPILOT_MAX_MESSAGES * 2) @ValidateNested({ each: true }) @Type(() => CopilotTurnDto) messages: CopilotTurnDto[];
}
export class CopilotStatusQuery {
  @IsOptional() @IsString() @Matches(/^[A-Z0-9_]{2,40}$/) propertyId?: string;
}
export class CopilotSearchQuery {
  @IsString() @MinLength(2) @MaxLength(80) q: string;
  @IsOptional() @IsIn(COPILOT_SEARCH_KINDS as unknown as string[]) kind?: CopilotSearchKind;
  @IsOptional() @IsString() @Matches(/^[A-Z0-9_]{2,40}$/) propertyId?: string;
}

/* ============================================================================================ vai trò */

const RES_ROLES = [Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT, Role.SALES];
const WO_ROLES = [Role.HOUSEKEEPING, Role.MANAGER];
const PO_ROLES = [Role.ACCOUNTANT, Role.MANAGER, Role.STOREKEEPER];
const EVENT_ROLES = [Role.SALES, Role.MANAGER, Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.FNB, Role.HOUSEKEEPING];
const AR_ROLES = [Role.ACCOUNTANT, Role.MANAGER, Role.SALES];
const OPS_ROLES = [Role.FRONT_OFFICE, Role.MANAGER, Role.HOUSEKEEPING, Role.ACCOUNTANT];
const EXEC_ROLES = [Role.MANAGER, Role.ACCOUNTANT];
/** Ai mở được Ctrl+J (máy chủ còn kiểm AI.COPILOT tại cơ sở tính token) */
export const COPILOT_ROLES = [Role.MANAGER, Role.ACCOUNTANT];
/** Ai tìm được hồ sơ qua GET ai/copilot/search (MCP dùng chung); từng loại hồ sơ còn kiểm vai trò riêng */
const SEARCH_ROLES = [Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT, Role.SALES, Role.HOUSEKEEPING, Role.STOREKEEPER, Role.FNB];

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const OPEN_WO = ['OPEN', 'IN_PROGRESS'] as const;
const TOOL_LABEL: Record<string, string> = {
  list_properties: 'Danh sách cơ sở',
  executive_overview: 'Bảng điều hành toàn chuỗi',
  operations_snapshot: 'Tình hình vận hành trong ngày',
  run_report: 'Báo cáo',
  search_records: 'Tìm hồ sơ',
};

/** Lỗi công cụ trả về cho AI (AI đọc và nói lại với người hỏi), không làm hỏng cả câu trả lời */
class ToolError extends Error {}

export interface CopilotToolUse {
  name: string;
  label: string;
  ok: boolean;
  detail?: string;
}
export interface CopilotAnswer {
  answer: string;
  propertyId: string;
  tools: CopilotToolUse[];
  rounds: number;
  /** Hết số vòng tra cứu mà AI vẫn muốn tra tiếp: câu trả lời có thể thiếu */
  incomplete: boolean;
  tierFallback: boolean;
}

/**
 * Bộ AI phần 3 (13/12/2026): trợ lý điều hành (Ctrl+J).
 * - Chỉ đọc: mọi công cụ là truy vấn đọc, chạy với đúng tài khoản người hỏi (vai trò, cơ sở, quyền) nên AI không thấy gì
 *   mà người hỏi không mở được trên PMS. Không có công cụ ghi.
 * - Dữ liệu gửi nhà cung cấp AI: số liệu tổng hợp, mã hồ sơ; tên khách rút thành chữ cái đầu; điện thoại, email, giấy tờ
 *   bị che hoặc bỏ. Câu hỏi cũng được che số điện thoại, email, số giấy tờ trước khi gửi.
 * - Không lưu hội thoại trên máy chủ (trình duyệt giữ, gửi lại tối đa COPILOT_MAX_MESSAGES lượt). Nhật ký ghi tên công cụ
 *   và tham số (không ghi nội dung câu hỏi), ai_usage_logs ghi token như mọi tính năng AI.
 */
@Injectable()
export class CopilotService {
  private readonly log = new Logger('Copilot');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gw: AiGatewayService,
    private readonly reports: ReportsService,
    private readonly bi: BiService,
  ) {}

  /** Cơ sở người dùng làm việc được (tài khoản cấp chuỗi: mọi cơ sở đang hoạt động) */
  async visibleProperties(u: AuthUser) {
    const all = await this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED } }, select: { id: true, name: true, kind: true, businessDate: true }, orderBy: { id: 'asc' } });
    const chain = u.roles.some((r) => r.propertyId === null);
    return chain ? all : all.filter((p) => u.roles.some((r) => r.propertyId === p.id));
  }

  /**
   * Cơ sở tính token cho lần hỏi: cơ sở đang chọn nếu có; xem toàn chuỗi thì cơ sở đầu tiên người hỏi có AI.COPILOT và đã bật trợ lý.
   * Trả lý do khi chưa dùng được (để giao diện hiện đúng câu, không lỗi).
   */
  async billing(u: AuthUser, wanted?: string | null): Promise<{ propertyId: string | null; reason: string | null }> {
    const props = await this.visibleProperties(u);
    const list = wanted ? props.filter((p) => p.id === wanted) : props;
    if (!list.length) return { propertyId: null, reason: wanted ? 'Tài khoản không làm việc ở cơ sở này' : 'Tài khoản chưa được gán cơ sở nào' };
    let first: string | null = null;
    for (const p of list) {
      if (!hasPerm(u, 'AI.COPILOT', p.id) || !can(u, COPILOT_ROLES, p.id)) {
        first ??= 'Tài khoản chưa được cấp quyền dùng trợ lý AI điều hành (AI.COPILOT)';
        continue;
      }
      const st = await this.gw.state(p.id);
      const why = this.gw.unavailable(st) ?? (st.copilotEnabled ? null : 'Trợ lý AI điều hành đang tắt ở cơ sở này (Quản trị > Trí tuệ nhân tạo)');
      if (!why) return { propertyId: p.id, reason: null };
      if (!first || first.startsWith('Tài khoản')) first = why;
    }
    return { propertyId: null, reason: first };
  }

  async status(u: AuthUser, wanted?: string | null) {
    const b = await this.billing(u, wanted);
    return { available: !!b.propertyId, propertyId: b.propertyId, reason: b.reason };
  }

  /* --------------------------------------------------------------------------------------- công cụ */

  async tools(u: AuthUser): Promise<AiToolDef[]> {
    const props = await this.visibleProperties(u);
    const ids = props.map((p) => p.id);
    const reports = this.reports.catalog(u);
    const anyRole = (roles: Role[]) => ids.some((id) => can(u, roles, id));
    const pid = { type: 'string', description: `Mã cơ sở: ${ids.join(', ')}`, enum: ids };
    const date = (d: string) => ({ type: 'string', description: `${d} (YYYY-MM-DD)` });
    const defs: AiToolDef[] = [
      { name: 'list_properties', description: 'Các cơ sở người hỏi được xem: mã, tên, loại hình, ngày kinh doanh hiện tại (ngày chưa chạy Night Audit).', schema: { type: 'object', properties: {}, additionalProperties: false } },
    ];
    if (ids.length && anyRole(OPS_ROLES))
      defs.push({
        name: 'operations_snapshot',
        description: 'Tình hình vận hành tại một cơ sở trong ngày kinh doanh hiện tại: phòng theo trạng thái buồng (sạch, bẩn, đang dọn, đã kiểm, hỏng), khách đến / đi / đang ở, phòng hỏng đêm nay, phiếu kỹ thuật đang mở theo mức ưu tiên, lỗi phòng chưa sửa, ngoại lệ sau Night Audit.',
        schema: { type: 'object', properties: { propertyId: pid }, required: ['propertyId'], additionalProperties: false },
      });
    if (ids.length && anyRole(EXEC_ROLES))
      defs.push({
        name: 'executive_overview',
        description: 'Bảng điều hành toàn chuỗi (quản lý, kế toán): sổ đặt phòng 30 / 60 / 90 ngày tới so cùng kỳ năm trước (đêm phòng, công suất, doanh thu, ADR) theo từng cơ sở; TRevPAR và doanh thu thuần theo nhóm 30 ngày qua; tiền thu trong ngày theo hình thức; cảnh báo dòng tiền; ngoại lệ kiểm soát còn mở.',
        schema: { type: 'object', properties: { asOf: date('Ngày mốc, mặc định hôm nay') }, additionalProperties: false },
      });
    if (reports.length)
      defs.push({
        name: 'run_report',
        description: [
          'Chạy một báo cáo của PMS và nhận bảng (cột, dòng, dòng tổng). Kỳ tối đa ' + COPILOT_MAX_RANGE_DAYS + ' ngày. Báo cáo cần cơ sở thì phải truyền propertyId.',
          'Tham số: date cho báo cáo theo ngày, from/to cho báo cáo theo kỳ, asOf cho báo cáo tại ngày; bỏ trống thì dùng mặc định (ngày kinh doanh, từ đầu tháng đến hôm nay).',
          'Các báo cáo được xem:',
          ...reports.map((r) => `- ${r.key}: ${r.title}${r.needsProperty ? ' (cần cơ sở)' : ''}. ${r.description}`),
        ].join('\n'),
        schema: {
          type: 'object',
          properties: { report: { type: 'string', enum: reports.map((r) => r.key) }, propertyId: pid, date: date('Ngày'), from: date('Từ ngày'), to: date('Đến ngày'), asOf: date('Tại ngày') },
          required: ['report'],
          additionalProperties: false,
        },
      });
    if (ids.length)
      defs.push({
        name: 'search_records',
        description: `Tìm hồ sơ theo mã hoặc chữ trong tên: ${COPILOT_SEARCH_KINDS.filter((k) => k !== 'ALL').map((k) => `${k} (${COPILOT_SEARCH_KIND_LABEL[k]})`).join(', ')}. Mỗi loại tối đa ${COPILOT_SEARCH_LIMIT} kết quả, kèm href để chèn liên kết. Tên khách chỉ có chữ cái đầu.`,
        schema: {
          type: 'object',
          properties: { query: { type: 'string', description: 'Mã hồ sơ hoặc chữ cần tìm (ít nhất 2 ký tự)' }, kind: { type: 'string', enum: [...COPILOT_SEARCH_KINDS] }, propertyId: pid },
          required: ['query', 'kind'],
          additionalProperties: false,
        },
      });
    return defs;
  }

  /** Chạy một công cụ với đúng quyền của người hỏi. Trả JSON (chuỗi) và số chỗ đã che. */
  async runTool(u: AuthUser, call: AiToolCall): Promise<{ content: string; pii: number }> {
    const a = call.input ?? {};
    const str = (k: string) => (typeof a[k] === 'string' ? (a[k] as string).trim() : undefined);
    const props = await this.visibleProperties(u);
    const own = (pid: string | undefined, roles: Role[]) => {
      if (!pid) throw new ToolError('Thiếu mã cơ sở (propertyId)');
      const p = props.find((x) => x.id === pid);
      if (!p) throw new ToolError(`Người hỏi không làm việc ở cơ sở ${pid}`);
      if (!can(u, roles, pid)) throw new ToolError(`Người hỏi không có quyền xem dữ liệu này tại ${pid}`);
      return p;
    };
    const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x));
    switch (call.name) {
      case 'list_properties':
        return { content: json(props.map((p) => ({ id: p.id, name: p.name, kind: p.kind, businessDate: fromDbDate(p.businessDate) }))), pii: 0 };
      case 'operations_snapshot':
        return { content: json(await this.operations(own(str('propertyId'), OPS_ROLES), u)), pii: 0 };
      case 'executive_overview': {
        const asOf = str('asOf');
        if (asOf && !ISO.test(asOf)) throw new ToolError('asOf phải dạng YYYY-MM-DD');
        if (!props.some((p) => can(u, EXEC_ROLES, p.id))) throw new ToolError('Bảng điều hành toàn chuỗi chỉ dành cho quản lý, kế toán');
        return { content: json(compactExecutive(await this.bi.executive(u, asOf))), pii: 0 };
      }
      case 'run_report': {
        const key = str('report') ?? '';
        const q = { propertyId: str('propertyId'), date: str('date'), from: str('from'), to: str('to'), asOf: str('asOf') };
        for (const [k, v] of Object.entries(q)) if (k !== 'propertyId' && v && !ISO.test(v)) throw new ToolError(`${k} phải dạng YYYY-MM-DD`);
        if (q.propertyId && !props.some((p) => p.id === q.propertyId)) throw new ToolError(`Người hỏi không làm việc ở cơ sở ${q.propertyId}`);
        if (q.from && q.to && (Date.parse(q.to) - Date.parse(q.from)) / 864e5 > COPILOT_MAX_RANGE_DAYS) throw new ToolError(`Kỳ tối đa ${COPILOT_MAX_RANGE_DAYS} ngày: chia nhỏ kỳ rồi hỏi lại`);
        let out;
        try {
          out = await this.reports.run(key, q, u);
        } catch (e) {
          if (e instanceof HttpException && e.getStatus() < 500) throw new ToolError(e.message);
          throw e;
        }
        const span = (Date.parse(out.params.to) - Date.parse(out.params.from)) / 864e5;
        if (span > COPILOT_MAX_RANGE_DAYS && (q.from || q.to)) throw new ToolError(`Kỳ tối đa ${COPILOT_MAX_RANGE_DAYS} ngày`);
        const t = tableForAi(out);
        return { content: json({ report: key, ...t.table, params: { propertyId: out.params.pid, date: out.params.date, from: out.params.from, to: out.params.to } }), pii: t.piiRedacted };
      }
      case 'search_records': {
        const query = str('query') ?? '';
        const kind = (str('kind') ?? 'ALL') as CopilotSearchKind;
        if (!(COPILOT_SEARCH_KINDS as readonly string[]).includes(kind)) throw new ToolError('kind không hợp lệ');
        const pid = str('propertyId');
        if (pid) own(pid, SEARCH_ROLES);
        const r = await this.search(u, query, kind, pid);
        return { content: json(r), pii: 0 };
      }
      default:
        throw new ToolError(`Không có công cụ ${call.name}`);
    }
  }

  /** Tình hình vận hành trong ngày kinh doanh của một cơ sở (chỉ số đếm, không tên khách) */
  async operations(p: { id: string; name: string; businessDate: Date }, u: AuthUser) {
    const bd = fromDbDate(p.businessDate) as IsoDate;
    const day = toDbDate(bd);
    const live = { notIn: ['CANCELLED', 'WAITLIST', 'NO_SHOW'] as never[] };
    const [hk, ooo, arrivals, arrived, departures, departed, inHouse, wo, urgent, defects, exceptions] = await Promise.all([
      this.prisma.room.groupBy({ by: ['hkStatus'], where: { propertyId: p.id, ...SELLABLE_ROOM }, _count: { _all: true } }),
      this.prisma.roomNight.count({ where: { propertyId: p.id, night: day, kind: 'OUT_OF_ORDER', room: SELLABLE_ROOM } }),
      this.prisma.reservation.count({ where: { propertyId: p.id, checkIn: day, status: live } }),
      this.prisma.reservation.count({ where: { propertyId: p.id, checkIn: day, status: { in: ['CHECKED_IN', 'CHECKED_OUT'] } } }),
      this.prisma.reservation.count({ where: { propertyId: p.id, checkOut: day, status: { in: ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'] } } }),
      this.prisma.reservation.count({ where: { propertyId: p.id, checkOut: day, status: 'CHECKED_OUT' } }),
      this.prisma.reservation.count({ where: { propertyId: p.id, status: 'CHECKED_IN' } }),
      can(u, WO_ROLES, p.id) ? this.prisma.workOrder.groupBy({ by: ['priority'], where: { propertyId: p.id, status: { in: [...OPEN_WO] } }, _count: { _all: true } }) : null,
      can(u, WO_ROLES, p.id) ? this.prisma.workOrder.findMany({ where: { propertyId: p.id, status: { in: [...OPEN_WO] }, priority: { in: ['URGENT', 'HIGH'] } }, orderBy: { openedAt: 'asc' }, take: 8, select: { title: true, priority: true, status: true, openedAt: true } }) : null,
      this.prisma.roomDefect.count({ where: { propertyId: p.id, workOrder: { status: { in: [...OPEN_WO] } } } }),
      can(u, [Role.MANAGER, Role.ACCOUNTANT, Role.FRONT_OFFICE], p.id) ? this.prisma.auditException.count({ where: { propertyId: p.id, status: 'OPEN' } }) : null,
    ]);
    const rooms = hk.reduce((a, x) => a + x._count._all, 0);
    return {
      propertyId: p.id,
      name: p.name,
      businessDate: bd,
      rooms,
      housekeeping: Object.fromEntries(hk.map((x) => [x.hkStatus, x._count._all])),
      outOfOrderTonight: ooo,
      arrivals: { expected: arrivals, alreadyCheckedIn: arrived, href: '/front-desk' },
      departures: { due: departures, alreadyCheckedOut: departed },
      inHouseReservations: inHouse,
      workOrders: wo ? { openByPriority: Object.fromEntries(wo.map((x) => [x.priority, x._count._all])), urgentOrHigh: (urgent ?? []).map((w) => ({ title: scrubPii(w.title).text.slice(0, 120), priority: w.priority, status: w.status, openedAt: w.openedAt.toISOString().slice(0, 10) })), href: '/maintenance' } : 'không có quyền xem phiếu kỹ thuật',
      roomDefectsOpen: defects,
      ...(exceptions === null ? {} : { auditExceptionsOpen: exceptions }),
    };
  }

  /** Tìm hồ sơ theo mã / chữ; mỗi loại chỉ ở cơ sở người hỏi có vai trò xem loại đó */
  async search(u: AuthUser, q: string, kind: CopilotSearchKind, propertyId?: string) {
    const term = q.trim().slice(0, 80);
    if (term.length < 2) throw new ToolError('Cần ít nhất 2 ký tự để tìm');
    const props = (await this.visibleProperties(u)).map((p) => p.id).filter((id) => !propertyId || id === propertyId);
    const at = (roles: Role[], perm?: string) => props.filter((id) => can(u, roles, id) && (!perm || hasPerm(u, perm, id)));
    const has = { contains: term, mode: 'insensitive' as const };
    const want = (k: CopilotSearchKind) => kind === 'ALL' || kind === k;
    const take = COPILOT_SEARCH_LIMIT;
    const out: Record<string, unknown>[] = [];
    const skipped: string[] = [];
    const d = (x: Date | null | undefined) => (x ? fromDbDate(x) : null);

    if (want('RESERVATION')) {
      const ids = at(RES_ROLES);
      if (!ids.length) skipped.push(COPILOT_SEARCH_KIND_LABEL.RESERVATION);
      else {
        const rs = await this.prisma.reservation.findMany({
          where: { propertyId: { in: ids }, OR: [{ code: has }, { agentRef: has }, { guest: { fullName: has } }] },
          orderBy: { checkIn: 'desc' },
          take,
          select: { id: true, code: true, propertyId: true, status: true, checkIn: true, checkOut: true, channel: true, guest: { select: { fullName: true } }, agent: { select: { name: true } }, rooms: { select: { room: { select: { number: true } } } } },
        });
        out.push(...rs.map((r) => ({ kind: 'RESERVATION', propertyId: r.propertyId, code: r.code, status: r.status, guest: guestInitials(r.guest.fullName), checkIn: d(r.checkIn), checkOut: d(r.checkOut), rooms: r.rooms.map((x) => x.room.number).join(', '), source: r.agent?.name ?? r.channel, href: safeInternalHref(`/reservations/${r.id}`) })));
      }
    }
    if (want('WORK_ORDER')) {
      const ids = at(WO_ROLES, 'HK.MAINT');
      if (!ids.length) skipped.push(COPILOT_SEARCH_KIND_LABEL.WORK_ORDER);
      else {
        const ws = await this.prisma.workOrder.findMany({ where: { propertyId: { in: ids }, OR: [{ title: has }, { description: has }] }, orderBy: { openedAt: 'desc' }, take, select: { propertyId: true, kind: true, status: true, priority: true, title: true, openedAt: true, doneAt: true } });
        out.push(...ws.map((w) => ({ kind: 'WORK_ORDER', propertyId: w.propertyId, type: w.kind, status: w.status, priority: w.priority, title: scrubPii(w.title).text.slice(0, 120), openedAt: w.openedAt.toISOString().slice(0, 10), doneAt: w.doneAt?.toISOString().slice(0, 10) ?? null, href: '/maintenance' })));
      }
    }
    if (want('PURCHASE_ORDER')) {
      const ids = at(PO_ROLES);
      if (!ids.length) skipped.push(COPILOT_SEARCH_KIND_LABEL.PURCHASE_ORDER);
      else {
        const ps = await this.prisma.purchaseOrder.findMany({ where: { propertyId: { in: ids }, OR: [{ orderNo: has }, { supplier: { name: has } }] }, orderBy: { createdAt: 'desc' }, take, select: { propertyId: true, orderNo: true, status: true, expectedDate: true, createdAt: true, supplier: { select: { name: true } } } });
        out.push(...ps.map((p) => ({ kind: 'PURCHASE_ORDER', propertyId: p.propertyId, orderNo: p.orderNo, status: p.status, supplier: p.supplier.name, expectedDate: d(p.expectedDate), createdAt: p.createdAt.toISOString().slice(0, 10), href: '/inventory' })));
      }
    }
    if (want('EVENT')) {
      const ids = at(EVENT_ROLES);
      if (!ids.length) skipped.push(COPILOT_SEARCH_KIND_LABEL.EVENT);
      else {
        const es = await this.prisma.event.findMany({ where: { propertyId: { in: ids }, OR: [{ code: has }, { name: has }, { contactName: has }, { agent: { name: has } }] }, orderBy: { startDate: 'desc' }, take, select: { id: true, propertyId: true, code: true, name: true, kind: true, status: true, pax: true, startDate: true, endDate: true, contactName: true, agent: { select: { name: true } } } });
        out.push(...es.map((e) => ({ kind: 'EVENT', propertyId: e.propertyId, code: e.code, name: scrubPii(e.name).text.slice(0, 120), type: e.kind, status: e.status, pax: e.pax, dates: `${d(e.startDate)} → ${d(e.endDate)}`, client: e.agent?.name ?? guestInitials(e.contactName), href: safeInternalHref(`/mice/${e.id}`) })));
      }
    }
    if (want('AR_INVOICE')) {
      const ids = at(AR_ROLES);
      if (!ids.length) skipped.push(COPILOT_SEARCH_KIND_LABEL.AR_INVOICE);
      else {
        const xs = await this.prisma.arInvoice.findMany({ where: { propertyId: { in: ids }, OR: [{ invoiceNo: has }, { agent: { name: has } }, { guestName: has }] }, orderBy: { issueDate: 'desc' }, take, select: { propertyId: true, invoiceNo: true, status: true, issueDate: true, dueDate: true, amount: true, guestName: true, agent: { select: { name: true } }, allocations: { select: { amount: true } } } });
        out.push(...xs.map((x) => ({ kind: 'AR_INVOICE', propertyId: x.propertyId, invoiceNo: x.invoiceNo, status: x.status, partner: x.agent.name, guest: guestInitials(x.guestName), issueDate: d(x.issueDate), dueDate: d(x.dueDate), amount: x.amount.toString(), paid: x.allocations.reduce((a, y) => a + y.amount, 0n).toString(), href: '/ar' })));
      }
    }
    return { query: term, kind, results: out, ...(skipped.length ? { notAllowed: skipped } : {}) };
  }

  /* --------------------------------------------------------------------------------------- hỏi đáp */

  async ask(u: AuthUser, dto: CopilotAskDto): Promise<CopilotAnswer> {
    const b = await this.billing(u, dto.propertyId ?? null);
    if (!b.propertyId) {
      const perm = b.reason?.startsWith('Tài khoản');
      if (perm) throw new ForbiddenException(b.reason);
      throw new ServiceUnavailableException({ statusCode: 503, code: 'AI_DISABLED', message: b.reason ?? 'Trợ lý AI chưa dùng được' });
    }
    const pid = b.propertyId;
    // Hội thoại: bỏ lượt trợ lý đứng đầu, gộp lượt liền nhau cùng vai, chỉ giữ COPILOT_MAX_MESSAGES lượt cuối
    let pii = 0;
    const turns: { role: 'user' | 'assistant'; text: string }[] = [];
    for (const m of dto.messages) {
      const text = (m.text ?? '').trim().slice(0, COPILOT_MAX_CHARS);
      if (!text) continue;
      if (!turns.length && m.role === 'assistant') continue;
      const last = turns[turns.length - 1];
      if (last?.role === m.role) last.text = `${last.text}\n\n${text}`.slice(0, COPILOT_MAX_CHARS);
      else turns.push({ role: m.role, text });
    }
    while (turns.length > COPILOT_MAX_MESSAGES) turns.shift();
    while (turns.length && turns[0]!.role !== 'user') turns.shift();
    if (!turns.length || turns[turns.length - 1]!.role !== 'user') throw new BadRequestException('Câu hỏi trống');
    const messages: AiMessage[] = turns.map((t) => {
      if (t.role === 'assistant') return { role: 'assistant', text: t.text, toolCalls: [] };
      const s = scrubPii(t.text);
      pii += s.hits;
      return { role: 'user', content: [{ type: 'text', text: s.text }] };
    });

    const props = await this.visibleProperties(u);
    const system = copilotSystemPrompt({ today: vnToday(), properties: props.map((p) => ({ id: p.id, name: p.name })), current: dto.propertyId ?? null });
    const tools = await this.tools(u);
    const used: CopilotToolUse[] = [];
    let answer = '';
    let rounds = 0;
    let incomplete = false;
    let tierFallback = false;
    for (;;) {
      rounds++;
      const r = await this.gw.call({ feature: 'COPILOT', tier: 'reasoning', propertyId: pid, actor: u.username, system, messages, tools, maxTokens: 8000, effort: 'medium', piiRedacted: pii });
      pii = 0; // đã ghi vào nhật ký lượt này
      tierFallback ||= r.tierFallback;
      messages.push(r.assistant);
      if (r.text.trim()) answer = r.text.trim();
      if (!r.toolCalls.length) break;
      if (rounds >= COPILOT_MAX_ROUNDS) {
        incomplete = true;
        break;
      }
      const parts: AiPart[] = [];
      for (const call of r.toolCalls.slice(0, 8)) {
        try {
          const res = await this.runTool(u, call);
          pii += res.pii;
          parts.push({ type: 'tool_result', id: call.id, name: call.name, content: res.content.slice(0, 60_000) });
          used.push({ name: call.name, label: TOOL_LABEL[call.name] ?? call.name, ok: true, detail: toolDetail(call) });
        } catch (e) {
          const msg = e instanceof ToolError ? e.message : 'Lỗi khi đọc dữ liệu';
          if (!(e instanceof ToolError)) this.log.error(`Công cụ ${call.name}: ${(e as Error).message}`);
          parts.push({ type: 'tool_result', id: call.id, name: call.name, content: msg, isError: true });
          used.push({ name: call.name, label: TOOL_LABEL[call.name] ?? call.name, ok: false, detail: msg.slice(0, 120) });
        }
      }
      for (const call of r.toolCalls.slice(8)) parts.push({ type: 'tool_result', id: call.id, name: call.name, content: 'Quá nhiều công cụ trong một lượt, gọi lại ở lượt sau', isError: true });
      if (rounds === COPILOT_MAX_ROUNDS - 1) parts.push({ type: 'text', text: 'Đây là lượt tra cứu cuối: trả lời ngay bằng số liệu đã có, nói rõ phần nào chưa tra được.' });
      messages.push({ role: 'user', content: parts });
    }
    if (!answer) answer = incomplete ? 'Chưa tra xong số liệu trong giới hạn một lần hỏi. Hỏi hẹp hơn (một cơ sở, một kỳ) rồi thử lại.' : 'AI không đưa ra câu trả lời. Thử diễn đạt lại câu hỏi.';
    await this.audit.log(this.prisma, {
      actor: u.username,
      propertyId: pid,
      action: 'ai.copilot_ask',
      entity: 'ai_copilot',
      after: { turns: turns.length, rounds, incomplete, tools: used.map((t) => ({ name: t.name, ok: t.ok, detail: t.detail })) },
    });
    return { answer, propertyId: pid, tools: used, rounds, incomplete, tierFallback };
  }
}

/** Tham số công cụ cho nhật ký và cho dòng "đã tra" trên giao diện (không ghi chữ tìm kiếm, có thể là tên khách) */
function toolDetail(c: AiToolCall): string | undefined {
  const a = c.input ?? {};
  const s = (k: string) => (typeof a[k] === 'string' ? (a[k] as string) : '');
  if (c.name === 'run_report') return [s('report'), s('propertyId'), s('date') || s('asOf'), s('from') && `${s('from')} → ${s('to')}`].filter(Boolean).join(' · ');
  if (c.name === 'operations_snapshot') return s('propertyId');
  if (c.name === 'search_records') return [COPILOT_SEARCH_KIND_LABEL[s('kind') as CopilotSearchKind] ?? s('kind'), s('propertyId')].filter(Boolean).join(' · ');
  if (c.name === 'executive_overview') return s('asOf') || undefined;
  return undefined;
}

/** Bảng điều hành gọn cho AI: bỏ hình thức thu bằng 0, giữ số theo cơ sở */
export function compactExecutive(x: Awaited<ReturnType<BiService['executive']>>) {
  const cash = x.cash
    ? { ...x.cash, byMethod: x.cash.byMethod.filter((m) => m.amount !== '0'), byProperty: x.cash.byProperty.map((p) => ({ propertyId: p.propertyId, total: p.total, byMethod: p.byMethod.filter((m) => m.amount !== '0').map((m) => ({ method: m.label, amount: m.amount })) })) }
    : null;
  return { ...x, cash, units: 'Tiền là VND (số nguyên).' };
}

@Controller()
export class CopilotController {
  constructor(private readonly svc: CopilotService) {}

  @Allow(COPILOT_ROLES, 'any') @Get('ai/copilot/status')
  status(@Query() q: CopilotStatusQuery, @CurrentUser() u: AuthUser) {
    return this.svc.status(u, q.propertyId ?? null);
  }

  @Allow(COPILOT_ROLES, 'any') @Perm('AI.COPILOT') @Post('ai/copilot') @HttpCode(200)
  ask(@Body() dto: CopilotAskDto, @CurrentUser() u: AuthUser) {
    return this.svc.ask(u, dto);
  }

  /** Tìm hồ sơ theo quyền người hỏi (không gọi AI): MCP dùng chung công cụ search_records */
  @Allow(SEARCH_ROLES, 'any') @Get('ai/copilot/search')
  async search(@Query() q: CopilotSearchQuery, @CurrentUser() u: AuthUser) {
    try {
      return await this.svc.search(u, q.q, q.kind ?? 'ALL', q.propertyId);
    } catch (e) {
      if (e instanceof ToolError) throw new HttpException(e.message, HttpStatus.BAD_REQUEST);
      throw e;
    }
  }
}

