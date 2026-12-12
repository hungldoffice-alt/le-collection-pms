'use client';
import { CalendarDays } from 'lucide-react';
import { forwardRef, useEffect, useRef, useState, type ChangeEvent, type InputHTMLAttributes } from 'react';
import { fmtDate, parseDmy } from '@lc/shared';
import { cn } from '@/lib/utils';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange'> & {
  /** yyyy-mm-dd (giống input type="date") */
  value?: string;
  defaultValue?: string;
  /** e.target.value là yyyy-mm-dd, hoặc '' khi xoá; ngày gõ dở / sai thì không gọi */
  onChange?: (e: ChangeEvent<HTMLInputElement>) => void;
};

/**
 * Ô ngày dd/mm/yyyy dùng thay input type="date" (ô của trình duyệt hiện theo ngôn ngữ máy: máy tiếng Anh ra mm/dd/yyyy).
 * Gõ trực tiếp 05/01/2026, 5/1/26, 05012026; nút lịch mở bảng chọn ngày của trình duyệt. Giá trị gửi đi (name) vẫn là yyyy-mm-dd.
 */
export const DateInput = forwardRef<HTMLInputElement, Props>(function DateInput({ value, defaultValue, onChange, name, min, max, required, disabled, className, id, ...rest }, ref) {
  const controlled = value !== undefined;
  const [iso, setIso] = useState<string>(value ?? defaultValue ?? '');
  const [text, setText] = useState<string>(fmtDate(value ?? defaultValue ?? ''));
  const [bad, setBad] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const hidden = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!controlled) return;
    setIso(value ?? '');
    setText((t) => (parseDmy(t) === (value ?? '') && t ? t : fmtDate(value ?? '')));
    setBad(false);
  }, [controlled, value]);

  const emit = (next: string) => {
    if (!controlled) setIso(next);
    if (hidden.current) hidden.current.value = next;
    onChange?.({ target: { value: next, name: name ?? '' }, currentTarget: { value: next, name: name ?? '' } } as unknown as ChangeEvent<HTMLInputElement>);
  };
  const outOfRange = (v: string) => (!!min && v < String(min)) || (!!max && v > String(max));

  const commit = (t: string) => {
    if (!t.trim()) {
      setBad(!!required);
      if (iso) emit('');
      return;
    }
    const v = parseDmy(t);
    if (!v || outOfRange(v)) return setBad(true);
    setBad(false);
    setText(fmtDate(v));
    if (v !== iso) emit(v);
  };

  return (
    // Bọc ôm sát ô nhập: trong hàng flex rộng bằng ô (~10rem), trong lưới/ô có w-full thì giãn theo; nút lịch luôn nằm trong ô
    <span className={cn('relative', /(^|\s)w-full(\s|$)/.test(className ?? '') ? 'lc-date flex w-full' : 'inline-flex max-w-full self-start justify-self-start align-middle')}>
      <input
        {...rest}
        ref={ref}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={rest.placeholder ?? 'dd/mm/yyyy'}
        disabled={disabled}
        required={required}
        aria-invalid={bad || undefined}
        title={bad ? `Ngày không hợp lệ (dd/mm/yyyy)${min ? `, từ ${fmtDate(String(min))}` : ''}${max ? `, đến ${fmtDate(String(max))}` : ''}` : rest.title}
        className={cn(className, /(^|\s)w-/.test(className ?? '') ? '' : 'w-[10.5rem] min-w-0', 'lc-date-input pr-9 tabular-nums', bad && 'border-destructive focus-visible:ring-destructive/30')}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const v = parseDmy(e.target.value);
          if (v && !outOfRange(v) && /\d{4}$|^\d{8}$/.test(e.target.value.trim())) {
            setBad(false);
            if (v !== iso) emit(v);
          }
        }}
        onBlur={(e) => {
          commit(e.target.value);
          rest.onBlur?.(e);
        }}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-label="Chọn ngày trên lịch"
        className="lc-date-btn absolute inset-y-0 right-0 grid w-9 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-50"
        onClick={() => {
          const p = picker.current;
          if (!p) return;
          p.value = iso;
          try {
            p.showPicker();
          } catch {
            p.focus();
          }
        }}
      >
        <CalendarDays className="size-4" />
      </button>
      <input
        ref={picker}
        type="date"
        tabIndex={-1}
        aria-hidden
        className="pointer-events-none absolute bottom-0 right-0 h-px w-px opacity-0"
        min={min}
        max={max}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          setText(fmtDate(v));
          setBad(false);
          if (v !== iso) emit(v);
        }}
      />
      {name && <input ref={hidden} type="hidden" name={name} value={controlled ? value ?? '' : iso} readOnly />}
    </span>
  );
});
