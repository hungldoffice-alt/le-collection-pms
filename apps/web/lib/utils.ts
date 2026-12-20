import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Rà UX 21/12: hiện số tiền đang gõ có dấu chấm ngăn nghìn (1.000.000) thay vì 1000000; ô nhập vẫn tự bỏ dấu khi lưu. */
export function groupDigits(v: string | number | null | undefined): string {
  const s = String(v ?? '');
  const m = /^(-?)(\d+)$/.exec(s);
  return m ? m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, '.') : s;
}
