'use client';
import { FileInput } from '@/components/pms/file-input';
import { GuardButton } from '@/components/pms/guard-button';
import { parseDmy, parseStatementMoney } from '@lc/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { autoMatchBank, ignoreStatementLine, importStatement, matchStatementLine, unmatchStatementLine } from '../actions';

type Parsed = { transactionRef: string; valueDate: string; amount: string; description: string };

function splitRow(line: string, sep: string) {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === sep && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

/** Đọc sao kê CSV / dán từ Excel: nhận cột ngày, số tham chiếu, nội dung, và (ghi có + ghi nợ) hoặc (số tiền) */
export function parseStatement(text: string): { rows: Parsed[]; error?: string } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { rows: [], error: 'Cần dòng tiêu đề và ít nhất một dòng giao dịch' };
  const sep = lines[0].includes('\t') ? '\t' : lines[0].split(';').length > lines[0].split(',').length ? ';' : ',';
  const head = splitRow(lines[0], sep).map(norm);
  const col = (...keys: string[]) => head.findIndex((h) => keys.some((k) => h.includes(k)));
  const iDate = col('ngay', 'date');
  const iRef = col('tham chieu', 'so ct', 'ma gd', 'ref', 'so giao dich', 'transaction');
  const iDesc = col('noi dung', 'dien giai', 'mo ta', 'description');
  const iCr = col('ghi co', 'credit', 'so tien vao', 'tien vao');
  const iDr = col('ghi no', 'debit', 'so tien ra', 'tien ra');
  const iAmt = col('so tien', 'amount');
  if (iDate < 0 || iRef < 0 || (iAmt < 0 && iCr < 0)) return { rows: [], error: 'Không nhận ra cột: cần Ngày, Số tham chiếu và Ghi có / Ghi nợ (hoặc Số tiền)' };
  const rows: Parsed[] = [];
  for (const [n, l] of lines.slice(1).entries()) {
    const c = splitRow(l, sep);
    const rawDate = c[iDate] ?? '';
    const date = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : parseDmy(rawDate.split(' ')[0]);
    if (!date) return { rows: [], error: `Dòng ${n + 2}: ngày "${rawDate}" không đọc được (dd/mm/yyyy)` };
    const cell = (i: number) => (i >= 0 ? c[i] ?? '' : '');
    const [cr, dr] = iCr >= 0 ? [parseStatementMoney(cell(iCr)), parseStatementMoney(cell(iDr))] : [parseStatementMoney(cell(iAmt)), 0n];
    if (cr === null || dr === null) return { rows: [], error: `Dòng ${n + 2}: số tiền "${cr === null ? cell(iCr >= 0 ? iCr : iAmt) : cell(iDr)}" không đọc được` };
    const amt = cr - (dr < 0n ? -dr : dr);
    if (amt === 0n) continue;
    rows.push({ transactionRef: (c[iRef] ?? '').trim() || `${date}-${n + 1}`, valueDate: date, amount: amt.toString(), description: (iDesc >= 0 ? c[iDesc] : '') ?? '' });
  }
  return { rows };
}

/** Xem trước tổng tiền và vài dòng đầu, để thấy ngay nếu số tiền bị đọc sai */
function Preview({ rows }: { rows: Parsed[] }) {
  const sum = (out: boolean) => rows.filter((r) => r.amount.startsWith('-') === out).reduce((a, r) => a + BigInt(r.amount), 0n);
  const vnd = (v: bigint | string) => `${BigInt(v).toLocaleString('vi-VN')} ₫`;
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/40 p-3 text-sm" role="status">
      <p>
        {rows.length} giao dịch. Tiền vào <b className="tabular-nums">{vnd(sum(false))}</b>, tiền ra <b className="tabular-nums">{vnd(-sum(true))}</b>. Đối chiếu với sao kê trước khi nhập.
      </p>
      <ul className="space-y-1 text-xs">
        {rows.slice(0, 5).map((r, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">{r.valueDate.split('-').reverse().join('/')} · {r.description || r.transactionRef}</span>
            <span className="shrink-0 tabular-nums">{vnd(r.amount)}</span>
          </li>
        ))}
        {rows.length > 5 && <li className="text-muted-foreground">và {rows.length - 5} giao dịch nữa</li>}
      </ul>
    </div>
  );
}

export function ImportStatement({ bankAccount }: { bankAccount: string }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  const parsed = text ? parseStatement(text) : null;
  return (
    <details className="rounded-lg border border-border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Nhập sao kê tài khoản {bankAccount}</summary>
      <div className="mt-2 space-y-2">
        <p className="text-xs text-muted-foreground">Tải sao kê từ internet banking dạng CSV / Excel, chép cả bảng (kể cả dòng tiêu đề) dán vào đây, hoặc chọn file CSV. Dòng đã nhập trước đó (cùng số tham chiếu) tự bỏ qua.</p>
        <FileInput label="Chọn tệp sao kê" accept=".csv,.txt" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
        <textarea className={`${ui.input} h-32 font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Ngày\tSố tham chiếu\tNội dung\tGhi nợ\tGhi có\n05/12/2026\tFT2634000123\tNGUYEN VAN A CK LC2612-0005\t\t2.500.000'} aria-label="Sao kê" />
        {parsed?.error && <p role="alert" className="text-xs text-destructive">{parsed.error}</p>}
        {parsed && !parsed.error && parsed.rows.length > 0 && <Preview rows={parsed.rows} />}
        <div className="flex items-center gap-2">
          <GuardButton className={ui.primary} disabled={busy} blocked={parsed?.error ? 'Sao kê chưa đọc được (xem dòng báo đỏ phía trên). Sửa xong rồi nhập.' : !parsed || !parsed.rows.length ? 'Chưa có dòng sao kê nào. Chọn tệp hoặc dán bảng sao kê vào ô trên.' : false} onClick={() => start(async () => {
            const r = await importStatement({ bankAccount, lines: parsed!.rows });
            if (r.error) return setMsg(r.error);
            setMsg(`Đã nhập ${r.data!.imported} dòng (trùng ${r.data!.duplicates}), khớp tự động ${r.data!.matched}, còn treo ${r.data!.unmatched}`);
            setText('');
            router.refresh();
          })}>Nhập và khớp tự động</GuardButton>
          {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
        </div>
      </div>
    </details>
  );
}

export function AutoMatchButton({ bankAccount }: { bankAccount: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => start(async () => { const r = await autoMatchBank(bankAccount); setMsg(r.error ?? `Khớp thêm ${r.data!.matched} dòng`); router.refresh(); })}>Khớp tự động lại</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

type BookItem = { id: string; postingDate: string; amount: string; voucherNo: string; description: string };

/** Xử lý một dòng treo: chọn chứng từ cùng số tiền, hoặc giải trình bỏ qua */
export function ResolveLine({ id, amount, book, status }: { id: string; amount: string; book: BookItem[]; status: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<'' | 'match' | 'ignore' | 'unmatch'>('');
  const [pick, setPick] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  const cands = book.filter((b) => b.amount === amount);
  const go = (fn: () => Promise<{ error?: string }>) => start(async () => { const r = await fn(); if (r.error) return setErr(r.error); setMode(''); router.refresh(); });
  if (status !== 'UNMATCHED') {
    if (mode !== 'unmatch') return <button className={ui.small} onClick={() => setMode('unmatch')}>Bỏ khớp</button>;
    return (
      <div className="flex flex-wrap items-center justify-end gap-1">
        <input className={`${ui.input} min-w-48`} placeholder="Lý do bỏ khớp" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Lý do bỏ khớp" />
        <GuardButton className={ui.small} disabled={busy} missing={[reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)']} onClick={() => go(() => unmatchStatementLine(id, reason.trim()))}>Bỏ khớp</GuardButton>
        {err && <span role="alert" className="w-full text-right text-xs text-destructive">{err}</span>}
      </div>
    );
  }
  if (!mode) return (
    <div className="flex justify-end gap-1">
      <button className={ui.small} onClick={() => setMode('match')}>Khớp{cands.length ? ` (${cands.length})` : ''}</button>
      <button className={ui.small} onClick={() => setMode('ignore')}>Giải trình</button>
    </div>
  );
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {mode === 'match' ? (
        cands.length ? <>
          <select className={ui.input} value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Chứng từ"><option value="">Chọn chứng từ cùng số tiền</option>{cands.map((b) => <option key={b.id} value={b.id}>{b.voucherNo} {b.postingDate.split('-').reverse().join('/')} {b.description.slice(0, 40)}</option>)}</select>
          <button className={ui.small} disabled={busy || !pick} onClick={() => go(() => matchStatementLine(id, pick))}>Khớp</button>
        </> : <span className="text-xs text-muted-foreground">Không có chứng từ cùng số tiền trong tháng: ghi bút toán (phí, lãi, khoản chưa ghi) rồi khớp.</span>
      ) : <>
        <input className={`${ui.input} min-w-48`} placeholder="Lý do (ít nhất 10 ký tự)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Lý do" />
        <GuardButton className={ui.small} disabled={busy} missing={[reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)']} onClick={() => go(() => ignoreStatementLine(id, reason.trim()))}>Lưu giải trình</GuardButton>
      </>}
      <button className={ui.small} onClick={() => setMode('')}>Thôi</button>
      {err && <span role="alert" className="w-full text-right text-xs text-destructive">{err}</span>}
    </div>
  );
}
