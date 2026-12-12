/**
 * Client REST chỉ đọc tới Le Collection PMS.
 * - Chỉ có phương thức GET: MCP server không thể tạo, sửa hay xoá dữ liệu dù mô hình AI yêu cầu.
 * - Đăng nhập bằng tài khoản riêng (nên là vai trò VIEWER), giữ token trong bộ nhớ, hết hạn thì tự đăng nhập lại một lần.
 */
export class PmsError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface PmsClientOptions {
  /** Ví dụ http://127.0.0.1:4000/api */
  baseUrl: string;
  username: string;
  password: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export type Query = Record<string, string | number | undefined | null>;

export class PmsClient {
  private token: string | null = null;
  private loggingIn: Promise<string> | null = null;
  private readonly base: string;
  private readonly http: typeof fetch;

  constructor(private readonly opts: PmsClientOptions) {
    this.base = opts.baseUrl.replace(/\/+$/, '');
    this.http = opts.fetch ?? fetch;
  }

  async get<T = unknown>(path: string, query?: Query): Promise<T> {
    if (!path.startsWith('/')) throw new Error('Đường dẫn phải bắt đầu bằng /');
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    let res = await this.send(url, await this.ensureToken());
    if (res.status === 401) {
      this.token = null;
      res = await this.send(url, await this.ensureToken());
    }
    return this.parse<T>(res);
  }

  private async send(url: URL, token: string | null, init: RequestInit = {}) {
    // X-Actor-Type: PMS ghi nhật ký riêng cho truy vấn của trợ lý AI, tách khỏi thao tác của nhân viên
    const headers: Record<string, string> = { accept: 'application/json', 'x-actor-type': 'AI_AGENT', ...(init.headers as Record<string, string>) };
    if (token) headers.authorization = `Bearer ${token}`;
    try {
      return await this.http(url, { method: 'GET', ...init, headers, signal: AbortSignal.timeout(this.opts.timeoutMs ?? 15_000) });
    } catch (e) {
      const why = e instanceof Error && e.name === 'TimeoutError' ? 'quá thời gian chờ' : e instanceof Error ? e.message : String(e);
      throw new PmsError(0, `Không kết nối được PMS (${this.base}): ${why}`);
    }
  }

  private async parse<T>(res: Response): Promise<T> {
    const text = await res.text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* giữ nguyên chuỗi */
    }
    if (!res.ok) {
      const m = (body as { message?: unknown } | null)?.message;
      const msg = Array.isArray(m) ? m.join('; ') : typeof m === 'string' ? m : `HTTP ${res.status}`;
      throw new PmsError(res.status, msg);
    }
    return body as T;
  }

  private ensureToken(): Promise<string> {
    if (this.token) return Promise.resolve(this.token);
    this.loggingIn ??= this.login().finally(() => (this.loggingIn = null));
    return this.loggingIn;
  }

  private async login(): Promise<string> {
    // Đăng nhập là POST duy nhất, chỉ tới /auth/login
    const res = await this.send(new URL(this.base + '/auth/login'), null, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: this.opts.username, password: this.opts.password }),
    });
    if (res.status === 401 || res.status === 400) throw new PmsError(401, 'Sai tài khoản hoặc mật khẩu PMS của MCP server (PMS_USERNAME / PMS_PASSWORD)');
    const body = await this.parse<{ accessToken?: string }>(res);
    if (!body?.accessToken) throw new PmsError(500, 'PMS không trả accessToken khi đăng nhập');
    this.token = body.accessToken;
    return this.token;
  }
}
