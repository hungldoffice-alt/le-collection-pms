import { Prisma } from '@lc/db';

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

/** Mục tiêu hiệu suất mặc định (phần vạn): nước đóng chai 98%, giặt 97% (đồ vải hỏng / giặt lại tính là phế phẩm) */
export function defaultTargetBp(plant: 'LAUNDRY' | 'WATER', env: NodeJS.ProcessEnv = process.env): number {
  const raw = plant === 'WATER' ? env.PRODUCTION_TARGET_YIELD_BP_WATER : env.PRODUCTION_TARGET_YIELD_BP_LAUNDRY;
  const n = Number(raw);
  if (raw && Number.isInteger(n) && n > 0 && n <= 10000) return n;
  return plant === 'WATER' ? 9800 : 9700;
}

/** Hiệu suất = thành phẩm / (thành phẩm + phế phẩm), làm tròn xuống phần vạn (không bao giờ làm đẹp số) */
export function yieldBp(output: Dec | string | number, scrap: Dec | string | number): number {
  const o = new D(output);
  const s = new D(scrap);
  if (o.isNeg() || s.isNeg()) throw new Error('Số lượng âm');
  const total = o.add(s);
  if (total.isZero()) return 0;
  return Number(o.mul(10000).div(total).toFixed(0, D.ROUND_DOWN));
}

export type ContainerBalance = { delivered: number; returned: number; lost: number; outstanding: number; depositHeld: bigint; forfeited: bigint };

/** Số vỏ đang nằm ở nơi nhận và ký quỹ đang giữ (giao thu, nhận vỏ hoàn; mất vỏ: phần ký quỹ đó chuyển sang giữ lại, không hoàn) */
export function containerBalance(moves: { kind: 'DELIVER' | 'RETURN' | 'LOSS'; qty: number; depositAmount: bigint }[]): ContainerBalance {
  let delivered = 0, returned = 0, lost = 0;
  let held = 0n, forfeited = 0n;
  for (const m of moves) {
    if (m.kind === 'DELIVER') {
      delivered += m.qty;
      held += m.depositAmount;
    } else if (m.kind === 'RETURN') {
      returned += m.qty;
      held -= m.depositAmount;
    } else {
      lost += m.qty;
      held -= m.depositAmount;
      forfeited += m.depositAmount;
    }
  }
  return { delivered, returned, lost, outstanding: delivered - returned - lost, depositHeld: held, forfeited };
}
