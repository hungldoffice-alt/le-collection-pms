import { HttpException, HttpStatus, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { aiConfig, vnToday, withinAiBudget, type AiEnvConfig, type AiFeature, type AiTier } from '@lc/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AiProviderError, makeAdapter, type AiAdapter, type AiChatRequest, type AiChatResponse, type AiMessage, type AiToolCall, type AiToolDef } from './providers';

export interface AiCall {
  feature: AiFeature;
  tier: AiTier;
  propertyId: string;
  /** Tên đăng nhập, hoặc "guest:<mã hội thoại>" với lễ tân AI */
  actor: string;
  system: string;
  messages: AiMessage[];
  tools?: AiToolDef[];
  json?: Record<string, unknown>;
  maxTokens?: number;
  effort?: 'low' | 'medium' | 'high';
  /** Số chỗ dữ liệu cá nhân đã che trước khi gửi (ghi nhật ký) */
  piiRedacted?: number;
}
export interface AiResult extends AiChatResponse {
  /** Đã đổi sang mô hình của bậc còn lại vì lỗi tạm thời */
  tierFallback: boolean;
  assistant: AiMessage;
}

/** Tình trạng AI của một cơ sở (không bao giờ trả khoá) */
export interface AiPropertyState {
  configured: boolean;
  problem: string | null;
  provider: string | null;
  models: Record<AiTier, string>;
  enabled: boolean;
  ocrMode: 'OFF' | 'FALLBACK';
  copilotEnabled: boolean;
  conciergeEnabled: boolean;
  dailyTokenCap: number;
  usedToday: number;
}

/**
 * Bộ AI (13/12/2026): cổng duy nhất ra nhà cung cấp AI. Mỗi lần gọi:
 * 1. Kiểm cấu hình (deploy/.env), công tắc của cơ sở và giới hạn token trong ngày (giờ Việt Nam) của cơ sở.
 * 2. Gọi nhà cung cấp với thời gian chờ và thử lại; lỗi tạm thời thì đổi sang mô hình của bậc còn lại một lần.
 * 3. Ghi ai_usage_logs (token, thời gian, kết quả; không lưu nội dung, ảnh hay câu trả lời).
 * Việc che dữ liệu cá nhân trong văn bản và kiểm quyền người dùng do từng tính năng làm trước khi gọi.
 */
@Injectable()
export class AiGatewayService {
  private readonly log = new Logger('AiGateway');
  private cached: { key: string; adapter: AiAdapter } | null = null;
  private override: AiAdapter | null = null;

  constructor(private readonly prisma: PrismaService) {}

  config(): AiEnvConfig {
    return aiConfig(process.env);
  }

  /** Dùng cho kiểm thử: thay nhà cung cấp bằng bộ giả lập (null = trở lại bình thường) */
  useAdapter(a: AiAdapter | null) {
    this.override = a;
  }

  private adapter(cfg: AiEnvConfig): AiAdapter | null {
    if (this.override) return this.override;
    const key = process.env.AI_API_KEY?.trim() ?? '';
    const id = [cfg.provider, cfg.baseUrl, cfg.timeoutMs, cfg.maxRetries, key.slice(-6)].join('|');
    if (this.cached?.key !== id) {
      const a = makeAdapter(cfg, key);
      this.cached = a ? { key: id, adapter: a } : null;
    }
    return this.cached?.adapter ?? null;
  }

  async usedToday(propertyId: string, day = vnToday()) {
    const r = await this.prisma.aiUsageLog.aggregate({ where: { propertyId, day: new Date(day + 'T00:00:00Z') }, _sum: { inputTokens: true, outputTokens: true } });
    return (r._sum.inputTokens ?? 0) + (r._sum.outputTokens ?? 0);
  }

  async state(propertyId: string): Promise<AiPropertyState> {
    const cfg = this.config();
    const s = await this.prisma.aiSetting.findUnique({ where: { propertyId } });
    const ready = !cfg.problem && (!!this.override || !!this.adapter(cfg));
    return {
      configured: ready,
      problem: cfg.problem,
      provider: cfg.provider,
      models: cfg.models,
      enabled: s?.enabled ?? false,
      ocrMode: s?.ocrMode ?? 'OFF',
      copilotEnabled: s?.copilotEnabled ?? false,
      conciergeEnabled: s?.conciergeEnabled ?? false,
      dailyTokenCap: s?.dailyTokenCap ?? cfg.defaultDailyTokenCap,
      usedToday: await this.usedToday(propertyId),
    };
  }

  /** Lỗi khi AI chưa dùng được ở cơ sở; null = dùng được */
  unavailable(st: AiPropertyState): string | null {
    if (!st.configured) return st.problem ?? 'Chưa cấu hình AI';
    if (!st.enabled) return 'AI đang tắt ở cơ sở này (Quản trị > Trí tuệ nhân tạo)';
    return null;
  }

  async call(c: AiCall): Promise<AiResult> {
    const cfg = this.config();
    const st = await this.state(c.propertyId);
    const why = this.unavailable(st);
    if (why) throw new ServiceUnavailableException({ statusCode: 503, code: st.configured ? 'AI_DISABLED' : 'AI_NOT_CONFIGURED', message: why });
    const adapter = this.adapter(cfg)!;
    const base = { propertyId: c.propertyId, day: new Date(vnToday() + 'T00:00:00Z'), feature: c.feature, provider: cfg.provider ?? 'unknown', actor: c.actor.slice(0, 120), piiRedacted: c.piiRedacted ?? 0 };
    if (!withinAiBudget(st.usedToday, st.dailyTokenCap)) {
      await this.record({ ...base, model: cfg.models[c.tier], status: 'BUDGET', errorCode: 'AI_DAILY_BUDGET_EXCEEDED' });
      throw new HttpException({ statusCode: 429, code: 'AI_DAILY_BUDGET_EXCEEDED', message: `Cơ sở đã dùng hết giới hạn AI hôm nay (${st.dailyTokenCap.toLocaleString('vi-VN')} token). Quản lý nâng giới hạn ở Quản trị > Trí tuệ nhân tạo, hoặc chờ sang ngày mới.` }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const other: AiTier = c.tier === 'fast' ? 'reasoning' : 'fast';
    const models = [cfg.models[c.tier], ...(cfg.models[other] !== cfg.models[c.tier] ? [cfg.models[other]] : [])];
    const req: Omit<AiChatRequest, 'model'> = { system: c.system, messages: c.messages, tools: c.tools, json: c.json, maxTokens: c.maxTokens ?? 8000, effort: c.effort };
    let lastErr: AiProviderError | null = null;
    for (let i = 0; i < models.length; i++) {
      const t0 = Date.now();
      try {
        const r = await adapter.chat({ ...req, model: models[i] });
        await this.record({ ...base, model: r.model || models[i], status: r.stop === 'refusal' ? 'REFUSED' : 'OK', inputTokens: r.usage.input, outputTokens: r.usage.output, cachedTokens: r.usage.cached, latencyMs: Date.now() - t0, fallbackUsed: i > 0 || r.fallback });
        if (r.stop === 'refusal') throw new HttpException({ statusCode: 422, code: 'AI_REFUSED', message: 'AI từ chối xử lý yêu cầu này. Làm thủ công hoặc diễn đạt lại.' }, HttpStatus.UNPROCESSABLE_ENTITY);
        const assistant: AiMessage = { role: 'assistant', text: r.text, toolCalls: r.toolCalls as AiToolCall[], raw: r.raw, provider: cfg.provider ?? undefined };
        return { ...r, tierFallback: i > 0, assistant };
      } catch (e) {
        if (!(e instanceof AiProviderError)) throw e;
        lastErr = e;
        await this.record({ ...base, model: models[i], status: e.code === 'AI_TIMEOUT' ? 'TIMEOUT' : 'ERROR', errorCode: e.code, latencyMs: Date.now() - t0, fallbackUsed: i > 0 });
        this.log.warn(`AI ${c.feature} ${models[i]}: ${e.code} ${e.message}`);
        if (!e.transient) break;
      }
    }
    const status = lastErr?.code === 'AI_TIMEOUT' ? HttpStatus.GATEWAY_TIMEOUT : HttpStatus.BAD_GATEWAY;
    throw new HttpException({ statusCode: status, code: lastErr?.code ?? 'AI_PROVIDER_ERROR', message: `${lastErr?.message ?? 'Lỗi khi gọi AI'}. Thử lại sau hoặc làm thủ công.` }, status);
  }

  /** Ghi một dòng nhật ký dùng AI; lỗi ghi nhật ký không làm hỏng thao tác của người dùng */
  async record(d: { propertyId: string; day: Date; feature: AiFeature; provider: string; actor: string; model: string; status: 'OK' | 'ERROR' | 'TIMEOUT' | 'REFUSED' | 'BUDGET' | 'INVALID_OUTPUT'; errorCode?: string; inputTokens?: number; outputTokens?: number; cachedTokens?: number; latencyMs?: number; fallbackUsed?: boolean; piiRedacted?: number }) {
    await this.prisma.aiUsageLog.create({ data: { ...d, model: d.model.slice(0, 120) } }).catch((e: unknown) => this.log.error(`Không ghi được nhật ký AI: ${(e as Error).message}`));
  }
}
