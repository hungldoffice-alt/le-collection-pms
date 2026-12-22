'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice } from '@/lib/notice';

export async function saveRecipe(menuItemId: string, lines: { itemId: string; qty: string }[]): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/fnb-items/${menuItemId}/recipe`, { method: 'PUT', body: JSON.stringify({ lines }) });
    revalidatePath('/fnb/recipes');
    return { notice: { text: `Đã lưu công thức món: ${lines.length} nguyên liệu` } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
