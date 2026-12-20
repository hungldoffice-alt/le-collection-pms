import * as React from 'react';
import { cn } from '@/lib/utils';
import { DateInput } from '@/components/pms/date-input';
import { TimeInput } from '@/components/pms/time-input';

const field = 'flex h-input lg:h-11 w-full rounded-md border border-input bg-secondary px-3 py-1 text-base lg:text-[15px] focus-visible:bg-card transition-[color,background-color,border-color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, type, ...props }, ref) =>
  // Ô ngày luôn dd/mm/yyyy, không theo ngôn ngữ trình duyệt
  type === 'date' ? (
    <DateInput ref={ref} className={cn(field, className)} {...(props as React.ComponentProps<typeof DateInput>)} />
  ) : type === 'time' ? (
    // Ô giờ luôn 24 giờ HH:mm (rà UX 21/12)
    <TimeInput ref={ref} className={cn(field, className)} {...(props as React.ComponentProps<typeof TimeInput>)} />
  ) : (
    <input type={type} ref={ref} className={cn(field, type === 'number' && 'text-right tabular-nums', className)} {...props} />
  ),
);
Input.displayName = 'Input';

/** Ô nhập tiền VND: chỉ nhận chữ số, căn phải, hiển thị hậu tố ₫. Giá trị gửi API là chuỗi số nguyên. */
export const MoneyInput = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { value: string; onValueChange: (v: string) => void }>(
  ({ className, value, onValueChange, ...props }, ref) => (
    <div className="relative">
      <input ref={ref} inputMode="numeric" className={cn(field, 'pr-7 text-right tabular-nums', className)} value={value ? Number(value).toLocaleString('vi-VN') : ''} onChange={(e) => onValueChange(e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, ''))} {...props} />
      <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-muted-foreground">₫</span>
    </div>
  ),
);
MoneyInput.displayName = 'MoneyInput';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn(field, 'min-h-20 py-2', className)} {...props} />
));
Textarea.displayName = 'Textarea';

/** Select gốc của trình duyệt (tốt trên máy tính bảng, điện thoại buồng phòng) với kiểu dáng thống nhất. */
export const NativeSelect = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...props }, ref) => (
  <select ref={ref} className={cn(field, 'appearance-none bg-[length:16px] bg-[right_0.5rem_center] bg-no-repeat pr-8', "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%235B6B69' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")]", className)} {...props} />
));
NativeSelect.displayName = 'NativeSelect';
