/** Lượt phục vụ và khu chế biến: dùng chung cho màn hình gọi món và màn hình bếp */
export const COURSES: [number, string][] = [[0, 'Gọi ngay'], [1, 'Lượt 1 · Khai vị'], [2, 'Lượt 2 · Món chính'], [3, 'Lượt 3 · Tráng miệng']];
export const COURSE_SHORT: Record<number, string> = { 0: '', 1: 'Khai vị', 2: 'Món chính', 3: 'Tráng miệng', 4: 'Lượt 4', 5: 'Lượt 5' };
export const STATION_VI: Record<string, string> = { KITCHEN: 'Bếp nóng', COLD: 'Bếp lạnh', PASTRY: 'Bánh', BAR: 'Bar' };
