/** Đặt phòng chờ xác nhận: đổi giữa ô datetime-local (giờ Việt Nam) và ISO; hạn giữ mặc định giống máy chủ. */
const VN = 7 * 3_600_000;

/** ISO → 'YYYY-MM-DDTHH:mm' theo giờ Việt Nam */
export const toVnInput = (iso: string | Date) => new Date(new Date(iso).getTime() + VN).toISOString().slice(0, 16);
/** 'YYYY-MM-DDTHH:mm' (giờ Việt Nam) → ISO */
export const fromVnInput = (v: string) => new Date(`${v}:00+07:00`).toISOString();

const at = (date: string, hh: number, mm = 0) => new Date(Date.parse(`${date}T00:00:00Z`) - VN + (hh * 60 + mm) * 60_000);
export const latestOption = (checkIn: string) => at(checkIn, 23, 59);

/** Mặc định: bây giờ + số giờ giữ (24), không muộn hơn 18:00 ngày đến; đến hôm nay sau 17:00 thì đến 23:59 */
export function defaultOption(checkIn: string, hours = 24, now = new Date()) {
  let cap = at(checkIn, 18);
  if (cap.getTime() - now.getTime() < 3_600_000) cap = latestOption(checkIn);
  const want = new Date(now.getTime() + hours * 3_600_000);
  return want < cap ? want : cap;
}

export const TENTATIVE_REASONS = ['Chờ đặt cọc', 'Chờ khách chốt', 'Chờ đại lý / công ty xác nhận', 'Chờ duyệt giá'];
