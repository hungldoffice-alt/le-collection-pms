export interface Config {
  transport: 'stdio' | 'http';
  pmsApiUrl: string;
  username: string;
  password: string;
  httpHost: string;
  httpPort: number;
  httpToken: string | null;
}

/** Đọc cấu hình từ biến môi trường; thiếu biến bắt buộc thì báo rõ tên biến. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, argv: string[] = process.argv): Config {
  const transport = argv.includes('--http') || env.MCP_TRANSPORT === 'http' ? 'http' : 'stdio';
  const need = (k: string) => {
    const v = env[k]?.trim();
    if (!v) throw new Error(`Thiếu biến môi trường ${k}`);
    return v;
  };
  const cfg: Config = {
    transport,
    pmsApiUrl: env.PMS_API_URL?.trim() || 'http://127.0.0.1:4000/api',
    username: need('PMS_USERNAME'),
    password: need('PMS_PASSWORD'),
    httpHost: env.MCP_HTTP_HOST?.trim() || '127.0.0.1',
    httpPort: Number(env.MCP_HTTP_PORT ?? 4100),
    httpToken: env.MCP_HTTP_TOKEN?.trim() || null,
  };
  if (transport === 'http' && (!cfg.httpToken || cfg.httpToken.length < 24)) {
    throw new Error('Chế độ HTTP cần MCP_HTTP_TOKEN dài tối thiểu 24 ký tự (ví dụ: openssl rand -hex 24)');
  }
  return cfg;
}
