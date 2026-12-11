import type { Me, Property, PropertySettings } from '@/lib/api';
import { api } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { PageHeader } from '@/components/pms/layout';
import { CompanyForm, SeriesForm } from '../../invoices/invoices-client';
import type { Company, Series } from '../../invoices/types';
import { PropertyDialog } from './property-client';

const KIND_VI: Record<string, string> = { HOTEL: 'Khách sạn', RESORT: 'Khu nghỉ dưỡng', VILLA: 'Biệt thự', GLAMPING: 'Glamping', SPA: 'Spa' };

/** Doanh nghiệp (Opera Property Configuration / Smile Hotel Information): pháp nhân, cơ sở, phí phục vụ, thuế, ký hiệu hoá đơn */
export default async function CompanyPage() {
  const me = await api<Me>('/auth/me');
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const finance = isAdmin || me.roles.some((r) => r.role === 'MANAGER' || r.role === 'ACCOUNTANT');
  const [company, props, all, series] = await Promise.all([
    api<Company | null>('/company'),
    api<PropertySettings[]>('/config/properties'),
    api<Property[]>('/properties'),
    finance ? api<Series[]>('/einvoice-series').catch(() => [] as Series[]) : Promise.resolve([] as Series[]),
  ]);
  const names = Object.fromEntries(all.map((p) => [p.id, p.name]));
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Công ty, cơ sở, thuế" description="Một pháp nhân cho cả chuỗi. Mỗi cơ sở có phí phục vụ, thuế mặc định và ký hiệu hoá đơn riêng." />
      <section className="space-y-2">
        <h2 className="text-base font-semibold">Cơ sở</h2>
        <div className="overflow-x-auto rounded-xl border bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
              <tr><th className="px-3 py-2">Mã</th><th className="px-3 py-2">Tên, địa chỉ</th><th className="px-3 py-2">Loại</th><th className="px-3 py-2 text-right">Phí phục vụ</th><th className="px-3 py-2 text-right">VAT mặc định</th><th className="px-3 py-2">Ngày kinh doanh</th><th className="px-3 py-2" /></tr>
            </thead>
            <tbody className="divide-y">
              {props.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2 font-mono text-xs">{p.id}</td>
                  <td className="px-3 py-2"><div className="font-medium">{p.name}</div><div className="text-xs text-muted-foreground">{p.address ?? 'Chưa có địa chỉ'}</div></td>
                  <td className="px-3 py-2">{KIND_VI[p.kind] ?? p.kind}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.serviceChargeBp / 100}%</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.defaultVatBp / 100}%</td>
                  <td className="px-3 py-2 tabular-nums">{p.businessDate.slice(0, 10).split('-').reverse().join('/')}</td>
                  <td className="px-3 py-2 text-right">{hasPermAt(me, 'SYS.CONFIG.COMPANY', p.id) && <PropertyDialog p={p} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Ngày kinh doanh chỉ chuyển khi chạy kiểm toán đêm. Giờ nhận, trả phòng theo cơ sở sẽ bổ sung sau.</p>
      </section>
      <div id="series" className="grid gap-4 lg:grid-cols-2">
        <CompanyForm company={company} editable={isAdmin} />
        {finance && <SeriesForm series={series} names={names} />}
      </div>
    </div>
  );
}
