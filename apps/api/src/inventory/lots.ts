import { ConflictException } from '@nestjs/common';
import { Prisma } from '@lc/db';
import { fmtDate, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

/**
 * Phase 44: lô hàng có hạn dùng (FEFO). Giá trị tồn vẫn theo bình quân gia quyền (stock_balances); lô chỉ theo dõi số lượng và hạn.
 * Tồn chưa theo lô (nhập trước khi bật theo dõi hạn) coi là cũ nhất, xuất trước.
 */
export async function lotReceive(tx: Tx, a: { docId: string; warehouseId: string; itemId: string; qty: Dec; lotNo?: string | null; expiryDate?: IsoDate | null }) {
  const lot = await tx.stockLot.create({ data: { warehouseId: a.warehouseId, itemId: a.itemId, lotNo: a.lotNo ?? null, expiryDate: a.expiryDate ? toDbDate(a.expiryDate) : null, receivedQty: a.qty, remainingQty: a.qty, docId: a.docId } });
  await tx.stockLotMove.create({ data: { lotId: lot.id, docId: a.docId, qty: a.qty } });
  return lot;
}

/**
 * Lấy hàng ra theo hạn sớm nhất trước. `balanceBefore` = tồn sổ trước phiếu (đã khoá).
 * - Xuất dùng / chuyển kho: bỏ qua lô đã hết hạn (không được xuất hàng hết hạn để dùng); thiếu hàng còn hạn → báo lỗi.
 * - Kiểm kê thiếu: trừ lô hết hạn trước (huỷ hàng hết hạn), rồi theo FEFO.
 * Trả danh sách lô đã lấy (để chuyển sang kho nhận).
 */
export async function lotConsume(tx: Tx, a: { docId: string; warehouseId: string; itemId: string; qty: Dec; balanceBefore: Dec; today: IsoDate; mode: 'USE' | 'WRITE_OFF'; label: string }) {
  const lots = await tx.$queryRaw<{ id: string; lot_no: string | null; expiry_date: Date | null; remaining: string }[]>`
    SELECT id, lot_no, expiry_date, remaining_qty::text AS remaining FROM stock_lots
    WHERE warehouse_id = ${a.warehouseId}::uuid AND item_id = ${a.itemId}::uuid AND remaining_qty > 0
    ORDER BY expiry_date ASC NULLS LAST, created_at ASC FOR UPDATE`;
  const tracked = lots.reduce((s, l) => s.add(l.remaining), new D(0));
  let untracked = D.max(0, a.balanceBefore.sub(tracked));
  const expired = (l: (typeof lots)[number]) => !!l.expiry_date && fromDbDate(l.expiry_date) < a.today;
  const order = a.mode === 'WRITE_OFF' ? [...lots.filter(expired), ...lots.filter((l) => !expired(l))] : lots.filter((l) => !expired(l));
  let need = a.qty;
  const taken: { lotNo: string | null; expiryDate: IsoDate | null; qty: Dec }[] = [];
  // Hàng chưa theo lô: xuất trước (cũ nhất), trừ khi huỷ hàng hết hạn
  if (a.mode === 'USE' || !lots.some(expired)) {
    const u = D.min(untracked, need);
    need = need.sub(u);
    untracked = untracked.sub(u);
  }
  for (const l of order) {
    if (need.lte(0)) break;
    const take = D.min(new D(l.remaining), need);
    await tx.stockLot.update({ where: { id: l.id }, data: { remainingQty: { decrement: take } } });
    await tx.stockLotMove.create({ data: { lotId: l.id, docId: a.docId, qty: take.neg() } });
    taken.push({ lotNo: l.lot_no, expiryDate: l.expiry_date ? fromDbDate(l.expiry_date) : null, qty: take });
    need = need.sub(take);
  }
  if (need.gt(0) && a.mode === 'WRITE_OFF') {
    const u = D.min(untracked, need);
    need = need.sub(u);
  }
  if (need.gt(0)) {
    const exp = lots.filter(expired);
    const expQty = exp.reduce((s, l) => s.add(l.remaining), new D(0));
    throw new ConflictException(
      exp.length
        ? `${a.label}: chỉ còn ${a.qty.sub(need).toString()} còn hạn để xuất; ${expQty.toString()} đã hết hạn (lô ${exp.map((l) => `${l.lot_no ?? 'không số'} hạn ${fmtDate(fromDbDate(l.expiry_date!))}`).join(', ')}). Lập phiếu kiểm kê để huỷ hàng hết hạn.`
        : `${a.label}: tồn theo lô không đủ`,
    );
  }
  return taken;
}

/** Huỷ phiếu: trả lại số lượng từng lô đã lấy / xoá phần đã nhập. Lô nhập đã xuất một phần thì không huỷ được. */
export async function lotReverse(tx: Tx, docId: string, label: (lotId: string) => Promise<string>) {
  const moves = await tx.stockLotMove.findMany({ where: { docId }, include: { lot: true } });
  for (const m of moves) {
    const after = new D(m.lot.remainingQty.toString()).sub(m.qty);
    if (after.lt(0)) throw new ConflictException(`${await label(m.lotId)}: lô ${m.lot.lotNo ?? ''} hạn ${m.lot.expiryDate ? fmtDate(fromDbDate(m.lot.expiryDate)) : '-'} đã xuất một phần, huỷ các phiếu xuất trước`);
    await tx.stockLot.update({ where: { id: m.lotId }, data: { remainingQty: after } });
    await tx.stockLotMove.create({ data: { lotId: m.lotId, docId, qty: m.qty.neg() } });
  }
}
