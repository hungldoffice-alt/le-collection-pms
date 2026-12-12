import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CapaStatus, Prisma, QaAuditStatus, Role, UpgradeOfferStatus } from '@lc/db';
import { kpiScore, KPI_DEPT_LABEL, type KpiMetric } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { isUniqueViolation, PrismaService } from '../prisma/prisma.service';

type Dept = 'FO' | 'HK' | 'OPS' | 'GM';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) ? v : d;
};
/** Mục tiêu KPI (đổi qua biến môi trường, mặc định là đề xuất chờ chủ đầu tư chốt) */
export const kpiTargets = () => ({
  foUpsellVnd: envNum('KPI_FO_UPSELL_TARGET', 5_000_000),
  foZeroVariancePct: envNum('KPI_FO_ZERO_VARIANCE_PCT', 95),
  foReviewScore: envNum('KPI_FO_REVIEW_TARGET', 4.5),
  hkRooms: envNum('KPI_HK_ROOMS_TARGET', 150),
  hkTurnaroundMin: envNum('KPI_HK_TURNAROUND_MIN', 45),
  hkSlaPct: envNum('KPI_HK_SLA_PCT', 90),
  hkInspectionPassPct: envNum('KPI_HK_INSPECTION_PASS_PCT', 95),
  opsOnTimePct: envNum('KPI_OPS_ONTIME_PCT', 95),
  opsLinenReturnHours: envNum('KPI_LINEN_RETURN_HOURS', 48),
  opsBatchQcHours: envNum('KPI_BATCH_QC_HOURS', 24),
  opsScrapOkPct: envNum('KPI_OPS_SCRAP_OK_PCT', 95),
  gmQaScore: envNum('KPI_QA_SCORE_TARGET', 90),
  gmCapaOnTimePct: envNum('KPI_CAPA_ONTIME_PCT', 90),
});
const monthRange = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  // tháng theo giờ Việt Nam
  return { gte: new Date(Date.UTC(y, mo - 1, 1) - 7 * 3600_000), lt: new Date(Date.UTC(y, mo, 1) - 7 * 3600_000) };
};
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

interface Acc { fo?: { upsell: bigint; shifts: number; zero: number; ratings: number[] }; hk?: { cleaned: number; timed: number; withinSla: number; inspected: number; passed: number }; ops?: { due: number; onTime: number; checked: number; ok: number } }

/**
 * Phase 92: bảng KPI tháng theo nhân viên và cơ sở, chỉ từ số liệu đã ghi nhận trong hệ thống (không tự chấm tay):
 * - Lễ tân: doanh thu nâng hạng do mình chào (upgrade_offers ACCEPTED), ca thu ngân lễ tân khớp tiền 100%, điểm khảo sát
 *   của khách do mình làm thủ tục nhận phòng (nhật ký reservation.check_in).
 * - Buồng phòng: số lần dọn xong (DIRTY/CLEANING -> CLEAN), tỉ lệ dọn phòng khách vừa trả trong SLA (turnoverMin), tỉ lệ
 *   phòng mình dọn được giám sát kiểm đạt (lần đổi kế tiếp là INSPECTED, không bị trả về DIRTY).
 * - Xưởng / vận hành: phiếu giao đồ vải nhận về đúng hạn + lô sản xuất kiểm chất lượng xong trong hạn; tỉ lệ lô đạt hiệu suất
 *   (không dưới mục tiêu) và phiếu đồ vải không thiếu.
 * Chỉ tiêu không có dữ liệu trong tháng thì bỏ khỏi điểm (trọng số chia lại). Chốt = lưu bản cố định để tính thưởng.
 */
@Injectable()
export class KpiService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private assertMonth(month: string) {
    if (!MONTH.test(month)) throw new BadRequestException('Tháng dạng yyyy-mm');
  }

  async compute(propertyId: string, month: string) {
    this.assertMonth(month);
    const T = kpiTargets();
    const r = monthRange(month);
    const acc = new Map<string, Acc>();
    const get = (u: string) => acc.get(u) ?? (acc.set(u, {}), acc.get(u)!);
    const fo = (u: string) => (get(u).fo ??= { upsell: 0n, shifts: 0, zero: 0, ratings: [] });
    const hk = (u: string) => (get(u).hk ??= { cleaned: 0, timed: 0, withinSla: 0, inspected: 0, passed: 0 });
    const ops = (u: string) => (get(u).ops ??= { due: 0, onTime: 0, checked: 0, ok: 0 });

    // ---------------- Lễ tân
    const offers = await this.prisma.upgradeOffer.findMany({ where: { propertyId, status: UpgradeOfferStatus.ACCEPTED, acceptedAt: r }, select: { createdBy: true, total: true } });
    for (const o of offers) fo(o.createdBy).upsell += o.total;
    const shifts = await this.prisma.cashierShift.findMany({ where: { propertyId, outletId: null, closedAt: r }, select: { username: true, countedCash: true, expectedCash: true } });
    for (const s of shifts) {
      const f = fo(s.username);
      f.shifts++;
      if (s.countedCash !== null && s.countedCash === s.expectedCash) f.zero++;
    }
    const surveys = await this.prisma.staySurvey.findMany({ where: { propertyId, submittedAt: r, rating: { not: null } }, select: { reservationId: true, rating: true } });
    if (surveys.length) {
      const ins = await this.prisma.auditLog.findMany({ where: { action: 'reservation.check_in', entity: 'reservation', entityId: { in: surveys.map((s) => s.reservationId) } }, select: { entityId: true, actor: true }, orderBy: { id: 'asc' } });
      const by = new Map(ins.map((l) => [l.entityId, l.actor]));
      for (const s of surveys) {
        const who = by.get(s.reservationId);
        if (who) fo(who).ratings.push(s.rating!);
      }
    }

    // ---------------- Buồng phòng (nhật ký đổi trạng thái phòng của cơ sở trong tháng, thêm 3 ngày để thấy lần kiểm kế tiếp)
    const logs = await this.prisma.auditLog.findMany({
      where: { action: 'room.hk_status', entity: 'room', propertyId, at: { gte: r.gte, lt: new Date(r.lt.getTime() + 3 * 864e5) } },
      select: { entityId: true, actor: true, at: true, before: true, after: true },
      orderBy: { id: 'asc' },
    });
    const byRoom = new Map<string, typeof logs>();
    for (const l of logs) (byRoom.get(l.entityId ?? '') ?? (byRoom.set(l.entityId ?? '', []), byRoom.get(l.entityId ?? '')!)).push(l);
    for (const list of byRoom.values()) {
      list.forEach((l, i) => {
        const a = (l.after ?? {}) as { hkStatus?: string; revert?: boolean; turnoverMin?: number };
        if (a.hkStatus !== 'CLEAN' || a.revert || l.at >= r.lt || !l.actor) return;
        const h = hk(l.actor);
        h.cleaned++;
        if (typeof a.turnoverMin === 'number') {
          h.timed++;
          if (a.turnoverMin <= T.hkTurnaroundMin) h.withinSla++;
        }
        const next = list[i + 1];
        const na = (next?.after ?? {}) as { hkStatus?: string; revert?: boolean };
        if (next && !na.revert && (na.hkStatus === 'INSPECTED' || na.hkStatus === 'DIRTY')) {
          h.inspected++;
          if (na.hkStatus === 'INSPECTED') h.passed++;
        }
      });
    }

    // ---------------- Xưởng / vận hành
    const manifests = await this.prisma.linenManifest.findMany({ where: { propertyId, dispatchedAt: r }, select: { dispatchedBy: true, dispatchedAt: true, receivedAt: true, hasShortage: true } });
    const now = Date.now();
    for (const m of manifests) {
      const o = ops(m.dispatchedBy);
      const dueAt = m.dispatchedAt.getTime() + T.opsLinenReturnHours * 3600_000;
      if (m.receivedAt || dueAt < now) {
        o.due++;
        if (m.receivedAt && m.receivedAt.getTime() <= dueAt) o.onTime++;
      }
      if (m.receivedAt) {
        o.checked++;
        if (!m.hasShortage) o.ok++;
      }
    }
    const batches = await this.prisma.productionBatch.findMany({ where: { propertyId, createdAt: r }, select: { createdBy: true, createdAt: true, belowTarget: true, qcStatus: true, qcAt: true } });
    for (const b of batches) {
      const o = ops(b.createdBy);
      o.checked++;
      if (!b.belowTarget) o.ok++;
      if (b.qcStatus) {
        const dueAt = b.createdAt.getTime() + T.opsBatchQcHours * 3600_000;
        if (b.qcAt || dueAt < now) {
          o.due++;
          if (b.qcAt && b.qcAt.getTime() <= dueAt) o.onTime++;
        }
      }
    }

    // ---------------- Ghép người, chấm điểm
    const users = await this.prisma.user.findMany({ where: { username: { in: [...acc.keys()] } }, select: { id: true, username: true, fullName: true } });
    const emps = new Map((await this.prisma.employee.findMany({ where: { userId: { in: users.map((u) => u.id) } }, select: { id: true, code: true, userId: true } })).map((e) => [e.userId, e]));
    const uMap = new Map(users.map((u) => [u.username, { ...u, employee: emps.get(u.id) ?? null }]));
    const frozen = await this.prisma.kpiScorecard.findMany({ where: { propertyId, month, voidedAt: null }, select: { id: true, username: true, department: true, score: true, frozenAt: true, frozenBy: true } });
    const rows: { username: string; fullName: string | null; employeeId: string | null; employeeCode: string | null; department: Dept; departmentLabel: string; metrics: KpiMetric[]; score: number; frozen: (typeof frozen)[number] | null }[] = [];
    const push = (username: string, department: Dept, metrics: KpiMetric[]) => {
      const u = uMap.get(username);
      const s = kpiScore(metrics);
      rows.push({ username, fullName: u?.fullName ?? null, employeeId: u?.employee?.id ?? null, employeeCode: u?.employee?.code ?? null, department, departmentLabel: KPI_DEPT_LABEL[department], metrics: s.metrics, score: s.score, frozen: frozen.find((f) => f.username === username && f.department === department) ?? null });
    };
    for (const [username, a] of acc) {
      if (a.fo) {
        const avg = a.fo.ratings.length ? Math.round((a.fo.ratings.reduce((x, y) => x + y, 0) / a.fo.ratings.length) * 100) / 100 : null;
        push(username, 'FO', [
          { key: 'upsell', label: 'Doanh thu nâng hạng phòng', value: Number(a.fo.upsell), target: T.foUpsellVnd, weight: 40, unit: 'VND' },
          { key: 'zeroVariance', label: `Ca thu ngân khớp tiền (${a.fo.zero}/${a.fo.shifts} ca)`, value: pct(a.fo.zero, a.fo.shifts), target: T.foZeroVariancePct, weight: 30, unit: '%' },
          { key: 'review', label: `Điểm khách đánh giá (${a.fo.ratings.length} phiếu)`, value: avg, target: T.foReviewScore, weight: 30, unit: 'điểm' },
        ]);
      }
      if (a.hk) {
        push(username, 'HK', [
          { key: 'cleaned', label: 'Số phòng dọn xong', value: a.hk.cleaned, target: T.hkRooms, weight: 40, unit: 'phòng' },
          { key: 'sla', label: `Dọn phòng khách vừa trả trong ${T.hkTurnaroundMin} phút (${a.hk.withinSla}/${a.hk.timed})`, value: pct(a.hk.withinSla, a.hk.timed), target: T.hkSlaPct, weight: 30, unit: '%' },
          { key: 'inspectionPass', label: `Kiểm phòng đạt (${a.hk.passed}/${a.hk.inspected})`, value: pct(a.hk.passed, a.hk.inspected), target: T.hkInspectionPassPct, weight: 30, unit: '%' },
        ]);
      }
      if (a.ops) {
        push(username, 'OPS', [
          { key: 'onTime', label: `Giao / kiểm đúng hạn (${a.ops.onTime}/${a.ops.due})`, value: pct(a.ops.onTime, a.ops.due), target: T.opsOnTimePct, weight: 50, unit: '%' },
          { key: 'scrapOk', label: `Lô đạt hiệu suất, phiếu không thiếu (${a.ops.ok}/${a.ops.checked})`, value: pct(a.ops.ok, a.ops.checked), target: T.opsScrapOkPct, weight: 50, unit: '%' },
        ]);
      }
    }
    // ---------------- Quản lý cơ sở (Phase 119): điểm kiểm định chất lượng thương hiệu và phiếu khắc phục đúng hạn của cơ sở,
    // tính cho tài khoản có vai trò quản lý gắn đúng cơ sở (không tính quản lý toàn chuỗi)
    const audits = await this.prisma.qaAudit.findMany({ where: { propertyId, status: QaAuditStatus.SUBMITTED, submittedAt: r }, select: { score: true } });
    const [y, mo] = month.split('-').map(Number);
    const dueFrom = new Date(Date.UTC(y, mo - 1, 1));
    const dueTo = new Date(Date.UTC(y, mo, 1));
    const capas = await this.prisma.capaAction.findMany({ where: { propertyId, dueDate: { gte: dueFrom, lt: dueTo } }, select: { dueDate: true, status: true, resolvedAt: true } });
    let capaDue = 0;
    let capaOnTime = 0;
    for (const c of capas) {
      const endOfDue = c.dueDate.getTime() + 86_400_000 - 7 * 3600_000; // hết ngày hạn theo giờ Việt Nam
      const done = c.status !== CapaStatus.OPEN && c.resolvedAt;
      if (!done && endOfDue >= now) continue; // chưa tới hạn
      capaDue++;
      if (done && c.resolvedAt!.getTime() <= endOfDue) capaOnTime++;
    }
    if (audits.length || capaDue) {
      const gms = await this.prisma.userRole.findMany({ where: { propertyId, role: Role.MANAGER, user: { isActive: true } }, select: { user: { select: { id: true, username: true, fullName: true } } } });
      const gmEmps = new Map((await this.prisma.employee.findMany({ where: { userId: { in: gms.map((g) => g.user.id) } }, select: { id: true, code: true, userId: true } })).map((e) => [e.userId, e]));
      for (const g of gms) uMap.set(g.user.username, { ...g.user, employee: gmEmps.get(g.user.id) ?? null });
      const qaAvg = audits.length ? Math.round((audits.reduce((a, x) => a + Number(x.score ?? 0), 0) / audits.length) * 10) / 10 : null;
      for (const g of gms) {
        push(g.user.username, 'GM', [
          { key: 'qaScore', label: `Điểm kiểm định chất lượng (${audits.length} lượt)`, value: qaAvg, target: T.gmQaScore, weight: 60, unit: 'điểm' },
          { key: 'capaOnTime', label: `Phiếu khắc phục đúng hạn (${capaOnTime}/${capaDue})`, value: pct(capaOnTime, capaDue), target: T.gmCapaOnTimePct, weight: 40, unit: '%' },
        ]);
      }
    }
    rows.sort((x, y) => x.department.localeCompare(y.department) || y.score - x.score || x.username.localeCompare(y.username));
    return { propertyId, month, targets: T, rows };
  }

  /** Chốt bảng KPI tháng đã qua: lưu bản cố định (không sửa) cho từng nhân viên chưa chốt */
  async freeze(propertyId: string, month: string, u: AuthUser) {
    this.assertMonth(month);
    const nowMonth = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
    if (month >= nowMonth) throw new BadRequestException('Chỉ chốt KPI của tháng đã kết thúc');
    const c = await this.compute(propertyId, month);
    let created = 0;
    for (const r of c.rows.filter((x) => !x.frozen)) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const row = await tx.kpiScorecard.create({ data: { propertyId, month, username: r.username, fullName: r.fullName, employeeId: r.employeeId, department: r.department, metrics: r.metrics as unknown as Prisma.InputJsonValue, score: r.score, frozenBy: u.username } });
          await this.audit.log(tx, { actor: u.username, propertyId, action: 'hr.kpi_freeze', entity: 'kpi_scorecard', entityId: row.id, after: { username: r.username, department: r.department, month, score: r.score } });
        });
        created++;
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
      }
    }
    return { month, created, total: c.rows.length };
  }

  /** Huỷ chốt một bảng (quản lý), bắt buộc lý do; bảng cũ giữ lại có dấu huỷ */
  async void(id: string, reason: string, u: AuthUser) {
    if ((reason ?? '').trim().length < 10) throw new BadRequestException('Nhập lý do huỷ chốt (ít nhất 10 ký tự)');
    const row = await this.prisma.kpiScorecard.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không có bảng KPI');
    if (row.voidedAt) throw new ConflictException('Bảng KPI đã huỷ chốt');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.kpiScorecard.update({ where: { id }, data: { voidedAt: new Date(), voidedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: row.propertyId, action: 'hr.kpi_void', entity: 'kpi_scorecard', entityId: id, before: { score: row.score }, after: { reason: reason.trim() } });
      return out;
    });
  }
}
