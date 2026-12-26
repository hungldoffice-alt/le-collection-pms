import { buttonVariants } from '@/components/ui/button';

/**
 * Lớp dùng chung cho các màn hình viết bằng thẻ HTML thuần (chưa chuyển hẳn sang component).
 * Mobile-first theo token: điện thoại, máy tính bảng ô nhập cao 48px (--input-height), nút tối thiểu 44px (--touch-target-min), chữ 16px; máy tính ô nhập 44px chữ 15px (chuẩn Tropical Boutique Luxury: không nhỏ hơn 44px, 15px).
 */
const field = 'w-full rounded-md border border-input bg-secondary px-3 transition-[border-color,background-color,box-shadow] text-base lg:text-[15px] h-input lg:h-11 placeholder:text-muted-foreground focus-visible:bg-card focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-offset-0 disabled:opacity-50';
const touch = 'h-touch px-4';
/** Chip lọc: một hàng chip chọn một, chip đang chọn nền nhạt viền màu chính (aria-pressed hoặc aria-current) */
const chip = 'inline-flex h-touch shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-input bg-card px-4 text-sm transition-colors hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:font-semibold aria-pressed:text-primary aria-[current=page]:border-primary aria-[current=page]:bg-primary/10 aria-[current=page]:font-semibold aria-[current=page]:text-primary';
/** Nút trong ô chọn một (segment): nút đang chọn nổi nền trắng */
const segItem = 'min-h-11 min-w-0 flex-1 rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50 aria-checked:bg-card aria-checked:font-semibold aria-checked:text-primary aria-checked:shadow-sm aria-checked:ring-1 aria-checked:ring-border';
export const ui = {
  input: field,
  chip,
  /** Ô chọn một: <div role="radiogroup" className={ui.seg}> gồm các <button role="radio" className={ui.segItem}> */
  seg: 'flex gap-1 rounded-xl bg-secondary p-1',
  segItem,
  /** Hàng chip: điện thoại vuốt ngang, sát mép màn hình */
  chipRow: '-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0',
  /** Link đứng riêng (xem thêm, bỏ lọc, sang trang liên quan): vùng chạm cao 44px, có lề ngang; sát mép thì thêm -ml-2 hoặc -mr-2 */
  link: 'inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium text-primary underline underline-offset-4 hover:bg-muted disabled:opacity-50',
  /**
   * Link nằm trong một dòng (mã chứng từ ở dòng danh sách, số điện thoại ở dòng thông tin, tệp đính kèm): trên màn hình cảm ứng vùng chạm cao 44px,
   * máy tính có chuột 24px để giữ độ gọn (lớp lc-row-link trong globals.css). Dòng có đệm dọc thì thêm lề âm bằng đệm (vd -my-1.5) để dòng không cao thêm.
   * Link giữa câu văn và trong ô bảng thì để nguyên.
   */
  rowLink: 'lc-row-link underline underline-offset-4',
  /** Dòng báo đang trống trong một khối (rà giao diện 26/12, C7): cùng nét đứt với <EmptyState>, gọn hơn; trang trống hẳn thì dùng <EmptyState> */
  empty: 'rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground',
  primary: buttonVariants({ variant: 'default', className: touch }),
  ghost: buttonVariants({ variant: 'outline', className: touch }),
  danger: buttonVariants({ variant: 'destructive', className: touch }),
  small: buttonVariants({ variant: 'outline', size: 'sm', className: 'h-touch' }),
};
