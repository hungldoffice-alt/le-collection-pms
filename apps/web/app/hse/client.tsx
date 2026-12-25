'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useMemo, useState, useTransition } from 'react';
import {
  CHEM_AREA_LABEL, CHEM_AREAS, defaultExpiry, DRILL_KINDS, DRILL_LABEL, fmtDate, GHS_HAZARDS, GHS_LABEL, HEALTH_RESULT_LABEL, HEALTH_RESULTS, HSE_CERT_KINDS, HSE_CERT_LABEL,
  HSE_DEPARTMENT_LABEL, INCIDENT_KIND_LABEL, INCIDENT_KINDS, INJURY_SEVERITIES, INJURY_SEVERITY_LABEL, isHarm, PPE_LABEL, PPE_TYPES, ROOT_CAUSE_CATEGORIES, ROOT_CAUSE_LABEL,
  SAFETY_ROLE_LABEL, SAFETY_ROLES, type HseCertKind, type PpeType,
} from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import {
  addIncidentAction, closeIncident, createCert, createSds, doneIncidentAction, investigateIncident, issuePpe, recordDrill, reportIncident, revokeCert, saveCoverageRule, tickIncidentDuty,
  verifyIncidentAction, withdrawSds,
} from './actions';
import type { CoverageRule, IncidentView, Person, PpeRow } from './types';
import { TimeInput } from '@/components/pms/time-input';

type Res = { error?: string; data?: unknown };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string | ((d: unknown) => string), after?: () => void) => start(async () => {
    const r = await fn();
    setMsg(r.error ? { err: r.error } : { ok: typeof ok === 'function' ? ok(r.data) : ok });
    if (!r.error) after?.();
  });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}
const deptName = (d: string) => HSE_DEPARTMENT_LABEL[d.toUpperCase()] ?? d;

/** Chọn một nhân viên, nhóm theo bộ phận */
function PersonSelect({ people, value, onChange, label = 'Nhân viên', className }: { people: Person[]; value: string; onChange: (v: string) => void; label?: string; className?: string }) {
  const groups = useMemo(() => {
    const m = new Map<string, Person[]>();
    for (const p of people) m.set(p.department, [...(m.get(p.department) ?? []), p]);
    return [...m.entries()];
  }, [people]);
  return (
    <label className={cn('block', className)}>{label}
      <select className={cn(ui.input, 'mt-1 block w-full')} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Chọn nhân viên</option>
        {groups.map(([d, list]) => <optgroup key={d} label={deptName(d)}>{list.map((p) => <option key={p.id} value={p.id}>{p.code}: {p.fullName}</option>)}</optgroup>)}
      </select>
    </label>
  );
}

/** Chọn nhiều nhân viên (người tham gia diễn tập, người bị nạn): lọc theo mã hoặc tên */
function PeoplePicker({ people, value, onChange, label }: { people: Person[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  const [q, setQ] = useState('');
  const k = q.trim().toLowerCase();
  const shown = k ? people.filter((p) => `${p.code} ${p.fullName}`.toLowerCase().includes(k)) : people;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span>{label}: {value.length} người</span>
        <input className={cn(ui.input, 'w-56')} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Lọc theo mã hoặc tên" aria-label={`Lọc ${label}`} />
        {shown.length > 0 && <button type="button" className={ui.ghost} onClick={() => onChange([...new Set([...value, ...shown.map((p) => p.id)])])}>Chọn tất cả đang hiện</button>}
        {value.length > 0 && <button type="button" className={ui.ghost} onClick={() => onChange([])}>Bỏ chọn</button>}
      </div>
      <div className="grid max-h-48 grid-cols-1 gap-x-4 overflow-y-auto rounded-md border border-border p-2 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((p) => (
          <label key={p.id} className="flex items-center gap-2 py-0.5 text-sm">
            <input type="checkbox" checked={value.includes(p.id)} onChange={() => toggle(p.id)} />
            <span className="truncate">{p.code}: {p.fullName} <span className="text-xs text-muted-foreground">({deptName(p.department)})</span></span>
          </label>
        ))}
        {!shown.length && <span className="text-sm text-muted-foreground">Không có nhân viên khớp</span>}
      </div>
    </div>
  );
}

function Checks<T extends string>({ items, label, value, onChange, legend }: { items: readonly T[]; label: Record<T, string>; value: T[]; onChange: (v: T[]) => void; legend: string }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {items.map((k) => (
          <label key={k} className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={value.includes(k)} onChange={() => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k])} />{label[k]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/* ---------------- Phase 169: giấy khám sức khoẻ, ATTP, chứng chỉ an toàn ---------------- */

export function CertForm({ people, today, preset }: { people: Person[]; today: string; preset?: { employeeId?: string; kind?: HseCertKind } }) {
  const { busy, go, node } = useRun();
  const [employeeId, setEmployeeId] = useState(preset?.employeeId ?? '');
  const [kind, setKind] = useState<HseCertKind>(preset?.kind ?? 'HEALTH_CHECK');
  const [issuedOn, setIssuedOn] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [touchedExpiry, setTouchedExpiry] = useState(false);
  const [issuer, setIssuer] = useState('');
  const [no, setNo] = useState('');
  const [result, setResult] = useState('FIT');
  const [restriction, setRestriction] = useState('');
  const suggest = issuedOn ? defaultExpiry(kind, issuedOn) : null;
  const expiry = touchedExpiry ? expiresOn : suggest ?? expiresOn;
  const needExpiry = kind === 'FIRE_WARDEN' || kind === 'LIFEGUARD' || kind === 'FIRST_AID';
  const ok = employeeId && issuedOn && issuedOn <= today && (!needExpiry || expiry) && (kind !== 'HEALTH_CHECK' || result !== 'RESTRICTED' || restriction.trim().length >= 3);
  const reset = () => { setIssuedOn(''); setExpiresOn(''); setTouchedExpiry(false); setIssuer(''); setNo(''); setResult('FIT'); setRestriction(''); };
  return (
    <div className="space-y-2 text-sm">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <PersonSelect people={people} value={employeeId} onChange={setEmployeeId} />
        <label className="block">Loại giấy
          <select className={cn(ui.input, 'mt-1 block w-full')} value={kind} onChange={(e) => { setKind(e.target.value as HseCertKind); setTouchedExpiry(false); }}>
            {HSE_CERT_KINDS.map((k) => <option key={k} value={k}>{HSE_CERT_LABEL[k]}</option>)}
          </select>
        </label>
        <label className="block">Ngày cấp / ngày khám<div className="mt-1"><DateInput className={cn(ui.input, 'w-full')} value={issuedOn} max={today} onChange={(e) => setIssuedOn(e.target.value)} /></div></label>
        <label className="block">Hết hạn{!needExpiry && ' (để trống nếu không ghi)'}<div className="mt-1"><DateInput className={cn(ui.input, 'w-full')} value={expiry} min={issuedOn || undefined} onChange={(e) => { setTouchedExpiry(true); setExpiresOn(e.target.value); }} /></div></label>
        <label className="block">Nơi cấp<input className={cn(ui.input, 'mt-1 block w-full')} value={issuer} maxLength={160} onChange={(e) => setIssuer(e.target.value)} placeholder={kind === 'HEALTH_CHECK' ? 'Phòng khám, bệnh viện' : 'Đơn vị đào tạo, cơ quan cấp'} /></label>
        <label className="block">Số giấy<input className={cn(ui.input, 'mt-1 block w-full')} value={no} maxLength={80} onChange={(e) => setNo(e.target.value)} /></label>
        {kind === 'HEALTH_CHECK' && (
          <>
            <label className="block">Kết luận
              <select className={cn(ui.input, 'mt-1 block w-full')} value={result} onChange={(e) => setResult(e.target.value)}>{HEALTH_RESULTS.map((r) => <option key={r} value={r}>{HEALTH_RESULT_LABEL[r]}</option>)}</select>
            </label>
            {result !== 'FIT' && <label className="block">Hạn chế, ghi chú bác sĩ<input className={cn(ui.input, 'mt-1 block w-full')} value={restriction} maxLength={300} onChange={(e) => setRestriction(e.target.value)} placeholder="Vd: không làm việc trực tiếp với thực phẩm" /></label>}
          </>
        )}
      </div>
      {suggest && !touchedExpiry && <p className="text-xs text-muted-foreground">Hạn gợi ý theo chu kỳ thường dùng: {fmtDate(suggest)}. Ghi đúng hạn trên giấy nếu khác.</p>}
      <div className="flex items-center gap-2">
        <GuardButton className={ui.primary} disabled={busy} missing={[!ok]} onClick={() => go(
          () => createCert({ employeeId, kind, issuedOn, expiresOn: expiry || undefined, issuer: issuer.trim() || undefined, certificateNo: no.trim() || undefined, result: kind === 'HEALTH_CHECK' ? result : undefined, restriction: restriction.trim() || undefined }),
          (d) => (d as { warning?: string } | undefined)?.warning ?? 'Đã ghi giấy tờ',
          reset,
        )}>Ghi giấy</GuardButton>
      </div>
      {node}
    </div>
  );
}

export function RevokeCert({ id, label }: { id: string; label: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  return (
    <span className="inline-flex flex-col gap-1">
      <button className={ui.ghost} disabled={busy} onClick={async () => {
        const r = await ask({ action: 'hse.cert_revoke', subject: label, details: ['Giấy bị thu hồi không còn được tính; nếu ghi nhầm hãy ghi lại giấy đúng sau khi thu hồi.'] });
        if (!r?.reason) return;
        go(() => revokeCert(id, r.reason!), 'Đã thu hồi');
      }}>Thu hồi</button>
      {node}
    </span>
  );
}

/* ---------------- Phase 170: trực PCCC / cứu hộ / sơ cứu và diễn tập ---------------- */

export function RuleForm({ pid, rules }: { pid: string; rules: CoverageRule[] }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [role, setRole] = useState<(typeof SAFETY_ROLES)[number]>('FIRE_WARDEN');
  const cur = rules.find((r) => r.role === role);
  const [min, setMin] = useState(String(cur?.minPerShift ?? 1));
  const [start, setStart] = useState(cur?.windowStart ?? '');
  const [end, setEnd] = useState(cur?.windowEnd ?? '');
  const [active, setActive] = useState(cur?.isActive ?? true);
  const pick = (r: (typeof SAFETY_ROLES)[number]) => {
    setRole(r);
    const c = rules.find((x) => x.role === r);
    setMin(String(c?.minPerShift ?? 1)); setStart(c?.windowStart ?? ''); setEnd(c?.windowEnd ?? ''); setActive(c?.isActive ?? true);
  };
  const okWin = (!start && !end) || (!!start && !!end);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Vai trò<select className={cn(ui.input, 'mt-1 block w-56')} value={role} onChange={(e) => pick(e.target.value as typeof role)}>{SAFETY_ROLES.map((r) => <option key={r} value={r}>{SAFETY_ROLE_LABEL[r]}</option>)}</select></label>
        <label className="block">Tối thiểu mỗi ca<input className={cn(ui.input, 'mt-1 block w-24 text-right')} inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label>
        <label className="block">Chỉ trong khung giờ từ<TimeInput className={cn(ui.input, 'mt-1 block w-32')} value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label className="block">đến<TimeInput className={cn(ui.input, 'mt-1 block w-32')} value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        <label className="flex items-center gap-1.5 pb-2"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Đang áp dụng</label>
        <button className={ui.primary} disabled={busy || !Number(min) || !okWin} onClick={async () => {
          const win = start && end ? `trong khung ${start}–${end}` : 'cả ca';
          if (!(await ask({ action: 'hse.rule_save', subject: SAFETY_ROLE_LABEL[role], details: [active ? `Mỗi ca có người làm cần ít nhất ${Number(min)} người có chứng chỉ còn hạn, ${win}.` : 'Tắt quy định: không còn cảnh báo thiếu người trực vai trò này.'] }))) return;
          go(() => saveCoverageRule(pid, { role, minPerShift: Number(min), windowStart: start || null, windowEnd: end || null, isActive: active }), 'Đã lưu quy định');
        }}>Lưu</button>
      </div>
      <p className="text-xs text-muted-foreground">Khung giờ dùng cho hồ bơi có giờ mở cửa (vd 06:00–19:00): ca không giao với khung giờ không cần người cứu hộ. Để trống là cả ngày.</p>
      {node}
    </div>
  );
}

export function DrillForm({ pid, today, people }: { pid: string; today: string; people: Person[] }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [kind, setKind] = useState<(typeof DRILL_KINDS)[number]>('FIRE_EVACUATION');
  const [heldOn, setHeldOn] = useState(today);
  const [dur, setDur] = useState('60');
  const [ids, setIds] = useState<string[]>([]);
  const [scenario, setScenario] = useState('');
  const [findings, setFindings] = useState('');
  const [authority, setAuthority] = useState(false);
  const ok = heldOn && heldOn <= today && Number(dur) >= 5 && ids.length >= 2 && scenario.trim().length >= 10;
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Loại diễn tập<select className={cn(ui.input, 'mt-1 block w-80')} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>{DRILL_KINDS.map((k) => <option key={k} value={k}>{DRILL_LABEL[k]}</option>)}</select></label>
        <label className="block">Ngày<div className="mt-1 w-36"><DateInput className={ui.input} value={heldOn} max={today} onChange={(e) => setHeldOn(e.target.value)} /></div></label>
        <label className="block">Thời lượng (phút)<input className={cn(ui.input, 'mt-1 block w-24 text-right')} inputMode="numeric" value={dur} onChange={(e) => setDur(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
        <label className="flex items-center gap-1.5 pb-2"><input type="checkbox" checked={authority} onChange={(e) => setAuthority(e.target.checked)} />Có cảnh sát PCCC / cơ quan chức năng chứng kiến</label>
      </div>
      <label className="block">Tình huống giả định<textarea className={cn(ui.input, 'mt-1 block h-auto min-h-16 w-full py-2')} value={scenario} maxLength={1000} onChange={(e) => setScenario(e.target.value)} placeholder="Vd: cháy kho đồ vải tầng 1 lúc 14:00, sơ tán khách tầng 1–3 ra điểm tập trung sân trước" /></label>
      <PeoplePicker people={people} value={ids} onChange={setIds} label="Người tham gia" />
      <label className="block">Nhận xét, việc cần khắc phục<textarea className={cn(ui.input, 'mt-1 block h-auto min-h-16 w-full py-2')} value={findings} maxLength={2000} onChange={(e) => setFindings(e.target.value)} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!ok]} onClick={async () => {
        if (!(await ask({ action: 'hse.drill_record', subject: DRILL_LABEL[kind], details: [`Ngày ${fmtDate(heldOn)}, ${Number(dur)} phút, ${ids.length} người tham gia.`, 'Biên bản diễn tập không sửa được sau khi lưu.'] }))) return;
        go(() => recordDrill(pid, { kind, heldOn, durationMin: Number(dur), participantIds: ids, scenario: scenario.trim(), findings: findings.trim() || undefined, authorityPresent: authority }), 'Đã ghi lần diễn tập', () => { setIds([]); setScenario(''); setFindings(''); setAuthority(false); });
      }}>Ghi diễn tập</GuardButton>
      {node}
    </div>
  );
}

/* ---------------- Phase 171: phiếu an toàn hoá chất (SDS) và đồ bảo hộ ---------------- */

export function SdsForm({ pid, today, unlisted }: { pid: string; today: string; unlisted: { id: string; code: string; name: string }[] }) {
  const { busy, go, node } = useRun();
  const [stockItemId, setStockItemId] = useState('');
  const [name, setName] = useState('');
  const [supplier, setSupplier] = useState('');
  const [cas, setCas] = useState('');
  const [hazards, setHazards] = useState<(typeof GHS_HAZARDS)[number][]>([]);
  const [areas, setAreas] = useState<(typeof CHEM_AREAS)[number][]>([]);
  const [ppe, setPpe] = useState<PpeType[]>([]);
  const [ref, setRef] = useState('');
  const [rev, setRev] = useState('');
  const [firstAid, setFirstAid] = useState('');
  const [storage, setStorage] = useState('');
  const strong = hazards.includes('CORROSIVE') || hazards.includes('TOXIC');
  const ok = name.trim().length >= 2 && areas.length > 0 && ref.trim().length >= 3 && rev && rev <= today && (!strong || ppe.length > 0);
  return (
    <div className="space-y-2 text-sm">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">Mặt hàng trong kho
          <select className={cn(ui.input, 'mt-1 block w-full')} value={stockItemId} onChange={(e) => { setStockItemId(e.target.value); const it = unlisted.find((u) => u.id === e.target.value); if (it && !name) setName(it.name); }}>
            <option value="">Không gắn mặt hàng</option>
            {unlisted.map((u) => <option key={u.id} value={u.id}>{u.code}: {u.name}</option>)}
          </select>
        </label>
        <label className="block">Tên hoá chất<input className={cn(ui.input, 'mt-1 block w-full')} value={name} maxLength={160} onChange={(e) => setName(e.target.value)} /></label>
        <label className="block">Nhà cung cấp<input className={cn(ui.input, 'mt-1 block w-full')} value={supplier} maxLength={160} onChange={(e) => setSupplier(e.target.value)} /></label>
        <label className="block">Số CAS<input className={cn(ui.input, 'mt-1 block w-full')} value={cas} maxLength={200} onChange={(e) => setCas(e.target.value)} placeholder="Vd: 7681-52-9" /></label>
        <label className="block lg:col-span-2">Nơi lưu phiếu SDS<input className={cn(ui.input, 'mt-1 block w-full')} value={ref} maxLength={300} onChange={(e) => setRef(e.target.value)} placeholder="Đường dẫn tệp, hoặc vị trí bản giấy (vd tủ hồ sơ kho, ngăn 2)" /></label>
        <label className="block">Ngày soát xét trên phiếu<div className="mt-1"><DateInput className={cn(ui.input, 'w-full')} value={rev} max={today} onChange={(e) => setRev(e.target.value)} /></div></label>
      </div>
      <Checks items={GHS_HAZARDS} label={GHS_LABEL} value={hazards} onChange={setHazards} legend="Nguy hại (theo nhãn GHS)" />
      <Checks items={CHEM_AREAS} label={CHEM_AREA_LABEL} value={areas} onChange={setAreas} legend="Khu dùng" />
      <Checks items={PPE_TYPES} label={PPE_LABEL} value={ppe} onChange={setPpe} legend={strong ? 'Đồ bảo hộ bắt buộc (hoá chất ăn mòn / độc phải có)' : 'Đồ bảo hộ bắt buộc'} />
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block">Sơ cứu<textarea className={cn(ui.input, 'mt-1 block h-auto min-h-16 w-full py-2')} value={firstAid} maxLength={1000} onChange={(e) => setFirstAid(e.target.value)} placeholder="Vd: dính mắt rửa nước sạch 15 phút, đưa đi khám" /></label>
        <label className="block">Bảo quản<textarea className={cn(ui.input, 'mt-1 block h-auto min-h-16 w-full py-2')} value={storage} maxLength={500} onChange={(e) => setStorage(e.target.value)} placeholder="Vd: để xa axit, nơi thoáng, dưới 30 °C" /></label>
      </div>
      <GuardButton className={ui.primary} disabled={busy} missing={[!ok]} onClick={() => go(
        () => createSds(pid, { stockItemId: stockItemId || undefined, name: name.trim(), supplier: supplier.trim() || undefined, casNumbers: cas.trim() || undefined, hazards, areas, ppe, sdsRef: ref.trim(), revisionDate: rev, firstAid: firstAid.trim() || undefined, storage: storage.trim() || undefined }),
        'Đã lưu phiếu an toàn hoá chất',
        () => { setStockItemId(''); setName(''); setSupplier(''); setCas(''); setHazards([]); setAreas([]); setPpe([]); setRef(''); setRev(''); setFirstAid(''); setStorage(''); },
      )}>Lưu phiếu</GuardButton>
      {node}
    </div>
  );
}

export function WithdrawSds({ id, name }: { id: string; name: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  return (
    <span className="inline-flex flex-col gap-1">
      <button className={ui.ghost} disabled={busy} onClick={async () => {
        const r = await ask({ action: 'hse.sds_withdraw', subject: name, details: ['Phiếu ngừng dùng được giữ lại để tra cứu, không sửa được. Có bản mới thì lưu phiếu mới trước.'] });
        if (!r?.reason) return;
        go(() => withdrawSds(id, r.reason!), 'Đã ngừng dùng phiếu');
      }}>Ngừng dùng</button>
      {node}
    </span>
  );
}

export function PpeIssueForm({ pid, today, rows }: { pid: string; today: string; rows: PpeRow[] }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const people: Person[] = rows.map((r) => ({ id: r.id, code: r.code, fullName: r.fullName, department: r.department }));
  const [employeeId, setEmployeeId] = useState('');
  const [issuedOn, setIssuedOn] = useState(today);
  const [lines, setLines] = useState<Partial<Record<PpeType, { qty: string; size: string }>>>({});
  const [signed, setSigned] = useState(true);
  const [note, setNote] = useState('');
  const row = rows.find((r) => r.id === employeeId);
  const pick = (id: string) => {
    setEmployeeId(id);
    const r = rows.find((x) => x.id === id);
    setLines(Object.fromEntries((r?.items ?? []).filter((i) => i.state !== 'OK').map((i) => [i.type, { qty: '1', size: '' }])));
  };
  const toggle = (t: PpeType) => setLines((x) => { const n = { ...x }; if (n[t]) delete n[t]; else n[t] = { qty: '1', size: '' }; return n; });
  const items = (Object.entries(lines) as [PpeType, { qty: string; size: string }][]).map(([t, v]) => ({ ppeType: t, qty: Number(v.qty) || 0, size: v.size.trim() || undefined }));
  const ok = employeeId && issuedOn && items.length > 0 && items.every((i) => i.qty >= 1);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <PersonSelect people={people} value={employeeId} onChange={pick} className="w-72" />
        <label className="block">Ngày cấp<div className="mt-1 w-36"><DateInput className={ui.input} value={issuedOn} max={today} onChange={(e) => setIssuedOn(e.target.value)} /></div></label>
        <label className="flex items-center gap-1.5 pb-2"><input type="checkbox" checked={signed} onChange={(e) => setSigned(e.target.checked)} />Nhân viên đã ký nhận trên sổ</label>
      </div>
      {row && (
        <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {PPE_TYPES.map((t) => {
            const need = row.items.find((i) => i.type === t);
            const l = lines[t];
            return (
              <div key={t} className="flex items-center gap-2">
                <label className="flex min-w-0 flex-1 items-center gap-1.5"><input type="checkbox" checked={!!l} onChange={() => toggle(t)} /><span className="truncate">{PPE_LABEL[t]}</span>{need && need.state !== 'OK' && <span className="text-xs text-warning">cần cấp</span>}</label>
                {l && <input className={cn(ui.input, 'w-14 text-right')} inputMode="numeric" value={l.qty} onChange={(e) => setLines((x) => ({ ...x, [t]: { ...l, qty: e.target.value.replace(/\D/g, '').slice(0, 3) } }))} aria-label={`Số lượng ${PPE_LABEL[t]}`} />}
                {l && <input className={cn(ui.input, 'w-16')} value={l.size} maxLength={20} onChange={(e) => setLines((x) => ({ ...x, [t]: { ...l, size: e.target.value } }))} placeholder="Cỡ" aria-label={`Cỡ ${PPE_LABEL[t]}`} />}
              </div>
            );
          })}
        </div>
      )}
      <label className="block">Ghi chú<input className={cn(ui.input, 'mt-1 block w-full max-w-xl')} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!ok]} onClick={async () => {
        if (!(await ask({ action: 'hse.ppe_issue', subject: row ? `${row.code}: ${row.fullName}` : 'Cấp đồ bảo hộ', details: items.map((i) => `${PPE_LABEL[i.ppeType]} × ${i.qty}${i.size ? `, cỡ ${i.size}` : ''}`) }))) return;
        go(() => issuePpe(pid, { employeeId, issuedOn, items, signed, note: note.trim() || undefined }), 'Đã ghi cấp phát', () => { setEmployeeId(''); setLines({}); setNote(''); });
      }}>Ghi cấp phát</GuardButton>
      {node}
    </div>
  );
}

/* ---------------- Phase 172: sổ sự cố, tai nạn lao động ---------------- */

const DEPT_OPTS = ['FO', 'HK', 'FB', 'KITCHEN', 'SPA', 'ENG', 'SEC', 'LAUNDRY', 'PLANT', 'ADMIN'];

export function ReportIncident({ pid, today, canManage, people }: { pid: string; today: string; canManage: boolean; people: Person[] }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [kind, setKind] = useState<(typeof INCIDENT_KINDS)[number]>('NEAR_MISS');
  const [severity, setSeverity] = useState('');
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('');
  const [location, setLocation] = useState('');
  const [dept, setDept] = useState('');
  const [desc, setDesc] = useState('');
  const [immediate, setImmediate] = useState('');
  const [injured, setInjured] = useState<string[]>([]);
  const [count, setCount] = useState('');
  const [daysLost, setDaysLost] = useState('');
  const [anon, setAnon] = useState(false);
  const harm = isHarm(kind);
  const ok = date && date <= today && /^\d{2}:\d{2}$/.test(time) && location.trim().length >= 2 && desc.trim().length >= 10 && (kind !== 'INJURY' || severity);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Loại<select className={cn(ui.input, 'mt-1 block w-56')} value={kind} onChange={(e) => { setKind(e.target.value as typeof kind); if (isHarm(e.target.value)) setAnon(false); }}>{INCIDENT_KINDS.map((k) => <option key={k} value={k}>{INCIDENT_KIND_LABEL[k]}</option>)}</select></label>
        {harm && <label className="block">Mức độ<select className={cn(ui.input, 'mt-1 block w-36')} value={severity} onChange={(e) => setSeverity(e.target.value)}><option value="">Chọn</option>{INJURY_SEVERITIES.map((s) => <option key={s} value={s}>{INJURY_SEVERITY_LABEL[s]}</option>)}</select></label>}
        <label className="block">Ngày xảy ra<div className="mt-1 w-36"><DateInput className={ui.input} value={date} max={today} onChange={(e) => setDate(e.target.value)} /></div></label>
        <label className="block">Giờ<TimeInput className={cn(ui.input, 'mt-1 block w-28')} value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="block">Nơi xảy ra<input className={cn(ui.input, 'mt-1 block w-56')} value={location} maxLength={160} onChange={(e) => setLocation(e.target.value)} placeholder="Vd: kho hoá chất tầng hầm" /></label>
        <label className="block">Bộ phận<select className={cn(ui.input, 'mt-1 block w-44')} value={dept} onChange={(e) => setDept(e.target.value)}><option value="">Không rõ</option>{DEPT_OPTS.map((d) => <option key={d} value={d}>{deptName(d)}</option>)}</select></label>
      </div>
      <label className="block">Diễn biến<textarea className={cn(ui.input, 'mt-1 block h-auto min-h-20 w-full py-2')} value={desc} maxLength={3000} onChange={(e) => setDesc(e.target.value)} placeholder="Chuyện gì đã xảy ra, ai liên quan, vì sao suýt xảy ra tai nạn" /></label>
      <label className="block">Đã xử lý ngay<input className={cn(ui.input, 'mt-1 block w-full')} value={immediate} maxLength={1000} onChange={(e) => setImmediate(e.target.value)} placeholder="Vd: sơ cứu, rào khu vực, lau sàn" /></label>
      {canManage && harm && (
        <div className="space-y-2 rounded-md border border-border p-2">
          <PeoplePicker people={people} value={injured} onChange={setInjured} label="Người bị nạn (nhân viên)" />
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">Tổng số người bị nạn<input className={cn(ui.input, 'mt-1 block w-24 text-right')} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder={String(Math.max(1, injured.length))} /></label>
            <label className="block">Số ngày nghỉ việc<input className={cn(ui.input, 'mt-1 block w-24 text-right')} inputMode="numeric" value={daysLost} onChange={(e) => setDaysLost(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
          </div>
        </div>
      )}
      {!harm && <label className="flex items-center gap-1.5"><input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} />Báo cáo ẩn danh (không hiện tên người báo)</label>}
      {!canManage && harm && <p className="text-xs text-muted-foreground">Nhân sự, quản lý sẽ bổ sung người bị nạn và số ngày nghỉ khi điều tra.</p>}
      <GuardButton className={ui.primary} disabled={busy} missing={[!ok]} onClick={async () => {
        if (!(await ask({ action: 'hse.incident_report', subject: INCIDENT_KIND_LABEL[kind], details: [`${fmtDate(date)} lúc ${time}, ${location.trim()}`, harm ? 'Quản lý và nhân sự được báo ngay; tai nạn nặng có cảnh báo khai báo cơ quan chức năng.' : 'Báo cáo suýt xảy ra tai nạn giúp phòng tai nạn thật. Không ai bị phạt vì báo cáo.'] }))) return;
        const at = `${date}T${time}:00+07:00`;
        go(() => reportIncident({
          propertyId: pid, kind, severity: harm && severity ? severity : undefined, occurredAt: at, location: location.trim(), department: dept || undefined, description: desc.trim(), immediateAction: immediate.trim() || undefined,
          ...(canManage && harm ? { injuredEmployeeIds: injured, injuredCount: count ? Number(count) : Math.max(1, injured.length), daysLost: daysLost ? Number(daysLost) : 0 } : {}), anonymous: !harm && anon,
        }), (d) => `Đã gửi báo cáo ${(d as { code?: string } | undefined)?.code ?? ''}`.trim(), () => { setTime(''); setLocation(''); setDesc(''); setImmediate(''); setInjured([]); setCount(''); setDaysLost(''); setSeverity(''); setAnon(false); });
      }}>Gửi báo cáo</GuardButton>
      {node}
    </div>
  );
}

export function InvestigateForm({ inc, people }: { inc: IncidentView; people: Person[] }) {
  const { busy, go, node } = useRun();
  const harm = isHarm(inc.kind);
  const [rootCause, setRootCause] = useState(inc.rootCause ?? '');
  const [cat, setCat] = useState(inc.rootCauseCategory ?? '');
  const [severity, setSeverity] = useState(inc.severity ?? '');
  const [injured, setInjured] = useState<string[]>(inc.injuredEmployeeIds ?? []);
  const [count, setCount] = useState(String(inc.injuredCount ?? 0));
  const [daysLost, setDaysLost] = useState(String(inc.daysLost ?? 0));
  const ok = rootCause.trim().length >= 20 && cat && (inc.kind !== 'INJURY' || severity);
  return (
    <div className="space-y-2 text-sm">
      <label className="block">Nguyên nhân gốc<textarea className={cn(ui.input, 'mt-1 block h-auto min-h-20 w-full py-2')} value={rootCause} maxLength={3000} onChange={(e) => setRootCause(e.target.value)} placeholder="Hỏi vì sao đến khi ra nguyên nhân có thể khắc phục (ít nhất 20 ký tự)" /></label>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Nhóm nguyên nhân<select className={cn(ui.input, 'mt-1 block w-64')} value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Chọn</option>{ROOT_CAUSE_CATEGORIES.map((c) => <option key={c} value={c}>{ROOT_CAUSE_LABEL[c]}</option>)}</select></label>
        {harm && <label className="block">Mức độ<select className={cn(ui.input, 'mt-1 block w-36')} value={severity} onChange={(e) => setSeverity(e.target.value)}><option value="">Chọn</option>{INJURY_SEVERITIES.map((s) => <option key={s} value={s}>{INJURY_SEVERITY_LABEL[s]}</option>)}</select></label>}
        {harm && <label className="block">Tổng số người bị nạn<input className={cn(ui.input, 'mt-1 block w-24 text-right')} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>}
        {harm && <label className="block">Số ngày nghỉ việc<input className={cn(ui.input, 'mt-1 block w-24 text-right')} inputMode="numeric" value={daysLost} onChange={(e) => setDaysLost(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>}
      </div>
      {harm && <PeoplePicker people={people} value={injured} onChange={setInjured} label="Người bị nạn (nhân viên)" />}
      <GuardButton className={ui.primary} disabled={busy} missing={[!ok]} onClick={() => go(() => investigateIncident(inc.id, {
        rootCause: rootCause.trim(), rootCauseCategory: cat, ...(harm ? { severity: severity || undefined, injuredEmployeeIds: injured, injuredCount: Number(count) || 0, daysLost: Number(daysLost) || 0 } : {}),
      }), 'Đã lưu kết quả điều tra')}>Lưu điều tra</GuardButton>
      {node}
    </div>
  );
}

export function ActionForm({ id, today }: { id: string; today: string }) {
  const { busy, go, node } = useRun();
  const [kind, setKind] = useState<'CORRECTIVE' | 'PREVENTIVE'>('CORRECTIVE');
  const [desc, setDesc] = useState('');
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');
  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Loại<select className={cn(ui.input, 'mt-1 block w-36')} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="CORRECTIVE">Khắc phục</option><option value="PREVENTIVE">Phòng ngừa</option></select></label>
        <label className="block flex-1">Việc cần làm<input className={cn(ui.input, 'mt-1 block w-full min-w-64')} value={desc} maxLength={1000} onChange={(e) => setDesc(e.target.value)} placeholder="Vd: dán băng chống trơn bậc thang kho, huấn luyện lại pha hoá chất" /></label>
        <label className="block">Người làm<input className={cn(ui.input, 'mt-1 block w-40')} value={owner} maxLength={80} onChange={(e) => setOwner(e.target.value)} /></label>
        <label className="block">Hạn<div className="mt-1 w-36"><DateInput className={ui.input} value={due} min={today} onChange={(e) => setDue(e.target.value)} /></div></label>
        <GuardButton className={ui.small} disabled={busy} missing={[desc.trim().length < 10 && 'mô tả (ít nhất 10 ký tự)', owner.trim().length < 2 && 'người phụ trách (ít nhất 2 ký tự)', !due && 'hạn']} onClick={() => go(() => addIncidentAction(id, { kind, description: desc.trim(), owner: owner.trim(), dueDate: due }), 'Đã thêm hành động', () => { setDesc(''); setOwner(''); setDue(''); })}>Thêm</GuardButton>
      </div>
      {node}
    </div>
  );
}

export function ActionDone({ id }: { id: string }) {
  const { busy, go, node } = useRun();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Đã làm xong</button>;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <input className={cn(ui.input, 'w-64')} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Đã làm gì, bằng chứng (ảnh, biên bản)" aria-label="Ghi chú hoàn thành" />
        <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => go(() => doneIncidentAction(id, note.trim()), 'Đã ghi xong: chờ người khác xác nhận', () => setOpen(false))}>Lưu</GuardButton>
        <button className={ui.ghost} onClick={() => setOpen(false)}>Thôi</button>
      </div>
      {node}
    </div>
  );
}

export function ActionVerify({ id, label, doneBy }: { id: string; label: string; doneBy: string | null }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  return (
    <span className="inline-flex flex-col gap-1">
      <button className={ui.small} disabled={busy} onClick={async () => {
        if (!(await ask({ action: 'hse.action_verify', subject: label, details: [`Người ghi xong: ${doneBy ?? '—'}. Người xác nhận phải là người khác và đã kiểm tra tại chỗ.`] }))) return;
        go(() => verifyIncidentAction(id), 'Đã xác nhận');
      }}>Xác nhận</button>
      {node}
    </span>
  );
}

export function DutyTick({ id, item, label }: { id: string; item: string; label: string }) {
  const { busy, go, node } = useRun();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Đánh dấu đã làm</button>;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <input className={cn(ui.input, 'w-64')} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Số biên bản, ngày gửi, số tiền đã chi" aria-label={`Ghi chú ${label}`} />
        <button className={ui.small} disabled={busy} onClick={() => go(() => tickIncidentDuty(id, item, note.trim() || undefined), 'Đã đánh dấu', () => setOpen(false))}>Lưu</button>
        <button className={ui.ghost} onClick={() => setOpen(false)}>Thôi</button>
      </div>
      {node}
    </div>
  );
}

export function CloseIncident({ inc }: { inc: IncidentView }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const needReason = !isHarm(inc.kind) && !(inc.actions ?? []).length;
  const [noAction, setNoAction] = useState(inc.noActionReason ?? '');
  const blocked = (inc.blockers ?? []).filter((b) => !(needReason && b.startsWith('Thêm hành động khắc phục hoặc ghi lý do')));
  return (
    <div className="space-y-2 text-sm">
      {needReason && <label className="block">Lý do không cần hành động<input className={cn(ui.input, 'mt-1 block w-full')} value={noAction} maxLength={1000} onChange={(e) => setNoAction(e.target.value)} placeholder="Ít nhất 20 ký tự, vd: điều kiện không an toàn đã được xử lý ngay khi phát hiện" /></label>}
      <button className={ui.danger} disabled={busy || blocked.length > 0 || (needReason && noAction.trim().length < 20)} onClick={async () => {
        const r = await ask({ action: 'hse.incident_close', subject: inc.code, details: ['Ghi kết luận đóng sổ (ít nhất 10 ký tự). Sau khi đóng không sửa được điều tra, hành động và danh mục việc.'] });
        if (!r?.reason) return;
        if (r.reason.length < 10) { go(async () => ({ error: 'Kết luận đóng sổ cần ít nhất 10 ký tự' }), ''); return; }
        go(() => closeIncident(inc.id, r.reason!, needReason ? noAction.trim() : undefined), 'Đã đóng sổ sự cố');
      }}>Đóng sổ sự cố</button>
      {node}
    </div>
  );
}
