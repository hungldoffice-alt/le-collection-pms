#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config';
import { startHttp } from './http';
import { PmsClient } from './pms-client';
import { buildServer } from './tools';

const VERSION = '0.1.0';

/** MCP server chỉ đọc của Le Collection PMS. stdio (mặc định, OpenClaw tự khởi chạy) hoặc --http. Log ra stderr. */
async function main() {
  // Mật khẩu PMS để trong file .env cạnh MCP server (hoặc MCP_ENV_FILE), không ghi vào cấu hình OpenClaw
  const envFile = process.env.MCP_ENV_FILE ?? join(process.cwd(), '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const cfg = loadConfig();
  const pms = new PmsClient({ baseUrl: cfg.pmsApiUrl, username: cfg.username, password: cfg.password });
  if (cfg.transport === 'http') {
    await startHttp(pms, { host: cfg.httpHost, port: cfg.httpPort, token: cfg.httpToken!, version: VERSION });
    console.error(`[mcp] Le Collection PMS MCP (chỉ đọc) nghe tại http://${cfg.httpHost}:${cfg.httpPort}/mcp → ${cfg.pmsApiUrl}`);
    return;
  }
  await buildServer(pms, VERSION).connect(new StdioServerTransport());
  console.error(`[mcp] Le Collection PMS MCP (chỉ đọc) qua stdio → ${cfg.pmsApiUrl}`);
}

main().catch((e) => {
  console.error('[mcp]', e instanceof Error ? e.message : e);
  process.exit(1);
});
