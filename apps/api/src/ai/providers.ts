import Anthropic from '@anthropic-ai/sdk';
import type { AiEnvConfig, AiProvider } from '@lc/shared';

/**
 * Bộ AI (13/12/2026): bộ chuyển đổi nhà cung cấp AI. Mỗi nhà cung cấp nhận cùng một dạng yêu cầu (văn bản, ảnh, công cụ,
 * kết quả công cụ) và trả cùng một dạng kết quả, để đọc giấy tờ, trợ lý điều hành và lễ tân AI không phụ thuộc nhà cung cấp.
 * - anthropic: thư viện chính thức @anthropic-ai/sdk (thử lại, thời gian chờ do thư viện lo; mô hình Opus / Sonnet 5.5 bật
 *   chuyển mô hình dự phòng phía máy chủ khi bị từ chối).
 * - gemini: REST generateContent. - openai_compatible: REST /chat/completions (máy chủ nội bộ, vLLM, Ollama…).
 * Khối trả lời của mô hình (raw) được giữ nguyên để gửi lại ở lượt sau trong vòng gọi công cụ (Anthropic cần khối suy nghĩ,
 * Gemini cần thoughtSignature).
 */

export type AiImageType = 'image/jpeg' | 'image/png' | 'image/webp';
export type AiPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: AiImageType; data: string }
  | { type: 'tool_result'; id: string; name: string; content: string; isError?: boolean };
export interface AiToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}
export type AiMessage = { role: 'user'; content: AiPart[] } | { role: 'assistant'; text: string; toolCalls: AiToolCall[]; raw?: unknown; provider?: AiProvider };
export interface AiToolDef {
  name: string;
  description: string;
  /** JSON schema của tham số (object, additionalProperties: false) */
  schema: Record<string, unknown>;
}
export interface AiChatRequest {
  model: string;
  system: string;
  messages: AiMessage[];
  tools?: AiToolDef[];
  /** Kết quả phải là JSON theo schema */
  json?: Record<string, unknown>;
  maxTokens: number;
  effort?: 'low' | 'medium' | 'high';
}
export interface AiChatResponse {
  text: string;
  toolCalls: AiToolCall[];
  stop: 'end' | 'tool_use' | 'max_tokens' | 'refusal' | 'other';
  model: string;
  usage: { input: number; output: number; cached: number };
  /** Nhà cung cấp đã tự chuyển sang mô hình dự phòng */
  fallback: boolean;
  raw: unknown;
}

export class AiProviderError extends Error {
  constructor(
    readonly code: 'AI_TIMEOUT' | 'AI_RATE_LIMITED' | 'AI_PROVIDER_ERROR' | 'AI_AUTH' | 'AI_BAD_REQUEST' | 'AI_NETWORK',
    message: string,
    /** Lỗi tạm thời: thử mô hình dự phòng được */
    readonly transient: boolean,
  ) {
    super(message);
  }
}

export interface AiAdapter {
  chat(req: AiChatRequest): Promise<AiChatResponse>;
}

type Fetch = typeof fetch;

/** Mô hình Claude dùng được output_config.effort */
const claudeEffort = (m: string) => /^claude-(opus|sonnet|haiku|fable|mythos)-5/.test(m);
/** Mô hình Claude có chuyển dự phòng phía máy chủ khi bị từ chối (Haiku 5.5 không có) */
const claudeFallback = (m: string) => /^claude-(opus-5|sonnet-5-5|fable-5|mythos-5)/.test(m);

export class AnthropicAdapter implements AiAdapter {
  private readonly client: Anthropic;
  constructor(cfg: AiEnvConfig, apiKey: string, client?: Anthropic) {
    this.client = client ?? new Anthropic({ apiKey, ...(cfg.baseUrl ? { baseURL: cfg.baseUrl } : {}), timeout: cfg.timeoutMs, maxRetries: cfg.maxRetries });
  }

  async chat(req: AiChatRequest): Promise<AiChatResponse> {
    const messages: Anthropic.Beta.BetaMessageParam[] = req.messages.map((m) => {
      if (m.role === 'assistant') {
        if (m.provider === 'anthropic' && Array.isArray(m.raw)) return { role: 'assistant', content: m.raw as Anthropic.Beta.BetaContentBlockParam[] };
        const content: Anthropic.Beta.BetaContentBlockParam[] = [];
        if (m.text) content.push({ type: 'text', text: m.text });
        for (const t of m.toolCalls) content.push({ type: 'tool_use', id: t.id, name: t.name, input: t.input });
        return { role: 'assistant', content };
      }
      return {
        role: 'user',
        content: m.content.map((p): Anthropic.Beta.BetaContentBlockParam =>
          p.type === 'text'
            ? { type: 'text', text: p.text }
            : p.type === 'image'
              ? { type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.data } }
              : { type: 'tool_result', tool_use_id: p.id, content: p.content, ...(p.isError ? { is_error: true } : {}) },
        ),
      };
    });
    const params: Anthropic.Beta.MessageCreateParamsNonStreaming = {
      model: req.model,
      max_tokens: req.maxTokens,
      system: req.system,
      messages,
      ...(req.tools?.length ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema as Anthropic.Beta.BetaTool.InputSchema, strict: true })) } : {}),
      ...(claudeEffort(req.model) || req.json ? { output_config: { ...(claudeEffort(req.model) && req.effort ? { effort: req.effort } : {}), ...(req.json ? { format: { type: 'json_schema' as const, schema: req.json } } : {}) } } : {}),
      ...(claudeFallback(req.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    };
    let r: Anthropic.Beta.BetaMessage;
    try {
      r = await this.client.beta.messages.create(params);
    } catch (e) {
      throw anthropicError(e);
    }
    const text = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    const toolCalls = r.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: (b.input ?? {}) as Record<string, unknown> }] : []));
    const fallback = r.content.some((b) => (b as { type: string }).type === 'fallback') || (r.usage.iterations ?? []).some((x) => (x as { type?: string }).type === 'fallback_message');
    const u = r.usage;
    return {
      text,
      toolCalls,
      stop: r.stop_reason === 'end_turn' || r.stop_reason === 'stop_sequence' ? 'end' : r.stop_reason === 'tool_use' ? 'tool_use' : r.stop_reason === 'max_tokens' ? 'max_tokens' : r.stop_reason === 'refusal' ? 'refusal' : 'other',
      model: r.model,
      usage: { input: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0 },
      fallback,
      raw: r.content,
    };
  }
}

function anthropicError(e: unknown): AiProviderError {
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new AiProviderError('AI_TIMEOUT', 'Nhà cung cấp AI trả lời quá lâu', true);
  if (e instanceof Anthropic.APIConnectionError) return new AiProviderError('AI_NETWORK', 'Không kết nối được nhà cung cấp AI', true);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new AiProviderError('AI_AUTH', 'Khoá AI không hợp lệ hoặc không có quyền dùng mô hình này', false);
  if (e instanceof Anthropic.RateLimitError) return new AiProviderError('AI_RATE_LIMITED', 'Nhà cung cấp AI đang giới hạn số lần gọi', true);
  if (e instanceof Anthropic.BadRequestError || e instanceof Anthropic.NotFoundError) return new AiProviderError('AI_BAD_REQUEST', `Nhà cung cấp AI không nhận yêu cầu: ${(e as Error).message.slice(0, 200)}`, false);
  if (e instanceof Anthropic.APIError) return new AiProviderError('AI_PROVIDER_ERROR', `Nhà cung cấp AI lỗi ${e.status ?? ''}`.trim(), (e.status ?? 500) >= 500);
  return new AiProviderError('AI_PROVIDER_ERROR', 'Lỗi khi gọi AI', true);
}

/** Gọi REST có thời gian chờ và thử lại khi lỗi tạm thời (429, 5xx, mạng) */
async function postJson(http: Fetch, url: string, headers: Record<string, string>, body: unknown, cfg: Pick<AiEnvConfig, 'timeoutMs' | 'maxRetries'>): Promise<Record<string, unknown>> {
  let last: AiProviderError | null = null;
  for (let attempt = 0; attempt <= cfg.maxRetries; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, Math.min(8_000, 500 * 2 ** (attempt - 1))));
    let res: Response;
    try {
      res = await http(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(cfg.timeoutMs) });
    } catch (e) {
      last = (e as Error)?.name === 'TimeoutError' ? new AiProviderError('AI_TIMEOUT', 'Nhà cung cấp AI trả lời quá lâu', true) : new AiProviderError('AI_NETWORK', 'Không kết nối được nhà cung cấp AI', true);
      continue;
    }
    if (res.ok) return (await res.json()) as Record<string, unknown>;
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    if (res.status === 401 || res.status === 403) throw new AiProviderError('AI_AUTH', 'Khoá AI không hợp lệ hoặc không có quyền dùng mô hình này', false);
    if (res.status === 429) last = new AiProviderError('AI_RATE_LIMITED', 'Nhà cung cấp AI đang giới hạn số lần gọi', true);
    else if (res.status >= 500) last = new AiProviderError('AI_PROVIDER_ERROR', `Nhà cung cấp AI lỗi ${res.status}`, true);
    else throw new AiProviderError('AI_BAD_REQUEST', `Nhà cung cấp AI không nhận yêu cầu (${res.status}): ${detail}`, false);
  }
  throw last ?? new AiProviderError('AI_PROVIDER_ERROR', 'Lỗi khi gọi AI', true);
}

/** Gemini chỉ nhận một phần JSON schema (kiểu OpenAPI): bỏ additionalProperties và các khoá lạ */
export function toGeminiSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(toGeminiSchema);
  if (!s || typeof s !== 'object') return s;
  const o = s as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of ['type', 'description', 'enum', 'required', 'format', 'nullable']) if (k in o) out[k] = o[k];
  if (o.properties) out.properties = Object.fromEntries(Object.entries(o.properties as Record<string, unknown>).map(([k, v]) => [k, toGeminiSchema(v)]));
  if (o.items) out.items = toGeminiSchema(o.items);
  return out;
}

export class GeminiAdapter implements AiAdapter {
  constructor(
    private readonly cfg: AiEnvConfig,
    private readonly apiKey: string,
    private readonly http: Fetch = fetch,
  ) {}

  async chat(req: AiChatRequest): Promise<AiChatResponse> {
    const contents = req.messages.map((m) => {
      if (m.role === 'assistant') {
        if (m.provider === 'gemini' && Array.isArray(m.raw)) return { role: 'model', parts: m.raw };
        return { role: 'model', parts: [...(m.text ? [{ text: m.text }] : []), ...m.toolCalls.map((t) => ({ functionCall: { name: t.name, args: t.input } }))] };
      }
      return {
        role: 'user',
        parts: m.content.map((p) => (p.type === 'text' ? { text: p.text } : p.type === 'image' ? { inlineData: { mimeType: p.mediaType, data: p.data } } : { functionResponse: { name: p.name, response: { content: p.content, ...(p.isError ? { error: true } : {}) } } })),
      };
    });
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents,
      ...(req.tools?.length ? { tools: [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parameters: toGeminiSchema(t.schema) })) }] } : {}),
      generationConfig: { maxOutputTokens: req.maxTokens, ...(req.json && !req.tools?.length ? { responseMimeType: 'application/json', responseSchema: toGeminiSchema(req.json) } : {}) },
    };
    const base = this.cfg.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta';
    const r = await postJson(this.http, `${base}/models/${encodeURIComponent(req.model)}:generateContent`, { 'x-goog-api-key': this.apiKey }, body, this.cfg);
    const cand = ((r.candidates as Record<string, unknown>[] | undefined) ?? [])[0] ?? {};
    const parts = (((cand.content as Record<string, unknown> | undefined)?.parts as Record<string, unknown>[] | undefined) ?? []);
    const text = parts.flatMap((p) => (typeof p.text === 'string' && !p.thought ? [p.text] : [])).join('');
    const toolCalls = parts.flatMap((p, i) => {
      const fc = p.functionCall as { name?: string; args?: Record<string, unknown> } | undefined;
      return fc?.name ? [{ id: `gm_${i}`, name: fc.name, input: fc.args ?? {} }] : [];
    });
    const fin = String(cand.finishReason ?? '');
    const blocked = !!(r.promptFeedback as { blockReason?: string } | undefined)?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION'].includes(fin);
    const u = (r.usageMetadata ?? {}) as Record<string, number>;
    return {
      text,
      toolCalls,
      stop: blocked ? 'refusal' : toolCalls.length ? 'tool_use' : fin === 'MAX_TOKENS' ? 'max_tokens' : fin === 'STOP' || !fin ? 'end' : 'other',
      model: String(r.modelVersion ?? req.model),
      usage: { input: u.promptTokenCount ?? 0, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), cached: u.cachedContentTokenCount ?? 0 },
      fallback: false,
      raw: parts,
    };
  }
}

export class OpenAiCompatibleAdapter implements AiAdapter {
  constructor(
    private readonly cfg: AiEnvConfig,
    private readonly apiKey: string,
    private readonly http: Fetch = fetch,
  ) {}

  async chat(req: AiChatRequest): Promise<AiChatResponse> {
    const messages: Record<string, unknown>[] = [{ role: 'system', content: req.system }];
    for (const m of req.messages) {
      if (m.role === 'assistant') {
        messages.push({ role: 'assistant', content: m.text || null, ...(m.toolCalls.length ? { tool_calls: m.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: JSON.stringify(t.input) } })) } : {}) });
        continue;
      }
      const results = m.content.filter((p) => p.type === 'tool_result');
      for (const p of results) if (p.type === 'tool_result') messages.push({ role: 'tool', tool_call_id: p.id, content: p.content });
      const rest = m.content.filter((p) => p.type !== 'tool_result');
      if (rest.length) messages.push({ role: 'user', content: rest.map((p) => (p.type === 'text' ? { type: 'text', text: p.text } : p.type === 'image' ? { type: 'image_url', image_url: { url: `data:${p.mediaType};base64,${p.data}` } } : null)).filter(Boolean) });
    }
    const body = {
      model: req.model,
      messages,
      max_tokens: req.maxTokens,
      ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })) } : {}),
      ...(req.json && !req.tools?.length ? { response_format: { type: 'json_object' } } : {}),
    };
    const r = await postJson(this.http, `${this.cfg.baseUrl}/chat/completions`, this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}, body, this.cfg);
    const choice = ((r.choices as Record<string, unknown>[] | undefined) ?? [])[0] ?? {};
    const msg = (choice.message ?? {}) as { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[]; refusal?: string | null };
    const toolCalls = (msg.tool_calls ?? []).map((t) => {
      let input: Record<string, unknown> = {};
      try {
        input = JSON.parse(t.function.arguments || '{}') as Record<string, unknown>;
      } catch {
        input = { __invalid_json: t.function.arguments };
      }
      return { id: t.id, name: t.function.name, input };
    });
    const fin = String(choice.finish_reason ?? '');
    const u = (r.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
    return {
      text: msg.content ?? '',
      toolCalls,
      stop: msg.refusal || fin === 'content_filter' ? 'refusal' : toolCalls.length ? 'tool_use' : fin === 'length' ? 'max_tokens' : 'end',
      model: String(r.model ?? req.model),
      usage: { input: u.prompt_tokens ?? 0, output: u.completion_tokens ?? 0, cached: u.prompt_tokens_details?.cached_tokens ?? 0 },
      fallback: false,
      raw: null,
    };
  }
}

export function makeAdapter(cfg: AiEnvConfig, apiKey: string, http: Fetch = fetch): AiAdapter | null {
  if (cfg.provider === 'anthropic') return new AnthropicAdapter(cfg, apiKey);
  if (cfg.provider === 'gemini') return new GeminiAdapter(cfg, apiKey, http);
  if (cfg.provider === 'openai_compatible') return new OpenAiCompatibleAdapter(cfg, apiKey, http);
  return null;
}
