'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { fmtDateTime, suggestedVatBp, TAX_CATEGORY_LABEL, vatByRate, type EInvoiceTaxCategory } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { useMemo, useState, useTransition } from 'react';
import { ExternalLink, FilePlus2, Mail, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input, MoneyInput, NativeSelect, Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { vnd } from '@/lib/api';
import { foldText } from '@/lib/front-desk';
import { cn } from '@/lib/utils';
import { adjustInvoice, emailInvoice, issueInvoice, issueMany, previewFolio, replaceInvoice, retryInvoice, runNow, saveCompany, saveSeries } from './actions';
import { BUYER_LABEL, KIND_LABEL, STATUS_LABEL, type Buyer, type BuyerType, type Company, type InvoiceRow, type PendingFolio, type Preview, type Series } from './types';

const vnTime = (iso: string) => fmtDateTime(iso);
const STATUS_TONE = { ISSUED: 'success', PENDING: 'warning', FAILED: 'destructive', REPLACED: 'secondary' } as const;

export function RunNowButton({ propertyId }: { propertyId: string }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await runNow(propertyId);
            if (r.error) return setNote(r.error);
            const d = r.data!;
            setNote(d.busy ? 'Đang có lượt xuất khác chạy, thử lại sau ít phút' : `Tự xuất ${d.created}, cấp số ${d.issued}, lỗi ${d.failed}, gửi email ${d.emailed}`);
          })
        }
      >
        <Play /> Chạy ngay
      </Button>
      {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

/** Ô nhập thông tin người mua theo 3 trường hợp của NĐ 254/2026 */
function BuyerFields({ b, set }: { b: Buyer; set: (b: Buyer) => void }) {
  const f = (k: keyof Buyer) => (e: React.ChangeEvent<HTMLInputElement>) => set({ ...b, [k]: e.target.value });
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Người mua" className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
        {(Object.keys(BUYER_LABEL) as BuyerType[]).map((t) => (
          <button key={t} type="button" role="radio" aria-checked={b.buyerType === t} onClick={() => set({ ...b, buyerType: t })} className={cn('min-h-11 rounded-md px-2 text-sm font-medium', b.buyerType === t ? 'bg-card shadow-sm' : 'text-muted-foreground')}>
            {BUYER_LABEL[t]}
          </button>
        ))}
      </div>
      {b.buyerType === 'CONSUMER' && <p className="text-sm text-muted-foreground">Hoá đơn ghi "Bán cho người tiêu dùng". Khách không dùng được để hạch toán chi phí.</p>}
      {b.buyerType === 'BUSINESS' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mã số thuế" htmlFor="b-tax"><Input id="b-tax" inputMode="numeric" value={b.buyerTaxCode ?? ''} onChange={f('buyerTaxCode')} placeholder="0312345678" /></Field>
          <Field label="Mã ĐV quan hệ ngân sách" hint="Chỉ đơn vị nhà nước" htmlFor="b-budget"><Input id="b-budget" inputMode="numeric" value={b.buyerBudgetCode ?? ''} onChange={f('buyerBudgetCode')} /></Field>
          <Field label="Tên đơn vị" htmlFor="b-company" className="sm:col-span-2"><Input id="b-company" value={b.buyerCompany ?? ''} onChange={f('buyerCompany')} /></Field>
          <Field label="Địa chỉ" htmlFor="b-addr" className="sm:col-span-2"><Input id="b-addr" value={b.buyerAddress ?? ''} onChange={f('buyerAddress')} /></Field>
          <Field label="Người mua hàng" hint="Không bắt buộc" htmlFor="b-name"><Input id="b-name" value={b.buyerName ?? ''} onChange={f('buyerName')} /></Field>
        </div>
      )}
      {b.buyerType === 'INDIVIDUAL' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Họ tên" htmlFor="b-name" className="sm:col-span-2"><Input id="b-name" value={b.buyerName ?? ''} onChange={f('buyerName')} /></Field>
          <Field label="Số định danh (CCCD)" hint="Khách Việt Nam" htmlFor="b-id"><Input id="b-id" inputMode="numeric" value={b.buyerIdNumber ?? ''} onChange={f('buyerIdNumber')} /></Field>
          <Field label="Số hộ chiếu" hint="Khách nước ngoài" htmlFor="b-pp"><Input id="b-pp" value={b.buyerPassport ?? ''} onChange={f('buyerPassport')} /></Field>
          <Field label="Quốc tịch" hint="Mã 2 chữ: US, KR…" htmlFor="b-nat"><Input id="b-nat" maxLength={2} value={b.buyerNationality ?? ''} onChange={(e) => set({ ...b, buyerNationality: e.target.value.toUpperCase() })} /></Field>
          <Field label="Địa chỉ" hint="Không bắt buộc" htmlFor="b-addr"><Input id="b-addr" value={b.buyerAddress ?? ''} onChange={f('buyerAddress')} /></Field>
        </div>
      )}
      <Field label="Email nhận hoá đơn" hint="Không bắt buộc" htmlFor="b-email"><Input id="b-email" type="email" value={b.buyerEmail ?? ''} onChange={f('buyerEmail')} /></Field>
    </div>
  );
}

/** Bỏ ô trống trước khi gửi để không vướng kiểm tra định dạng */
const clean = (b: Buyer): Buyer => Object.fromEntries(Object.entries(b).filter(([, v]) => typeof v === 'string' && v.trim() !== '').map(([k, v]) => [k, (v as string).trim()])) as unknown as Buyer;

export function IssueButton({ folioId, title }: { folioId: string; title: string }) {
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [pv, setPv] = useState<Preview | null>(null);
  const [b, setB] = useState<Buyer>({ buyerType: 'CONSUMER' });
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const onOpen = (o: boolean) => {
    setOpen(o);
    if (o && !pv)
      start(async () => {
        const r = await previewFolio(folioId);
        if (r.error) return setErr(r.error);
        setPv(r.data!);
        setB(r.data!.suggestedBuyer);
      });
  };
  return (
    <Dialog open={open} onOpenChange={onOpen}>
      <DialogTrigger asChild>
        <Button size="sm"><FilePlus2 /> Xuất hoá đơn</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Xuất hoá đơn: {title}</DialogTitle>
          <DialogDescription>Kiểm tra thông tin trước khi xuất. Hoá đơn đã có mã không sửa được, chỉ lập hoá đơn thay thế.</DialogDescription>
        </DialogHeader>
        {pv && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground">
                <tr><th className="px-2 py-1.5">Hàng hoá, dịch vụ</th><th className="px-2 py-1.5 text-right">SL</th><th className="px-2 py-1.5 text-right">Chưa thuế</th><th className="px-2 py-1.5 text-right">Thuế</th></tr>
              </thead>
              <tbody className="divide-y">
                {pv.lines.map((l) => (
                  <tr key={l.lineNo}>
                    <td className="px-2 py-1.5">{l.name}{l.taxCategory && <span className="block text-xs text-muted-foreground">{TAX_CATEGORY_LABEL[l.taxCategory as EInvoiceTaxCategory] ?? l.taxCategory}</span>}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{l.quantity} {l.unit.toLowerCase()}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{vnd(l.net)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{vnd(l.vat)} <span className="text-xs text-muted-foreground">({l.vatBp / 100}%)</span></td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t font-medium">
                {/* Rà giao diện 13/12: bảng tổng hợp theo từng thuế suất (NĐ 70/2025) */}
                {vatByRate(pv.lines).map((g) => (
                  <tr key={g.vatBp} className="text-xs font-normal text-muted-foreground">
                    <td className="px-2 py-1" colSpan={2}>Thuế suất {g.vatBp > 0 ? `${g.vatBp / 100}%` : '0% hoặc không chịu thuế'}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{vnd(g.net.toString())}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{vnd(g.vat.toString())}</td>
                  </tr>
                ))}
                <tr><td className="px-2 py-1.5" colSpan={2}>Tổng thanh toán ({pv.paymentMethod})</td><td className="px-2 py-1.5 text-right tabular-nums" colSpan={2}>{vnd(pv.total)} ₫</td></tr>
              </tfoot>
            </table>
            {Number(pv.excluded) > 0 && <p className="border-t px-2 py-1.5 text-xs text-muted-foreground">Không đưa vào hoá đơn: bồi thường {vnd(pv.excluded)} ₫</p>}
          </div>
        )}
        <BuyerFields b={b} set={setB} />
        {err && <Alert variant="destructive">{err}</Alert>}
        <DialogFooter>
          <Button
            size="touch"
            className="w-full sm:h-9 sm:w-auto"
            disabled={pending || !pv}
            onClick={async () => {
              if (!(await ask({ action: 'einv.issue', subject: title, typeToConfirm: 'PHAT HANH', details: ['Hoá đơn gửi lên cơ quan thuế, không xoá được. Sai sót chỉ xử lý bằng hoá đơn điều chỉnh hoặc thay thế.'] }))) return;
              start(async () => {
                const r = await issueInvoice(folioId, clean(b));
                if (r.error) return setErr(r.error);
                setOpen(false);
              });
            }}
          >
            Xuất hoá đơn
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReplaceDialog({ r }: { r: InvoiceRow }) {
  const [open, setOpen] = useState(false);
  const [b, setB] = useState<Buyer>({ buyerType: 'BUSINESS' });
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">Thay thế</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Lập hoá đơn thay thế cho số {r.number}</DialogTitle>
          <DialogDescription>Giữ nguyên hàng hoá và số tiền, sửa thông tin người mua. Hoá đơn cũ chuyển sang "Đã bị thay thế" khi hoá đơn mới có mã.</DialogDescription>
        </DialogHeader>
        <BuyerFields b={b} set={setB} />
        <Field label="Lý do thay thế" htmlFor="rp-reason"><Textarea id="rp-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Khách cần hoá đơn công ty" /></Field>
        {err && <Alert variant="destructive">{err}</Alert>}
        <DialogFooter>
          <GuardButton as={Button} size="touch" className="w-full sm:h-9 sm:w-auto" disabled={pending} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => start(async () => { const x = await replaceInvoice(r.id, { ...clean(b), reason }); if (x.error) return setErr(x.error); setOpen(false); })}>
            Lập hoá đơn thay thế
          </GuardButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type AdjLine = { name: string; quantity: string; unitPrice: string; vatBp: string; sign: '-' | '+' };
function AdjustDialog({ r }: { r: InvoiceRow }) {
  const [open, setOpen] = useState(false);
  // Điều chỉnh theo thuế suất lúc xuất hoá đơn gốc: hoá đơn tháng 12/2026 vẫn 8% dù điều chỉnh trong năm 2027
  const vatBp = String(suggestedVatBp(new Date(new Date(r.issuedAt ?? r.createdAt).getTime() + 7 * 3600_000).toISOString()));
  const [lines, setLines] = useState<AdjLine[]>([{ name: '', quantity: '1', unitPrice: '', vatBp, sign: '-' }]);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const upd = (i: number, k: keyof AdjLine, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const total = lines.reduce((a, l) => a + (l.sign === '-' ? -1 : 1) * (Number(l.unitPrice) || 0) * (Number(l.quantity) || 0) * (1 + Number(l.vatBp) / 10000), 0);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">Điều chỉnh</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Lập hoá đơn điều chỉnh cho số {r.number}</DialogTitle>
          <DialogDescription>Dùng khi sai số tiền, giảm giá sau khi đã xuất. Đơn giá là giá chưa thuế. Thuế suất chọn sẵn theo ngày xuất hoá đơn gốc, kiểm lại nếu dòng gốc có thuế suất khác.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          {lines.map((l, i) => (
            <li key={i} className="grid grid-cols-[auto_1fr_auto] gap-2 sm:grid-cols-[auto_1fr_4rem_8rem_5rem_auto]">
              <NativeSelect aria-label="Tăng hay giảm" value={l.sign} onChange={(e) => upd(i, 'sign', e.target.value)}><option value="-">Giảm</option><option value="+">Tăng</option></NativeSelect>
              <Input aria-label="Nội dung" value={l.name} onChange={(e) => upd(i, 'name', e.target.value)} placeholder="Giảm giá tiền phòng" />
              <Input aria-label="Số lượng" inputMode="numeric" value={l.quantity} onChange={(e) => upd(i, 'quantity', e.target.value)} />
              <MoneyInput aria-label="Đơn giá chưa thuế" value={l.unitPrice} onValueChange={(v) => upd(i, 'unitPrice', v)} />
              <NativeSelect aria-label="Thuế suất" value={l.vatBp} onChange={(e) => upd(i, 'vatBp', e.target.value)}><option value="800">8%</option><option value="1000">10%</option><option value="500">5%</option><option value="0">0%</option></NativeSelect>
              <Button variant="ghost" size="icon" aria-label="Bỏ dòng" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 /></Button>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between">
          <Button variant="outline" size="sm" onClick={() => setLines([...lines, { name: '', quantity: '1', unitPrice: '', vatBp, sign: '-' }])}><Plus /> Thêm dòng</Button>
          <p className="text-sm">Chênh lệch khoảng <span className="font-semibold tabular-nums">{vnd(Math.round(total))} ₫</span></p>
        </div>
        <Field label="Lý do điều chỉnh" htmlFor="adj-reason"><Textarea id="adj-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {err && <Alert variant="destructive">{err}</Alert>}
        <DialogFooter>
          <GuardButton as={Button}
            size="touch"
            className="w-full sm:h-9 sm:w-auto"
            disabled={pending || lines.some((l) => l.name.trim().length < 2 || !Number(l.unitPrice) || !Number(l.quantity))} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']}
            onClick={() =>
              start(async () => {
                const x = await adjustInvoice(r.id, { reason, lines: lines.map((l) => ({ name: l.name, quantity: Number(l.quantity), unitPrice: `${l.sign === '-' ? '-' : ''}${l.unitPrice}`, vatBp: Number(l.vatBp) })) });
                if (x.error) return setErr(x.error);
                setOpen(false);
              })
            }
          >
            Lập hoá đơn điều chỉnh
          </GuardButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Folio chờ xuất hoá đơn (rà giao diện 26/12): folio sắp đến giờ tự xuất đứng đầu, có ô tìm khi danh sách dài,
 * tích nhiều folio để xuất một lượt cho người tiêu dùng. Khách cần hoá đơn công ty thì vẫn bấm Xuất hoá đơn ở từng dòng.
 * `now`: giờ máy chủ lúc tải trang, để hai phía tính số phút còn lại giống nhau.
 */
/** Mỗi lượt xuất nhiều nhất bấy nhiêu hoá đơn, để một lượt không chạy quá lâu khi cổng hoá đơn chậm. */
const BULK_MAX = 20;

export function PendingList({ items, canIssue, now }: { items: PendingFolio[]; canIssue: boolean; now: number }) {
  const ask = useConfirm();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [fails, setFails] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const sorted = useMemo(() => [...items].sort((a, b) => a.autoAt.localeCompare(b.autoAt)), [items]);
  const key = foldText(q.trim());
  const shown = key ? sorted.filter((p) => foldText(`${p.guest ?? ''} ${p.label} ${p.reservationCode ?? ''}`).includes(key)) : sorted;
  const can = (p: PendingFolio) => canIssue && !p.problem;
  const pickable = shown.filter(can);
  const chosen = sorted.filter((p) => picked.has(p.folioId) && can(p));
  const batch = pickable.slice(0, BULK_MAX);
  const allOn = batch.length > 0 && batch.every((p) => picked.has(p.folioId));
  const full = chosen.length >= BULK_MAX;
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else if (n.size < BULK_MAX) n.add(id); return n; });
  const total = chosen.reduce((a, p) => a + BigInt(p.total.split('.')[0] || '0'), 0n);
  const left = (p: PendingFolio) => Math.round((Date.parse(p.autoAt) - now) / 60_000);
  const issue = async () => {
    if (!(await ask({ action: 'einv.issue', subject: `${chosen.length} folio đã chọn, tổng ${vnd(total.toString())} ₫`, typeToConfirm: 'PHAT HANH', details: ['Xuất cho người tiêu dùng, không ghi tên công ty hay mã số thuế.', 'Hoá đơn gửi lên cơ quan thuế, không xoá được. Sai sót chỉ xử lý bằng hoá đơn điều chỉnh hoặc thay thế.'] }))) return;
    start(async () => {
      const r = await issueMany(chosen.map((p) => p.folioId));
      setFails(Object.fromEntries((r.data?.failed ?? []).map((f) => [f.folioId, f.error])));
      setPicked(new Set((r.data?.failed ?? []).map((f) => f.folioId)));
    });
  };
  return (
    <div className="space-y-2">
      {(items.length > 6 || pickable.length > 1) && (
        <div className="flex flex-wrap items-center gap-2">
          {items.length > 6 && <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm folio chờ xuất" placeholder="Tìm tên khách, mã đặt phòng" className="h-11 w-full bg-card sm:w-72" />}
          {pickable.length > 1 && (
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-primary" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(batch.map((p) => p.folioId)))} />
              {pickable.length > BULK_MAX ? `Chọn ${BULK_MAX} folio đầu` : `Chọn cả ${pickable.length} folio${key ? ' đang hiện' : ''}`}
            </label>
          )}
        </div>
      )}
      <ul className="divide-y rounded-xl border bg-card">
        {shown.map((p) => {
          const m = left(p);
          return (
            <li key={p.folioId} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                {canIssue && pickable.length > 1 && (
                  <label className="-m-2 flex shrink-0 cursor-pointer p-2">
                    <input type="checkbox" className="size-5 accent-primary disabled:opacity-40" disabled={!can(p) || (full && !picked.has(p.folioId))} checked={picked.has(p.folioId)} onChange={() => toggle(p.folioId)} aria-label={`Chọn ${p.guest ?? p.label}`} />
                  </label>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {p.guest ?? p.label}{p.reservationCode && <span className="font-normal text-muted-foreground">, {p.reservationCode}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Thanh toán {vnTime(p.closedAt)}, {p.problem ? <span className="text-destructive">{p.problem}</span> : m <= 0 ? 'đến giờ tự xuất cho người tiêu dùng' : m <= 10 ? <span className="font-medium text-warning-foreground">còn {m} phút nữa tự xuất cho người tiêu dùng</span> : `tự xuất lúc ${vnTime(p.autoAt)}`}
                  </p>
                  {fails[p.folioId] && <p role="alert" className="text-xs text-destructive">Chưa xuất được: {fails[p.folioId]}</p>}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                {Number(p.total) > 0 && <span className="font-medium tabular-nums">{vnd(p.total)} ₫</span>}
                {can(p) && <IssueButton folioId={p.folioId} title={p.guest ?? p.label} />}
              </div>
            </li>
          );
        })}
        {shown.length === 0 && <li className="p-4 text-sm text-muted-foreground">Không có folio nào khớp "{q.trim()}".</li>}
      </ul>
      {chosen.length > 0 && (
        <div className="sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-card p-3 shadow-lg">
          <p className="text-sm">Đã chọn <b>{chosen.length}</b> folio, tổng <b className="tabular-nums">{vnd(total.toString())} ₫</b>{full && <span className="text-muted-foreground">. Mỗi lượt tối đa {BULK_MAX} hoá đơn, xuất xong rồi chọn tiếp.</span>}</p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setPicked(new Set())} disabled={pending}>Bỏ chọn</Button>
            <Button onClick={issue} disabled={pending}><FilePlus2 /> {pending ? 'Đang xuất' : `Xuất ${chosen.length} hoá đơn cho người tiêu dùng`}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function InvoiceRowView({ r, canAct, isFinance }: { r: InvoiceRow; canAct: boolean; isFinance: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 font-medium">
          <span className="tabular-nums">{r.template}{r.symbol} · {r.number ? `số ${r.number}` : 'chưa có số'}</span>
          {r.kind !== 'ORIGINAL' && <Badge variant="outline">{KIND_LABEL[r.kind]}</Badge>}
          {r.auto && <Badge variant="outline">Tự xuất</Badge>}
        </p>
        <p className="truncate text-sm">
          {r.buyer}
          {r.buyerTaxCode && <span className="text-muted-foreground"> · MST {r.buyerTaxCode}</span>}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {vnTime(r.issuedAt ?? r.createdAt)}
          {r.taxAuthorityCode ? ` · ${r.taxAuthorityCode}` : r.provider === 'VNPT' && r.number ? ' · VNPT (mã CQT xem trên cổng VNPT)' : ''}
        </p>
        {r.xmlSha256 && <p className="text-xs text-muted-foreground" title={r.xmlSha256}>Đã lưu XML gửi đi{r.submittedAt ? ` lúc ${vnTime(r.submittedAt)}` : ''} · sha256 {r.xmlSha256.slice(0, 12)}…</p>}
        {r.emailedAt ? <p className="text-xs text-muted-foreground">Đã gửi email {vnTime(r.emailedAt)}</p> : r.emailError ? <p className="text-xs text-destructive">Email: {r.emailError}</p> : null}
        {r.error && <p className="text-xs text-destructive">{r.error}</p>}
        {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
        <span className={cn('font-medium tabular-nums', Number(r.total) < 0 && 'text-destructive')}>{vnd(r.total)} ₫</span>
        <Badge variant={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
        {r.lookupUrl && r.status !== 'PENDING' && (
          <Button asChild size="sm" variant="ghost">
            <a href={r.lookupUrl} target="_blank" rel="noreferrer"><ExternalLink /> Xem</a>
          </Button>
        )}
        {canAct && r.status === 'FAILED' && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => setErr((await retryInvoice(r.id)).error ?? null))}><RotateCcw /> Gửi lại</Button>
        )}
        {canAct && r.status === 'ISSUED' && <EmailDialog r={r} />}
        {canAct && r.status === 'ISSUED' && r.kind !== 'ADJUSTMENT' && <ReplaceDialog r={r} />}
        {isFinance && r.status === 'ISSUED' && r.kind !== 'ADJUSTMENT' && <AdjustDialog r={r} />}
      </div>
    </li>
  );
}

export function CompanyForm({ company, editable }: { company: Company | null; editable: boolean }) {
  const day = (v?: string | null) => (v ? v.slice(0, 10) : '');
  const [c, setC] = useState({
    name: company?.name ?? '', taxCode: company?.taxCode ?? '', address: company?.address ?? '', phone: company?.phone ?? '', email: company?.email ?? '', bankInfo: company?.bankInfo ?? '',
    nameEn: company?.nameEn ?? '', shortName: company?.shortName ?? '', website: company?.website ?? '', legalRep: company?.legalRep ?? '', legalRepTitle: company?.legalRepTitle ?? '',
    charterCapital: company?.charterCapital ?? '', regAuthority: company?.regAuthority ?? '', regFirstDate: day(company?.regFirstDate), regChangeNo: company?.regChangeNo != null ? String(company.regChangeNo) : '', regChangeDate: day(company?.regChangeDate),
  });
  const [pending, start] = useTransition();
  const f = (k: keyof typeof c) => (e: React.ChangeEvent<HTMLInputElement>) => setC({ ...c, [k]: e.target.value });
  const cap = c.charterCapital.replace(/\D/g, '');
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4" data-form>
      <div className="space-y-1">
        <h2 className="font-display text-lg font-semibold">Pháp nhân</h2>
        <p className="text-sm text-muted-foreground">Một công ty cho cả chuỗi, theo Giấy chứng nhận đăng ký doanh nghiệp. Tên, mã số thuế, địa chỉ in trên mọi hoá đơn và chứng từ. {!editable && 'Chỉ quản trị hệ thống được sửa.'}</p>
      </div>
      <fieldset disabled={!editable} className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Tên và trụ sở</legend>
        <Field label="Tên công ty (tiếng Việt)" htmlFor="c-name" className="sm:col-span-2"><Input id="c-name" name="name" value={c.name} onChange={f('name')} /></Field>
        <Field label="Tên tiếng nước ngoài" htmlFor="c-name-en" className="sm:col-span-2"><Input id="c-name-en" name="nameEn" value={c.nameEn} onChange={f('nameEn')} /></Field>
        <Field label="Tên viết tắt" htmlFor="c-short"><Input id="c-short" name="shortName" value={c.shortName} onChange={f('shortName')} /></Field>
        <Field label="Mã số thuế (mã số doanh nghiệp)" htmlFor="c-tax"><Input id="c-tax" name="taxCode" inputMode="numeric" value={c.taxCode} onChange={f('taxCode')} /></Field>
        <Field label="Địa chỉ trụ sở chính" htmlFor="c-addr" className="sm:col-span-2"><Input id="c-addr" name="address" value={c.address} onChange={f('address')} /></Field>
        <Field label="Điện thoại" htmlFor="c-phone"><Input id="c-phone" name="phone" type="tel" value={c.phone} onChange={f('phone')} /></Field>
        <Field label="Email" htmlFor="c-email"><Input id="c-email" name="email" type="email" value={c.email} onChange={f('email')} /></Field>
        <Field label="Website" htmlFor="c-web"><Input id="c-web" name="website" value={c.website} onChange={f('website')} placeholder="lecollection.vn" /></Field>
        <Field label="Tài khoản ngân hàng" htmlFor="c-bank"><Input id="c-bank" name="bankInfo" value={c.bankInfo} onChange={f('bankInfo')} placeholder="0123456789 - MB Bank" /></Field>
      </fieldset>
      <fieldset disabled={!editable} className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Đăng ký doanh nghiệp</legend>
        <Field label="Người đại diện theo pháp luật" htmlFor="c-rep"><Input id="c-rep" name="legalRep" value={c.legalRep} onChange={f('legalRep')} /></Field>
        <Field label="Chức danh" htmlFor="c-rep-title"><Input id="c-rep-title" name="legalRepTitle" value={c.legalRepTitle} onChange={f('legalRepTitle')} placeholder="Giám đốc" /></Field>
        <Field label={`Vốn điều lệ (đồng)${cap ? `: ${Number(cap).toLocaleString('vi-VN')}` : ''}`} htmlFor="c-cap"><Input id="c-cap" name="charterCapital" inputMode="numeric" value={c.charterCapital} onChange={(e) => setC({ ...c, charterCapital: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Nơi cấp" htmlFor="c-auth"><Input id="c-auth" name="regAuthority" value={c.regAuthority} onChange={f('regAuthority')} /></Field>
        <Field label="Đăng ký lần đầu" htmlFor="c-reg1"><Input id="c-reg1" name="regFirstDate" type="date" value={c.regFirstDate} onChange={f('regFirstDate')} /></Field>
        <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3">
          <Field label="Thay đổi lần" htmlFor="c-regn"><Input id="c-regn" name="regChangeNo" type="number" min={0} value={c.regChangeNo} onChange={f('regChangeNo')} /></Field>
          <Field label="Ngày thay đổi" htmlFor="c-regd"><Input id="c-regd" name="regChangeDate" type="date" value={c.regChangeDate} onChange={f('regChangeDate')} /></Field>
        </div>
      </fieldset>
      <p className="text-xs text-muted-foreground">Danh sách thành viên góp vốn (số định danh, địa chỉ cá nhân) không lưu trong PMS.</p>
      {editable && (
        <Button disabled={pending} onClick={() => start(async () => {
          await saveCompany({
            name: c.name, taxCode: c.taxCode, address: c.address,
            ...(c.phone ? { phone: c.phone } : {}), ...(c.email ? { email: c.email } : {}), ...(c.bankInfo ? { bankInfo: c.bankInfo } : {}),
            nameEn: c.nameEn, shortName: c.shortName, website: c.website, legalRep: c.legalRep, legalRepTitle: c.legalRepTitle,
            charterCapital: cap, regAuthority: c.regAuthority, regFirstDate: c.regFirstDate, regChangeNo: c.regChangeNo ? Number(c.regChangeNo) : null, regChangeDate: c.regChangeDate,
          });
        })}>Lưu thông tin pháp nhân</Button>
      )}
    </section>
  );
}

function EmailDialog({ r }: { r: InvoiceRow }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); setErr(null); }}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost"><Mail /> {r.emailedAt ? 'Gửi lại email' : 'Gửi email'}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Gửi hoá đơn qua email</DialogTitle>
          <DialogDescription>Khách nhận liên kết xem, in hoá đơn{r.provider === 'VNPT' ? ' và bản PDF của VNPT' : ''}.</DialogDescription>
        </DialogHeader>
        <Field label={r.hasEmail ? 'Gửi tới email khác (để trống: email đã lưu)' : 'Email người nhận'} htmlFor={`em-${r.id}`}>
          <Input id={`em-${r.id}`} type="email" inputMode="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="khach@example.com" />
        </Field>
        {err && <Alert variant="destructive">{err}</Alert>}
        <DialogFooter>
          <Button disabled={pending || (!r.hasEmail && !to.trim())} onClick={() => start(async () => { const x = await emailInvoice(r.id, to.trim() || undefined); if (x.error) setErr(x.error); else setOpen(false); })}>Gửi email</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SeriesRow({ s, name }: { s: Series; name: string }) {
  const [suffix, setSuffix] = useState(s.suffix);
  const [provider, setProvider] = useState(s.provider);
  const [pattern, setPattern] = useState(s.providerPattern ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const yy = String(new Date().getFullYear() % 100);
  const save = (active: boolean) => start(async () => { const r = await saveSeries(s.propertyId, { suffix, isActive: active, provider, providerPattern: provider === 'VNPT' ? pattern : '' }); setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: 'Đã lưu' }); });
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="min-w-0">
        <p className="font-medium">{name}</p>
        <p className="text-xs text-muted-foreground">Ký hiệu năm nay: <span className="tabular-nums">{s.template}C{yy}M{suffix}</span> · {s.provider === 'DEMO' ? 'chế độ thử nghiệm' : `phát hành qua ${s.provider}${s.providerPattern ? `, mẫu số ${s.providerPattern}` : ''}`}</p>
        {msg && <p role="status" className={cn('text-xs', msg.ok ? 'text-success' : 'text-destructive')}>{msg.text}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
      <NativeSelect aria-label={`Nhà cung cấp hoá đơn của ${name}`} className="w-36" value={provider} onChange={(e) => setProvider(e.target.value)}>
        <option value="DEMO">Thử nghiệm</option>
        <option value="VNPT" disabled={!s.vnptConfigured && s.provider !== 'VNPT'}>VNPT{!s.vnptConfigured && s.provider !== 'VNPT' ? ' (chưa cấu hình)' : ''}</option>
      </NativeSelect>
      {provider === 'VNPT' && <Input aria-label={`Mẫu số trên VNPT của ${name}`} className="w-24" value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="1/001" />}
      <Input aria-label={`Hai chữ cuối ký hiệu của ${name}`} className="w-16 text-center uppercase" maxLength={2} value={suffix} onChange={(e) => setSuffix(e.target.value.toUpperCase())} />
      <Button size="sm" variant="outline" disabled={pending || !/^[A-Z]{2}$/.test(suffix)} onClick={() => save(s.isActive)}>Lưu</Button>
      <Button size="sm" variant={s.isActive ? 'ghost' : 'default'} disabled={pending} onClick={() => save(!s.isActive)}>{s.isActive ? 'Tắt' : 'Bật'}</Button>
      </div>
    </li>
  );
}

export function SeriesForm({ series, names }: { series: Series[]; names: Record<string, string> }) {
  return (
    <section className="space-y-2 rounded-xl border bg-card p-4">
      <h2 className="font-display text-lg font-semibold">Ký hiệu hoá đơn</h2>
      <p className="text-sm text-muted-foreground">Mẫu số 1 (hoá đơn GTGT), C là có mã của cơ quan thuế, 2 số năm, M là máy tính tiền, 2 chữ cuối do công ty đặt cho từng cơ sở. Đăng ký ký hiệu với cơ quan thuế trước khi dùng. Chọn VNPT khi ký hiệu đã khai báo trên hệ thống VNPT; mẫu số nhập đúng như VNPT cấp.</p>
      {!series.some((s) => s.vnptConfigured) && <p className="text-sm text-muted-foreground">Kết nối VNPT chưa bật: quản trị nhập tài khoản VNPT vào cấu hình máy chủ (VNPT_URL, VNPT_ACCOUNT, VNPT_ACPASS, VNPT_USERNAME, VNPT_PASSWORD).</p>}
      <ul className="divide-y">{series.map((s) => <SeriesRow key={s.propertyId} s={s} name={names[s.propertyId] ?? s.propertyId} />)}</ul>
    </section>
  );
}
