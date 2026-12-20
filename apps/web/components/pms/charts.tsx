import { dm, dmHeader, weekday } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Biểu đồ dùng chung cho trang tổng quan. Vẽ bằng HTML/CSS (không thư viện), chạy được ở server component.
 * Quy ước (docs/DESIGN.md + dataviz): một màu cho một đại lượng (màu cơ sở), cột mảnh bo 4px ở đầu dữ liệu,
 * khe 2px giữa các cột, lưới nhạt, chữ dùng màu chữ (không dùng màu cột), di chuột/chạm để xem số chi tiết.
 */

export type DayBar = { date: string; value: number; label: string; detail?: string };

/** Cột công suất theo ngày (0–100%). `fill` là lớp nền màu cơ sở, ví dụ bg-property-garden. */
export function OccupancyBars({ data, fill, today, height = 160, bare, className }: { data: DayBar[]; fill: string; today?: string; height?: number; bare?: boolean; className?: string }) {
  const every = data.length > 31 ? 14 : 7;
  return (
    <figure className={cn('w-full', className)}>
      <div className="relative" style={{ height }}>
        {(bare ? [] : [100, 75, 50, 25]).map((g) => (
          <div key={g} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-border" style={{ bottom: `${g}%` }}>
            <span className="absolute -top-2 right-0 bg-card pl-1 text-2xs tabular-nums text-muted-foreground">{g}%</span>
          </div>
        ))}
        <div className={cn('absolute inset-0 flex items-end gap-[2px] border-b border-border', !bare && 'right-9')}>
          {data.map((d) => (
            <div key={d.date} className="group relative flex h-full flex-1 items-end" tabIndex={0} role="img" aria-label={`${dm(d.date)}: ${d.label}`}>
              <div className={cn('w-full rounded-t-[4px] transition-opacity group-hover:opacity-80', fill, d.date === today ? 'opacity-100' : 'opacity-85')} style={{ height: `${Math.max(d.value, d.value > 0 ? 1.5 : 0)}%` }} />
              <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 hidden w-max -translate-x-1/2 rounded-md border bg-popover px-2 py-1 text-xs shadow-float group-hover:block group-focus:block">
                <div className="font-medium">{weekday(d.date)} {dm(d.date)}</div>
                <div className="tabular-nums">{d.label}</div>
                {d.detail && <div className="tabular-nums text-muted-foreground">{d.detail}</div>}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className={cn('mt-1 flex gap-[2px] text-2xs text-muted-foreground', !bare && 'mr-9', bare && 'sr-only')}>
        {data.map((d, i) => (
          <div key={d.date} className={cn('flex-1 overflow-visible whitespace-nowrap tabular-nums', d.date === today && 'font-semibold text-foreground')}>
            {i % every === 0 ? dmHeader(d.date) : ''}
          </div>
        ))}
      </div>
    </figure>
  );
}

/** Thanh ngang xếp hạng (nguồn khách, hạng phòng): nhãn, thanh tỉ lệ với giá trị lớn nhất, số bên phải. */
export function RankBars({ rows, fill, className }: { rows: { key: string; label: string; value: number; display: string; sub?: string }[]; fill: string; className?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className={cn('space-y-3', className)}>
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{r.label}</span>
            <span className="shrink-0 tabular-nums font-medium">{r.display}</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <div className="h-2 flex-1 rounded-full bg-muted">
              <div className={cn('h-2 rounded-full', fill)} style={{ width: `${(r.value / max) * 100}%` }} />
            </div>
            {r.sub && <span className="w-24 shrink-0 text-right text-2xs tabular-nums text-muted-foreground">{r.sub}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Vòng công suất: một số lớn ở giữa, vòng tô theo phần trăm. */
export function OccupancyRing({ value, stroke, size = 88, label }: { value: number; stroke: string; size?: number; label?: string }) {
  const r = 40;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${label ?? 'Công suất'} ${value}%`}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="10" className="stroke-muted" />
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="10" strokeLinecap="round" className={stroke} strokeDasharray={`${(Math.min(value, 100) / 100) * c} ${c}`} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className="text-lg font-semibold tabular-nums">{Math.round(value)}%</span>
      </div>
    </div>
  );
}
