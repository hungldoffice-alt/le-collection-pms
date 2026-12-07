import { Plus, Save } from 'lucide-react';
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
  ['Lagoon', 'primary', 'Màu chủ đạo: nút chính, thanh đầu trang, liên kết', 'bg-primary text-primary-foreground'],
  ['Sand', 'secondary', 'Nền phụ, ngày cuối tuần, vùng nhóm', 'bg-secondary text-secondary-foreground'],
  ['Sea glass', 'accent', 'Hover, mục đang chọn trong menu', 'bg-accent text-accent-foreground'],
  ['Gold', 'gold', 'Điểm nhấn hiếm: VIP, ưu tiên, số lượng trong giỏ', 'bg-gold text-white'],
  ['Nền', 'background', 'Nền trang, hơi xanh để dịu mắt khi trực đêm', 'bg-background text-foreground border'],
  ['Thẻ', 'card', 'Bề mặt thẻ, bảng, hộp thoại', 'bg-card text-card-foreground border'],
] as const;
const SEMANTIC = [
  ['success', 'Thành công, đã thu, đã kiểm', 'bg-success text-success-foreground'],
  ['warning', 'Cần chú ý, chờ xử lý', 'bg-warning text-warning-foreground'],
  ['destructive', 'Lỗi, huỷ, quá hạn, không hoàn tác', 'bg-destructive text-destructive-foreground'],
  ['info', 'Thông tin, đã xác nhận', 'bg-info text-info-foreground'],
] as const;
const TYPE = [
  ['text-3xl font-display font-semibold', 'Lora 30/36 · tiêu đề trang', 'Le Garden Resort & Spa'],
  ['text-xl font-display font-semibold', 'Lora 20/28 · tiêu đề khối', 'Phòng trống tối nay'],
  ['text-base font-semibold', 'Be Vietnam Pro 16 đậm · tiêu đề thẻ', 'Folio phòng 204'],
  ['text-sm', 'Be Vietnam Pro 14 · nội dung, bảng', 'Khách đến lúc 14:00, đã đặt cọc qua VietQR.'],
  ['text-xs text-muted-foreground', 'Be Vietnam Pro 12 · chú thích', 'Ngày kinh doanh 07/12/2026'],
  ['text-2xl font-semibold tabular-nums', 'Số liệu · chữ số đều', '12.450.000'],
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
        description="Tropical Boutique Hospitality gặp Modern SaaS: sang, ấm, nhưng thao tác nhanh. Tài liệu chi tiết ở docs/DESIGN.md."
        actions={<><Button variant="outline">Hành động phụ</Button><Button><Plus />Hành động chính</Button></>}
      />

      <Section title="Màu nền tảng" description="Lagoon (xanh đầm phá) là màu thương hiệu. Sand và sea glass làm nền. Gold chỉ dùng điểm xuyết, tối đa một chỗ trên mỗi màn hình.">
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

      <Section title="Màu cơ sở" description="Mỗi cơ sở một màu, dùng cho chấm màu, chip lọc, viền trái thẻ và ô có khách trên lịch phòng. Dải 5 màu dưới thanh đầu trang là chữ ký của chuỗi.">
        <ul className="grid gap-2 sm:grid-cols-5">
          {Object.entries(PROPERTIES).map(([id, p]) => (
            <li key={id} className={cn('rounded-xl border border-l-4 bg-card p-3', p.border)}>
              <PropertyTag id={id} />
              <p className="mt-1 text-sm font-medium">{p.name}</p>
              <code className="text-2xs text-muted-foreground">property-{p.short.toLowerCase()}</code>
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

      <Section title="Chữ" description="Lora (có chân) cho tiêu đề, gợi chất boutique. Be Vietnam Pro cho mọi thứ còn lại: thiết kế cho tiếng Việt, dấu không bị chồng. Thang 1.2, số liệu dùng chữ số đều.">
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
          <Alert variant="warning" title="Còn 2 khách chưa nhận phòng">Xử lý trước khi chạy Night Audit.</Alert>
          <Alert variant="destructive" title="Không chốt được tờ khai">Le Lodge chưa chạy Night Audit đến 30/11.</Alert>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <EmptyState title="Chưa có lịch hẹn spa hôm nay" description="Đặt lịch mới hoặc chọn ngày khác." action={<Button size="sm"><Plus />Đặt lịch</Button>} />
          <div className="space-y-2 rounded-xl border bg-card p-4"><Skeleton className="h-5 w-1/2" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-3/4" /></div>
        </div>
      </Section>

      <Section title="Lớp nổi" description="Hộp thoại trên điện thoại trượt lên từ đáy (bottom sheet), trên máy tính nằm giữa màn hình.">
        <DemoInteractive />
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
