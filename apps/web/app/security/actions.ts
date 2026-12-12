'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function ackAlert(id: string, note: string): Promise<{ error?: string }> {
  try {
    await api(`/security/alerts/${id}/ack`, { method: 'POST', body: JSON.stringify({ note: note.trim() || undefined }) });
    revalidatePath('/security');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export type PanScan = { scannedAt: string; scanned: string[]; findings: { table: string; column: string; id: string; last4: string }[]; clean: boolean };
export async function runPanScan(): Promise<{ error?: string; data?: PanScan }> {
  try {
    return { data: await api<PanScan>('/security/pan-scan') };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export async function setNetwork(propertyId: string, cidrs: string[], reason: string): Promise<{ error?: string }> {
  try {
    await api(`/config/properties/${propertyId}/network`, { method: 'PUT', body: JSON.stringify({ allowedIpCidrs: cidrs, reason }) });
    revalidatePath('/security');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
