import { buttonVariants } from '@/components/ui/button';

/**
 * Lớp dùng chung cho các màn hình viết bằng thẻ HTML thuần (chưa chuyển hẳn sang component).
 * Mobile-first theo token: điện thoại, máy tính bảng ô nhập cao 48px (--input-height), nút tối thiểu 44px (--touch-target-min), chữ 16px; từ lg (máy tính) gọn lại cho màn hình vận hành dày thông tin.
 */
const field = 'w-full rounded-md border border-input bg-card px-3 text-base lg:text-sm h-input lg:h-9 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-offset-0 disabled:opacity-50';
const touch = 'h-touch lg:h-9 px-4 lg:px-3';
export const ui = {
  input: field,
  primary: buttonVariants({ variant: 'default', className: touch }),
  ghost: buttonVariants({ variant: 'outline', className: touch }),
  danger: buttonVariants({ variant: 'destructive', className: touch }),
  small: buttonVariants({ variant: 'outline', size: 'sm', className: 'h-touch lg:h-8' }),
};
