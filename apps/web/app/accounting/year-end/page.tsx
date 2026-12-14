import Link from 'next/link';
import { fmtDate, fmtDateTime } from '@lc/shared';
import { vnd, type Me, type Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { ExportButtons } from '@/components/pms/export-buttons';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { CloseYear, RetainedButton, VerifyYear } from './client';

type Carry = { propertyId: string | null; category: string; label: string; glAmount: string | null; subAmount: string | null };
type Status = {
  year: number;
  range: { from: string; to: string; openingDate: string };
  months: { month: string; status: string }[];
  trialBalance: { debit: string; credit: string };
  result911: string;
  blockers: { code: string; message: string }[];
  carryForward: Carry[];
  variances: { propertyId: string | null; gl: string; sub: string; diff: string }[];
  closed: null | { closedAt: string; closedBy: string; snapshotHash: string; retainedEntryId: string | null; openingCount: number; checks: { note?: string | null; acknowledgeVariances?: boolean } };
  canPostRetained: boolean;
};
type Opening = { year: number; openingDate: string; rows: { id: string; accountCode: string; accountName: string; propertyId: string | null; partnerType: string | null; partnerId: string | null; category: string; debit: string; credit: string }[]; totals: { debit: string; credit: string } };

const CAT: Record<string, string> = { AR: 'Phải thu', AP: 'Phải trả', UNEARNED: 'Doanh thu nhận trước', INVENTORY: 'Hàng tồn kho', OTHER: 'Khác' };
const SUB_NOTE: Record<string, string> = { DEPOSIT: 'Sổ chi tiết: tiền cọc của đặt phòng đến sau ngày cuối năm', LOYALTY: 'Sổ chi tiết: điểm thưởng còn phải trả', INVENTORY: 'Thẻ kho: tồn cuối từng mặt hàng', AR: '', AP: '' };
const vnYear = () => new Date(Date.now() + 7 * 3600_000).getUTCFullYear();

/**
 * Phase 136: khoá sổ năm tài chính. Điều kiện: đủ 12 tháng đã khoá sổ, bảng cân đối số phát sinh cân, TK 911 bằng 0, năm trước đã khoá.
 * Khi khoá: chốt số dư đầu năm sau theo tài khoản, cơ sở, đối tượng; đối chiếu năm khoản chuyển sang (phải thu, phải trả, tiền cọc, điểm thưởng, kho).
 */
export default async function YearEndPage(props0: { searchParams: Promise<{ year?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const chain = me.roles.some((r) => r.propertyId === null && ['ADMIN', 'ACCOUNTANT', 'MANAGER'].includes(r.role));
  if (!chain || !(hasPermAt(me, 'GL.YEAR.CLOSE') || hasPermAt(me, 'GL.PERIOD'))) return <EmptyState title="Khoá sổ năm là việc toàn công ty" description="Cần vai trò kế toán hoặc quản lý toàn chuỗi." />;
  const canClose = hasPermAt(me, 'GL.YEAR.CLOSE');
  const thisYear = vnYear();
  const year = /^\d{4}$/.test(searchParams.year ?? '') && +searchParams.year! >= 2000 && +searchParams.year! <= thisYear ? +searchParams.year! : thisYear - 1;
  const name = (pid: string | null) => (pid ? props.find((p) => p.id === pid)?.name ?? pid : 'Chung công ty');
  let st: Status;
  let ob: Opening | null = null;
  try {
    st = await api<Status>(`/accounting/fiscal-years/${year}`);
    if (st.closed) ob = await api<Opening>(`/accounting/fiscal-years/${year}/opening-balances`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được tình trạng khoá sổ năm.'}</Alert>;
  }
  const years = Array.from({ length: Math.min(8, thisYear - 2018) }, (_, i) => thisYear - i);
  const monthsClosed = st.months.filter((m) => m.status === 'CLOSED').length;

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Khoá sổ năm, số dư đầu năm"
        description={`Năm tài chính ${st.year}: ${fmtDate(st.range.from)} – ${fmtDate(st.range.to)}. Số dư đầu năm sau ghi ngày ${fmtDate(st.range.openingDate)}.`}
        meta={st.closed ? <Badge variant="success">Đã khoá năm</Badge> : <Badge variant="warning">Chưa khoá năm</Badge>}
      />
      <nav className="flex flex-wrap gap-1 text-sm" aria-label="Chọn năm">
        {years.map((y) => (
          <Link key={y} href={`/accounting/year-end?year=${y}`} className={cn('rounded-md px-2.5 py-1', y === year ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>{y}</Link>
        ))}
      </nav>

      <section className="space-y-2">
        <h2 className="font-semibold">Điều kiện khoá sổ</h2>
        <div className="grid grid-cols-6 gap-1 sm:grid-cols-12">
          {st.months.map((m) => (
            <div key={m.month} className={cn('rounded-md border px-1.5 py-1 text-center text-xs tabular-nums', m.status === 'CLOSED' ? 'border-success/40 bg-success/10' : 'border-warning/40 bg-warning/10')} title={m.status === 'CLOSED' ? 'Đã khoá sổ' : 'Còn mở'}>
              {m.month.slice(5)}/{m.month.slice(2, 4)}
            </div>
          ))}
        </div>
        <ul className="space-y-0.5 text-sm">
          <li>{monthsClosed}/12 tháng đã khoá sổ</li>
          <li>Phát sinh trong năm: Nợ {vnd(st.trialBalance.debit)} · Có {vnd(st.trialBalance.credit)} {st.trialBalance.debit === st.trialBalance.credit ? '(cân)' : '(lệch)'}</li>
          <li>Số dư TK 911 đến ngày cuối năm: {vnd(st.result911)}</li>
        </ul>
        {st.blockers.length > 0 && (
          <Alert variant="warning">
            <ul className="list-disc pl-4">{st.blockers.map((b) => <li key={b.code}>{b.message}</li>)}</ul>
          </Alert>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Khoản chuyển sang năm sau</h2>
        <p className="text-sm text-muted-foreground">Số sổ cái tại ngày cuối năm đặt cạnh sổ chi tiết. Phải thu, phải trả lấy theo từng đối tượng; tiền cọc và điểm thưởng là sổ chi tiết để đối chiếu với các tài khoản nhận trước (3387, 3388); kho so với thẻ kho.</p>
        {st.carryForward.length === 0 ? <p className="text-sm text-muted-foreground">Không có số dư nào chuyển sang.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Cơ sở</th><th>Khoản</th><th className="text-right">Sổ cái</th><th className="text-right">Sổ chi tiết</th><th className="text-right">Chênh lệch</th></tr></thead>
              <tbody>
                {st.carryForward.map((c) => {
                  const diff = c.glAmount !== null && c.subAmount !== null ? BigInt(c.glAmount) - BigInt(c.subAmount) : null;
                  return (
                    <tr key={`${c.propertyId}|${c.category}`} className="border-t border-border">
                      <td className="py-1.5">{name(c.propertyId)}</td>
                      <td>{c.label}{SUB_NOTE[c.category] && <span className="block text-xs text-muted-foreground">{SUB_NOTE[c.category]}</span>}</td>
                      <td className="text-right tabular-nums">{c.glAmount === null ? '' : vnd(c.glAmount)}</td>
                      <td className="text-right tabular-nums">{c.subAmount === null ? '' : vnd(c.subAmount)}</td>
                      <td className={cn('text-right tabular-nums', diff !== null && diff !== 0n && 'font-medium text-destructive')}>{diff === null ? '' : vnd(diff.toString())}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {st.variances.length > 0 && !st.closed && <Alert variant="warning">Kho lệch giữa sổ cái và thẻ kho ở {st.variances.map((v) => `${name(v.propertyId)} (${vnd(v.diff)} ₫)`).join(', ')}. Xử lý chênh lệch trước; nếu vẫn khoá, phải xác nhận và ghi giải trình.</Alert>}
      </section>

      {!st.closed && canClose && <CloseYear year={st.year} variances={st.variances.length} blocked={st.blockers.length > 0} />}
      {!st.closed && !canClose && <p className="text-sm text-muted-foreground">Khoá sổ năm cần quyền GL.YEAR.CLOSE (quản trị hệ thống, kế toán trưởng).</p>}

      {st.closed && ob && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-semibold">Số dư đầu năm {st.year + 1} (ngày {fmtDate(ob.openingDate)})</h2>
              <p className="text-xs text-muted-foreground">Khoá lúc {fmtDateTime(st.closed.closedAt)} bởi {st.closed.closedBy} · {st.closed.openingCount} dòng · dấu kiểm {st.closed.snapshotHash.slice(0, 16)}…{st.closed.checks.note ? ` · giải trình: ${st.closed.checks.note}` : ''}</p>
            </div>
            <ExportButtons href={`/accounting/year-end/export?year=${st.year}`} csv csvLabel="CSV nhập số dư đầu kỳ MISA" />
          </div>
          <div className="flex flex-wrap items-start gap-4">
            <VerifyYear year={st.year} />
            {st.closed.retainedEntryId ? <span className="text-sm text-muted-foreground">Đã ghi bút toán chuyển 4212 → 4211.</span> : st.canPostRetained && canClose ? <RetainedButton year={st.year} /> : <span className="text-sm text-muted-foreground">Chưa ghi chuyển 4212 → 4211: tháng đầu năm sau đang khoá; mở lại tháng đó rồi ghi.</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Tài khoản</th><th>Cơ sở</th><th>Đối tượng</th><th>Nhóm</th><th className="text-right">Dư Nợ</th><th className="text-right">Dư Có</th></tr></thead>
              <tbody>
                {ob.rows.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="py-1.5"><span className="font-medium tabular-nums">{r.accountCode}</span> <span className="text-xs text-muted-foreground">{r.accountName}</span></td>
                    <td>{name(r.propertyId)}</td>
                    <td className="text-xs">{r.partnerType ? `${r.partnerType} ${r.partnerId ?? ''}` : ''}</td>
                    <td className="text-xs">{CAT[r.category] ?? r.category}</td>
                    <td className="text-right tabular-nums">{r.debit === '0' ? '' : vnd(r.debit)}</td>
                    <td className="text-right tabular-nums">{r.credit === '0' ? '' : vnd(r.credit)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-border font-medium"><td className="py-1.5" colSpan={4}>Cộng</td><td className="text-right tabular-nums">{vnd(ob.totals.debit)}</td><td className="text-right tabular-nums">{vnd(ob.totals.credit)}</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
