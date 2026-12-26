import { AddSheet } from '@/components/pms/add-sheet';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { DEPARTMENTS, fmtDate, fmtDateTime } from '@lc/shared';
import { PageHeader } from '@/components/pms/layout';
import type { Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { Preview, RetireButton, RuleForm } from './tax-client';
import { ui } from '@/lib/ui';

type Rule = { id: string; propertyId: string | null; department: string; effectiveFrom: string; describe: string; note: string; createdBy: string; retiredAt: string | null; retiredBy: string | null; lines: number };
const NO_RULE = ['FX_GAIN_LOSS', 'GIFT_VOUCHER'];

/** Phase 111: quy tắc thuế nhiều tầng theo bộ phận: TTĐB, phí phục vụ, VAT, phí thu hộ, chi hộ */
export default async function TaxRulesPage() {
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  let rules: Rule[];
  try {
    rules = await api<Rule[]>('/accounting/tax-rules');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <p className="text-sm">Quy tắc thuế chỉ dành cho kế toán, quản lý có quyền thiết lập thuế.</p>;
    throw e;
  }
  const props = await api<Property[]>('/properties');
  const name = (id: string | null) => (id ? props.find((p) => p.id === id)?.name ?? id : 'Cả chuỗi');
  const depts = Object.entries(DEPARTMENTS).filter(([k]) => !NO_RULE.includes(k)).map(([code, d]) => ({ code, name: d.name }));
  const deptName = (c: string) => depts.find((d) => d.code === c)?.name ?? c;
  const opts = props.map((p) => ({ id: p.id, name: p.name }));
  return (
    <div className="max-w-6xl space-y-6">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0"><ChevronLeft className="size-4" /> Kế toán</Link>
      <PageHeader
        title="Quy tắc thuế bộ phận"
        description="Bộ phận không có quy tắc thì tính như cũ: phí phục vụ theo cơ sở, VAT theo bộ phận. Thêm quy tắc khi dịch vụ chịu thuế tiêu thụ đặc biệt (mát-xa, karaoke 30%, vũ trường 40%, golf 20%), khi phí phục vụ không tính VAT, khi có phí thu hộ, hoặc khi là khoản chi hộ khách. TTĐB nằm trong giá tính VAT và trong giá chưa thuế trên hoá đơn; phí thu hộ và khoản chi hộ không lên hoá đơn GTGT. Quy tắc riêng một cơ sở được ưu tiên hơn quy tắc chung." add={<AddSheet variant="primary" label="Thêm quy tắc thuế"><RuleForm props={opts} depts={depts} today={today} /></AddSheet>} />
      <section className="space-y-2">
        <h2 className="font-medium">Quy tắc đang có</h2>
        {rules.length === 0 ? <p className={ui.empty}>Chưa có quy tắc nào: mọi bộ phận tính như mặc định.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Bộ phận</th><th>Áp cho</th><th>Hiệu lực từ</th><th>Cách tính</th><th className="text-right">Dòng đã dùng</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} className={cn('border-t border-border align-top', r.retiredAt && 'text-muted-foreground')}>
                  <td className="py-1">{deptName(r.department)}</td>
                  <td>{name(r.propertyId)}</td>
                  <td>{fmtDate(r.effectiveFrom)}</td>
                  <td>{r.describe}<div className="text-xs text-muted-foreground">{r.note} · {r.createdBy}{r.retiredAt ? ` · ngừng ${fmtDateTime(r.retiredAt)} (${r.retiredBy})` : ''}</div></td>
                  <td className="text-right tabular-nums">{r.lines}</td>
                  <td className="text-right">{!r.retiredAt && <RetireButton id={r.id} label={`${deptName(r.department)} · ${name(r.propertyId)}`} />}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Tính thử</h2>
        <Preview props={opts} depts={depts} />
      </section>
    </div>
  );
}
