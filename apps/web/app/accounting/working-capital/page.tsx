import { AdminCode } from '@/components/pms/access';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDate } from '@lc/shared';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { api, ApiError } from '@/lib/server-api';
import { ui } from '@/lib/ui';
import { NoAccess } from '@/components/pms/no-access';

interface Flag { metric: 'DSO' | 'DIO' | 'DPO' | 'CCC'; level: 'WARN' | 'HIGH'; message: string }
interface Month { month: string; dso: number | null; dio: number | null; dpo: number | null; ccc: number | null; arAvg: string; invAvg: string; apAvg: string; revenue: string; cogs: string; purchases: string; arClose: string; invClose: string; apClose: string; partial: boolean; flags: Flag[] }
interface Block { name: string; months: Month[]; latest: Month }
interface View {
  thresholds: { dsoMax: number; dioMax: number; dpoMin: number; cccMax: number; jumpPct: number };
  today: string;
  entities: (Block & { entityKey: string; taxCode: string | null })[];
  chain: Block | null;
  bottlenecks: (Flag & { entityKey: string; entity: string; month: string })[];
  scopes: { entityKey: string; name: string }[];
}

const d = (v: number | null) => (v === null ? '-' : v.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const mm = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
const tone = (m: Month, k: Flag['metric']) => {
  const f = m.flags.find((x) => x.metric === k);
  return f ? (f.level === 'HIGH' ? 'font-semibold text-destructive' : 'font-medium text-warning') : '';
};

function Table({ b }: { b: Block }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
        <thead className="text-left text-xs text-muted-foreground">
          <tr><th className="py-1">Tháng</th><th className="text-right">DSO</th><th className="text-right">DIO</th><th className="text-right">DPO</th><th className="text-right">CCC</th><th className="text-right">Phải thu cuối tháng</th><th className="text-right">Tồn kho</th><th className="text-right">Phải trả</th><th className="text-right">Doanh thu (gồm VAT)</th><th className="max-lg:min-w-[14rem]">Cảnh báo</th></tr>
        </thead>
        <tbody>
          {[...b.months].reverse().map((m) => (
            <tr key={m.month} className="border-t border-border align-top">
              <td className="whitespace-nowrap py-1.5">{mm(m.month)}{m.partial && <span className="ml-1 text-xs text-muted-foreground">(đang chạy)</span>}</td>
              <td className={`text-right tabular-nums ${tone(m, 'DSO')}`}>{d(m.dso)}</td>
              <td className={`text-right tabular-nums ${tone(m, 'DIO')}`}>{d(m.dio)}</td>
              <td className={`text-right tabular-nums ${tone(m, 'DPO')}`}>{d(m.dpo)}</td>
              <td className={`text-right tabular-nums ${tone(m, 'CCC')}`}>{d(m.ccc)}</td>
              <td className="text-right"><Money value={m.arClose} /></td>
              <td className="text-right"><Money value={m.invClose} /></td>
              <td className="text-right"><Money value={m.apClose} /></td>
              <td className="text-right"><Money value={m.revenue} /></td>
              <td className="max-w-[22rem] whitespace-normal text-xs">{m.flags.map((f) => <div key={f.metric} className={f.level === 'HIGH' ? 'text-destructive' : 'text-warning'}>{f.message}</div>)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Phase 156: vốn lưu động theo pháp nhân và cả chuỗi: số ngày thu tiền, tồn kho, trả tiền và chu kỳ tiền mặt */
export default async function WorkingCapitalPage(props: { searchParams: Promise<{ months?: string }> }) {
  const searchParams = await props.searchParams;
  const months = ['6', '12', '24'].includes(searchParams.months ?? '') ? searchParams.months : '12';
  let v: View;
  try {
    v = await api<View>(`/finance/working-capital?months=${months}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <NoAccess what="xem vốn lưu động" who="kế toán và quản lý được giao mọi cơ sở của ít nhất một pháp nhân" code="FIN.WORKING_CAPITAL" />;
    throw e;
  }
  const t = v.thresholds;
  const head = v.chain ?? v.entities[0];
  return (
    <div className="space-y-4">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Kế toán</Link>
      <PageHeader
        title="Vốn lưu động"
        description={`Tính từ sổ cái đến ${fmtDate(v.today)}: DSO = phải thu bình quân ÷ doanh thu gồm VAT, DIO = tồn kho bình quân ÷ giá trị xuất kho, DPO = phải trả bình quân ÷ giá trị mua vào, CCC = DSO + DIO − DPO (đơn vị: ngày).`}
        actions={<span className="inline-flex flex-wrap gap-2">{['6', '12', '24'].map((n) => <Link key={n} href={`?months=${n}`} aria-current={n === months ? 'page' : undefined} className={ui.chip}>{n} tháng</Link>)}</span>}
      />
      {head && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label={`DSO ${mm(head.latest.month)}`} value={d(head.latest.dso)} sub={`ngưỡng ${t.dsoMax} ngày`} />
          <Stat label="DIO" value={d(head.latest.dio)} sub={`ngưỡng ${t.dioMax} ngày`} />
          <Stat label="DPO" value={d(head.latest.dpo)} sub={`tối thiểu ${t.dpoMin} ngày`} />
          <Stat label="CCC" value={d(head.latest.ccc)} sub={`ngưỡng ${t.cccMax} ngày · ${v.chain ? 'cả chuỗi' : head.name}`} />
        </div>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">Điểm nghẽn tháng gần nhất</h2>
        {v.bottlenecks.length === 0 ? <p className={ui.empty}>Không có chỉ số nào vượt ngưỡng hoặc tăng đột biến.</p> : (
          <ul className="space-y-1 text-sm">
            {v.bottlenecks.map((b, i) => <li key={i} className="flex flex-wrap items-center gap-2"><Badge variant={b.level === 'HIGH' ? 'destructive' : 'warning'}>{b.metric}</Badge><span>{b.entity}, {mm(b.month)}: {b.message}</span></li>)}
          </ul>
        )}
      </section>
      {v.chain && (
        <section className="space-y-2">
          <h2 className="font-medium">{v.chain.name}</h2>
          <Table b={v.chain} />
        </section>
      )}
      {v.entities.map((e) => (
        <section key={e.entityKey} className="space-y-2">
          <h2 className="font-medium">{e.name}{e.taxCode ? <span className="ml-2 text-xs font-normal text-muted-foreground">MST {e.taxCode}</span> : null}</h2>
          <Table b={e} />
        </section>
      ))}
      <p className="text-xs text-muted-foreground">Cảnh báo cao khi vượt ngưỡng; cảnh báo khi tăng hơn {t.jumpPct}% (và ít nhất 3 ngày) so với bình quân 3 tháng trước; DPO thấp nghĩa là đang trả nhà cung cấp sớm hơn hạn. Ngưỡng do quản trị hệ thống đặt trong cấu hình máy chủ.<AdminCode>WC_DSO_MAX_DAYS, WC_DIO_MAX_DAYS, WC_DPO_MIN_DAYS, WC_CCC_MAX_DAYS, WC_JUMP_PCT</AdminCode> Cả chuỗi là cộng các pháp nhân, chưa loại trừ công nợ nội bộ giữa các pháp nhân.</p>
    </div>
  );
}
