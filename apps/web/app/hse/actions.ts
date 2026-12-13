'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/hse');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body?: unknown) => api(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
const p = (pid: string) => `/properties/${pid}/hse`;

export const createCert = async (body: { employeeId: string; kind: string; issuedOn: string; expiresOn?: string; issuer?: string; certificateNo?: string; result?: string; restriction?: string }) => run(() => post('/hse/certificates', body));
export const revokeCert = async (id: string, reason: string) => run(() => post(`/hse/certificates/${id}/revoke`, { reason }));
export const saveCoverageRule = async (pid: string, body: { role: string; minPerShift: number; windowStart: string | null; windowEnd: string | null; isActive: boolean }) => run(() => post(`${p(pid)}/coverage-rules`, body));
export const recordDrill = async (pid: string, body: { kind: string; heldOn: string; durationMin: number; participantIds: string[]; scenario: string; findings?: string; authorityPresent: boolean }) => run(() => post(`${p(pid)}/drills`, body));
export const createSds = async (pid: string, body: Record<string, unknown>) => run(() => post(`${p(pid)}/sds`, body));
export const withdrawSds = async (id: string, reason: string) => run(() => post(`/hse/sds/${id}/withdraw`, { reason }));
export const issuePpe = async (pid: string, body: { employeeId: string; issuedOn: string; items: { ppeType: string; qty: number; size?: string }[]; signed: boolean; note?: string }) => run(() => post(`${p(pid)}/ppe`, body));
export const reportIncident = async (body: Record<string, unknown>) => run(() => post('/hse/incidents', body));
export const investigateIncident = async (id: string, body: Record<string, unknown>) => run(() => post(`/hse/incidents/${id}/investigate`, body));
export const addIncidentAction = async (id: string, body: { kind: string; description: string; owner: string; dueDate: string }) => run(() => post(`/hse/incidents/${id}/actions`, body));
export const doneIncidentAction = async (id: string, note: string) => run(() => post(`/hse/incident-actions/${id}/done`, { note }));
export const verifyIncidentAction = async (id: string) => run(() => post(`/hse/incident-actions/${id}/verify`));
export const tickIncidentDuty = async (id: string, item: string, note?: string) => run(() => post(`/hse/incidents/${id}/duties`, { item, note }));
export const closeIncident = async (id: string, closeNote: string, noActionReason?: string) => run(() => post(`/hse/incidents/${id}/close`, { closeNote, noActionReason }));
