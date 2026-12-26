import { fmtDate, fmtDateTime, BASE_FEE_ON_LABEL, PARTNER_ROLE_LABEL, PROFIT_SHARE_KIND_LABEL } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import type { Me, Property } from '@/lib/api';
import { money } from '@/lib/format';
import { hasPermAt } from '@/lib/perm';
import { api, ApiError } from '@/lib/server-api';
import { EndContract, IssueButton, NewContract, PeriodPicker, VoidButton } from './client';
import type { Contract, Org, Preview, Statement } from './types';
import { ui } from '@/lib/ui';

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
/** 2031-03 -> 03/2031 */
const mmyyyy = (p: string) => `${p.slice(5, 7)}/${p.slice(0, 4)}`;
const pct = (bp: number) => `${(bp / 100).toLocaleString('vi-VN')}%`;

/** Phase 178: hợp đồng BCC / liên doanh / quản lý thuê, thác chia lợi nhuận hằng tháng theo sổ cái của cơ sở */
export default async function ProfitSharePage(props0: { searchParams: Promise<{ c?: string; period?: string }> }) {
  const searchParams = await props0.searchParams;
  let contracts: Contract[];
  try {
    contracts = await api<Contract[]>('/profit-share/contracts');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <p className="text-sm">Chia lợi nhuận hợp đồng hợp tác chỉ dành cho kế toán, quản lý có quyền xem.</p>;
    throw e;
  }
  const [me, props, orgList] = await Promise.all([
    api<Me>('/auth/me'),
    api<Property[]>('/properties').catch(() => [] as Property[]),
    api<{ organizations: Org[] }>('/config/organizations').catch(() => null),
  ]);
  const editable = props.filter((p) => hasPermAt(me, 'FIN.PROFIT_SHARE.EDIT', p.id));
  const orgs = (orgList?.organizations ?? []).map((o) => ({ id: o.id, code: o.code, name: o.name }));

  // kỳ mặc định: tháng trước (giờ Việt Nam), thường là tháng vừa khoá sổ
  const now = new Date(Date.now() + 7 * 3600_000);
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  const period = PERIOD.test(searchParams.period ?? '') ? searchParams.period! : prev;
  const sel = contracts.find((c) => c.id === searchParams.c) ?? contracts.find((c) => c.isActive) ?? contracts[0] ?? null;
  const [preview, statements] = sel
    ? await Promise.all([
      api<Preview>(`/profit-share/contracts/${sel.id}/preview?period=${period}`).catch((e) => (e instanceof ApiError ? e.message : String(e))),
      api<Statement[]>(`/profit-share/statements?contractId=${sel.id}`),
    ])
    : [null, [] as Statement[]];
  const issuedHere = statements.find((s) => s.period === period && s.status === 'ISSUED') ?? null;
  const latestIssued = statements.find((s) => s.status === 'ISSUED') ?? null;

  // Nút lập hợp đồng: chưa có hợp đồng nào thì nằm ngay trong khung trống, có rồi thì ở đầu trang (hiện cả trên điện thoại)
  const newContract = editable.length > 0 ? <NewContract properties={editable.map((p) => ({ id: p.id, name: p.name }))} orgs={orgs} /> : undefined;

  return (
    <div className="max-w-6xl space-y-6">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0"><ChevronLeft className="size-4" /> Kế toán</Link>
      <PageHeader
        title="Chia lợi nhuận BCC"
        description="Thác chia hằng tháng theo sổ cái của cơ sở: doanh thu thuần (511 trừ 521), trừ chi phí hoạt động (632, 641, 642; không gồm khấu hao), ra GOP; trừ phí quản lý cơ bản, phí khuyến khích khi đạt ngưỡng, quỹ FF&E; bù lỗ các kỳ trước rồi chia theo tỉ lệ hợp đồng. Chỉ chốt được kỳ đã khoá sổ, theo thứ tự tháng. Bảng chia là chứng từ quản trị, chưa tự ghi sổ cái."
        add={contracts.length > 0 ? newContract : undefined}
      />

      {contracts.length === 0 ? (
        <EmptyState title="Chưa có hợp đồng nào" description={newContract ? 'Lập hợp đồng để nhập điều khoản và tỉ lệ chia của các bên.' : 'Kế toán có quyền lập hợp đồng sẽ nhập điều khoản.'} action={newContract} />
      ) : (
        <section className="space-y-2">
          <h2 className="font-medium">Hợp đồng</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm [&_td]:px-2 [&_th]:px-2">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Mã</th><th>Cơ sở</th><th>Loại</th><th>Hiệu lực</th><th>Các bên</th><th className="text-right">Kỳ chốt gần nhất</th></tr></thead>
              <tbody>
                {contracts.map((c) => (
                  <tr key={c.id} className={c.id === sel?.id ? 'border-t border-border bg-muted/40' : 'border-t border-border'}>
                    <td className="py-1"><Link className="font-medium underline-offset-2 hover:underline" href={`/accounting/profit-share?c=${c.id}&period=${period}`}>{c.code}</Link>{!c.isActive && <Badge variant="outline" className="ml-2">Ngừng</Badge>}<div className="text-xs text-muted-foreground">{c.name}</div></td>
                    <td>{c.propertyName}</td>
                    <td>{PROFIT_SHARE_KIND_LABEL[c.kind as keyof typeof PROFIT_SHARE_KIND_LABEL] ?? c.kind}</td>
                    <td className="whitespace-nowrap">{fmtDate(c.startDate)} – {c.endDate ? fmtDate(c.endDate) : 'không thời hạn'}</td>
                    <td className="text-xs">{c.partners.map((p) => `${p.name} ${pct(p.shareBp)}`).join(', ')}</td>
                    <td className="text-right tabular-nums">{c.lastIssued ? <>{mmyyyy(c.lastIssued.period)} · {money(c.lastIssued.distributable)}</> : <span className="text-muted-foreground">Chưa chốt</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {sel && (
        <section className="space-y-3 rounded-lg border border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-medium">{sel.code} · {sel.propertyName}</h2>
              <p className="text-xs text-muted-foreground">
                Phí quản lý cơ bản {pct(sel.baseFeeBp)} {BASE_FEE_ON_LABEL[sel.baseFeeOn as keyof typeof BASE_FEE_ON_LABEL] ?? sel.baseFeeOn}
                {sel.incentiveFeeBp > 0 && <>, khuyến khích {pct(sel.incentiveFeeBp)} GOP sau phí khi GOP đạt {pct(sel.incentiveHurdleBp)} doanh thu</>}
                , quỹ FF&E {pct(sel.ffeReserveBp)} doanh thu{sel.includeCorporateAlloc ? ', có trừ chi phí phân bổ từ công ty' : ''}{sel.lossCarryForward ? ', lỗ được mang sang kỳ sau' : ''}.
              </p>
            </div>
            <PeriodPicker contractId={sel.id} period={period} />
          </div>

          {typeof preview === 'string' || !preview ? (
            <p role="alert" className="text-sm text-destructive">{preview || 'Không tính được kỳ này'}</p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-sm font-medium">Thác chia kỳ {mmyyyy(period)}{issuedHere ? '' : ' (tạm tính)'}</h3>
                <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                  <tbody>
                    {preview.waterfall.steps.map((s) => {
                      const total = s.key === 'gop' || s.key === 'ndp' || s.key === 'distributable';
                      return (
                        <tr key={s.key} className={total ? 'border-t border-border font-medium' : 'border-t border-border/50'}>
                          <td className="py-1">{s.label}</td>
                          <td className="text-right tabular-nums">{money(s.amount)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></div>
                <p className="text-xs text-muted-foreground">
                  Biên GOP {preview.waterfall.gopMarginBp === null ? 'không tính (doanh thu bằng 0)' : pct(preview.waterfall.gopMarginBp)}
                  {sel.incentiveFeeBp > 0 && (preview.waterfall.incentiveEligible ? ', đạt ngưỡng phí khuyến khích' : ', chưa đạt ngưỡng phí khuyến khích')}
                  {BigInt(preview.pnl.interCompany) !== 0n && <>; có {money(preview.pnl.interCompany)} giao dịch nội bộ giữa các pháp nhân (giữ trong doanh thu, chi phí)</>}
                  {!sel.includeCorporateAlloc && BigInt(preview.pnl.corporateAlloc) !== 0n && <>; bỏ qua {money(preview.pnl.corporateAlloc)} chi phí phân bổ từ công ty theo hợp đồng</>}.
                </p>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-medium">Chia cho các bên</h3>
                <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                  <thead className="text-left text-muted-foreground"><tr><th className="py-1">Bên</th><th>Vai trò</th><th className="text-right">Tỉ lệ</th><th className="text-right">Số tiền</th></tr></thead>
                  <tbody>
                    {preview.allocations.map((a) => (
                      <tr key={a.partnerId} className="border-t border-border">
                        <td className="py-1">{a.partnerName}</td>
                        <td>{PARTNER_ROLE_LABEL[a.role as keyof typeof PARTNER_ROLE_LABEL] ?? a.role}</td>
                        <td className="text-right tabular-nums">{pct(a.shareBp)}</td>
                        <td className="text-right font-medium tabular-nums">{money(a.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
                {BigInt(preview.waterfall.shortfall) > 0n && <p className="text-sm text-warning">Kỳ này thiếu hụt {money(preview.waterfall.shortfall)}: không có lợi nhuận để chia.</p>}
                {BigInt(preview.waterfall.lossOut) > 0n && <p className="text-xs text-muted-foreground">Lỗ mang sang kỳ sau {money(preview.waterfall.lossOut)}.</p>}
                {issuedHere ? (
                  <p className="text-sm"><Badge variant="success">Đã chốt</Badge> <span className="ml-1">{issuedHere.statementNo}, {issuedHere.issuedBy} lúc {fmtDateTime(issuedHere.issuedAt)}</span></p>
                ) : preview.blockers.length > 0 ? (
                  <ul className="space-y-1 text-sm text-muted-foreground">{preview.blockers.map((b) => <li key={b}>• {b}</li>)}</ul>
                ) : null}
                {sel.canEdit && !issuedHere && (
                  <IssueButton
                    contractId={sel.id}
                    period={period}
                    label={`${sel.code} · kỳ ${mmyyyy(period)}`}
                    disabled={preview.blockers.length > 0}
                    details={[`Lợi nhuận được chia ${money(preview.waterfall.distributable)}`, ...preview.allocations.map((a) => `${a.partnerName}: ${money(a.amount)}`)]}
                  />
                )}
              </div>
            </div>
          )}

          {sel.canEdit && <EndContract id={sel.id} code={sel.code} endDate={sel.endDate} />}
        </section>
      )}

      {sel && (
        <section className="space-y-2">
          <h2 className="font-medium">Bảng chia đã chốt</h2>
          {statements.length === 0 ? <p className={ui.empty}>Chưa chốt kỳ nào.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-muted-foreground"><tr><th className="py-1">Số</th><th>Kỳ</th><th className="text-right">Doanh thu</th><th className="text-right">GOP</th><th className="text-right">Phí quản lý</th><th className="text-right">FF&E</th><th className="text-right">Được chia</th><th>Các bên</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>
                  {statements.map((s) => (
                    <tr key={s.id} className={s.status === 'VOID' ? 'border-t border-border text-muted-foreground line-through decoration-muted-foreground/50' : 'border-t border-border'}>
                      <td className="py-1 whitespace-nowrap">{s.statementNo}{s.status === 'VOID' && <Badge variant="outline" className="ml-2 no-underline">Đã huỷ</Badge>}</td>
                      <td>{mmyyyy(s.period)}</td>
                      <td className="text-right tabular-nums">{money(s.revenue)}</td>
                      <td className="text-right tabular-nums">{money(s.gop)}</td>
                      <td className="text-right tabular-nums">{money((BigInt(s.baseFee) + BigInt(s.incentiveFee)).toString())}</td>
                      <td className="text-right tabular-nums">{money(s.ffeReserve)}</td>
                      <td className="text-right font-medium tabular-nums">{money(s.distributable)}</td>
                      <td className="text-xs">{s.allocations.map((a) => `${a.partnerName} ${money(a.amount)}`).join(', ')}{s.voidReason && <div>Lý do huỷ: {s.voidReason}</div>}</td>
                      <td className="text-right">{sel.canEdit && s.status === 'ISSUED' && s.id === latestIssued?.id && <VoidButton id={s.id} label={`${s.statementNo} · kỳ ${mmyyyy(s.period)}`} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
