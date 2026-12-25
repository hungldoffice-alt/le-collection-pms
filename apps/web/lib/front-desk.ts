import type { MovementRow } from './api';

/** Bỏ dấu, chữ thường: gõ "nguyen" vẫn thấy "Nguyễn". */
export const foldText = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** Chữ dùng để lọc nhanh một dòng: khách, mã đặt phòng, số phòng, đại lý, đoàn. */
export const movementSearchText = (r: Pick<MovementRow, 'guest' | 'code' | 'rooms' | 'agent' | 'agentRef' | 'event'>) =>
  foldText([r.guest, r.code, ...r.rooms, r.agent, r.agentRef, r.event].filter(Boolean).join(' '));
