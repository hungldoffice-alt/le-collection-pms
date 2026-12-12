'use client';
import { fmtDateTime } from '@lc/shared';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { Badge } from '@/components/ui/badge';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

export type SessionRow = {
  id: string;
  deviceId: string | null;
  userAgent: string | null;
  lastIp: string | null;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED';
  current: boolean;
};

type Res = { error?: string };

/** Tên thiết bị dễ đọc từ user-agent (không cần thư viện): hệ điều hành + trình duyệt */
export function deviceLabel(ua: string | null) {
  if (!ua) return 'Không rõ thiết bị';
  const os = /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Khác';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /node|undici|curl/i.test(ua) ? 'Ứng dụng / máy gọi máy' : 'Trình duyệt khác';
  return `${os} · ${br}`;
}

const STATUS = { ACTIVE: { label: 'Đang đăng nhập', v: 'success' }, EXPIRED: { label: 'Hết hạn', v: 'secondary' }, REVOKED: { label: 'Đã thu hồi', v: 'destructive' } } as const;

/** Phase 70: danh sách phiên đăng nhập theo thiết bị, thu hồi từng máy (có lý do) */
export function SessionList({ rows, owner, revoke, revokeOthers }: { rows: SessionRow[]; owner: string; revoke: (sid: string, reason: string) => Promise<Res>; revokeOthers?: () => Promise<Res> }) {
  const ask = useConfirm();
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  const active = rows.filter((r) => r.status === 'ACTIVE');
  return (
    <div className="space-y-2">
      {revokeOthers && active.filter((r) => !r.current).length > 0 && (
        <button className={ui.ghost} disabled={busy} onClick={() => start(async () => { const r = await revokeOthers(); setErr(r.error ?? ''); })}>Đăng xuất mọi thiết bị khác ({active.filter((r) => !r.current).length})</button>
      )}
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có phiên đăng nhập nào trong 30 ngày.</p> : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {rows.map((s) => (
            <li key={s.id} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  {deviceLabel(s.userAgent)}
                  {s.current && <Badge variant="outline">Máy này</Badge>}
                  <Badge variant={STATUS[s.status].v}>{STATUS[s.status].label}</Badge>
                </div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  Đăng nhập {fmtDateTime(s.createdAt)} · Hoạt động {fmtDateTime(s.lastActiveAt)}{s.lastIp ? ` · IP ${s.lastIp}` : ''}{s.deviceId ? ` · Mã máy ${s.deviceId}` : ''}
                </div>
                {s.revokedAt && <div className="text-xs text-muted-foreground">Thu hồi {fmtDateTime(s.revokedAt)} bởi {s.revokedBy}{s.revokeReason ? `: ${s.revokeReason}` : ''}</div>}
              </div>
              {s.status === 'ACTIVE' && !s.current && (
                <button className={cn(ui.small, 'text-destructive')} disabled={busy} onClick={async () => {
                  const ok = await ask({ action: 'sys.session_revoke', subject: `${owner}: ${deviceLabel(s.userAgent)}`, details: ['Máy này phải đăng nhập lại', 'Các máy khác của tài khoản không bị ảnh hưởng'] });
                  if (ok?.reason) start(async () => { const r = await revoke(s.id, ok.reason!); setErr(r.error ?? ''); });
                }}>Thu hồi</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </div>
  );
}
