'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import {
  ACTION_TRIGGERS, AMENITY_PACKAGES, AUTOMATION_ACTION_LABEL, AUTOMATION_ACTIONS, AUTOMATION_TRIGGER_LABEL, AUTOMATION_TRIGGERS, CONDITION_OPS, describeRule,
  MESSAGE_PLACEHOLDERS, NOTIFY_DEPARTMENT_LABEL, NOTIFY_DEPARTMENTS, OP_LABEL, TRIGGER_FIELDS, validateRuleDef, type AutomationActionCode, type AutomationTriggerCode, type FieldDef,
} from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { deactivateRule, previewRule, saveRule } from './actions';
import type { AutomationRuleRow, RuleAct, RuleCond, RuleDraft } from './types';

const EMPTY: RuleDraft = { name: '', trigger: 'RESERVATION_CREATED', match: 'ALL', conditions: [], actions: [{ kind: 'NOTIFY', params: { department: 'FO', message: 'Đặt phòng {code} của {guest}', urgent: false } }], maxRunsPerDay: 200 };
const defaultValue = (f: FieldDef | undefined, op: string): unknown => {
  if (!f || op === 'empty' || op === 'notEmpty') return undefined;
  if (f.type === 'number') return 0;
  if (f.type === 'boolean') return true;
  if (f.type === 'time') return '12:00';
  if (f.type === 'enum') return op === 'in' ? [f.values!.find(Boolean)!] : (f.values!.find(Boolean) ?? '');
  return op === 'in' ? [] : '';
};
const defaultParams = (k: AutomationActionCode): Record<string, unknown> =>
  k === 'ADD_GUEST_TAG' ? { tag: '' } : k === 'NOTIFY' ? { department: 'FO', message: '', urgent: false } : k === 'AMENITY_REQUEST' ? { amenity: AMENITY_PACKAGES[0].code } : {};

/**
 * Phase 124: dựng quy tắc "Khi … nếu … thì …" bằng các ô chọn có sẵn (không gõ mã, không biểu thức tự do). Hành động chỉ trong
 * danh sách duyệt sẵn, không có hành động về tiền / giá. Lưu quy tắc đang có = tạo phiên bản mới, bản cũ giữ lịch sử.
 */
export function RuleBuilder({ pid, edit, onDone }: { pid: string; edit?: AutomationRuleRow | null; onDone?: () => void }) {
  const router = useRouter();
  const [d, setD] = useState<RuleDraft>(edit ? { code: edit.code, name: edit.name, trigger: edit.trigger, match: edit.match, conditions: edit.conditions, actions: edit.actions, maxRunsPerDay: edit.maxRunsPerDay } : EMPTY);
  const [code, setCode] = useState('');
  const [pv, setPv] = useState<string>('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const trig = d.trigger as AutomationTriggerCode;
  const fields = TRIGGER_FIELDS[trig];
  const problems = useMemo(() => [...(d.name.trim().length < 3 ? ['Đặt tên quy tắc (ít nhất 3 ký tự)'] : []), ...validateRuleDef(d)], [d]);
  const setCond = (i: number, c: Partial<RuleCond>) => setD((x) => ({ ...x, conditions: x.conditions.map((y, j) => (j === i ? { ...y, ...c } : y)) }));
  const setAct = (i: number, a: Partial<RuleAct>) => setD((x) => ({ ...x, actions: x.actions.map((y, j) => (j === i ? { ...y, ...a } : y)) }));
  const setParam = (i: number, k: string, v: unknown) => setD((x) => ({ ...x, actions: x.actions.map((y, j) => (j === i ? { ...y, params: { ...(y.params ?? {}), [k]: v } } : y)) }));
  const allowedActions = AUTOMATION_ACTIONS.filter((k) => ACTION_TRIGGERS[k].includes(trig));

  const changeTrigger = (t: string) => setD((x) => ({ ...x, trigger: t, conditions: [], actions: x.actions.filter((a) => ACTION_TRIGGERS[a.kind as AutomationActionCode]?.includes(t as AutomationTriggerCode)) }));
  const save = () =>
    start(async () => {
      setErr('');
      const r = await saveRule(pid, d);
      if (r.error) return setErr(r.error);
      setD(EMPTY);
      setPv('');
      onDone?.();
      router.refresh();
    });
  const preview = () =>
    start(async () => {
      setPv('');
      const r = await previewRule(pid, d, code);
      if (r.error) return setPv(r.error);
      const p = r.data!;
      setPv(p.errors.length ? p.errors.join('; ') : `${p.matched ? 'KHỚP' : 'Không khớp'} với ${code.toUpperCase()}. Dữ liệu: ${Object.entries(p.facts ?? {}).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('|') : String(v)}`).join(', ')}`);
    });

  const valueInput = (c: RuleCond, i: number) => {
    const f = fields.find((x) => x.key === c.field);
    if (!f || c.op === 'empty' || c.op === 'notEmpty') return null;
    if (f.type === 'boolean') return <select aria-label="Giá trị" className={cn(ui.input, 'w-28')} value={String(c.value)} onChange={(e) => setCond(i, { value: e.target.value === 'true' })}><option value="true">có</option><option value="false">không</option></select>;
    if (f.type === 'number') return <input aria-label="Giá trị" inputMode="numeric" className={cn(ui.input, 'w-36')} value={groupDigits(String(c.value ?? ''))} onChange={(e) => setCond(i, { value: Number(e.target.value.replace(/[^\d-]/g, '')) || 0 })} />;
    if (f.type === 'enum' && c.op !== 'in') return <select aria-label="Giá trị" className={cn(ui.input, 'w-40')} value={String(c.value ?? '')} onChange={(e) => setCond(i, { value: e.target.value })}>{f.values!.map((v) => <option key={v} value={v}>{v || '(không)'}</option>)}</select>;
    if (f.type === 'enum') return <span className="flex flex-wrap gap-2">{f.values!.filter(Boolean).map((v) => { const arr = (c.value as string[]) ?? []; return <label key={v} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={arr.includes(v)} onChange={(e) => setCond(i, { value: e.target.checked ? [...arr, v] : arr.filter((x) => x !== v) })} />{v}</label>; })}</span>;
    if (c.op === 'in') return <input aria-label="Các giá trị, cách nhau dấu phẩy" className={cn(ui.input, 'w-56')} value={((c.value as string[]) ?? []).join(', ')} onChange={(e) => setCond(i, { value: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} placeholder="giá trị 1, giá trị 2" />;
    return <input aria-label="Giá trị" className={cn(ui.input, f.type === 'time' ? 'w-24' : 'w-48')} value={String(c.value ?? '')} placeholder={f.type === 'time' ? 'HH:MM' : ''} onChange={(e) => setCond(i, { value: e.target.value })} />;
  };

  return (
    <section aria-label="Dựng quy tắc" className="space-y-4 rounded-xl border bg-card p-4">
      <h2 className="font-medium">{edit ? `Sửa ${edit.code} (tạo phiên bản ${edit.version + 1})` : 'Quy tắc mới'}</h2>
      <div className="grid gap-3 text-sm sm:grid-cols-3">
        <label className="block space-y-1 sm:col-span-2">Tên quy tắc<input className={ui.input} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} maxLength={120} placeholder="Khách VIP đặt phòng: báo lễ tân, chuẩn bị trái cây" /></label>
        <label className="block space-y-1">Tối đa mỗi ngày<input inputMode="numeric" className={cn(ui.input, 'w-28')} value={d.maxRunsPerDay} onChange={(e) => setD({ ...d, maxRunsPerDay: Math.min(1000, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)) })} /></label>
        <label className="block space-y-1">Khi
          <select className={ui.input} value={d.trigger} disabled={!!edit} onChange={(e) => changeTrigger(e.target.value)}>{AUTOMATION_TRIGGERS.map((t) => <option key={t} value={t}>{AUTOMATION_TRIGGER_LABEL[t]}</option>)}</select>
        </label>
        <label className="block space-y-1">Nếu
          <select className={ui.input} value={d.match} onChange={(e) => setD({ ...d, match: e.target.value as 'ALL' | 'ANY' })}><option value="ALL">mọi điều kiện đúng</option><option value="ANY">một trong các điều kiện đúng</option></select>
        </label>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Điều kiện {d.conditions.length === 0 && <span className="font-normal text-muted-foreground">(không có: luôn chạy)</span>}</h3>
        {d.conditions.map((c, i) => {
          const f = fields.find((x) => x.key === c.field);
          return (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <select aria-label="Trường" className={cn(ui.input, 'w-48')} value={c.field} onChange={(e) => { const nf = fields.find((x) => x.key === e.target.value); const op = CONDITION_OPS[nf!.type][0]; setCond(i, { field: e.target.value, op, value: defaultValue(nf, op) }); }}>
                {fields.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
              <select aria-label="Phép so sánh" className={cn(ui.input, 'w-40')} value={c.op} onChange={(e) => setCond(i, { op: e.target.value, value: defaultValue(f, e.target.value) })}>
                {(f ? CONDITION_OPS[f.type] : []).map((o) => <option key={o} value={o}>{OP_LABEL[o] ?? o}</option>)}
              </select>
              {valueInput(c, i)}
              <button type="button" aria-label="Bỏ điều kiện" onClick={() => setD({ ...d, conditions: d.conditions.filter((_, j) => j !== i) })} className="grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-muted"><Trash2 className="size-4" /></button>
            </div>
          );
        })}
        <button type="button" disabled={d.conditions.length >= 10} onClick={() => { const f0 = fields[0]; const op = CONDITION_OPS[f0.type][0]; setD({ ...d, conditions: [...d.conditions, { field: f0.key, op, value: defaultValue(f0, op) }] }); }} className={cn(ui.ghost, 'gap-1')}><Plus className="size-4" />Thêm điều kiện</button>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Thì</h3>
        {d.actions.map((a, i) => {
          const k = a.kind as AutomationActionCode;
          const p = a.params ?? {};
          return (
            <div key={i} className="space-y-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Hành động" className={cn(ui.input, 'w-72')} value={a.kind} onChange={(e) => setAct(i, { kind: e.target.value, params: defaultParams(e.target.value as AutomationActionCode) })}>
                  {allowedActions.map((x) => <option key={x} value={x}>{AUTOMATION_ACTION_LABEL[x]}</option>)}
                </select>
                <button type="button" aria-label="Bỏ hành động" onClick={() => setD({ ...d, actions: d.actions.filter((_, j) => j !== i) })} className="grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-muted"><Trash2 className="size-4" /></button>
              </div>
              {k === 'ADD_GUEST_TAG' && <label className="block space-y-1 text-sm">Nhãn<input className={cn(ui.input, 'w-56')} value={String(p.tag ?? '')} onChange={(e) => setParam(i, 'tag', e.target.value)} maxLength={30} placeholder="Tuần trăng mật" /></label>}
              {k === 'NOTIFY' && (
                <div className="grid gap-2 text-sm sm:grid-cols-[12rem_1fr_auto]">
                  <label className="block space-y-1">Bộ phận<select className={ui.input} value={String(p.department)} onChange={(e) => setParam(i, 'department', e.target.value)}>{NOTIFY_DEPARTMENTS.map((x) => <option key={x} value={x}>{NOTIFY_DEPARTMENT_LABEL[x]}</option>)}</select></label>
                  <label className="block space-y-1">Nội dung<input className={ui.input} value={String(p.message ?? '')} onChange={(e) => setParam(i, 'message', e.target.value)} maxLength={200} /></label>
                  <label className="flex items-center gap-2 self-end pb-3"><input type="checkbox" checked={p.urgent === true} onChange={(e) => setParam(i, 'urgent', e.target.checked)} />Khẩn</label>
                  <p className="text-xs text-muted-foreground sm:col-span-3">Biến dùng được: {MESSAGE_PLACEHOLDERS.map((x) => `{${x}}`).join(' ')}</p>
                </div>
              )}
              {k === 'AMENITY_REQUEST' && (
                <div className="grid gap-2 text-sm sm:grid-cols-2">
                  <label className="block space-y-1">Đồ chào mừng<select className={ui.input} value={String(p.amenity)} onChange={(e) => setParam(i, 'amenity', e.target.value)}>{AMENITY_PACKAGES.map((x) => <option key={x.code} value={x.code}>{x.vi}</option>)}</select></label>
                  <label className="block space-y-1">Ghi chú<input className={ui.input} value={String(p.note ?? '')} onChange={(e) => setParam(i, 'note', e.target.value || undefined)} maxLength={200} /></label>
                  <p className="text-xs text-muted-foreground sm:col-span-2">Tạo yêu cầu cho bộ phận chuẩn bị; không ghi tiền vào folio của khách.</p>
                </div>
              )}
            </div>
          );
        })}
        <button type="button" disabled={d.actions.length >= 5 || !allowedActions.length} onClick={() => setD({ ...d, actions: [...d.actions, { kind: allowedActions[0], params: defaultParams(allowedActions[0]) }] })} className={cn(ui.ghost, 'gap-1')}><Plus className="size-4" />Thêm hành động</button>
      </div>

      <p className="text-sm text-muted-foreground">{describeRule(d)}</p>
      {problems.length > 0 && <ul className="list-inside list-disc text-sm text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {['RESERVATION_CREATED', 'RESERVATION_CHECKED_IN', 'RESERVATION_CHECKED_OUT'].includes(d.trigger) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input aria-label="Mã đặt phòng để thử" className={cn(ui.input, 'w-44')} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Mã đặt phòng để thử" />
          <GuardButton type="button" className={ui.ghost} disabled={pending} missing={[code.trim().length < 3 && 'mã (ít nhất 3 ký tự)']} onClick={preview}>Thử (không chạy hành động)</GuardButton>
          {pv && <span role="status" className="w-full text-xs text-muted-foreground">{pv}</span>}
        </div>
      )}
      <div className="flex items-center gap-2">
        <GuardButton type="button" className={ui.primary} disabled={pending} blocked={(problems.length > 0 && 'Còn lỗi ở các dòng phía trên, sửa xong rồi bấm lại.')} onClick={save}>{edit ? 'Lưu phiên bản mới' : 'Lưu và bật quy tắc'}</GuardButton>
        {edit && <button type="button" className={ui.ghost} onClick={onDone}>Bỏ</button>}
      </div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </section>
  );
}

export function RuleActions({ pid, rule }: { pid: string; rule: AutomationRuleRow }) {
  const router = useRouter();
  const ask = useConfirm();
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const off = async () => {
    if (!(await ask({ action: 'sys.automation_off', subject: `${rule.code} v${rule.version} · ${rule.name}` }))) return;
    start(async () => { const r = await deactivateRule(rule.id); if (r.error) setErr(r.error); else router.refresh(); });
  };
  return (
    <div className="space-y-2">
      <div className="flex gap-3 text-sm">
        <button type="button" className="underline underline-offset-4" onClick={() => setEditing((v) => !v)}>{editing ? 'Đóng' : 'Sửa'}</button>
        <button type="button" className="text-destructive underline underline-offset-4 disabled:opacity-50" disabled={pending} onClick={off}>Ngừng</button>
      </div>
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
      {editing && <RuleBuilder pid={pid} edit={rule} onDone={() => setEditing(false)} />}
    </div>
  );
}
