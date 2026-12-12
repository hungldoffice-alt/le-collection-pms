import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma, PropertyStatus } from '@lc/db';
import { addDays, foodCostFlag, foodCostThreshold, foodCostVariancePct, fromDbDate, previousWeek, toDbDate, type IsoDate } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { foodCostVariance } from '../reports/erp-reports';

const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const nowHm = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(11, 16);
const reviewAt = () => (/^([01]\d|2[0-3]):[0-5]\d$/.test(process.env.FOOD_COST_REVIEW_AT ?? '') ? process.env.FOOD_COST_REVIEW_AT! : '10:00');

type Row = { code: string; name: string; unit: string; theoQty: string; actQty: string; varQty: string; theoAmt: bigint; actAmt: bigint; varAmt: bigint; varPct: number | ''; noRecipe: boolean };

/**
 * Phase 126: mỗi tuần (thứ Hai, sau FOOD_COST_REVIEW_AT, mặc định 10:00) so giá vốn thực xuất kho cho nhà hàng / bar với giá vốn lý thuyết
 * (món đã thanh toán trên POS × định mức nguyên liệu) của tuần trước, theo từng cơ sở có điểm bán F&B.
 * Chênh lệch vượt FOOD_COST_VARIANCE_PCT (mặc định 3%) theo cả hai chiều thì gắn cờ, báo realtime / webhook; bếp trưởng giải trình một lần.
 * Kết quả lưu cố định (không sửa số), xem lại được về sau.
 */
@Injectable()
export class FoodCostReviewService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('FoodCostReview');
  private timer?: NodeJS.Timeout;
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.runDue().catch((e) => this.log.error(e)), 30 * 60_000);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Cơ sở có điểm bán F&B đang hoạt động */
  private async fnbProperties() {
    const active = new Set((await this.prisma.property.findMany({ where: { status: PropertyStatus.ACTIVE }, select: { id: true } })).map((p) => p.id));
    const outlets = await this.prisma.fnbOutlet.findMany({ where: { isActive: true }, select: { propertyId: true }, distinct: ['propertyId'] });
    return outlets.map((o) => o.propertyId).filter((id) => active.has(id));
  }

  async runDue(today = todayVN(), force = false) {
    if (!force && nowHm() < reviewAt()) return { reviewed: 0 };
    const w = previousWeek(today);
    let reviewed = 0;
    for (const pid of await this.fnbProperties()) {
      const exists = await this.prisma.foodCostReview.findUnique({ where: { propertyId_weekFrom: { propertyId: pid, weekFrom: toDbDate(w.from) } } });
      if (exists) continue;
      await this.review(pid, w.from, 'system');
      reviewed++;
    }
    return { reviewed, week: w };
  }

  /** Rà một tuần (thứ Hai → Chủ nhật). Đã rà thì trả kết quả cũ. */
  async review(propertyId: string, weekFrom: IsoDate, actor: string) {
    if (new Date(`${weekFrom}T00:00:00Z`).getUTCDay() !== 1) throw new BadRequestException('Tuần bắt đầu từ thứ Hai');
    const weekTo = addDays(weekFrom, 6);
    if (weekTo >= todayVN()) throw new ConflictException('Tuần chưa kết thúc, chưa rà được');
    const existing = await this.prisma.foodCostReview.findUnique({ where: { propertyId_weekFrom: { propertyId, weekFrom: toDbDate(weekFrom) } } });
    if (existing) return { ...this.view(existing), existing: true };
    const out = await foodCostVariance(this.prisma, propertyId, weekFrom, weekTo);
    const rows = out.rows as unknown as Row[];
    const theo = rows.reduce((a, r) => a + r.theoAmt, 0n);
    const act = rows.reduce((a, r) => a + r.actAmt, 0n);
    const threshold = foodCostThreshold(process.env.FOOD_COST_VARIANCE_PCT);
    const pct = foodCostVariancePct(theo, act);
    const flagged = foodCostFlag(theo, act, threshold);
    const top = [...rows].sort((a, b) => (b.varAmt < 0n ? -b.varAmt : b.varAmt) > (a.varAmt < 0n ? -a.varAmt : a.varAmt) ? 1 : -1).slice(0, 10)
      .map((r) => ({ code: r.code, name: r.name, unit: r.unit, theoQty: r.theoQty, actQty: r.actQty, theoAmt: r.theoAmt.toString(), actAmt: r.actAmt.toString(), varAmt: r.varAmt.toString(), varPct: r.varPct === '' ? null : r.varPct, noRecipe: r.noRecipe }));
    const noRecipe = rows.filter((r) => r.noRecipe && r.actAmt > 0n).length;
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const r = await tx.foodCostReview.create({ data: { propertyId, weekFrom: toDbDate(weekFrom), weekTo: toDbDate(weekTo), theoAmount: theo, actAmount: act, varianceAmount: act - theo, variancePct: pct === null ? null : new Prisma.Decimal(pct), thresholdPct: new Prisma.Decimal(threshold), flagged, topItems: top, noRecipeItems: noRecipe, createdBy: actor } });
        await this.audit.log(tx, { actor, propertyId, action: 'fnb.food_cost.review', entity: 'food_cost_review', entityId: r.id, after: { weekFrom, weekTo, theo: theo.toString(), act: act.toString(), pct, threshold, flagged } });
        return r;
      });
      if (flagged) {
        const payload = { propertyId, weekFrom, weekTo, theoAmount: theo.toString(), actAmount: act.toString(), variancePct: pct, thresholdPct: threshold, reviewId: row.id };
        this.rt?.emit([`property:${propertyId}`], 'fnb.food_cost.flag', payload);
        const url = process.env.FOOD_COST_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
        if (url) void this.hooks?.enqueue('fnb.food_cost.flag', url, payload).catch((e) => this.log.warn(`Xếp cảnh báo giá vốn vào hàng đợi webhook lỗi: ${(e as Error).message}`));
      }
      return { ...this.view(row), existing: false };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const r = await this.prisma.foodCostReview.findUniqueOrThrow({ where: { propertyId_weekFrom: { propertyId, weekFrom: toDbDate(weekFrom) } } });
        return { ...this.view(r), existing: true };
      }
      throw e;
    }
  }

  private view(r: { id: string; propertyId: string; weekFrom: Date; weekTo: Date; theoAmount: bigint; actAmount: bigint; varianceAmount: bigint; variancePct: Prisma.Decimal | null; thresholdPct: Prisma.Decimal; flagged: boolean; topItems: unknown; noRecipeItems: number; explanation: string | null; explainedBy: string | null; explainedAt: Date | null; createdBy: string; createdAt: Date }) {
    return { ...r, weekFrom: fromDbDate(r.weekFrom), weekTo: fromDbDate(r.weekTo), variancePct: r.variancePct === null ? null : Number(r.variancePct), thresholdPct: Number(r.thresholdPct) };
  }

  /** Danh sách kết quả rà của các cơ sở người xem có quyền POS.FOODCOST: tuần gắn cờ chưa giải trình lên đầu */
  async list(u: AuthUser, propertyId?: string) {
    const props = await this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED }, ...(propertyId ? { id: propertyId } : {}) }, select: { id: true, name: true } });
    const ids = props.filter((p) => hasPerm(u, 'POS.FOODCOST', p.id)).map((p) => p.id);
    if (!ids.length) return { threshold: foodCostThreshold(process.env.FOOD_COST_VARIANCE_PCT), reviews: [] };
    const rows = await this.prisma.foodCostReview.findMany({ where: { propertyId: { in: ids } }, orderBy: [{ weekFrom: 'desc' }, { propertyId: 'asc' }], take: 200 });
    const name = new Map(props.map((p) => [p.id, p.name]));
    const reviews = rows.map((r) => ({ ...this.view(r), propertyName: name.get(r.propertyId) ?? r.propertyId, needsExplanation: r.flagged && !r.explanation }));
    reviews.sort((a, b) => Number(b.needsExplanation) - Number(a.needsExplanation));
    return { threshold: foodCostThreshold(process.env.FOOD_COST_VARIANCE_PCT), lastWeek: previousWeek(todayVN()), reviews };
  }

  /** Giải trình tuần gắn cờ (một lần): bếp trưởng, quản lý hoặc kế toán có quyền POS.FOODCOST tại cơ sở */
  async explain(id: string, text: string, u: AuthUser) {
    const r = await this.prisma.foodCostReview.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không có kết quả rà');
    if (!hasPerm(u, 'POS.FOODCOST', r.propertyId)) throw new ForbiddenException('Cần quyền POS.FOODCOST tại cơ sở này');
    if (!r.flagged) throw new ConflictException('Tuần này không vượt ngưỡng, không cần giải trình');
    if (r.explanation) throw new ConflictException({ statusCode: 409, code: 'FOOD_COST_EXPLAINED', message: 'Tuần này đã giải trình' });
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.foodCostReview.update({ where: { id }, data: { explanation: text.trim(), explainedBy: u.username, explainedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'fnb.food_cost.explain', entity: 'food_cost_review', entityId: id, after: { explanation: text.trim() } });
      return this.view(x);
    });
  }
}
