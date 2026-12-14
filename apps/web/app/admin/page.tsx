import Link from 'next/link';
import { BadgePercent, EyeOff, BedDouble, Building2, CalendarCog, DatabaseBackup, KeyRound, Lock, Mail, ReceiptText, ScrollText, ShieldCheck, Tags, UserCog, UtensilsCrossed, Flower2, ArrowLeftRight, Megaphone, type LucideIcon } from 'lucide-react';
import type { AuditLogPage, Me, UserRow } from '@/lib/api';
import { api } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { PageHeader } from '@/components/pms/layout';
import { cn } from '@/lib/utils';

interface Entry {
  href?: string;
  title: string;
  desc: string;
  icon: LucideIcon;
  show: boolean;
  /** Màn hình nằm ở phân hệ nghiệp vụ, trang này chỉ dẫn tới */
  elsewhere?: string;
}

/**
 * Tổng quan quản trị (Opera Configuration / Smile Hotel Config): một nơi cho mọi thiết lập, chia 5 nhóm.
 * Màn hình nào thuộc phân hệ nghiệp vụ thì vẫn ở đó (nhân viên không đổi thói quen), trang này dẫn tới đúng chỗ.
 */
export default async function AdminHome() {
  const me = await api<Me>('/auth/me');
  const role = (...r: string[]) => me.roles.some((x) => x.role === 'ADMIN' || r.includes(x.role));
  const perm = (c: string) => hasPermAt(me, c);
  const canUsers = perm('SYS.USER');
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
  const [users, failed] = await Promise.all([
    canUsers ? api<UserRow[]>('/users').catch(() => null) : Promise.resolve(null),
    role('MANAGER') ? api<AuditLogPage>(`/audit-logs?action=auth.login_failed&from=${since}`).catch(() => null) : Promise.resolve(null),
  ]);

  const groups: { title: string; desc: string; items: Entry[] }[] = [
    {
      title: 'Người dùng và bảo mật',
      desc: 'Ai được vào hệ thống và được làm gì',
      items: [
        { href: '/admin/users', title: 'Tài khoản', desc: 'Tạo, khoá, mở khoá, gán chức danh theo cơ sở', icon: UserCog, show: canUsers },
        { href: '/admin/positions', title: 'Chức danh, phân quyền', desc: 'Bộ Smile đầy đủ hoặc bộ gọn kiêm nhiệm, ma trận quyền', icon: KeyRound, show: canUsers },
        { href: '/admin/pii-policy', title: 'Chính sách che dữ liệu cá nhân', desc: 'Ai thấy đầy đủ số CCCD, hộ chiếu, ai chỉ thấy 4 số cuối', icon: EyeOff, show: canUsers || role('MANAGER') },
        { title: 'Chính sách mật khẩu, phiên đăng nhập', desc: 'Độ dài mật khẩu, khoá sau nhiều lần sai, thời gian hết phiên', icon: Lock, show: canUsers, elsewhere: 'Sắp có' },
      ],
    },
    {
      title: 'Doanh nghiệp',
      desc: 'Pháp nhân, cơ sở, thuế và tiền tệ',
      items: [
        { href: '/admin/company', title: 'Công ty, cơ sở, thuế', desc: 'Thông tin công ty, thêm cơ sở mới, phí phục vụ, thuế GTGT mặc định', icon: Building2, show: role('MANAGER', 'ACCOUNTANT') },
        { href: '/admin/company#series', title: 'Ký hiệu hoá đơn điện tử', desc: 'Mẫu số, ký hiệu theo từng cơ sở', icon: ReceiptText, show: role('MANAGER', 'ACCOUNTANT') },
        { href: '/rates?tab=fx', title: 'Tỷ giá ngoại tệ', desc: 'Tỷ giá theo ngày dùng khi thu ngoại tệ', icon: ArrowLeftRight, show: role('MANAGER', 'ACCOUNTANT'), elsewhere: 'Giá, gói' },
        { href: '/accounting', title: 'Hệ thống tài khoản, kỳ kế toán', desc: 'Tài khoản TT99, khoá sổ kỳ', icon: BadgePercent, show: role('ACCOUNTANT'), elsewhere: 'Kế toán' },
      ],
    },
    {
      title: 'Lưu trú và kinh doanh',
      desc: 'Danh mục dùng khi đặt phòng, bán phòng',
      items: [
        { href: '/admin/config', title: 'Hạng phòng, phòng', desc: 'Giá công bố, sức chứa, giường phụ, số phòng', icon: BedDouble, show: role('MANAGER') },
        { href: '/rates', title: 'Mã giá, gói, dịch vụ', desc: 'Mã giá, chính sách huỷ, gói dịch vụ kèm', icon: Tags, show: role('MANAGER', 'SALES'), elsewhere: 'Kinh doanh' },
        { href: '/revenue', title: 'Lịch giá, giới hạn bán', desc: 'Giá theo ngày, ở tối thiểu, đóng bán', icon: CalendarCog, show: role('MANAGER', 'SALES'), elsewhere: 'Kinh doanh' },
        { href: '/sales?tab=sources', title: 'Nguồn khách, phân khúc', desc: 'Kênh bán (OTA, trực tiếp, đại lý) và phân khúc thị trường', icon: Megaphone, show: role('MANAGER', 'SALES'), elsewhere: 'Kinh doanh' },
      ],
    },
    {
      title: 'Dịch vụ và liên lạc',
      desc: 'Danh mục nhà hàng, spa và mẫu gửi khách',
      items: [
        { href: '/fnb', title: 'Điểm bán, thực đơn', desc: 'Nhà hàng, bar, món, giá, khu chế biến', icon: UtensilsCrossed, show: role('MANAGER'), elsewhere: 'Nhà hàng, spa' },
        { href: '/spa', title: 'Dịch vụ spa', desc: 'Liệu trình, kỹ thuật viên, phòng trị liệu', icon: Flower2, show: role('MANAGER'), elsewhere: 'Nhà hàng, spa' },
        { href: '/messages?tab=templates', title: 'Mẫu tin nhắn, email', desc: 'Xác nhận đặt phòng, chào đón, khảo sát sau lưu trú', icon: Mail, show: role('MANAGER'), elsewhere: 'Lễ tân' },
      ],
    },
    {
      title: 'Giám sát và tuân thủ',
      desc: 'Truy vết thao tác, dữ liệu cá nhân, an toàn dữ liệu',
      items: [
        { href: '/admin/audit', title: 'Nhật ký hệ thống', desc: 'Ai làm gì, khi nào, trên đối tượng nào', icon: ScrollText, show: role('MANAGER') },
        { href: '/privacy', title: 'Dữ liệu khách', desc: 'Ẩn danh, xoá theo Luật bảo vệ dữ liệu cá nhân', icon: ShieldCheck, show: role('MANAGER') },
        { title: 'Sao lưu, tình trạng hệ thống', desc: 'Lần sao lưu gần nhất, phiên bản, dịch vụ đang chạy', icon: DatabaseBackup, show: role('MANAGER'), elsewhere: 'Sắp có' },
      ],
    },
  ];

  const active = users?.filter((u) => u.isActive).length;
  const locked = users?.filter((u) => !u.isActive).length;
  const stats = [
    users && { label: 'Tài khoản đang dùng', value: String(active), href: '/admin/users' },
    users && { label: 'Tài khoản đã khoá', value: String(locked), href: '/admin/users' },
    failed && { label: 'Đăng nhập sai từ hôm qua', value: String(failed.total), href: `/admin/audit?action=auth.login_failed&from=${since}`, warn: failed.total >= 5 },
  ].filter(Boolean) as { label: string; value: string; href: string; warn?: boolean }[];

  return (
    <div className="space-y-6">
      <PageHeader title="Quản trị hệ thống" description="Mọi thiết lập của chuỗi ở một nơi. Mục có nhãn phân hệ mở màn hình ở phân hệ đó." />
      {stats.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-3">
          {stats.map((s) => (
            <Link key={s.label} href={s.href} className="rounded-xl border bg-card p-4 shadow-card hover:border-primary/40">
              <div className={cn('text-2xl font-semibold tabular-nums', s.warn && 'text-destructive')}>{s.value}</div>
              <div className="text-sm text-muted-foreground">{s.label}</div>
            </Link>
          ))}
        </div>
      )}
      {groups.map((g) => {
        const items = g.items.filter((i) => i.show);
        if (!items.length) return null;
        return (
          <section key={g.title} className="space-y-2">
            <div>
              <h2 className="text-base font-semibold">{g.title}</h2>
              <p className="text-sm text-muted-foreground">{g.desc}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((i) => {
                const body = (
                  <>
                    <i.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 font-medium">
                        {i.title}
                        {i.elsewhere && <span className={cn('rounded-pill px-2 py-0.5 text-2xs font-normal', i.href ? 'bg-muted text-muted-foreground' : 'bg-warning/10 text-warning')}>{i.elsewhere}</span>}
                      </span>
                      <span className="block text-sm text-muted-foreground">{i.desc}</span>
                    </span>
                  </>
                );
                return i.href ? (
                  <Link key={i.title} href={i.href} className="flex min-h-touch gap-3 rounded-xl border bg-card p-4 shadow-card transition-colors hover:border-primary/40 hover:bg-accent/40">{body}</Link>
                ) : (
                  <div key={i.title} className="flex gap-3 rounded-xl border border-dashed bg-card/60 p-4" aria-disabled>{body}</div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
