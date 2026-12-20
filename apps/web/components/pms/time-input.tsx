'use client';
import { forwardRef, useEffect, useState, type ChangeEvent, type InputHTMLAttributes } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { cn } from '@/lib/utils';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange'> & {
  /** HH:mm 24 giờ (giống input type="time") */
  value?: string;
  defaultValue?: string;
  /** e.target.value là HH:mm, hoặc '' khi xoá; giờ gõ dở / sai thì không gọi */
  onChange?: (e: ChangeEvent<HTMLInputElement>) => void;
};

/** Đọc giờ gõ tay: 18:30, 18.30, 18h30, 1830, 9 → HH:mm; sai trả null. */
export function parseHm(t: string): string | null {
  const s = t.trim().toLowerCase().replace(/\s+/g, '');
  const m = /^(\d{1,2})(?:[:.h]?(\d{2}))?h?$/.exec(s);
  if (!m) return null;
  const h = +m[1], mi = m[2] ? +m[2] : 0;
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

/**
 * Rà UX 21/12: ô giờ 24 giờ HH:mm thay input type="time" (ô của trình duyệt theo ngôn ngữ máy: máy tiếng Anh hiện 06:00 PM).
 * Giá trị gửi đi (name, onChange) vẫn là HH:mm như ô giờ của trình duyệt.
 */
export const TimeInput = forwardRef<HTMLInputElement, Props>(function TimeInput({ value, defaultValue, onChange, name, className, required, ...rest }, ref) {
  const controlled = value !== undefined;
  const [hm, setHm] = useState(value ?? defaultValue ?? '');
  const [text, setText] = useState(value ?? defaultValue ?? '');
  const [bad, setBad] = useState(false);

  useEffect(() => {
    if (!controlled) return;
    setHm(value ?? '');
    setText((t) => (parseHm(t) === (value ?? '') && t ? t : value ?? ''));
    setBad(false);
  }, [controlled, value]);

  const emit = (next: string) => {
    if (!controlled) setHm(next);
    onChange?.({ target: { value: next, name: name ?? '' }, currentTarget: { value: next, name: name ?? '' } } as unknown as ChangeEvent<HTMLInputElement>);
  };

  return (
    <>
      <input
        {...rest}
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={5}
        placeholder={rest.placeholder ?? 'hh:mm'}
        required={required}
        aria-invalid={bad || undefined}
        title={bad ? 'Giờ không hợp lệ (24 giờ, vd 14:30)' : rest.title}
        className={cn(className, /(^|\s)w-/.test(className ?? '') ? '' : 'w-28', 'tabular-nums', bad && 'border-destructive')}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const v = /^\d{1,2}[:.h]\d{2}$|^\d{4}$/.test(e.target.value.trim()) ? parseHm(e.target.value) : null;
          if (v) {
            setBad(false);
            if (v !== hm) emit(v);
          }
        }}
        onBlur={(e) => {
          const t = e.target.value;
          if (!t.trim()) {
            setBad(!!required);
            if (hm) emit('');
          } else {
            const v = parseHm(t);
            if (!v) setBad(true);
            else {
              setBad(false);
              setText(v);
              if (v !== hm) emit(v);
            }
          }
          rest.onBlur?.(e);
        }}
      />
      {name && <input type="hidden" name={name} value={controlled ? value ?? '' : hm} readOnly />}
    </>
  );
});

/** Ngày giờ dd/mm/yyyy + HH:mm thay input type="datetime-local"; giá trị yyyy-mm-ddTHH:mm như ô của trình duyệt. */
export function DateTimeInput({ value, onChange, max, min, className, 'aria-label': label }: { value: string; onChange: (v: string) => void; max?: string; min?: string; className?: string; 'aria-label'?: string }) {
  const [d, t] = value ? value.split('T') : ['', ''];
  const hm = (t ?? '').slice(0, 5);
  return (
    <span className="flex flex-wrap gap-2">
      <DateInput aria-label={label ? `${label}: ngày` : 'Ngày'} className={className} value={d} min={min?.slice(0, 10)} max={max?.slice(0, 10)} onChange={(e) => onChange(e.target.value ? `${e.target.value}T${hm || '00:00'}` : '')} />
      <TimeInput aria-label={label ? `${label}: giờ` : 'Giờ'} className={cn(className, 'w-24')} value={hm} onChange={(e) => d && onChange(`${d}T${e.target.value || '00:00'}`)} />
    </span>
  );
}
