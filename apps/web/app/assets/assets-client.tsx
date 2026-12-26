'use client';
import { MonthInput } from '@/components/pms/month-input';
import { GuardButton } from '@/components/pms/guard-button';
import { propertyShort } from '@/components/pms/property';
import { DateInput } from '@/components/pms/date-input';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AllocationBasis, AllocationRuleRow, AssetKind, AssetRow, JournalTemplateLine, JournalTemplateRow, Property, Supplier } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { BASIS_VI, DEFAULT_EXPENSE, DEPTS, KIND_VI, SOURCE_VI } from './labels';
import { createAsset, createRule, createTemplate, disposeAsset, transferAsset, postTemplate, reverseRun, runDepreciation, runRule, updateAsset, updateRule, updateTemplate } from './actions';

const digits = (v: string) => v.replace(/\D/g, '');

function useAct() {
  const router = useRouter();
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const go = <T,>(fn: () => Promise<{ error?: string; data?: T }>, after?: (d: T) => void) =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await fn();
      if (r.error) return setErr(r.error);
      after?.(r.data as T);
      router.refresh();
    });
  const note = err ? <Alert variant="destructive" className="text-sm">{err}</Alert> : msg ? <Alert className="text-sm">{msg}</Alert> : null;
  return { go, pending, note, setErr, setMsg };
}

/** Ghi tăng tài sản: TSCĐ, CCDC, chi phí trả trước */
export function AssetDialog({ props, suppliers, defaultProperty }: { props: Property[]; suppliers: Supplier[]; defaultProperty?: string }) {
  const [open, setOpen] = useState(false);
  const blank = { code: '', name: '', kind: 'FIXED_TANGIBLE' as AssetKind, propertyId: defaultProperty || props[0]?.id || '', usaliDept: '', location: '', expenseAccount: '6424', cost: '', vat: '', openingAccum: '', months: '60', startMonth: '', acquiredOn: '', source: 'BANK', supplierId: '', note: '' };
  const [f, setF] = useState(blank);
  const { go, pending, note, setErr } = useAct();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: ['cost', 'vat', 'openingAccum', 'months', 'expenseAccount'].includes(k) ? digits(e.target.value) : e.target.value });
  const remaining = f.cost ? BigInt(f.cost) - BigInt(f.openingAccum || '0') : 0n;
  const monthly = remaining > 0n && Number(f.months) > 0 ? remaining / BigInt(f.months) : 0n;
  const ok = f.code.length >= 2 && f.name.trim().length >= 2 && f.cost && Number(f.months) > 0 && f.acquiredOn && f.expenseAccount && (f.source !== 'PAYABLE' || f.supplierId);
  const submit = () => {
    const body: Record<string, unknown> = { code: f.code, name: f.name.trim(), kind: f.kind, propertyId: f.propertyId, expenseAccount: f.expenseAccount, cost: f.cost, months: Number(f.months), acquiredOn: f.acquiredOn, source: f.source };
    for (const k of ['usaliDept', 'location', 'startMonth', 'note'] as const) if (f[k]) body[k] = f[k];
    if (f.vat && f.source !== 'OPENING' && f.source !== 'STOCK') body.vat = f.vat;
    if (f.openingAccum && f.source === 'OPENING') body.openingAccum = f.openingAccum;
    if (f.source === 'PAYABLE') body.supplierId = f.supplierId;
    go(() => createAsset(body), () => { setOpen(false); setF(blank); });
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); }}>
      <DialogTrigger className={ui.primary}>Ghi tăng tài sản</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Ghi tăng tài sản</DialogTitle>
          <DialogDescription>Mua mới ghi Nợ 211/213/242 (và 1331 nếu có thuế), Có tiền hoặc 331. Tài sản cũ đưa vào sổ đầu kỳ không ghi sổ, chỉ nhập hao mòn đã có.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Mã tài sản<input className={ui.input} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_.-]/g, '') })} placeholder="TS-LODGE-001" /></label>
          <label className="space-y-1">Loại<select className={ui.input} value={f.kind} onChange={(e) => { const k = e.target.value as AssetKind; setF({ ...f, kind: k, expenseAccount: DEFAULT_EXPENSE[k], months: k === 'TOOL' ? '24' : k === 'PREPAID' ? '12' : '60' }); }}>{Object.entries(KIND_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="space-y-1 sm:col-span-2">Tên tài sản<input className={ui.input} value={f.name} onChange={set('name')} placeholder="Máy giặt công nghiệp 25 kg" /></label>
          <label className="space-y-1">Cơ sở<select className={ui.input} value={f.propertyId} onChange={set('propertyId')}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="space-y-1">Bộ phận sử dụng<select className={ui.input} value={f.usaliDept} onChange={set('usaliDept')}><option value="">Không gắn bộ phận</option>{DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="space-y-1">Nguồn<select className={ui.input} value={f.source} onChange={set('source')}>{Object.entries(SOURCE_VI).filter(([k]) => k !== 'STOCK' || f.kind === 'TOOL').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          {f.source === 'PAYABLE' ? (
            <label className="space-y-1">Nhà cung cấp<select className={ui.input} value={f.supplierId} onChange={set('supplierId')}><option value="">Chọn nhà cung cấp</option>{suppliers.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></label>
          ) : <label className="space-y-1">Vị trí<input className={ui.input} value={f.location} onChange={set('location')} placeholder="Phòng giặt" /></label>}
          <label className="space-y-1">Ngày mua / ghi tăng<DateInput className={ui.input} value={f.acquiredOn} onChange={set('acquiredOn')} /></label>
          <div className="space-y-1"><span className="block">Tháng bắt đầu khấu hao</span><MonthInput aria-label="Tháng bắt đầu khấu hao" value={f.startMonth} onChange={set('startMonth')} /><span className="block text-xs text-muted-foreground">Để trống = tháng ghi tăng</span></div>
          <label className="space-y-1">Nguyên giá (đ)<input className={ui.input} inputMode="numeric" value={f.cost} onChange={set('cost')} /></label>
          {f.source === 'OPENING' ? (
            <label className="space-y-1">Hao mòn luỹ kế đã có (đ)<input className={ui.input} inputMode="numeric" value={f.openingAccum} onChange={set('openingAccum')} /></label>
          ) : f.source !== 'STOCK' ? (
            <label className="space-y-1">Thuế GTGT đầu vào (đ)<input className={ui.input} inputMode="numeric" value={f.vat} onChange={set('vat')} placeholder="0" /></label>
          ) : <span />}
          <label className="space-y-1">Số tháng {f.kind === 'TOOL' || f.kind === 'PREPAID' ? 'phân bổ' : 'khấu hao'}{f.source === 'OPENING' ? ' còn lại' : ''}<input className={ui.input} inputMode="numeric" value={f.months} onChange={set('months')} /></label>
          <label className="space-y-1">TK chi phí<input className={ui.input} inputMode="numeric" value={f.expenseAccount} onChange={set('expenseAccount')} /><span className="text-xs text-muted-foreground">6424 khấu hao, 6423 đồ dùng, 6427 dịch vụ mua ngoài, 627, 641</span></label>
        </div>
        {monthly > 0n && <p className="text-sm">Mỗi tháng <b className="tabular-nums">{money(monthly)}</b> đ, tháng cuối nhận phần lẻ.</p>}
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={submit}>Ghi tăng tài sản</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Sửa thông tin không ảnh hưởng số liệu đã ghi */
export function EditAssetDialog({ asset }: { asset: AssetRow }) {
  const [open, setOpen] = useState(false);
  const init = { name: asset.name, usaliDept: asset.usaliDept ?? '', location: asset.location ?? '', expenseAccount: asset.expenseAccount, note: asset.note ?? '', category: asset.category ?? '', serialNo: asset.serialNo ?? '', warrantyExpiresAt: asset.warrantyExpiresAt ?? '' };
  const [f, setF] = useState(init);
  const { go, pending, note } = useAct();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.small}>Sửa</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Sửa {asset.code}</DialogTitle><DialogDescription>Nguyên giá và thời gian khấu hao không sửa được sau khi ghi tăng. Bộ phận và TK chi phí mới áp dụng từ lần chạy khấu hao sau.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2">Tên<input className={ui.input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="space-y-1">Bộ phận<select className={ui.input} value={f.usaliDept} onChange={(e) => setF({ ...f, usaliDept: e.target.value })}><option value="">Không gắn</option>{DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="space-y-1">TK chi phí<input className={ui.input} inputMode="numeric" value={f.expenseAccount} onChange={(e) => setF({ ...f, expenseAccount: digits(e.target.value) })} /></label>
          <label className="space-y-1">Vị trí<input className={ui.input} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></label>
          <label className="space-y-1">Ghi chú<input className={ui.input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          <label className="space-y-1">Nhóm<select className={ui.input} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">Chưa phân nhóm</option>{Object.entries(CATEGORY_VI).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="space-y-1">Số serial<input className={ui.input} value={f.serialNo} onChange={(e) => setF({ ...f, serialNo: e.target.value })} /></label>
          <label className="space-y-1">Hết bảo hành<DateInput className={ui.input} value={f.warrantyExpiresAt} onChange={(e) => setF({ ...f, warrantyExpiresAt: e.target.value })} /></label>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[f.name.trim().length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={() => go(() => updateAsset(asset.id, { ...f, name: f.name.trim(), ...(f.usaliDept ? {} : { usaliDept: undefined }), category: f.category || undefined, serialNo: f.serialNo.trim() || undefined, warrantyExpiresAt: f.warrantyExpiresAt || null }), () => setOpen(false))}>Lưu</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Thanh lý / ghi giảm tài sản */
export function DisposeDialog({ asset, today }: { asset: AssetRow; today: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ date: today, reason: '', proceeds: '', proceedsMethod: 'CASH' });
  const { go, pending, note } = useAct();
  const fixed = asset.kind === 'FIXED_TANGIBLE' || asset.kind === 'FIXED_INTANGIBLE';
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.small}>Thanh lý</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Thanh lý {asset.code}?</DialogTitle>
          <DialogDescription>
            Giá trị còn lại {money(asset.bookValue)} đ ghi vào chi phí khác (811){fixed ? `, xoá nguyên giá ${asset.assetAccount} và hao mòn ${asset.accumAccount}` : ', ghi giảm 242'}. Tiền thu ghi Có 711. Sau khi thanh lý không khấu hao nữa.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Ngày thanh lý<DateInput className={ui.input} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="space-y-1">Tiền thu (đ)<input className={ui.input} inputMode="numeric" value={f.proceeds} onChange={(e) => setF({ ...f, proceeds: digits(e.target.value) })} placeholder="0" /></label>
          {f.proceeds && <label className="space-y-1">Thu bằng<select className={ui.input} value={f.proceedsMethod} onChange={(e) => setF({ ...f, proceedsMethod: e.target.value })}><option value="CASH">Tiền mặt (1111)</option><option value="BANK">Chuyển khoản (1121)</option></select></label>}
          <label className="space-y-1 sm:col-span-2">Lý do<input className={ui.input} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Hỏng không sửa được" /></label>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.danger} disabled={pending} missing={[!f.date && 'ngày', f.reason.trim().length < 3 && 'lý do (ít nhất 3 ký tự)']} onClick={() => go(() => disposeAsset(asset.id, { date: f.date, reason: f.reason.trim(), ...(f.proceeds ? { proceeds: f.proceeds, proceedsMethod: f.proceedsMethod } : {}) }), () => setOpen(false))}>Thanh lý tài sản</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const CATEGORY_VI: Record<string, string> = { FFE: 'Nội thất, trang thiết bị (FF&E)', OSE: 'Dụng cụ vận hành (OS&E)', IT: 'Công nghệ thông tin', VEHICLE: 'Phương tiện', BUILDING: 'Nhà cửa, công trình', OTHER: 'Khác' };

/** Phase 53: điều chuyển tài sản sang cơ sở khác (chuyển nguyên giá và hao mòn, khấu hao tháng sau tính cho cơ sở nhận) */
export function TransferDialog({ asset, props, today }: { asset: AssetRow; props: { id: string; name: string }[]; today: string }) {
  const [open, setOpen] = useState(false);
  const others = props.filter((p) => p.id !== asset.propertyId);
  const [f, setF] = useState({ toPropertyId: others[0]?.id ?? '', date: today, reason: '' });
  const { go, pending, note } = useAct();
  if (!others.length) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.small}>Điều chuyển</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Điều chuyển {asset.code}</DialogTitle>
          <DialogDescription>Nguyên giá {money(asset.cost)} đ và hao mòn {money(asset.accumulated)} đ chuyển sang cơ sở nhận bằng một bút toán nội bộ. Không điều chuyển được nếu đã chạy khấu hao từ tháng điều chuyển trở đi.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Cơ sở nhận<select className={ui.input} value={f.toPropertyId} onChange={(e) => setF({ ...f, toPropertyId: e.target.value })}>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="space-y-1">Ngày điều chuyển<DateInput className={ui.input} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="space-y-1 sm:col-span-2">Lý do<input className={ui.input} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Chuyển máy giặt sang Le Garden" /></label>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending || !f.toPropertyId} missing={[!f.date && 'ngày', f.reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => go(() => transferAsset(asset.id, { ...f, reason: f.reason.trim() }), () => setOpen(false))}>Điều chuyển</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Chạy khấu hao / phân bổ cho kỳ đang xem */
export function RunDepreciationButton({ period, propertyId, total }: { period: string; propertyId?: string; total: string }) {
  const { go, pending, note, setMsg } = useAct();
  return (
    <div className="space-y-2">
      <GuardButton className={ui.primary} disabled={pending} missing={[total === '0' && 'tổng tiền hợp lệ']} onClick={() => go(() => runDepreciation(period, propertyId), (d) => setMsg(d.runs.filter((r) => r.voucherNo).map((r) => `${propertyShort(r.propertyId)}: ${r.voucherNo} (${r.assets} tài sản, ${money(r.total)} đ)`).join('; ') || 'Không có gì để ghi'))}>
        Ghi khấu hao tháng {period.slice(5)}/{period.slice(0, 4)}
      </GuardButton>
      {note}
    </div>
  );
}

export function ReverseRunButton({ id, voucherNo, today }: { id: string; voucherNo: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ date: today, reason: '' });
  const { go, pending, note } = useAct();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.small}>Huỷ</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Huỷ lần ghi {voucherNo}?</DialogTitle><DialogDescription>Lập chứng từ đảo vào ngày chọn và xoá dòng khấu hao của kỳ đó để chạy lại. Chỉ huỷ được kỳ mới nhất của từng tài sản.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm">
          <label className="space-y-1">Ngày đảo<DateInput className={ui.input} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="space-y-1">Lý do<input className={ui.input} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.danger} disabled={pending} missing={[f.reason.trim().length < 3 && 'lý do (ít nhất 3 ký tự)']} onClick={() => go(() => reverseRun(id, f.date, f.reason.trim()), () => setOpen(false))}>Huỷ lần ghi</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type TLine = JournalTemplateLine;
/** Thêm / sửa bút toán mẫu */
export function TemplateDialog({ props, tpl }: { props: Property[]; tpl?: JournalTemplateRow }) {
  const [open, setOpen] = useState(false);
  const init = { code: tpl?.code ?? '', name: tpl?.name ?? '', voucherType: tpl?.voucherType ?? 'TH', propertyId: tpl?.propertyId ?? '', description: tpl?.description ?? '', isActive: tpl?.isActive ?? true };
  const [f, setF] = useState(init);
  const [rows, setRows] = useState<TLine[]>(tpl?.lines ?? [{ account: '', side: 'D', amount: '' }, { account: '', side: 'C', amount: '' }]);
  const { go, pending, note } = useAct();
  const setRow = (i: number, p: Partial<TLine>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const dr = rows.filter((r) => r.side === 'D').reduce((s, r) => s + BigInt(r.amount || '0'), 0n);
  const cr = rows.filter((r) => r.side === 'C').reduce((s, r) => s + BigInt(r.amount || '0'), 0n);
  const lines = rows.map((r) => ({ account: r.account, side: r.side, amount: r.amount || '0', ...(r.usaliDept ? { usaliDept: r.usaliDept } : {}), ...(r.propertyId ? { propertyId: r.propertyId } : {}) }));
  const ok = f.code && f.name.trim().length >= 2 && f.description.trim().length >= 2 && rows.length >= 2 && rows.every((r) => r.account.length >= 3);
  const save = () =>
    tpl
      ? go(() => updateTemplate(tpl.id, { name: f.name.trim(), description: f.description.trim(), isActive: f.isActive, lines }), () => setOpen(false))
      : go(() => createTemplate({ code: f.code, name: f.name.trim(), voucherType: f.voucherType, description: f.description.trim(), lines, ...(f.propertyId ? { propertyId: f.propertyId } : {}) }), () => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={tpl ? ui.small : ui.primary}>{tpl ? 'Sửa' : 'Thêm bút toán mẫu'}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>{tpl ? `Sửa mẫu ${tpl.code}` : 'Thêm bút toán mẫu'}</DialogTitle><DialogDescription>Số tiền 0 nghĩa là nhập khi ghi (ví dụ tiền điện mỗi tháng khác nhau). Mỗi mẫu chỉ ghi một lần mỗi tháng.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Mã mẫu<input className={ui.input} disabled={!!tpl} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_.-]/g, '') })} placeholder="THUE-VP" /></label>
          <label className="space-y-1">Loại chứng từ<select className={ui.input} disabled={!!tpl} value={f.voucherType} onChange={(e) => setF({ ...f, voucherType: e.target.value })}><option value="TH">TH tổng hợp</option><option value="PC">PC phiếu chi</option><option value="BN">BN báo nợ</option><option value="PT">PT phiếu thu</option><option value="BC">BC báo có</option></select></label>
          <label className="space-y-1">Tên<input className={ui.input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Thuê văn phòng" /></label>
          <label className="space-y-1">Cơ sở<select className={ui.input} disabled={!!tpl} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}><option value="">Cấp công ty</option>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="space-y-1 sm:col-span-2">Diễn giải<input className={ui.input} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Tiền thuê văn phòng công ty" /></label>
          {tpl && <label className="flex items-center gap-2"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Đang dùng</label>}
        </div>
        <div className="space-y-2 text-sm">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[5rem_1fr_auto] gap-2 sm:grid-cols-[5rem_7rem_1fr_9rem_auto]">
              <select className={ui.input} value={r.side} onChange={(e) => setRow(i, { side: e.target.value as 'D' | 'C' })} aria-label="Nợ hay Có"><option value="D">Nợ</option><option value="C">Có</option></select>
              <input className={ui.input} inputMode="numeric" placeholder="TK" value={r.account} onChange={(e) => setRow(i, { account: digits(e.target.value) })} aria-label="Tài khoản" />
              <input className={cn(ui.input, 'col-span-2 sm:col-span-1')} inputMode="numeric" placeholder="Số tiền (0 = nhập khi ghi)" value={r.amount} onChange={(e) => setRow(i, { amount: digits(e.target.value) })} aria-label="Số tiền" />
              <select className={ui.input} value={r.usaliDept ?? ''} onChange={(e) => setRow(i, { usaliDept: e.target.value || undefined })} aria-label="Bộ phận"><option value="">Bộ phận</option>{DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <button type="button" className={ui.small} aria-label="Bỏ dòng" disabled={rows.length <= 2} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
            </div>
          ))}
          <button type="button" className={ui.small} onClick={() => setRows([...rows, { account: '', side: 'D', amount: '' }])}><Plus className="size-4" /> Thêm dòng</button>
          <p className={cn('tabular-nums', dr !== cr && dr > 0n && cr > 0n && 'text-destructive')}>Nợ {money(dr)} · Có {money(cr)}</p>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={save}>{tpl ? 'Lưu mẫu' : 'Thêm mẫu'}</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Ghi bút toán từ mẫu, cho sửa số tiền từng dòng */
export function PostTemplateDialog({ tpl, today }: { tpl: JournalTemplateRow; today: string }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [amounts, setAmounts] = useState(tpl.lines.map((l) => (l.amount === '0' ? '' : l.amount)));
  const { go, pending, note } = useAct();
  const dr = tpl.lines.reduce((s, l, i) => (l.side === 'D' ? s + BigInt(amounts[i] || '0') : s), 0n);
  const cr = tpl.lines.reduce((s, l, i) => (l.side === 'C' ? s + BigInt(amounts[i] || '0') : s), 0n);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.small} disabled={!tpl.isActive}>Ghi sổ</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Ghi {tpl.name}</DialogTitle><DialogDescription>{tpl.description}. Ghi sai thì đảo chứng từ ở màn Kế toán rồi ghi lại.</DialogDescription></DialogHeader>
        <div className="space-y-2 text-sm">
          <label className="block space-y-1">Ngày ghi sổ<DateInput className={ui.input} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          {tpl.lines.map((l, i) => (
            <label key={i} className="grid grid-cols-[6rem_1fr] items-center gap-2">
              <span>{l.side === 'D' ? 'Nợ' : 'Có'} {l.account}</span>
              <input className={ui.input} inputMode="numeric" value={amounts[i]} onChange={(e) => setAmounts(amounts.map((a, j) => (j === i ? digits(e.target.value) : a)))} />
            </label>
          ))}
          <p className={cn('tabular-nums', dr !== cr && 'text-destructive')}>Nợ {money(dr)} · Có {money(cr)}</p>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} blocked={(dr === 0n && 'Chưa nhập số tiền.') || (dr !== cr && 'Tổng Nợ và tổng Có chưa bằng nhau.')} onClick={() => go(() => postTemplate(tpl.id, { date, amounts: amounts.map((a) => a || '0') }), () => setOpen(false))}>Ghi sổ</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Thêm / sửa quy tắc phân bổ chi phí chung */
export function RuleDialog({ props, rule }: { props: Property[]; rule?: AllocationRuleRow }) {
  const [open, setOpen] = useState(false);
  const init = { code: rule?.code ?? '', name: rule?.name ?? '', account: rule?.account ?? '6427', basis: (rule?.basis ?? 'ROOMS') as AllocationBasis, isActive: rule?.isActive ?? true };
  const [f, setF] = useState(init);
  const [targets, setTargets] = useState<string[]>(rule?.targets ?? props.map((p) => p.id));
  const [pct, setPct] = useState<Record<string, string>>(Object.fromEntries((rule?.shares ?? []).map((s) => [s.propertyId, String(s.percent)])));
  const { go, pending, note } = useAct();
  const sum = targets.reduce((s, t) => s + Number(pct[t] || 0), 0);
  const shares = f.basis === 'FIXED' ? targets.map((t) => ({ propertyId: t, percent: Number(pct[t] || 0) })) : undefined;
  const ok = f.code && f.name.trim().length >= 2 && f.account.length >= 3 && targets.length > 0 && (f.basis !== 'FIXED' || Math.abs(sum - 100) < 0.001);
  const save = () =>
    rule
      ? go(() => updateRule(rule.id, { name: f.name.trim(), basis: f.basis, targets, isActive: f.isActive, ...(shares ? { shares } : { shares: null }) }), () => setOpen(false))
      : go(() => createRule({ code: f.code, name: f.name.trim(), account: f.account, basis: f.basis, targets, ...(shares ? { shares } : {}) }), () => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={rule ? ui.small : ui.primary}>{rule ? 'Sửa' : 'Thêm quy tắc phân bổ'}</DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>{rule ? `Sửa ${rule.code}` : 'Thêm quy tắc phân bổ'}</DialogTitle><DialogDescription>Lấy số dư Nợ trong tháng của tài khoản ở cấp công ty (chưa gắn cơ sở), chia về các cơ sở. Phần lẻ cho cơ sở có tỷ trọng lớn nhất.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Mã<input className={ui.input} disabled={!!rule} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_.-]/g, '') })} placeholder="PB-VP" /></label>
          <label className="space-y-1">Tài khoản chi phí<input className={ui.input} disabled={!!rule} inputMode="numeric" value={f.account} onChange={(e) => setF({ ...f, account: digits(e.target.value) })} /></label>
          <label className="space-y-1 sm:col-span-2">Tên<input className={ui.input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Chi phí văn phòng công ty" /></label>
          <label className="space-y-1 sm:col-span-2">Tiêu thức<select className={ui.input} value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value as AllocationBasis })}>{Object.entries(BASIS_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        <fieldset className="space-y-2 text-sm">
          <legend className="mb-1">Cơ sở nhận phân bổ</legend>
          {props.map((p) => (
            <div key={p.id} className="flex items-center gap-2">
              <label className="flex flex-1 items-center gap-2"><input type="checkbox" checked={targets.includes(p.id)} onChange={(e) => setTargets(e.target.checked ? [...targets, p.id] : targets.filter((t) => t !== p.id))} />{p.name}</label>
              {f.basis === 'FIXED' && targets.includes(p.id) && <input className={cn(ui.input, 'w-24')} inputMode="decimal" aria-label={`Tỷ lệ ${p.name}`} value={pct[p.id] ?? ''} onChange={(e) => setPct({ ...pct, [p.id]: e.target.value.replace(/[^\d.]/g, '') })} placeholder="%" />}
            </div>
          ))}
          {f.basis === 'FIXED' && <p className={cn('tabular-nums', Math.abs(sum - 100) >= 0.001 && 'text-destructive')}>Tổng {sum}%</p>}
          {rule && <label className="flex items-center gap-2"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Đang dùng</label>}
        </fieldset>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={save}>{rule ? 'Lưu quy tắc' : 'Thêm quy tắc'}</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RunRuleButton({ id, period, disabled }: { id: string; period: string; disabled?: boolean }) {
  const { go, pending, note, setMsg } = useAct();
  return (
    <div className="space-y-1">
      <button className={ui.small} disabled={pending || disabled} onClick={() => go(() => runRule(id, period), (d) => setMsg(`Đã ghi ${d.voucherNo}`))}>Ghi phân bổ</button>
      {note}
    </div>
  );
}
