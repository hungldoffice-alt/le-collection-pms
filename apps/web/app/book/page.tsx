import { type Property } from '@/lib/api';
import { BookingFlow } from './booking-flow';

/** Trang đặt phòng công khai cho khách (nhúng vào website hoặc gửi link). */
export default async function BookPage() {
  // Danh sách cơ sở đọc qua API công khai không có, nên hiển thị cố định các cơ sở lưu trú.
  const props: Pick<Property, 'id' | 'name'>[] = [
    { id: 'LE_BOUTIQUE', name: 'Le Boutique Hotel Phú Quốc' },
    { id: 'LE_GARDEN', name: 'Le Garden Resort & Spa Phú Quốc' },
    { id: 'LE_LODGE', name: 'Le Lodge & Glamping Cây Sao' },
    { id: 'LE_JARDIN', name: 'Le Boutique Villa Jardin Phú Quốc' },
  ];
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Đặt phòng Le Collection</h1>
      <BookingFlow properties={props} />
    </div>
  );
}
