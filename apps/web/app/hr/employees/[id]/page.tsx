import Link from 'next/link';
import { deptName, levelLabel } from '@lc/shared';
import type { EmployeeProfile, LeaveBalance, Me } from '@/lib/api';
import { api, apiOr404 } from '@/lib/server-api';
import { Money, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { dmy } from '@/lib/format';
import { CONTRACT_VI, vnToday } from '../../labels';
import { ContractDialog, EndContractButton, ProfileForm } from '../../hr-client';
import { ui } from '@/lib/ui';

/** Hồ sơ nhân viên: thông tin cá nhân (nhạy cảm), hợp đồng, phép năm */
export default async function EmployeePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const [me, emp] = await Promise.all([api<Me>('/auth/me'), apiOr404<EmployeeProfile>(`/employees/${params.id}/profile`)]);
  const today = vnToday();
  const balance = await api<LeaveBalance>(`/employees/${params.id}/leave-balance?year=${today.slice(0, 4)}`).catch(() => null);
  const canEdit = me.roles.some((r) => r.role === 'ADMIN' || (['MANAGER', 'HR'].includes(r.role) && (r.propertyId === null || r.propertyId === emp.propertyId)));
  const active = emp.contracts.find((c) => c.status === 'ACTIVE');
  return (
    <div className="space-y-6">
      <PageHeader title={emp.fullName} description={`${emp.code} · ${emp.orgUnit === 'HQ' ? 'Văn phòng điều hành · ' : ''}${deptName(emp.department)} · ${levelLabel(emp.orgUnit, emp.orgLevel)} · ${emp.position} · vào làm ${dmy(emp.startDate)}`} actions={<Link className={ui.link} href={`/hr?tab=staff&property=${emp.propertyId}`}>Danh sách nhân viên</Link>} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Lương cơ bản" value={active ? <Money value={active.baseSalary} /> : 'Chưa có hợp đồng'} sub={active ? CONTRACT_VI[active.type] : undefined} />
        <Stat label="Lương đóng BHXH" value={active ? <Money value={active.insuranceSalary} /> : '–'} />
        <Stat label={`Phép năm ${today.slice(0, 4)}`} value={balance ? `${balance.remaining} / ${balance.entitled}` : '–'} sub={balance ? `đã nghỉ ${balance.used}, chờ duyệt ${balance.pending}` : undefined} />
        <Stat label="Người phụ thuộc" value={emp.dependents} />
      </div>
      <section className="space-y-3">
        <h2 className="font-semibold">Thông tin cá nhân</h2>
        <p className="text-sm text-muted-foreground">Dữ liệu cá nhân chỉ nhân sự, quản lý, kế toán xem được; mọi lần sửa đều ghi nhật ký.</p>
        <ProfileForm emp={emp} canEdit={canEdit} />
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="font-semibold">Hợp đồng lao động</h2>{canEdit && <ContractDialog employeeId={emp.id} />}</div>
        <Table>
          <TableHeader><TableRow><TableHead>Số</TableHead><TableHead>Loại</TableHead><TableHead>Thời hạn</TableHead><TableHead className="text-right">Lương cơ bản</TableHead><TableHead className="text-right">Lương BHXH</TableHead><TableHead>Phụ cấp</TableHead><TableHead>Trạng thái</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {emp.contracts.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="font-medium max-lg:whitespace-nowrap">{c.contractNo}</TableCell>
                <TableCell className="max-lg:whitespace-nowrap">{CONTRACT_VI[c.type]}</TableCell>
                <TableCell className="whitespace-nowrap">{dmy(c.startDate)} – {c.endDate ? dmy(c.endDate) : 'không thời hạn'}</TableCell>
                <TableCell className="text-right"><Money value={c.baseSalary} /></TableCell>
                <TableCell className="text-right"><Money value={c.insuranceSalary} /></TableCell>
                <TableCell className="max-lg:min-w-[13rem] text-sm">{c.allowances.map((a) => <div key={a.code}>{a.name} <Money value={a.amount} />{a.taxable ? '' : ' (không chịu thuế)'}</div>)}</TableCell>
                <TableCell><Badge variant={c.status === 'ACTIVE' ? 'default' : 'outline'}>{c.status === 'ACTIVE' ? 'Hiệu lực' : 'Đã kết thúc'}</Badge></TableCell>
                <TableCell className="text-right">{canEdit && c.status === 'ACTIVE' && <EndContractButton id={c.id} today={today} />}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
