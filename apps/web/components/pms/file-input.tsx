'use client';
import { Paperclip } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> & {
  /** Chữ trên nút, mặc định "Chọn tệp" */
  label?: string;
  /** Lớp của cả cụm nút + tên tệp */
  className?: string;
};

/**
 * Nút chọn tệp tiếng Việt dùng thay input type="file" (rà giao diện 26/12, C8): ô của trình duyệt hiện "Choose File, No file chosen"
 * theo ngôn ngữ máy. Nút cao 44px, cạnh nút là tên tệp đã chọn. `ref` trỏ tới input thật nên `ref.current.files`, `ref.current.value = ''` dùng như cũ.
 */
export const FileInput = forwardRef<HTMLInputElement, Props>(function FileInput({ label = 'Chọn tệp', className, onChange, disabled, multiple, ...rest }, ref) {
  const inner = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => inner.current as HTMLInputElement);
  const [picked, setPicked] = useState('');
  const read = () => {
    const f = inner.current?.files;
    return !f || f.length === 0 ? '' : f.length === 1 ? f[0].name : `${f.length} tệp`;
  };
  // Nơi dùng có thể tự xoá input sau khi gửi (ref.current.value = ''), nên sau mỗi lần vẽ lại đọc lại tên tệp
  useEffect(() => {
    const now = read();
    if (now !== picked) setPicked(now);
  });
  useEffect(() => {
    const form = inner.current?.form;
    if (!form) return;
    const onReset = () => window.setTimeout(() => setPicked(read()), 0);
    form.addEventListener('reset', onReset);
    return () => form.removeEventListener('reset', onReset);
  }, []);
  return (
    <span className={cn('flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1', className)}>
      <label className={cn('inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-medium transition-colors hover:bg-muted focus-within:ring-2 focus-within:ring-ring', disabled && 'cursor-not-allowed opacity-60')}>
        <Paperclip className="size-4" aria-hidden />
        {label}
        <input
          {...rest}
          ref={inner}
          type="file"
          multiple={multiple}
          disabled={disabled}
          className="sr-only"
          onChange={(e) => {
            setPicked(read());
            onChange?.(e);
          }}
        />
      </label>
      <span className={cn('min-w-0 truncate text-sm', picked ? 'text-foreground' : 'text-muted-foreground')} aria-live="polite">{picked || (multiple ? 'Chưa chọn tệp nào' : 'Chưa chọn tệp')}</span>
    </span>
  );
});
