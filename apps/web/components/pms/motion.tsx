'use client';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/*
 * Chuyển động dùng chung (giao diện mới 12/2026). Lớp CSS trong app/globals.css (mục "Chuyển động").
 * Máy bật "giảm chuyển động": mọi hiệu ứng tắt, nội dung hiện ngay, số hiện giá trị cuối.
 */

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Hiện dần khi cuộn tới (trượt lên + rõ dần). delay tính bằng ms để xếp lần lượt. */
export function Reveal({ children, className, delay = 0, as: Tag = 'div' }: { children: React.ReactNode; className?: string; delay?: number; as?: 'div' | 'section' | 'li' }) {
  const ref = useRef<HTMLElement | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced() || typeof IntersectionObserver === 'undefined') return setShown(true);
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag ref={ref as never} className={cn('lc-reveal', shown && 'is-in', className)} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>
      {children}
    </Tag>
  );
}

/** Số chạy từ 0 tới giá trị (ease-out), dùng cho chỉ số tổng quan. format: cách hiện số. */
export function CountUp({ value, duration = 900, format = (n: number) => Math.round(n).toLocaleString('vi-VN'), className }: { value: number; duration?: number; format?: (n: number) => string; className?: string }) {
  const [n, setN] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (reduced()) return setN(value);
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const e = 1 - Math.pow(1 - p, 3);
      setN(a + (value - a) * e);
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span className={cn('tabular-nums', className)}>{format(n)}</span>;
}

/** Số giây còn lại tới một mốc thời gian (ISO), cập nhật mỗi giây. */
export function useCountdown(until: string | null | undefined) {
  const calc = () => (until ? Math.max(0, Math.floor((Date.parse(until) - Date.now()) / 1000)) : 0);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    if (!until) return;
    const t = setInterval(() => setLeft(calc()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until]);
  return left;
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Vòng đếm ngược quanh số phút:giây (giữ phòng, mã VietQR). total = tổng số giây ban đầu. */
export function CountdownRing({ left, total, label, size = 64, className }: { left: number; total: number; label: string; size?: number; className?: string }) {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const p = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  const low = left > 0 && left < 60;
  return (
    <div role="timer" aria-label={`${label} ${mmss(left)}`} className={cn('relative inline-grid place-items-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={4} className="stroke-border" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={4} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - p)}
          className={cn('transition-[stroke-dashoffset] duration-1000 ease-linear', low ? 'stroke-destructive' : 'stroke-primary')}
        />
      </svg>
      <span className={cn('absolute text-xs font-semibold tabular-nums', low && 'text-destructive')}>{mmss(left)}</span>
    </div>
  );
}

/** Dấu tích vẽ dần khi hoàn tất (đã nhận tiền, đã giữ phòng). */
export function DoneCheck({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 52 52" className={cn('lc-check size-14', className)} aria-hidden>
      <circle cx="26" cy="26" r="24" fill="none" strokeWidth="3" className="lc-check-circle stroke-success" />
      <path d="M15 27l7 7 15-16" fill="none" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" className="lc-check-tick stroke-success" />
    </svg>
  );
}
