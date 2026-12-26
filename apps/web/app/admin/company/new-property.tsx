'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { DateInput } from '@/components/pms/date-input';
import { useEffect, useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { BLUEPRINT_GROUP_INFO, BLUEPRINT_GROUPS, BLUEPRINT_ITEM_LABEL, blueprintApplies, hasRooms, PROPERTY_ID_RE, PROPERTY_KINDS, PROPERTY_STATUS, PROPERTY_TRANSITIONS, suggestedVatBp, type PropertyStatusCode } from '@lc/shared';
import type { PropertySettings } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useConfirm } from '@/components/pms/confirm';
import { ResultTable, useLongTask } from '@/components/pms/long-task';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { applyBlueprint, createProperty, propertyBlueprint, setPropertyStatus, type BlueprintPreview } from '../actions';
import { useAct } from '../admin-client';

type RT = { code: string; name: string; maxAdults: string; baseRate: string; rooms: string };
/** Phase 177: 7 nhóm thiết lập chép từ cơ sở mẫu (danh mục, quy tắc; không chép sổ sách) */
const COPY: { key: string; label: string; hint: string; when: (kind: string) => boolean }[] = BLUEPRINT_GROUPS.map((g) => ({ key: g, ...BLUEPRINT_GROUP_INFO[g], when: (kind: string) => blueprintApplies(g, kind) }));
const itemLabel = (k: string) => BLUEPRINT_ITEM_LABEL[k] ?? k;

/** Số mục từng nhóm ở cơ sở mẫu (xem trước trước khi chép) */
function useBlueprint(from: string) {
  const [bp, setBp] = useState<BlueprintPreview | null>(null);
  useEffect(() => {
    let live = true;
    setBp(null);
    if (from) void propertyBlueprint(from).then((r) => { if (live && r.data) setBp(r.data); });
    return () => { live = false; };
  }, [from]);
  return bp;
}

/** Ô chọn nhóm kèm số mục ở cơ sở mẫu */
function GroupPicker({ kind, copy, setCopy, bp }: { kind: string; copy: Set<string>; setCopy: (f: (s: Set<string>) => Set<string>) => void; bp: BlueprintPreview | null }) {
  return (
    <div className="space-y-2">
      <div className="grid gap-1.5 sm:grid-cols-2">
        {COPY.filter((c) => c.when(kind)).map((c) => {
          const g = bp?.groups.find((x) => x.group === c.key);
          return (
            <label key={c.key} className="flex min-h-10 items-start gap-2 rounded-md border p-2">
              <input type="checkbox" className="mt-0.5 size-4" checked={copy.has(c.key)} onChange={(e) => setCopy((s) => { const n = new Set(s); if (e.target.checked) n.add(c.key); else n.delete(c.key); return n; })} />
              <span>
                <span className="font-medium">{c.label}</span>
                {g && <span className="ml-1 text-xs tabular-nums text-muted-foreground">({g.total} mục)</span>}
                <span className="block text-xs text-muted-foreground">{c.hint}</span>
              </span>
            </label>
          );
        })}
      </div>
      {bp && <p className="text-xs text-muted-foreground">Không bao giờ chép: {bp.isolated.join('; ')}. Dùng chung cả chuỗi, không cần chép: {bp.chainShared.qaTemplates} bộ tiêu chuẩn kiểm định, {bp.chainShared.chainTaxRules} quy tắc thuế chung, danh mục hàng kho.</p>}
    </div>
  );
}

const VATS = [0, 500, 800, 1000];
const blankRt = (): RT => ({ code: '', name: '', maxAdults: '2', baseRate: '', rooms: '' });
/** Đếm số phòng từ "101-110, 201" để xem trước */
const countRooms = (s: string) =>
  s.split(/[,;\s]+/).filter(Boolean).reduce((a, p) => {
    const m = p.match(/^[A-Za-z]*(\d+)-[A-Za-z]*(\d+)$/);
    return a + (m ? Math.max(0, +m[2] - +m[1] + 1) : 1);
  }, 0);

/**
 * Thêm cơ sở mới cho chuỗi (thuê thêm khách sạn, nhà hàng, spa): cùng một công ty.
 * Cơ sở mới ở trạng thái Đang thiết lập: quản lý chuẩn bị dữ liệu, nhân viên chưa thấy; kích hoạt khi sẵn sàng.
 */
export function NewPropertyDialog({ templates }: { templates: PropertySettings[] }) {
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ id: 'LE_', name: '', shortName: '', kind: 'HOTEL', address: '', sc: '5', vat: String(suggestedVatBp(new Date(Date.now() + 7 * 3600_000).toISOString())), businessDate: '', copyFrom: '', suffix: '' });
  const [copy, setCopy] = useState<Set<string>>(new Set(['SALES', 'FNB', 'HR', 'FINANCE', 'QA', 'OPS']));
  const bp = useBlueprint(f.copyFrom);
  const [rts, setRts] = useState<RT[]>([blankRt()]);
  const { pending, note, setErr } = useAct();
  const task = useLongTask();
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const rooms = hasRooms(f.kind);
  const usedRts = rooms ? rts.filter((t) => t.code || t.name || t.rooms) : [];
  const total = usedRts.reduce((a, t) => a + countRooms(t.rooms), 0);
  const scBp = Math.round(Number(f.sc) * 100);
  const valid =
    PROPERTY_ID_RE.test(f.id) &&
    f.name.trim().length >= 3 &&
    Number.isFinite(scBp) && scBp >= 0 && scBp <= 1000 &&
    (!f.suffix || /^[A-Z]{2}$/.test(f.suffix)) &&
    usedRts.every((t) => /^[A-Z0-9_]{2,12}$/.test(t.code) && t.name.trim().length >= 2 && /^\d+$/.test(t.baseRate) && +t.maxAdults >= 1);
  const tpl = templates.filter((t) => t.status !== 'CLOSED');

  const save = async () => {
    const kindVi = PROPERTY_KINDS[f.kind as keyof typeof PROPERTY_KINDS];
    const ok = await ask({
      action: 'sys.property_create',
      subject: `${f.id} · ${f.name.trim()} (${kindVi})`,
      details: [
        rooms ? `${usedRts.length} hạng phòng, ${total} phòng` : 'Không có phòng lưu trú',
        f.copyFrom ? `Sao chép từ ${f.copyFrom}: ${[...copy].filter((k) => COPY.find((c) => c.key === k)?.when(f.kind)).map((k) => COPY.find((c) => c.key === k)!.label).join(', ') || 'không nhóm nào'}` : 'Không sao chép, dùng danh mục mặc định',
        'Cơ sở ở trạng thái Đang thiết lập, nhân viên chưa thấy cho tới khi kích hoạt.',
      ],
    });
    if (!ok) return;
    const r = await task.run({
      steps: [
        { label: 'Tạo cơ sở ở trạng thái Đang thiết lập', ms: 600 },
        ...(f.copyFrom ? [{ label: `Sao chép thiết lập từ ${f.copyFrom}`, ms: 1500 }] : [{ label: 'Tạo danh mục mặc định', ms: 800 }]),
        ...(rooms && total ? [{ label: `Tạo ${usedRts.length} hạng phòng, ${total} phòng`, ms: 1000 }] : []),
        { label: 'Tạo kho chính, ký hiệu hoá đơn' },
      ],
      run: () =>
        createProperty({
          id: f.id,
          name: f.name.trim(),
          shortName: f.shortName.trim() || undefined,
          kind: f.kind,
          address: f.address.trim() || undefined,
          serviceChargeBp: scBp,
          defaultVatBp: Number(f.vat),
          businessDate: f.businessDate || undefined,
          copyFrom: f.copyFrom || undefined,
          copy: f.copyFrom ? [...copy] : undefined,
          einvoiceSuffix: f.suffix || undefined,
          roomTypes: usedRts.map((t) => ({ code: t.code, name: t.name.trim(), maxAdults: +t.maxAdults, baseRate: t.baseRate, rooms: t.rooms.trim() || undefined })),
        }),
      result: (d) => (
        <div className="space-y-2">
          <ResultTable rows={[['Mã cơ sở', d.id], ['Số phòng', String(d.rooms)], ...Object.entries(d.copied ?? {}).filter(([, n]) => n).map(([k, n]) => [`Đã chép: ${itemLabel(k)}`, String(n)] as [string, string])]} />
          <p className="text-sm">Tiếp theo: gán chức danh cho nhân viên tại cơ sở mới, kiểm tra giá rồi bấm Kích hoạt.</p>
        </div>
      ),
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (task.state === 'running') return; setOpen(o); setErr(''); if (!o) task.reset(); }}>
      <DialogTrigger className={cn(ui.primary, 'inline-flex items-center gap-1.5')}>
        <Plus className="size-4" aria-hidden />
        Thêm cơ sở
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Thêm cơ sở mới</DialogTitle>
          <DialogDescription>Khách sạn, nhà hàng hay spa thuê thêm, hạch toán chung công ty. Cơ sở mới chưa hiện với nhân viên cho tới khi kích hoạt.</DialogDescription>
        </DialogHeader>
        {task.state !== 'idle' ? (
          <div className="space-y-3">
            {task.view}
            {task.state !== 'running' && (
              <button className={ui.ghost} onClick={() => { if (task.state === 'error') task.reset(); else setOpen(false); }}>{task.state === 'error' ? 'Sửa lại thông tin' : 'Đóng'}</button>
            )}
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 font-medium">Thông tin chung</legend>
              <label className="space-y-1">Mã cơ sở<input name="id" className={cn(ui.input, 'font-mono')} value={f.id} onChange={(e) => set('id', e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))} maxLength={30} placeholder="LE_SUNRISE" /></label>
              <label className="space-y-1">Loại
                <select className={ui.input} value={f.kind} onChange={(e) => set('kind', e.target.value)}>
                  {Object.entries(PROPERTY_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="space-y-1">Tên đầy đủ<input name="name" className={ui.input} value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={120} placeholder="Le Sunrise Hotel Phú Quốc" /></label>
              <label className="space-y-1">Tên ngắn<input name="shortName" className={ui.input} value={f.shortName} onChange={(e) => set('shortName', e.target.value)} maxLength={30} placeholder="Sunrise" /></label>
              <label className="space-y-1 sm:col-span-2">Địa chỉ<input name="address" className={ui.input} value={f.address} onChange={(e) => set('address', e.target.value)} maxLength={250} /></label>
              <label className="space-y-1">Phí phục vụ (%)<input name="serviceChargeBp" type="number" min={0} max={10} step={0.5} className={ui.input} value={f.sc} onChange={(e) => set('sc', e.target.value)} /></label>
              <label className="space-y-1">Thuế GTGT mặc định
                <select className={ui.input} value={f.vat} onChange={(e) => set('vat', e.target.value)}>{VATS.map((v) => <option key={v} value={v}>{v / 100}%</option>)}</select>
              </label>
              <label className="space-y-1">Ngày kinh doanh đầu tiên<DateInput name="businessDate" className={ui.input} value={f.businessDate} onChange={(e) => set('businessDate', e.target.value)} /></label>
              <label className="space-y-1">Ký hiệu hoá đơn (2 chữ cuối)<input name="einvoiceSuffix" className={cn(ui.input, 'font-mono')} value={f.suffix} onChange={(e) => set('suffix', e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2))} placeholder="SR" /></label>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="mb-1 font-medium">Sao chép thiết lập từ cơ sở có sẵn</legend>
              <select aria-label="Sao chép thiết lập từ cơ sở" className={ui.input} value={f.copyFrom} onChange={(e) => set('copyFrom', e.target.value)}>
                <option value="">Không sao chép (dùng danh mục mặc định)</option>
                {tpl.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              {f.copyFrom && <GroupPicker kind={f.kind} copy={copy} setCopy={setCopy} bp={bp} />}
            </fieldset>

            {rooms && (
              <fieldset className="space-y-2">
                <legend className="mb-1 font-medium">Hạng phòng và phòng</legend>
                <p className="text-xs text-muted-foreground">Số phòng viết khoảng được: 101-120, 201-205, V1. Giá đã gồm phí phục vụ và VAT. Có thể bỏ trống và thêm sau ở Cấu hình phòng.</p>
                {rts.map((t, i) => (
                  <div key={i} className="grid grid-cols-[5rem_1fr_4rem_7rem_auto] items-end gap-2 sm:grid-cols-[6rem_1fr_4.5rem_8rem_1fr_auto]">
                    <label className="space-y-1 text-xs">Mã<input className={cn(ui.input, 'font-mono')} value={t.code} onChange={(e) => setRts((r) => r.map((x, j) => (j === i ? { ...x, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') } : x)))} placeholder="DLX" /></label>
                    <label className="space-y-1 text-xs">Tên hạng<input className={ui.input} value={t.name} onChange={(e) => setRts((r) => r.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Deluxe" /></label>
                    <label className="space-y-1 text-xs">Người<input type="number" min={1} max={20} className={ui.input} value={t.maxAdults} onChange={(e) => setRts((r) => r.map((x, j) => (j === i ? { ...x, maxAdults: e.target.value } : x)))} /></label>
                    <label className="space-y-1 text-xs">Giá/đêm<input inputMode="numeric" className={ui.input} value={groupDigits(t.baseRate)} onChange={(e) => setRts((r) => r.map((x, j) => (j === i ? { ...x, baseRate: e.target.value.replace(/\D/g, '') } : x)))} placeholder="1500000" /></label>
                    <label className="col-span-4 space-y-1 text-xs sm:col-span-1">Số phòng ({countRooms(t.rooms)})<input className={ui.input} value={t.rooms} onChange={(e) => setRts((r) => r.map((x, j) => (j === i ? { ...x, rooms: e.target.value } : x)))} placeholder="101-110, 201-205" /></label>
                    <button type="button" aria-label="Bỏ hạng phòng" className={cn(ui.small, 'h-input')} onClick={() => setRts((r) => r.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                  </div>
                ))}
                <button type="button" className={ui.small} onClick={() => setRts((r) => [...r, blankRt()])}>+ Thêm hạng phòng</button>
                {total > 0 && <p className="text-xs">Tổng {total} phòng.</p>}
              </fieldset>
            )}
            {note}
            <GuardButton className={ui.primary} disabled={pending} missing={[!valid]} onClick={save}>Thêm cơ sở</GuardButton>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Phase 177: áp mẫu thiết lập cho cơ sở đang thiết lập (tạo trước mà chưa chép, hoặc cần thêm nhóm).
 * Chỉ thêm mục còn thiếu, không ghi đè; cơ sở đã có sổ sách (đặt phòng, folio, chứng từ) thì máy chủ từ chối.
 */
export function ApplyBlueprintDialog({ p, templates }: { p: PropertySettings; templates: PropertySettings[] }) {
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [copy, setCopy] = useState<Set<string>>(new Set(['FINANCE', 'QA', 'OPS']));
  const { pending, note, setErr } = useAct();
  const task = useLongTask();
  const bp = useBlueprint(from);
  const groups = [...copy].filter((g) => blueprintApplies(g as (typeof BLUEPRINT_GROUPS)[number], p.kind));
  const save = async () => {
    const ok = await ask({
      action: 'sys.property_blueprint',
      subject: `${from} → ${p.name}`,
      details: [`Nhóm: ${groups.map((g) => BLUEPRINT_GROUP_INFO[g as (typeof BLUEPRINT_GROUPS)[number]].label).join(', ')}`, 'Chỉ thêm mục còn thiếu, mục đã có giữ nguyên.', 'Không chép sổ sách vận hành.'],
    });
    if (!ok) return;
    await task.run({
      steps: [{ label: 'Kiểm cơ sở còn trống sổ sách', ms: 400 }, { label: `Chép ${groups.length} nhóm từ ${from}`, ms: 1500 }],
      run: () => applyBlueprint(p.id, from, groups),
      result: (d) => (
        <ResultTable rows={[
          ...Object.entries(d.copied ?? {}).filter(([, n]) => n).map(([k, n]) => [`Đã chép: ${itemLabel(k)}`, String(n)] as [string, string]),
          ...Object.entries(d.skipped ?? {}).filter(([, n]) => n).map(([k, n]) => [`Đã có, bỏ qua: ${itemLabel(k)}`, String(n)] as [string, string]),
        ]} />
      ),
    });
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (task.state === 'running') return; setOpen(o); setErr(''); if (!o) task.reset(); }}>
      <DialogTrigger className={cn(ui.small, 'inline-flex items-center gap-1')}>
        <Copy className="size-3.5" aria-hidden />
        Áp mẫu
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Áp mẫu thiết lập cho {p.name}</DialogTitle>
          <DialogDescription>Chép danh mục, quy tắc từ một cơ sở đang chạy. Cơ sở phải đang thiết lập và chưa có đặt phòng, folio, chứng từ.</DialogDescription>
        </DialogHeader>
        {task.state !== 'idle' ? (
          <div className="space-y-3">
            {task.view}
            {task.state !== 'running' && <button className={ui.ghost} onClick={() => { if (task.state === 'error') task.reset(); else setOpen(false); }}>{task.state === 'error' ? 'Chọn lại' : 'Đóng'}</button>}
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="block">Cơ sở mẫu</span>
              <select className={ui.input} value={from} onChange={(e) => setFrom(e.target.value)}>
                <option value="">Chọn cơ sở mẫu</option>
                {templates.filter((t) => t.id !== p.id && t.status !== 'CLOSED').map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            {from && <GroupPicker kind={p.kind} copy={copy} setCopy={setCopy} bp={bp} />}
            {note}
            <GuardButton className={ui.primary} disabled={pending || !from} blocked={(!groups.length && 'Chưa chọn mục nào.')} onClick={save}>Áp mẫu</GuardButton>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const NEXT_VI: Record<string, string> = { ACTIVE: 'Kích hoạt', SUSPENDED: 'Tạm ngưng', CLOSED: 'Đóng cơ sở' };

/** Nút đổi trạng thái cơ sở: kích hoạt, tạm ngưng (lý do), đóng (gõ mã cơ sở để xác nhận) */
export function PropertyStatusActions({ p }: { p: PropertySettings }) {
  const ask = useConfirm();
  const { go, pending, note } = useAct();
  const next = PROPERTY_TRANSITIONS[p.status as PropertyStatusCode] ?? [];
  if (!next.length) return null;
  const change = async (to: 'ACTIVE' | 'SUSPENDED' | 'CLOSED') => {
    const close = to === 'CLOSED';
    const ok = await ask({
      action: close ? 'sys.property_close' : 'sys.property_status',
      subject: `${p.name}: ${PROPERTY_STATUS[p.status as PropertyStatusCode]} → ${PROPERTY_STATUS[to]}`,
      typeToConfirm: close ? p.id : undefined,
      details: close
        ? ['Cơ sở không còn trong ô chọn cơ sở, không nhận đặt phòng mới. Dữ liệu, báo cáo, công nợ vẫn giữ để đối chiếu.', 'Phải trả phòng hết khách đang ở và xử lý đặt phòng sắp tới trước.', 'Đóng rồi không mở lại được.']
        : to === 'ACTIVE'
        ? ['Nhân viên được gán ở cơ sở này bắt đầu thấy cơ sở và làm việc.']
        : ['Cơ sở vẫn hiện để xem và xử lý khách đang ở. Dùng khi sửa chữa hoặc mùa thấp điểm.'],
    });
    if (ok?.reason) go(() => setPropertyStatus(p.id, to, ok.reason!));
  };
  return (
    <span className="inline-flex flex-wrap justify-end gap-1">
      {next.map((to) => (
        <button key={to} className={cn(ui.small, to === 'CLOSED' && 'text-destructive')} disabled={pending} onClick={() => change(to as 'ACTIVE' | 'SUSPENDED' | 'CLOSED')}>{NEXT_VI[to]}</button>
      ))}
      {note}
    </span>
  );
}
