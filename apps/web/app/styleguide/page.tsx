import { BRAND_SECONDARY, TRI_COLOR_MARK, UNIT_BRANDS } from '@lc/shared';
import { Plus, Save } from 'lucide-react';
import { BrandLogo, BrandMark, UnitMark } from '@/components/pms/brand';
import { ActionBar, EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { PROPERTIES, PropertyTag } from '@/components/pms/property';
import { ROOM_STATUS, RoomStatusBadge, StatusBadge } from '@/components/pms/status';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, NativeSelect } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { DemoInteractive } from './interactive';

const CORE = [
  ['Teal #0A4C4B', 'primary', 'Màu chủ đạo (60%): nút chính, thanh đầu trang, liên kết', 'bg-primary text-primary-foreground'],
  ['Ngà #F4EEDF', 'secondary', 'Nền giấy (25%): nền phụ, ngày cuối tuần, vùng nhóm', 'bg-secondary text-secondary-foreground'],
  ['Teal nhạt', 'accent', 'Hover, mục đang chọn trong menu', 'bg-accent text-accent-foreground'],
  ['Vàng #C9A24A', 'gold', 'Điểm nhấn (10%): VIP, ưu tiên. Không làm nền lớn', 'bg-gold text-ink'],
  ['Nền', 'background', 'Nền trang, ngà rất nhạt để dịu mắt khi trực đêm', 'bg-background text-foreground border'],
  ['Mực #1E2A2A', 'foreground', 'Chữ nội dung (5%) trên nền sáng', 'bg-ink text-ivory'],
] as const;
const SEMANTIC = [
  ['success', 'Thành công, đã thu, đã kiểm', 'bg-success text-success-foreground'],
  ['warning', 'Cần chú ý, chờ xử lý', 'bg-warning text-warning-foreground'],
  ['destructive', 'Lỗi, huỷ, quá hạn, không hoàn tác', 'bg-destructive text-destructive-foreground'],
  ['info', 'Thông tin, đã xác nhận', 'bg-info text-info-foreground'],
] as const;
const TYPE = [
  ['text-3xl font-display font-semibold', 'Montserrat SemiBold 30/36 · tiêu đề trang', 'Le Garden Resort & Spa Phú Quốc'],
  ['text-xl font-display font-semibold', 'Montserrat SemiBold 20/28 · tiêu đề khối', 'Phòng trống tối nay'],
  ['text-xs font-medium uppercase tracking-[0.09em] text-muted-foreground', 'Montserrat Medium, giãn 9% · nhãn', 'Ngày kinh doanh'],
  ['text-sm', 'Montserrat Regular 14 · nội dung, bảng', 'Khách đến lúc 14:00, đã đặt cọc qua VietQR.'],
  ['text-base font-bold tabular-nums', 'Montserrat Bold · số điện thoại', '+84 792 932 666'],
  ['text-2xl font-semibold tabular-nums', 'Số liệu · chữ số đều', '12.450.000'],
] as const;

/** Chuẩn chuyển động 21/12 (tailwind.config.ts transitionDuration). */
const MOTION = [
  { cls: 'duration-fast', ms: '140 ms', use: 'Rê chuột, bấm nút, đổi tab, mở nhóm menu (mặc định của transition-*)', demo: 'Nút' },
  { cls: 'duration-overlay', ms: '220 ms', use: 'Hộp thoại, sheet đáy, ngăn kéo, menu thả: lúc hiện ra', demo: 'Lớp nổi vào' },
  { cls: 'duration-exit', ms: '160 ms', use: 'Lớp nổi đóng lại (đường cong ease-exit, nhanh hơn lúc vào)', demo: 'Lớp nổi ra' },
] as const;

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        {description && <p className="max-w-prose text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** Quy chuẩn giao diện sống: mọi token và component dùng trong PMS, hiển thị đúng như trên màn hình thật. */
export default function StyleGuide() {
  return (
    <div className="space-y-10">
      <PageHeader
        title="Quy chuẩn giao diện"
        description="Theo quy chuẩn thương hiệu Le Collection 2.0 (13/12/2026): sang, ấm, nhưng thao tác nhanh. Tài liệu chi tiết ở docs/BRAND_GUIDELINE.md và docs/DESIGN.md."
        actions={<><Button variant="outline">Hành động phụ</Button><Button><Plus />Hành động chính</Button></>}
      />

      <Section title="Logo" description="Quy chuẩn 2.0: logo công ty ba sắc (vòng Teal, cánh trái Xanh rừng, cánh phải San hô; trên nền Teal đổi sang Ngà, Vàng sáng, San hô sáng). Mỗi cơ sở có logo riêng, bản đứng cho thẻ, trang khách và tiêu đề bản in (bản trong suốt trên giấy trắng); bản ngang cho dải hẹp. Không đổi tỉ lệ, không thêm hiệu ứng.">
        {/* Các bản logo cho nền sáng đặt trên ô giấy trắng (lc-light) để xem đúng cả khi giao diện đang tối */}
        <div className="lc-light flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4">
          <BrandMark tone="tri" className="h-14" />
          <BrandMark tone="tri" depth className="h-14" title="Le Collection, bản nổi khối cho thanh trên của PMS" />
          <span className="grid place-items-center rounded-lg bg-[#111919] p-2"><BrandMark tone="tri-dark" depth className="h-12" title="Le Collection, bản nổi khối cho thanh trên khi giao diện tối" /></span>
          <BrandMark className="h-14" />
          <BrandLogo variant="light" className="h-20 w-auto rounded-none" />
          <BrandLogo className="h-24 w-auto" />
          <span className="text-xs text-muted-foreground">Ba sắc nền sáng {TRI_COLOR_MARK.light.loop} · {TRI_COLOR_MARK.light.left} · {TRI_COLOR_MARK.light.right}; nền tối {TRI_COLOR_MARK.dark.loop} · {TRI_COLOR_MARK.dark.left} · {TRI_COLOR_MARK.dark.right}</span>
        </div>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {Object.entries(UNIT_BRANDS).map(([id, u]) => (
            <li key={id} className="space-y-2 rounded-xl border bg-card p-3">
              <BrandLogo propertyId={id} name={u.name} className="mx-auto h-36 w-auto max-w-full object-contain" />
              <div className="flex items-center gap-2 text-xs"><UnitMark propertyId={id} className="h-7" /><span className="font-medium">{u.short}</span></div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Màu nền tảng" description="Quy chuẩn thương hiệu Le Collection (giữ nguyên ở 2.0): Teal 60, Ngà 25, Vàng 10, Mực 5. Vàng chỉ điểm xuyết, không làm nền lớn; chữ vàng trên teal chỉ dùng cho chữ lớn. Mã màu ghi ở đây là của giao diện sáng (06:00 đến 18:00 giờ Việt Nam); buổi tối các token tự đổi sang bộ tối, xem docs/DESIGN.md mục Giao diện sáng và tối.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {CORE.map(([name, token, use, cls]) => (
            <div key={token} className="overflow-hidden rounded-xl border bg-card">
              <div className={cn('flex h-16 items-end p-3 text-sm font-semibold', cls)}>{name}</div>
              <div className="space-y-0.5 p-3 text-xs"><code className="font-medium">{token}</code><p className="text-muted-foreground">{use}</p></div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {SEMANTIC.map(([token, use, cls]) => (
            <div key={token} className="flex items-center gap-3 rounded-xl border bg-card p-3">
              <span className={cn('size-8 shrink-0 rounded-lg', cls)} />
              <div className="text-xs"><code className="font-medium">{token}</code><p className="text-muted-foreground">{use}</p></div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Bảng màu phụ" description="Quy chuẩn 2.0: chỉ cho biểu đồ và ô thông tin, tối đa 20% bề mặt; không thay màu chính, không làm nền lớn. Lớp Tailwind accent2-*.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {Object.entries(BRAND_SECONDARY).map(([k, c]) => (
            <div key={k} className="flex items-center gap-3 rounded-xl border bg-card p-3">
              <span className="size-8 shrink-0 rounded-lg" style={{ backgroundColor: c.hex }} />
              <div className="text-xs"><p className="font-medium">{c.name} {c.hex}</p><code className="text-muted-foreground">accent2-{k}</code></div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Màu phân hệ" description="Sơ đồ menu 21/12: nhà hàng, spa, buồng phòng lấy từ bảng màu phụ 2.0 (Hoàng hôn, Rêu, Biển). Bản gốc chỉ cho mảng màu và vạch; chữ, biểu tượng dùng bản đậm đạt 4,5 : 1 trên trắng và trên nền nhẹ.">
        <ul className="grid gap-2 sm:grid-cols-4">
          {[
            ['Lễ tân, kinh doanh', 'module-hotel', 'bg-module-hotel', 'bg-module-hotel-soft text-module-hotel', '#0A4C4B'],
            ['Nhà hàng (Hoàng hôn)', 'module-fnb', 'bg-module-fnb-base', 'bg-module-fnb-soft text-module-fnb', '#E59A62 · chữ #9A4E1A'],
            ['Spa (Rêu)', 'module-spa', 'bg-module-spa-base', 'bg-module-spa-soft text-module-spa', '#6F7F4E · chữ #56633A'],
            ['Buồng phòng (Biển)', 'module-hk', 'bg-module-hk-base', 'bg-module-hk-soft text-module-hk', '#4F8F8C · chữ #2F6B68'],
          ].map(([name, token, base, soft, hex]) => (
            <li key={token} className="overflow-hidden rounded-xl border bg-card">
              <span className={cn('block h-2', base)} aria-hidden />
              <div className="space-y-1.5 p-3">
                <p className="text-sm font-medium">{name}</p>
                <p className={cn('rounded-md px-2 py-1 text-sm font-semibold', soft)}>Mục đang chọn</p>
                <code className="block text-xs text-muted-foreground">{token} · {hex}</code>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-3 rounded-xl border bg-card p-3">
          <span className="size-8 shrink-0 rounded-lg bg-property-jardin" aria-hidden />
          <div className="text-sm">
            <p className="font-medium">Villa Jardin: nền #F2795B, chữ nhỏ <span className="text-property-jardin-text">#A8442C</span>, nền nhẹ <span className="rounded bg-property-jardin-soft px-1">#FDE6DE</span></p>
            <code className="text-xs text-muted-foreground">property-jardin · property-jardin-text · property-jardin-soft</code>
          </div>
        </div>
      </Section>

      <Section title="Màu cơ sở" description="Theo quy chuẩn thương hiệu (giữ nguyên ở 2.0): Le Garden và Le Lodge chung xanh rừng #163626, Le Boutique và Villa Jardin chung san hô #F2795B (chữ nhỏ dùng #A8442C), Le Harmony san hô đậm #D9603F. Hai cơ sở cùng màu phân biệt bằng tên. Dải teal + vàng dưới thanh đầu trang là chữ ký của chuỗi.">
        <ul className="grid gap-2 sm:grid-cols-5">
          {Object.entries(PROPERTIES).map(([id, p]) => (
            <li key={id} className={cn('rounded-xl border border-l-4 bg-card p-3', p.border)}>
              <PropertyTag id={id} />
              <p className="mt-1 text-sm font-medium">{p.name}</p>
              <code className="text-2xs text-muted-foreground">{p.dot.replace(/^bg-/, '')}</code>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Trạng thái phòng" description="Luôn có chữ đi kèm màu, không để người dùng đoán bằng màu (người mù màu, màn hình ngoài nắng).">
        <div className="flex flex-wrap gap-2">
          {Object.keys(ROOM_STATUS).map((k) => <RoomStatusBadge key={k} status={k} className="text-sm" />)}
        </div>
        <div className="flex flex-wrap gap-2">
          {['CONFIRMED', 'TENTATIVE', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'PAID', 'OVERDUE', 'VIP'].map((k) => <StatusBadge key={k} status={k} />)}
        </div>
      </Section>

      <Section title="Chữ" description="Montserrat cho toàn bộ giao diện: SemiBold 600 cho tên và tiêu đề, Medium 500 cho nhãn, Regular 400 cho nội dung và bảng, Bold 700 cho số điện thoại. Quy chuẩn 2.0 chỉ dùng Montserrat, kể cả trang khách. Thang 1.2, số liệu dùng chữ số đều.">
        <div className="divide-y rounded-xl border bg-card">
          {TYPE.map(([cls, meta, sample]) => (
            <div key={meta} className="grid gap-1 p-4 sm:grid-cols-[14rem_1fr] sm:items-baseline">
              <span className="text-xs text-muted-foreground">{meta}</span>
              <span className={cls}>{sample}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Nút" description="Mỗi màn hình một nút chính. Trên điện thoại nút cao tối thiểu 44px; nút chính nằm ở đáy màn hình.">
        <div className="flex flex-wrap items-center gap-2">
          <Button><Save />Lưu folio</Button>
          <Button variant="secondary">Phụ</Button>
          <Button variant="outline">Viền</Button>
          <Button variant="ghost">Mờ</Button>
          <Button variant="gold">Nâng hạng VIP</Button>
          <Button variant="destructive">Huỷ đặt phòng</Button>
          <Button variant="link">Liên kết</Button>
          <Button size="touch">Cỡ chạm 48px</Button>
        </div>
      </Section>

      <Section title="Biểu mẫu">
        <Card>
          <CardContent className="grid gap-4 pt-4 sm:grid-cols-3 sm:pt-5">
            <Field label="Tên khách" htmlFor="sg-name"><Input id="sg-name" placeholder="Nguyễn Văn A" /></Field>
            <Field label="Cơ sở" htmlFor="sg-prop"><NativeSelect id="sg-prop">{Object.entries(PROPERTIES).map(([id, p]) => <option key={id}>{p.name}</option>)}</NativeSelect></Field>
            <Field label="Số tiền (VND)" htmlFor="sg-amt" hint="Ô nhập dùng chữ 16px để iPhone không tự phóng to." error="Số tiền phải lớn hơn 0."><Input id="sg-amt" inputMode="numeric" defaultValue="0" /></Field>
          </CardContent>
        </Card>
      </Section>

      <Section title="Số liệu và bảng" description="Số tiền căn phải, chữ số đều, số âm kế toán đặt trong ngoặc. Bảng rộng cuộn ngang, cột đầu dính lại.">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Công suất phòng" value="86%" sub="+4% so với tuần trước" tone="up" />
          <Stat label="ADR" value={<Money value="2450000" />} sub="VND" />
          <Stat label="RevPAR" value={<Money value="2107000" />} sub="-2% so với tuần trước" tone="down" />
          <Stat label="Doanh thu spa" value={<Money value="18600000" />} />
        </div>
        <div className="scroll-table overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Tài khoản</TableHead><TableHead>Tên</TableHead><TableHead className="text-right">Nợ</TableHead><TableHead className="text-right">Có</TableHead></TableRow></TableHeader>
            <TableBody>
              <TableRow><TableCell>1121</TableCell><TableCell>Tiền gửi ngân hàng</TableCell><TableCell className="text-right"><Money value="12450000" /></TableCell><TableCell /></TableRow>
              <TableRow><TableCell>5113</TableCell><TableCell>Doanh thu dịch vụ</TableCell><TableCell /><TableCell className="text-right"><Money value="11319000" /></TableCell></TableRow>
              <TableRow><TableCell>4212</TableCell><TableCell>Lợi nhuận năm nay</TableCell><TableCell /><TableCell className="text-right"><Money value="-350000" accounting /></TableCell></TableRow>
            </TableBody>
          </Table>
        </div>
      </Section>

      <Section title="Thông báo và trạng thái trống" description="Nói rõ chuyện gì xảy ra và cần làm gì. Không xin lỗi, không chung chung.">
        <div className="grid gap-2 sm:grid-cols-2">
          <Alert variant="info" title="Đang chờ chuyển khoản">Mã VietQR hết hạn sau 10 phút.</Alert>
          <Alert variant="success" title="Đã thu 2.450.000 VND">Folio phòng 204 đã cân.</Alert>
          <Alert variant="warning" title="Còn 2 khách chưa nhận phòng">Xử lý trước khi chạy kiểm toán đêm.</Alert>
          <Alert variant="destructive" title="Không chốt được tờ khai">Le Lodge chưa chạy kiểm toán đêm đến 30/11.</Alert>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <EmptyState title="Chưa có lịch hẹn spa hôm nay" description="Đặt lịch mới hoặc chọn ngày khác." action={<Button size="sm"><Plus />Đặt lịch</Button>} />
          <div className="space-y-2 rounded-xl border bg-card p-4"><Skeleton className="h-5 w-1/2" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-3/4" /></div>
        </div>
      </Section>

      <Section title="Lớp nổi" description="Hộp thoại trên điện thoại trượt lên từ đáy (bottom sheet), trên máy tính nằm giữa màn hình.">
        <DemoInteractive />
      </Section>

      <Section title="Chuyển động" description="Chỉ đổi transform và opacity (không đổi kích thước, vị trí bố cục). Máy bật giảm chuyển động thì tắt hết; khi in không chạy hiệu ứng. Lịch phòng kéo thả giữ cách riêng.">
        <div className="overflow-x-auto rounded-lg border" role="region" aria-label="Bảng chuẩn chuyển động" tabIndex={0}>
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="bg-muted/60 text-left">
              <tr><th className="px-3 py-2 font-medium">Lớp Tailwind</th><th className="px-3 py-2 font-medium">Thời gian</th><th className="px-3 py-2 font-medium">Dùng cho</th><th className="px-3 py-2 font-medium">Thử (rê chuột hoặc Tab)</th></tr>
            </thead>
            <tbody>
              {MOTION.map((m) => (
                <tr key={m.cls} className="border-t">
                  <td className="px-3 py-2 font-mono text-xs">{m.cls}</td>
                  <td className="px-3 py-2 tabular-nums">{m.ms}</td>
                  <td className="px-3 py-2">{m.use}</td>
                  <td className="px-3 py-2">
                    <button type="button" className={`group inline-flex h-11 items-center gap-2 rounded-md border bg-card px-3 text-sm ${m.cls} ease-brand`}>
                      <span className={`inline-block size-3 rounded-full bg-primary transition-transform ${m.cls} ease-brand group-hover:translate-x-3 group-focus-visible:translate-x-3`} aria-hidden />
                      <span className={`transition-opacity ${m.cls} ease-brand group-hover:opacity-60 group-focus-visible:opacity-60`}>{m.demo}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Vùng ngón cái (điện thoại)" description="Điều hướng chính ở thanh đáy. Nút chính của màn hình nằm trong thanh hành động ngay trên thanh đáy. Thông tin đọc ở trên, thao tác ở dưới.">
        <Card>
          <CardHeader><CardTitle>Ví dụ thanh hành động</CardTitle><CardDescription>Trên điện thoại thanh này dính ở đáy, trên máy tính nằm cuối khối.</CardDescription></CardHeader>
          <CardContent>
            <ActionBar><Button variant="outline">Lưu nháp</Button><Button>Nhận phòng</Button></ActionBar>
          </CardContent>
        </Card>
        <div className="flex flex-wrap gap-2"><Badge variant="info">Chạm ≥ 44px</Badge><Badge variant="info">Ô nhập 16px</Badge><Badge variant="info">Tôn trọng tai thỏ và thanh home</Badge><Badge variant="info">Giảm chuyển động khi máy yêu cầu</Badge></div>
      </Section>
    </div>
  );
}
