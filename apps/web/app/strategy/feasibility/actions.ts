'use server';
import { api, ApiError } from '@/lib/server-api';

export type FeasResult = {
  input: { rooms: number; adr: number; occupancy: number; rampMonths: number; otherRevenuePct: number; directCostPct: number; commissionPct: number; fixedMonthly: number; capex: number; months: number };
  sources: Record<string, 'input' | 'chain' | 'default'>;
  months: { month: number; occupancy: number; revenue: number; gop: number; cumulative: number }[];
  breakEvenOccupancy: number | null;
  paybackMonth: number | null;
  stabilizedMonthlyGop: number;
  totalGop: number;
  sensitivity: { adrFactor: number; adr: number; cells: { occupancy: number; monthlyGop: number; paybackMonth: number | null }[] }[];
};

export async function simulate(body: Record<string, unknown>): Promise<{ error?: string; data?: FeasResult }> {
  try {
    return { data: await api<FeasResult>('/strategy/feasibility', { method: 'POST', body: JSON.stringify(body) }) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
