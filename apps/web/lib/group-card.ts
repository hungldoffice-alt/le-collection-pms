/** Địa chỉ bản in phiếu đăng ký theo đoàn: cả sự kiện, hoặc các đặt phòng được chọn */
export function groupCardHref(propertyId: string, by: { event: string } | { ids: string[] }) {
  const p = new URLSearchParams({ property: propertyId });
  if ('event' in by) p.set('event', by.event);
  else p.set('ids', by.ids.join(','));
  return `/reservations/group-registration?${p}`;
}
