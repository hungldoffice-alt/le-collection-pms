'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CA_PROVIDER_LABEL, CA_PROVIDERS, ECONTRACT_KIND_LABEL, ECONTRACT_KINDS } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { DateInput } from '@/components/pms/date-input';
import { MoneyInput } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { createEContract, runEContractScan, sendEContract, voidEContract } from './actions';
import type { Agent, ContractLite, EContractRow, Supplier } from './types';

/** Lập hợp đồng điện tử: giá đại lý (gắn hợp đồng giá đang chờ), tín dụng (hạn mức công nợ), nhà cung cấp */
export function CreateForm({ pid, agents, suppliers, contracts, preset }: { pid: string; agents: Agent[]; suppliers: Supplier[]; contracts: ContractLite[]; preset?: { agentId: string; salesContractId: string } }) {
  const [kind, setKind] = useState<(typeof ECONTRACT_KINDS)[number]>('AGENCY_RATE');
  const [agentId, setAgentId] = useState(preset?.agentId ?? '');
  const [supplierId, setSupplierId] = useState('');
  const [salesContractId, setSalesContractId] = useState(preset?.salesContractId ?? '');
  const [title, setTitle] = useState('');
  const [credit, setCredit] = useState('');
  const [term, setTerm] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [ca, setCa] = useState('');
  const [cpSigner, setCpSigner] = useState('');
  const [inSigner, setInSigner] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const agentContracts = contracts.filter((c) => c.agentId === agentId);
  const bad = title.trim().length < 3 || !from || !to || from > to || (kind === 'VENDOR' ? !supplierId : !agentId) || (kind === 'CORPORATE_CREDIT' && !credit) || (term !== '' && !/^\d+$/.test(term));
  return (
    <div className="grid gap-3 rounded-lg border border-border p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
      <label className="block space-y-1"><span className="text-xs text-muted-foreground">Loại</span>
        <select className={cn(ui.input, 'block')} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>{ECONTRACT_KINDS.map((k) => <option key={k} value={k}>{ECONTRACT_KIND_LABEL[k]}</option>)}</select></label>
      {kind === 'VENDOR' ? (
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Nhà cung cấp</span>
          <select className={cn(ui.input, 'block')} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">Chọn</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></label>
      ) : (
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Đại lý / công ty</span>
          <select className={cn(ui.input, 'block')} value={agentId} onChange={(e) => { setAgentId(e.target.value); setSalesContractId(''); }}><option value="">Chọn</option>{agents.filter((a) => a.isActive).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
      )}
      {kind === 'AGENCY_RATE' && (
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Hợp đồng giá trong hệ thống (kích hoạt khi ký đủ)</span>
          <select className={cn(ui.input, 'block')} value={salesContractId} onChange={(e) => setSalesContractId(e.target.value)}><option value="">Không gắn</option>{agentContracts.map((c) => <option key={c.id} value={c.id}>{c.code}{c.isActive ? '' : ' (chờ hiệu lực)'}</option>)}</select></label>
      )}
      {kind === 'CORPORATE_CREDIT' && (
        <>
          <label className="block space-y-1"><span className="text-xs text-muted-foreground">Hạn mức công nợ</span><MoneyInput value={credit} onValueChange={setCredit} /></label>
          <label className="block space-y-1"><span className="text-xs text-muted-foreground">Hạn thanh toán (ngày)</span><input className={ui.input} inputMode="numeric" value={term} onChange={(e) => setTerm(e.target.value.replace(/\D/g, ''))} placeholder="30" /></label>
        </>
      )}
      <label className="block space-y-1 sm:col-span-2"><span className="text-xs text-muted-foreground">Tên hợp đồng</span><input className={ui.input} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Hợp đồng hợp tác kinh doanh phòng 2027" /></label>
      <label className="block space-y-1"><span className="text-xs text-muted-foreground">Hiệu lực từ</span><div className="w-36"><DateInput value={from} onChange={(e) => setFrom(e.target.value)} /></div></label>
      <label className="block space-y-1"><span className="text-xs text-muted-foreground">Đến hết ngày</span><div className="w-36"><DateInput value={to} onChange={(e) => setTo(e.target.value)} /></div></label>
      <label className="block space-y-1"><span className="text-xs text-muted-foreground">Nhà cung cấp chữ ký số của công ty</span>
        <select className={cn(ui.input, 'block')} value={ca} onChange={(e) => setCa(e.target.value)}><option value="">Chưa chọn</option>{CA_PROVIDERS.map((c) => <option key={c} value={c}>{CA_PROVIDER_LABEL[c]}</option>)}</select></label>
      <label className="block space-y-1"><span className="text-xs text-muted-foreground">Người ký phía đối tác</span><input className={ui.input} value={cpSigner} onChange={(e) => setCpSigner(e.target.value)} maxLength={120} /></label>
      <label className="block space-y-1"><span className="text-xs text-muted-foreground">Người ký phía công ty</span><input className={ui.input} value={inSigner} onChange={(e) => setInSigner(e.target.value)} maxLength={120} /></label>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
        <GuardButton className={ui.primary} disabled={pending} missing={[!!bad]} onClick={() => start(async () => {
          const r = await createEContract(pid, {
            kind, agentId: kind === 'VENDOR' ? undefined : agentId, supplierId: kind === 'VENDOR' ? supplierId : undefined, salesContractId: kind === 'AGENCY_RATE' && salesContractId ? salesContractId : undefined,
            title: title.trim(), creditLimit: kind === 'CORPORATE_CREDIT' ? credit : undefined, paymentTermDays: kind === 'CORPORATE_CREDIT' && term ? Number(term) : undefined,
            effectiveFrom: from, effectiveTo: to, caProvider: ca || undefined, counterpartySignerName: cpSigner.trim() || undefined, internalSignerName: inSigner.trim() || undefined,
          });
          setMsg(r.error ?? r.message ?? '');
          if (!r.error) { setTitle(''); setCredit(''); setTerm(''); }
        })}>Lập hợp đồng điện tử</GuardButton>
        {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

/** Tải PDF lên theo bước (nháp, đối tác đã ký, công ty ký số) */
export function UploadStep({ id, step, label, withSigner, withCa }: { id: string; step: 'draft' | 'counterparty' | 'internal'; label: string; withSigner?: boolean; withCa?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const ask = useConfirm();
  const router = useRouter();
  const [signer, setSigner] = useState('');
  const [ca, setCa] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const send = async (f: File) => {
    if (step === 'internal') {
      const ok = await ask({ action: 'sm.econtract_internal_sign', subject: f.name, details: ['Hệ thống kiểm: tệp có đủ chữ ký số và là bản ký tiếp đúng bản đối tác đã ký'] });
      if (!ok) return;
    }
    setBusy(true);
    const fd = new FormData();
    fd.append('file', f);
    if (signer.trim()) fd.append('signerName', signer.trim());
    if (ca) fd.append('caProvider', ca);
    const r = await fetch(`/sales/econtracts/file?id=${id}&step=${step}`, { method: 'POST', body: fd });
    setBusy(false);
    const body = await r.json().catch(() => ({}));
    if (!r.ok) setMsg(Array.isArray(body?.message) ? body.message.join(', ') : body?.message ?? 'Không tải được tệp');
    else { setMsg((body?.effects ?? []).join('. ')); router.refresh(); }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input ref={ref} type="file" accept="application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); e.target.value = ''; }} />
      {withSigner && <input className={cn(ui.input, 'w-40')} value={signer} onChange={(e) => setSigner(e.target.value)} placeholder="Người ký" aria-label="Người ký" maxLength={120} />}
      {withCa && <select aria-label="Nhà cung cấp CA" className={cn(ui.input, 'w-40')} value={ca} onChange={(e) => setCa(e.target.value)}><option value="">Nhà cung cấp CA</option>{CA_PROVIDERS.map((c) => <option key={c} value={c}>{CA_PROVIDER_LABEL[c]}</option>)}</select>}
      <button className={step === 'internal' ? ui.primary : ui.small} disabled={busy} onClick={() => ref.current?.click()}>{label}</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

export function RowActions({ c, canEdit, canSign }: { c: EContractRow; canEdit: boolean; canSign: boolean }) {
  const ask = useConfirm();
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {c.state === 'DRAFT' && canEdit && (
        <>
          <UploadStep id={c.id} step="draft" label={c.draftSha256 ? 'Thay bản nháp' : 'Tải bản nháp PDF'} />
          <button className={ui.small} disabled={pending} onClick={() => start(async () => { const r = await sendEContract(c.id); setMsg(r.error ?? r.message ?? ''); })}>Gửi đối tác ký</button>
        </>
      )}
      {c.state === 'PENDING_COUNTERPARTY_SIGN' && canEdit && <UploadStep id={c.id} step="counterparty" label="Tải bản đối tác đã ký số" withSigner />}
      {c.state === 'PENDING_INTERNAL_CA_SIGN' && canSign && <UploadStep id={c.id} step="internal" label="Tải bản công ty đã ký số" withSigner withCa />}
      {c.state === 'PENDING_INTERNAL_CA_SIGN' && !canSign && <span className="text-xs text-muted-foreground">Chờ người có quyền ký số phía công ty</span>}
      {['DRAFT', 'PENDING_COUNTERPARTY_SIGN', 'PENDING_INTERNAL_CA_SIGN'].includes(c.state) && canSign && (
        <button className={ui.danger} disabled={pending} onClick={async () => {
          const ok = await ask({ action: 'sm.econtract_void', subject: `${c.contractNo} · ${c.title}` });
          if (ok?.reason) start(async () => { const r = await voidEContract(c.id, ok.reason!); setMsg(r.error ?? r.message ?? ''); });
        }}>Huỷ</button>
      )}
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}

export function ScanButton() {
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.ghost} disabled={pending} onClick={() => start(async () => { const r = await runEContractScan(); setMsg(r.error ?? r.message ?? ''); })}>Quét hết hạn ngay</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}
