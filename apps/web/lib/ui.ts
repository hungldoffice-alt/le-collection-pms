import { buttonVariants } from '@/components/ui/button';

/**
 * Lớp dùng chung cho các màn hình viết bằng thẻ HTML thuần (chưa chuyển hẳn sang component).
 * Mobile-first theo token: điện thoại, máy tính bảng ô nhập cao 48px (--input-height), nút tối thiểu 44px (--touch-target-min), chữ 16px; máy tính ô nhập 44px chữ 15px (chuẩn Tropical Boutique Luxury: không nhỏ hơn 44px, 15px).
 */
const field = 'w-full rounded-md border border-input bg-secondary px-3 transition-[border-color,background-color,box-shadow] text-base lg:text-[15px] h-input lg:h-11 placeholder:text-muted-foreground focus-visible:bg-card focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-offset-0 disabled:opacity-50';
const touch = 'h-touch px-4';
export const ui = {
  input: field,
  primary: buttonVariants({ variant: 'default', className: touch }),
  ghost: buttonVariants({ variant: 'outline', className: touch }),
  danger: buttonVariants({ variant: 'destructive', className: touch }),
  small: buttonVariants({ variant: 'outline', size: 'sm', className: 'h-touch' }),
};
