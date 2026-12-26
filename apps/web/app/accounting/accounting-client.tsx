'use client';
import Link from 'next/link';
import { GuardButton } from '@/components/pms/guard-button';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { useState, useTransition } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { dmy as fmtDate } from '@/lib/format';
import { vnd, type GlEntryRow, type LedgerAccountRow, type Property } from '@/lib/api';
import { cn } from '@/lib/utils';
import { closePeriod, createAccount, createEntry, reopenPeriod, reverseEntry } from './actions';
import { ui } from '@/lib/ui';

const input = ui.input;
const primary = ui.primary;
const ghost = ui.ghost;
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

function useAct() {
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const act = <T,>(fn: () => Promise<{ error?: string; data?: T }>, ok: (d: T) => string, after?: () => void) =>
    start(async () => {
      setMsg('');
      setErr('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setMsg(ok(r.data as T));
        after?.();
      }
    });
  const note = (msg || err) && <p className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</p>;
  return { act, pending, note };
}

type Line = { accountCode: string; debit: string; credit: string; description: string };
const TEMPLATES: Record<string, { label: string; lines: Line[] }> = {
  PT: { label: 'Phiếu thu', lines: [{ accountCode: '1111', debit: '', credit: '', description: '' }, { accountCode: '131', debit: '', credit: '', description: '' }] },
  PC: { label: 'Phiếu chi', lines: [{ accountCode: '6428', debit: '', credit: '', description: '' }, { accountCode: '1111', debit: '', credit: '', description: '' }] },
  BC: { label: 'Giấy báo có', lines: [{ accountCode: '1121', debit: '', credit: '', description: '' }, { accountCode: '131', debit: '', credit: '', description: '' }] },
  BN: { label: 'Giấy báo nợ', lines: [{ accountCode: '331', debit: '', credit: '', description: '' }, { accountCode: '1121', debit: '', credit: '', description: '' }] },
  TH: { label: 'Chứng từ tổng hợp', lines: [{ accountCode: '', debit: '', credit: '', description: '' }, { accountCode: '', debit: '', credit: '', description: '' }] },
};

export function EntryForm({ accounts, props, chainWide, defaultProperty }: { accounts: LedgerAccountRow[]; props: Property[]; chainWide: boolean; defaultProperty: string }) {
  const [type, setType] = useState('PC');
  const [head, setHead] = useState({ postingDate: today(), description: '', counterparty: '', propertyId: defaultProperty });
  const [lines, setLines] = useState<Line[]>(TEMPLATES.PC.lines);
  const { act, pending, note } = useAct();
  const num = (s: string) => BigInt(s || '0');
  const dr = lines.reduce((a, l) => a + num(l.debit), 0n);
  const cr = lines.reduce((a, l) => a + num(l.credit), 0n);
  const set = (i: number, k: keyof Line, v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: k === 'debit' || k === 'credit' ? v.replace(/\D/g, '') : v } : l)));
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="font-medium">Lập chứng từ</div>
      <div className="flex flex-wrap gap-1">
        {Object.entries(TEMPLATES).map(([k, t]) => <button key={k} className={cn('min-h-11 rounded-full border px-3 text-sm', k === type ? 'border-brand bg-brand text-brand-fg' : 'border-border')} onClick={() => { setType(k); setLines(t.lines); }}>{t.label}</button>)}
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label>Ngày hạch toán<DateInput className={input} value={head.postingDate} onChange={(e) => setHead({ ...head, postingDate: e.target.value })} /></label>
        <label>Cơ sở<select className={input} value={head.propertyId} onChange={(e) => setHead({ ...head, propertyId: e.target.value })}>{chainWide && <option value="">Văn phòng công ty</option>}{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      </div>
      <input className={input} placeholder="Diễn giải" aria-label="Diễn giải" value={head.description} onChange={(e) => setHead({ ...head, description: e.target.value })} />
      <input className={input} aria-label={type === 'PT' ? 'Người nộp tiền' : type === 'PC' ? 'Người nhận tiền' : 'Đối tác'} placeholder={type === 'PT' ? 'Người nộp tiền' : type === 'PC' ? 'Người nhận tiền' : 'Đối tác'} value={head.counterparty} onChange={(e) => setHead({ ...head, counterparty: e.target.value })} />
      <datalist id="acct-list">{accounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</datalist>
      <div className="overflow-x-auto"><table className="w-full text-xs">
        <thead className="text-muted-foreground"><tr><th className="text-left">TK</th><th className="text-right">Nợ</th><th className="text-right">Có</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td className="w-24 pr-1"><input list="acct-list" aria-label={`Tài khoản dòng ${i + 1}`} className={input} value={l.accountCode} onChange={(e) => set(i, 'accountCode', e.target.value)} title={accounts.find((a) => a.code === l.accountCode)?.name} /></td>
              <td className="pr-1"><input aria-label={`Nợ dòng ${i + 1}`} inputMode="numeric" className={cn(input, 'text-right')} value={l.debit} onChange={(e) => set(i, 'debit', e.target.value)} disabled={!!l.credit} /></td>
              <td className="pr-1"><input aria-label={`Có dòng ${i + 1}`} inputMode="numeric" className={cn(input, 'text-right')} value={l.credit} onChange={(e) => set(i, 'credit', e.target.value)} disabled={!!l.debit} /></td>
              <td><button type="button" aria-label={`Xoá dòng ${i + 1}`} className="inline-flex size-9 items-center justify-center rounded-md text-lg text-destructive hover:bg-destructive/10" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>×</button></td>
            </tr>
          ))}
          <tr className="font-medium"><td>Cộng</td><td className="text-right">{vnd(dr.toString())}</td><td className="text-right">{vnd(cr.toString())}</td><td /></tr>
        </tbody>
      </table></div>
      <div className="flex items-center gap-2">
        <button className={ghost} onClick={() => setLines((ls) => [...ls, { accountCode: '', debit: '', credit: '', description: '' }])}>+ Dòng</button>
        <span className={cn('text-xs', dr === cr && dr > 0n ? 'text-success' : 'text-destructive')}>{dr === cr && dr > 0n ? 'Cân' : `Lệch ${vnd((dr - cr).toString())}`}</span>
        <GuardButton className={cn(primary, 'ml-auto')} disabled={pending} missing={[head.description.length < 3 && 'mô tả (ít nhất 3 ký tự)']} blocked={(dr !== cr && 'Tổng Nợ và tổng Có chưa bằng nhau.') || (dr === 0n && 'Chưa nhập số tiền.')} onClick={() => act(() => createEntry({ voucherType: type, postingDate: head.postingDate, description: head.description, counterparty: head.counterparty || undefined, propertyId: head.propertyId || undefined, lines: lines.filter((l) => l.debit || l.credit).map((l) => ({ accountCode: l.accountCode, debit: l.debit || undefined, credit: l.credit || undefined })) }), (d: { voucherNo: string }) => `Đã ghi sổ ${d.voucherNo}`, () => setLines(TEMPLATES[type].lines))}>Ghi sổ</GuardButton>
      </div>
      {note}
    </div>
  );
}

export function ReverseButton({ id, date }: { id: string; date: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ postingDate: date, reason: '' });
  const { act, pending, note } = useAct();
  if (!open) return <button type="button" className={ui.link} onClick={() => setOpen(true)}>Đảo sổ chứng từ này</button>;
  return (
    <div className="mt-1 space-y-1 font-sans">
      <DateInput aria-label="Ngày hạch toán" className={input} value={f.postingDate} onChange={(e) => setF({ ...f, postingDate: e.target.value })} />
      <input className={input} placeholder="Lý do" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      <GuardButton className={ghost} disabled={pending} missing={[f.reason.length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => act(() => reverseEntry(id, f.postingDate, f.reason), (d: { voucherNo: string }) => `Đã đảo bằng ${d.voucherNo}`)}>Lập chứng từ đảo</GuardButton>
      <p className="text-xs text-muted-foreground">Kiểm soát hai người: người lập chứng từ không tự đảo, cần một kế toán khác thực hiện.</p>
      {note}
    </div>
  );
}

export function PeriodActions({ month, status, canClose, isAdmin }: { month: string; status: string; canClose: boolean; isAdmin: boolean }) {
  const ask = useConfirm();
  const [reason, setReason] = useState('');
  const { act, pending, note } = useAct();
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {status === 'OPEN' && canClose && <button className={primary} disabled={pending} onClick={async () => { if (await ask({ action: 'gl.period_close', subject: `Kỳ kế toán ${month}`, typeToConfirm: month, details: ['Kết chuyển doanh thu, chi phí và khoá sổ. Sau khi khoá không ghi chứng từ vào kỳ này được, chỉ quản trị viên mở lại được.'] })) act(() => closePeriod(month), () => 'Đã kết chuyển và khoá sổ'); }}>Kết chuyển và khoá sổ</button>}
      {status === 'CLOSED' && isAdmin && (
        <>
          <input className="rounded-md border border-border px-2 py-1 text-xs" placeholder="Lý do mở lại" aria-label="Lý do mở lại" value={reason} onChange={(e) => setReason(e.target.value)} />
          <GuardButton className={ghost} disabled={pending} missing={[reason.length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => act(() => reopenPeriod(month, reason), () => 'Đã mở lại kỳ')}>Mở lại</GuardButton>
        </>
      )}
      {note}
    </div>
  );
}

export function AccountForm({ accounts }: { accounts: LedgerAccountRow[] }) {
  const [f, setF] = useState({ parentCode: '1121', code: '', name: '' });
  const { act, pending, note } = useAct();
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="font-medium">Mở tài khoản chi tiết</div>
      <p className="text-xs text-muted-foreground">Ví dụ mở TK ngân hàng theo từng ngân hàng dưới 1121. Tài khoản cha phải chưa có phát sinh.</p>
      <select aria-label="Tài khoản cha" className={input} value={f.parentCode} onChange={(e) => setF({ ...f, parentCode: e.target.value, code: e.target.value })}>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select>
      <input className={input} placeholder="Số hiệu (VD 11211)" aria-label="Số hiệu" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, '') })} />
      <input className={input} placeholder="Tên tài khoản" aria-label="Tên tài khoản" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <GuardButton className={cn(primary, 'w-full')} disabled={pending} missing={[!f.code && 'mã', f.name.length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={() => act(() => createAccount(f), () => 'Đã mở tài khoản')}>Mở tài khoản</GuardButton>
      {note}
    </div>
  );
}

/** Lập chứng từ trong ngăn bên phải (rà giao diện 26/12, C3): sổ chiếm cả chiều ngang, form chỉ mở khi cần. */
export function EntrySheet(props: { accounts: LedgerAccountRow[]; props: Property[]; chainWide: boolean; defaultProperty: string }) {
  return (
    <Sheet>
      <SheetTrigger asChild><button type="button" className={cn(ui.primary, 'gap-1.5')}><Plus className="size-4" aria-hidden />Lập chứng từ</button></SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader><SheetTitle>Lập chứng từ</SheetTitle><SheetDescription>Chứng từ đã ghi không sửa, không xoá. Sai thì đảo sổ rồi lập lại.</SheetDescription></SheetHeader>
        <div className="mt-4"><EntryForm {...props} /></div>
      </SheetContent>
    </Sheet>
  );
}

const TYPE_VI: Record<string, string> = { PT: 'Phiếu thu', PC: 'Phiếu chi', BC: 'Báo có', BN: 'Báo nợ', NA: 'Kiểm toán đêm', KC: 'Kết chuyển', TH: 'Tổng hợp' };
const sum = (e: GlEntryRow) => e.lines.reduce((a, l) => a + BigInt(l.debit), 0n).toString();

/**
 * Nhật ký chung, mỗi chứng từ một dòng có tổng tiền (rà giao diện 26/12): bấm vào dòng mới hiện định khoản Nợ, Có và nút đảo sổ.
 * Chứng từ đã bị đảo có gạch ngang. `names`: mã cơ sở → tên cơ sở; `showProp`: đang xem nhiều cơ sở thì ghi tên cơ sở dưới số chứng từ.
 */
export function JournalList({ entries, names, showProp }: { entries: GlEntryRow[]; names: Record<string, string>; showProp: boolean }) {
  // Diễn giải do máy ghi có kèm mã cơ sở (LE_BOUTIQUE): hiện tên cơ sở, đang xem một cơ sở thì bỏ hẳn phần trong ngoặc
  const tidy = (t: string) => t.replace(/\s*\(([A-Z][A-Z0-9_]+)\)/g, (m, id: string) => (names[id] ? (showProp ? ` (${names[id]})` : '') : m)).replace(/\b[A-Z][A-Z0-9_]+\b/g, (id) => names[id] ?? id);
  const where = (e: GlEntryRow) => (showProp && e.propertyId ? `, ${names[e.propertyId] ?? e.propertyId}` : '');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = entries.length > 0 && entries.every((e) => open.has(e.id));
  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="sticky top-[var(--lc-header-h,3.5rem)] z-10 hidden grid-cols-[1.5rem_6rem_11rem_minmax(0,1fr)_9rem] items-center gap-3 rounded-t-lg border-b border-border bg-muted px-3 py-2 text-xs font-medium text-muted-foreground md:grid">
        <span />
        <span>Ngày</span>
        <span>Số chứng từ</span>
        <span>Diễn giải</span>
        <span className="text-right">Số tiền</span>
      </div>
      {entries.length > 1 && (
        <div className="flex justify-end border-b border-border px-3">
          <button type="button" className={ui.link} onClick={() => setOpen(all ? new Set() : new Set(entries.map((e) => e.id)))}>{all ? 'Thu gọn tất cả' : 'Mở định khoản tất cả'}</button>
        </div>
      )}
      <ul className="divide-y divide-border">
        {entries.map((e) => {
          const on = open.has(e.id);
          const dead = !!e.reversedBy;
          return (
            <li key={e.id}>
              <button type="button" aria-expanded={on} aria-controls={`ct-${e.id}`} onClick={() => toggle(e.id)} className={cn('grid w-full grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 px-3 py-2.5 text-left text-sm hover:bg-muted/60 md:grid-cols-[1.5rem_6rem_11rem_minmax(0,1fr)_9rem] md:items-center', dead && 'text-muted-foreground')}>
                <ChevronRight className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-fast md:mt-0', on && 'rotate-90')} aria-hidden />
                <span className="hidden tabular-nums md:block">{fmtDate(e.postingDate)}</span>
                <span className="hidden min-w-0 md:block">
                  <span className={cn('block font-medium tabular-nums', dead && 'line-through decoration-1')}>{e.voucherNo}</span>
                  <span className="block truncate text-xs text-muted-foreground">{TYPE_VI[e.voucherType] ?? e.voucherType}{where(e)}</span>
                </span>
                <span className="min-w-0">
                  <span className="block text-xs text-muted-foreground md:hidden"><span className="tabular-nums">{fmtDate(e.postingDate)}</span>, <span className={cn('font-medium text-foreground tabular-nums', dead && 'line-through decoration-1')}>{e.voucherNo}</span>, {TYPE_VI[e.voucherType] ?? e.voucherType}{where(e)}</span>
                  <span className={cn('block', dead && 'line-through decoration-1')}>{tidy(e.description)}{e.counterparty ? `, ${e.counterparty}` : ''}</span>
                  {dead && <span className="block text-xs">Đã đảo bằng {e.reversedBy?.voucherNo}</span>}
                </span>
                <span className={cn('text-right font-semibold tabular-nums', dead && 'line-through decoration-1')}>{vnd(sum(e))}</span>
              </button>
              {on && (
                <div id={`ct-${e.id}`} className="space-y-2 border-t border-dashed border-border bg-muted/40 px-3 py-3 md:pl-[3.25rem]">
                  <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-medium">Tài khoản</th><th className="py-1 text-right font-medium">Nợ</th><th className="py-1 text-right font-medium">Có</th></tr></thead>
                    <tbody>
                      {e.lines.map((l) => (
                        <tr key={l.id} className="border-t border-border/60 align-top">
                          <td className="py-1.5 pr-2"><span className="font-medium tabular-nums">{l.accountCode}</span> {l.account.name}{l.description && l.description !== e.description && <span className="block text-xs text-muted-foreground">{tidy(l.description)}</span>}</td>
                          <td className="py-1.5 text-right tabular-nums">{l.debit === '0' ? '' : vnd(l.debit)}</td>
                          <td className="py-1.5 text-right tabular-nums">{l.credit === '0' ? '' : vnd(l.credit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                  {/* Chứng từ phiếu thu công nợ và chênh lệch tỷ giá khi cấn trừ gắn với hoá đơn đã cấn: máy chủ từ chối đảo ở đây, nên chỉ đường sang đúng nút */}
                  {!e.reversedBy && !e.reversalOfId && e.voucherType !== 'KC' && (e.source === 'AR_RECEIPT' || e.source === 'AR_FX' ? (
                    <div className="font-sans text-sm text-muted-foreground">
                      {e.source === 'AR_RECEIPT' ? 'Chứng từ của phiếu thu công nợ: huỷ bằng nút Huỷ phiếu thu để hoá đơn đã cấn được mở lại cùng lúc.' : 'Chênh lệch tỷ giá khi cấn trừ công nợ: bấm Huỷ cấn trừ ở phiếu thu, phần mềm tự ghi bút toán ngược.'}
                      <div><Link href="/ar?tab=receipts" className={cn(ui.link, '-ml-2')}>Mở Công nợ phải thu, thẻ Thu tiền, cấn trừ</Link></div>
                    </div>
                  ) : e.source === 'PURCHASE' || e.source === 'NONCASH_VAT' ? (
                    // Chứng từ ghi sổ của hoá đơn đầu vào và bút toán loại thuế đi theo hoá đơn: máy chủ từ chối đảo ở đây
                    <div className="font-sans text-sm text-muted-foreground">
                      {e.source === 'PURCHASE' ? 'Chứng từ ghi sổ của hoá đơn đầu vào: huỷ bằng nút Huỷ ở dòng hoá đơn, bút toán được đảo theo.' : 'Bút toán loại thuế GTGT khỏi khấu trừ của hoá đơn trả tiền mặt: đảo phiếu chi đã trả hoá đơn đó hoặc huỷ hoá đơn, bút toán này được đảo theo.'}
                      {e.source === 'PURCHASE' && <div><Link href={`/accounting?tab=purchases&from=${e.postingDate.slice(0, 10)}&to=${e.postingDate.slice(0, 10)}`} className={cn(ui.link, '-ml-2')}>Mở thẻ Mua vào ngày {fmtDate(e.postingDate)}</Link></div>}
                    </div>
                  ) : (
                    <>
                      <ReverseButton id={e.id} date={e.postingDate.slice(0, 10)} />
                      {(e.voucherType === 'PC' || e.voucherType === 'BN') && e.lines.some((l) => l.accountCode.startsWith('331') && l.debit !== '0') && <p className="font-sans text-xs text-muted-foreground">Phiếu chi trả nhà cung cấp: đảo thì các hoá đơn đã ghi trả bằng chứng từ này trở lại chưa trả.</p>}
                    </>
                  ))}
                </div>
              )}
            </li>
          );
        })}
        {entries.length === 0 && <li className="px-3 py-6 text-sm text-muted-foreground">Không có chứng từ nào khớp. Đổi khoảng ngày hoặc xoá ô tìm.</li>}
      </ul>
    </div>
  );
}
