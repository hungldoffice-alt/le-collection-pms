import { Prisma, RoomKind } from '@lc/db';

/**
 * Phòng tính vào công suất / ADR / RevPAR / phòng trống để bán:
 * đang dùng, không phải phòng cha nguyên căn, và thuộc loại phòng mở bán (loại "Nội bộ" có isSellable = false).
 */
export const SELLABLE_ROOM = { isActive: true, kind: { not: RoomKind.WHOLE_VILLA }, roomType: { isSellable: true } } satisfies Prisma.RoomWhereInput;

/** Điều kiện trên đêm phòng (room_nights) để tính là phòng bán: phòng mở bán và đặt phòng không phải Nội bộ / Khách mời. */
export const SOLD_NIGHT = {
  room: { kind: { not: RoomKind.WHOLE_VILLA }, roomType: { isSellable: true } },
  OR: [{ reservationRoomId: null }, { reservationRoom: { reservation: { houseUse: false } } }],
} satisfies Prisma.RoomNightWhereInput;
