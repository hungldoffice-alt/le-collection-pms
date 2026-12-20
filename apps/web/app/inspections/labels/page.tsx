import QRCode from 'qrcode';
import { headers } from 'next/headers';
import type { Me } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState } from '@/components/pms/layout';
import { PrintDocument } from '@/components/pms/print-document';
import { hasPermAt } from '@/lib/perm';

type Cp = { id: string; code: string; name: string; kindLabel: string; location: string | null; qrToken?: string; isActive: boolean };

/** Phase 83: tem QR dán tại điểm kiểm tra (in khổ A4, 3 cột). Quét bằng camera điện thoại mở thẳng trang ghi kết quả. */
export default async function InspectionLabels(props: { searchParams: Promise<{ p?: string }> }) {
  const searchParams = await props.searchParams;
  const pid = searchParams.p ?? '';
  const me = await api<Me>('/auth/me');
  if (!pid || !hasPermAt(me, 'HK.INSPECT.CONFIG', pid)) return <EmptyState heading title="Chỉ quản lý in được tem QR" description="Tài khoản cần quyền cấu hình điểm kiểm tra tại cơ sở đang chọn." />;
  const rows = (await api<Cp[]>(`/properties/${pid}/inspections/checkpoints`)).filter((c) => c.isActive && c.qrToken);
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
  const labels = await Promise.all(rows.map(async (c) => ({ ...c, qr: await QRCode.toDataURL(`${origin}/inspections/scan/${c.qrToken}`, { margin: 1, width: 220, errorCorrectionLevel: 'M' }) })));
  return (
    <PrintDocument propertyId={pid} title="Tem QR điểm kiểm tra PCCC, thiết bị" note="Dán tem tại đúng điểm. Tem bị bóc, hỏng hoặc bị chụp lại: bấm Đổi tem QR ở trang Kiểm tra PCCC rồi in dán tem mới.">
      {labels.length ? (
        <div className="grid grid-cols-3 gap-3">
          {labels.map((c) => (
            <div key={c.id} className="lc-print-keep flex flex-col items-center rounded-md border-2 border-dashed border-border p-3 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.qr} alt={`QR ${c.code}`} width={150} height={150} />
              <p className="mt-1 text-base font-bold">{c.code}</p>
              <p className="text-xs">{c.name}</p>
              <p className="text-2xs text-muted-foreground">{c.kindLabel}{c.location && ` · ${c.location}`}</p>
              <p className="mt-1 text-2xs">Quét để ghi kết quả kiểm tra</p>
            </div>
          ))}
        </div>
      ) : <p>Chưa có điểm kiểm tra đang theo dõi.</p>}
    </PrintDocument>
  );
}
