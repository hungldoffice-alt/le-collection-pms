import { PageHeader } from '@/components/pms/layout';
import { money } from '@/lib/format';
import { api, ApiError } from '@/lib/server-api';
import { FeasibilityForm } from './feasibility-client';

type Bench = { propertyId: string; name: string; rooms: number; occupancy: number | null; adr: number | null; otherRevenuePct: number | null; directCostPct: number | null; fixedPerRoomMonth: number | null; utilityPerOccRoom: number | null };
const pct = (v: number | null) => (v === null ? '–' : `${(v * 100).toFixed(1).replace('.', ',')}%`);
const m = (v: number | null) => (v === null ? '–' : money(Math.round(v)));

/** Phase 77: mô phỏng khả thi mở cơ sở mới từ số liệu thật của chuỗi (chỉ tính, không lưu) */
export default async function FeasibilityPage() {
  let b: { properties: Bench[]; chain: { occupancy: number | null; adr: number | null; otherRevenuePct: number | null; directCostPct: number | null; fixedPerRoomMonth: number | null } };
  try {
    b = await api('/strategy/benchmarks');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <p className="text-sm">Chỉ quản lý, kế toán có quyền mô phỏng mở cơ sở mới.</p>;
    throw e;
  }
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Mô phỏng mở cơ sở" description="Ước tính dòng tiền 36 tháng, công suất hoà vốn, thời gian thu hồi vốn và độ nhạy theo giá × công suất. Ô bỏ trống lấy số bình quân 12 tháng của các cơ sở đang chạy (theo số phòng). Đây là ước tính để cân nhắc, không phải số liệu kế toán." />
      <section className="space-y-1">
        <h2 className="font-medium">Số liệu chuẩn của chuỗi (12 tháng gần nhất)</h2>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-muted-foreground"><tr><th className="py-1">Cơ sở</th><th className="text-right">Phòng</th><th className="text-right">Công suất</th><th className="text-right">Giá bình quân</th><th className="text-right">DT khác / DT phòng</th><th className="text-right">Chi phí trực tiếp</th><th className="text-right">Cố định / phòng / tháng</th><th className="text-right">Điện nước / phòng-đêm</th></tr></thead>
          <tbody>
            {b.properties.map((p) => (
              <tr key={p.propertyId} className="border-t border-border"><td className="py-1">{p.name}</td><td className="text-right tabular-nums">{p.rooms}</td><td className="text-right tabular-nums">{pct(p.occupancy)}</td><td className="text-right tabular-nums">{m(p.adr)}</td><td className="text-right tabular-nums">{pct(p.otherRevenuePct)}</td><td className="text-right tabular-nums">{pct(p.directCostPct)}</td><td className="text-right tabular-nums">{m(p.fixedPerRoomMonth)}</td><td className="text-right tabular-nums">{m(p.utilityPerOccRoom)}</td></tr>
            ))}
            <tr className="border-t border-border font-medium"><td className="py-1">Bình quân chuỗi</td><td /><td className="text-right tabular-nums">{pct(b.chain.occupancy)}</td><td className="text-right tabular-nums">{m(b.chain.adr)}</td><td className="text-right tabular-nums">{pct(b.chain.otherRevenuePct)}</td><td className="text-right tabular-nums">{pct(b.chain.directCostPct)}</td><td className="text-right tabular-nums">{m(b.chain.fixedPerRoomMonth)}</td><td /></tr>
          </tbody>
        </table></div>
      </section>
      <FeasibilityForm />
    </div>
  );
}
