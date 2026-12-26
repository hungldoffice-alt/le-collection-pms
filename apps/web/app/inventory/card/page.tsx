import { FilterForm } from '@/components/pms/filter-form';
import { DateInput } from '@/components/pms/date-input';
import Link from 'next/link';
import type { StockCard } from '@/lib/api';
import { api } from '@/lib/server-api';
import { Money, PageHeader } from '@/components/pms/layout';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';
import { DOC_VI } from '../labels';
import { EmptyState } from '@/components/pms/layout';
import { ui } from '@/lib/ui';

const qty = (s: string) => Number(s).toLocaleString('vi-VN', { maximumFractionDigits: 4 });

/** Thẻ kho: tồn đầu kỳ, từng lần nhập/xuất và tồn sau mỗi lần, theo một mặt hàng tại một kho */
export default async function StockCardPage(
  props: { searchParams: Promise<{ warehouse?: string; item?: string; from?: string; to?: string }> }
) {
  const sp = await props.searchParams;
  if (!sp.warehouse || !sp.item) return <EmptyState heading title="Thẻ kho: chưa chọn mặt hàng" description="Mở thẻ kho bằng cách bấm vào một mặt hàng ở trang Kho và mua hàng." action={<a href="/inventory" className={ui.ghost}>Về Kho và mua hàng</a>} />;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const from = sp.from ?? `${today.slice(0, 4)}-01-01`;
  const to = sp.to ?? today;
  const c = await api<StockCard>(`/stock/card?warehouseId=${sp.warehouse}&itemId=${sp.item}&from=${from}&to=${to}`);
  return (
    <div className="space-y-4">
      <Link href={`/inventory?warehouse=${sp.warehouse}`} className="text-sm text-muted-foreground hover:text-foreground">← Tồn kho</Link>
      <PageHeader title={`Thẻ kho: ${c.item.name}`} description={`${c.item.code} · ${c.warehouse.name} (${c.warehouse.code}) · đơn vị ${c.item.unit}`} />
      <FilterForm className="flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="warehouse" value={sp.warehouse} />
        <input type="hidden" name="item" value={sp.item} />
        <label className="space-y-1">Từ ngày<DateInput name="from" defaultValue={from} className="block h-11 rounded-md border px-2" /></label>
        <label className="space-y-1">Đến ngày<DateInput name="to" defaultValue={to} className="block h-11 rounded-md border px-2" /></label>
      </FilterForm>
      <Table>
        <TableHeader><TableRow><TableHead>Ngày</TableHead><TableHead>Phiếu</TableHead><TableHead>Diễn giải</TableHead><TableHead className="text-right">Nhập</TableHead><TableHead className="text-right">Xuất</TableHead><TableHead className="text-right">Tồn</TableHead><TableHead className="text-right">Giá trị tồn</TableHead></TableRow></TableHeader>
        <TableBody>
          <TableRow className="bg-muted/40"><TableCell colSpan={5}>Tồn đầu kỳ</TableCell><TableCell className="text-right tabular-nums">{qty(c.opening.qty)}</TableCell><TableCell className="text-right"><Money value={c.opening.value} /></TableCell></TableRow>
          {c.moves.map((m) => {
            const inn = Number(m.qty) > 0;
            return (
              <TableRow key={m.id} className={cn(m.doc.status === 'CANCELLED' && 'text-muted-foreground')}>
                <TableCell>{dmy(m.moveDate)}</TableCell>
                <TableCell className="font-mono text-xs">{m.doc.docNo}</TableCell>
                <TableCell>{DOC_VI[m.doc.type]}: {m.doc.description}</TableCell>
                <TableCell className="text-right tabular-nums">{inn ? qty(m.qty) : ''}</TableCell>
                <TableCell className="text-right tabular-nums">{inn ? '' : qty(String(-Number(m.qty)))}</TableCell>
                <TableCell className="text-right tabular-nums">{qty(m.balanceQty)}</TableCell>
                <TableCell className="text-right"><Money value={m.balanceValue} /></TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
