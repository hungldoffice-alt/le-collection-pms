'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import type { Buyer, Company, Preview } from './types';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/invoices');
    revalidatePath('/admin/company');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
}
const post = (path: string, body?: unknown) => api(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export async function previewFolio(folioId: string): Promise<{ error?: string; data?: Preview }> {
  try {
    return { data: await api<Preview>(`/folios/${folioId}/einvoice-preview`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
}
export const issueInvoice = async (folioId: string, buyer: Buyer) => run(() => post(`/folios/${folioId}/einvoice`, buyer));
export const replaceInvoice = async (id: string, buyer: Buyer & { reason: string }) => run(() => post(`/einvoices/${id}/replace`, buyer));
export const adjustInvoice = async (id: string, body: { reason: string; lines: { name: string; quantity: number; unitPrice: string; vatBp: number }[] }) => run(() => post(`/einvoices/${id}/adjust`, body));
export const retryInvoice = async (id: string) => run(() => post(`/einvoices/${id}/retry`));
export const emailInvoice = async (id: string, to?: string) => run(() => post(`/einvoices/${id}/email`, to ? { to } : {}));
export const runNow = async (propertyId: string) => run(() => api<{ created: number; issued: number; failed: number; emailed: number; busy?: boolean }>(`/properties/${propertyId}/einvoices/run`, { method: 'POST' }));
export const saveCompany = async (c: Pick<Company, 'name' | 'taxCode' | 'address'> & { phone?: string; email?: string; bankInfo?: string; nameEn?: string; shortName?: string; website?: string; legalRep?: string; legalRepTitle?: string; charterCapital?: string; regAuthority?: string; regFirstDate?: string; regChangeNo?: number | null; regChangeDate?: string }) => run(() => api('/company', { method: 'PUT', body: JSON.stringify(c) }));
export const saveSeries = async (propertyId: string, body: { suffix: string; isActive: boolean; provider: string; providerPattern: string }) => run(() => api(`/properties/${propertyId}/einvoice-series`, { method: 'PUT', body: JSON.stringify(body) }));
