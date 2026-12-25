'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Plus } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input, MoneyInput, NativeSelect, Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { createEvent } from './actions';
import { KIND_LABEL } from './types';

/** Tạo sự kiện mới (trạng thái Mới hỏi). Trên điện thoại mở dạng bottom sheet từ nút ở đáy màn hình. */
export function NewEventButton({ propertyId, businessDate, agents, block }: { propertyId: string; businessDate: string; agents: { id: string; name: string }[]; block?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const [f, setF] = useState({ name: '', kind: 'MEETING', agentId: '', contactName: '', contactPhone: '', contactEmail: '', pax: '50', startDate: businessDate, endDate: businessDate, depositRequired: '', note: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const submit = () =>
    start(async () => {
      setErr('');
      const r = await createEvent(propertyId, {
        name: f.name,
        kind: f.kind,
        agentId: f.agentId || undefined,
        contactName: f.contactName,
        contactPhone: f.contactPhone || undefined,
        contactEmail: f.contactEmail || undefined,
        pax: Number(f.pax),
        startDate: f.startDate,
        endDate: f.endDate < f.startDate ? f.startDate : f.endDate,
        depositRequired: f.depositRequired || undefined,
        note: f.note || undefined,
      });
      if (r.error) return setErr(r.error);
      setOpen(false);
      router.push(`/mice/${r.data!.id}`);
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className={cn(block && 'w-full')} size={block ? 'touch' : 'default'}><Plus />Tạo sự kiện</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tạo sự kiện</DialogTitle>
          <DialogDescription>Sự kiện mới ở trạng thái Mới hỏi, chưa giữ không gian. Thêm buổi và BEO sau khi tạo.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tên sự kiện" htmlFor="ev-name" className="sm:col-span-2"><Input id="ev-name" value={f.name} onChange={set('name')} placeholder="Hội nghị khách hàng ABC 2027" /></Field>
          <Field label="Loại" htmlFor="ev-kind"><NativeSelect id="ev-kind" value={f.kind} onChange={set('kind')}>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect></Field>
          <Field label="Số khách" htmlFor="ev-pax"><Input id="ev-pax" type="number" inputMode="numeric" min={1} value={f.pax} onChange={set('pax')} /></Field>
          <Field label="Từ ngày" htmlFor="ev-from"><Input id="ev-from" type="date" value={f.startDate} onChange={set('startDate')} /></Field>
          <Field label="Đến ngày" htmlFor="ev-to"><Input id="ev-to" type="date" value={f.endDate} min={f.startDate} onChange={set('endDate')} /></Field>
          <Field label="Người liên hệ" htmlFor="ev-contact"><Input id="ev-contact" value={f.contactName} onChange={set('contactName')} /></Field>
          <Field label="Điện thoại" htmlFor="ev-phone"><Input id="ev-phone" type="tel" inputMode="tel" value={f.contactPhone} onChange={set('contactPhone')} /></Field>
          <Field label="Email" htmlFor="ev-email"><Input id="ev-email" type="email" value={f.contactEmail} onChange={set('contactEmail')} /></Field>
          <Field label="Công ty, đại lý (thu công nợ)" htmlFor="ev-agent">
            <NativeSelect id="ev-agent" value={f.agentId} onChange={set('agentId')}><option value="">Khách lẻ, thanh toán trực tiếp</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</NativeSelect>
          </Field>
          <Field label="Tiền cọc yêu cầu" htmlFor="ev-dep"><MoneyInput id="ev-dep" value={f.depositRequired} onValueChange={(v) => setF({ ...f, depositRequired: v })} /></Field>
          <Field label="Ghi chú" htmlFor="ev-note" className="sm:col-span-2"><Textarea id="ev-note" value={f.note} onChange={set('note')} placeholder="Yêu cầu đặc biệt, ngân sách, đối thủ đang chào giá" /></Field>
        </div>
        {err && <Alert variant="destructive">{err}</Alert>}
        <DialogFooter>
          <GuardButton as={Button} size="touch" className="w-full sm:h-9 sm:w-auto" disabled={pending || f.contactName.length < 2 || !Number(f.pax)} missing={[f.name.length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={submit}>Tạo sự kiện</GuardButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
