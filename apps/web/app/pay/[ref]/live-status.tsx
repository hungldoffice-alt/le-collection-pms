'use client';
import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { CountdownRing, DoneCheck, useCountdown } from '@/components/pms/motion';
import { useRealtime } from '@/lib/realtime';
import { cn } from '@/lib/utils';

type Transfer = { bank: string; accountNo: string; accountName?: string };
type State = { status: string; received: string; amount: string; expired?: boolean };

/** Ảnh PNG gồm mã QR và các dòng chuyển khoản, để khách mở lại trong ứng dụng ngân hàng */
async function downloadQr(svg: string, ref: string, lines: string[]) {
  const W = 1000;
  const QR = 840;
  const line = 52;
  const img = new Image();
  // Safari / Firefox cần kích thước rõ trên thẻ svg mới vẽ được vào canvas
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace('<svg ', `<svg width="${QR}" height="${QR}" `))}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = W;
  c.height = 80 + QR + 50 + lines.length * line + 40;
  const g = c.getContext('2d');
  if (!g) throw new Error('canvas');
  g.fillStyle = '#FFFFFF';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingEnabled = false;
  g.drawImage(img, (W - QR) / 2, 80, QR, QR);
  g.fillStyle = '#0A4C4B';
  g.textAlign = 'center';
  g.font = `600 34px ${getComputedStyle(document.body).fontFamily}`;
  lines.forEach((l, i) => g.fillText(l, W / 2, 80 + QR + 70 + i * line, W - 80));
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
  if (!blob) throw new Error('png');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `VietQR-${ref}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Máy nội bộ chạy http không có navigator.clipboard, hoặc trình duyệt từ chối: chép qua ô tạm */
async function copyText(v: string) {
  const done = await navigator.clipboard?.writeText(v).then(() => true, () => false);
  if (done) return;
  const t = document.createElement('textarea');
  t.value = v;
  t.style.position = 'fixed';
  t.style.opacity = '0';
  document.body.appendChild(t);
  t.select();
  const ok = document.execCommand('copy');
  t.remove();
  if (!ok) throw new Error('copy');
}

/** Một dòng thông tin chuyển khoản bấm vào là chép */
export function CopyValue({ label, value, text, mono }: { label: string; value: string; text?: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await copyText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* trình duyệt chặn bộ nhớ tạm: khách tự gõ */
    }
  };
  return (
    <button type="button" onClick={copy} aria-label={copied ? `Đã chép ${label}` : `Chép ${label} ${text ?? value}`} className="-mr-2 ml-auto flex min-h-11 items-center gap-2 rounded-lg px-2 font-semibold tabular-nums transition-colors hover:bg-accent">
      <span className={cn('break-all', mono && 'font-mono')}>{text ?? value}</span>
      {copied ? <Check className="size-4 shrink-0 text-success" aria-hidden /> : <Copy className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
    </button>
  );
}

/** Thời gian giữ mã mặc định để vẽ vòng đếm ngược (BOOKING_PAYMENT_TTL_MINUTES mặc định 15 phút) */
const DEFAULT_TTL_S = 15 * 60;

/**
 * Thẻ VietQR cho khách quét. Nghe sự kiện payment.received qua WebSocket: chuyển sang "Đã nhận tiền" ngay khi ngân hàng báo về.
 * Đang chờ: viền xoay màu thương hiệu + vạch quét; đã nhận đủ: dấu tích vẽ dần, mã QR mờ đi.
 */
export function LiveStatus({ paymentRef, initial, svg, expiresAt, holdsRoom, transfer }: { paymentRef: string; initial: State; svg?: string; expiresAt?: string; holdsRoom?: boolean; transfer?: Transfer }) {
  const [s, setS] = useState<State>(initial);
  useRealtime({ rooms: [`pay:${paymentRef}`], handlers: { 'payment.received': (e: State) => setS((old) => ({ ...old, ...e })) } });
  const left = useCountdown(expiresAt);
  const paid = s.status === 'PAID';
  const waiting = s.status === 'PENDING' && !s.expired && left > 0;

  const vnd = (x: string) => Number(x).toLocaleString('vi-VN');
  const view =
    paid ? { cls: 'bg-success/5 text-success border-success/30', text: `Đã nhận ${vnd(s.received)} ₫. Cảm ơn quý khách!` }
    : s.status === 'PARTIAL' ? { cls: 'bg-warning/5 text-warning border-warning/30', text: `Đã nhận ${vnd(s.received)} ₫, còn thiếu ${vnd(String(BigInt(s.amount) - BigInt(s.received)))} ₫` }
    : s.status === 'CANCELLED' ? { cls: 'bg-muted text-muted-foreground border-border', text: 'Mã này đã huỷ' }
    : s.expired || (expiresAt && left === 0) ? { cls: 'bg-muted text-muted-foreground border-border', text: holdsRoom ? 'Đã hết giờ giữ phòng. Quý khách vui lòng không chuyển khoản theo mã này, hãy đặt lại hoặc gọi khách sạn.' : 'Mã đã quá hạn, vẫn ghi nhận nếu chuyển đúng nội dung' }
    : { cls: 'bg-info/5 text-info border-info/30', text: 'Đang chờ chuyển khoản…' };

  const [saveErr, setSaveErr] = useState(false);
  const save = async () => {
    if (!svg || !transfer) return;
    setSaveErr(false);
    try {
      await downloadQr(svg, paymentRef, [`${transfer.bank} · ${transfer.accountNo}`, transfer.accountName, `${vnd(s.amount)} ₫`, `Nội dung: ${paymentRef}`].filter((x): x is string => !!x));
    } catch {
      setSaveErr(true);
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
      {svg && transfer && (waiting || s.status === 'PARTIAL') && (
        <div>
          <button type="button" onClick={save} className="mx-auto flex h-11 items-center gap-2 rounded-full border bg-card px-4 text-sm font-medium transition-colors hover:bg-accent">
            <Download className="size-4" aria-hidden />
            Tải ảnh QR
          </button>
          <p role={saveErr ? 'alert' : undefined} className="mt-1.5 text-xs text-muted-foreground">
            {saveErr ? 'Không tải được ảnh. Quý khách chụp màn hình mã QR giúp ạ.' : 'Trả tiền bằng chính điện thoại này: tải ảnh rồi mở trong ứng dụng ngân hàng.'}
          </p>
        </div>
      )}
    </div>
  );
}
