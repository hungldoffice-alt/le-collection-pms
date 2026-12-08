import { BeoCategory, EventStatus, Property } from '@lc/db';
import type { DepartmentCode } from '@lc/shared';
import type { FolioService } from '../folio/folio.service';
import type { Tx } from '../prisma/prisma.service';

/** Bộ phận doanh thu của từng loại dòng BEO (USALI: F&B, gồm thuê không gian và thiết bị). */
export const BEO_DEPARTMENT: Record<BeoCategory, DepartmentCode> = {
  FOOD: 'BANQUET',
  BEVERAGE: 'BANQUET',
  ALCOHOL: 'BANQUET_ALCOHOL',
  ROOM_RENTAL: 'FUNCTION_ROOM',
  AV: 'BANQUET_AV',
  DECOR: 'BANQUET_OTHER',
  OTHER: 'BANQUET_OTHER',
};

/**
 * Ghi các dòng BEO của sự kiện đã chốt (DEFINITE) vào folio tổng, cho mọi buổi chưa huỷ có ngày ≤ ngày kinh doanh.
 * Gọi trong transaction đã khoá cơ sở (Night Audit bước 2, hoặc thu ngân ghi sớm khi kết thúc tiệc).
 * Mỗi dòng ghi đúng một lần (source_key EVT:<item>), dòng đã ghi không sửa được ở BEO, muốn giảm thì giảm trừ trên folio.
 */
export async function postEventChargesTx(tx: Tx, folio: FolioService, prop: Property, actor: string, eventId?: string) {
  const items = await tx.eventItem.findMany({
    where: {
      folioLineId: null,
      session: { cancelled: false, date: { lte: prop.businessDate }, event: { propertyId: prop.id, status: EventStatus.DEFINITE, folioId: { not: null }, ...(eventId ? { id: eventId } : {}) } },
    },
    include: { session: { select: { title: true, event: { select: { code: true, folioId: true } } } } },
    orderBy: [{ session: { startsAt: 'asc' } }, { category: 'asc' }],
  });
  let posted = 0n;
  for (const it of items) {
    const gross = it.unitPrice * BigInt(it.quantity);
    if (gross === 0n) continue; // dòng miễn phí (tặng kèm) chỉ để vận hành, không ghi folio
    const line = await folio.chargeTx(tx, {
      folioId: it.session.event.folioId as string,
      property: prop,
      department: BEO_DEPARTMENT[it.category],
      gross,
      quantity: it.quantity,
      description: `${it.session.event.code} ${it.session.title}: ${it.description}`,
      sourceKey: `EVT:${it.id}`,
      actor,
    });
    await tx.eventItem.update({ where: { id: it.id }, data: { folioLineId: line.id } });
    posted += gross;
  }
  return { lines: items.filter((i) => i.unitPrice > 0n).length, gross: posted };
}
