'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import type { Buyer, Company, Preview } from './types';
import { tag, withNotice } from '@/lib/notice';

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
export const issueInvoice = async (folioId: string, buyer: Buyer) => withNotice(run(() => post(`/folios/${folioId}/einvoice`, buyer)), (d) => `Đã lập hoá đơn điện tử${tag(d)} cho ${buyer.buyerCompany || buyer.buyerName || 'khách lẻ'}`);
export const replaceInvoice = async (id: string, buyer: Buyer & { reason: string }) => withNotice(run(() => post(`/einvoices/${id}/replace`, buyer)), (d) => [`Đã lập hoá đơn thay thế${tag(d)} cho ${buyer.buyerCompany || buyer.buyerName || 'khách lẻ'}`, `Lý do: ${buyer.reason}`]);
export const adjustInvoice = async (id: string, body: { reason: string; lines: { name: string; quantity: number; unitPrice: string; vatBp: number }[] }) => withNotice(run(() => post(`/einvoices/${id}/adjust`, body)), (d) => [`Đã lập hoá đơn điều chỉnh${tag(d)}, ${body.lines.length} dòng`, `Lý do: ${body.reason}`]);
export const retryInvoice = async (id: string) => withNotice(run(() => post(`/einvoices/${id}/retry`)), (d) => `Đã gửi lại hoá đơn${tag(d)} sang nhà cung cấp hoá đơn điện tử`);
export const emailInvoice = async (id: string, to?: string) => withNotice(run(() => post(`/einvoices/${id}/email`, to ? { to } : {})), (d) => `Đã gửi email hoá đơn${tag(d)}${to ? ` tới ${to}` : ' cho khách'}`);
export const runNow = async (propertyId: string) => withNotice(run(() => api<{ created: number; issued: number; failed: number; emailed: number; busy?: boolean }>(`/properties/${propertyId}/einvoices/run`, { method: 'POST' })), (d) => d?.busy ? 'Lượt xuất hoá đơn trước còn đang chạy, chưa chạy thêm' : `Đã chạy xuất hoá đơn: lập ${d?.created ?? 0}, phát hành ${d?.issued ?? 0}, gửi email ${d?.emailed ?? 0}${d?.failed ? `, lỗi ${d.failed}` : ''}`);
export const saveCompany = async (c: Pick<Company, 'name' | 'taxCode' | 'address'> & { phone?: string; email?: string; bankInfo?: string; nameEn?: string; shortName?: string; website?: string; legalRep?: string; legalRepTitle?: string; charterCapital?: string; regAuthority?: string; regFirstDate?: string; regChangeNo?: number | null; regChangeDate?: string }) => withNotice(run(() => api('/company', { method: 'PUT', body: JSON.stringify(c) })), () => `Đã lưu thông tin công ty ${c.name}, mã số thuế ${c.taxCode}`);
export const saveSeries = async (propertyId: string, body: { suffix: string; isActive: boolean; provider: string; providerPattern: string }) => withNotice(run(() => api(`/properties/${propertyId}/einvoice-series`, { method: 'PUT', body: JSON.stringify(body) })), () => `Đã lưu ký hiệu hoá đơn ${body.suffix}, ${body.isActive ? 'đang dùng' : 'tạm tắt'}`);
