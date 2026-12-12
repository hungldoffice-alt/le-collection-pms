import { createHash } from 'node:crypto';
import { ForbiddenException, HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@lc/db';
import type { Request } from 'express';
import type { AuthUser } from '../auth/auth.types';
import type { PrismaService } from '../prisma/prisma.service';

/** Đọc hàng loạt / xuất dữ liệu: tải file csv, xlsx, xuất khai báo lưu trú, xuất dữ liệu cá nhân, danh sách khách */
export const BULK_READ = /(\.csv|\.xlsx|\/xlsx|\/csv|\/export)(\?|$)|\/residence\b|\/privacy\/|\/api\/guests(\?|$)|\/api\/guests\/duplicates|\/contingency\b/;
export const AI_APPROVAL_TTL_MS = 24 * 3600_000;

export const isAiAgent = (req: Request) => String(req.headers['x-actor-type'] ?? '').toUpperCase() === 'AI_AGENT';

export function aiActionKind(req: Request): 'WRITE' | 'BULK_READ' | null {
  if (req.method !== 'GET' && req.method !== 'HEAD') return 'WRITE';
  return BULK_READ.test(req.originalUrl) ? 'BULK_READ' : null;
}

function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])]));
  return v;
}
export const bodyHash = (body: unknown) => createHash('sha256').update(JSON.stringify(stable(body ?? {}))).digest('hex');

/**
 * Phase 27: trợ lý AI (X-Actor-Type: AI_AGENT) không tự thực hiện được thao tác ghi (tiền, giá, huỷ, sửa...) hay đọc hàng loạt.
 * Lần gửi đầu: lưu yêu cầu, trả 202 kèm mã chờ duyệt. Nhân viên duyệt trên web (/ai-approvals).
 * Trợ lý gửi lại đúng yêu cầu đó kèm X-AI-Approval: <mã> thì mới chạy, mỗi mã dùng một lần, hết hạn sau 24 giờ.
 * Chạy sau khi đã kiểm vai trò và quyền, nên duyệt không cấp thêm quyền cho tài khoản AI.
 */
export async function aiGate(prisma: PrismaService, req: Request, user: AuthUser, propertyId: string | null) {
  const kind = aiActionKind(req);
  if (!kind) return;
  const hash = bodyHash(req.body);
  const token = String(req.headers['x-ai-approval'] ?? '').trim();
  if (token) {
    if (!/^[0-9a-f-]{36}$/i.test(token)) throw new ForbiddenException('Mã duyệt không hợp lệ');
    const used = await prisma.aiActionRequest.updateMany({
      where: { id: token, status: 'APPROVED', actor: user.username, method: req.method, path: req.originalUrl, bodyHash: hash, expiresAt: { gt: new Date() } },
      data: { status: 'USED', usedAt: new Date() },
    });
    if (used.count === 1) {
      await prisma.auditLog.create({ data: { actor: user.username, propertyId, action: 'ai.approval_used', entity: 'ai_action_request', entityId: token, actorType: 'AI_AGENT' } });
      return;
    }
    throw new ForbiddenException('Mã duyệt không dùng được: chưa duyệt, bị từ chối, đã dùng, hết hạn hoặc không khớp yêu cầu');
  }
  const body = req.body && typeof req.body === 'object' && Object.keys(req.body).length ? (JSON.parse(JSON.stringify(req.body)) as Prisma.InputJsonValue) : undefined;
  const r = await prisma.aiActionRequest.create({
    data: { actor: user.username, propertyId, method: req.method, path: req.originalUrl.slice(0, 1000), body, bodyHash: hash, kind, expiresAt: new Date(Date.now() + AI_APPROVAL_TTL_MS) },
  });
  await prisma.auditLog.create({ data: { actor: user.username, propertyId, action: 'ai.approval_requested', entity: 'ai_action_request', entityId: r.id, after: { method: req.method, path: r.path, kind }, actorType: 'AI_AGENT' } });
  throw new HttpException(
    { statusCode: 202, status: 'PENDING_APPROVAL', approvalId: r.id, message: 'Thao tác của trợ lý AI cần nhân viên duyệt trên PMS (mục Duyệt thao tác AI). Sau khi được duyệt, gửi lại đúng yêu cầu kèm header X-AI-Approval.' },
    HttpStatus.ACCEPTED,
  );
}
