'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/mice', 'layout');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createEvent = (propertyId: string, body: Record<string, unknown>) => run(() => send<{ id: string; code: string }>(`/properties/${propertyId}/events`, 'POST', body));
export const updateEvent = (id: string, body: Record<string, unknown>) => run(() => send(`/events/${id}`, 'PATCH', body));
export const setEventStatus = (id: string, status: string, reason?: string) => run(() => send(`/events/${id}/status`, 'POST', { status, reason }));
export const addSession = (id: string, body: Record<string, unknown>) => run(() => send(`/events/${id}/sessions`, 'POST', body));
export const updateSession = (id: string, body: Record<string, unknown>) => run(() => send(`/event-sessions/${id}`, 'PUT', body));
export const cancelSession = (id: string) => run(() => send(`/event-sessions/${id}/cancel`, 'POST'));
export const addItem = (sessionId: string, body: Record<string, unknown>) => run(() => send(`/event-sessions/${sessionId}/items`, 'POST', body));
export const deleteItem = (id: string) => run(() => send(`/event-items/${id}`, 'DELETE'));
export const setBlock = (id: string, body: Record<string, unknown>) => run(() => send(`/events/${id}/blocks`, 'PUT', body));
export const bookFromBlock = (id: string, body: Record<string, unknown>) => run(() => send<{ code: string; block: { overNights: string[] } }>(`/events/${id}/reservations`, 'POST', body));
export const postCharges = (id: string) => run(() => send<{ lines: number; gross: string }>(`/events/${id}/post`, 'POST'));
export const issueBeo = (id: string) => run(() => send<{ version: number }>(`/events/${id}/beo`, 'POST'));
export const setEventBilling = (id: string, roomBilling: string, applyToExisting: boolean) => run(() => send<{ reservationsChanged: number }>(`/events/${id}/billing`, 'PUT', { roomBilling, applyToExisting }));
export const setReservationBilling = (id: string, billingRoute: string) => run(() => send(`/reservations/${id}/billing`, 'PUT', { billingRoute }));
export type RoomingRow = { line: number; fullName: string; roomType: string | null; roomNumber: string | null; checkIn: string; checkOut: string; rate: string | null; error: string | null; reservation?: { id: string; code: string } | null };
export const roomingList = (id: string, rows: Record<string, unknown>[], dryRun: boolean) => run(() => send<{ created: boolean; errors: number; rows: RoomingRow[] }>(`/events/${id}/rooming-list`, 'POST', { rows, dryRun }));
export const groupCheckIn = (id: string) => run(() => send<{ done: string[]; failed: { code: string; error: string }[] }>(`/events/${id}/check-in`, 'POST', {}));
export const groupCheckOut = (id: string) => run(() => send<{ done: string[]; failed: { code: string; error: string }[] }>(`/events/${id}/check-out`, 'POST', {}));
export const setMilestones = (id: string, milestones: { label: string; dueDate: string; amount: string }[]) => run(() => send(`/events/${id}/deposit-milestones`, 'PUT', { milestones }));
export const completeTask = (id: string) => run(() => send(`/event-tasks/${id}/done`, 'POST'));
