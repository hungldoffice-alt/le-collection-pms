import { fmtDate } from '@lc/shared';
import { Badge } from '@/components/ui/badge';

export const VIP_LABEL: Record<string, string> = { VIP1: 'VIP 1', VIP2: 'VIP 2', VIP3: 'VIP 3' };
export const REASON_LABEL: Record<string, string> = { PHONE: 'Cùng số điện thoại', EMAIL: 'Cùng email', ID: 'Cùng số giấy tờ', NAME_DOB: 'Cùng họ tên và ngày sinh', NAME: 'Chỉ trùng họ tên, kiểm tra trước khi gộp' };
export const dmy = (s: string | null | undefined) => fmtDate(s);

/** Nhãn hạng VIP và khách không nhận, dùng chung ở danh sách khách, hồ sơ khách và đặt phòng. */
export function GuestFlags({ vip, blacklisted }: { vip: string | null; blacklisted: boolean }) {
  return (
    <>
      {vip && <Badge variant="gold">{VIP_LABEL[vip] ?? vip}</Badge>}
      {blacklisted && <Badge variant="destructive">Không nhận</Badge>}
    </>
  );
}

/** Phase 112: dị ứng của khách, hiện nổi bật ở đặt phòng, nhận phòng (dùng được ở trang máy chủ) */
export function AllergyBadges({ items }: { items: { id: string; value: string; note: string | null }[] | undefined }) {
  if (!items?.length) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {items.map((a) => <Badge key={a.id} variant="destructive">Dị ứng: {a.value}{a.note ? ` (${a.note})` : ''}</Badge>)}
    </span>
  );
}
