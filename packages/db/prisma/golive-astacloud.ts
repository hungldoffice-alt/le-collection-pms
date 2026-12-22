/* Chốt chuyển từ ASTA sang PMS ngày go-live (anh HungLD chọn 23/12/2026: "Khách đang ở thu trên ASTA").
   Chạy SAU sync-astacloud.ts, trên CSDL go-live mới dựng (deploy/golive/README.md), cùng file xuất ASTA:
     tsx prisma/golive-astacloud.ts /import/asta-export.json 2026-12-25            # chạy thử, chỉ in
     tsx prisma/golive-astacloud.ts /import/asta-export.json 2026-12-25 --apply    # ghi
   Quy tắc:
   1. Khách đến TRƯỚC ngày go-live và đang ở: tiếp tục tính, thu tiền trên ASTA đến khi trả phòng. PMS chỉ giữ phòng:
      giá đêm = 0 (kiểm toán đêm không ghi tiền phòng, không ghi gói ăn sáng), ghi chú trên đặt phòng.
   2. Đặt phòng đến TỪ ngày go-live đã trả trước trên ASTA (settlement.amountPaid > 0): ghi khoản cọc đầu kỳ vào folio khách
      (BANK_TRANSFER, là tiền cọc, tham chiếu ASTA). Khoản này gắn vào một kỳ kiểm toán mở đầu (ngày go-live - 1) nên
      KHÔNG tự sinh bút toán ngân hàng: kế toán ghi số dư cọc đầu kỳ theo danh sách in ra (Có 131 đối tượng DEPOSIT).
   3. Mỗi cơ sở có một bản ghi kiểm toán đêm "mở đầu" ngày go-live - 1 (không có bút toán), để ngày kinh doanh đầu tiên là ngày go-live.
   Chạy lại được: đặt phòng đã chốt / khoản cọc đã ghi thì bỏ qua. Không in tên khách. */
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'fs';

const PROP: Record<string, string> = { B: 'LE_BOUTIQUE', G: 'LE_GARDEN' };
const ACTOR = 'golive-astacloud';
const NOTE = 'Go-live: khách đến trước ngày chuyển, tính và thu tiền trên ASTA đến khi trả phòng. PMS chỉ giữ phòng.';
const REF = 'Cọc nhận trên ASTA trước go-live';
const DAY = 86_400_000;

const args = process.argv.slice(2);
const pos = args.filter((a) => !a.startsWith('--'));
const [file, golive] = pos;
const APPLY = args.includes('--apply');
if (!file || !/^\d{4}-\d{2}-\d{2}$/.test(golive ?? '')) throw new Error('Cách chạy: tsx prisma/golive-astacloud.ts <asta-export.json> <YYYY-MM-DD> [--apply]');
const GL = new Date(`${golive}T00:00:00Z`);
const OPEN_BD = new Date(GL.getTime() - DAY);

type B = { property: 'B' | 'G'; confirmationCode: string; status: string; arrivalDate: string; settlement: { amountPaid: number } | null };
const exp = JSON.parse(readFileSync(file, 'utf8')) as { exportedAt: string; bookings: B[] };
const prisma = new PrismaClient();
const vnd = (n: bigint) => `${n.toLocaleString('vi-VN')}đ`;

async function main() {
  const props = await prisma.property.findMany({ select: { id: true, businessDate: true } });
  const wrongDate = props.filter((p) => p.businessDate.getTime() !== GL.getTime());
  if (wrongDate.length) throw new Error(`Ngày kinh doanh phải là ${golive} (tao-csdl-moi.sh chep-cau-hinh): ${wrongDate.map((p) => p.id).join(', ')}`);

  const stats = { inHouse: 0, inHouseDone: 0, deposits: 0, depositsDone: 0, depositTotal: 0n, missing: 0 };
  const depositLines: string[] = ['ma_dat_phong,co_so,ngay_den,tien_coc_vnd'];
  const openings = new Map<string, string>();

  await prisma.$transaction(async (tx) => {
    // 3. kiểm toán đêm mở đầu cho mọi cơ sở (cả cơ sở không có đặt phòng ASTA)
    for (const p of props) {
      const na = await tx.nightAudit.findUnique({ where: { propertyId_businessDate: { propertyId: p.id, businessDate: OPEN_BD } } });
      if (na) { openings.set(p.id, na.id); continue; }
      const other = await tx.nightAudit.count({ where: { propertyId: p.id } });
      if (other) throw new Error(`${p.id} đã có kiểm toán đêm: chỉ chạy trên CSDL go-live mới dựng`);
      if (APPLY) {
        const created = await tx.nightAudit.create({ data: { propertyId: p.id, businessDate: OPEN_BD, status: 'COMPLETED', step: 5, completedAt: new Date(), startedBy: ACTOR, summary: { kind: 'GO_LIVE_OPENING', goLive: golive, note: 'Mở đầu sổ PMS, không có bút toán' } } });
        openings.set(p.id, created.id);
      } else openings.set(p.id, 'chua-tao');
    }

    for (const b of exp.bookings) {
      const code = `AST-${b.property}-${String(b.confirmationCode).replace(/^#/, 'X')}`; // giống sync-astacloud.ts
      const r = await tx.reservation.findUnique({ where: { code }, include: { rooms: true, folios: { orderBy: { createdAt: 'asc' } } } });
      if (!r) { if (['CONFIRMED', 'IN_HOUSE', 'PENDING'].includes(b.status)) stats.missing++; continue; }
      const arrival = new Date(`${b.arrivalDate.slice(0, 10)}T00:00:00Z`);

      // 1. khách đang ở, đến trước go-live
      if (r.status === 'CHECKED_IN' && arrival < GL) {
        stats.inHouse++;
        if (r.note?.includes(NOTE)) { stats.inHouseDone++; continue; }
        if (APPLY) {
          await tx.reservationRoom.updateMany({ where: { reservationId: r.id }, data: { ratePerNight: 0n } });
          await tx.reservationNightRate.updateMany({ where: { reservationRoom: { reservationId: r.id } }, data: { rate: 0n } });
          await tx.reservation.update({ where: { id: r.id }, data: { note: r.note ? `${r.note}\n${NOTE}` : NOTE } });
        }
        continue;
      }

      // 2. cọc đã nhận trên ASTA cho đặt phòng đến từ go-live
      const paid = BigInt(Math.round(b.settlement?.amountPaid ?? 0));
      if (paid > 0n && arrival >= GL && ['CONFIRMED', 'TENTATIVE', 'CHECKED_IN'].includes(r.status)) {
        stats.deposits++;
        stats.depositTotal += paid;
        depositLines.push(`${code},${r.propertyId},${b.arrivalDate.slice(0, 10)},${paid}`);
        const folio = r.folios.find((f) => f.status === 'OPEN') ?? r.folios[0];
        const already = folio ? await tx.payment.findFirst({ where: { folioId: folio.id, reference: REF } }) : null;
        if (already) { stats.depositsDone++; continue; }
        if (APPLY) {
          const f = folio ?? (await tx.folio.create({ data: { propertyId: r.propertyId, reservationId: r.id, label: 'Khách' } }));
          await tx.payment.create({ data: { folioId: f.id, propertyId: r.propertyId, businessDate: OPEN_BD, method: 'BANK_TRANSFER', amount: paid, reference: REF, isDeposit: true, createdBy: ACTOR, nightAuditId: openings.get(r.propertyId)! } });
        }
      }
    }
  }, { timeout: 600_000 });

  console.log(`${APPLY ? 'ĐÃ GHI' : 'CHẠY THỬ (thêm --apply để ghi)'} — go-live ${golive}, file ASTA ${exp.exportedAt}`);
  console.log(`Khách đang ở thu trên ASTA: ${stats.inHouse} (đã chốt trước đó ${stats.inHouseDone})`);
  console.log(`Cọc đầu kỳ: ${stats.deposits} đặt phòng, ${vnd(stats.depositTotal)} (đã ghi trước đó ${stats.depositsDone})`);
  if (stats.missing) console.log(`! ${stats.missing} đặt phòng còn hiệu lực trên ASTA chưa có trong PMS: chạy sync-astacloud.ts --apply trước`);
  console.log('--- danh sách cọc đầu kỳ cho kế toán (CSV)');
  console.log(depositLines.join('\n'));
}

main().finally(() => prisma.$disconnect());
