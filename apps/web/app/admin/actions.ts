'use server';
import { revalidatePath } from 'next/cache';
import type { BlueprintResult } from '@lc/shared';
import type { UserAccess } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { forWho, tag, vnd, withNotice } from '@/lib/notice';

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

export const createUser = async (body: { username: string; fullName: string; password: string; positions: PosInput[] }) => withNotice(run(() => send('/users', 'POST', body)), () => `Đã tạo tài khoản ${body.username} cho ${body.fullName}, ${body.positions.length} chức danh`);
export const updateUser = async (id: string, body: { fullName?: string; password?: string }) => withNotice(run(() => send(`/users/${id}`, 'PATCH', body)), (d) => `${body.password ? 'Đã đặt lại mật khẩu' : `Đã đổi họ tên thành ${body.fullName}`}${body.password ? forWho(d) : ''}`);
export const setPositions = async (id: string, positions: PosInput[]) => withNotice(run(() => send(`/users/${id}/positions`, 'PUT', { positions })), (d) => `Đã lưu ${positions.length} chức danh${forWho(d)}`);
export const lockUser = async (id: string, reason: string) => withNotice(run(() => send(`/users/${id}/lock`, 'POST', { reason })), (d) => [`Đã khoá tài khoản${tag(d)}`, `Lý do: ${reason}`]);
export const linkEmployee = async (id: string, employeeId: string | null, label: string) => withNotice(run(() => send<{ employee: { code: string; fullName: string } | null; changed: boolean }>(`/users/${id}/employee`, 'PUT', { employeeId })), (d) => (d?.changed === false ? 'Tài khoản đã gắn đúng nhân viên này, không có gì thay đổi' : employeeId ? `Đã gắn tài khoản với nhân viên ${label}` : 'Đã bỏ gắn tài khoản khỏi hồ sơ nhân viên'));
export const unlockUser = async (id: string) => withNotice(run(() => send(`/users/${id}/unlock`, 'POST')), (d) => `Đã mở khoá tài khoản${tag(d)}`);
export const userAccess = async (id: string) => run(() => api<UserAccess[]>(`/users/${id}/access`));
export const createPosition = async (body: Record<string, unknown>) => withNotice(run(() => send('/positions', 'POST', body)), (d) => `Đã tạo chức danh${tag(d, body)}`);
export const updatePosition = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/positions/${id}`, 'PATCH', body)), (d) => `Đã cập nhật chức danh${tag(d, body)}`);
export const loadTemplates = async (set: 'smile' | 'lean' = 'smile') => withNotice(run(() => send<{ created: number }>(`/positions/load-templates?set=${set}`, 'POST')), (d) => `Đã thêm ${d?.created ?? 0} chức danh ${set === 'lean' ? 'kiêm nhiệm' : 'mẫu'}`);
export const createRoomType = async (propertyId: string, body: { code: string; name: string; maxAdults: number; maxChildren?: number; baseRate: string; extraBedRate?: string; isSellable?: boolean }) => withNotice(run(() => send(`/properties/${propertyId}/room-types`, 'POST', body)), () => `Đã thêm hạng phòng ${body.code} · ${body.name}, giá gốc ${vnd(body.baseRate)}`);
export const updateRoomType = async (id: string, body: { name?: string; maxAdults?: number; maxChildren?: number | null; baseRate?: string; extraBedRate?: string; minRate?: string; isSellable?: boolean; isActive?: boolean }) => withNotice(run(() => send(`/room-types/${id}`, 'PATCH', body)), (d) => `Đã cập nhật hạng phòng${tag(d, body)}`);
export const createRoom = async (propertyId: string, body: { number: string; roomTypeId: string }) => withNotice(run(() => send(`/properties/${propertyId}/rooms`, 'POST', body)), () => `Đã thêm phòng ${body.number}`);
export const updateRoom = async (id: string, body: { roomTypeId?: string; isActive?: boolean }) => withNotice(run(() => send(`/rooms/${id}`, 'PATCH', body)), (d) => `Đã ${body.isActive === false ? 'ngừng dùng' : body.isActive ? 'dùng lại' : 'cập nhật'} phòng${tag(d)}`);
export const updatePropertySettings = async (propertyId: string, body: { name?: string; address?: string; serviceChargeBp?: number; defaultVatBp?: number }) => withNotice(run(() => send(`/properties/${propertyId}/settings`, 'PATCH', body)), (d) => `Đã lưu thông tin cơ sở${tag(d, body)}`);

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
export const createProperty = async (body: NewProperty) => withNotice(run(() => send<{ id: string; rooms: number; copied: Record<string, number> }>('/config/properties', 'POST', body)), (d) => `Đã thêm cơ sở ${body.name}, ${d?.rooms ?? 0} phòng`);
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
export const applyBlueprint = async (id: string, copyFrom: string, copy: string[]) => withNotice(run(() => send<BlueprintResult>(`/config/properties/${id}/blueprint`, 'POST', { copyFrom, copy })), () => 'Đã chép thiết lập mẫu sang cơ sở');
export const setPropertyStatus = async (id: string, status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED', reason: string) => withNotice(run(() => send(`/config/properties/${id}/status`, 'POST', { status, reason })), () => [`Đã chuyển cơ sở sang ${status === 'ACTIVE' ? 'đang hoạt động' : status === 'SUSPENDED' ? 'tạm ngừng' : 'đóng cửa'}`, `Lý do: ${reason}`]);

/** Phase 56: pháp nhân riêng theo cơ sở */
export const createOrganization = async (body: Record<string, unknown>) => withNotice(run(() => send('/config/organizations', 'POST', body)), (d) => `Đã thêm pháp nhân${tag(d, body)}`);
export const updateOrganization = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/config/organizations/${id}`, 'PATCH', body)), (d) => `Đã cập nhật pháp nhân${tag(d, body)}`);
export const assignOrganization = async (propertyId: string, organizationId: string | null, reason: string) => withNotice(run(() => send(`/config/properties/${propertyId}/organization`, 'PUT', { organizationId, reason })), () => [`Đã ${organizationId ? 'gắn cơ sở với pháp nhân' : 'bỏ gắn pháp nhân của cơ sở'}`, `Lý do: ${reason}`]);
/** Phase 70: thu hồi phiên đăng nhập trên một thiết bị của nhân viên */
export const revokeUserSession = async (userId: string, sid: string, reason: string) => withNotice(run(() => send(`/users/${userId}/sessions/${sid}/revoke`, 'POST', { reason })), () => ['Đã đăng xuất một thiết bị của nhân viên', `Lý do: ${reason}`]);
