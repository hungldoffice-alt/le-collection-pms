import { cn } from '@/lib/utils';
import { PageDescription } from './page-description';
import { PageHelpButton } from './page-help';

/**
 * Đầu trang: tiêu đề, mô tả ngắn, các nút của trang bên phải.
 * `actions` hiện ở mọi cỡ màn hình; trên điện thoại xuống dòng dưới tiêu đề, để không trang nào mất nút khi màn hình hẹp.
 * Trang đặt hành động chính cho điện thoại ở chỗ riêng (<ActionBar> ở đáy màn hình, tầm ngón cái; `mobileAction`; link trong trang)
 * thì đặt `actionsFrom="sm"` để các nút đó không hiện hai lần. Có `mobileAction` thì `actions` tự ẩn trên điện thoại.
 */
export function PageHeader({ title, description, actions, actionsFrom, meta, className, mobileAction, add }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; /** "sm": `actions` chỉ hiện từ 640px, vì trang đã có chỗ khác cho các nút này trên điện thoại */ actionsFrom?: 'sm'; meta?: React.ReactNode; className?: string; /** Một nút gọn cạnh tiêu đề, chỉ hiện trên điện thoại; khi có thì `actions` ẩn trên điện thoại */ mobileAction?: React.ReactNode; /** Nút thêm mới của trang (thường là <AddSheet>), đứng sau `actions`: hiện ở mọi cỡ màn hình */ add?: React.ReactNode }) {
  const wideOnly = actionsFrom === 'sm' || !!mobileAction;
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-3', className)}>
      <div className={cn('min-w-0 space-y-1', mobileAction && 'flex-1 sm:flex-none')}>
        {meta && <div className="text-xs text-muted-foreground">{meta}</div>}
        <div className="flex items-center gap-1">
          <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">{title}</h1>
          <PageHelpButton />
        </div>
        {description && <PageDescription>{description}</PageDescription>}
      </div>
      {(actions || add) && (
        <div className={cn('flex-wrap items-center gap-2', add || (actions && !wideOnly) ? 'flex' : 'hidden sm:flex')}>
          {actions && <div className={cn('flex-wrap items-center gap-2', wideOnly ? 'hidden sm:flex' : 'flex')}>{actions}</div>}
          {add}
        </div>
      )}
      {mobileAction && <div className="shrink-0 self-start sm:hidden">{mobileAction}</div>}
    </div>
  );
}

/**
 * Thanh hành động vùng ngón cái: trên điện thoại cố định ở đáy (trên thanh điều hướng), nút chính bên phải, kéo giãn đều;
 * từ sm trở lên trở về dòng nút bình thường trong trang.
 */
export function ActionBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('fixed inset-x-0 bottom-[calc(var(--lc-bottom-nav)+env(safe-area-inset-bottom))] z-30 flex gap-2 border-t bg-card/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-card/80 [&>*]:flex-1', 'sm:static sm:z-auto sm:justify-end sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none sm:[&>*]:flex-none', className)}>
      {children}
    </div>
  );
}

/** Ô số bằng 0 ("0", "0 ₫", "0%", "–"): cả dải ô đều bằng 0 thì ẩn trên điện thoại để dữ liệu lên trước (globals.css .lc-stat). */
const isZero = (v: React.ReactNode) => (typeof v === 'string' || typeof v === 'number') && /^[\s0.,₫đ%–-]*$/.test(String(v));

/** Chỉ số tổng quan: số lớn, nhãn nhỏ, chênh lệch so với kỳ trước (nếu có). */
/** Trên điện thoại, hàng chỉ gồm các ô số tự thành một dải cuộn ngang (globals.css .lc-stat). */
export function Stat({ label, value, sub, tone, className }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'up' | 'down'; className?: string }) {
  return (
    <div className={cn('lc-stat rounded-xl border bg-card p-4', className)} data-zero={isZero(value) || undefined}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 break-words text-xl font-semibold tabular-nums tracking-tight sm:text-2xl">{value}</div>
      {sub && <div className={cn('mt-0.5 text-xs', tone === 'up' ? 'text-success' : tone === 'down' ? 'text-destructive' : 'text-muted-foreground')}>{sub}</div>}
    </div>
  );
}

/** Màn hình trống: nói điều gì đang trống và việc nên làm tiếp. */
/** `heading`: trang chỉ có trạng thái này (thiếu tham số, không có quyền, không có dữ liệu) thì tiêu đề là H1 của trang. */
export function EmptyState({ title, description, action, className, heading }: { title: string; description?: string; action?: React.ReactNode; className?: string; heading?: boolean }) {
  const T = heading ? 'h1' : 'p';
  return (
    <div className={cn('flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center', className)}>
      <T className={heading ? 'text-lg font-semibold' : 'font-medium'}>{title}</T>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Số tiền VND: căn phải, chữ số đều; âm hiển thị trong ngoặc theo thông lệ kế toán khi `accounting`. */
export function Money({ value, accounting, className }: { value: string | bigint | number; accounting?: boolean; className?: string }) {
  const s = String(value);
  const neg = s.startsWith('-');
  const n = (neg ? s.slice(1) : s).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return <span className={cn('tabular-nums', neg && 'text-destructive', className)}>{neg ? (accounting ? `(${n})` : `-${n}`) : n}</span>;
}
