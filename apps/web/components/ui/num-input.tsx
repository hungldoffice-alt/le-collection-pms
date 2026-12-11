'use client';
import * as React from 'react';

/**
 * Ô nhập số dùng thay <input type="number"> có value là số.
 * Lỗi cũ: onChange đổi ngay sang số (+e.target.value) nên xoá hết thì ô nhảy về 0, không xoá được để gõ lại.
 * Ô này giữ đúng chữ người dùng đang gõ, chỉ báo onChange khi đã là số hợp lệ; rời ô mà để trống thì hiện lại giá trị đang có.
 * Dùng như input thường: <NumInput value={n} onChange={(e) => setN(+e.target.value)} min={0} />
 */
export const NumInput = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: number | string }>(
  ({ value, onChange, onBlur, onFocus, type = 'number', inputMode, ...rest }, ref) => {
    const [text, setText] = React.useState(String(value ?? ''));
    React.useEffect(() => {
      // Giá trị đổi từ ngoài (lưu xong, đặt lại form): hiện theo, trừ khi đang gõ dở cùng giá trị
      setText((t) => (t.trim() !== '' && Number(t.replace(',', '.')) === Number(value) ? t : String(value ?? '')));
    }, [value]);
    return (
      <input
        ref={ref}
        type={type}
        inputMode={inputMode ?? 'decimal'}
        value={text}
        onFocus={(e) => { e.target.select(); onFocus?.(e); }}
        onChange={(e) => {
          setText(e.target.value);
          const v = e.target.value.trim();
          if (v !== '' && Number.isFinite(Number(v.replace(',', '.')))) onChange?.(e);
        }}
        onBlur={(e) => {
          if (text.trim() === '' || !Number.isFinite(Number(text.replace(',', '.')))) setText(String(value ?? ''));
          onBlur?.(e);
        }}
        {...rest}
      />
    );
  },
);
NumInput.displayName = 'NumInput';
