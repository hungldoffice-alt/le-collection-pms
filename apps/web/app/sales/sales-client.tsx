'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { DateInput } from '@/components/pms/date-input';
import { NumInput } from '@/components/ui/num-input';
import { useState, useTransition } from 'react';
import { vnd, type CommissionRow, type SalesAgent, type SalesContract } from '@/lib/api';
import { cn } from '@/lib/utils';
import { accrue, bookForContract, createAgent, createContract, freeRooms, getSeasons, payCommissions, runRelease, setAllotment, setSeasons, updateAgent, updateContract, type ContractSeason } from './actions';
import { fmtDate, type AllotmentKindCode } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { ExportButtons } from '@/components/pms/export-buttons';

const input = ui.input;
const primary = ui.primary;
const ghost = ui.ghost;
const addDays = (s: string, n: number) => new Date(new Date(s + 'T00:00:00Z').getTime() + n * 86400_000).toISOString().slice(0, 10);

function useAct() {
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const act = <T,>(fn: () => Promise<{ error?: string; data?: T }>, ok: (d: T) => string) =>
    start(async () => {
      setMsg('');
      setErr('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else setMsg(ok(r.data as T));
    });
  const note = (msg || err) && <p className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</p>;
  return { act, pending, note };
}

export function AgentForm() {
  const [f, setF] = useState({ code: '', name: '', kind: 'TA', taxCode: '', address: '', contactName: '', phone: '', email: '', paymentTermDays: 0 });
  const { act, pending, note } = useAct();
  const set = (k: string, v: string | number) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="font-medium">Thêm đối tác</div>
      <input className={input} placeholder="Mã (VD: VIETRAVEL)" value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} />
      <input className={input} placeholder="Tên đối tác" aria-label="Tên đối tác" value={f.name} onChange={(e) => set('name', e.target.value)} />
      <select aria-label="Loại đối tác" className={input} value={f.kind} onChange={(e) => set('kind', e.target.value)}>
        <option value="TA">Đại lý lữ hành (TA)</option><option value="TO">Công ty lữ hành, giá net (TO)</option><option value="OTA">OTA</option><option value="CORPORATE">Doanh nghiệp</option>
      </select>
      <input className={input} placeholder="Mã số thuế" aria-label="Mã số thuế" value={f.taxCode} onChange={(e) => set('taxCode', e.target.value)} />
      <input className={input} placeholder="Địa chỉ trên hoá đơn" aria-label="Địa chỉ trên hoá đơn" maxLength={250} value={f.address} onChange={(e) => set('address', e.target.value)} />
      <input className={input} placeholder="Người liên hệ" aria-label="Người liên hệ" value={f.contactName} onChange={(e) => set('contactName', e.target.value)} />
      <div className="grid grid-cols-2 gap-2">
        <input className={input} placeholder="Điện thoại" aria-label="Điện thoại" value={f.phone} onChange={(e) => set('phone', e.target.value)} />
        <input className={input} placeholder="Email" aria-label="Email" value={f.email} onChange={(e) => set('email', e.target.value)} />
      </div>
      <label className="flex items-center gap-2 text-xs">Hạn thanh toán <NumInput type="number" min={0} max={365} className={cn(input, 'w-20')} value={f.paymentTermDays} onChange={(e) => set('paymentTermDays', +e.target.value || 0)} /> ngày</label>
      <GuardButton className={cn(primary, 'w-full')} disabled={pending} missing={[!f.code && 'mã', !f.name && 'tên']} onClick={() => act(() => createAgent(Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''))), () => 'Đã thêm đối tác')}>Thêm</GuardButton>
      {note}
    </div>
  );
}

export function AgentToggle({ id, active }: { id: string; active: boolean }) {
  const { act, pending, note } = useAct();
  return <span><button className="text-xs underline disabled:opacity-50" disabled={pending} onClick={() => act(() => updateAgent(id, { isActive: !active }), () => '')}>{active ? 'Ngừng' : 'Mở lại'}</button>{note}</span>;
}

export function ContractToggle({ id, code, agent, kind, active }: { id: string; code: string; agent: string; kind: AllotmentKindCode; active: boolean }) {
  const { act, pending, note } = useAct();
  const ask = useConfirm();
  const go = async () => {
    // Mua đứt / cam kết: ngừng là bỏ khoản đối tác phải trả cho các đêm còn lại, chỉ quản lý, có lý do
    if (active && kind !== 'SOFT') {
      const ok = await ask({ action: 'sm.contract_stop', subject: `${agent} · ${code}`, details: ['Quỹ phòng từ hôm nay trả về bán chung', 'Không thu tiền phòng không dùng của các đêm từ hôm nay trở đi; các đêm đã qua vẫn chốt được', 'Chỉ quản lý làm được'] });
      if (ok) act(() => updateContract(id, { isActive: false, reason: ok.reason }), () => '');
    } else act(() => updateContract(id, { isActive: !active }), () => '');
  };
  return <span><button className="text-xs underline disabled:opacity-50" disabled={pending} onClick={() => void go()}>{active ? 'Ngừng hợp đồng' : 'Mở lại'}</button>{note}</span>;
}

export function ContractForm({ propertyId, agents, roomTypes }: { propertyId: string; agents: SalesAgent[]; roomTypes: { id: string; code: string; name: string; baseRate: string }[] }) {
  const year = new Date().getUTCFullYear() + 1;
  const [f, setF] = useState({ agentId: agents[0]?.id ?? '', rateType: 'COMMISSION', allotmentKind: 'SOFT', commissionPct: 10, validFrom: `${year}-01-01`, validTo: `${year}-12-31`, cutoffDays: 7, commitPct: 80, commitBasis: 'MONTH', penaltyPct: 100 });
  const [rates, setRates] = useState<Record<string, string>>({});
  const { act, pending, note } = useAct();
  const set = (k: string, v: string | number) => setF((x) => ({ ...x, [k]: v }));
  const list = Object.entries(rates).filter(([, v]) => /^\d+$/.test(v)).map(([roomTypeId, rate]) => ({ roomTypeId, rate }));
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="font-medium">Hợp đồng mới</div>
      <select aria-label="Đối tác" className={input} value={f.agentId} onChange={(e) => set('agentId', e.target.value)}>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <div className="grid grid-cols-2 gap-2">
        <select aria-label="Kiểu giá" className={input} value={f.rateType} onChange={(e) => set('rateType', e.target.value)}><option value="COMMISSION">Có hoa hồng</option><option value="NET">Giá net</option></select>
        {f.rateType === 'COMMISSION' && <label className="flex items-center gap-1 text-xs"><NumInput type="number" min={0} max={50} step={0.5} className={input} value={f.commissionPct} onChange={(e) => set('commissionPct', +e.target.value || 0)} />%</label>}
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label>Từ ngày<DateInput className={input} value={f.validFrom} onChange={(e) => set('validFrom', e.target.value)} /></label>
        <label>Đến ngày<DateInput className={input} value={f.validTo} onChange={(e) => set('validTo', e.target.value)} /></label>
      </div>
      <select aria-label="Loại phòng giữ chỗ" className={input} value={f.allotmentKind} onChange={(e) => set('allotmentKind', e.target.value)}>
        <option value="SOFT">Giữ mềm (allotment)</option>
        <option value="COMMIT">Cam kết sản lượng (commit)</option>
        <option value="HARD">Mua đứt (hard block)</option>
      </select>
      <p className="text-xs text-muted-foreground">{{ SOFT: 'Phần chưa bán tự nhả khi qua hạn nhả phòng, đối tác không trả gì.', COMMIT: 'Nhả phòng như giữ mềm, nhưng đối tác bảo đảm dùng một tỷ lệ quỹ phòng, thiếu thì trả tiền.', HARD: 'Không tự nhả. Đối tác trả tiền mọi phòng không dùng.' }[f.allotmentKind]}</p>
      {f.allotmentKind === 'COMMIT' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label>Bảo đảm dùng (%)<NumInput type="number" min={1} max={100} className={input} value={f.commitPct} onChange={(e) => set('commitPct', +e.target.value || 0)} /></label>
          <label>Tính theo<select className={input} value={f.commitBasis} onChange={(e) => set('commitBasis', e.target.value)}><option value="MONTH">Từng tháng</option><option value="CONTRACT">Cả hợp đồng</option></select></label>
        </div>
      )}
      {f.allotmentKind !== 'SOFT' && <label className="flex items-center gap-2 text-xs">Phòng {f.allotmentKind === 'HARD' ? 'không dùng' : 'thiếu cam kết'} tính <NumInput type="number" min={1} max={100} className={cn(input, 'w-20')} value={f.penaltyPct} onChange={(e) => set('penaltyPct', +e.target.value || 0)} /> % giá hợp đồng</label>}
      {f.allotmentKind !== 'HARD' && <label className="flex items-center gap-2 text-xs">Nhả phòng giữ trước <NumInput type="number" min={0} max={90} className={cn(input, 'w-16')} value={f.cutoffDays} onChange={(e) => set('cutoffDays', +e.target.value || 0)} /> ngày</label>}
      <div className="space-y-1 text-xs">
        <div className="text-muted-foreground">Giá mỗi đêm (đã gồm phí, VAT); để trống = không bán hạng này</div>
        {roomTypes.map((t) => (
          <label key={t.id} className="flex items-center justify-between gap-2">{t.name} <span className="text-muted-foreground">({vnd(t.baseRate)})</span>
            <input className={cn(input, 'w-32 text-right')} inputMode="numeric" value={rates[t.id] ?? ''} onChange={(e) => setRates((r) => ({ ...r, [t.id]: e.target.value.replace(/\D/g, '') }))} />
          </label>
        ))}
      </div>
      <GuardButton className={cn(primary, 'w-full')} disabled={pending || list.length === 0} missing={[!f.agentId && 'đối tác', f.allotmentKind === 'COMMIT' && !f.commitPct && 'tỷ lệ bảo đảm dùng']} onClick={() => act(() => createContract(propertyId, { ...f, commissionPct: f.rateType === 'NET' ? 0 : f.commissionPct, commitPct: f.allotmentKind === 'COMMIT' ? f.commitPct : undefined, commitBasis: f.allotmentKind === 'COMMIT' ? f.commitBasis : undefined, penaltyPct: f.allotmentKind === 'SOFT' ? undefined : f.penaltyPct || undefined, rates: list }), () => 'Đã tạo hợp đồng')}>Tạo hợp đồng</GuardButton>
      {note}
    </div>
  );
}

export function AllotmentForm({ contract, defaultFrom }: { contract: { id: string; allotmentKind: AllotmentKindCode; rates: { roomTypeId: string; roomType: { name: string } }[] }; defaultFrom: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ roomTypeId: contract.rates[0]?.roomTypeId ?? '', from: defaultFrom, to: addDays(defaultFrom, 29), rooms: 2, reason: '' });
  const [days, setDays] = useState<number[]>([]);
  const { act, pending, note } = useAct();
  if (!open) return <button className={ghost} onClick={() => setOpen(true)}>Giữ phòng cho đối tác</button>;
  return (
    <div className="flex w-full flex-wrap items-end gap-2 rounded-md bg-muted p-2 text-xs">
      <label>Hạng<select className={input} value={f.roomTypeId} onChange={(e) => setF({ ...f, roomTypeId: e.target.value })}>{contract.rates.map((r) => <option key={r.roomTypeId} value={r.roomTypeId}>{r.roomType.name}</option>)}</select></label>
      <label className="w-40">Từ đêm<DateInput className={input} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
      <label className="w-40">Đến đêm<DateInput className={input} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
      <label className="w-24">Số phòng<NumInput type="number" min={0} className={input} value={f.rooms} onChange={(e) => setF({ ...f, rooms: +e.target.value || 0 })} /></label>
      <fieldset className="w-full">
        <legend className="mb-1">Các thứ trong tuần (không chọn = mọi đêm)</legend>
        <div className="flex flex-wrap gap-1">
          {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((l, i) => <button key={l} type="button" aria-pressed={days.includes(i + 1)} className={ui.chip} onClick={() => setDays((d) => (d.includes(i + 1) ? d.filter((x) => x !== i + 1) : [...d, i + 1]))}>{l}</button>)}
        </div>
      </fieldset>
      {contract.allotmentKind !== 'SOFT' && <label className="min-w-48 flex-1">Lý do (khi nhả bớt, chỉ quản lý)<input className={input} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>}
      <button className={primary} disabled={pending} onClick={() => act(() => setAllotment(contract.id, { ...f, weekdays: days.length ? days : undefined, reason: f.reason || undefined }), (d: { nights: number; pastCutoff: number }) => `Đã đặt ${f.rooms} phòng cho ${d.nights} đêm${d.pastCutoff ? `, trong đó ${d.pastCutoff} đêm đã qua hạn nhả nên không giữ` : ''}`)}>Lưu</button>
      <button className={ghost} onClick={() => setOpen(false)}>Đóng</button>
      {note}
    </div>
  );
}

export function BookingForm({ contract, defaultFrom }: { contract: SalesContract; defaultFrom: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ checkIn: defaultFrom, checkOut: addDays(defaultFrom, 2), fullName: '', phone: '', agentRef: '', adults: 2 });
  const [rooms, setRooms] = useState<{ id: string; number: string; type: string }[] | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const { act, pending, note } = useAct();
  if (!open) return <button className={ghost} onClick={() => setOpen(true)}>Đặt phòng theo hợp đồng</button>;
  const types = contract.rates.map((r) => r.roomTypeId);
  return (
    <div className="w-full space-y-2 rounded-md bg-muted p-2 text-xs">
      <div className="flex flex-wrap items-end gap-2">
        <label>Đến<DateInput className={input} value={f.checkIn} onChange={(e) => { setF({ ...f, checkIn: e.target.value }); setRooms(null); }} /></label>
        <label>Đi<DateInput className={input} value={f.checkOut} onChange={(e) => { setF({ ...f, checkOut: e.target.value }); setRooms(null); }} /></label>
        <button className={ghost} disabled={pending} onClick={() => act(async () => {
          const r = await freeRooms(contract.propertyId, f.checkIn, f.checkOut, types);
          if (r.data) { setRooms(r.data); setSel([]); }
          return r;
        }, (d: unknown[]) => `${d.length} phòng trống`)}>Tìm phòng trống</button>
      </div>
      {rooms && (
        <div className="flex flex-wrap gap-2">
          {rooms.map((r) => (
            <label key={r.id} className={cn('cursor-pointer rounded border px-2 py-1', sel.includes(r.id) ? 'border-brand bg-brand text-brand-fg' : 'border-border bg-card')}>
              <input type="checkbox" className="hidden" checked={sel.includes(r.id)} onChange={() => setSel((s) => (s.includes(r.id) ? s.filter((x) => x !== r.id) : [...s, r.id]))} />{r.number} · {r.type}
            </label>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-48 flex-1">Tên khách<input className={input} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></label>
        <label>Điện thoại<input className={input} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        <label>Mã voucher đối tác<input className={input} value={f.agentRef} onChange={(e) => setF({ ...f, agentRef: e.target.value })} /></label>
        <label>Người lớn<NumInput type="number" min={1} className={cn(input, 'w-16')} value={f.adults} onChange={(e) => setF({ ...f, adults: +e.target.value || 1 })} /></label>
        <GuardButton className={primary} disabled={pending} missing={[f.fullName.length < 2 && 'họ tên (ít nhất 2 ký tự)']} blocked={(!sel.length && 'Chưa chọn mục nào.')} onClick={() => act(() => bookForContract(contract.id, { guest: { fullName: f.fullName, phone: f.phone || undefined }, checkIn: f.checkIn, checkOut: f.checkOut, roomIds: sel, adults: f.adults, agentRef: f.agentRef || undefined }), (d: { code: string; allotment: { covered: boolean } }) => `Đã đặt ${d.code}${d.allotment.covered ? ' (trong allotment)' : ' (ngoài allotment)'}`)}>Đặt phòng</GuardButton>
        <button className={ghost} onClick={() => setOpen(false)}>Đóng</button>
      </div>
      {note}
    </div>
  );
}

const ST: Record<string, string> = { ACCRUED: 'Chờ chi', PAID: 'Đã chi', VOID: 'Huỷ' };
export function CommissionTable({ propertyId, rows, canPay }: { propertyId: string; rows: CommissionRow[]; canPay: boolean }) {
  const [sel, setSel] = useState<string[]>([]);
  const [ref, setRef] = useState('');
  const { act, pending, note } = useAct();
  const due = rows.filter((r) => r.status === 'ACCRUED');
  const total = due.reduce((a, r) => a + BigInt(r.amount), 0n);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Chờ chi: <b>{vnd(total.toString())} ₫</b> ({due.length} đặt phòng)</span>
        {canPay && <button className={ghost} disabled={pending} onClick={() => act(() => accrue(propertyId), (d: { accrued: number }) => `Ghi nhận thêm ${d.accrued} dòng`)}>Ghi nhận hoa hồng mới</button>}
        <ExportButtons href={`/sales/commissions.csv?property=${propertyId}`} csv />
        {canPay && sel.length > 0 && (
          <>
            <input className="rounded-md border border-border px-2 py-1.5" placeholder="Số chứng từ chi (UNC…)" aria-label="Số chứng từ chi (UNC…)" value={ref} onChange={(e) => setRef(e.target.value)} />
            <GuardButton className={primary} disabled={pending} missing={[ref.length < 3 && 'số tham chiếu (ít nhất 3 ký tự)']} onClick={() => act(() => payCommissions(propertyId, sel, ref), (d: { paid: number }) => { setSel([]); return `Đã chi ${d.paid} dòng`; })}>Đánh dấu đã chi ({sel.length})</GuardButton>
          </>
        )}
      </div>
      {note}
      <p className="text-xs text-muted-foreground">Hoa hồng chỉ ghi nhận khi khách đã trả phòng và mọi folio đã đóng, tính trên doanh thu phòng trước phí phục vụ và VAT. Hợp đồng giá net không có hoa hồng.</p>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr className="border-b border-border"><th className="w-6"><span className="sr-only">Chọn</span></th><th className="py-2">Đối tác</th><th>Đặt phòng</th><th>Khách</th><th>Lưu trú</th><th className="text-right">Doanh thu phòng</th><th className="text-right">%</th><th className="text-right">Hoa hồng</th><th className="px-2">Trạng thái</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-border">
              <td>{canPay && r.status === 'ACCRUED' && <input type="checkbox" checked={sel.includes(r.id)} onChange={() => setSel((s) => (s.includes(r.id) ? s.filter((x) => x !== r.id) : [...s, r.id]))} />}</td>
              <td className="py-2">{r.agent.name}</td>
              <td className="font-mono text-xs">{r.reservation.code}{r.reservation.agentRef && <div className="text-muted-foreground">{r.reservation.agentRef}</div>}</td>
              <td>{r.reservation.guest.fullName}</td>
              <td className="text-xs">{r.reservation.checkIn.slice(0, 10).split('-').reverse().join('/')} → {r.reservation.checkOut.slice(0, 10).split('-').reverse().join('/')}</td>
              <td className="text-right tabular-nums">{vnd(r.base)}</td>
              <td className="text-right">{r.bp / 100}</td>
              <td className="text-right font-medium tabular-nums">{vnd(r.amount)}</td>
              <td className="px-2 text-xs">{ST[r.status]}{r.paidRef && ` · ${r.paidRef}`}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={9} className="py-4 text-muted-foreground">Chưa có hoa hồng.</td></tr>}
        </tbody>
      </table></div>
    </div>
  );
}

/** Phase 74: giá hợp đồng theo mùa: trong khoảng ngày của mùa, giá mùa thay giá phẳng của hợp đồng (ghi theo từng đêm) */
export function SeasonsForm({ contract }: { contract: SalesContract }) {
  const [rows, setRows] = useState<ContractSeason[] | null>(null);
  const { act, pending, note } = useAct();
  const [loadErr, setLoadErr] = useState('');
  const open = async () => {
    const r = await getSeasons(contract.id);
    if (r.error) setLoadErr(r.error);
    else setRows(r.data ?? []);
  };
  if (!rows) return (
    <>
      <button className={ghost} onClick={() => void open()}>Giá theo mùa</button>
      {loadErr && <p className="text-xs text-destructive">{loadErr}</p>}
    </>
  );
  const set = (i: number, k: keyof ContractSeason, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const from = contract.validFrom.slice(0, 10);
  return (
    <div className="w-full space-y-2 rounded-md bg-muted p-2 text-xs">
      <p className="text-muted-foreground">Mùa phải nằm trong hạn hợp đồng ({fmtDate(contract.validFrom)} – {fmtDate(contract.validTo)}); cùng hạng phòng không được chồng ngày. Ngày cuối là đêm cuối áp dụng.</p>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          <label>Hạng<select className={input} value={r.roomTypeId} onChange={(e) => set(i, 'roomTypeId', e.target.value)}>{contract.rates.map((x) => <option key={x.roomTypeId} value={x.roomTypeId}>{x.roomType.name}</option>)}</select></label>
          <label>Tên mùa<input className={cn(input, 'w-32')} value={r.name} onChange={(e) => set(i, 'name', e.target.value)} /></label>
          <label>Từ đêm<DateInput className={input} value={r.startDate} onChange={(e) => set(i, 'startDate', e.target.value)} /></label>
          <label>Đến đêm<DateInput className={input} value={r.endDate} onChange={(e) => set(i, 'endDate', e.target.value)} /></label>
          <label>Giá / đêm<NumInput className={cn(input, 'w-32')} value={r.rate} onChange={(e) => set(i, 'rate', e.target.value.replace(/\D/g, ''))} /></label>
          <button className={ghost} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Bỏ</button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button className={ghost} onClick={() => setRows([...rows, { roomTypeId: contract.rates[0]?.roomTypeId ?? '', name: 'Cao điểm', startDate: from, endDate: from, rate: contract.rates[0]?.rate ?? '' }])}>Thêm mùa</button>
        <button className={primary} disabled={pending || rows.some((r) => !r.name.trim() || !r.rate)} onClick={() => act(() => setSeasons(contract.id, rows), (d: ContractSeason[]) => `Đã lưu ${d.length} mùa`)}>Lưu bảng giá mùa</button>
        <button className={ghost} onClick={() => setRows(null)}>Đóng</button>
      </div>
      {note}
    </div>
  );
}

/** Phase 74: chạy ngay việc nhả allotment quá cut-off và tắt hợp đồng hết hạn (máy chủ tự chạy mỗi giờ) */
export function ReleaseButton({ propertyId }: { propertyId: string }) {
  const { act, pending, note } = useAct();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ghost} disabled={pending} onClick={() => act(() => runRelease(propertyId), (d: { releasedCells: number; releasedRooms: number; expiredContracts: string[] }) => `Đã nhả ${d.releasedRooms} phòng (${d.releasedCells} ô)${d.expiredContracts.length ? `; tắt hợp đồng hết hạn: ${d.expiredContracts.join(', ')}` : ''}`)}>Chạy nhả allotment ngay</button>
      {note}
    </span>
  );
}
