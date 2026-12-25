import type { MovementRow } from './api';

export type FrontDeskTab = 'arrivals' | 'departures' | 'stayovers';

/** Trạng thái còn việc phải làm ở quầy theo từng tab; dòng đã xong xuống cuối danh sách. */
const TODO: Record<FrontDeskTab, string[]> = {
  arrivals: ['CONFIRMED', 'TENTATIVE'],
  departures: ['CHECKED_IN'],
  stayovers: ['CHECKED_IN'],
};

type SortRow = Pick<MovementRow, 'code' | 'status' | 'eta' | 'etd' | 'rooms'>;

/** Việc chưa làm lên trước, rồi theo giờ đến / giờ đi (chưa rõ giờ xếp sau), rồi theo số phòng, mã đặt phòng. */
export function sortMovements<T extends SortRow>(rows: T[], tab: FrontDeskTab): T[] {
  const done = (r: T) => (TODO[tab].includes(r.status) ? 0 : 1);
  const time = (r: T) => (tab === 'arrivals' ? r.eta : tab === 'departures' ? r.etd : null) || '99:99';
  const cmp = (a: string, b: string) => a.localeCompare(b, 'vi', { numeric: true });
  return [...rows].sort((a, b) => done(a) - done(b) || cmp(time(a), time(b)) || (a.rooms.length ? 0 : 1) - (b.rooms.length ? 0 : 1) || cmp(a.rooms[0] ?? '', b.rooms[0] ?? '') || cmp(a.code, b.code));
}

/** Bỏ dấu, chữ thường: gõ "nguyen" vẫn thấy "Nguyễn". */
export const foldText = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** Chữ dùng để lọc nhanh một dòng: khách, mã đặt phòng, số phòng, đại lý, đoàn. */
export const movementSearchText = (r: Pick<MovementRow, 'guest' | 'code' | 'rooms' | 'agent' | 'agentRef' | 'event'>) =>
  foldText([r.guest, r.code, ...r.rooms, r.agent, r.agentRef, r.event].filter(Boolean).join(' '));
