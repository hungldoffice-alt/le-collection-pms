'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function saveRecipe(menuItemId: string, lines: { itemId: string; qty: string }[]): Promise<{ error?: string }> {
  try {
    await api(`/fnb-items/${menuItemId}/recipe`, { method: 'PUT', body: JSON.stringify({ lines }) });
    revalidatePath('/fnb/recipes');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
