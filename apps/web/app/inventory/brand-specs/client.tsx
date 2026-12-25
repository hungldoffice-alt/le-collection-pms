'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { BRAND_SPEC_CATEGORY_LABEL } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { createSpec, mapItemSpec, retireSpec, reviseSpec } from './actions';

function useRun() {
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, done: (d: unknown) => string, after?: () => void) =>
    start(async () => {
      setErr('');
      setOk('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setOk(done(r.data));
        after?.();
      }
    });
  const note = (err || ok) && <p role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || ok}</p>;
  return { busy, go, note };
}

/** Thuộc tính dạng "Tên: giá trị", mỗi dòng một thuộc tính */
const parseAttrs = (t: string) => t.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf(':'); return i > 0 ? { key: l.slice(0, i).trim(), value: l.slice(i + 1).trim() } : { key: l, value: '-' }; });
const attrsText = (a: { key: string; value: string }[]) => a.map((x) => `${x.key}: ${x.value}`).join('\n');

function SpecFields({ f, setF, withCode }: { f: { code: string; category: string; name: string; specText: string; attrs: string; suppliers: string }; setF: (v: typeof f) => void; withCode: boolean }) {
  return (
    <>
      {withCode && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block text-xs">Mã quy chuẩn<input className={cn(ui.input, 'block')} placeholder="LIN-SHEET-K-T300" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/\s+/g, '-') })} /></label>
          <label className="block text-xs">Nhóm<select className={cn(ui.input, 'block')} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(BRAND_SPEC_CATEGORY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
      )}
      <label className="block text-xs">Tên<input className={cn(ui.input, 'block')} placeholder="Ga giường King T300" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className="block text-xs">Mô tả quy chuẩn<textarea className={cn(ui.input, 'block min-h-16')} placeholder="Chất liệu, kích thước, màu, mã sơn, công suất, giống cây…" value={f.specText} onChange={(e) => setF({ ...f, specText: e.target.value })} /></label>
      <label className="block text-xs">Thuộc tính (mỗi dòng "Tên: giá trị")<textarea className={cn(ui.input, 'block min-h-16 font-mono text-xs')} placeholder={'Mật độ sợi: T300\nKích thước: 240x260 cm'} value={f.attrs} onChange={(e) => setF({ ...f, attrs: e.target.value })} /></label>
      <label className="block text-xs">Nhà cung cấp được duyệt (tuỳ chọn)<input className={cn(ui.input, 'block')} value={f.suppliers} onChange={(e) => setF({ ...f, suppliers: e.target.value })} /></label>
    </>
  );
}

export function CreateSpecForm() {
  const empty = { code: '', category: 'LINEN', name: '', specText: '', attrs: '', suppliers: '' };
  const [f, setF] = useState(empty);
  const { busy, go, note } = useRun();
  return (
    <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Thêm quy chuẩn</div>
      <SpecFields f={f} setF={setF} withCode />
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={busy} missing={[f.code.length < 3 && 'mã (ít nhất 3 ký tự)', f.name.trim().length < 3 && 'tên (ít nhất 3 ký tự)', f.specText.trim().length < 10 && 'nội dung quy chuẩn (ít nhất 10 ký tự)']} onClick={() => go(() => createSpec({ code: f.code, category: f.category, name: f.name.trim(), specText: f.specText.trim(), attributes: parseAttrs(f.attrs), approvedSuppliers: f.suppliers.trim() || undefined }), () => `Đã thêm ${f.code}`, () => setF(empty))}>Thêm quy chuẩn</GuardButton>
      <p className="text-2xs text-muted-foreground">Bản đã lưu không sửa được. Đổi nội dung thì tạo phiên bản mới, bản cũ tự ngừng và vẫn giữ để đối chiếu.</p>
      {note}
    </div>
  );
}

export function SpecActions({ spec }: { spec: { id: string; code: string; version: number; name: string; specText: string; attributes: { key: string; value: string }[]; approvedSuppliers: string | null; items: number } }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ code: spec.code, category: '', name: spec.name, specText: spec.specText, attrs: attrsText(spec.attributes), suppliers: spec.approvedSuppliers ?? '' });
  const [reason, setReason] = useState('');
  const ask = useConfirm();
  const { busy, go, note } = useRun();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button className={cn(ui.ghost, ui.small)} onClick={() => setOpen((o) => !o)}>{open ? 'Đóng' : 'Phiên bản mới'}</button>
        <button className="text-xs text-destructive underline disabled:opacity-50" disabled={busy} onClick={async () => {
          const r = await ask({ action: 'pc.spec_retire', subject: `${spec.code} v${spec.version}`, details: [spec.items ? `${spec.items} mặt hàng đang gắn mã này sẽ thành lệch quy chuẩn.` : 'Chưa có mặt hàng nào gắn mã này.'] });
          if (r?.reason) go(() => retireSpec(spec.id, r.reason!), (d) => `Đã ngừng; ${(d as { itemsNowOffSpec: number }).itemsNowOffSpec} mặt hàng thành lệch quy chuẩn`);
        }}>Ngừng áp dụng</button>
      </div>
      {open && (
        <div className="space-y-2 rounded-lg border p-3 text-sm">
          <SpecFields f={f} setF={setF} withCode={false} />
          <label className="block text-xs">Lý do đổi<input className={cn(ui.input, 'block')} placeholder="VD: nệm mới dày hơn, cần bo chun 40cm" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <GuardButton className={ui.primary} disabled={busy} missing={[reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)', f.specText.trim().length < 10 && 'nội dung quy chuẩn (ít nhất 10 ký tự)']} onClick={() => go(() => reviseSpec(spec.id, { name: f.name.trim(), specText: f.specText.trim(), attributes: parseAttrs(f.attrs), approvedSuppliers: f.suppliers.trim() || undefined, reason: reason.trim() }), () => `Đã lưu phiên bản ${spec.version + 1}`, () => setOpen(false))}>Lưu phiên bản {spec.version + 1}</GuardButton>
        </div>
      )}
      {note}
    </div>
  );
}

/** Gắn mặt hàng kho với mã quy chuẩn (đúng chuẩn) hoặc chỉ với nhóm (mua mặt hàng này cho dự án cải tạo là lệch chuẩn) */
export function MapItemForm({ items, specs }: { items: { id: string; code: string; name: string; brandSpecCode: string | null; specCategory: string | null }[]; specs: { code: string; name: string; category: string }[] }) {
  const [itemId, setItemId] = useState('');
  const [target, setTarget] = useState('');
  const { busy, go, note } = useRun();
  const cur = items.find((i) => i.id === itemId);
  const body = () => (target.startsWith('cat:') ? { specCategory: target.slice(4) } : target ? { brandSpecCode: target } : {});
  return (
    <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Gắn mặt hàng kho</div>
      <select className={ui.input} aria-label="Mặt hàng" value={itemId} onChange={(e) => setItemId(e.target.value)}>
        <option value="">Chọn mặt hàng…</option>
        {items.map((i) => <option key={i.id} value={i.id}>{i.code} {i.name}</option>)}
      </select>
      {cur && <p className="text-xs text-muted-foreground">Hiện tại: {cur.brandSpecCode ?? (cur.specCategory ? `nhóm ${BRAND_SPEC_CATEGORY_LABEL[cur.specCategory as keyof typeof BRAND_SPEC_CATEGORY_LABEL] ?? cur.specCategory}, chưa có mã` : 'không thuộc danh mục')}</p>}
      <select className={ui.input} aria-label="Quy chuẩn" value={target} onChange={(e) => setTarget(e.target.value)}>
        <option value="">Gỡ khỏi danh mục</option>
        <optgroup label="Đúng quy chuẩn">{specs.map((s) => <option key={s.code} value={s.code}>{s.code} {s.name}</option>)}</optgroup>
        <optgroup label="Thuộc nhóm nhưng không đạt chuẩn">{Object.entries(BRAND_SPEC_CATEGORY_LABEL).map(([k, l]) => <option key={k} value={`cat:${k}`}>{l}</option>)}</optgroup>
      </select>
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={busy} missing={[!itemId && 'mặt hàng']} onClick={() => go(() => mapItemSpec(itemId, body()), () => 'Đã gắn')}>Lưu</GuardButton>
      {note}
    </div>
  );
}
