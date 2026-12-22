'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice } from '@/lib/notice';

const msg = (e: unknown) => {
  if (e instanceof ApiError) return Array.isArray(e.message) ? e.message.join(', ') : e.message;
  throw e;
};

/** Phase 136: khoá sổ năm (chốt số dư đầu năm sau), kiểm lại, ghi bút toán chuyển 4212 → 4211 */
export async function closeYear(year: number, acknowledgeVariances: boolean, note: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/accounting/fiscal-years/${year}/close`, { method: 'POST', body: JSON.stringify({ acknowledgeVariances, note: note.trim() || undefined }) });
    revalidatePath('/accounting/year-end');
    return { notice: { text: `Đã khoá sổ năm ${year}, chốt số dư đầu năm ${year + 1}` } };
  } catch (e) {
    return { error: msg(e) };
  }
}
export async function postRetained(year: number): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/accounting/fiscal-years/${year}/retained-transfer`, { method: 'POST', body: '{}' });
    revalidatePath('/accounting/year-end');
    return { notice: { text: `Đã ghi bút toán chuyển lợi nhuận năm ${year} (4212 sang 4211)` } };
  } catch (e) {
    return { error: msg(e) };
  }
}
export type VerifyResult = { ok: boolean; snapshotHash: string; diffs: { account: string; propertyId: string | null; partner: string | null; snapshot: string; now: string }[] };
export async function verifyYear(year: number): Promise<{ error?: string; result?: VerifyResult }> {
  try {
    return { result: await api<VerifyResult>(`/accounting/fiscal-years/${year}/verify`) };
  } catch (e) {
    return { error: msg(e) };
  }
}
