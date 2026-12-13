'use server';
import { api, ApiError } from '@/lib/server-api';

export interface CopilotStatus {
  available: boolean;
  propertyId: string | null;
  reason: string | null;
}
export interface CopilotToolUse {
  name: string;
  label: string;
  ok: boolean;
  detail?: string;
}
export interface CopilotAnswer {
  answer: string;
  propertyId: string;
  tools: CopilotToolUse[];
  rounds: number;
  incomplete: boolean;
  tierFallback: boolean;
}
export interface CopilotTurn {
  role: 'user' | 'assistant';
  text: string;
}

const pidOk = (pid: string | null) => (pid && /^[A-Z0-9_]{2,40}$/.test(pid) ? pid : null);

/** Trợ lý điều hành dùng được không, tính token vào cơ sở nào (không trả khoá, không trả mô hình) */
export async function copilotStatusAction(propertyId: string | null): Promise<CopilotStatus> {
  const pid = pidOk(propertyId);
  try {
    return await api<CopilotStatus>(`/ai/copilot/status${pid ? `?propertyId=${pid}` : ''}`);
  } catch (e) {
    if (e instanceof ApiError) return { available: false, propertyId: null, reason: e.status === 403 ? 'Tài khoản chưa được dùng trợ lý AI điều hành' : e.message };
    throw e;
  }
}

/** Gửi hội thoại (trình duyệt giữ, máy chủ không lưu) và nhận câu trả lời */
export async function askCopilotAction(propertyId: string | null, messages: CopilotTurn[]): Promise<{ data?: CopilotAnswer; error?: string; code?: string }> {
  const turns = messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .slice(-20)
    .map((m) => ({ role: m.role, text: m.text.slice(0, 4000) }));
  try {
    return { data: await api<CopilotAnswer>('/ai/copilot', { method: 'POST', body: JSON.stringify({ propertyId: pidOk(propertyId), messages: turns }) }) };
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message, code: e.code };
    throw e;
  }
}
