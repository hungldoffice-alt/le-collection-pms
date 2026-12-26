import { BrandLogo } from '@/components/pms/brand';
import { API_URL, type Property } from '@/lib/api';
import { BookingFlow } from './booking-flow';
import { validStay } from './stay-params';

/** Trang đặt phòng công khai cho khách (nhúng vào website hoặc gửi link). */
type BookProp = Pick<Property, 'id' | 'name'> & { heroImage?: { url: string; thumbUrl: string; alt: string; width: number | null; height: number | null } | null };
type SP = { utm_source?: string; utm_medium?: string; utm_campaign?: string; ref?: string; property?: string; checkIn?: string; checkOut?: string };

export default async function BookPage(props0: { searchParams: Promise<SP> }) {
  const searchParams = await props0.searchParams;
  // Phase 71: nguồn tiếp thị từ đường dẫn quảng cáo (?utm_source=…&utm_campaign=…, ?ref=mã giới thiệu)
  const pick = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_. -]{2,60}$/.test(v) ? v : undefined);
  const utm = { utmSource: pick(searchParams.utm_source), utmMedium: pick(searchParams.utm_medium), utmCampaign: pick(searchParams.utm_campaign), referralCode: pick(searchParams.ref) };
  // Cơ sở lưu trú đang hoạt động, đọc từ API công khai (cơ sở thêm mới tự hiện khi kích hoạt)
  const props = await fetch(`${API_URL}/booking/properties`, { cache: 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<BookProp[]>) : []))
    .catch(() => [] as BookProp[]);
  // Website lecollection.vn mở trang này kèm cơ sở và ngày đã chọn (?property=LE_GARDEN&checkIn=2026-12-20&checkOut=2026-12-22)
  const initial = {
    propertyId: props.some((p) => p.id === searchParams.property) ? searchParams.property : undefined,
    ...validStay(searchParams.checkIn, searchParams.checkOut),
  };
  return (
    // pb-20: chừa chỗ cho nút nổi "Nhắn tin cho khách sạn" ở góc dưới phải, để hạng phòng cuối danh sách cuộn lên khỏi nút đó
    <div className="mx-auto max-w-2xl space-y-6 pb-20">
      <div className="flex items-center gap-4">
        <BrandLogo variant="light" className="w-20 shrink-0" />
        <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Đặt phòng Le Collection</h1>
      </div>
      <BookingFlow properties={props} utm={utm} initial={initial} />
    </div>
  );
}

