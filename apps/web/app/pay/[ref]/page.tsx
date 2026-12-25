import QRCode from 'qrcode';
import { buildVietQr } from '@lc/shared';
import { type PaymentRequest } from '@/lib/api';
import { api } from '@/lib/server-api';
import { BrandLogo, guestTheme, guestThemeStyle } from '@/components/pms/brand';
import { GuestNotFound } from '@/components/pms/guest-not-found';
import { CopyValue, LiveStatus } from './live-status';

const BANKS: Record<string, string> = { '970422': 'MB Bank', '970436': 'Vietcombank', '970407': 'Techcombank', '970418': 'BIDV', '970416': 'ACB', '970432': 'VPBank' };

/** Màn hình QR cho khách quét: dùng ở quầy lễ tân, gửi qua Zalo, hoặc QR Concierge trong phòng. */
export default async function PayPage(props: { params: Promise<{ ref: string }> }) {
  const params = await props.params;
  const req = await api<PaymentRequest>(`/payment-requests/${params.ref}`).catch(() => null);
  if (!req) return <GuestNotFound inMain title="Không tìm thấy yêu cầu thanh toán" titleEn="Payment request not found" message="Xin lỗi quý khách, mã thanh toán đã hết hạn hoặc chưa đúng. Vui lòng không chuyển khoản theo mã cũ và gọi lễ tân để nhận mã mới." messageEn="We are sorry, this payment code has expired or is not correct. Please do not transfer using an old code; call the front desk for a new one." />;
  const th = guestTheme(req.propertyId);
  const dim = th.light ? '' : 'opacity-80';
  // Đã nhận một phần: mã QR và số tiền chép được là số còn thiếu, không phải tổng ban đầu
  const due = req.status === 'PARTIAL' ? String(BigInt(req.amount) - BigInt(req.received)) : req.amount;
  const payload = req.status === 'PARTIAL' ? buildVietQr({ bankBin: req.bankBin, accountNo: req.accountNo, amount: BigInt(due), memo: req.paymentRef }) : req.qrPayload;
  const svg = await QRCode.toString(payload, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0A4C4B' } });

  return (
    <div className="mx-auto max-w-md overflow-hidden rounded-[1.75rem] border bg-card text-center shadow-float">
      <div className="lc-aura px-6 pb-7 pt-6" style={guestThemeStyle(th)}>
        <span className="lc-arch -left-8 top-6 h-40 w-28" aria-hidden />
        <BrandLogo variant="onDark" propertyId={req.propertyId} className="lc-rise mx-auto w-28 rounded-none" name="Le Collection" />
        <h1 className={`lc-rise mt-4 text-sm font-medium uppercase tracking-[0.18em] ${dim}`} style={{ '--i': 1 } as React.CSSProperties}>Thanh toán chuyển khoản</h1>
        <div className="lc-rise mt-1 text-4xl font-semibold tabular-nums" style={{ '--i': 2 } as React.CSSProperties}>{Number(req.amount).toLocaleString('vi-VN')} ₫</div>
        <p className={`lc-rise mt-1 text-sm ${dim}`} style={{ '--i': 3 } as React.CSSProperties}>{BANKS[req.bankBin] ?? req.bankBin}</p>
      </div>
      <div className="-mt-4 space-y-5 rounded-t-[1.75rem] bg-card px-5 pb-6 pt-6">
        <LiveStatus paymentRef={req.paymentRef} svg={svg} expiresAt={req.expiresAt} holdsRoom={req.holdsRoom} transfer={{ bank: BANKS[req.bankBin] ?? req.bankBin, accountNo: req.accountNo, accountName: req.accountName }} initial={{ status: req.status, received: req.received, amount: req.amount, expired: req.expired, roomReleased: req.roomReleased }}>
          <div className="space-y-5">
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 rounded-2xl bg-secondary/60 p-4 text-left text-sm">
          {req.reservationCode && (<><dt className="text-muted-foreground">Mã đặt phòng</dt><dd className="py-1 text-right font-medium">{req.reservationCode}</dd></>)}
          <dt className="text-muted-foreground">Ngân hàng</dt><dd className="py-1 text-right font-medium">{BANKS[req.bankBin] ?? req.bankBin}</dd>
          <dt className="text-muted-foreground">Số tài khoản</dt><dd><CopyValue label="số tài khoản" value={req.accountNo} /></dd>
          {req.accountName && (<><dt className="text-muted-foreground">Chủ tài khoản</dt><dd className="py-1 text-right">{req.accountName}</dd></>)}
          <dt className="text-muted-foreground">{req.status === 'PARTIAL' ? 'Còn phải chuyển' : 'Số tiền'}</dt><dd><CopyValue label="số tiền" value={due} text={`${Number(due).toLocaleString('vi-VN')} ₫`} /></dd>
          <dt className="text-muted-foreground">Nội dung</dt><dd><CopyValue label="nội dung chuyển khoản" value={req.paymentRef} mono /></dd>
        </dl>
        <p className="text-xs text-muted-foreground">Quét bằng app ngân hàng bất kỳ. Giữ nguyên nội dung chuyển khoản để hệ thống tự ghi nhận.</p>
          </div>
        </LiveStatus>
      </div>
    </div>
  );
}
