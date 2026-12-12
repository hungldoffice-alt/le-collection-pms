import { BrandLogo } from '@/components/pms/brand';
import { API_URL, type Property } from '@/lib/api';
import { BookingFlow } from './booking-flow';

/** Trang đặt phòng công khai cho khách (nhúng vào website hoặc gửi link). */
export default async function BookPage() {
  // Cơ sở lưu trú đang hoạt động, đọc từ API công khai (cơ sở thêm mới tự hiện khi kích hoạt)
  const props = await fetch(`${API_URL}/booking/properties`, { cache: 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<Pick<Property, 'id' | 'name'>[]>) : []))
    .catch(() => [] as Pick<Property, 'id' | 'name'>[]);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-4">
        <BrandLogo className="w-20 shrink-0" />
        <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Đặt phòng Le Collection</h1>
      </div>
      <BookingFlow properties={props} />
    </div>
  );
}
