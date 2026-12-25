'use client';
import { GuardButton } from '@/components/pms/guard-button';
import * as React from 'react';
import { AlertTriangle } from 'lucide-react';
import { CONFIRM_RULES, reasonMin, type ConfirmAction } from '@lc/shared';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

export interface ConfirmOptions {
  /** Mã thao tác trong quy định chung (packages/shared/src/confirm.ts): quyết định mức hỏi lại */
  action: ConfirmAction;
  /** Đối tượng: "Phòng 203 · Nguyễn Văn A", "Bill B-0012"… */
  subject?: string;
  /** Các dòng tóm tắt: số tiền, phí sẽ thu, hệ quả */
  details?: React.ReactNode[];
  /** Có hoàn tác được không (mặc định: mức 1 được, mức 2, 3 không) */
  reversible?: boolean;
  /** Mức 3: chuỗi người dùng phải gõ lại (ngày kinh doanh, số tiền, tên khách) */
  typeToConfirm?: string;
  /** Tên nút xác nhận, mặc định là tên thao tác */
  confirmLabel?: string;
  /** Nút đỏ (huỷ, xoá, khoá); mặc định đỏ cho mức 2, 3 */
  danger?: boolean;
}
/** null = người dùng bỏ qua; reason có giá trị ở mức 2, 3 */
export type ConfirmResult = { reason?: string } | null;

/** Đối tượng vừa xác nhận ("Phiếu GV-0012"): thông báo sau thao tác nhắc lại để biết đã làm với cái gì */
let confirmed: { subject: string; at: number } | null = null;
export function takeConfirmedSubject(withinMs = 2000): string | undefined {
  const c = confirmed;
  confirmed = null;
  return c && Date.now() - c.at < withinMs ? c.subject : undefined;
}

const Ctx = React.createContext<((o: ConfirmOptions) => Promise<ConfirmResult>) | null>(null);

/** Hỏi lại trước thao tác quan trọng: const ask = useConfirm(); const ok = await ask({ action: 'fo.checkout', subject }); if (!ok) return; */
export function useConfirm() {
  const fn = React.useContext(Ctx);
  if (!fn) throw new Error('useConfirm cần ConfirmProvider');
  return fn;
}

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [opts, setOpts] = React.useState<ConfirmOptions | null>(null);
  const [reason, setReason] = React.useState('');
  const [typed, setTyped] = React.useState('');
  const resolver = React.useRef<((r: ConfirmResult) => void) | null>(null);

  const ask = React.useCallback((o: ConfirmOptions) => {
    const promise = new Promise<ConfirmResult>((res) => { resolver.current = res; });
    // Mở hộp bằng cập nhật thường, không theo transition của nơi gọi: gọi ask() bên trong startTransition
    // (vd nút Nhận phòng ở Quầy lễ tân) thì React giữ cập nhật transition, hộp không hiện và nút treo ở trạng thái chờ.
    queueMicrotask(() => {
      setReason('');
      setTyped('');
      setOpts(o);
    });
    return promise;
  }, []);
  const close = (r: ConfirmResult) => {
    confirmed = r && opts?.subject ? { subject: opts.subject, at: Date.now() } : null;
    resolver.current?.(r);
    resolver.current = null;
    setOpts(null);
  };

  const rule = opts ? CONFIRM_RULES[opts.action] : null;
  const level = rule?.level ?? 1;
  const needReason = level >= 2;
  const reversible = opts?.reversible ?? level === 1;
  const danger = opts?.danger ?? level >= 2;
  const typeOk = level < 3 || !opts?.typeToConfirm || typed.trim() === opts.typeToConfirm.trim();
  const minReason = opts ? reasonMin(opts.action) : 3;

  return (
    <Ctx.Provider value={ask}>
      {children}
      <Dialog open={!!opts} onOpenChange={(o) => { if (!o) close(null); }}>
        {opts && rule && (
          <DialogContent onOpenAutoFocus={(e) => { if (level >= 2) return; e.preventDefault(); }}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {level >= 2 && <AlertTriangle className={cn('size-5 shrink-0', danger ? 'text-destructive' : 'text-warning')} aria-hidden />}
                {rule.label}?
              </DialogTitle>
              {opts.subject && <DialogDescription className="text-base text-foreground">{opts.subject}</DialogDescription>}
            </DialogHeader>
            {opts.details && opts.details.length > 0 && (
              <ul className="space-y-1 rounded-lg bg-muted p-3 text-sm">{opts.details.map((d, i) => <li key={i}>{d}</li>)}</ul>
            )}
            <p className={cn('text-sm', reversible ? 'text-muted-foreground' : 'font-medium text-destructive')}>
              {reversible ? 'Có thể hoàn tác sau nếu cần.' : 'Thao tác này không hoàn tác được và được ghi vào nhật ký hệ thống.'}
            </p>
            {needReason && (
              <label className="space-y-1 text-sm">
                Lý do <span className="text-destructive">*</span>
                <textarea className={cn(ui.input, 'h-auto min-h-20 py-2')} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Ghi rõ lý do để kiểm soát đối chiếu" />
              </label>
            )}
            {level >= 3 && opts.typeToConfirm && (
              <label className="space-y-1 text-sm">
                Gõ <span className="rounded bg-muted px-1.5 py-0.5 font-mono">{opts.typeToConfirm}</span> để xác nhận
                <input className={ui.input} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
              </label>
            )}
            <DialogFooter>
              <button type="button" className={ui.ghost} onClick={() => close(null)} autoFocus={level === 1}>Quay lại</button>
              <GuardButton
                type="button"
                className={danger ? ui.danger : ui.primary}
                missing={[needReason && reason.trim().length < minReason && `lý do (ít nhất ${minReason} ký tự)`, !typeOk && 'gõ đúng chữ xác nhận']}
                onKeyDown={(e) => { if (e.key === 'Enter' && level >= 2) e.preventDefault(); }}
                onClick={() => close(needReason ? { reason: reason.trim() } : {})}
              >
                {opts.confirmLabel ?? rule.label}
              </GuardButton>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </Ctx.Provider>
  );
}
