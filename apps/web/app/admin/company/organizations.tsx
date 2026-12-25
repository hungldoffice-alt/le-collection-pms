'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { assignOrganization, createOrganization, updateOrganization } from '../actions';
import { useAct } from '../admin-client';

export type Organization = { id: string; code: string; name: string; taxCode: string; address: string; kind: 'OWNED' | 'MANAGED' | 'FRANCHISE'; legalRep: string | null; phone: string | null; email: string | null; bankBin: string | null; bankAccountNo: string | null; bankAccountName: string | null; logoPath: string | null; einvoiceReady: boolean; isActive: boolean; properties: { id: string; name: string }[] };
export type OrgList = { company: { name: string; taxCode: string; properties: { id: string; name: string }[] }; organizations: Organization[] };
const KIND_VI = { OWNED: 'Pháp nhân riêng của chủ đầu tư', MANAGED: 'Chủ sở hữu khác, mình quản lý', FRANCHISE: 'Nhượng quyền' } as const;

/** Phase 56: thêm, sửa pháp nhân riêng (quản trị toàn chuỗi) */
export function OrganizationDialog({ org }: { org?: Organization }) {
  const [open, setOpen] = useState(false);
  const init = { code: org?.code ?? '', name: org?.name ?? '', taxCode: org?.taxCode ?? '', address: org?.address ?? '', kind: org?.kind ?? 'OWNED', legalRep: org?.legalRep ?? '', phone: org?.phone ?? '', email: org?.email ?? '', bankBin: org?.bankBin ?? '', bankAccountNo: org?.bankAccountNo ?? '', bankAccountName: org?.bankAccountName ?? '', logoPath: org?.logoPath ?? '', einvoiceReady: org?.einvoiceReady ?? false, isActive: org?.isActive ?? true };
  const [f, setF] = useState(init);
  const { go, pending, note, setErr } = useAct();
  const set = (k: keyof typeof init) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value });
  const body = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
  const save = () => go(() => (org ? updateOrganization(org.id, body) : createOrganization(body)), () => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); }}>
      <DialogTrigger className={ui.small}>{org ? 'Sửa' : 'Thêm pháp nhân'}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{org ? org.name : 'Pháp nhân riêng'}</DialogTitle>
          <DialogDescription>Chỉ dùng khi cơ sở thuộc công ty khác (MST khác). Cơ sở gắn pháp nhân này in tên, MST của pháp nhân trên bản in, file tải về; thu VietQR vào tài khoản của pháp nhân; chỉ xuất hoá đơn khi đã bật hoá đơn điện tử riêng.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Mã<input className={ui.input} value={f.code} disabled={!!org} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="LE_JARDIN_CO" /></label>
          <label className="space-y-1">Mã số thuế<input className={ui.input} value={f.taxCode} onChange={set('taxCode')} inputMode="numeric" /></label>
          <label className="space-y-1 sm:col-span-2">Tên đầy đủ<input className={ui.input} value={f.name} onChange={set('name')} /></label>
          <label className="space-y-1 sm:col-span-2">Địa chỉ<input className={ui.input} value={f.address} onChange={set('address')} /></label>
          <label className="space-y-1">Loại<select className={ui.input} value={f.kind} onChange={set('kind')}>{Object.entries(KIND_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="space-y-1">Người đại diện<input className={ui.input} value={f.legalRep} onChange={set('legalRep')} /></label>
          <label className="space-y-1">Mã BIN ngân hàng<input className={ui.input} value={f.bankBin} onChange={set('bankBin')} inputMode="numeric" placeholder="970422" /></label>
          <label className="space-y-1">Số tài khoản<input className={ui.input} value={f.bankAccountNo} onChange={set('bankAccountNo')} inputMode="numeric" /></label>
          <label className="space-y-1">Tên tài khoản<input className={ui.input} value={f.bankAccountName} onChange={set('bankAccountName')} /></label>
          <label className="space-y-1">Logo<input className={ui.input} value={f.logoPath} onChange={set('logoPath')} placeholder="/brand/ten-logo.svg" /></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.einvoiceReady} onChange={set('einvoiceReady')} />Đã có hoá đơn điện tử riêng</label>
          {org && <label className="flex items-center gap-2"><input type="checkbox" checked={f.isActive} onChange={set('isActive')} />Đang dùng</label>}
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending || !/^\d{10}(-\d{3})?$/.test(f.taxCode)} missing={[f.code.length < 2 && 'mã (ít nhất 2 ký tự)', f.name.trim().length < 3 && 'tên (ít nhất 3 ký tự)', f.address.trim().length < 5 && 'địa chỉ (ít nhất 5 ký tự)']} onClick={save}>Lưu</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Gắn cơ sở với pháp nhân (hoặc về công ty chính), có lý do, ghi nhật ký */
export function AssignOrganization({ propertyId, current, orgs }: { propertyId: string; current: string | null; orgs: Organization[] }) {
  const [to, setTo] = useState(current ?? '');
  const [reason, setReason] = useState('');
  const { go, pending, note } = useAct();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Chuyển sang pháp nhân" className={ui.input + ' w-56'} value={to} onChange={(e) => setTo(e.target.value)}>
        <option value="">Công ty chính</option>
        {orgs.filter((o) => o.isActive).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      {to !== (current ?? '') && <>
        <input className={ui.input + ' w-56'} placeholder="Lý do (hợp đồng, quyết định)" aria-label="Lý do (hợp đồng, quyết định)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <GuardButton className={ui.small} disabled={pending} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => go(() => assignOrganization(propertyId, to || null, reason.trim()), () => setReason(''))}>Đổi pháp nhân</GuardButton>
      </>}
      {note}
    </div>
  );
}
