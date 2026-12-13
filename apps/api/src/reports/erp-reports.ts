import { Prisma, RoomKind, StockDocStatus, StockDocType } from '@lc/db';
import { fmtDate, fromDbDate, icImbalance, isInterCompanyEntry, toDbDate, type IsoDate } from '@lc/shared';
import type { TableData } from '../common/xlsx';
import type { PrismaService } from '../prisma/prisma.service';
import { accrueCommissionTx } from '../spa/commission';

type Out = Omit<TableData, 'title'>;
const vnd = (v: bigint) => Number(v).toLocaleString('vi-VN') + ' ₫';

/** Đêm phòng có khách trong kỳ (cả khách Nội bộ, vì họ cũng dùng vật tư); không tính phòng cha nguyên căn để khỏi đếm hai lần */
export function occupiedRoomNights(db: PrismaService, pid: string, from: IsoDate, to: IsoDate) {
  return db.roomNight.count({ where: { propertyId: pid, kind: 'OCCUPIED', night: { gte: toDbDate(from), lte: toDbDate(to) }, room: { kind: { not: RoomKind.WHOLE_VILLA } } } });
}

/** Phase 25: vật tư xuất dùng trong kỳ chia cho số đêm phòng có khách (CPOR), so định mức */
export async function cporRows(db: PrismaService, pid: string, from: IsoDate, to: IsoDate) {
  const [occ, lines] = await Promise.all([
    occupiedRoomNights(db, pid, from, to),
    db.stockDocLine.groupBy({
      by: ['itemId'],
      where: { doc: { propertyId: pid, type: StockDocType.ISSUE, status: StockDocStatus.POSTED, docDate: { gte: toDbDate(from), lte: toDbDate(to) } } },
      _sum: { qty: true, amount: true },
    }),
  ]);
  const items = await db.stockItem.findMany({ where: { id: { in: lines.map((l) => l.itemId) } }, select: { id: true, code: true, name: true, unit: true, group: true, parPerOccRoom: true } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const rows = lines.map((l) => {
    const i = byId.get(l.itemId)!;
    const qty = l._sum.qty ?? new Prisma.Decimal(0);
    const amount = l._sum.amount ?? 0n;
    const perRoom = occ > 0 ? qty.div(occ) : null;
    const over = !!(perRoom && i.parPerOccRoom && perRoom.gt(i.parPerOccRoom));
    return {
      code: i.code, name: i.name, unit: i.unit, group: i.group, qty: qty.toString(), amount,
      perRoom: perRoom ? perRoom.toDecimalPlaces(3).toString() : '', costPerRoom: occ > 0 ? amount / BigInt(occ) : null,
      par: i.parPerOccRoom?.toString() ?? '', overPar: over, overPct: over ? Math.round((Number(perRoom) / Number(i.parPerOccRoom) - 1) * 100) : null,
    };
  });
  rows.sort((a, b) => Number(b.overPar) - Number(a.overPar) || Number(b.amount - a.amount));
  return { occ, rows };
}

export async function cpor(db: PrismaService, pid: string, from: IsoDate, to: IsoDate): Promise<Out> {
  const { occ, rows } = await cporRows(db, pid, from, to);
  const total = rows.reduce((a, r) => a + r.amount, 0n);
  return {
    subtitle: `${occ} đêm phòng có khách · vật tư xuất dùng ${vnd(total)} · CPOR ${occ ? vnd(total / BigInt(occ)) : '-'} · ${rows.filter((r) => r.overPar).length} mặt hàng vượt định mức`,
    columns: [
      { key: 'code', label: 'Mã' }, { key: 'name', label: 'Vật tư' }, { key: 'unit', label: 'ĐVT' }, { key: 'qty', label: 'SL xuất dùng' }, { key: 'amount', label: 'Giá trị', type: 'money' },
      { key: 'perRoom', label: 'SL / phòng có khách' }, { key: 'par', label: 'Định mức / phòng' }, { key: 'overPct', label: 'Vượt định mức %', type: 'int' }, { key: 'costPerRoom', label: 'Chi phí / phòng có khách', type: 'money' },
    ],
    rows: rows.map((r) => ({ ...r, overPct: r.overPct ?? '' })),
    totals: { amount: total, costPerRoom: occ ? total / BigInt(occ) : null },
  };
}

/** Phase 25: phiếu giao nhận đồ vải có thiếu / hỏng trong kỳ */
export async function linenVariance(db: PrismaService, pid: string, from: IsoDate, to: IsoDate): Promise<Out> {
  const ms = await db.linenManifest.findMany({
    where: { propertyId: pid, dispatchedAt: { gte: new Date(from + 'T00:00:00+07:00'), lte: new Date(to + 'T23:59:59+07:00') } },
    include: { lines: { include: { item: { select: { code: true, name: true } } } } },
    orderBy: { dispatchedAt: 'asc' },
  });
  const rows = ms.flatMap((m) => m.lines.map((l) => ({
    no: m.manifestNo, counterpart: m.counterpart, status: m.status === 'DISPATCHED' ? 'Chờ nhận về' : m.status === 'CANCELLED' ? 'Đã huỷ' : 'Đã nhận', date: m.dispatchedAt.toISOString().slice(0, 10),
    item: `${l.item.code} ${l.item.name}`, sent: l.sentQty, clean: l.receivedCleanQty ?? '', damaged: l.damagedQty ?? '', shortage: l.shortageQty ?? '', note: m.receiveNote ?? '',
  })));
  const sum = (k: 'sent' | 'clean' | 'damaged' | 'shortage') => rows.reduce((a, r) => a + (typeof r[k] === 'number' ? (r[k] as number) : 0), 0);
  return {
    subtitle: `${ms.length} phiếu · gửi ${sum('sent')} · nhận sạch ${sum('clean')} · hỏng ${sum('damaged')} · thiếu ${sum('shortage')} · ${ms.filter((m) => m.status === 'DISPATCHED').length} phiếu chờ nhận`,
    columns: [
      { key: 'no', label: 'Số phiếu' }, { key: 'date', label: 'Ngày gửi', type: 'date' }, { key: 'counterpart', label: 'Nơi giặt' }, { key: 'status', label: 'Tình trạng' }, { key: 'item', label: 'Đồ vải' },
      { key: 'sent', label: 'Gửi', type: 'int' }, { key: 'clean', label: 'Nhận sạch', type: 'int' }, { key: 'damaged', label: 'Hỏng', type: 'int' }, { key: 'shortage', label: 'Thiếu', type: 'int' }, { key: 'note', label: 'Ghi chú khi nhận' },
    ],
    rows,
    totals: { sent: sum('sent'), clean: sum('clean'), damaged: sum('damaged'), shortage: sum('shortage') },
  };
}

/**
 * Phase 26: P&L toàn chuỗi từ sổ cái.
 * Mỗi cơ sở: doanh thu (511 trừ 521), chi phí trực tiếp (632), chi phí cố định tại cơ sở (641, 642 có gắn cơ sở) → GOP cơ sở.
 * Chi phí chung công ty: 641/642 không gắn cơ sở. Phân bổ nội bộ (source INTERCOMPANY) nằm trong số của từng cơ sở
 * nhưng bị loại trừ ở dòng toàn chuỗi để không cộng hai lần. Bỏ qua chứng từ kết chuyển cuối kỳ.
 * Thu nhập / chi phí tài chính và khác (515, 635, 711, 811, 821) để riêng dưới GOP.
 */
export async function chainPnl(db: PrismaService, from: IsoDate, to: IsoDate): Promise<Out> {
  const lines = await db.glLine.findMany({
    where: { postingDate: { gte: toDbDate(from), lte: toDbDate(to) }, entry: { voucherType: { not: 'KC' }, source: { not: 'CLOSING' } }, OR: ['5', '6', '7', '8'].map((p) => ({ accountCode: { startsWith: p } })) },
    select: { accountCode: true, debit: true, credit: true, propertyId: true, description: true, entry: { select: { source: true, reversalOf: { select: { source: true } } } } },
  });
  const props = await db.property.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
  type Acc = { revenue: bigint; icRevenue: bigint; direct: bigint; icCost: bigint; fixed: bigint; alloc: bigint; dep: bigint; nonOp: bigint };
  const zero = (): Acc => ({ revenue: 0n, icRevenue: 0n, direct: 0n, icCost: 0n, fixed: 0n, alloc: 0n, dep: 0n, nonOp: 0n });
  const by = new Map<string, Acc>();
  const corp = zero();
  for (const l of lines) {
    const a = l.accountCode;
    const cr = l.credit - l.debit;
    const dr = l.debit - l.credit;
    // Phase 109: chứng từ nội bộ (hoá đơn nội bộ xưởng, phân bổ nội bộ) và chứng từ đảo của nó
    const ic = isInterCompanyEntry(l.entry);
    const t = l.propertyId ? (by.get(l.propertyId) ?? by.set(l.propertyId, zero()).get(l.propertyId)!) : corp;
    // Phase 53: khấu hao TSCĐ (bút toán khấu hao, dòng "Khấu hao ...") nằm dưới GOP; phân bổ CCDC, trả trước vẫn là chi phí hoạt động
    // Phase 94: bút toán phân bổ chi phí chung công ty (quy tắc phân bổ, và bút toán đảo của nó) tách khỏi GOP:
    // cơ sở nhận ghi Nợ (dương), công ty ghi Có (âm), cộng toàn chuỗi bằng 0
    if ((l.entry.source === 'ALLOC' || l.entry.reversalOf?.source === 'ALLOC') && (a.startsWith('641') || a.startsWith('642'))) { t.alloc += dr; continue; }
    if (l.entry.source === 'DEPRECIATION' && (l.description ?? '').startsWith('Khấu hao') && /^(6|8)/.test(a)) { t.dep += dr; continue; }
    if (a.startsWith('511')) { t.revenue += cr; if (ic) t.icRevenue += cr; }
    else if (a.startsWith('521')) t.revenue -= dr;
    else if (a.startsWith('632')) { t.direct += dr; if (ic) t.icCost += dr; }
    else if (a.startsWith('641') || a.startsWith('642')) (l.propertyId ? t : corp).fixed += dr;
    else if (a.startsWith('515') || a.startsWith('711')) t.nonOp += cr;
    else if (a.startsWith('635') || a.startsWith('811') || a.startsWith('821')) t.nonOp -= dr;
  }
  const pct = (n: bigint, d: bigint) => (d > 0n ? Number((n * 10000n) / d) / 100 : null);
  const row = (line: string, x: Acc, gop: bigint, gopPct: number | null) => ({ line, revenue: x.revenue, icRevenue: x.icRevenue, direct: x.direct, icCost: x.icCost, fixed: x.fixed, gop, gopPct, alloc: x.alloc, afterAlloc: gop - x.alloc, dep: x.dep, afterDep: gop - x.alloc - x.dep, nonOp: x.nonOp, netProfit: gop - x.alloc - x.dep + x.nonOp });
  const rows: Record<string, unknown>[] = [];
  const sum = zero();
  for (const p of props) {
    const x = by.get(p.id);
    if (!x) continue;
    const gop = x.revenue - x.direct - x.fixed;
    rows.push(row(p.name, x, gop, pct(gop, x.revenue)));
    for (const k of Object.keys(sum) as (keyof Acc)[]) sum[k] += x[k];
  }
  const propGop = sum.revenue - sum.direct - sum.fixed;
  const icGap = icImbalance(sum.icRevenue, sum.icCost);
  rows.push(row('Cộng các cơ sở', sum, propGop, pct(propGop, sum.revenue)));
  // loại trừ nội bộ: doanh thu nội bộ của cơ sở cung cấp = chi phí nội bộ của cơ sở nhận
  rows.push(row('Loại trừ giao dịch nội bộ', { ...zero(), revenue: -sum.icRevenue, icRevenue: -sum.icRevenue, direct: -sum.icCost, icCost: -sum.icCost }, sum.icCost - sum.icRevenue, null));
  rows.push(row('Chi phí chung công ty (không gắn cơ sở)', { ...corp, icRevenue: 0n, icCost: 0n }, corp.revenue - corp.direct - corp.fixed, null));
  const allocated = sum.alloc;
  const rev = sum.revenue - sum.icRevenue + corp.revenue;
  const op = rev - (sum.direct - sum.icCost + corp.direct) - (sum.fixed + corp.fixed);
  const dep = sum.dep + corp.dep;
  const total = row('Toàn chuỗi', { revenue: rev, icRevenue: 0n, direct: sum.direct - sum.icCost + corp.direct, icCost: 0n, fixed: sum.fixed + corp.fixed, alloc: sum.alloc + corp.alloc, dep, nonOp: sum.nonOp + corp.nonOp }, op, pct(op, rev));
  return {
    subtitle: `${icGap ? `CẢNH BÁO: doanh thu nội bộ lệch chi phí nội bộ ${vnd(icGap)} (có chứng từ nội bộ ghi một chiều) · ` : ''}GOP các cơ sở (trước phân bổ) ${vnd(propGop)} · đã phân bổ về cơ sở ${vnd(allocated)} · chi phí chung công ty ${vnd(corp.fixed)} · lợi nhuận hoạt động toàn chuỗi ${vnd(op)} · khấu hao TSCĐ ${vnd(dep)} · lợi nhuận trước thuế ${vnd(op - dep + total.nonOp)}`,
    columns: [
      { key: 'line', label: 'Cơ sở / dòng' }, { key: 'revenue', label: 'Doanh thu thuần', type: 'money' }, { key: 'icRevenue', label: 'trong đó nội bộ', type: 'money' },
      { key: 'direct', label: 'Chi phí trực tiếp (632)', type: 'money' }, { key: 'icCost', label: 'trong đó nội bộ', type: 'money' }, { key: 'fixed', label: 'Chi phí cố định (641, 642)', type: 'money' },
      { key: 'gop', label: 'GOP trước phân bổ', type: 'money' }, { key: 'gopPct', label: 'GOP %', type: 'percent' },
      { key: 'alloc', label: 'Phân bổ chi phí công ty', type: 'money' }, { key: 'afterAlloc', label: 'Sau phân bổ', type: 'money' },
      { key: 'dep', label: 'Khấu hao TSCĐ (dưới GOP)', type: 'money' }, { key: 'afterDep', label: 'Sau khấu hao', type: 'money' },
      { key: 'nonOp', label: 'Tài chính, khác (515, 635, 711, 811, 821)', type: 'money' }, { key: 'netProfit', label: 'Lợi nhuận sau phân bổ', type: 'money' },
    ],
    rows,
    totals: total,
  };
}

/**
 * Phase 29: phân bổ chi phí nhân công theo cơ sở làm thực tế.
 * Lấy bảng lương đã duyệt / đã trả của các tháng trong kỳ; chi phí mỗi người = tổng thu nhập + bảo hiểm, công đoàn doanh nghiệp đóng.
 * Chia theo phút làm tại từng cơ sở trong tháng (chấm công, kể cả ngày được điều động); không có chấm công thì tính cả cho cơ sở chính.
 */
export async function laborAllocation(db: PrismaService, from: IsoDate, to: IsoDate): Promise<Out> {
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); ) {
    months.push(m);
    const [y, mo] = m.split('-').map(Number);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  }
  const runs = await db.payrollRun.findMany({ where: { month: { in: months }, status: { in: ['APPROVED', 'PAID'] } }, include: { lines: { select: { employeeId: true, gross: true, erSi: true, erHi: true, erUi: true, erUnion: true } } } });
  const props = await db.property.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
  type Acc = { home: bigint; lentOut: bigint; borrowedIn: bigint; minutesIn: number; minutesOut: number };
  const by = new Map<string, Acc>(props.map((p) => [p.id, { home: 0n, lentOut: 0n, borrowedIn: 0n, minutesIn: 0, minutesOut: 0 }]));
  const acc = (id: string) => by.get(id) ?? by.set(id, { home: 0n, lentOut: 0n, borrowedIn: 0n, minutesIn: 0, minutesOut: 0 }).get(id)!;
  for (const run of runs) {
    const [y, mo] = run.month.split('-').map(Number);
    const start = toDbDate(`${run.month}-01` as IsoDate);
    const end = new Date(Date.UTC(y, mo, 1));
    const att = await db.attendance.findMany({ where: { employeeId: { in: run.lines.map((l) => l.employeeId) }, date: { gte: start, lt: end } }, select: { employeeId: true, propertyId: true, workedPropertyId: true, workedMinutes: true, workDays: true } });
    for (const l of run.lines) {
      const cost = l.gross + l.erSi + l.erHi + l.erUi + l.erUnion;
      const home = run.propertyId;
      acc(home).home += cost;
      const mine = att.filter((a) => a.employeeId === l.employeeId);
      const weight = (a: (typeof mine)[number]) => a.workedMinutes || Math.round(Number(a.workDays) * 480);
      const total = mine.reduce((s, a) => s + weight(a), 0);
      if (!total) continue;
      const away = new Map<string, number>();
      for (const a of mine) if (a.workedPropertyId && a.workedPropertyId !== home) away.set(a.workedPropertyId, (away.get(a.workedPropertyId) ?? 0) + weight(a));
      for (const [site, min] of away) {
        const share = (cost * BigInt(min)) / BigInt(total);
        acc(home).lentOut += share;
        acc(home).minutesOut += min;
        acc(site).borrowedIn += share;
        acc(site).minutesIn += min;
      }
    }
  }
  const name = new Map(props.map((p) => [p.id, p.name]));
  const rows = [...by.entries()]
    .filter(([, a]) => a.home || a.borrowedIn || a.lentOut)
    .map(([id, a]) => ({ property: name.get(id) ?? id, home: a.home, lentOut: a.lentOut, hoursOut: Math.round(a.minutesOut / 6) / 10, borrowedIn: a.borrowedIn, hoursIn: Math.round(a.minutesIn / 6) / 10, allocated: a.home - a.lentOut + a.borrowedIn }));
  const sum = (k: 'home' | 'lentOut' | 'borrowedIn' | 'allocated') => rows.reduce((s, r) => s + r[k], 0n);
  return {
    subtitle: `${runs.length} bảng lương đã duyệt (${months.join(', ')}) · chi phí nhân công ${vnd(sum('home'))} · điều động giữa các cơ sở ${vnd(sum('lentOut'))}`,
    columns: [
      { key: 'property', label: 'Cơ sở' }, { key: 'home', label: 'Chi phí theo bảng lương cơ sở', type: 'money' },
      { key: 'lentOut', label: 'Chuyển đi (làm ở cơ sở khác)', type: 'money' }, { key: 'hoursOut', label: 'Giờ đi làm nơi khác' },
      { key: 'borrowedIn', label: 'Nhận về (người cơ sở khác đến làm)', type: 'money' }, { key: 'hoursIn', label: 'Giờ nhận về' },
      { key: 'allocated', label: 'Chi phí nhân công phân bổ', type: 'money' },
    ],
    rows,
    totals: { home: sum('home'), lentOut: sum('lentOut'), borrowedIn: sum('borrowedIn'), allocated: sum('allocated') },
  };
}

/** Phase 44: lô hàng sắp hết hạn (trong `days` ngày) và đã hết hạn còn tồn, xếp theo hạn sớm nhất */
export async function stockExpiry(db: PrismaService, pid: string, asOf: IsoDate, days = +(process.env.STOCK_EXPIRY_ALERT_DAYS ?? 15)): Promise<Out> {
  const limit = new Date(asOf + 'T00:00:00Z');
  limit.setUTCDate(limit.getUTCDate() + days);
  const lots = await db.stockLot.findMany({
    where: { warehouse: { propertyId: pid }, remainingQty: { gt: 0 }, expiryDate: { not: null, lte: limit } },
    include: { item: { select: { code: true, name: true, unit: true } }, warehouse: { select: { name: true } } },
    orderBy: [{ expiryDate: 'asc' }],
  });
  const rows = lots.map((l) => {
    const exp = fromDbDate(l.expiryDate!);
    const left = Math.round((Date.parse(exp) - Date.parse(asOf)) / 86_400_000);
    return { expiry: exp, status: left < 0 ? 'Đã hết hạn' : left === 0 ? 'Hết hạn hôm nay' : `Còn ${left} ngày`, warehouse: l.warehouse.name, code: l.item.code, name: l.item.name, unit: l.item.unit, lotNo: l.lotNo ?? '', remaining: l.remainingQty.toString() };
  });
  const expired = rows.filter((r) => r.status === 'Đã hết hạn').length;
  return {
    subtitle: `Tính đến ${fmtDate(asOf)}: ${rows.length} lô hết hạn trong ${days} ngày tới, ${expired} lô đã hết hạn còn tồn (lập phiếu kiểm kê để huỷ)`,
    columns: [{ key: 'expiry', label: 'Hạn dùng', type: 'date' }, { key: 'status', label: 'Tình trạng' }, { key: 'warehouse', label: 'Kho' }, { key: 'code', label: 'Mã' }, { key: 'name', label: 'Mặt hàng' }, { key: 'lotNo', label: 'Số lô' }, { key: 'remaining', label: 'Còn lại' }, { key: 'unit', label: 'ĐVT' }],
    rows,
    totals: null,
  };
}

/**
 * Phase 44: giá vốn F&B lý thuyết (món bán × định mức nguyên liệu) so với thực tế xuất kho cho nhà hàng, bar trong kỳ.
 * Chênh lệch dương = xuất nhiều hơn định mức (hao hụt, huỷ không ghi, định mức sai). Chỉ tính món đã thanh toán, không tính món huỷ.
 */
export async function foodCostVariance(db: PrismaService, pid: string, from: IsoDate, to: IsoDate): Promise<Out> {
  const sold = await db.$queryRaw<{ item_id: string; qty: string }[]>`
    SELECT r.item_id, sum(ci.quantity * r.qty)::text AS qty
    FROM fnb_check_items ci JOIN fnb_checks c ON c.id = ci.check_id JOIN menu_recipe_lines r ON r.menu_item_id = ci.menu_item_id
    WHERE c.property_id = ${pid} AND c.status = 'SETTLED' AND ci.voided_at IS NULL
      AND c.settled_at >= ${new Date(from + 'T00:00:00+07:00')} AND c.settled_at <= ${new Date(to + 'T23:59:59+07:00')}
    GROUP BY r.item_id`;
  const issued = await db.$queryRaw<{ item_id: string; qty: string; amount: bigint }[]>`
    SELECT l.item_id, sum(l.qty)::text AS qty, sum(l.amount)::bigint AS amount
    FROM stock_doc_lines l JOIN stock_docs d ON d.id = l.doc_id
    WHERE d.property_id = ${pid} AND d.type = 'ISSUE' AND d.status = 'POSTED' AND coalesce(d.usali_dept, '') IN ('FB', 'F&B', 'FNB', 'FB_FOOD', 'FB_BEVERAGE')
      AND d.doc_date >= ${toDbDate(from)} AND d.doc_date <= ${toDbDate(to)}
    GROUP BY l.item_id`;
  const ids = [...new Set([...sold.map((s) => s.item_id), ...issued.map((s) => s.item_id)])];
  const items = await db.stockItem.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true, unit: true } });
  // Đơn giá bình quân hiện tại của cơ sở (tổng giá trị / tổng số lượng ở các kho của cơ sở)
  const bal = await db.$queryRaw<{ item_id: string; qty: string; value: bigint }[]>`
    SELECT b.item_id, sum(b.qty)::text AS qty, sum(b.value)::bigint AS value FROM stock_balances b JOIN warehouses w ON w.id = b.warehouse_id
    WHERE w.property_id = ${pid} AND b.item_id = ANY(${ids}::uuid[]) GROUP BY b.item_id`;
  const unit = new Map(bal.map((b) => [b.item_id, Number(b.qty) > 0 ? Number(b.value) / Number(b.qty) : 0]));
  const S = new Map(sold.map((s) => [s.item_id, Number(s.qty)]));
  const I = new Map(issued.map((s) => [s.item_id, { qty: Number(s.qty), amount: BigInt(s.amount) }]));
  const rows = items.map((i) => {
    const theo = S.get(i.id) ?? 0;
    const act = I.get(i.id)?.qty ?? 0;
    const actAmt = I.get(i.id)?.amount ?? 0n;
    const u = act > 0 ? Number(actAmt) / act : unit.get(i.id) ?? 0;
    const theoAmt = BigInt(Math.round(theo * u));
    const varQty = act - theo;
    return { code: i.code, name: i.name, unit: i.unit, theoQty: theo.toFixed(3), actQty: act.toFixed(3), varQty: varQty.toFixed(3), theoAmt, actAmt, varAmt: actAmt - theoAmt, varPct: theo > 0 ? Math.round((varQty / theo) * 1000) / 10 : null, noRecipe: !S.has(i.id) };
  });
  rows.sort((a, b) => Number(b.varAmt - a.varAmt));
  const theoT = rows.reduce((a, r) => a + r.theoAmt, 0n);
  const actT = rows.reduce((a, r) => a + r.actAmt, 0n);
  return {
    subtitle: `Giá vốn lý thuyết ${vnd(theoT)} · thực xuất ${vnd(actT)} · chênh ${vnd(actT - theoT)}${theoT > 0n ? ` (${Math.round((Number(actT - theoT) / Number(theoT)) * 1000) / 10}%)` : ''}. Món chưa có định mức không có số lý thuyết.`,
    columns: [
      { key: 'code', label: 'Mã' }, { key: 'name', label: 'Nguyên liệu' }, { key: 'unit', label: 'ĐVT' },
      { key: 'theoQty', label: 'SL theo định mức' }, { key: 'actQty', label: 'SL thực xuất' }, { key: 'varQty', label: 'Chênh SL' },
      { key: 'theoAmt', label: 'Giá vốn lý thuyết', type: 'money' }, { key: 'actAmt', label: 'Giá vốn thực tế', type: 'money' }, { key: 'varAmt', label: 'Chênh lệch', type: 'money' }, { key: 'varPct', label: 'Chênh %', type: 'percent' },
    ],
    rows: rows.map((r) => ({ ...r, varPct: r.varPct ?? '' })),
    totals: { theoAmt: theoT, actAmt: actT, varAmt: actT - theoT },
  };
}

/** Phase 41: quyết toán chủ sở hữu của mọi hợp đồng đang hiệu lực trong tháng (chỉ số tổng hợp, không dữ liệu khách) */
export async function ownerSettlementSummary(db: PrismaService, pid: string, from: IsoDate, settle: (id: string, month: string) => Promise<{ lines: { key: string; amount: string }[]; ownerNet: string; stats: { soldNights: number; ownerNights: number } }>): Promise<Out> {
  const month = from.slice(0, 7);
  const cs = await db.ownerContract.findMany({ where: { propertyId: pid, isActive: true }, orderBy: { ownerName: 'asc' } });
  const rows: { owner: string; contract: string; nights: number; ownerNights: number; gross: bigint; commission: bigint; consumables: bigint; mgmtFee: bigint; ffe: bigint; turnover: bigint; net: bigint }[] = [];
  for (const c of cs) {
    const s = await settle(c.id, month);
    const v = (k: string) => BigInt(s.lines.find((l) => l.key === k)?.amount ?? '0');
    rows.push({ owner: c.ownerName, contract: c.contractNo ?? '', nights: s.stats.soldNights, ownerNights: s.stats.ownerNights, gross: v('gross'), commission: -v('commission'), consumables: -v('consumables'), mgmtFee: -v('mgmtFee'), ffe: -v('ffe'), turnover: -v('turnover'), net: BigInt(s.ownerNet) });
  }
  const sum = (k: keyof (typeof rows)[number]) => rows.reduce((a, r) => a + (r[k] as bigint), 0n);
  return {
    subtitle: `Tháng ${month.split('-').reverse().join('/')} · ${rows.length} hợp đồng chủ sở hữu · chỉ số tổng hợp, không có thông tin khách lưu trú`,
    columns: [
      { key: 'owner', label: 'Chủ sở hữu' }, { key: 'contract', label: 'Số hợp đồng' }, { key: 'nights', label: 'Đêm bán', type: 'int' }, { key: 'ownerNights', label: 'Đêm chủ ở', type: 'int' },
      { key: 'gross', label: 'Doanh thu phòng thuần', type: 'money' }, { key: 'commission', label: 'Hoa hồng', type: 'money' }, { key: 'consumables', label: 'Vật tư', type: 'money' },
      { key: 'mgmtFee', label: 'Phí quản lý', type: 'money' }, { key: 'ffe', label: 'Quỹ FF&E', type: 'money' }, { key: 'turnover', label: 'Phí dọn khi chủ ở', type: 'money' }, { key: 'net', label: 'Chủ nhận', type: 'money' },
    ],
    rows,
    totals: { gross: sum('gross'), commission: sum('commission'), consumables: sum('consumables'), mgmtFee: sum('mgmtFee'), ffe: sum('ffe'), turnover: sum('turnover'), net: sum('net') },
  };
}

/**
 * Phase 46: hoa hồng kỹ thuật viên spa theo ngày ghi nhận. Trước khi tính, ghi nhận nốt các lịch đã hoàn tất nay đã thu đủ.
 * Lịch hoàn tất chưa thu đủ (folio spa còn nợ) chưa có hoa hồng, liệt kê riêng ở dòng "Chờ thu".
 */
export async function spaCommission(db: PrismaService, pid: string, from: IsoDate, to: IsoDate): Promise<Out> {
  const pending = await db.spaAppointment.findMany({ where: { propertyId: pid, status: 'COMPLETED', commissionAccruedAt: null, folioLineId: { not: null } }, select: { id: true } });
  for (const p of pending) await db.$transaction((tx) => accrueCommissionTx(tx, p.id));
  const start = new Date(`${from}T00:00:00+07:00`);
  const end = new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000);
  const appts = await db.spaAppointment.findMany({
    where: { propertyId: pid, status: 'COMPLETED', OR: [{ commissionAccruedAt: { gte: start, lt: end } }, { commissionAccruedAt: null, startsAt: { gte: start, lt: end } }] },
    include: { therapist: { select: { name: true } } },
  });
  const lineIds = appts.filter((a) => a.commissionAccruedAt && a.folioLineId).map((a) => a.folioLineId!);
  const lines = lineIds.length ? await db.folioLine.findMany({ where: { OR: [{ id: { in: lineIds } }, { reversalOfId: { in: lineIds } }] }, select: { id: true, reversalOfId: true, gross: true } }) : [];
  const baseOf = (lid: string) => lines.filter((l) => l.id === lid || l.reversalOfId === lid).reduce((a, l) => a + l.gross, 0n);
  const by = new Map<string, { therapist: string; count: number; base: bigint; commission: bigint; waiting: number }>();
  for (const a of appts) {
    const r = by.get(a.therapistId) ?? { therapist: a.therapist.name, count: 0, base: 0n, commission: 0n, waiting: 0 };
    if (a.commissionAccruedAt) {
      r.count++;
      r.base += baseOf(a.folioLineId!);
      r.commission += a.commissionAmount ?? 0n;
    } else r.waiting++;
    by.set(a.therapistId, r);
  }
  const rows = [...by.values()].sort((a, b) => a.therapist.localeCompare(b.therapist, 'vi'));
  const sum = (k: 'count' | 'waiting') => rows.reduce((a, r) => a + r[k], 0);
  return {
    subtitle: `Từ ${fmtDate(from)} đến ${fmtDate(to)}: hoa hồng chỉ tính cho lịch đã hoàn tất và đã thu đủ tiền (thu tại spa) hoặc đã ghi vào phòng khách đang ở`,
    columns: [{ key: 'therapist', label: 'Kỹ thuật viên' }, { key: 'count', label: 'Số lịch tính hoa hồng' }, { key: 'base', label: 'Doanh thu tính hoa hồng', type: 'money' }, { key: 'commission', label: 'Hoa hồng', type: 'money' }, { key: 'waiting', label: 'Lịch chờ thu tiền' }],
    rows,
    totals: { therapist: 'Cộng', count: sum('count'), base: rows.reduce((a, r) => a + r.base, 0n), commission: rows.reduce((a, r) => a + r.commission, 0n), waiting: sum('waiting') },
  };
}
