'use client';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { CountdownRing, DoneCheck, useCountdown } from '@/components/pms/motion';
import { useRealtime } from '@/lib/realtime';
import { cn } from '@/lib/utils';

type State = { status: string; received: string; amount: string; expired?: boolean };

/** Thời gian giữ mã mặc định để vẽ vòng đếm ngược (BOOKING_PAYMENT_TTL_MINUTES mặc định 15 phút) */
const DEFAULT_TTL_S = 15 * 60;

/**
 * Thẻ VietQR cho khách quét. Nghe sự kiện payment.received qua WebSocket: chuyển sang "Đã nhận tiền" ngay khi ngân hàng báo về.
 * Đang chờ: viền xoay màu thương hiệu + vạch quét; đã nhận đủ: dấu tích vẽ dần, mã QR mờ đi.
 */
export function LiveStatus({ paymentRef, initial, svg, expiresAt }: { paymentRef: string; initial: State; svg?: string; expiresAt?: string }) {
  const [s, setS] = useState<State>(initial);
  const [copied, setCopied] = useState(false);
  useRealtime({ rooms: [`pay:${paymentRef}`], handlers: { 'payment.received': (e: State) => setS((old) => ({ ...old, ...e })) } });
  const left = useCountdown(expiresAt);
  const paid = s.status === 'PAID';
  const waiting = s.status === 'PENDING' && !s.expired && left > 0;

  const vnd = (x: string) => Number(x).toLocaleString('vi-VN');
  const view =
    paid ? { cls: 'bg-success/5 text-success border-success/30', text: `Đã nhận ${vnd(s.received)} ₫. Cảm ơn quý khách!` }
    : s.status === 'PARTIAL' ? { cls: 'bg-warning/5 text-warning border-warning/30', text: `Đã nhận ${vnd(s.received)} ₫, còn thiếu ${vnd(String(BigInt(s.amount) - BigInt(s.received)))} ₫` }
    : s.status === 'CANCELLED' ? { cls: 'bg-muted text-muted-foreground border-border', text: 'Mã này đã huỷ' }
    : s.expired || (expiresAt && left === 0) ? { cls: 'bg-muted text-muted-foreground border-border', text: 'Mã đã quá hạn, vẫn ghi nhận nếu chuyển đúng nội dung' }
    : { cls: 'bg-info/5 text-info border-info/30', text: 'Đang chờ chuyển khoản…' };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(paymentRef);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* trình duyệt chặn bộ nhớ tạm: khách tự gõ nội dung */
    }
  };

  return (
    <div className="space-y-4">
      {svg && (
        <div className={cn('lc-qr-frame mx-auto w-72', waiting && 'is-waiting')}>
          <div className="lc-qr-inner p-4">
            <div className={cn('transition-all duration-500', paid && 'scale-95 opacity-15 blur-[1px]')} dangerouslySetInnerHTML={{ __html: svg }} />
            {waiting && <span className="lc-qr-scan" aria-hidden />}
            {paid && (
              <div className="absolute inset-0 grid place-items-center">
                <DoneCheck className="size-24" />
              </div>
            )}
          </div>
        </div>
      )}
      <div className="flex items-center justify-center gap-3">
        <div role="status" aria-live="polite" className={cn('flex flex-1 items-center gap-2 rounded-xl border p-3 text-left text-sm font-medium', view.cls)}>
          {paid ? <Check className="size-4 shrink-0" aria-hidden /> : waiting && <span className="lc-dot is-live shrink-0" aria-hidden />}
          {view.text}
        </div>
        {waiting && expiresAt && <CountdownRing left={left} total={Math.max(left, DEFAULT_TTL_S)} label="Mã còn hiệu lực" size={56} className="shrink-0" />}
      </div>
      {!paid && (
        <button type="button" onClick={copy} className="mx-auto flex h-11 items-center gap-2 rounded-full border bg-card px-4 text-sm font-medium transition-colors hover:bg-accent">
          {copied ? <Check className="size-4 text-success" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          {copied ? 'Đã chép nội dung chuyển khoản' : 'Chép nội dung chuyển khoản'}
        </button>
      )}
    </div>
  );
}
