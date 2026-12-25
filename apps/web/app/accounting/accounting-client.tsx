'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { useState, useTransition } from 'react';
import { vnd, type LedgerAccountRow, type Property } from '@/lib/api';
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
        <label>Cơ sở<select className={input} value={head.propertyId} onChange={(e) => setHead({ ...head, propertyId: e.target.value })}>{chainWide && <option value="">Văn phòng công ty</option>}{props.map((p) => <option key={p.id} value={p.id}>{p.id}</option>)}</select></label>
      </div>
      <input className={input} placeholder="Diễn giải" aria-label="Diễn giải" value={head.description} onChange={(e) => setHead({ ...head, description: e.target.value })} />
      <input className={input} aria-label={type === 'PT' ? 'Người nộp tiền' : type === 'PC' ? 'Người nhận tiền' : 'Đối tác'} placeholder={type === 'PT' ? 'Người nộp tiền' : type === 'PC' ? 'Người nhận tiền' : 'Đối tác'} value={head.counterparty} onChange={(e) => setHead({ ...head, counterparty: e.target.value })} />
      <datalist id="acct-list">{accounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</datalist>
      <table className="w-full text-xs">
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
      </table>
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
  if (!open) return <button className="font-sans text-xs underline" onClick={() => setOpen(true)}>Đảo</button>;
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
