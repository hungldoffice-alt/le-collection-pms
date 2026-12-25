import { DateInput } from '@/components/pms/date-input';
import { hasRooms } from '@lc/shared';
import type { Me, Property, ResidenceReport } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { ResidenceBoard } from './residence-client';

/** Khai báo lưu trú: danh sách người ở theo ngày, nhập giấy tờ, xuất file và đánh dấu đã khai báo với công an. */
export default async function ResidencePage(props0: { searchParams: Promise<{ property?: string; date?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id && ['MANAGER', 'FRONT_OFFICE'].includes(r.role))));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <p>Chỉ lễ tân và quản lý xem được phần này.</p>;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date ?? '') ? (searchParams.date as string) : prop.businessDate.slice(0, 10);
  const rep = await api<ResidenceReport>(`/properties/${prop.id}/residence?date=${date}`);
  const s = rep.summary;
  const dl = (kind: string, pending = false) => `/residence/export.csv?property=${prop.id}&date=${date}&kind=${kind}${pending ? '&pending=1' : ''}`;

  return (
    <div className="space-y-4">
      <PropertyChips items={allowed} active={prop.id} href={(id) => `/residence?property=${id}`} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Khai báo lưu trú</h1>
          <p className="text-sm text-muted-foreground">Khách đang ở đêm {date.split('-').reverse().join('/')} · ngày kinh doanh {prop.businessDate.slice(0, 10).split('-').reverse().join('/')}</p>
        </div>
        <form className="flex items-center gap-2 text-sm">
          <input type="hidden" name="property" value={prop.id} />
          <DateInput aria-label="Ngày khai báo" name="date" defaultValue={date} className="rounded-md border border-border px-3 py-1.5" />
          <button className="rounded-md border border-border px-3 py-1.5">Xem</button>
        </form>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
        {[
          ['Khách ở đêm này', s.people + rep.stays.reduce((n, x) => n + x.short, 0), ''],
          ['Đã khai báo', s.declared, 'text-success'],
          ['Đã xuất file, chưa khai', s.exported ?? 0, s.exported ? 'text-warning' : ''],
          ['Sẵn sàng khai', s.ready, 'text-info'],
          ['Thiếu giấy tờ', s.incomplete, s.incomplete ? 'text-destructive' : ''],
          ['Khách nước ngoài', s.foreign, ''],
        ].map(([k, v, c]) => (
          <div key={k as string} className="rounded-lg bg-muted p-3">
            <div className="text-xs text-muted-foreground">{k}</div>
            <div className={cn('text-2xl font-semibold', c as string)}>{v}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <a href={dl('VN', true)} className="rounded-md bg-brand px-3 py-1.5 font-medium text-brand-fg">File khách Việt Nam (chưa khai)</a>
        <a href={dl('FOREIGN', true)} className="rounded-md bg-brand px-3 py-1.5 font-medium text-brand-fg">File khách nước ngoài NA17 (chưa khai)</a>
        <a href={dl('VN')} className="rounded-md border border-border px-3 py-1.5">Toàn bộ khách Việt Nam</a>
        <a href={dl('FOREIGN')} className="rounded-md border border-border px-3 py-1.5">Toàn bộ khách nước ngoài</a>
      </div>
      <p className="text-xs text-muted-foreground">
        Theo Luật Cư trú, khách đến trước 23 giờ phải được thông báo lưu trú trước 23 giờ cùng ngày; đến sau 23 giờ thì trước 8 giờ sáng hôm sau. Khách nước ngoài khai báo tạm trú trong 12 giờ (24 giờ ở vùng sâu, xa).
        File chỉ gồm người đủ thông tin; khai trên cổng của Bộ Công an rồi bấm &quot;Đánh dấu đã khai báo&quot;. Người đã có trong file chuyển sang &quot;đã xuất file&quot; cho tới khi đánh dấu.
        21:30 mỗi tối hệ thống nhắc lễ tân các khách đang ở chưa khai báo.
      </p>
      <ResidenceBoard report={rep} />
    </div>
  );
}
