'use server';
import { revalidatePath } from 'next/cache';
import type { UserAccess } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/admin', 'layout');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });
type PosInput = { positionId: string; propertyId: string | null };

export const createUser = (body: { username: string; fullName: string; password: string; positions: PosInput[] }) => run(() => send('/users', 'POST', body));
export const updateUser = (id: string, body: { fullName?: string; password?: string }) => run(() => send(`/users/${id}`, 'PATCH', body));
export const setPositions = (id: string, positions: PosInput[]) => run(() => send(`/users/${id}/positions`, 'PUT', { positions }));
export const lockUser = (id: string, reason: string) => run(() => send(`/users/${id}/lock`, 'POST', { reason }));
export const unlockUser = (id: string) => run(() => send(`/users/${id}/unlock`, 'POST'));
export const userAccess = (id: string) => run(() => api<UserAccess[]>(`/users/${id}/access`));
export const createPosition = (body: Record<string, unknown>) => run(() => send('/positions', 'POST', body));
export const updatePosition = (id: string, body: Record<string, unknown>) => run(() => send(`/positions/${id}`, 'PATCH', body));
export const loadTemplates = (set: 'smile' | 'lean' = 'smile') => run(() => send<{ created: number }>(`/positions/load-templates?set=${set}`, 'POST'));
export const createRoomType = (propertyId: string, body: { code: string; name: string; maxAdults: number; baseRate: string; extraBedRate?: string; isSellable?: boolean }) => run(() => send(`/properties/${propertyId}/room-types`, 'POST', body));
export const updateRoomType = (id: string, body: { name?: string; maxAdults?: number; baseRate?: string; extraBedRate?: string; minRate?: string; isSellable?: boolean; isActive?: boolean }) => run(() => send(`/room-types/${id}`, 'PATCH', body));
export const createRoom = (propertyId: string, body: { number: string; roomTypeId: string }) => run(() => send(`/properties/${propertyId}/rooms`, 'POST', body));
export const updateRoom = (id: string, body: { roomTypeId?: string; isActive?: boolean }) => run(() => send(`/rooms/${id}`, 'PATCH', body));
export const updatePropertySettings = (propertyId: string, body: { name?: string; address?: string; serviceChargeBp?: number; defaultVatBp?: number }) => run(() => send(`/properties/${propertyId}/settings`, 'PATCH', body));

export type NewProperty = {
  id: string;
  name: string;
  shortName?: string;
  kind: string;
  address?: string;
  serviceChargeBp?: number;
  defaultVatBp?: number;
  businessDate?: string;
  copyFrom?: string;
  copy?: string[];
  einvoiceSuffix?: string;
  roomTypes?: { code: string; name: string; maxAdults: number; baseRate: string; rooms?: string }[];
};
export const createProperty = (body: NewProperty) => run(() => send<{ id: string; rooms: number; copied: Record<string, number> }>('/config/properties', 'POST', body));
/** Phase 177: mẫu thiết lập của một cơ sở (số mục từng nhóm) và áp mẫu cho cơ sở đang thiết lập */
export type BlueprintPreview = { property: { id: string; name: string; kind: string; status: string }; groups: { group: string; label: string; hint: string; items: Record<string, number>; total: number }[]; chainShared: { qaTemplates: number; chainTaxRules: number }; isolated: string[] };
export const propertyBlueprint = async (id: string) => {
  try {
    return { data: await api<BlueprintPreview>(`/config/properties/${id}/blueprint`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const applyBlueprint = (id: string, copyFrom: string, copy: string[]) => run(() => send<{ groups: string[]; copied: Record<string, number>; skipped: Record<string, number> }>(`/config/properties/${id}/blueprint`, 'POST', { copyFrom, copy }));
export const setPropertyStatus = (id: string, status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED', reason: string) => run(() => send(`/config/properties/${id}/status`, 'POST', { status, reason }));

/** Phase 56: pháp nhân riêng theo cơ sở */
export const createOrganization = (body: Record<string, unknown>) => run(() => send('/config/organizations', 'POST', body));
export const updateOrganization = (id: string, body: Record<string, unknown>) => run(() => send(`/config/organizations/${id}`, 'PATCH', body));
export const assignOrganization = (propertyId: string, organizationId: string | null, reason: string) => run(() => send(`/config/properties/${propertyId}/organization`, 'PUT', { organizationId, reason }));
/** Phase 70: thu hồi phiên đăng nhập trên một thiết bị của nhân viên */
export const revokeUserSession = async (userId: string, sid: string, reason: string) => run(() => send(`/users/${userId}/sessions/${sid}/revoke`, 'POST', { reason }));
