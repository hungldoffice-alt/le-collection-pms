import QRCode from 'qrcode';
import { type PaymentRequest } from '@/lib/api';
import { api } from '@/lib/server-api';
import { LiveStatus } from './live-status';

const BANKS: Record<string, string> = { '970422': 'MB Bank', '970436': 'Vietcombank', '970407': 'Techcombank', '970418': 'BIDV', '970416': 'ACB', '970432': 'VPBank' };

/** Màn hình QR cho khách quét: dùng ở quầy lễ tân, gửi qua Zalo, hoặc QR Concierge trong phòng. */
export default async function PayPage(props: { params: Promise<{ ref: string }> }) {
  const params = await props.params;
  const req = await api<PaymentRequest>(`/payment-requests/${params.ref}`).catch(() => null);
  if (!req) return <p className="text-destructive">Không tìm thấy yêu cầu thanh toán {params.ref}.</p>;
  const svg = await QRCode.toString(req.qrPayload, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#1B434D' } });

  return (
    <div className="mx-auto max-w-md space-y-5 text-center">
      <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Thanh toán chuyển khoản</h1>
      <div className="mx-auto w-72 rounded-xl border border-border bg-card p-4" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="text-3xl font-semibold tabular-nums text-brand">{Number(req.amount).toLocaleString('vi-VN')} ₫</div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-border p-4 text-left text-sm">
        <dt className="text-muted-foreground">Ngân hàng</dt><dd>{BANKS[req.bankBin] ?? req.bankBin}</dd>
        <dt className="text-muted-foreground">Số tài khoản</dt><dd className="font-medium">{req.accountNo}</dd>
        {req.accountName && (<><dt className="text-muted-foreground">Chủ tài khoản</dt><dd>{req.accountName}</dd></>)}
        <dt className="text-muted-foreground">Nội dung</dt><dd className="font-mono font-semibold">{req.paymentRef}</dd>
      </dl>
      <LiveStatus paymentRef={req.paymentRef} initial={{ status: req.status, received: req.received, amount: req.amount, expired: req.expired }} />
      <p className="text-xs text-muted-foreground">Quét bằng app ngân hàng bất kỳ. Giữ nguyên nội dung chuyển khoản để hệ thống tự ghi nhận.</p>
    </div>
  );
}
