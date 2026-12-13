import { createHash } from 'node:crypto';
import { diffPaths, toComparable } from '@lc/shared';

/**
 * Phase 104: chạy song song (shadow run) bộ tính mới với bộ đang dùng, không ảnh hưởng kết quả trả cho người dùng.
 * - Bộ tính mới đăng ký bằng registerShadow(engine, fn) (vd 'pricing', 'einvoice-lines').
 * - Chỗ gọi bộ đang dùng gọi shadowObserve(engine, input, liveOutput): nếu engine có trong SHADOW_RUN_ENGINES (hoặc '*')
 *   và trúng mẫu SHADOW_RUN_SAMPLE_PCT, bộ mới chạy sau (setImmediate), có giới hạn thời gian SHADOW_RUN_TIMEOUT_MS
 *   và số lượt chạy đồng thời SHADOW_RUN_MAX_INFLIGHT; lỗi hay chậm của bộ mới không bao giờ ném ra ngoài.
 * - Kết quả khác nhau (hoặc bộ mới lỗi) được ghi vào shadow_run_diffs qua sink do ShadowService cài.
 * Không có bộ mới đăng ký hoặc không bật thì shadowObserve không làm gì (gần như không tốn).
 */
export type ShadowCandidate = (input: unknown, ctx: ShadowContext) => unknown | Promise<unknown>;
export interface ShadowContext {
  /** truy cập CSDL chỉ đọc cho bộ tính mới (không dùng transaction của luồng chính) */
  prisma: unknown;
}
export interface ShadowOutcome {
  engine: string;
  inputHash: string;
  input: unknown;
  live: unknown;
  candidate?: unknown;
  diffPaths: string[];
  error?: string;
  liveMs?: number;
  candMs?: number;
}

const candidates = new Map<string, ShadowCandidate>();
const pending = new Set<Promise<void>>();
let ctx: ShadowContext = { prisma: null };
let sink: ((o: ShadowOutcome) => void | Promise<void>) | null = null;
export const shadowStats = new Map<string, { matched: number; mismatched: number; errors: number; skipped: number }>();

const stat = (engine: string) => {
  let s = shadowStats.get(engine);
  if (!s) shadowStats.set(engine, (s = { matched: 0, mismatched: 0, errors: 0, skipped: 0 }));
  return s;
};
const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) ? v : d;
};

export function registerShadow(engine: string, fn: ShadowCandidate) {
  candidates.set(engine, fn);
}
export function unregisterShadow(engine: string) {
  candidates.delete(engine);
}
export const shadowEngines = () => [...candidates.keys()];
export function configureShadow(c: ShadowContext, s: typeof sink) {
  ctx = c;
  sink = s;
}

export function shadowEnabled(engine: string) {
  if (!candidates.has(engine)) return false;
  const list = (process.env.SHADOW_RUN_ENGINES ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  return list.includes('*') || list.includes(engine);
}

/** Gọi sau khi bộ đang dùng đã có kết quả. Không chờ, không ném lỗi, không đổi `live`. */
export function shadowObserve(engine: string, input: unknown, live: unknown, liveMs?: number) {
  if (!shadowEnabled(engine)) return;
  const s = stat(engine);
  const pct = envNum('SHADOW_RUN_SAMPLE_PCT', 100);
  if (pct < 100 && Math.random() * 100 >= pct) return void s.skipped++;
  if (pending.size >= envNum('SHADOW_RUN_MAX_INFLIGHT', 20)) return void s.skipped++;
  // chụp lại đầu vào / kết quả ngay lúc gọi để luồng chính sửa đối tượng sau đó không làm sai so sánh
  const inSnap = toComparable(input);
  const liveSnap = toComparable(live);
  const fn = candidates.get(engine)!;
  const p = new Promise<void>((resolve) => setImmediate(resolve))
    .then(async () => {
      const t0 = Date.now();
      const timeout = envNum('SHADOW_RUN_TIMEOUT_MS', 2000);
      let timer: NodeJS.Timeout | undefined;
      const out: ShadowOutcome = { engine, inputHash: createHash('sha256').update(JSON.stringify(inSnap)).digest('hex').slice(0, 32), input: inSnap, live: liveSnap, diffPaths: [], liveMs };
      try {
        const cand = await Promise.race([
          Promise.resolve().then(() => fn(input, ctx)),
          new Promise((_, rej) => (timer = setTimeout(() => rej(new Error(`quá ${timeout} ms`)), timeout))),
        ]);
        out.candidate = toComparable(cand);
        out.diffPaths = diffPaths(live, cand);
      } catch (e) {
        out.error = (e as Error)?.message ?? String(e);
      } finally {
        if (timer) clearTimeout(timer);
      }
      out.candMs = Date.now() - t0;
      if (out.error) s.errors++;
      else if (out.diffPaths.length) s.mismatched++;
      else return void s.matched++;
      await sink?.(out);
    })
    .catch(() => undefined)
    .finally(() => pending.delete(p));
  pending.add(p);
}

/** Chờ các lượt chạy song song đang dở (dùng khi tắt máy êm và trong kiểm thử) */
export async function flushShadow() {
  while (pending.size) await Promise.all([...pending]);
}
