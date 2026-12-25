'use client';
import { createContext, useCallback, useContext } from 'react';
import type { MenuAccess } from '@/lib/modules';
import { hasPermAt } from '@/lib/perm';

const AccessCtx = createContext<MenuAccess | null>(null);

/** Quyền của tài khoản đang đăng nhập, cho các nút thao tác trong trang (layout cấp sẵn, không gọi API lại). */
export function AccessProvider({ value, children }: { value: MenuAccess | null; children: React.ReactNode }) {
  return <AccessCtx.Provider value={value}>{children}</AccessCtx.Provider>;
}

/**
 * const can = useCan(); can('POS.VOID') — có quyền tại cơ sở đang chọn (hoặc cơ sở truyền vào).
 * Chỉ để ẩn nút không dùng được; máy chủ vẫn kiểm lại mọi thao tác. Chưa có thông tin quyền thì coi như có, để không chặn nhầm.
 */
export function useCan() {
  const me = useContext(AccessCtx);
  return useCallback((code: string, pid?: string | null) => (me ? hasPermAt(me, code, pid ?? me.pid ?? null) : true), [me]);
}

/** Ghi chú thay cho nút bị ẩn khi người dùng cần biết thao tác đó có tồn tại */
export function NeedApproval({ children = 'Cần quản lý thực hiện' }: { children?: React.ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

/**
 * Mã kỹ thuật (tên biến cấu hình máy chủ như SMTP_URL) chỉ hiện cho quản trị hệ thống (rà giao diện 26/12, C9):
 * người khác chỉ đọc việc cần làm, không cần biết tên biến. Chưa có thông tin quyền thì ẩn.
 */
export function AdminCode({ children }: { children: React.ReactNode }) {
  const me = useContext(AccessCtx);
  if (!me?.roles.some((r) => r.role === 'ADMIN')) return null;
  return <span className="text-muted-foreground"> (mã cấu hình: <span className="font-mono text-xs">{children}</span>)</span>;
}
