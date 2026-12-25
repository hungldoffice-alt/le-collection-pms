'use client';
import { useEffect, useState, type ChangeEvent } from 'react';
import { cn } from '@/lib/utils';

type Props = {
  /** yyyy-mm (giống input type="month"), '' khi chưa chọn */
  value?: string;
  defaultValue?: string;
  /** e.target.value là yyyy-mm, hoặc '' khi bỏ chọn */
  onChange?: (e: ChangeEvent<HTMLInputElement>) => void;
  name?: string;
  id?: string;
  /** Không bắt buộc thì có thêm lựa chọn trống */
  required?: boolean;
  disabled?: boolean;
  /** Lớp của từng ô chọn (vd ui.input) */
  className?: string;
  'aria-label'?: string;
  /** Năm sớm nhất và muộn nhất trong danh sách; mặc định 5 năm trước đến 2 năm sau */
  fromYear?: number;
  toYear?: number;
};

const VALID = /^\d{4}-(0[1-9]|1[0-2])$/;
const thisYear = () => new Date(Date.now() + 7 * 3_600_000).getUTCFullYear();

/**
 * Ô chọn tháng mm/yyyy dùng thay input type="month" (rà giao diện 26/12, C8): ô của trình duyệt hiện "December 2026" theo ngôn ngữ máy,
 * Firefox và Safari trên máy tính còn không có bảng chọn. Hai ô chọn Tháng, Năm; giá trị gửi đi (name) vẫn là yyyy-mm.
 * Trong FilterForm đổi tháng là lọc ngay như ô ngày.
 */
export function MonthInput({ value, defaultValue, onChange, name, id, required, disabled, className, fromYear, toYear, ...rest }: Props) {
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue && VALID.test(defaultValue) ? defaultValue : '');
  useEffect(() => {
    if (!controlled && defaultValue !== undefined) setInner(VALID.test(defaultValue) ? defaultValue : '');
  }, [controlled, defaultValue]);
  const cur = controlled ? (VALID.test(value ?? '') ? (value as string) : '') : inner;
  const [y, m] = cur ? cur.split('-') : ['', ''];
  const now = thisYear();
  const lo = Math.min(fromYear ?? now - 5, y ? Number(y) : now);
  const hi = Math.max(toYear ?? now + 2, y ? Number(y) : now);
  const emit = (next: string) => {
    if (!controlled) setInner(next);
    onChange?.({ target: { value: next, name: name ?? '' }, currentTarget: { value: next, name: name ?? '' } } as unknown as ChangeEvent<HTMLInputElement>);
  };
  const cls = cn('h-11 rounded-md border border-input bg-card px-2 text-sm tabular-nums', className, 'w-auto min-w-0');
  const label = rest['aria-label'];
  return (
    <span role="group" aria-label={label ?? 'Tháng'} className="inline-flex max-w-full items-center gap-1 align-middle">
      {/* lc-date-input: FilterForm coi ô ẩn bên cạnh là ô lọc nhìn thấy được, như ô ngày */}
      <select id={id} aria-label="Tháng" disabled={disabled} required={required} className={cn(cls, 'lc-date-input')} value={m} onChange={(e) => emit(e.target.value ? `${y || now}-${e.target.value}` : '')}>
        {(!required || !m) && <option value="">Tháng</option>}
        {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((mm) => <option key={mm} value={mm}>Tháng {mm}</option>)}
      </select>
      <select aria-label="Năm" disabled={disabled} className={cls} value={y} onChange={(e) => emit(e.target.value ? `${e.target.value}-${m || '01'}` : '')}>
        {(!required || !y) && <option value="">Năm</option>}
        {Array.from({ length: hi - lo + 1 }, (_, i) => String(hi - i)).map((yy) => <option key={yy} value={yy}>{yy}</option>)}
      </select>
      {name && <input type="hidden" name={name} value={cur} readOnly />}
    </span>
  );
}
