import { fmtDateTime } from '@lc/shared';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import QRCode from 'qrcode';
import { BrandLogo } from '@/components/pms/brand';
import { GuestNotFound } from '@/components/pms/guest-not-found';
import { API_URL, vnd } from '@/lib/api';
import { PrintButton } from '@/components/pms/print-button';
import { vndWords } from './words';

export const metadata: Metadata = { title: 'Hoá đơn điện tử · Le Collection', robots: { index: false, follow: false } };

interface View {
  seller: { name: string; taxCode: string; address: string; phone: string | null; email: string | null; bankInfo: string | null } | null;
  store: { id?: string; name: string; address: string | null } | null;
  invoice: {
    kind: 'ORIGINAL' | 'REPLACEMENT' | 'ADJUSTMENT';
    status: string;
    template: string;
    symbol: string;
    number: number;
    issuedAt: string;
    taxAuthorityCode: string | null;
    demo: boolean;
    provider: string;
    providerPortal: string | null;
    lookupCode: string | null;
    buyerType: 'CONSUMER' | 'INDIVIDUAL' | 'BUSINESS';
    buyerName: string | null;
    buyerCompany: string | null;
    buyerTaxCode: string | null;
    buyerAddress: string | null;
    buyerBudgetCode: string | null;
    buyerIdNumber: string | null;
    buyerPassport: string | null;
    buyerNationality: string | null;
    paymentMethod: string;
    net: string;
    vat: string;
    total: string;
    note: string | null;
    reason: string | null;
    lines: { lineNo: number; name: string; unit: string; quantity: number; unitPrice: string; net: string; vatBp: number; vat: string; amount: string }[];
    related: { template: string; symbol: string; number: number; issuedAt: string } | null;
    replacedBy: { template: string; symbol: string; number: number; lookupCode: string } | null;
  };
}

const date = (iso: string) => fmtDateTime(iso);
const TITLE = { ORIGINAL: 'HOÁ ĐƠN GIÁ TRỊ GIA TĂNG', REPLACEMENT: 'HOÁ ĐƠN GIÁ TRỊ GIA TĂNG (THAY THẾ)', ADJUSTMENT: 'HOÁ ĐƠN GIÁ TRỊ GIA TĂNG (ĐIỀU CHỈNH)' };

/** Bản thể hiện hoá đơn cho khách tra cứu qua mã QR, đường dẫn trong email. Không cần đăng nhập. */
export default async function InvoiceView(props: { params: Promise<{ code: string }> }) {
  const params = await props.params;
  const r = await fetch(`${API_URL}/invoice-lookup/${encodeURIComponent(params.code)}`, { cache: 'no-store' }).catch(() => null);
  if (!r?.ok) {
    return <GuestNotFound title="Không tìm thấy hoá đơn" titleEn="Invoice not found" message="Xin lỗi quý khách, mã tra cứu chưa đúng hoặc hoá đơn chưa phát hành. Vui lòng kiểm tra lại đường dẫn hoặc gọi lễ tân." messageEn="We are sorry, the lookup code is not correct or the invoice has not been issued yet. Please check the link or call the front desk." />;
  }
  const { seller, store, invoice: i } = (await r.json()) as View;
  const h = await headers();
  const url = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}/invoice/${params.code}`;
  const qr = await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#17534F' } });
  const rates = [...new Set(i.lines.map((l) => l.vatBp))].sort((a, b) => b - a).map((bp) => ({ bp, net: i.lines.filter((l) => l.vatBp === bp).reduce((a, l) => a + Number(l.net), 0), vat: i.lines.filter((l) => l.vatBp === bp).reduce((a, l) => a + Number(l.vat), 0) }));
  const buyerLine = i.buyerType === 'CONSUMER' ? 'Bán cho người tiêu dùng' : (i.buyerCompany ?? i.buyerName);

  return (
    <main className="min-h-dvh bg-muted/40 px-3 py-6 print:bg-white print:p-0">
      <div className="mx-auto mb-3 flex max-w-3xl justify-end print:hidden">
        <PrintButton />
      </div>
      <article className="relative mx-auto max-w-3xl overflow-hidden rounded-xl border bg-card p-5 shadow-sm sm:p-8 print:rounded-none print:border-0 print:shadow-none">
        {i.demo && (
          <p className="mb-4 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-center text-sm font-medium text-foreground">
            Hoá đơn thử nghiệm: chưa gửi cơ quan thuế, không có giá trị pháp lý.
          </p>
        )}
        {i.status === 'REPLACED' && i.replacedBy && (
          <p className="mb-4 rounded-md bg-destructive/10 px-3 py-2 text-center text-sm text-destructive">
            Hoá đơn này đã bị thay thế bởi hoá đơn ký hiệu {i.replacedBy.template}{i.replacedBy.symbol} số {i.replacedBy.number}.{' '}
            <a className="underline" href={`/invoice/${i.replacedBy.lookupCode}`}>Xem hoá đơn thay thế</a>
          </p>
        )}

        <header className="flex flex-col gap-4 border-b pb-4 sm:flex-row sm:justify-between">
          <BrandLogo variant="light" propertyId={store?.id} name={store?.name ?? seller?.name} className="w-20 shrink-0 self-start print:[print-color-adjust:exact]" />
          <div className="min-w-0 flex-1 space-y-0.5 text-sm">
            <p className="font-display text-lg font-semibold leading-tight">{seller?.name}</p>
            <p>Mã số thuế: <span className="font-medium tabular-nums">{seller?.taxCode}</span></p>
            <p>Địa chỉ: {seller?.address}</p>
            {seller?.phone && <p>Điện thoại: {seller.phone}</p>}
            {seller?.bankInfo && <p>Tài khoản: {seller.bankInfo}</p>}
            {store && <p className="text-muted-foreground">Cửa hàng: {store.name}{store.address ? `, ${store.address}` : ''}</p>}
          </div>
          <div className="w-24 shrink-0 self-center sm:self-start" aria-label="Mã QR tra cứu hoá đơn" dangerouslySetInnerHTML={{ __html: qr }} />
        </header>

        <section className="space-y-1 py-4 text-center">
          <h1 className="font-display text-xl font-semibold tracking-wide sm:text-2xl">{TITLE[i.kind]}</h1>
          <p className="text-sm text-muted-foreground">Khởi tạo từ máy tính tiền</p>
          <p className="text-sm">
            Ký hiệu <span className="font-medium">{i.template}{i.symbol}</span> · Số <span className="font-medium tabular-nums">{i.number}</span> · {date(i.issuedAt)}
          </p>
          {i.taxAuthorityCode && <p className="break-all text-sm">Mã của cơ quan thuế: <span className="font-medium tabular-nums">{i.taxAuthorityCode}</span></p>}
          {i.providerPortal && i.lookupCode && (
            <p className="break-all text-sm">
              Tra cứu bản gốc tại <a className="font-medium underline underline-offset-2" href={i.providerPortal} target="_blank" rel="noreferrer">{i.providerPortal.replace(/^https?:\/\//, '')}</a>, mã tra cứu <span className="font-medium tabular-nums">{i.lookupCode}</span>
            </p>
          )}
          {i.related && (
            <p className="text-sm">
              {i.kind === 'REPLACEMENT' ? 'Thay thế' : 'Điều chỉnh'} cho hoá đơn ký hiệu {i.related.template}{i.related.symbol} số {i.related.number} ngày {date(i.related.issuedAt).split(' ').pop()}
              {i.reason && `. Lý do: ${i.reason}`}
            </p>
          )}
        </section>

        <section className="grid gap-x-6 gap-y-0.5 border-y py-3 text-sm sm:grid-cols-2">
          <p className="sm:col-span-2">{i.buyerType === 'BUSINESS' ? 'Tên đơn vị' : 'Người mua'}: <span className="font-medium">{buyerLine}</span></p>
          {i.buyerType === 'BUSINESS' && i.buyerName && <p>Người mua hàng: {i.buyerName}</p>}
          {i.buyerTaxCode && <p>Mã số thuế: <span className="tabular-nums">{i.buyerTaxCode}</span></p>}
          {i.buyerBudgetCode && <p>Mã ĐVQHNS: {i.buyerBudgetCode}</p>}
          {i.buyerIdNumber && <p>Số định danh: {i.buyerIdNumber}</p>}
          {i.buyerPassport && <p>Hộ chiếu: {i.buyerPassport}{i.buyerNationality ? ` (${i.buyerNationality})` : ''}</p>}
          {i.buyerAddress && <p className="sm:col-span-2">Địa chỉ: {i.buyerAddress}</p>}
          <p>Hình thức thanh toán: {i.paymentMethod}</p>
          <p>Đơn vị tiền tệ: VND</p>
        </section>

        {/* Điện thoại: mỗi dòng hàng một khối, thành tiền luôn nằm trong màn hình (bảng 7 cột rộng 576px đẩy cột thuế suất và thành tiền ra ngoài mép). Máy tính và bản in dùng bảng đủ cột bên dưới. */}
        <div className="sm:hidden print:hidden" data-invoice-lines>
          <p className="flex justify-between gap-3 border-b pb-2 text-xs font-medium text-muted-foreground">
            <span>Tên hàng hoá, dịch vụ</span>
            <span className="shrink-0">Thành tiền chưa thuế</span>
          </p>
          <ul className="divide-y text-sm">
            {i.lines.map((l) => (
              <li key={l.lineNo} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p>{l.lineNo}. {l.name}</p>
                  <p className="text-xs tabular-nums text-muted-foreground">{l.quantity} {l.unit} × {vnd(l.unitPrice)} · thuế suất {l.vatBp / 100}%</p>
                </div>
                <p className="shrink-0 tabular-nums">{vnd(l.net)}</p>
              </li>
            ))}
          </ul>
        </div>
        <div className="hidden overflow-x-auto sm:block print:block">
          <table className="w-full min-w-[36rem] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-2 py-2 font-medium">STT</th>
                <th className="px-2 py-2 font-medium">Tên hàng hoá, dịch vụ</th>
                <th className="px-2 py-2 font-medium">ĐVT</th>
                <th className="px-2 py-2 text-right font-medium">SL</th>
                <th className="px-2 py-2 text-right font-medium">Đơn giá</th>
                <th className="px-2 py-2 text-right font-medium">Thuế suất</th>
                <th className="px-2 py-2 text-right font-medium">Thành tiền chưa thuế</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {i.lines.map((l) => (
                <tr key={l.lineNo}>
                  <td className="px-2 py-2 tabular-nums">{l.lineNo}</td>
                  <td className="px-2 py-2">{l.name}</td>
                  <td className="px-2 py-2">{l.unit}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{l.quantity}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{vnd(l.unitPrice)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{l.vatBp / 100}%</td>
                  <td className="px-2 py-2 text-right tabular-nums">{vnd(l.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section className="mt-3 space-y-1 border-t pt-3 text-sm">
          {rates.map((x) => (
            <p key={x.bp} className="flex justify-between gap-4 text-muted-foreground">
              <span>Thuế suất {x.bp / 100}%: tiền chưa thuế {vnd(x.net)}</span>
              <span className="shrink-0 tabular-nums">thuế {vnd(x.vat)}</span>
            </p>
          ))}
          <p className="flex justify-between gap-4"><span>Cộng tiền chưa thuế</span><span className="tabular-nums">{vnd(i.net)}</span></p>
          <p className="flex justify-between gap-4"><span>Tiền thuế GTGT</span><span className="tabular-nums">{vnd(i.vat)}</span></p>
          <p className="flex justify-between gap-4 pt-1 text-base font-semibold"><span>Tổng tiền thanh toán</span><span className="shrink-0 whitespace-nowrap tabular-nums">{vnd(i.total)} ₫</span></p>
          <p className="italic">Số tiền viết bằng chữ: {vndWords(i.total)}.</p>
          {i.note && <p className="text-xs text-muted-foreground">{i.note}</p>}
        </section>

        <footer className="mt-6 border-t pt-3 text-center text-xs text-muted-foreground">
          Tra cứu hoá đơn tại <span className="break-all">{url.replace(/^https?:\/\//, '')}</span>
        </footer>
      </article>
    </main>
  );
}
