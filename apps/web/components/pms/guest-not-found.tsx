import { BRAND_PHONE } from '@lc/shared';
import { BrandLogo } from './brand';

/**
 * Trang khách mở bằng mã sai, hết hạn (QR phòng, nhận phòng trước, khảo sát, nâng hạng, thanh toán, hoá đơn):
 * logo Le Collection, tiêu đề rõ, lời xin lỗi lịch sự (Việt + Anh) và số hotline bấm gọi được.
 */
/** inMain: trang nằm trong layout PMS đã có <main> (như /pay), khi đó không tạo <main> thứ hai. */
export function GuestNotFound({ title, titleEn, message, messageEn, inMain = false }: { title: string; titleEn: string; message: string; messageEn: string; inMain?: boolean }) {
  const Wrap = inMain ? 'div' : 'main';
  const tel = `tel:${BRAND_PHONE.replace(/\s+/g, '')}`;
  return (
    <Wrap className="mx-auto flex min-h-[80dvh] max-w-md flex-col justify-center gap-4 px-6 py-10 text-center" data-guest-not-found>
      <BrandLogo variant="light" className="mx-auto w-40" />
      <div className="space-y-1">
        <h1 className="text-xl font-semibold leading-snug">{title}</h1>
        <p lang="en" className="text-sm text-muted-foreground">{titleEn}</p>
      </div>
      <p className="text-muted-foreground">{message}</p>
      <p lang="en" className="text-sm text-muted-foreground">{messageEn}</p>
      <a href={tel} className="mx-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-brand-fg">
        Gọi hotline / Call {BRAND_PHONE}
      </a>
      <p className="text-xs text-muted-foreground">Le Collection xin lỗi vì sự bất tiện này. We apologise for the inconvenience.</p>
    </Wrap>
  );
}
