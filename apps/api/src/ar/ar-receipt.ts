import { Prisma } from '@lc/db';
import { fromDbDate, type IsoDate } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

export interface CancelledReceipt {
  receiptId: string;
  receiptNo: string;
  amount: bigint;
  /** chứng từ đảo trên sổ cái */
  voucherNo: string;
  date: IsoDate;
  by: string | null;
  description: string;
}

/**
 * Phiếu thu đã huỷ = chứng từ sổ cái của phiếu đã có bút toán đảo. Trạng thái đọc thẳng từ sổ cái (không có cột trạng thái riêng),
 * nên phiếu thu và sổ cái không thể lệch nhau, kể cả với chứng từ đã bị đảo ở màn Kế toán trước khi có nút Huỷ phiếu thu.
 */
export async function cancelledReceiptsTx(tx: Tx, where: { agentId?: string; receiptId?: string } = {}): Promise<Map<string, CancelledReceipt>> {
  const cond = where.receiptId ? Prisma.sql`r.id = ${where.receiptId}::uuid` : where.agentId ? Prisma.sql`r.agent_id = ${where.agentId}::uuid` : Prisma.sql`TRUE`;
  const rows = await tx.$queryRaw<{ id: string; receipt_no: string; amount: bigint; voucher_no: string; posting_date: Date; created_by: string | null; description: string }[]>`
    SELECT r.id, r.receipt_no, r.amount, e.voucher_no, e.posting_date, e.created_by, e.description
      FROM ar_receipts r JOIN gl_entries e ON e.reversal_of_id = r.gl_entry_id
     WHERE ${cond}`;
  return new Map(rows.map((x) => [x.id, { receiptId: x.id, receiptNo: x.receipt_no, amount: x.amount, voucherNo: x.voucher_no, date: fromDbDate(x.posting_date), by: x.created_by, description: x.description }]));
}

export interface UnlinkedReceipt {
  glEntryId: string;
  voucherNo: string;
  date: IsoDate;
  propertyId: string | null;
  agentId: string;
  method: 'CASH' | 'BANK';
  amount: bigint;
  description: string;
  createdBy: string | null;
}

/**
 * Khoản thu đối tác ghi ở màn Kế toán theo cách cũ (nút "Thu tiền đối tác", nguồn SETTLEMENT): chỉ có chứng từ sổ cái
 * Nợ 111/112, Có 131 đối tác, không có phiếu thu công nợ nên chưa cấn hoá đơn nào. Bỏ qua chứng từ đã đảo và chứng từ đã gắn phiếu thu.
 */
export async function unlinkedReceiptsTx(tx: Tx, glEntryId?: string): Promise<UnlinkedReceipt[]> {
  const one = glEntryId ? Prisma.sql`AND e.id = ${glEntryId}::uuid` : Prisma.empty;
  const rows = await tx.$queryRaw<{ id: string; voucher_no: string; voucher_type: string; posting_date: Date; property_id: string | null; description: string; created_by: string | null; agent_id: string; amount: bigint }[]>`
    SELECT e.id, e.voucher_no, e.voucher_type, e.posting_date, e.property_id, e.description, e.created_by, p.agent_id, p.amount
      FROM gl_entries e
      JOIN LATERAL (
        SELECT MIN(l.partner_id) AS agent_id, COUNT(DISTINCT l.partner_id) AS partners, SUM(l.credit - l.debit)::bigint AS amount
          FROM gl_lines l
         WHERE l.entry_id = e.id AND l.account_code LIKE '131%' AND l.partner_type = 'AGENT'
      ) p ON p.partners = 1 AND p.amount > 0
     WHERE e.source = 'SETTLEMENT' AND e.voucher_type IN ('PT', 'BC') AND e.reversal_of_id IS NULL ${one}
       AND NOT EXISTS (SELECT 1 FROM gl_entries x WHERE x.reversal_of_id = e.id)
       AND NOT EXISTS (SELECT 1 FROM ar_receipts r WHERE r.gl_entry_id = e.id)
     ORDER BY e.posting_date, e.voucher_no`;
  return rows
    .filter((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x.agent_id))
    .map((x) => ({ glEntryId: x.id, voucherNo: x.voucher_no, date: fromDbDate(x.posting_date), propertyId: x.property_id, agentId: x.agent_id, method: x.voucher_type === 'PT' ? ('CASH' as const) : ('BANK' as const), amount: x.amount, description: x.description, createdBy: x.created_by }));
}
