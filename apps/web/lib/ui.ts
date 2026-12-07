import { buttonVariants } from '@/components/ui/button';

/**
 * Lớp dùng chung cho các màn hình viết bằng thẻ HTML thuần (chưa chuyển hẳn sang component).
 * Mobile-first: trên điện thoại ô nhập cao 44px, chữ 16px (iOS không tự phóng to); từ sm trở lên gọn lại như desktop.
 */
const field = 'w-full rounded-md border border-input bg-card px-3 text-base sm:text-sm h-11 sm:h-9 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-offset-0 disabled:opacity-50';
const touch = 'h-11 sm:h-9 px-4 sm:px-3';
export const ui = {
  input: field,
  primary: buttonVariants({ variant: 'default', className: touch }),
  ghost: buttonVariants({ variant: 'outline', className: touch }),
  danger: buttonVariants({ variant: 'destructive', className: touch }),
  small: buttonVariants({ variant: 'outline', size: 'sm', className: 'h-10 sm:h-8' }),
};
