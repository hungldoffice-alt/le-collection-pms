'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useConfirm } from './confirm';

/**
 * Phase 36: chặn mất dữ liệu đang nhập. Form gọi useUnsavedChanges(dirty, 'Đặt phòng mới') khi có thay đổi chưa lưu.
 * - Đóng tab, tải lại trang: trình duyệt hỏi lại (beforeunload).
 * - Bấm liên kết sang màn hình khác trong PMS: hỏi "Bỏ thay đổi?" (quy định sys.discard_changes) rồi mới chuyển.
 * - Đóng hộp thoại có form: dùng useDiscardGuard() trong onOpenChange (Esc, bấm ra ngoài, nút X đều đi qua đây).
 */
const dirtyForms = new Map<string, string>();

export function useUnsavedChanges(dirty: boolean, what: string) {
  const id = React.useId();
  React.useEffect(() => {
    if (dirty) dirtyForms.set(id, what);
    else dirtyForms.delete(id);
    return () => {
      dirtyForms.delete(id);
    };
  }, [id, dirty, what]);
}

/** Hỏi trước khi bỏ form đang nhập dở; trả true nếu được bỏ */
export function useDiscardGuard() {
  const ask = useConfirm();
  return React.useCallback(async (dirty: boolean, what: string) => {
    if (!dirty) return true;
    return !!(await ask({ action: 'sys.discard_changes', subject: what, details: ['Thông tin vừa nhập chưa lưu sẽ mất.'], confirmLabel: 'Bỏ thay đổi', danger: true }));
  }, [ask]);
}

/** Gắn một lần trong layout (bên trong ConfirmProvider) */
export function UnsavedGuard() {
  const router = useRouter();
  const ask = useConfirm();
  React.useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyForms.size) return;
      e.preventDefault();
      e.returnValue = '';
    };
    // Chạy ở pha capture của window: trước bộ đếm tiến trình chuyển trang và trước Next Link
    const onClick = (e: MouseEvent) => {
      if (!dirtyForms.size || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const what = [...new Set(dirtyForms.values())].join(', ');
      void ask({ action: 'sys.discard_changes', subject: what, details: ['Có thông tin chưa lưu. Rời màn hình này thì thông tin đó sẽ mất.'], confirmLabel: 'Rời màn hình', danger: true }).then((ok) => {
        if (!ok) return;
        dirtyForms.clear();
        router.push(url.pathname + url.search + url.hash);
      });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('click', onClick, true);
    };
  }, [ask, router]);
  return null;
}
