'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { DateInput } from '@/components/pms/date-input';
import { effectiveDefaultVatBp, followVatDate, suggestedVatBp } from '@lc/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Property, PurchaseOrderRow, PurchaseRequestRow, SoleSourceRow, StockBalanceRow, StockDocType, StockItem, Supplier, Warehouse } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { useConfirm } from '@/components/pms/confirm';
import { propertyShort } from '@/components/pms/property';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { DEPTS, DOC_VI, GROUP_VI } from './labels';
import { cancelDoc, cancelOrder, cancelRequest, createDoc, createItem, createOrder, createRequest, createWarehouse, decideRequest, receiveOrder, updateItem } from './actions';

const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const VAT_OPTS: [string, string][] = [['', 'Không có hoá đơn GTGT'], ['0', '0%'], ['500', '5%'], ['800', '8%'], ['1000', '10%']];
const digits = (v: string) => v.replace(/\D/g, '');
const decimal = (v: string) => v.replace(/[^\d.]/g, '').replace(/^(\d*\.\d{0,4}).*$/, '$1');
/** Tiền dòng = số lượng × đơn giá, làm tròn đồng (khớp cách tính của máy chủ) */
const lineAmount = (qty: string, price: string) => {
  if (!qty || !price) return 0n;
  const [i, f = ''] = qty.split('.');
  const scaled = BigInt(i || '0') * 10000n + BigInt((f + '0000').slice(0, 4));
  return (scaled * BigInt(price) + 5000n) / 10000n;
};

function useAct() {
  const router = useRouter();
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const go = <T,>(fn: () => Promise<{ error?: string; data?: T }>, after?: (d: T) => void) =>
    start(async () => {
      setErr('');
      const r = await fn();
      if (r.error) return setErr(r.error);
      after?.(r.data as T);
      router.refresh();
    });
  const note = err ? <Alert variant="destructive" className="text-sm">{err}</Alert> : null;
  return { go, pending, note, setErr, err };
}

type Row = { itemId: string; qty: string; unitPrice: string; lotNo?: string; expiryDate?: string };

/** Bảng nhập dòng hàng: chọn mặt hàng, số lượng, đơn giá (nếu cần) */
function LinesEditor({ rows, setRows, items, price, qtyLabel = 'Số lượng', hint, lots }: { rows: Row[]; setRows: (r: Row[]) => void; items: StockItem[]; price?: 'required' | 'optional'; qtyLabel?: string; hint?: (itemId: string) => string | undefined; lots?: boolean }) {
  const used = new Set(rows.map((r) => r.itemId));
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      {rows.map((r, i) => {
        const it = items.find((x) => x.id === r.itemId);
        return (
          <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-md border p-2 sm:grid-cols-[1fr_7rem_8rem_auto] sm:border-0 sm:p-0">
            <select className={cn(ui.input, 'col-span-2 sm:col-span-1')} value={r.itemId} onChange={(e) => set(i, { itemId: e.target.value })} aria-label="Mặt hàng">
              <option value="">Chọn mặt hàng</option>
              {items.filter((x) => x.id === r.itemId || !used.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name} ({x.unit})</option>)}
            </select>
            <label className="text-xs text-muted-foreground sm:contents">
              <span className="sm:sr-only">{qtyLabel}{it ? ` (${it.unit})` : ''}</span>
              <input className={ui.input} inputMode="decimal" placeholder={qtyLabel} value={r.qty} onChange={(e) => set(i, { qty: decimal(e.target.value) })} />
            </label>
            {price ? (
              <label className="text-xs text-muted-foreground sm:contents">
                <span className="sm:sr-only">Đơn giá</span>
                <input className={ui.input} inputMode="numeric" placeholder={price === 'required' ? 'Đơn giá' : 'Đơn giá (nếu có)'} value={r.unitPrice} onChange={(e) => set(i, { unitPrice: digits(e.target.value) })} />
              </label>
            ) : <span className="hidden sm:block" />}
            <button type="button" className={cn(ui.small, 'self-end sm:self-auto')} aria-label="Bỏ dòng" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
            {lots && it?.perishable && (
              <div className="col-span-full grid grid-cols-2 gap-2 sm:max-w-md">
                <label className="text-xs text-muted-foreground">Số lô<input className={ui.input} value={r.lotNo ?? ''} onChange={(e) => set(i, { lotNo: e.target.value })} /></label>
                <label className="text-xs text-muted-foreground">Hạn dùng (bắt buộc)<DateInput className={ui.input} value={r.expiryDate ?? ''} onChange={(e) => set(i, { expiryDate: e.target.value })} /></label>
              </div>
            )}
            {r.itemId && hint?.(r.itemId) && <p className="col-span-full text-xs text-muted-foreground">{hint(r.itemId)}</p>}
          </div>
        );
      })}
      <button type="button" className={ui.small} onClick={() => setRows([...rows, { itemId: '', qty: '', unitPrice: '' }])}><Plus className="size-4" /> Thêm dòng</button>
    </div>
  );
}

const DOC_HELP: Record<StockDocType, string> = {
  RECEIPT: 'Ghi Nợ 152/153/156 và 1331, Có 331 theo nhà cung cấp (hoặc 1111/1121 nếu trả ngay). Có số hoá đơn thì hoá đơn vào bảng kê mua vào.',
  ISSUE: 'Xuất theo giá bình quân. Ghi Nợ chi phí (mặc định theo mặt hàng, thường 632), Có tài khoản kho.',
  TRANSFER: 'Chuyển theo giá bình quân. Khác cơ sở thì ghi sổ chuyển giá trị tồn giữa hai cơ sở.',
  COUNT: 'Nhập số đếm thực tế. Thiếu ghi Nợ 1381, thừa ghi Có 3388, theo giá bình quân hiện tại.',
};

/** Lập phiếu nhập, xuất, chuyển kho hoặc kiểm kê */
export function DocDialog({ type, warehouses, items, suppliers, balances, defaultWarehouse }: { type: StockDocType; warehouses: Warehouse[]; items: StockItem[]; suppliers: Supplier[]; balances: StockBalanceRow[]; defaultWarehouse?: string }) {
  const [open, setOpen] = useState(false);
  const blank = { warehouseId: defaultWarehouse ?? warehouses[0]?.id ?? '', toWarehouseId: '', docDate: '', description: '', payMethod: 'SUPPLIER', supplierId: '', invoiceSerial: '', invoiceNo: '', invoiceDate: '', vatRateBp: '', vat: '', expenseAccount: '', usaliDept: '' };
  const [f, setF] = useState(blank);
  const [rows, setRows] = useState<Row[]>([{ itemId: '', qty: '', unitPrice: '' }]);
  const { go, pending, note, setErr } = useAct();
  const wh = warehouses.find((w) => w.id === f.warehouseId);
  const bal = (itemId: string) => balances.find((b) => b.warehouseId === f.warehouseId && b.item.id === itemId);
  const hint = (itemId: string) => {
    const b = bal(itemId);
    const it = items.find((x) => x.id === itemId);
    return b ? `Tồn ${b.qty} ${it?.unit ?? ''}, giá bình quân ${money(b.avgCost)} đ` : type === 'RECEIPT' ? undefined : 'Kho này chưa có hàng';
  };
  const net = type === 'RECEIPT' ? rows.reduce((a, r) => a + lineAmount(r.qty, r.unitPrice), 0n) : 0n;
  const vatCalc = f.vatRateBp ? (net * BigInt(f.vatRateBp) + 5000n) / 10000n : 0n;
  const ok = f.warehouseId && f.description.trim().length >= 2 && rows.length > 0 && rows.every((r) => r.itemId && r.qty && (type !== 'RECEIPT' || (r.unitPrice && (!items.find((x) => x.id === r.itemId)?.perishable || r.expiryDate)))) && (type !== 'TRANSFER' || (f.toWarehouseId && f.toWarehouseId !== f.warehouseId)) && (type !== 'RECEIPT' || f.payMethod !== 'SUPPLIER' || f.supplierId);
  const submit = () => {
    const body: Record<string, unknown> = { type, warehouseId: f.warehouseId, description: f.description.trim(), lines: rows.map((r) => ({ itemId: r.itemId, qty: r.qty, ...(type === 'RECEIPT' || (type === 'COUNT' && r.unitPrice) ? { unitPrice: r.unitPrice } : {}), ...(type === 'RECEIPT' && r.expiryDate ? { expiryDate: r.expiryDate } : {}), ...(type === 'RECEIPT' && r.lotNo ? { lotNo: r.lotNo.trim() } : {}) })) };
    if (f.docDate) body.docDate = f.docDate;
    if (type === 'TRANSFER') body.toWarehouseId = f.toWarehouseId;
    if (type === 'ISSUE') Object.assign(body, f.expenseAccount ? { expenseAccount: f.expenseAccount } : {}, f.usaliDept ? { usaliDept: f.usaliDept } : {});
    if (type === 'RECEIPT') {
      Object.assign(body, { payMethod: f.payMethod }, f.supplierId ? { supplierId: f.supplierId } : {});
      if (f.invoiceNo) Object.assign(body, { invoiceSerial: f.invoiceSerial, invoiceNo: f.invoiceNo, invoiceDate: f.invoiceDate });
      if (f.vatRateBp) body.vatRateBp = Number(f.vatRateBp);
      if (f.vat) body.vat = f.vat;
    }
    go(() => createDoc(body), () => { setOpen(false); setF(blank); setRows([{ itemId: '', qty: '', unitPrice: '' }]); });
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: ['invoiceNo', 'vat'].includes(k) ? digits(e.target.value) : e.target.value });
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); }}>
      <DialogTrigger className={type === 'RECEIPT' ? ui.primary : ui.ghost}>{DOC_VI[type]}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Lập phiếu {DOC_VI[type].toLowerCase()}</DialogTitle><DialogDescription>{DOC_HELP[type]}</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">{type === 'TRANSFER' ? 'Kho xuất' : 'Kho'}<select className={ui.input} value={f.warehouseId} onChange={set('warehouseId')}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}</select></label>
          {type === 'TRANSFER' ? (
            <label className="space-y-1">Kho nhận<select className={ui.input} value={f.toWarehouseId} onChange={set('toWarehouseId')}><option value="">Chọn kho nhận</option>{warehouses.filter((w) => w.id !== f.warehouseId).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}{w.propertyId !== wh?.propertyId ? ` (${propertyShort(w.propertyId)})` : ''}</option>)}</select></label>
          ) : (
            <label className="space-y-1">Ngày phiếu<DateInput className={ui.input} value={f.docDate} onChange={set('docDate')} /><span className="text-xs text-muted-foreground">Để trống = ngày kinh doanh</span></label>
          )}
          <label className="space-y-1 sm:col-span-2">Diễn giải<input className={ui.input} value={f.description} onChange={set('description')} placeholder={type === 'ISSUE' ? 'Xuất bếp ca sáng' : type === 'COUNT' ? 'Kiểm kê cuối tháng' : ''} /></label>
          {type === 'RECEIPT' && (
            <>
              <label className="space-y-1">Thanh toán<select className={ui.input} value={f.payMethod} onChange={set('payMethod')}><option value="SUPPLIER">Ghi công nợ nhà cung cấp (331)</option><option value="CASH">Trả tiền mặt (1111)</option><option value="BANK">Chuyển khoản (1121)</option></select></label>
              <label className="space-y-1">Nhà cung cấp<select className={ui.input} value={f.supplierId} onChange={set('supplierId')}><option value="">{f.payMethod === 'SUPPLIER' ? 'Chọn nhà cung cấp' : 'Không ghi nhà cung cấp'}</option>{suppliers.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></label>
              <label className="space-y-1">Ký hiệu hoá đơn<input className={ui.input} value={f.invoiceSerial} onChange={set('invoiceSerial')} placeholder="1C26TAA" /></label>
              <label className="space-y-1">Số hoá đơn<input className={ui.input} inputMode="numeric" value={f.invoiceNo} onChange={set('invoiceNo')} /></label>
              <label className="space-y-1">Ngày hoá đơn<DateInput className={ui.input} value={f.invoiceDate} onChange={set('invoiceDate')} /></label>
              <label className="space-y-1">Thuế suất GTGT<select className={ui.input} value={f.vatRateBp} onChange={set('vatRateBp')}>{VAT_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            </>
          )}
          {type === 'ISSUE' && (
            <>
              <label className="space-y-1">Bộ phận dùng<select className={ui.input} value={f.usaliDept} onChange={set('usaliDept')}><option value="">Theo kho ({wh?.usaliDept ?? 'không gắn'})</option>{DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <label className="space-y-1">TK chi phí<input className={ui.input} inputMode="numeric" value={f.expenseAccount} onChange={(e) => setF({ ...f, expenseAccount: digits(e.target.value) })} placeholder="Theo mặt hàng (632…)" /></label>
            </>
          )}
        </div>
        <LinesEditor rows={rows} setRows={setRows} items={items} price={type === 'RECEIPT' ? 'required' : type === 'COUNT' ? 'optional' : undefined} qtyLabel={type === 'COUNT' ? 'Số đếm thực tế' : 'Số lượng'} hint={hint} lots={type === 'RECEIPT'} />
        {type === 'RECEIPT' && net > 0n && (
          <p className="text-sm">Tiền hàng <b className="tabular-nums">{money(net)}</b> đ{f.vatRateBp ? <> · thuế <span className="tabular-nums">{money(f.vat || vatCalc)}</span> đ · tổng <b className="tabular-nums">{money(net + (f.vat ? BigInt(f.vat) : vatCalc))}</b> đ</> : null}</p>
        )}
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={submit}>Ghi phiếu {DOC_VI[type].toLowerCase()}</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Huỷ phiếu kho: phát sinh ngược và bút toán đảo ở ngày kinh doanh hiện tại */
export function CancelDocButton({ id, docNo }: { id: string; docNo: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const { go, pending, note } = useAct();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.ghost}>Huỷ phiếu</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Huỷ phiếu {docNo}?</DialogTitle><DialogDescription>Tồn kho được trả lại như trước khi ghi phiếu và sổ cái có chứng từ đảo ở ngày kinh doanh hiện tại. Không thể hoàn tác.</DialogDescription></DialogHeader>
        <input className={ui.input} placeholder="Lý do (ít nhất 5 ký tự)" aria-label="Lý do (ít nhất 5 ký tự)" value={reason} onChange={(e) => setReason(e.target.value)} />
        {note}
        <DialogFooter><GuardButton className={ui.danger} disabled={pending} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => go(() => cancelDoc(id, reason.trim()), () => setOpen(false))}>Huỷ phiếu</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Thêm hoặc sửa mặt hàng */
export function ItemDialog({ item }: { item?: StockItem }) {
  const [open, setOpen] = useState(false);
  const init = { code: item?.code ?? '', name: item?.name ?? '', unit: item?.unit ?? '', group: item?.group ?? 'FOOD', inventoryAccount: item?.inventoryAccount ?? '152', expenseAccount: item?.expenseAccount ?? '632', reorderLevel: item?.reorderLevel ? String(Number(item.reorderLevel)) : '', perishable: item?.perishable ?? false, transitLeadDays: item?.transitLeadDays != null ? String(item.transitLeadDays) : '', isActive: item?.isActive ?? true };
  const [f, setF] = useState(init);
  const { go, pending, note } = useAct();
  const save = () =>
    item
      ? go(() => updateItem(item.id, { name: f.name, unit: f.unit, group: f.group, expenseAccount: f.expenseAccount, reorderLevel: f.reorderLevel || null, perishable: f.perishable, transitLeadDays: f.transitLeadDays ? Number(f.transitLeadDays) : null, isActive: f.isActive }), () => setOpen(false))
      : go(() => createItem({ code: f.code.toUpperCase(), name: f.name, unit: f.unit, group: f.group, inventoryAccount: f.inventoryAccount, expenseAccount: f.expenseAccount, perishable: f.perishable, ...(f.reorderLevel ? { reorderLevel: f.reorderLevel } : {}), ...(f.transitLeadDays ? { transitLeadDays: Number(f.transitLeadDays) } : {}) }), () => { setOpen(false); setF(init); });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={item ? ui.small : ui.primary}>{item ? 'Sửa' : 'Thêm mặt hàng'}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{item ? `Sửa ${item.code}` : 'Thêm mặt hàng'}</DialogTitle><DialogDescription>Mức tồn tối thiểu dùng để cảnh báo cần mua thêm.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Mã hàng<input className={ui.input} disabled={!!item} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="BEV-COKE" /></label>
          <label className="space-y-1">Đơn vị tính<input className={ui.input} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="chai, kg…" /></label>
          <label className="space-y-1 sm:col-span-2">Tên hàng<input className={ui.input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="space-y-1">Nhóm<select className={ui.input} value={f.group} onChange={(e) => setF({ ...f, group: e.target.value as StockItem['group'] })}>{Object.entries(GROUP_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="space-y-1">TK kho<select className={ui.input} disabled={!!item} value={f.inventoryAccount} onChange={(e) => setF({ ...f, inventoryAccount: e.target.value })}><option value="152">152 Nguyên liệu, vật liệu</option><option value="153">153 Công cụ, dụng cụ</option><option value="156">156 Hàng hoá</option></select></label>
          <label className="space-y-1">TK chi phí khi xuất<input className={ui.input} inputMode="numeric" value={f.expenseAccount} onChange={(e) => setF({ ...f, expenseAccount: digits(e.target.value) })} /></label>
          <label className="space-y-1">Tồn tối thiểu<input className={ui.input} inputMode="decimal" value={f.reorderLevel} onChange={(e) => setF({ ...f, reorderLevel: decimal(e.target.value) })} /></label>
          <label className="space-y-1">Ngày hàng đi đường ra đảo<input className={ui.input} inputMode="numeric" placeholder="mặc định của máy chủ" value={f.transitLeadDays} onChange={(e) => setF({ ...f, transitLeadDays: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.perishable} onChange={(e) => setF({ ...f, perishable: e.target.checked })} /> Có hạn dùng (nhập ghi lô, hạn; xuất theo hạn gần nhất trước)</label>
          {item && <label className="flex items-center gap-2"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Đang dùng</label>}
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!f.code && 'mã', !f.name && 'tên', !f.unit && 'đơn vị tính']} onClick={save}>{item ? 'Lưu mặt hàng' : 'Thêm mặt hàng'}</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function WarehouseDialog({ props }: { props: Property[] }) {
  const [open, setOpen] = useState(false);
  const init = { code: '', name: '', propertyId: props[0]?.id ?? '', usaliDept: 'FB' };
  const [f, setF] = useState(init);
  const { go, pending, note } = useAct();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.ghost}>Thêm kho</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Thêm kho</DialogTitle><DialogDescription>Mỗi kho thuộc một cơ sở và một bộ phận (để ghi chi phí khi xuất).</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Mã kho<input className={ui.input} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="BOUTIQUE-SPA" /></label>
          <label className="space-y-1">Tên kho<input className={ui.input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="space-y-1">Cơ sở<select className={ui.input} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="space-y-1">Bộ phận<select className={ui.input} value={f.usaliDept} onChange={(e) => setF({ ...f, usaliDept: e.target.value })}>{DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!f.code && 'mã', !f.name && 'tên']} onClick={() => go(() => createWarehouse(f), () => { setOpen(false); setF(init); })}>Thêm kho</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- mua hàng

export function RequestDialog({ props, items, lowItems, capex = [] }: { props: Property[]; items: StockItem[]; lowItems: string[]; capex?: { id: string; code: string; name: string; propertyId: string }[] }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ propertyId: props[0]?.id ?? '', department: 'FB', neededBy: '', note: '', capexProjectId: '' });
  const [offReason, setOffReason] = useState('');
  const [rows, setRows] = useState<Row[]>(lowItems.length ? lowItems.map((itemId) => ({ itemId, qty: '', unitPrice: '' })) : [{ itemId: '', qty: '', unitPrice: '' }]);
  const { go, pending, note, err } = useAct();
  const ask = useConfirm();
  const ok = f.propertyId && rows.length && rows.every((r) => r.itemId && r.qty);
  const body = (extra: Record<string, unknown> = {}) => ({ ...f, neededBy: f.neededBy || undefined, note: f.note || undefined, capexProjectId: f.capexProjectId || undefined, lines: rows.map((r) => ({ itemId: r.itemId, qty: r.qty, ...(r.unitPrice ? { estPrice: r.unitPrice } : {}) })), ...extra });
  // Phase 139: cơ sở cùng cụm còn hàng chuyển được → 409; đề xuất điều chuyển, hoặc ghi lý do mua ngoài
  const transferBlocked = /còn hàng chuyển được/i.test(err);
  // Phase 147: mua cho dự án cải tạo mà có mặt hàng lệch quy chuẩn thương hiệu → 409; đổi mặt hàng hoặc ghi lý do
  const offSpecBlocked = /lệch quy chuẩn thương hiệu/i.test(err);
  const projects = capex.filter((c) => c.propertyId === f.propertyId);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.primary}>Lập yêu cầu mua</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Lập yêu cầu mua</DialogTitle><DialogDescription>Quản lý cơ sở duyệt, sau đó kế toán lên đơn mua gửi nhà cung cấp.{lowItems.length ? ' Đã điền sẵn các mặt hàng dưới mức tồn tối thiểu.' : ''}</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <label className="space-y-1">Cơ sở<select className={ui.input} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value, capexProjectId: '' })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="space-y-1">Bộ phận<select className={ui.input} value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>{DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="space-y-1">Cần trước ngày<DateInput className={ui.input} value={f.neededBy} onChange={(e) => setF({ ...f, neededBy: e.target.value })} /></label>
          <label className="space-y-1 sm:col-span-2">Ghi chú<input className={ui.input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          <label className="space-y-1">Dự án cải tạo<select className={ui.input} value={f.capexProjectId} onChange={(e) => setF({ ...f, capexProjectId: e.target.value })}><option value="">Không thuộc dự án</option>{projects.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}</select></label>
        </div>
        <LinesEditor rows={rows} setRows={setRows} items={items} price="optional" />
        {note}
        {offSpecBlocked && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <input className={cn(ui.input, 'h-11 min-w-64 flex-1')} placeholder="Lý do mua lệch quy chuẩn (hết mẫu, thay thế tạm…)" aria-label="Lý do mua lệch quy chuẩn (hết mẫu, thay thế tạm…)" value={offReason} onChange={(e) => setOffReason(e.target.value)} />
            <button className={ui.ghost} disabled={pending || offReason.trim().length < 10} onClick={() => go(() => createRequest(body({ offSpecReason: offReason.trim() })), () => { setOpen(false); setOffReason(''); })}>Gửi kèm lý do</button>
            <a className={ui.link} href="/inventory/brand-specs">Xem danh mục quy chuẩn</a>
          </div>
        )}
        {transferBlocked && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <a className={ui.ghost} href={`/inventory/rebalance?property=${f.propertyId}`}>Đề xuất điều chuyển từ cơ sở cùng cụm</a>
            <button className={ui.ghost} disabled={pending} onClick={async () => {
              const r = await ask({ action: 'pc.buy_despite_transfer', subject: 'Yêu cầu mua ngoài', details: [err, 'Lý do được lưu trên yêu cầu mua và nhật ký kiểm soát'] });
              if (r?.reason) go(() => createRequest(body({ transferOverrideReason: r.reason })), () => setOpen(false));
            }}>Vẫn mua ngoài (ghi lý do)</button>
          </div>
        )}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={() => go(() => createRequest(body()), () => setOpen(false))}>Gửi yêu cầu</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RequestActions({ r, canDecide, canCancel, canWaive = false }: { r: PurchaseRequestRow; canDecide: boolean; canCancel: boolean; canWaive?: boolean }) {
  const [rejecting, setRejecting] = useState(false);
  const [why, setWhy] = useState('');
  const { go, pending, note } = useAct();
  const ask = useConfirm();
  // Phase 147: yêu cầu mua cho dự án cải tạo có mặt hàng lệch quy chuẩn: chỉ người có quyền duyệt lệch mới duyệt được
  const needsWaiver = !!r.capexProjectId && !!r.offSpecLines;
  const approve = async () => {
    if (!needsWaiver) return go(() => decideRequest(r.id, 'APPROVE'));
    const c = await ask({ action: 'pc.spec_waive', subject: `${r.requestNo}: ${r.offSpecLines} mặt hàng lệch quy chuẩn`, details: [`Lý do người lập: ${r.offSpecReason ?? ''}`, 'Tên người duyệt lệch được lưu trên yêu cầu mua và nhật ký kiểm soát'] });
    if (c?.reason) go(() => decideRequest(r.id, 'APPROVE', c.reason));
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canDecide && r.status === 'SUBMITTED' && !rejecting && (
        <>
          {(!needsWaiver || canWaive) && <button className={ui.small} disabled={pending} onClick={approve}>{needsWaiver ? 'Duyệt lệch quy chuẩn' : 'Duyệt'}</button>}
          <button className={ui.small} disabled={pending} onClick={() => setRejecting(true)}>Từ chối</button>
        </>
      )}
      {rejecting && (
        <>
          <input className={cn(ui.input, 'h-11 w-48')} placeholder="Lý do từ chối" aria-label="Lý do từ chối" value={why} onChange={(e) => setWhy(e.target.value)} />
          <button className={ui.small} disabled={pending || !why.trim()} onClick={() => go(() => decideRequest(r.id, 'REJECT', why.trim()), () => setRejecting(false))}>Từ chối</button>
        </>
      )}
      {canCancel && (r.status === 'SUBMITTED' || r.status === 'APPROVED' || r.status === 'BUDGET_OVERRIDE_REQUIRED') && <button className={ui.small} disabled={pending} onClick={() => go(() => cancelRequest(r.id))}>Huỷ yêu cầu</button>}
      {note}
    </div>
  );
}

/**
 * Lập đơn mua; có yêu cầu mua đã duyệt thì điền sẵn mặt hàng, số lượng và nhà cung cấp báo giá thấp nhất.
 * Phase 113 / 115: đơn từ ngưỡng cần đủ báo giá (hoặc ngoại lệ một nguồn đã duyệt); không chọn giá thấp nhất phải ghi lý do;
 * vượt ngân sách bộ phận thì ban giám đốc ghi lý do duyệt vượt.
 */
export function OrderDialog({ warehouses, suppliers, items, request, label = 'Lập đơn mua', soleSources = [], canOverride = false, rfqThreshold }: { warehouses: Warehouse[]; suppliers: Supplier[]; items: StockItem[]; request?: PurchaseRequestRow; label?: string; soleSources?: SoleSourceRow[]; canOverride?: boolean; rfqThreshold?: string }) {
  const [open, setOpen] = useState(false);
  const whs = request ? warehouses.filter((w) => w.propertyId === request.propertyId) : warehouses;
  const quotes = request?.quotes ?? [];
  const cheapest = quotes.length ? quotes.reduce((a, q) => (BigInt(q.total) < BigInt(a.total) ? q : a)) : null;
  const [f, setF] = useState({ supplierId: cheapest?.supplierId ?? '', warehouseId: whs[0]?.id ?? '', expectedDate: '', vatRateBp: String(suggestedVatBp(vnToday())), note: '', soleSourceExceptionId: '', rfqJustification: '', budgetOverrideReason: '' });
  const [rows, setRows] = useState<Row[]>(request ? request.lines.map((l) => ({ itemId: l.itemId, qty: String(Number(l.qty)), unitPrice: l.estPrice ?? '' })) : [{ itemId: '', qty: '', unitPrice: '' }]);
  const { go, pending, note } = useAct();
  const total = rows.reduce((a, r) => a + lineAmount(r.qty, r.unitPrice), 0n);
  const ok = f.supplierId && f.warehouseId && rows.length && rows.every((r) => r.itemId && r.qty && r.unitPrice);
  const propertyId = whs.find((w) => w.id === f.warehouseId)?.propertyId;
  const exceptions = soleSources.filter((x) => x.status === 'APPROVED' && x.supplierId === f.supplierId && x.propertyId === propertyId && (!x.requestId || x.requestId === request?.id));
  const chosen = quotes.find((q) => q.supplierId === f.supplierId);
  const notCheapest = !!chosen && !!cheapest && BigInt(chosen.total) > BigInt(cheapest.total);
  const needsRfq = !!rfqThreshold && total >= BigInt(rfqThreshold);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={request ? ui.small : ui.primary}>{label}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Lập đơn mua{request ? ` từ ${request.requestNo}` : ''}</DialogTitle><DialogDescription>Đơn gửi nhà cung cấp. Thủ kho nhận hàng theo đơn, có thể nhận nhiều lần.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Nhà cung cấp<select className={ui.input} value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })}><option value="">Chọn nhà cung cấp</option>{suppliers.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></label>
          <label className="space-y-1">Kho nhận<select className={ui.input} value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })}>{whs.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}</select></label>
          <label className="space-y-1">Ngày giao dự kiến<DateInput className={ui.input} value={f.expectedDate} onChange={(e) => setF({ ...f, expectedDate: e.target.value, vatRateBp: followVatDate(f.vatRateBp, f.expectedDate || vnToday(), e.target.value) })} /></label>
          <label className="space-y-1">Thuế suất hoá đơn<select className={ui.input} value={f.vatRateBp} onChange={(e) => setF({ ...f, vatRateBp: e.target.value })}>{VAT_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        </div>
        <LinesEditor rows={rows} setRows={setRows} items={items} price="required" />
        {total > 0n && <p className="text-sm">Tiền hàng trước thuế <b className="tabular-nums">{money(total)}</b> đ</p>}
        {quotes.length > 0 && <p className="text-xs text-muted-foreground">Báo giá trong yêu cầu: {quotes.map((q) => `${q.supplier.name} ${money(q.total)} đ`).join('; ')}.</p>}
        {needsRfq && !quotes.length && !exceptions.length && <p className="text-xs text-warning">Đơn từ {money(rfqThreshold!)} đ (cộng các đơn cùng nhà cung cấp trong tuần) cần đủ báo giá trong yêu cầu mua, hoặc ngoại lệ một nguồn đã được duyệt.</p>}
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          {exceptions.length > 0 && (
            <label className="space-y-1"><span className="block text-xs text-muted-foreground">Ngoại lệ một nguồn đã duyệt</span><select className={ui.input} value={f.soleSourceExceptionId} onChange={(e) => setF({ ...f, soleSourceExceptionId: e.target.value })}><option value="">Không dùng</option>{exceptions.map((x) => <option key={x.id} value={x.id}>Trần {money(x.maxAmount)} đ · {x.reason.slice(0, 40)}</option>)}</select></label>
          )}
          {notCheapest && (
            <label className="space-y-1 sm:col-span-2"><span className="block text-xs text-muted-foreground">Lý do không chọn báo giá thấp nhất ({cheapest!.supplier.name}, {money(cheapest!.total)} đ)</span><input className={ui.input} value={f.rfqJustification} onChange={(e) => setF({ ...f, rfqJustification: e.target.value })} /></label>
          )}
          {canOverride && (
            <label className="space-y-1 sm:col-span-2"><span className="block text-xs text-muted-foreground">Lý do duyệt vượt ngân sách (chỉ điền khi đơn vượt ngân sách bộ phận, ít nhất 10 ký tự)</span><input className={ui.input} value={f.budgetOverrideReason} onChange={(e) => setF({ ...f, budgetOverrideReason: e.target.value })} /></label>
          )}
        </div>
        {note}
        <DialogFooter>
          <GuardButton
            className={ui.primary}
            disabled={pending} missing={[!ok]}
            onClick={() =>
              go(
                () =>
                  createOrder({
                    supplierId: f.supplierId, warehouseId: f.warehouseId, requestId: request?.id, expectedDate: f.expectedDate || undefined, vatRateBp: f.vatRateBp ? Number(f.vatRateBp) : undefined, note: f.note || undefined,
                    ...(f.soleSourceExceptionId ? { soleSourceExceptionId: f.soleSourceExceptionId } : {}), ...(f.rfqJustification.trim() ? { rfqJustification: f.rfqJustification.trim() } : {}), ...(f.budgetOverrideReason.trim() ? { budgetOverrideReason: f.budgetOverrideReason.trim() } : {}),
                    lines: rows.map((r) => ({ itemId: r.itemId, qty: r.qty, unitPrice: r.unitPrice })),
                  }),
                () => setOpen(false),
              )
            }
          >
            Lập đơn mua
          </GuardButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Nhận hàng theo đơn: mặc định nhận đủ phần còn lại */
export function ReceiveDialog({ order, items }: { order: PurchaseOrderRow; items: StockItem[] }) {
  const [open, setOpen] = useState(false);
  const left = (l: PurchaseOrderRow['lines'][number]) => Number(l.qty) - Number(l.receivedQty);
  const init = () => Object.fromEntries(order.lines.map((l) => [l.id, { qty: left(l) > 0 ? String(+left(l).toFixed(4)) : '', price: l.unitPrice, lotNo: '', expiryDate: '', rejected: '', rejectNote: '' }]));
  const [q, setQ] = useState<Record<string, { qty: string; price: string; lotNo: string; expiryDate: string; rejected: string; rejectNote: string }>>(init);
  const [inv, setInv] = useState({ invoiceSerial: '', invoiceNo: '', invoiceDate: '', docDate: '', rate: '' });
  // Đơn lập khi còn 8% mà hoá đơn ghi ngày đã hết giảm thuế: chọn sẵn 10%, người nhập đổi được theo hoá đơn thật
  const orderRate = order.vatRateBp === null ? '' : String(effectiveDefaultVatBp(order.vatRateBp, inv.invoiceDate || vnToday()));
  const rate = inv.rate || orderRate;
  const { go, pending, note } = useAct();
  const lines = order.lines.filter((l) => q[l.id]?.qty && Number(q[l.id].qty) > 0);
  // Phase 115: dòng chỉ trả lại hàng lỗi (không nhận) vẫn gửi để ghi kết quả kiểm hàng
  const rejects = order.lines.filter((l) => q[l.id]?.rejected && Number(q[l.id].rejected) > 0);
  const sendLines = order.lines.filter((l) => lines.includes(l) || rejects.includes(l));
  const rejectOk = rejects.every((l) => q[l.id].rejectNote.trim());
  const net = lines.reduce((a, l) => a + lineAmount(q[l.id].qty, q[l.id].price), 0n);
  const name = (id: string) => items.find((i) => i.id === id);
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setQ(init()); }}>
      <DialogTrigger className={ui.small}>Nhận hàng</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Nhận hàng {order.orderNo}</DialogTitle><DialogDescription>{order.supplier.name}. Tạo phiếu nhập kho, ghi công nợ 331. Có hoá đơn thì nhập để vào bảng kê mua vào.</DialogDescription></DialogHeader>
        <div className="space-y-2 text-sm">
          {order.lines.map((l) => {
            const it = name(l.itemId);
            return (
              <div key={l.id} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_7rem_8rem]">
                <div className="col-span-2 sm:col-span-1"><div className="font-medium">{it?.name ?? l.itemId}</div><div className="text-xs text-muted-foreground">Đặt {Number(l.qty)} {it?.unit}, đã nhận {Number(l.receivedQty)}</div></div>
                <label className="text-xs text-muted-foreground">Nhận lần này<input className={ui.input} inputMode="decimal" value={q[l.id]?.qty ?? ''} disabled={left(l) <= 0} onChange={(e) => setQ({ ...q, [l.id]: { ...q[l.id], qty: decimal(e.target.value) } })} /></label>
                <label className="text-xs text-muted-foreground">Đơn giá thực tế<input className={ui.input} inputMode="numeric" value={q[l.id]?.price ?? ''} onChange={(e) => setQ({ ...q, [l.id]: { ...q[l.id], price: digits(e.target.value) } })} /></label>
                <details className="col-span-full text-xs text-muted-foreground" open={!!q[l.id]?.rejected}>
                  <summary className="cursor-pointer">Trả lại hàng lỗi</summary>
                  <div className="mt-1 grid grid-cols-2 gap-2 sm:max-w-lg">
                    <label>Số trả lại<input className={ui.input} inputMode="decimal" value={q[l.id]?.rejected ?? ''} onChange={(e) => setQ({ ...q, [l.id]: { ...q[l.id], rejected: decimal(e.target.value) } })} /></label>
                    <label>Lý do (bắt buộc khi trả)<input className={ui.input} value={q[l.id]?.rejectNote ?? ''} onChange={(e) => setQ({ ...q, [l.id]: { ...q[l.id], rejectNote: e.target.value } })} /></label>
                  </div>
                </details>
                {it?.perishable && (
                  <div className="col-span-full grid grid-cols-2 gap-2 sm:max-w-md">
                    <label className="text-xs text-muted-foreground">Số lô<input className={ui.input} value={q[l.id]?.lotNo ?? ''} onChange={(e) => setQ({ ...q, [l.id]: { ...q[l.id], lotNo: e.target.value } })} /></label>
                    <label className="text-xs text-muted-foreground">Hạn dùng (bắt buộc)<DateInput className={ui.input} value={q[l.id]?.expiryDate ?? ''} onChange={(e) => setQ({ ...q, [l.id]: { ...q[l.id], expiryDate: e.target.value } })} /></label>
                  </div>
                )}
              </div>
            );
          })}
          <div className="grid gap-2 sm:grid-cols-5">
            <label className="text-xs text-muted-foreground">Ký hiệu HĐ<input className={ui.input} value={inv.invoiceSerial} onChange={(e) => setInv({ ...inv, invoiceSerial: e.target.value })} /></label>
            <label className="text-xs text-muted-foreground">Số HĐ<input className={ui.input} inputMode="numeric" value={inv.invoiceNo} onChange={(e) => setInv({ ...inv, invoiceNo: digits(e.target.value) })} /></label>
            <label className="text-xs text-muted-foreground">Ngày HĐ<DateInput className={ui.input} value={inv.invoiceDate} onChange={(e) => setInv({ ...inv, invoiceDate: e.target.value })} /></label>
            <label className="text-xs text-muted-foreground">Thuế suất HĐ<select className={ui.input} value={rate} disabled={!inv.invoiceNo} onChange={(e) => setInv({ ...inv, rate: e.target.value })}>{!orderRate && <option value="">Không thuế</option>}{VAT_OPTS.filter(([v]) => v).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="text-xs text-muted-foreground">Ngày nhập<DateInput className={ui.input} value={inv.docDate} onChange={(e) => setInv({ ...inv, docDate: e.target.value })} /></label>
          </div>
          {net > 0n && <p>Tiền hàng <b className="tabular-nums">{money(net)}</b> đ{inv.invoiceNo && Number(rate) ? ` + thuế ${Number(rate) / 100}%` : ''}</p>}
        </div>
        {note}
        <DialogFooter>
          <button
            className={ui.primary}
            disabled={pending || !sendLines.length || !rejectOk || lines.some((l) => name(l.itemId)?.perishable && !q[l.id].expiryDate) || (!!inv.invoiceNo && (!inv.invoiceSerial || !inv.invoiceDate))}
            onClick={() =>
              go(
                () =>
                  receiveOrder(order.id, {
                    ...(inv.docDate ? { docDate: inv.docDate } : {}), ...(inv.invoiceNo ? { invoiceSerial: inv.invoiceSerial, invoiceNo: inv.invoiceNo, invoiceDate: inv.invoiceDate, ...(rate ? { vatRateBp: Number(rate) } : {}) } : {}),
                    lines: sendLines.map((l) => ({
                      poLineId: l.id, qty: lines.includes(l) ? q[l.id].qty : '0', ...(q[l.id].price !== l.unitPrice ? { unitPrice: q[l.id].price } : {}), ...(q[l.id].expiryDate ? { expiryDate: q[l.id].expiryDate } : {}), ...(q[l.id].lotNo ? { lotNo: q[l.id].lotNo.trim() } : {}),
                      ...(rejects.includes(l) ? { rejectedQty: q[l.id].rejected, rejectNote: q[l.id].rejectNote.trim() } : {}),
                    })),
                  }),
                () => setOpen(false),
              )
            }
          >
            {lines.length ? 'Nhập kho' : 'Ghi trả lại hàng'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CancelOrderButton({ id }: { id: string }) {
  const { go, pending, note } = useAct();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={pending} onClick={() => go(() => cancelOrder(id))}>Huỷ đơn</button>
      {note}
    </span>
  );
}
