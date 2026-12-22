'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice, tag } from '@/lib/notice';

export async function saveOwnerContract(pid: string, id: string | null, body: Record<string, unknown>): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(id ? `/owner-contracts/${id}` : `/properties/${pid}/owner-contracts`, { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
    revalidatePath('/owners');
    return { notice: { text: `Đã ${id ? 'cập nhật' : 'thêm'} hợp đồng chủ nhà${tag(body)}` } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
