'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function saveOwnerContract(pid: string, id: string | null, body: Record<string, unknown>): Promise<{ error?: string }> {
  try {
    await api(id ? `/owner-contracts/${id}` : `/properties/${pid}/owner-contracts`, { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
    revalidatePath('/owners');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
