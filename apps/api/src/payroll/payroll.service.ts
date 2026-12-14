import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ContractStatus, PayrollStatus, Prisma, Role, ScPeriodStatus } from '@lc/db';
import { isHqDept, toDbDate, type IsoDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { LedgerService } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { assertMakerChecker } from '../common/maker-checker';
import { monthBounds, WorkforceService } from '../hr/workforce.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { computeLine, DEFAULT_CONFIG, type LineInput, type PayrollConfig } from './calc';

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

  async settings(): Promise<PayrollConfig> {
    const s = await this.prisma.payrollSetting.findUnique({ where: { id: 'DEFAULT' } });
    return { ...DEFAULT_CONFIG, ...((s?.config ?? {}) as Partial<PayrollConfig>) };
  }

  async updateSettings(patch: Partial<PayrollConfig>, u: AuthUser) {
    const before = await this.settings();
    const cfg = { ...before, ...patch } as PayrollConfig;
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
      const keep = new Map((live?.lines ?? []).map((l) => [l.employeeId, { bonus: l.bonus, note: l.note }]));
      const run = live
        ? await tx.payrollRun.update({ where: { id: live.id }, data: { config: cfg as object, computedAt: new Date(), createdBy: u.username } })
        : await tx.payrollRun.create({ data: { propertyId, month, config: cfg as object, createdBy: u.username } });
      await tx.payrollLine.deleteMany({ where: { runId: run.id } });
      for (const inp of inputs) {
        const k = keep.get(inp.employeeId);
        await tx.payrollLine.create({ data: lineData(run.id, { ...inp, bonus: k?.bonus ?? 0n }, cfg, k?.note ?? null) });
      }
      const res = await this.totals(tx, run.id);
      await this.audit.log(tx, { actor: u.username, propertyId, action: live ? 'payroll.recompute' : 'payroll.create', entity: 'payroll_run', entityId: run.id, after: { month, lines: inputs.length, gross: res.gross.toString(), net: res.net.toString() } });
      return { ...res, skipped };
    });
  }

  /** Sửa thưởng / ghi chú một phiếu lương (bảng nháp), tính lại phiếu. */
  async setLine(lineId: string, bonus: bigint, note: string | null, u: AuthUser) {
    const line = await this.prisma.payrollLine.findUnique({ where: { id: lineId }, include: { run: true } });
    if (!line) throw new NotFoundException('Không có phiếu lương');
    this.guard(u, PAY_EDIT, line.run.propertyId);
    if (line.run.status !== PayrollStatus.DRAFT) throw new ConflictException('Chỉ sửa được bảng lương nháp');
    const { inputs } = await this.inputs(line.run.propertyId, line.run.month, line.run.config as unknown as PayrollConfig);
    const inp = inputs.find((i) => i.employeeId === line.employeeId);
    if (!inp) throw new ConflictException('Nhân viên không còn trong bảng công tháng này; hãy tính lại bảng lương');
    return this.prisma.$transaction(async (tx) => {
      const data = lineData(line.runId, { ...inp, bonus }, line.run.config as unknown as PayrollConfig, note);
      await tx.payrollLine.update({ where: { id: lineId }, data });
      await this.audit.log(tx, { actor: u.username, propertyId: line.run.propertyId, action: 'payroll.line', entity: 'payroll_line', entityId: lineId, before: { bonus: line.bonus.toString(), note: line.note }, after: { bonus: bonus.toString(), note, runId: line.runId } });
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
          { action: { in: ['payroll.create', 'payroll.recompute'] }, entityId: run.id },
          { action: 'payroll.line', entityId: { in: run.lines.map((l) => l.id) } },
          { action: 'payroll.line', after: { path: ['runId'], equals: run.id } },
        ],
      },
      select: { actor: true },
      distinct: ['actor'],
    });
    const makers = [run.createdBy, ...editors.map((e) => e.actor)];
    assertMakerChecker(makers, u.username, 'PAYROLL_APPROVE', 'tài khoản này đã tính hoặc sửa bảng lương, cần một người khác có quyền duyệt thực hiện.');
    const ts = await this.prisma.timesheetPeriod.findUnique({ where: { propertyId_month: { propertyId: run.propertyId, month: run.month } } });
    if (!ts?.lockedAt) throw new ConflictException('Bảng công tháng này đã mở khoá; khoá lại và tính lại bảng lương');
    if (ts.lockedAt > run.computedAt) throw new ConflictException('Bảng công đã khoá lại sau khi tính lương; hãy tính lại bảng lương trước khi duyệt');
    const L = run.lines;
    const label = `Lương T${run.month.slice(5)}/${run.month.slice(0, 4)}`;
    const byAcct = new Map<string, { cost: bigint; er: bigint }>();
    for (const l of L) {
      const a = byAcct.get(l.expenseAccount) ?? { cost: 0n, er: 0n };
      a.cost += l.gross - l.scAmount;
      a.er += l.erSi + l.erHi + l.erUi + l.erUnion;
      byAcct.set(l.expenseAccount, a);
    }
    const cost = sum(L, (l) => l.gross - l.scAmount);
    const lines = [
      ...[...byAcct].map(([account, a]) => ({ account, debit: a.cost, description: `${label}: lương, phụ cấp, làm thêm, thưởng` })),
      { account: '334', credit: cost, description: `${label}: phải trả người lao động` },
      { account: '334', debit: sum(L, (l) => l.empSi + l.empHi + l.empUi + l.pit), description: `${label}: khấu trừ BH, thuế TNCN` },
      { account: '3383', credit: sum(L, (l) => l.empSi), description: 'BHXH người lao động 8%' },
      { account: '3384', credit: sum(L, (l) => l.empHi), description: 'BHYT người lao động 1,5%' },
      { account: '3386', credit: sum(L, (l) => l.empUi), description: 'BHTN người lao động 1%' },
      { account: '3335', credit: sum(L, (l) => l.pit), description: 'Thuế TNCN khấu trừ' },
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
    const inputs: (LineInput & { employeeId: string; contractId: string | null; department: string; expenseAccount: string; baseSalary: bigint })[] = [];
    const skipped: { code: string; fullName: string; reason: string }[] = [];
    for (const r of ts.rows) {
      const c = contracts.find((x) => x.employeeId === r.employee.id) ?? null;
      const scAmount = sc?.status === ScPeriodStatus.APPROVED ? sum(sc.entries.filter((x) => x.employeeId === r.employee.id), (x) => x.amount + x.tipAmount) : 0n; // Phase 138: SC + tip đã chia (thu nhập từ tiền lương, tiền công)
      if (!c && (scAmount === 0n || !cfg.includeSc)) {
        skipped.push({ code: r.employee.code, fullName: r.employee.fullName, reason: 'Chưa có hợp đồng lao động' });
        continue;
      }
      const allowances = ((c?.allowances ?? []) as { code: string; name: string; amount: string; taxable: boolean }[]).map((a) => ({ ...a, amount: BigInt(a.amount) }));
      inputs.push({
        employeeId: r.employee.id,
        contractId: c?.id ?? null,
        department: r.employee.department,
        // văn phòng điều hành (HQ_*) chưa cài TK riêng thì vào chi phí quản lý như bộ phận ADMIN
        expenseAccount: cfg.expenseAccounts[r.employee.department] ?? (isHqDept(r.employee.department) ? cfg.expenseAccounts.ADMIN : undefined) ?? cfg.expenseAccounts.default,
        contractType: c?.type ?? null,
        baseSalary: c?.baseSalary ?? 0n,
        insuranceSalary: c?.insuranceSalary ?? 0n,
        stdDays: c?.workDaysPerMonth ?? 26,
        workDays: r.workDays,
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
    bonus: i.bonus,
    note,
    ...r,
  };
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
