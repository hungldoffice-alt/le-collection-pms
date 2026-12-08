import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { PmsClient } from './pms-client';
import { buildServer } from './tools';

/**
 * Streamable HTTP không giữ phiên: mỗi POST /mcp dựng một MCP server mới dùng chung client PMS (chung token).
 * Bắt buộc header Authorization: Bearer <MCP_HTTP_TOKEN>. Mặc định chỉ nghe 127.0.0.1.
 */
export function startHttp(pms: PmsClient, opts: { host: string; port: number; token: string; version?: string }): Promise<Server> {
  const expected = Buffer.from(opts.token);
  const authorized = (req: IncomingMessage) => {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '');
    if (!m) return false;
    const got = Buffer.from(m[1].trim());
    return got.length === expected.length && timingSafeEqual(got, expected);
  };
  const send = (res: ServerResponse, status: number, body: object) => {
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  };

  const server = createServer(async (req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/health') return send(res, 200, { ok: true });
    if (path !== '/mcp') return send(res, 404, { error: 'Không có đường dẫn này; dùng /mcp' });
    if (!authorized(req)) return send(res, 401, { jsonrpc: '2.0', error: { code: -32001, message: 'Sai hoặc thiếu MCP_HTTP_TOKEN' }, id: null });
    if (req.method !== 'POST') return send(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Máy chủ không giữ phiên: chỉ nhận POST' }, id: null });
    const mcp = buildServer(pms, opts.version);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void mcp.close();
    });
    try {
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    } catch (e) {
      console.error('[mcp] lỗi xử lý yêu cầu', e);
      if (!res.headersSent) send(res, 500, { jsonrpc: '2.0', error: { code: -32603, message: 'Lỗi máy chủ MCP' }, id: null });
    }
  });
  return new Promise((resolve) => server.listen(opts.port, opts.host, () => resolve(server)));
}
