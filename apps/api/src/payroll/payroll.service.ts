import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ContractStatus, PayrollStatus, Prisma, Role, ScPeriodStatus } from '@lc/db';
import { isHqDept, toDbDate, type IsoDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { LedgerService } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { assertMakerChecker } from '../common/maker-checker';
import { monthBounds, WorkforceService } from '../hr/workforce.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { applyStatutory, COMPANY_KEYS, computeLine, DEFAULT_CONFIG, STATUTORY_KEYS, statutoryWarnings, type LineInput, type PayrollConfig } from './calc';
import { norm, parsePayrollSheet, type ImportedRow } from './import';
import { loadWorkbookGrids } from '../common/xlsx-grid';

/** Xem bảng lương: quản lý, kế toán, nhân sự. Lập: kế toán, nhân sự, quản lý. Duyệt, chi, huỷ: kế toán, quản lý. */
export const PAY_VIEW: Role[] = [Role.MANAGER, Role.ACCOUNTANT, Role.HR];
export const PAY_EDIT: Role[] = [Role.MANAGER, Role.ACCOUNTANT, Role.HR];
export const PAY_APPROVE: Role[] = [Role.MANAGER, Role.ACCOUNTANT];
const SRC = 'PAYROLL';
const SRC_PAY = 'PAYROLL_PAY';

const sum = <T>(xs: T[], f: (x: T) => bigint) => xs.reduce((s, x) => s + f(x), 0n);

@Injectable()
export class PayrollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly wf: WorkforceService,
  ) {}

  // ------------------------------------------------------------ tham số

  /** Tham số + nhóm (luật định / công ty) + cảnh báo lệch quy định nhà nước */
  async settingsView() {
    const cfg = await this.settings();
    return { ...cfg, groups: { statutory: STATUTORY_KEYS, company: COMPANY_KEYS }, warnings: statutoryWarnings(cfg) };
  }

  async settings(): Promise<PayrollConfig> {
    const s = await this.prisma.payrollSetting.findUnique({ where: { id: 'DEFAULT' } });
    return { ...DEFAULT_CONFIG, ...((s?.config ?? {}) as Partial<PayrollConfig>) };
  }

  async updateSettings(patch: Partial<PayrollConfig>, u: AuthUser) {
    const before = await this.settings();
    // chỉ nhận khoá tham số đã biết (bỏ groups, warnings… từ màn hình gửi lại)
    const known = new Set<string>([...Object.keys(DEFAULT_CONFIG), 'nightRateBp']);
    const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => known.has(k))) as Partial<PayrollConfig>;
    const cfg = { ...before, ...clean } as PayrollConfig;
    validateConfig(cfg);
    const accts = Object.values(cfg.expenseAccounts);
    const found = await this.prisma.ledgerAccount.findMany({ where: { code: { in: accts }, isPostable: true, isActive: true } });
    const missing = accts.filter((a) => !found.some((f) => f.code === a));
    if (missing.length) throw new BadRequestException(`Tài khoản chi phí không hạch toán được: ${missing.join(', ')}`);
    return this.prisma.$transaction(async (tx) => {
      await tx.payrollSetting.upsert({ where: { id: 'DEFAULT' }, create: { id: 'DEFAULT', config: cfg as object, updatedBy: u.username }, update: { config: cfg as object, updatedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'payroll.settings', entity: 'payroll_setting', entityId: 'DEFAULT', before, after: cfg });
      return cfg;
    });
  }

  // ------------------------------------------------------------ bảng lương

  list(propertyId: string) {
    return this.prisma.payrollRun.findMany({ where: { propertyId }, orderBy: [{ month: 'desc' }, { computedAt: 'desc' }], take: 36 });
  }

  async get(id: string, u: AuthUser) {
    const run = await this.prisma.payrollRun.findUnique({
      where: { id },
      include: { lines: { include: { employee: { select: { code: true, fullName: true, department: true, position: true, bankName: true, bankAccount: true, dependents: true } } }, orderBy: [{ department: 'asc' }, { employee: { fullName: 'asc' } }] } },
    });
    if (!run) throw new NotFoundException('Không có bảng lương');
    this.guard(u, PAY_VIEW, run.propertyId);
    const [gl, payGl] = await Promise.all([
      run.glEntryId ? this.prisma.glEntry.findUnique({ where: { id: run.glEntryId }, select: { voucherNo: true } }) : null,
      run.payGlEntryId ? this.prisma.glEntry.findUnique({ where: { id: run.payGlEntryId }, select: { voucherNo: true } }) : null,
    ]);
    return { ...run, voucherNo: gl?.voucherNo ?? null, payVoucherNo: payGl?.voucherNo ?? null };
  }

  /** Lập (hoặc tính lại bảng nháp) từ bảng công đã khoá. Thưởng và ghi chú đã nhập được giữ lại. */
  async compute(propertyId: string, month: string, u: AuthUser) {
    const { cfg, inputs, skipped } = await this.inputs(propertyId, month);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'payroll:' + propertyId + ':' + month}))`;
      const live = await tx.payrollRun.findFirst({ where: { propertyId, month, status: { not: PayrollStatus.CANCELLED } }, include: { lines: true } });
      if (live && live.status !== PayrollStatus.DRAFT) throw new ConflictException('Bảng lương tháng này đã duyệt; huỷ bảng cũ trước khi lập lại');
      if (live?.source === 'IMPORT') throw new ConflictException('Bảng lương tháng này nhập từ file Excel; huỷ bảng nháp đó trước khi tính theo bảng công');
      const keep = new Map((live?.lines ?? []).map((l) => [l.employeeId, { bonus: l.bonus, note: l.note, advance: l.advance, adjustment: l.adjustment }]));
      const run = live
        ? await tx.payrollRun.update({ where: { id: live.id }, data: { config: cfg as object, computedAt: new Date(), createdBy: u.username } })
        : await tx.payrollRun.create({ data: { propertyId, month, config: cfg as object, createdBy: u.username } });
      await tx.payrollLine.deleteMany({ where: { runId: run.id } });
      for (const inp of inputs) {
        const k = keep.get(inp.employeeId);
        await tx.payrollLine.create({ data: lineData(run.id, { ...inp, bonus: k?.bonus ?? 0n, advance: k?.advance ?? 0n, adjustment: k?.adjustment ?? 0n }, cfg, k?.note ?? null) });
      }
      const res = await this.totals(tx, run.id);
      await this.audit.log(tx, { actor: u.username, propertyId, action: live ? 'payroll.recompute' : 'payroll.create', entity: 'payroll_run', entityId: run.id, after: { month, lines: inputs.length, gross: res.gross.toString(), net: res.net.toString() } });
      return { ...res, skipped };
    });
  }

  /** Sửa thưởng / ghi chú một phiếu lương (bảng nháp), tính lại phiếu. */
  async setLine(lineId: string, bonus: bigint, note: string | null, u: AuthUser, extra: { advance?: bigint; adjustment?: bigint } = {}) {
    const line = await this.prisma.payrollLine.findUnique({ where: { id: lineId }, include: { run: true } });
    if (!line) throw new NotFoundException('Không có phiếu lương');
    this.guard(u, PAY_EDIT, line.run.propertyId);
    if (line.run.status !== PayrollStatus.DRAFT) throw new ConflictException('Chỉ sửa được bảng lương nháp');
    // 15/12: bảng nhập từ file: thu nhập (lương, công, thưởng) theo file, chỉ sửa được tạm ứng, cộng bù / truy lĩnh và ghi chú
    if (line.run.source === 'IMPORT') {
      if (bonus !== line.bonus) throw new ConflictException('Bảng lương nhập từ file: thưởng theo file, sửa trong file Excel rồi nhập lại. Trên PMS chỉ sửa tạm ứng, cộng bù / truy lĩnh.');
      const advance = extra.advance ?? line.advance;
      const adjustment = extra.adjustment ?? line.adjustment;
      const raw = line.gross - line.empSi - line.empHi - line.empUi - line.pit - advance + adjustment;
      const step = BigInt((line.run.config as unknown as PayrollConfig).roundNetTo ?? 0);
      const net = step > 0n ? ((raw + step / 2n) / step) * step : raw;
      return this.prisma.$transaction(async (tx) => {
        await tx.payrollLine.update({ where: { id: lineId }, data: { advance, adjustment, net, rounding: net - raw, note } });
        await this.audit.log(tx, { actor: u.username, propertyId: line.run.propertyId, action: 'payroll.line', entity: 'payroll_line', entityId: lineId, before: { advance: line.advance.toString(), adjustment: line.adjustment.toString(), net: line.net.toString(), note: line.note }, after: { advance: advance.toString(), adjustment: adjustment.toString(), net: net.toString(), note, runId: line.runId, source: 'IMPORT' } });
        return this.totals(tx, line.runId);
      });
    }
    const { inputs } = await this.inputs(line.run.propertyId, line.run.month, line.run.config as unknown as PayrollConfig);
    const inp = inputs.find((i) => i.employeeId === line.employeeId);
    if (!inp) throw new ConflictException('Nhân viên không còn trong bảng công tháng này; hãy tính lại bảng lương');
    return this.prisma.$transaction(async (tx) => {
      const advance = extra.advance ?? line.advance;
      const adjustment = extra.adjustment ?? line.adjustment;
      const data = lineData(line.runId, { ...inp, bonus, advance, adjustment }, line.run.config as unknown as PayrollConfig, note);
      await tx.payrollLine.update({ where: { id: lineId }, data });
      await this.audit.log(tx, { actor: u.username, propertyId: line.run.propertyId, action: 'payroll.line', entity: 'payroll_line', entityId: lineId, before: { bonus: line.bonus.toString(), advance: line.advance.toString(), adjustment: line.adjustment.toString(), note: line.note }, after: { bonus: bonus.toString(), advance: advance.toString(), adjustment: adjustment.toString(), note, runId: line.runId } });
      return this.totals(tx, line.runId);
    });
  }

  /** Duyệt: ghi sổ chi phí lương (Nợ CP / Có 334), khấu trừ người lao động (Nợ 334 / Có 3383, 3384, 3386, 3335), BH + KPCĐ doanh nghiệp (Nợ CP / Có 338x). */
  async approve(id: string, u: AuthUser) {
    const run = await this.prisma.payrollRun.findUnique({ where: { id }, include: { lines: true } });
    if (!run) throw new NotFoundException('Không có bảng lương');
    this.guard(u, PAY_APPROVE, run.propertyId);
    if (run.status !== PayrollStatus.DRAFT) throw new ConflictException('Bảng lương không ở trạng thái nháp');
    if (!run.lines.length) throw new ConflictException('Bảng lương trống');
    // Kiểm soát hai người: ai đã tính, tính lại bảng lương hoặc sửa thưởng trên phiếu thì không tự duyệt
    const editors = await this.prisma.auditLog.findMany({
      where: {
        OR: [
          { action: { in: ['payroll.create', 'payroll.recompute', 'payroll.import'] }, entityId: run.id },
          { action: 'payroll.line', entityId: { in: run.lines.map((l) => l.id) } },
          { action: 'payroll.line', after: { path: ['runId'], equals: run.id } },
        ],
      },
      select: { actor: true },
      distinct: ['actor'],
    });
    const makers = [run.createdBy, ...editors.map((e) => e.actor)];
    assertMakerChecker(makers, u.username, 'PAYROLL_APPROVE', 'tài khoản này đã tính hoặc sửa bảng lương, cần một người khác có quyền duyệt thực hiện.');
    // bảng nhập từ file: ngày công đã chốt trong file (kỳ công của công ty), không phụ thuộc bảng công PMS
    if (run.source !== 'IMPORT') {
      const ts = await this.prisma.timesheetPeriod.findUnique({ where: { propertyId_month: { propertyId: run.propertyId, month: run.month } } });
      if (!ts?.lockedAt) throw new ConflictException('Bảng công tháng này đã mở khoá; khoá lại và tính lại bảng lương');
      if (ts.lockedAt > run.computedAt) throw new ConflictException('Bảng công đã khoá lại sau khi tính lương; hãy tính lại bảng lương trước khi duyệt');
    }
    const L = run.lines;
    const label = `Lương T${run.month.slice(5)}/${run.month.slice(0, 4)}`;
    const byAcct = new Map<string, { cost: bigint; er: bigint }>();
    for (const l of L) {
      const a = byAcct.get(l.expenseAccount) ?? { cost: 0n, er: 0n };
      a.cost += l.gross - l.scAmount + l.adjustment + l.rounding;
      a.er += l.erSi + l.erHi + l.erUi + l.erUnion;
      byAcct.set(l.expenseAccount, a);
    }
    const cost = sum(L, (l) => l.gross - l.scAmount + l.adjustment + l.rounding);
    const lines = [
      ...[...byAcct].map(([account, a]) => ({ account, debit: a.cost, description: `${label}: lương, phụ cấp, làm thêm, thưởng${L.some((l) => l.adjustment !== 0n) ? ', cộng bù' : ''}` })),
      { account: '334', credit: cost, description: `${label}: phải trả người lao động` },
      { account: '334', debit: sum(L, (l) => l.empSi + l.empHi + l.empUi + l.pit), description: `${label}: khấu trừ BH, thuế TNCN` },
      { account: '3383', credit: sum(L, (l) => l.empSi), description: 'BHXH người lao động 8%' },
      { account: '3384', credit: sum(L, (l) => l.empHi), description: 'BHYT người lao động 1,5%' },
      { account: '3386', credit: sum(L, (l) => l.empUi), description: 'BHTN người lao động 1%' },
      { account: '3335', credit: sum(L, (l) => l.pit), description: 'Thuế TNCN khấu trừ' },
      { account: '334', debit: sum(L, (l) => l.advance), description: `${label}: trừ tạm ứng` },
      { account: '141', credit: sum(L, (l) => l.advance), description: 'Thu hồi tạm ứng qua lương' },
      ...[...byAcct].map(([account, a]) => ({ account, debit: a.er, description: `${label}: BH, KPCĐ doanh nghiệp đóng` })),
      { account: '3383', credit: sum(L, (l) => l.erSi), description: 'BHXH doanh nghiệp' },
      { account: '3384', credit: sum(L, (l) => l.erHi), description: 'BHYT doanh nghiệp' },
      { account: '3386', credit: sum(L, (l) => l.erUi), description: 'BHTN doanh nghiệp' },
      { account: '3382', credit: sum(L, (l) => l.erUnion), description: 'KPCĐ 2%' },
    ].map((x) => ({ ...x, propertyId: run.propertyId }));
    const { to } = monthBounds(run.month);
    return this.prisma.$transaction(async (tx) => {
      const gl = lines.some((x) => ((x as { debit?: bigint }).debit ?? 0n) > 0n)
        ? await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: to, propertyId: run.propertyId, description: `${label} (${L.length} nhân viên)`, source: SRC, sourceRef: `PAYROLL:${run.id}`, actor: u.username, lines })
        : null;
      const r = await tx.payrollRun.update({ where: { id }, data: { status: PayrollStatus.APPROVED, approvedAt: new Date(), approvedBy: u.username, glEntryId: gl?.id ?? null } });
      await this.audit.log(tx, { actor: u.username, propertyId: run.propertyId, action: 'payroll.approve', entity: 'payroll_run', entityId: id, after: { makers: [...new Set(makers.filter(Boolean))], checker: u.username, month: run.month, voucherNo: gl?.voucherNo ?? null, gross: run.gross.toString(), net: run.net.toString() } });
      return { ...r, voucherNo: gl?.voucherNo ?? null };
    });
  }

  /** Chi lương: Nợ 334 / Có 1121 (chuyển khoản, giấy báo nợ) hoặc 1111 (tiền mặt, phiếu chi). */
  async pay(id: string, method: 'BANK' | 'CASH', date: IsoDate, u: AuthUser) {
    const run = await this.prisma.payrollRun.findUnique({ where: { id } });
    if (!run) throw new NotFoundException('Không có bảng lương');
    this.guard(u, PAY_APPROVE, run.propertyId);
    if (run.status !== PayrollStatus.APPROVED) throw new ConflictException('Chỉ chi lương bảng đã duyệt, chưa chi');
    if (date < monthBounds(run.month).from) throw new BadRequestException('Ngày chi không được trước tháng lương');
    const label = `Chi lương T${run.month.slice(5)}/${run.month.slice(0, 4)}`;
    return this.prisma.$transaction(async (tx) => {
      const gl = run.net > 0n
        ? await this.ledger.postTx(tx, {
            voucherType: method === 'BANK' ? 'BN' : 'PC',
            postingDate: date,
            propertyId: run.propertyId,
            description: label,
            counterparty: 'Người lao động',
            source: SRC_PAY,
            sourceRef: `PAYROLL_PAY:${run.id}`,
            actor: u.username,
            lines: [
              { account: '334', debit: run.net, propertyId: run.propertyId, description: label },
              { account: method === 'BANK' ? '1121' : '1111', credit: run.net, propertyId: run.propertyId, description: label },
            ],
          })
        : null;
      const r = await tx.payrollRun.update({ where: { id }, data: { status: PayrollStatus.PAID, paidAt: new Date(), paidBy: u.username, payMethod: method, payGlEntryId: gl?.id ?? null } });
      await this.audit.log(tx, { actor: u.username, propertyId: run.propertyId, action: 'payroll.pay', entity: 'payroll_run', entityId: id, after: { method, date, voucherNo: gl?.voucherNo ?? null, net: run.net.toString() } });
      return { ...r, payVoucherNo: gl?.voucherNo ?? null };
    });
  }

  /** Huỷ: nháp thì đánh dấu huỷ; đã duyệt thì lập chứng từ đảo. Đã chi lương thì không huỷ. */
  async cancel(id: string, reason: string, u: AuthUser) {
    const run = await this.prisma.payrollRun.findUnique({ where: { id } });
    if (!run) throw new NotFoundException('Không có bảng lương');
    this.guard(u, run.status === PayrollStatus.DRAFT ? PAY_EDIT : PAY_APPROVE, run.propertyId);
    if (run.status === PayrollStatus.PAID) throw new ConflictException('Bảng lương đã chi, không huỷ được; điều chỉnh vào bảng lương tháng sau');
    if (run.status === PayrollStatus.CANCELLED) throw new ConflictException('Bảng lương đã huỷ');
    return this.prisma.$transaction(async (tx) => {
      let rev: { voucherNo: string } | null = null;
      if (run.glEntryId) {
        const orig = await tx.glEntry.findUniqueOrThrow({ where: { id: run.glEntryId } });
        const period = await tx.accountingPeriod.findUnique({ where: { month: orig.postingDate.toISOString().slice(0, 7) } });
        const date = (period?.status === 'CLOSED' ? new Date().toISOString() : orig.postingDate.toISOString()).slice(0, 10) as IsoDate;
        rev = await this.ledger.reverseTx(tx, run.glEntryId, date, `huỷ bảng lương: ${reason}`, u.username, SRC);
      }
      const r = await tx.payrollRun.update({ where: { id }, data: { status: PayrollStatus.CANCELLED, cancelledAt: new Date(), cancelReason: reason } });
      await this.audit.log(tx, { actor: u.username, propertyId: run.propertyId, action: 'payroll.cancel', entity: 'payroll_run', entityId: id, before: { status: run.status }, after: { reason, reversal: rev?.voucherNo ?? null } });
      return { ...r, reversalVoucherNo: rev?.voucherNo ?? null };
    });
  }

  /**
   * 15/12/2026: nhập bảng lương từ file Excel của công ty, giữ nguyên số tiền trong file.
   * Ghép nhân viên theo mã (toàn chuỗi), tách thành bảng lương nháp theo cơ sở trả lương của nhân viên.
   * dryRun: chỉ đọc và báo trước, không ghi. Ghi thật: thay bảng nháp cùng tháng (nếu có); bảng đã duyệt thì từ chối.
   * Người nhập là người lập (kiểm soát hai người: không tự duyệt được).
   */
  async importFile(month: string, fileName: string, buf: Buffer, dryRun: boolean, u: AuthUser, opts: { insureAllOfficial?: boolean } = {}) {
    const parsed = await readPayrollWorkbook(buf);
    const codes = parsed.rows.map((r) => r.code);
    const emps = codes.length
      ? await this.prisma.employee.findMany({ where: { code: { in: codes } }, select: { id: true, code: true, fullName: true, propertyId: true, department: true, bankAccount: true, dependents: true } })
      : [];
    const cfg = await this.settings();
    const unmatched = parsed.rows.filter((r) => !emps.some((e) => e.code === r.code)).map((r) => ({ row: r.row, code: r.code, fullName: r.fullName, unit: r.unit }));
    const groups = new Map<string, { emp: (typeof emps)[number]; r: ImportedRow }[]>();
    for (const r of parsed.rows) {
      const emp = emps.find((e) => e.code === r.code);
      if (!emp) continue;
      const g = groups.get(emp.propertyId) ?? [];
      g.push({ emp, r });
      groups.set(emp.propertyId, g);
    }
    // phần luật định do PMS tính (BH, KPCĐ, thuế TNCN, bù tăng ca), thực lĩnh làm tròn nghìn như file
    const icfg: PayrollConfig = { ...cfg, roundNetTo: cfg.roundNetTo || 1000 };
    const built = new Map<string, Prisma.PayrollLineUncheckedCreateInput & { fileNet: bigint; otTopUp: bigint }>();
    for (const [pid, xs] of groups) {
      const region = cfg.propertyRegion[pid] ?? cfg.propertyRegion.default ?? 'II';
      for (const { emp, r } of xs) built.set(r.code, importedLine('', emp, r, icfg, region, !!opts.insureAllOfficial));
    }
    const errors = [...parsed.errors];
    const denied = [...groups.keys()].filter((pid) => !can(u, PAY_EDIT, pid));
    if (denied.length) errors.push(`Không có quyền lập bảng lương ở cơ sở: ${denied.join(', ')}`);
    const live = await this.prisma.payrollRun.findMany({ where: { propertyId: { in: [...groups.keys()] }, month, status: { not: PayrollStatus.CANCELLED } }, select: { propertyId: true, status: true, source: true, _count: { select: { lines: true } } } });
    for (const l of live) if (l.status !== PayrollStatus.DRAFT) errors.push(`Bảng lương ${month} của ${l.propertyId} đã duyệt; huỷ bảng đó trước khi nhập lại`);
    const tot = (xs: { r: ImportedRow }[], f: (r: ImportedRow) => bigint) => xs.reduce((s, x) => s + f(x.r), 0n).toString();
    const totB = (xs: { r: ImportedRow }[], f: (l: NonNullable<ReturnType<typeof built.get>>) => bigint) => xs.reduce((s, x) => s + f(built.get(x.r.code)!), 0n).toString();
    const big = (v: unknown) => (v as bigint) ?? 0n;
    const preview = {
      month,
      fileName,
      title: parsed.title,
      sheet: parsed.sheet,
      properties: [...groups].map(([propertyId, xs]) => {
        const l = live.find((x) => x.propertyId === propertyId);
        return {
          propertyId,
          lines: xs.length,
          fileGross: tot(xs, (r) => r.gross),
          fileNet: tot(xs, (r) => r.net),
          gross: totB(xs, (l) => big(l.gross)),
          net: totB(xs, (l) => big(l.net)),
          insurance: totB(xs, (l) => big(l.empSi) + big(l.empHi) + big(l.empUi)),
          employerCost: totB(xs, (l) => big(l.erSi) + big(l.erHi) + big(l.erUi) + big(l.erUnion)),
          pit: totB(xs, (l) => big(l.pit)),
          otTopUp: totB(xs, (l) => l.otTopUp),
          advance: tot(xs, (r) => r.advance),
          missingBank: xs.filter((x) => !x.emp.bankAccount && x.r.net > 0n).length,
          replaces: l ? { status: l.status, source: l.source, lines: l._count.lines } : null,
        };
      }),
      lines: parsed.rows.filter((r) => built.has(r.code)).map((r) => {
        const l = built.get(r.code)!;
        return { code: r.code, fullName: r.fullName, kind: r.kind, insured: r.insured, insuredByPms: big(l.empSi) > 0n, fileNet: r.net.toString(), otTopUp: l.otTopUp.toString(), insurance: (big(l.empSi) + big(l.empHi) + big(l.empUi)).toString(), pit: big(l.pit).toString(), pitMethod: l.pitMethod, net: big(l.net).toString() };
      }),
      // nhân viên chính thức mà file ghi không đóng BH: luật bắt buộc với HĐ từ đủ 1 tháng (Luật BHXH 2024)
      uninsuredOfficial: parsed.rows.filter((r) => built.has(r.code) && kindOf(r) === 'OFFICIAL' && big(built.get(r.code)!.empSi) === 0n).map((r) => r.code),
      insureAllOfficial: !!opts.insureAllOfficial,
      unmatched,
      empty: parsed.empty,
      errors,
      totals: { lines: parsed.rows.length, fileGross: parsed.rows.reduce((s, r) => s + r.gross, 0n).toString(), fileNet: parsed.rows.reduce((s, r) => s + r.net, 0n).toString(), net: [...built.values()].reduce((s, l) => s + big(l.net), 0n).toString() },
    };
    if (dryRun) return { ...preview, imported: false };
    if (errors.length) throw new BadRequestException(errors.slice(0, 10).join('; '));
    if (unmatched.length) throw new BadRequestException(`Chưa có hồ sơ nhân viên mã: ${unmatched.map((x) => x.code).join(', ')}. Tạo hồ sơ ở mục Nhân sự (đúng mã) rồi nhập lại.`);
    if (!groups.size) throw new BadRequestException('Không có dòng lương nào để nhập');
    const runs: { propertyId: string; id: string; lines: number; net: string }[] = [];
    await this.prisma.$transaction(async (tx) => {
      for (const [propertyId, xs] of groups) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'payroll:' + propertyId + ':' + month}))`;
        const cur = await tx.payrollRun.findFirst({ where: { propertyId, month, status: { not: PayrollStatus.CANCELLED } } });
        if (cur && cur.status !== PayrollStatus.DRAFT) throw new ConflictException(`Bảng lương ${month} của ${propertyId} đã duyệt`);
        const data = { config: icfg as object, computedAt: new Date(), createdBy: u.username, source: 'IMPORT', sourceFile: fileName.slice(0, 200) };
        const run = cur ? await tx.payrollRun.update({ where: { id: cur.id }, data }) : await tx.payrollRun.create({ data: { propertyId, month, ...data } });
        await tx.payrollLine.deleteMany({ where: { runId: run.id } });
        for (const { r } of xs) {
          const { fileNet: _f, otTopUp: _o, ...data } = built.get(r.code)!;
          await tx.payrollLine.create({ data: { ...data, runId: run.id } });
        }
        const res = await this.totals(tx, run.id);
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'payroll.import', entity: 'payroll_run', entityId: run.id, after: { month, file: fileName, lines: xs.length, gross: res.gross.toString(), net: res.net.toString(), replaced: cur ? cur.source : null } });
        runs.push({ propertyId, id: run.id, lines: xs.length, net: res.net.toString() });
      }
    });
    return { ...preview, imported: true, runs };
  }

  /** File chuyển khoản lương (CSV UTF-8 có BOM): STT, mã NV, họ tên, ngân hàng, số TK, số tiền, nội dung. */
  async bankFile(id: string, u: AuthUser) {
    const run = await this.get(id, u);
    if (run.status === PayrollStatus.DRAFT || run.status === PayrollStatus.CANCELLED) throw new ConflictException('Chỉ xuất file chuyển khoản cho bảng lương đã duyệt');
    const esc = (v: string | number | bigint | null) => {
      const s = v === null ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const memo = `LUONG T${run.month.slice(5)} ${run.month.slice(0, 4)}`;
    const rows = [['STT', 'Mã NV', 'Họ tên', 'Ngân hàng', 'Số tài khoản', 'Số tiền', 'Nội dung']];
    run.lines.filter((l) => l.net > 0n).forEach((l, i) => rows.push([String(i + 1), l.employee.code, l.employee.fullName, l.employee.bankName ?? '', l.employee.bankAccount ?? '', l.net.toString(), `${memo} ${l.employee.code}`]));
    const missing = run.lines.filter((l) => l.net > 0n && !l.employee.bankAccount).length;
    return { filename: `chuyen-khoan-luong-${run.month}.csv`, missing, content: '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n' };
  }

  /** Phiếu lương của chính nhân viên đăng nhập (bảng đã duyệt / đã chi). */
  async myPayslips(u: AuthUser) {
    const e = await this.prisma.employee.findUnique({ where: { userId: u.id }, select: { id: true } });
    if (!e) return [];
    return this.prisma.payrollLine.findMany({
      where: { employeeId: e.id, run: { status: { in: [PayrollStatus.APPROVED, PayrollStatus.PAID] } } },
      include: { run: { select: { month: true, status: true, propertyId: true } } },
      orderBy: { run: { month: 'desc' } },
      take: 12,
    });
  }

  // ------------------------------------------------------------ nội bộ

  private guard(u: AuthUser, roles: Role[], propertyId: string) {
    if (!can(u, roles, propertyId)) throw new ForbiddenException('Không có quyền với bảng lương cơ sở này');
  }

  private async totals(tx: Tx, runId: string) {
    const a = await tx.payrollLine.aggregate({ where: { runId }, _sum: { gross: true, net: true, erSi: true, erHi: true, erUi: true, erUnion: true }, _count: true });
    const s = a._sum;
    const employerCost = (s.erSi ?? 0n) + (s.erHi ?? 0n) + (s.erUi ?? 0n) + (s.erUnion ?? 0n);
    const run = await tx.payrollRun.update({ where: { id: runId }, data: { gross: s.gross ?? 0n, net: s.net ?? 0n, employerCost } });
    return { ...run, lineCount: a._count };
  }

  /** Dữ liệu đầu vào từ bảng công đã khoá, hợp đồng hiệu lực cuối tháng và phí phục vụ đã duyệt. */
  private async inputs(propertyId: string, month: string, cfgOverride?: PayrollConfig) {
    const cfg = cfgOverride ?? (await this.settings());
    const ts = await this.wf.timesheet(propertyId, month);
    if (!ts.locked) throw new ConflictException('Bảng công tháng này chưa khoá; khoá bảng công trước khi tính lương');
    const ids = ts.rows.map((r) => r.employee.id);
    const [contracts, emps, sc] = await Promise.all([
      this.prisma.employmentContract.findMany({
        where: { employeeId: { in: ids }, status: { in: [ContractStatus.ACTIVE, ContractStatus.ENDED] }, startDate: { lte: toDbDate(ts.to) }, OR: [{ endDate: null }, { endDate: { gte: toDbDate(ts.from) } }] },
        orderBy: { startDate: 'desc' },
      }),
      this.prisma.employee.findMany({ where: { id: { in: ids } }, select: { id: true, dependents: true } }),
      this.prisma.scPeriod.findUnique({ where: { propertyId_month: { propertyId, month } }, include: { entries: true } }),
    ]);
    const region = cfg.propertyRegion[propertyId] ?? cfg.propertyRegion.default ?? 'II';
    // công làm ngày lễ (theo danh sách ngày lễ trong tham số): tách khỏi công thường, trả theo hệ số ngày lễ
    const { from, to } = monthBounds(month);
    const hol = (cfg.holidays ?? []).filter((d) => d >= from && d <= to);
    const holAtt = hol.length
      ? await this.prisma.attendance.findMany({ where: { propertyId, employeeId: { in: ids }, date: { in: hol.map((d) => toDbDate(d as IsoDate)) } }, select: { employeeId: true, workDays: true } })
      : [];
    const holDays = (id: string) => holAtt.filter((a) => a.employeeId === id).reduce((s, a) => s + Number(a.workDays), 0);
    const inputs: (LineInput & { employeeId: string; contractId: string | null; department: string; expenseAccount: string; baseSalary: bigint })[] = [];
    const skipped: { code: string; fullName: string; reason: string }[] = [];
    for (const r of ts.rows) {
      const c = contracts.find((x) => x.employeeId === r.employee.id) ?? null;
      const scAmount = sc?.status === ScPeriodStatus.APPROVED ? sum(sc.entries.filter((x) => x.employeeId === r.employee.id), (x) => x.amount + x.tipAmount) : 0n; // Phase 138: SC + tip đã chia (thu nhập từ tiền lương, tiền công)
      if (!c && (scAmount === 0n || !cfg.includeSc)) {
        skipped.push({ code: r.employee.code, fullName: r.employee.fullName, reason: 'Chưa có hợp đồng lao động' });
        continue;
      }
      const allowances = ((c?.allowances ?? []) as { code: string; name: string; amount: string; taxable: boolean; perDay?: boolean }[]).map((a) => ({ ...a, amount: BigInt(a.amount) }));
      inputs.push({
        employeeId: r.employee.id,
        contractId: c?.id ?? null,
        department: r.employee.department,
        // văn phòng điều hành (HQ_*) chưa cài TK riêng thì vào chi phí quản lý như bộ phận ADMIN
        expenseAccount: cfg.expenseAccounts[r.employee.department] ?? (isHqDept(r.employee.department) ? cfg.expenseAccounts.ADMIN : undefined) ?? cfg.expenseAccounts.default,
        contractType: c?.type ?? null,
        payBasis: c?.payBasis === 'DAILY' ? 'DAILY' : 'MONTHLY',
        baseSalary: c?.baseSalary ?? 0n,
        insuranceSalary: c?.insuranceSalary ?? 0n,
        stdDays: c?.workDaysPerMonth ?? 26,
        workDays: Math.max(0, r.workDays - holDays(r.employee.id)),
        holidayDays: holDays(r.employee.id),
        paidLeave: r.paidLeave,
        otHours: r.otHours,
        nightHours: r.nightHours,
        allowances,
        bonus: 0n,
        scAmount,
        dependents: emps.find((e) => e.id === r.employee.id)?.dependents ?? 0,
        region,
      });
    }
    return { cfg, inputs, skipped };
  }
}

function lineData(
  runId: string,
  i: LineInput & { employeeId: string; contractId: string | null; department: string; expenseAccount: string },
  cfg: PayrollConfig,
  note: string | null,
): Prisma.PayrollLineUncheckedCreateInput {
  const r = computeLine(i, cfg);
  const D = (n: number) => new Prisma.Decimal(n);
  return {
    runId,
    employeeId: i.employeeId,
    contractId: i.contractId,
    department: i.department,
    expenseAccount: i.expenseAccount,
    baseSalary: i.baseSalary,
    stdDays: D(i.stdDays),
    workDays: D(i.workDays),
    paidLeave: D(i.paidLeave),
    otHours: D(i.otHours),
    nightHours: D(i.nightHours ?? 0),
    holidayDays: D(i.holidayDays ?? 0),
    bonus: i.bonus,
    note,
    ...r,
  };
}

/** Đọc workbook: sheet có tên "Bảng lương" (không có thì sheet đầu tiên có cột "Mã nhân viên"), lấy kết quả công thức đã lưu trong file. */
export async function readPayrollWorkbook(buf: Buffer) {
  const sheets = await loadWorkbookGrids(buf, 'file bảng lương');
  const named = sheets.find((w) => norm(w.name).startsWith('bang luong'));
  const order = named ? [named, ...sheets.filter((w) => w !== named)] : sheets;
  let first: ReturnType<typeof parsePayrollSheet> | null = null;
  for (const ws of order) {
    const p = parsePayrollSheet(ws.name, ws.grid);
    if (p.rows.length || (p.errors.length && !p.errors[0].startsWith('Không thấy cột'))) return p;
    first ??= p;
  }
  return first ?? parsePayrollSheet('', []);
}

/** Phân loại trong file → loại tính thuế, BH */
const kindOf = (r: ImportedRow): 'OFFICIAL' | 'PROBATION' | 'DAILY' => {
  const k = norm(r.kind);
  return k.includes('cong nhat') ? 'DAILY' : k.includes('thu viec') || k.includes('thoi vu') ? 'PROBATION' : 'OFFICIAL';
};

/** Phiếu lương từ một dòng file: thu nhập theo file, phần luật định PMS tự tính (applyStatutory) */
function importedLine(runId: string, emp: { id: string; department: string; dependents: number }, r: ImportedRow, cfg: PayrollConfig, region: string, insureAllOfficial: boolean) {
  const D = (n: number) => new Prisma.Decimal(n);
  const allowances = [
    { code: 'LUNCH', name: 'Phụ cấp ăn trưa', amount: r.lunch.toString(), taxable: false },
    { code: 'OTHER', name: 'Phụ cấp, hỗ trợ', amount: r.allowance.toString(), taxable: true },
  ].filter((a) => a.amount !== '0');
  const kind = kindOf(r);
  // làm ngày lễ x3: phần trên 100% lương ngày không chịu thuế TNCN
  const holidayExempt = (r.holidayPay * 2n) / 3n;
  const st = applyStatutory({ kind, insured: r.insured || (insureAllOfficial && kind === 'OFFICIAL'), baseSalary: r.baseSalary, stdDays: r.stdDays, otHours: r.otHours, otPay: r.otPay, gross: r.gross, exempt: r.lunch + holidayExempt, advance: r.advance, adjustment: r.adjustment, dependents: emp.dependents, region }, cfg);
  const note = [
    kind !== 'OFFICIAL' ? r.kind : '',
    st.otTopUp > 0n ? `gồm bù tăng ca lên ${(cfg.otRateBp / 100).toLocaleString('vi-VN')}%: ${st.otTopUp.toLocaleString('vi-VN')} đ` : '',
    r.note ?? '',
  ].filter(Boolean).join('; ').slice(0, 200) || null;
  const line: Prisma.PayrollLineUncheckedCreateInput = {
    runId,
    employeeId: emp.id,
    contractId: null,
    department: emp.department,
    expenseAccount: cfg.expenseAccounts[emp.department] ?? (isHqDept(emp.department) ? cfg.expenseAccounts.ADMIN : undefined) ?? cfg.expenseAccounts.default,
    baseSalary: r.baseSalary,
    insuranceSalary: st.insuranceSalary,
    stdDays: D(r.stdDays),
    workDays: D(r.paidDays),
    paidLeave: D(0),
    salary: r.salary,
    allowances,
    allowanceTaxable: r.allowance,
    allowanceExempt: r.lunch,
    otHours: D(r.otHours),
    otPay: st.otPay,
    otExempt: st.otExempt,
    nightHours: D(0),
    nightPay: 0n,
    holidayDays: D(r.holidayDays),
    holidayPay: r.holidayPay,
    bonus: r.bonus,
    scAmount: 0n,
    gross: st.gross,
    empSi: st.empSi,
    empHi: st.empHi,
    empUi: st.empUi,
    taxableIncome: st.taxableIncome,
    familyDeduction: st.familyDeduction,
    assessable: st.assessable,
    pitMethod: st.pitMethod,
    pit: st.pit,
    adjustment: r.adjustment,
    advance: r.advance,
    rounding: st.rounding,
    net: st.net,
    erSi: st.erSi,
    erHi: st.erHi,
    erUi: st.erUi,
    erUnion: st.erUnion,
    note,
  };
  return { ...line, fileNet: r.net, otTopUp: st.otTopUp };
}

function validateConfig(c: PayrollConfig) {
  const money = (v: unknown, n: string) => {
    if (typeof v !== 'string' || !/^\d{1,13}$/.test(v)) throw new BadRequestException(`${n}: số tiền VND không hợp lệ`);
  };
  const bp = (v: unknown, n: string) => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 100000) throw new BadRequestException(`${n}: tỷ lệ (phần vạn) không hợp lệ`);
  };
  money(c.personalDeduction, 'Giảm trừ bản thân');
  money(c.dependentDeduction, 'Giảm trừ người phụ thuộc');
  money(c.baseSalaryRef, 'Lương cơ sở');
  money(c.flatThreshold, 'Ngưỡng khấu trừ 10%');
  for (const k of ['I', 'II', 'III', 'IV']) money(c.regionMinWage?.[k], `Lương tối thiểu vùng ${k}`);
  for (const [p, v] of Object.entries(c.propertyRegion ?? {})) if (!['I', 'II', 'III', 'IV'].includes(v)) throw new BadRequestException(`Vùng của ${p} phải là I, II, III hoặc IV`);
  for (const [k, v] of Object.entries(c.employee ?? {})) bp(v, `Tỷ lệ NLĐ ${k}`);
  for (const [k, v] of Object.entries(c.employer ?? {})) bp(v, `Tỷ lệ DN ${k}`);
  bp(c.flatRateBp, 'Thuế suất khấu trừ');
  bp(c.otRateBp, 'Hệ số làm thêm');
  if (c.holidayRateBp !== undefined) bp(c.holidayRateBp, 'Hệ số làm ngày lễ');
  if (c.roundNetTo !== undefined && (!Number.isInteger(c.roundNetTo) || c.roundNetTo < 0 || c.roundNetTo > 100000)) throw new BadRequestException('Làm tròn thực lĩnh không hợp lệ');
  if (c.payBeyondStd !== undefined && typeof c.payBeyondStd !== 'boolean') throw new BadRequestException('Trả công vượt chuẩn không hợp lệ');
  if (c.holidays !== undefined && (!Array.isArray(c.holidays) || c.holidays.length > 60 || c.holidays.some((d) => typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)))) throw new BadRequestException('Danh sách ngày lễ không hợp lệ (YYYY-MM-DD)');
  if (c.nightRateBp !== undefined) bp(c.nightRateBp, 'Phụ cấp làm đêm');
  if (!Number.isInteger(c.capMultiple) || c.capMultiple < 1 || c.capMultiple > 100) throw new BadRequestException('Bội số trần bảo hiểm không hợp lệ');
  if (!Number.isInteger(c.hoursPerDay) || c.hoursPerDay < 1 || c.hoursPerDay > 12) throw new BadRequestException('Giờ mỗi ngày không hợp lệ');
  if (!Array.isArray(c.pit) || !c.pit.length || c.pit[c.pit.length - 1].upTo !== null) throw new BadRequestException('Biểu thuế cần ít nhất một bậc, bậc cuối không có trần');
  let prev = 0n;
  c.pit.forEach((b, i) => {
    bp(b.rateBp, `Thuế suất bậc ${i + 1}`);
    if (b.upTo !== null) {
      money(b.upTo, `Trần bậc ${i + 1}`);
      if (BigInt(b.upTo) <= prev) throw new BadRequestException('Trần các bậc thuế phải tăng dần');
      prev = BigInt(b.upTo);
    } else if (i !== c.pit.length - 1) throw new BadRequestException('Chỉ bậc cuối không có trần');
  });
  if (!c.expenseAccounts?.default) throw new BadRequestException('Cần TK chi phí mặc định');
}
