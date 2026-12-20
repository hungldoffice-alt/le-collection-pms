'use client';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { saveOwnerContract } from './actions';

export type OwnerContract = {
  id: string; ownerName: string; contractNo: string | null; startDate: string; endDate: string | null; roomNumbers: string[];
  mgmtFeeBp: number; ffeReserveBp: number; deductCommission: boolean; deductConsumables: boolean; annualFreeNights: number;
  blackoutDates: { from: string; to: string }[]; turnoverFee: string; isActive: boolean; note: string | null;
};

const pct = (bp: number) => String(bp / 100);
const bp = (s: string) => Math.round(Number(s.replace(',', '.') || 0) * 100);

/** Thêm hoặc sửa hợp đồng chủ sở hữu (Phase 41) */
export function OwnerContractForm({ pid, c }: { pid: string; c?: OwnerContract }) {
  const [v, setV] = useState({
    ownerName: c?.ownerName ?? '', contractNo: c?.contractNo ?? '', startDate: c?.startDate ?? '', endDate: c?.endDate ?? '',
    rooms: c?.roomNumbers.join(', ') ?? '', mgmt: c ? pct(c.mgmtFeeBp) : '', ffe: c ? pct(c.ffeReserveBp) : '', free: String(c?.annualFreeNights ?? 0),
    turnover: c?.turnoverFee ?? '0', note: c?.note ?? '',
  });
  const [black, setBlack] = useState<{ from: string; to: string }[]>(c?.blackoutDates ?? []);
  const [flags, setFlags] = useState({ deductCommission: c?.deductCommission ?? true, deductConsumables: c?.deductConsumables ?? true, isActive: c?.isActive ?? true });
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const [busy, start] = useTransition();
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value }) });
  const submit = () => start(async () => {
    setOk(false);
    const r = await saveOwnerContract(pid, c?.id ?? null, {
      ownerName: v.ownerName, contractNo: v.contractNo || undefined, startDate: v.startDate, endDate: v.endDate || undefined,
      roomIds: [], roomNumbers: v.rooms.split(/[,\s]+/).filter(Boolean), mgmtFeeBp: bp(v.mgmt), ffeReserveBp: bp(v.ffe),
      annualFreeNights: Number(v.free || 0), turnoverFee: v.turnover.replace(/\D/g, '') || '0', note: v.note || undefined,
      blackoutDates: black.filter((b) => b.from && b.to), ...flags,
    });
    setErr(r.error);
    setOk(!r.error);
  });
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs">Chủ sở hữu<input className={ui.input} {...bind('ownerName')} /></label>
        <label className="text-xs">Số hợp đồng<input className={ui.input} {...bind('contractNo')} /></label>
        <label className="text-xs">Phòng (để trống = cả cơ sở)<input className={ui.input} placeholder="A701, A702" {...bind('rooms')} /></label>
        <label className="text-xs">Hiệu lực từ<DateInput className={ui.input} {...bind('startDate')} /></label>
        <label className="text-xs">Đến (để trống = không thời hạn)<DateInput className={ui.input} {...bind('endDate')} /></label>
        <label className="text-xs">Đêm tự ở miễn phí / năm<input className={ui.input} inputMode="numeric" {...bind('free')} /></label>
        <label className="text-xs">Phí quản lý (% doanh thu phòng)<input className={ui.input} inputMode="decimal" {...bind('mgmt')} /></label>
        <label className="text-xs">Quỹ FF&amp;E (% doanh thu phòng)<input className={ui.input} inputMode="decimal" {...bind('ffe')} /></label>
        <label className="text-xs">Phí dọn phòng mỗi lượt tự ở (VND)<input className={ui.input} inputMode="numeric" {...bind('turnover')} /></label>
      </div>
      <div className="flex flex-wrap gap-4 text-xs">
        <label className="flex items-center gap-1"><input type="checkbox" checked={flags.deductCommission} onChange={(e) => setFlags({ ...flags, deductCommission: e.target.checked })} />Trừ hoa hồng kênh bán</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={flags.deductConsumables} onChange={(e) => setFlags({ ...flags, deductConsumables: e.target.checked })} />Trừ vật tư tiêu hao buồng phòng</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={flags.isActive} onChange={(e) => setFlags({ ...flags, isActive: e.target.checked })} />Đang hiệu lực</label>
      </div>
      <div className="space-y-1">
        <div className="text-xs text-muted-foreground">Khoảng cấm chủ tự ở (lễ, Tết, mùa cao điểm)</div>
        {black.map((b, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <DateInput aria-label="Ngày chặn từ" className={ui.input} value={b.from} onChange={(e) => setBlack(black.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
            <span>đến</span>
            <DateInput aria-label="Ngày chặn đến" className={ui.input} value={b.to} onChange={(e) => setBlack(black.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
            <button type="button" className={ui.small} onClick={() => setBlack(black.filter((_, j) => j !== i))}>Bỏ</button>
          </div>
        ))}
        <button type="button" className={ui.small} onClick={() => setBlack([...black, { from: '', to: '' }])}>Thêm khoảng cấm</button>
      </div>
      <label className="block text-xs">Ghi chú<input className={ui.input} {...bind('note')} /></label>
      <div className="flex items-center gap-2">
        <button className={ui.primary} disabled={busy} onClick={submit}>{c ? 'Lưu hợp đồng' : 'Thêm hợp đồng'}</button>
        {ok && <span className="text-success">Đã lưu</span>}
        {err && <span className="text-destructive">{err}</span>}
      </div>
    </div>
  );
}
