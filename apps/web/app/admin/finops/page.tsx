import Link from 'next/link';
import { fmtDateTime, fmtMonth } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { ExportButtons } from '@/components/pms/export-buttons';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { CostForm, RunTierButton, SnapshotButton, VoidCost } from './client';
import { CATEGORY_LABEL } from './labels';
import { ui } from '@/lib/ui';

type Cost = { id: string; month: string; category: string; vendor: string; amount: string; note: string | null; createdBy: string; createdAt: string; voidedAt: string | null; voidedBy: string | null; voidReason: string | null };
type Alloc = { propertyId: string; name: string; rooms: number; hotBytes: string; coldBytes: string; files: number; savedBytes: string; storageCost: string; otherCost: string; cost: string; costPerRoom: string | null };
type Run = { id: string; startedAt: string; finishedAt: string | null; actor: string; compressed: number; savedBytes: string; movedCold: number; coldBytes: string; errors: number; note: string | null };
type Overview = {
  month: string; costs: Cost[]; totals: { storage: string; other: string; total: string; byCategory: Record<string, string> };
  allocation: Alloc[]; rooms: number; chainCostPerRoom: string | null; shared: { hotBytes: string; coldBytes: string; files: number }; databaseBytes: string;
  snapshots: { propertyId: string; computedAt: string; computedBy: string | null }[]; history: { month: string; cost: string; rooms: number; costPerRoom: string | null; bytes: string }[];
  pending: { compress: number; compressBytes: number; cold: number; coldBytes: number }; runs: Run[];
  config: { compressAfterDays: number; coldAfterDays: number; maxEdge: number; quality: number; coldEnabled: boolean; intervalMs: number };
};
const mb = (b: string | number) => `${(Number(b) / 1048576).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`;
const gb = (b: string | number) => (Number(b) >= 1073741824 ? `${(Number(b) / 1073741824).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} GB` : mb(b));
const vnMonth = (offset = 0) => {
  const d = new Date(Date.now() + 7 * 3600_000);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + offset);
  return d.toISOString().slice(0, 7);
};

/**
 * Phase 144: chi phí hạ tầng mỗi phòng và vòng đời lưu trữ tệp. Ảnh vận hành cũ hơn 60 ngày tự thu nhỏ; chứng từ có giá trị
 * pháp lý, thuế cũ hơn 365 ngày chuyển sang kho lạnh nguyên vẹn (kiểm SHA-256). Chi phí tháng chia cho cơ sở theo dung lượng và số phòng.
 */
export default async function FinopsPage(props0: { searchParams: Promise<{ month?: string }> }) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const allowed = hasPermAt(me, 'SYS.FINOPS') || props.some((p) => hasPermAt(me, 'SYS.FINOPS', p.id));
  if (!allowed) return <EmptyState title="Cần quyền xem chi phí hạ tầng (mặc định chỉ quản trị hệ thống)" />;
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) && sp.month <= vnMonth() ? sp.month : vnMonth();
  let o: Overview;
  try {
    o = await api<Overview>(`/finops?month=${month}`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? String(e.message) : 'Không tải được chi phí hạ tầng'}</Alert>;
  }
  const canSnapshot = month === vnMonth() || month === vnMonth(-1);
  const hot = o.allocation.reduce((a, r) => a + Number(r.hotBytes), Number(o.shared.hotBytes));
  const cold = o.allocation.reduce((a, r) => a + Number(r.coldBytes), Number(o.shared.coldBytes));
  const saved = o.allocation.reduce((a, r) => a + Number(r.savedBytes), 0);
  const months = [0, -1, -2, -3, -4, -5].map((i) => vnMonth(i));
  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Chi phí hạ tầng" description="Chi phí máy chủ, lưu trữ, sao lưu theo tháng chia cho từng cơ sở; ảnh cũ tự nén, chứng từ cũ chuyển kho lạnh để kho tệp không phình mãi." />
      <div className="flex flex-wrap items-center gap-3">
        <nav aria-label="Chọn tháng" className="flex flex-wrap gap-2 text-sm">
          {months.map((m) => <Link key={m} href={`/admin/finops?month=${m}`} aria-current={m === month ? 'page' : undefined} className={ui.chip}>{fmtMonth(m)}</Link>)}
        </nav>
        <ExportButtons className="ml-auto" csv href={`/admin/finops/export?month=${month}`} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Tổng chi phí tháng" value={<Money value={o.totals.total} />} sub={<>Lưu trữ, sao lưu <Money value={o.totals.storage} /></>} />
        <Stat label="Chi phí mỗi phòng (cả chuỗi)" value={o.chainCostPerRoom === null ? '—' : <Money value={o.chainCostPerRoom} />} sub={`${o.rooms} phòng đang bán`} />
        <Stat label="Kho tệp" value={gb(hot + cold)} sub={`nóng ${gb(hot)}, lạnh ${gb(cold)}`} />
        <Stat label="Đã bớt nhờ nén ảnh" value={gb(saved)} sub={`cơ sở dữ liệu ${gb(o.databaseBytes)}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <section className="overflow-x-auto rounded-xl border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-3">
              <h2 className="text-sm font-medium">Chia cho từng cơ sở</h2>
              {canSnapshot && <SnapshotButton month={month} total={o.totals.total} />}
            </div>
            <table className="mt-2 w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium max-lg:min-w-[10rem]">Cơ sở</th><th className="px-3 py-2 text-right font-medium">Phòng</th><th className="px-3 py-2 text-right font-medium">Tệp (nóng / lạnh)</th><th className="px-3 py-2 text-right font-medium">Lưu trữ</th><th className="px-3 py-2 text-right font-medium">Máy chủ, khác</th><th className="px-3 py-2 text-right font-medium">Tổng</th><th className="px-3 py-2 text-right font-medium">Mỗi phòng</th></tr></thead>
              <tbody>
                {o.allocation.map((r) => (
                  <tr key={r.propertyId} className="border-t">
                    <td className="px-3 py-2">{r.name}<div className="text-xs text-muted-foreground">{r.files} tệp{Number(r.savedBytes) > 0 && `, đã bớt ${mb(r.savedBytes)}`}</div></td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.rooms}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{mb(r.hotBytes)} / {mb(r.coldBytes)}</td>
                    <td className="px-3 py-2 text-right"><Money value={r.storageCost} /></td>
                    <td className="px-3 py-2 text-right"><Money value={r.otherCost} /></td>
                    <td className="px-3 py-2 text-right font-medium"><Money value={r.cost} /></td>
                    <td className="px-3 py-2 text-right">{r.costPerRoom === null ? '—' : <Money value={r.costPerRoom} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 py-2 text-2xs text-muted-foreground">{o.snapshots.length ? `Đã chốt lúc ${fmtDateTime(o.snapshots[0].computedAt)}${o.snapshots[0].computedBy ? ` (${o.snapshots[0].computedBy})` : ''}; bảng trên là số tính lại theo hiện tại.` : 'Chưa chốt số tháng này.'} Phòng đang bán: không tính phòng nội bộ, phòng cha nguyên căn.</p>
          </section>

          <section className="overflow-x-auto rounded-xl border bg-card">
            <h2 className="px-3 pt-3 text-sm font-medium">Hoá đơn hạ tầng tháng {fmtMonth(month)}</h2>
            {o.costs.length === 0 ? <p className="p-3 text-sm text-muted-foreground">Chưa nhập chi phí nào cho tháng này.</p> : (
              <table className="mt-2 w-full text-sm">
                <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Loại</th><th className="px-3 py-2 font-medium">Nhà cung cấp</th><th className="px-3 py-2 text-right font-medium">Số tiền</th><th className="px-3 py-2 font-medium">Người nhập</th><th className="px-3 py-2"><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>
                  {o.costs.map((c) => (
                    <tr key={c.id} className={cn('border-t', c.voidedAt && 'text-muted-foreground line-through')}>
                      <td className="px-3 py-2">{CATEGORY_LABEL[c.category] ?? c.category}</td>
                      <td className="px-3 py-2">{c.vendor}{c.note && <div className="text-xs text-muted-foreground">{c.note}</div>}{c.voidReason && <div className="text-xs no-underline">Huỷ: {c.voidReason}</div>}</td>
                      <td className="px-3 py-2 text-right"><Money value={c.amount} /></td>
                      <td className="px-3 py-2 text-xs">{c.createdBy}<div className="text-muted-foreground">{fmtDateTime(c.createdAt)}</div></td>
                      <td className="px-3 py-2 text-right">{!c.voidedAt && <VoidCost id={c.id} label={`${CATEGORY_LABEL[c.category] ?? c.category} · ${c.vendor}`} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {o.history.length > 0 && (
            <section className="overflow-x-auto rounded-xl border bg-card">
              <h2 className="px-3 pt-3 text-sm font-medium">Các tháng đã chốt</h2>
              <table className="mt-2 w-full text-sm">
                <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Tháng</th><th className="px-3 py-2 text-right font-medium">Tổng chi phí</th><th className="px-3 py-2 text-right font-medium">Phòng</th><th className="px-3 py-2 text-right font-medium">Mỗi phòng</th><th className="px-3 py-2 text-right font-medium">Dung lượng tệp</th></tr></thead>
                <tbody>
                  {o.history.map((h) => (
                    <tr key={h.month} className="border-t">
                      <td className="px-3 py-2">{fmtMonth(h.month)}</td>
                      <td className="px-3 py-2 text-right"><Money value={h.cost} /></td>
                      <td className="px-3 py-2 text-right tabular-nums">{h.rooms}</td>
                      <td className="px-3 py-2 text-right">{h.costPerRoom === null ? '—' : <Money value={h.costPerRoom} />}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{gb(h.bytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <CostForm month={month} />
          <section className="space-y-2 rounded-xl border bg-card p-4 text-sm">
            <div className="font-medium">Vòng đời lưu trữ tệp</div>
            <ul className="space-y-1 text-xs text-muted-foreground">
              <li>Ảnh kiểm định thương hiệu, kiểm tra thiết bị cũ hơn {o.config.compressAfterDays} ngày: thu nhỏ còn cạnh dài {o.config.maxEdge}px, JPEG chất lượng {o.config.quality}.</li>
              <li>Biên bản nghiệm thu, ảnh mua hàng không hoá đơn, ảnh hư hỏng, hồ sơ sự cố, chứng từ môi trường cũ hơn {o.config.coldAfterDays} ngày: chuyển nguyên vẹn sang kho lạnh, không nén.</li>
              <li>Ảnh phòng, ảnh đại diện cho web đặt phòng luôn ở kho nóng.</li>
            </ul>
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">Chờ nén {o.pending.compress} ({mb(o.pending.compressBytes)})</Badge>
              <Badge variant="secondary">Chờ chuyển lạnh {o.pending.cold} ({mb(o.pending.coldBytes)})</Badge>
            </div>
            {!o.config.coldEnabled && <Alert>Chưa cấu hình kho lạnh (MEDIA_COLD_DIR): chứng từ cũ vẫn ở kho nóng. Cần gắn ổ lưu trữ rẻ hoặc bucket vào máy chủ rồi đặt biến này.</Alert>}
            <RunTierButton pending={`${o.pending.compress} ảnh chờ nén, ${o.pending.cold} tệp chờ chuyển kho lạnh`} />
            <p className="text-2xs text-muted-foreground">{o.config.intervalMs > 0 ? `Tự chạy mỗi ${Math.round(o.config.intervalMs / 3600000)} giờ.` : 'Chưa bật chạy tự động: chỉ chạy khi bấm "Chạy ngay". Bật bằng STORAGE_TIER_INTERVAL_MS.'}</p>
          </section>
          {o.runs.length > 0 && (
            <section className="space-y-1 rounded-xl border bg-card p-4 text-xs">
              <div className="text-sm font-medium">Các lượt gần đây</div>
              <ul className="divide-y">
                {o.runs.map((r) => (
                  <li key={r.id} className="py-1.5">
                    <div className="flex justify-between gap-2"><span>{fmtDateTime(r.startedAt)}</span><span className="text-muted-foreground">{r.actor}</span></div>
                    <div className="text-muted-foreground">Nén {r.compressed} (bớt {mb(r.savedBytes)}), chuyển lạnh {r.movedCold} ({mb(r.coldBytes)}){r.errors > 0 && <span className="text-destructive">, lỗi {r.errors}</span>}{r.note && `. ${r.note}`}</div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="text-2xs text-muted-foreground">Số tiền là chi phí thực trả (gồm VAT không khấu trừ). Chỉ để quản trị theo dõi, không ghi sổ kế toán.</p>
        </div>
      </div>
    </div>
  );
}
