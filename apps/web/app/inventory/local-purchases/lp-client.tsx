'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, Plus, Trash2 } from 'lucide-react';
import { LOCAL_PURCHASE_CATEGORIES, LOCAL_PURCHASE_CATEGORY_LABEL } from '@lc/shared';
import type { StockItem, Warehouse } from '@/lib/api';
import { useConfirm } from '@/components/pms/confirm';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { createLocalPurchase, voidLocalPurchase, type LocalPurchaseInput } from './actions';
import { vnd } from './types';

type Line = { itemId: string; qty: string; unitPrice: string; expiryDate: string };
const EMPTY: Line = { itemId: '', qty: '', unitPrice: '', expiryDate: '' };

/**
 * Phase 122: phiếu mua hàng của người sản xuất / đánh bắt không có hoá đơn. Chụp ảnh hàng lúc nhận trước, ghi đủ người bán
 * (họ tên, địa chỉ, căn cước 12 số), chứng từ trả tiền; lưu là nhập kho luôn. Không sửa được, sai thì kế toán huỷ.
 */
export function LocalPurchaseForm({ pid, warehouses, items, businessDate, threshold }: { pid: string; warehouses: Warehouse[]; items: StockItem[]; businessDate: string; threshold: string }) {
  const router = useRouter();
  const ask = useConfirm();
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [photo, setPhoto] = useState<{ id: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [f, setF] = useState({ warehouseId: warehouses[0]?.id ?? '', purchaseDate: businessDate, category: 'AGRI_FISHERY_PRODUCER', sellerName: '', sellerAddress: '', sellerIdNumber: '', sellerPhone: '', purchasePlace: '', buyerName: '', payMethod: 'CASH' as 'CASH' | 'BANK', bankRef: '', note: '' });
  const [lines, setLines] = useState<Line[]>([{ ...EMPTY }]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const amount = (l: Line) => (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
  const total = lines.reduce((a, l) => a + amount(l), 0);
  const perishable = (id: string) => !!items.find((i) => i.id === id)?.perishable;

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setErr('');
    setUploading(true);
    const fd = new FormData();
    fd.append('file', file);
    const r = await fetch(`/inventory/local-purchases/photo?p=${pid}`, { method: 'POST', body: fd });
    const j = (await r.json().catch(() => ({}))) as { photoId?: string; message?: string | string[] };
    setUploading(false);
    if (!r.ok || !j.photoId) return setErr(Array.isArray(j.message) ? j.message.join(', ') : j.message ?? 'Không tải được ảnh');
    setPhoto({ id: j.photoId, name: file.name });
  };

  const problems = [
    !photo && 'chụp ảnh hàng lúc nhận',
    f.sellerName.trim().length < 3 && 'họ tên người bán',
    f.sellerAddress.trim().length < 5 && 'địa chỉ người bán',
    !/^\d{12}$/.test(f.sellerIdNumber) && 'số căn cước 12 số',
    f.purchasePlace.trim().length < 3 && 'nơi thu mua',
    f.buyerName.trim().length < 3 && 'người phụ trách thu mua',
    f.payMethod === 'BANK' && f.bankRef.trim().length < 4 && 'mã giao dịch chuyển khoản',
    !lines.every((l) => l.itemId && Number(l.qty) > 0 && /^[1-9]\d*$/.test(l.unitPrice) && (!perishable(l.itemId) || l.expiryDate)) && 'mặt hàng, số lượng, đơn giá (hạn dùng với hàng tươi)',
  ].filter(Boolean) as string[];

  const submit = async (ack = false) => {
    if (!ack && !(await ask({ action: 'iv.local_purchase', subject: `${f.sellerName.trim()} · ${vnd(total)} đ`, details: [`${lines.length} mặt hàng, nhập ${warehouses.find((w) => w.id === f.warehouseId)?.name ?? 'kho'}`, f.payMethod === 'CASH' ? 'Trả tiền mặt: tự lập phiếu chi' : `Chuyển khoản ${f.bankRef.trim()}`] }))) return;
    start(async () => {
      setErr('');
      const body: LocalPurchaseInput = {
        warehouseId: f.warehouseId, purchaseDate: f.purchaseDate, category: f.category, sellerName: f.sellerName.trim(), sellerAddress: f.sellerAddress.trim(), sellerIdNumber: f.sellerIdNumber,
        sellerPhone: f.sellerPhone.trim() || undefined, purchasePlace: f.purchasePlace.trim(), buyerName: f.buyerName.trim(), payMethod: f.payMethod, bankRef: f.payMethod === 'BANK' ? f.bankRef.trim() : undefined,
        photoId: photo!.id, note: f.note.trim() || undefined, acknowledgeCashNotDeductible: ack || undefined,
        lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, unitPrice: l.unitPrice, expiryDate: l.expiryDate || undefined })),
      };
      const r = await createLocalPurchase(pid, body);
      if (r.needAck) {
        const ok = await ask({ action: 'iv.local_purchase', subject: 'Trả tiền mặt từ ngưỡng không được trừ thuế', details: [r.error ?? '', `Ngưỡng hiện tại ${vnd(threshold)} đ cho cùng người bán trong ngày`], confirmLabel: 'Vẫn trả tiền mặt, chấp nhận không được trừ', danger: true });
        if (ok) return submit(true);
        return setErr('Chưa ghi. Đổi sang chuyển khoản nếu muốn khoản này được trừ khi tính thuế.');
      }
      if (r.error) return setErr(r.error);
      setDone(`Đã ghi ${r.ok!.purchaseNo}, nhập kho ${r.ok!.docNo}, chứng từ trả tiền ${r.ok!.paymentRef}`);
      setPhoto(null);
      setLines([{ ...EMPTY }]);
      setF((x) => ({ ...x, sellerName: '', sellerAddress: '', sellerIdNumber: '', sellerPhone: '', bankRef: '', note: '' }));
      router.refresh();
    });
  };

  if (!warehouses.length) return <p className="text-sm text-muted-foreground">Cơ sở chưa có kho. Tạo kho ở Kho và mua hàng trước.</p>;
  return (
    <section aria-label="Ghi mua không hoá đơn" className="space-y-4 rounded-xl border bg-card p-4">
      <h2 className="font-medium">Ghi lần mua mới</h2>
      <div className="flex flex-wrap items-center gap-3">
        <label className={cn(ui.ghost, 'cursor-pointer gap-2', uploading && 'opacity-50')}>
          <Camera className="size-4" />{photo ? 'Chụp lại ảnh nhận hàng' : 'Chụp ảnh hàng lúc nhận'}
          <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={uploading} onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        <span className="text-sm text-muted-foreground">{uploading ? 'Đang tải ảnh…' : photo ? `Đã có ảnh: ${photo.name}` : 'Bắt buộc, chụp trước khi nhập kho'}</span>
      </div>
      <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <label className="block space-y-1">Loại người bán
          <select className={ui.input} value={f.category} onChange={set('category')}>{LOCAL_PURCHASE_CATEGORIES.map((c) => <option key={c} value={c}>{LOCAL_PURCHASE_CATEGORY_LABEL[c]}</option>)}</select>
        </label>
        <label className="block space-y-1">Ngày mua<DateInput className={ui.input} value={f.purchaseDate} max={businessDate} onChange={(e) => setF((x) => ({ ...x, purchaseDate: e.target.value }))} /></label>
        <label className="block space-y-1">Nhập vào kho
          <select className={ui.input} value={f.warehouseId} onChange={set('warehouseId')}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        </label>
        <label className="block space-y-1">Họ tên người bán<input className={ui.input} value={f.sellerName} onChange={set('sellerName')} maxLength={120} /></label>
        <label className="block space-y-1">Số căn cước (12 số)<input className={ui.input} inputMode="numeric" autoComplete="off" value={f.sellerIdNumber} onChange={(e) => setF((x) => ({ ...x, sellerIdNumber: e.target.value.replace(/\D/g, '').slice(0, 12) }))} /></label>
        <label className="block space-y-1">Điện thoại (không bắt buộc)<input className={ui.input} inputMode="tel" value={f.sellerPhone} onChange={set('sellerPhone')} maxLength={20} /></label>
        <label className="block space-y-1 sm:col-span-2 lg:col-span-3">Địa chỉ người bán<input className={ui.input} value={f.sellerAddress} onChange={set('sellerAddress')} maxLength={300} /></label>
        <label className="block space-y-1">Nơi thu mua<input className={ui.input} value={f.purchasePlace} onChange={set('purchasePlace')} placeholder="Chợ, bến cá, vườn" maxLength={200} /></label>
        <label className="block space-y-1">Người phụ trách thu mua<input className={ui.input} value={f.buyerName} onChange={set('buyerName')} maxLength={120} /></label>
        <label className="block space-y-1">Trả tiền
          <select className={ui.input} value={f.payMethod} onChange={set('payMethod')}><option value="CASH">Tiền mặt (tự lập phiếu chi)</option><option value="BANK">Chuyển khoản</option></select>
        </label>
        {f.payMethod === 'BANK' && <label className="block space-y-1">Mã giao dịch ngân hàng<input className={ui.input} value={f.bankRef} onChange={set('bankRef')} maxLength={60} /></label>}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Hàng mua</h3>
        {lines.map((l, i) => (
          <div key={i} className="grid items-end gap-2 text-sm sm:grid-cols-[1fr_7rem_9rem_9rem_auto]">
            <label className="block space-y-1">Mặt hàng
              <select className={ui.input} value={l.itemId} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x)))}>
                <option value="">Chọn mặt hàng</option>
                {items.map((it) => <option key={it.id} value={it.id}>{it.name} ({it.unit})</option>)}
              </select>
            </label>
            <label className="block space-y-1">Số lượng<input className={ui.input} inputMode="decimal" value={l.qty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(',', '.') } : x)))} /></label>
            <label className="block space-y-1">Đơn giá (đ)<input className={ui.input} inputMode="numeric" value={groupDigits(l.unitPrice)} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, unitPrice: e.target.value.replace(/\D/g, '') } : x)))} /></label>
            {perishable(l.itemId) ? (
              <label className="block space-y-1">Hạn dùng<DateInput className={ui.input} value={l.expiryDate} min={f.purchaseDate} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, expiryDate: e.target.value } : x)))} /></label>
            ) : <span className="pb-3 text-right tabular-nums text-muted-foreground">{vnd(amount(l))} đ</span>}
            <button type="button" aria-label="Bỏ dòng" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"><Trash2 className="size-4" /></button>
          </div>
        ))}
        <button type="button" onClick={() => setLines((ls) => [...ls, { ...EMPTY }])} disabled={lines.length >= 50} className={cn(ui.ghost, 'gap-1')}><Plus className="size-4" />Thêm mặt hàng</button>
      </div>
      <label className="block space-y-1 text-sm">Ghi chú<input className={ui.input} value={f.note} onChange={set('note')} maxLength={500} /></label>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm">Tổng cộng <span className="font-semibold tabular-nums">{vnd(total)} đ</span></span>
        <GuardButton type="button" className={ui.primary} disabled={pending || uploading} blocked={(problems.length > 0 && 'Còn lỗi ở các dòng phía trên, sửa xong rồi bấm lại.')} onClick={() => submit()}>Ghi và nhập kho</GuardButton>
        {problems.length > 0 && <span className="text-sm text-muted-foreground">Còn thiếu: {problems.join(', ')}</span>}
      </div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      {done && <p role="status" className="text-sm text-room-clean">{done}</p>}
    </section>
  );
}

export function VoidLocalPurchase({ id, purchaseNo }: { id: string; purchaseNo: string }) {
  const router = useRouter();
  const ask = useConfirm();
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const run = async () => {
    const ok = await ask({ action: 'iv.local_purchase_void', subject: purchaseNo, details: ['Huỷ cả phiếu nhập kho và đảo bút toán ở ngày kinh doanh hiện tại'] });
    if (!ok?.reason) return;
    start(async () => {
      const r = await voidLocalPurchase(id, ok.reason!);
      if (r.error) setErr(r.error);
      else router.refresh();
    });
  };
  return (
    <>
      <button type="button" disabled={pending} onClick={run} className="text-sm text-destructive underline underline-offset-4 disabled:opacity-50">Huỷ</button>
      {err && <span role="alert" className="block text-xs text-destructive">{err}</span>}
    </>
  );
}
