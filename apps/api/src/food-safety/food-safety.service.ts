import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { FoodSafetyStep, Prisma } from '@lc/db';
import { addDays, DEFAULT_MEAL_END, FOOD_STEP_LABEL, MEAL_LABEL, MEALS, mealsEnded, type Meal } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import type { FoodSafetyLogDto, FoodSampleDto } from './dto';

const D = Prisma.Decimal;
const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && process.env[k] !== '' && process.env[k] !== undefined ? v : d;
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const mealEnds = (): Record<Meal, string> => {
  const pick = (m: Meal) => { const v = process.env[`FOOD_MEAL_END_${m}`]; return v && HHMM.test(v) ? v : DEFAULT_MEAL_END[m]; };
  return { BREAKFAST: pick('BREAKFAST'), LUNCH: pick('LUNCH'), DINNER: pick('DINNER') };
};
/** Ngày hôm nay theo giờ Việt Nam (yyyy-mm-dd) */
export const vnToday = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const retainHours = () => Math.max(24, envNum('FOOD_SAMPLE_RETAIN_HOURS', 24));
const outletKey = (outletId: string | null | undefined) => outletId ?? 'ALL';
const STEPS: FoodSafetyStep[] = [FoodSafetyStep.RECEIVING, FoodSafetyStep.PROCESSING, FoodSafetyStep.SERVING];

/**
 * Phase 86: sổ kiểm thực 3 bước (trước chế biến / trong chế biến / trước khi ăn) và lưu mẫu thức ăn 24 giờ, theo Quyết định 1246/QĐ-BYT.
 * - Mỗi lần kiểm là một dòng không sửa, không xoá (trigger FOOD_SAFETY_LOG_IMMUTABLE); ghi sai thì ghi thêm lần kiểm mới.
 * - Bước có mục không đạt => cảnh báo FAILED_STEP ngay.
 * - Sau giờ kết thúc bữa: bếp đã từng ghi sổ bữa đó trong 7 ngày qua mà hôm nay thiếu bước / thiếu mẫu => cảnh báo cho quản lý
 *   (màn hình + webhook FOOD_SAFETY_WEBHOOK_URL), mỗi bữa mỗi loại một lần.
 * - Mẫu lưu đến retain_until (≥ 24 giờ, CHECK trong DB); huỷ mẫu sớm bị từ chối.
 */
@Injectable()
export class FoodSafetyService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('FoodSafety');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    @Optional() private readonly realtime?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = envNum('FOOD_SAFETY_SCAN_INTERVAL_MS', 15 * 60_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scan().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async outlet(propertyId: string, outletId?: string) {
    if (!outletId) return null;
    const o = await this.prisma.fnbOutlet.findFirst({ where: { id: outletId, propertyId }, select: { id: true, name: true } });
    if (!o) throw new NotFoundException('Điểm bán không thuộc cơ sở');
    return o;
  }

  private logDate(v: string | undefined, now = new Date()) {
    const today = vnToday(now);
    const d = v ?? today;
    if (d > today) throw new BadRequestException('Không ghi sổ cho ngày chưa tới');
    if (d < addDays(today, -1)) throw new BadRequestException('Chỉ được ghi bù cho hôm qua');
    return d;
  }

  async day(propertyId: string, date: string | undefined, outletId?: string) {
    const d = date ?? vnToday();
    const where = { propertyId, logDate: new Date(`${d}T00:00:00Z`), ...(outletId ? { outletId } : {}) };
    const [logs, samples, alerts] = await Promise.all([
      this.prisma.foodSafetyLog.findMany({ where, orderBy: { checkedAt: 'asc' } }),
      this.prisma.foodSample.findMany({ where, orderBy: { sampledAt: 'asc' } }),
      this.prisma.foodSafetyAlert.findMany({ where: { propertyId, logDate: where.logDate, ...(outletId ? { outletKey: outletId } : {}) }, orderBy: { createdAt: 'asc' } }),
    ]);
    const ended = mealsEnded(new Date(), d, mealEnds());
    const meals = MEALS.map((m) => {
      const ls = logs.filter((l) => l.meal === m);
      const steps = STEPS.map((s) => {
        const last = ls.filter((l) => l.step === s).at(-1);
        return { step: s, label: FOOD_STEP_LABEL[s], done: !!last, passed: last?.passed ?? null, checkedBy: last?.checkedBy ?? null, checkedAt: last?.checkedAt ?? null };
      });
      const sm = samples.filter((x) => x.meal === m);
      return { meal: m, label: MEAL_LABEL[m], ended: ended.includes(m), steps, samples: sm.length, complete: steps.every((s) => s.done) && sm.length > 0 };
    });
    return { date: d, mealEnds: mealEnds(), meals, logs: logs.map((l) => ({ ...l, tempC: l.tempC?.toString() ?? null })), samples: samples.map((s) => ({ ...s, storageTempC: s.storageTempC?.toString() ?? null, canDiscard: !s.discardedAt && s.retainUntil <= new Date() })), alerts };
  }

  async record(propertyId: string, dto: FoodSafetyLogDto, u: AuthUser) {
    const o = await this.outlet(propertyId, dto.outletId);
    const d = this.logDate(dto.logDate);
    if (!dto.items.length) throw new BadRequestException('Ghi ít nhất một mục kiểm');
    const failed = dto.items.filter((i) => !i.ok);
    if (failed.some((i) => !i.note?.trim())) throw new BadRequestException('Mục không đạt phải ghi cách xử lý (loại bỏ, trả hàng, nấu lại…)');
    const passed = failed.length === 0;
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.foodSafetyLog.create({
        data: { propertyId, outletId: o?.id ?? null, logDate: new Date(`${d}T00:00:00Z`), meal: dto.meal, step: dto.step, passed, items: dto.items.map((i) => ({ item: i.item.trim(), ok: i.ok, note: i.note?.trim() || null })) as unknown as Prisma.InputJsonValue, tempC: dto.tempC === undefined ? null : new D(dto.tempC), notes: dto.notes?.trim() || null, checkedBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'food_safety.log', entity: 'food_safety_log', entityId: r.id, after: { date: d, meal: dto.meal, step: dto.step, passed, failed: failed.map((i) => i.item) } });
      return r;
    });
    if (!passed) {
      await this.raise(propertyId, outletKey(o?.id), d, dto.meal, 'FAILED_STEP', `${o?.name ?? 'Bếp'} ${MEAL_LABEL[dto.meal]} ${d}: ${FOOD_STEP_LABEL[dto.step]} không đạt (${failed.map((i) => `${i.item}: ${i.note}`).join('; ')})`);
    }
    return { ...row, tempC: row.tempC?.toString() ?? null };
  }

  async addSample(propertyId: string, dto: FoodSampleDto, u: AuthUser) {
    const o = await this.outlet(propertyId, dto.outletId);
    const d = this.logDate(dto.logDate);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.foodSample.create({
        data: { propertyId, outletId: o?.id ?? null, logDate: new Date(`${d}T00:00:00Z`), meal: dto.meal, dishName: dto.dishName.trim(), sampledBy: u.username, sampledAt: now, retainUntil: new Date(now.getTime() + retainHours() * 3600_000), storageTempC: dto.storageTempC === undefined ? null : new D(dto.storageTempC) },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'food_safety.sample', entity: 'food_sample', entityId: r.id, after: { date: d, meal: dto.meal, dish: r.dishName, retainUntil: r.retainUntil } });
      return { ...r, storageTempC: r.storageTempC?.toString() ?? null };
    });
  }

  /** Huỷ mẫu: chỉ khi đã qua thời hạn lưu */
  async discardSample(propertyId: string, id: string, u: AuthUser, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM food_samples WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await tx.foodSample.findFirst({ where: { id, propertyId } });
      if (!s) throw new NotFoundException('Không tìm thấy mẫu');
      if (s.discardedAt) throw new ConflictException('Mẫu đã huỷ');
      if (now < s.retainUntil) throw new ConflictException(`Chưa hết thời hạn lưu mẫu (đến ${new Date(s.retainUntil.getTime() + 7 * 3600_000).toISOString().slice(11, 16)} ngày ${new Date(s.retainUntil.getTime() + 7 * 3600_000).toISOString().slice(0, 10).split('-').reverse().join('/')})`);
      const r = await tx.foodSample.update({ where: { id }, data: { discardedAt: now, discardedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'food_safety.sample_discard', entity: 'food_sample', entityId: id, after: { dish: s.dishName } });
      return r;
    });
  }

  async alerts(propertyId: string, open: boolean) {
    return this.prisma.foodSafetyAlert.findMany({ where: { propertyId, ...(open ? { ackedAt: null } : {}) }, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  async ack(propertyId: string, id: string, note: string, u: AuthUser) {
    const a = await this.prisma.foodSafetyAlert.findFirst({ where: { id, propertyId } });
    if (!a) throw new NotFoundException('Không tìm thấy cảnh báo');
    if (a.ackedAt) throw new ConflictException('Cảnh báo đã xử lý');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.foodSafetyAlert.update({ where: { id }, data: { ackedBy: u.username, ackedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'food_safety.alert_ack', entity: 'food_safety_alert', entityId: id, after: { kind: a.kind, note: note.trim() } });
      return r;
    });
  }

  private async raise(propertyId: string, key: string, date: string, meal: string, kind: string, message: string) {
    const r = await this.prisma.foodSafetyAlert.createManyAndReturn({ data: [{ propertyId, outletKey: key, logDate: new Date(`${date}T00:00:00Z`), meal, kind, message }], skipDuplicates: true });
    if (!r.length) return 0;
    const payload = { id: r[0].id, propertyId, outletKey: key, date, meal, kind, message };
    try {
      this.realtime?.emit([`property:${propertyId}`], 'food_safety.alert', payload);
    } catch {
      /* không bắt buộc */
    }
    const url = process.env.FOOD_SAFETY_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
    if (url) await this.hooks?.enqueue('food_safety.alert', url, { ...payload, text: message }).catch((e) => this.log.warn(`Không gửi được cảnh báo kiểm thực: ${(e as Error).message}`));
    return 1;
  }

  /**
   * Quét các bữa đã kết thúc hôm nay và hôm qua. Chỉ xét bếp/bữa "đang dùng sổ" (có ghi sổ bữa đó trong 7 ngày trước),
   * để cơ sở không nấu bữa tối không bị báo thiếu.
   */
  async scan(now = new Date(), propertyId?: string) {
    const unlock = await this.redis.tryLock('food-safety-scan', 120_000);
    if (!unlock) return { created: 0, busy: true };
    try {
      const today = vnToday(now);
      const ends = mealEnds();
      let created = 0;
      for (const d of [addDays(today, -1), today]) {
        const ended = mealsEnded(now, d, ends);
        if (!ended.length) continue;
        const since = new Date(`${addDays(d, -7)}T00:00:00Z`), day = new Date(`${d}T00:00:00Z`);
        const active = await this.prisma.foodSafetyLog.groupBy({ by: ['propertyId', 'outletId', 'meal'], where: { logDate: { gte: since, lt: day }, meal: { in: ended }, ...(propertyId ? { propertyId } : {}) } });
        for (const a of active) {
          const key = outletKey(a.outletId);
          const logs = await this.prisma.foodSafetyLog.findMany({ where: { propertyId: a.propertyId, outletId: a.outletId, logDate: day, meal: a.meal }, select: { step: true } });
          const missing = STEPS.filter((s) => !logs.some((l) => l.step === s));
          const outletName = a.outletId ? (await this.prisma.fnbOutlet.findUnique({ where: { id: a.outletId }, select: { name: true } }))?.name ?? 'Bếp' : 'Bếp';
          const ml = MEAL_LABEL[a.meal as Meal] ?? a.meal;
          if (missing.length) created += await this.raise(a.propertyId, key, d, a.meal, 'MISSING_STEPS', `${outletName} ${ml} ${d.split('-').reverse().join('/')}: thiếu ${missing.map((s) => FOOD_STEP_LABEL[s]).join(', ')}`);
          const samples = await this.prisma.foodSample.count({ where: { propertyId: a.propertyId, outletId: a.outletId, logDate: day, meal: a.meal } });
          if (!samples) created += await this.raise(a.propertyId, key, d, a.meal, 'MISSING_SAMPLE', `${outletName} ${ml} ${d.split('-').reverse().join('/')}: chưa lưu mẫu thức ăn`);
        }
      }
      return { created };
    } finally {
      await unlock();
    }
  }
}
