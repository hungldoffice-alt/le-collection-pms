import type { Me, Property, PropertySettings } from '@/lib/api';
import { api } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { BrandLogo, hasOwnLogo } from '@/components/pms/brand';
import { PageHeader } from '@/components/pms/layout';
import { CompanyForm, SeriesForm } from '../../invoices/invoices-client';
import type { Company, Series } from '../../invoices/types';
import { PropertyDialog } from './property-client';
import { AssignOrganization, OrganizationDialog, type OrgList } from './organizations';
import { ApplyBlueprintDialog, NewPropertyDialog, PropertyStatusActions } from './new-property';
import { PROPERTY_KINDS, PROPERTY_STATUS } from '@lc/shared';
import { cn } from '@/lib/utils';

const KIND_VI: Record<string, string> = PROPERTY_KINDS;
const STATUS_TONE: Record<string, string> = { SETUP: 'bg-warning/10 text-warning', ACTIVE: 'bg-success/10 text-success', SUSPENDED: 'bg-muted text-muted-foreground', CLOSED: 'bg-destructive/10 text-destructive' };

/** Doanh nghiệp (Opera Property Configuration / Smile Hotel Information): pháp nhân, cơ sở, phí phục vụ, thuế, ký hiệu hoá đơn */
export default async function CompanyPage() {
  const me = await api<Me>('/auth/me');
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const chainAdmin = me.roles.some((r) => r.role === 'ADMIN' && r.propertyId === null);
  const finance = isAdmin || me.roles.some((r) => r.role === 'MANAGER' || r.role === 'ACCOUNTANT');
  const [company, props, all, series, orgs] = await Promise.all([
    api<Company | null>('/company'),
    api<PropertySettings[]>('/config/properties'),
    api<Property[]>('/properties'),
    finance ? api<Series[]>('/einvoice-series').catch(() => [] as Series[]) : Promise.resolve([] as Series[]),
    finance ? api<OrgList>('/config/organizations').catch(() => null) : Promise.resolve(null),
  ]);
  const orgOf = (pid: string) => orgs?.organizations.find((o) => o.properties.some((p) => p.id === pid)) ?? null;
  const names = Object.fromEntries(all.map((p) => [p.id, p.name]));
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex items-center gap-4"><BrandLogo className="w-20 shrink-0" name="Le Collection" /><div className="min-w-0 flex-1"><PageHeader title="Công ty, cơ sở, thuế" description="Mặc định một pháp nhân cho cả chuỗi. Thuê thêm khách sạn, nhà hàng, spa thì thêm cơ sở ở đây; mỗi cơ sở có phí phục vụ, thuế mặc định và ký hiệu hoá đơn riêng." /></div></div>
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Cơ sở ({props.filter((p) => p.status !== 'CLOSED').length} đang dùng)</h2>
          {chainAdmin && <NewPropertyDialog templates={props} />}
        </div>
        <div className="overflow-x-auto rounded-xl border bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
              <tr><th className="px-3 py-2">Logo</th><th className="px-3 py-2">Mã</th><th className="max-lg:min-w-[14rem] px-3 py-2">Tên, địa chỉ</th><th className="px-3 py-2">Loại, trạng thái</th><th className="px-3 py-2 text-right">Phí phục vụ</th><th className="px-3 py-2 text-right">VAT mặc định</th><th className="px-3 py-2">Ngày kinh doanh</th><th className="px-3 py-2"><span className="sr-only">Thao tác</span></th></tr>
            </thead>
            <tbody className="divide-y">
              {props.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2"><BrandLogo propertyId={p.id} name={p.name} className="w-14 rounded-md" />{!hasOwnLogo(p.id) && <div className="mt-0.5 text-2xs text-muted-foreground">Logo chung</div>}</td>
                  <td className="px-3 py-2 font-mono text-xs">{p.id}</td>
                  <td className="px-3 py-2"><div className="font-medium">{p.name}</div><div className="text-xs text-muted-foreground">{p.address ?? 'Chưa có địa chỉ'}</div></td>
                  <td className="px-3 py-2">{KIND_VI[p.kind] ?? p.kind}<div><span className={cn('mt-1 inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-2xs font-medium', STATUS_TONE[p.status])}>{PROPERTY_STATUS[p.status] ?? p.status}</span></div></td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.serviceChargeBp / 100}%</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.effectiveVatBp / 100}%{p.effectiveVatBp !== p.defaultVatBp && <div className="text-2xs text-muted-foreground">Hết hạn giảm thuế</div>}</td>
                  <td className="px-3 py-2 tabular-nums">{p.businessDate.slice(0, 10).split('-').reverse().join('/')}</td>
                  <td className="px-3 py-2 text-right"><span className="inline-flex flex-wrap justify-end gap-1">{p.status !== 'CLOSED' && hasPermAt(me, 'SYS.CONFIG.COMPANY', p.id) && <PropertyDialog p={p} />}{chainAdmin && p.status === 'SETUP' && <ApplyBlueprintDialog p={p} templates={props} />}{chainAdmin && <PropertyStatusActions p={p} />}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Ngày kinh doanh chỉ chuyển khi chạy kiểm toán đêm. Cơ sở mới ở trạng thái Đang thiết lập: gán chức danh cho nhân viên tại cơ sở đó, kiểm tra phòng và giá ở Cấu hình phòng, rồi bấm Kích hoạt. Giờ nhận, trả phòng theo cơ sở sẽ bổ sung sau.</p>
      </section>
      {orgs && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Pháp nhân theo cơ sở</h2>
            {chainAdmin && <OrganizationDialog />}
          </div>
          <p className="text-sm text-muted-foreground">Mặc định mọi cơ sở thuộc công ty chính {orgs.company.name}{orgs.company.taxCode ? ` (MST ${orgs.company.taxCode})` : ''}. Chỉ gắn pháp nhân riêng khi cơ sở thuộc công ty khác: bản in, file tải về, VietQR và hoá đơn của cơ sở đó dùng thông tin pháp nhân riêng.</p>
          {orgs.organizations.length > 0 && (
            <ul className="divide-y rounded-xl border bg-card text-sm">
              {orgs.organizations.map((o) => (
                <li key={o.id} className="flex flex-wrap items-start justify-between gap-2 p-3">
                  <div><div className="font-medium">{o.name}{!o.isActive && ' (ngừng)'}</div><div className="text-xs text-muted-foreground">MST {o.taxCode} · {o.address}</div><div className="text-xs text-muted-foreground">{o.properties.length ? o.properties.map((p) => p.name).join(', ') : 'Chưa gắn cơ sở'}{o.bankAccountNo ? '' : ' · chưa có tài khoản nhận tiền'}{o.einvoiceReady ? '' : ' · chưa bật hoá đơn điện tử'}</div></div>
                  {chainAdmin && <OrganizationDialog org={o} />}
                </li>
              ))}
            </ul>
          )}
          {chainAdmin && orgs.organizations.length > 0 && (
            <div className="space-y-2 rounded-xl border bg-card p-3 text-sm">
              {props.filter((p) => p.status !== 'CLOSED').map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{p.name}</span><AssignOrganization propertyId={p.id} current={orgOf(p.id)?.id ?? null} orgs={orgs.organizations} /></div>
              ))}
            </div>
          )}
        </section>
      )}
      <div id="series" className="grid gap-4 lg:grid-cols-2">
        <CompanyForm company={company} editable={isAdmin} />
        {finance && <SeriesForm series={series} names={names} />}
      </div>
    </div>
  );
}
