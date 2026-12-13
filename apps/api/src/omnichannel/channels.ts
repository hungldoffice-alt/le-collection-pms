import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { ZnsProvider, SendResult } from '../messaging/providers';

type Fetch = typeof fetch;

/** Một tin khách gửi tới, đã chuẩn hoá từ webhook của kênh */
export interface InboundMessage {
  channel: 'ZALO' | 'WHATSAPP';
  externalId: string;
  displayName?: string | null;
  phone?: string | null;
  text: string;
  providerMessageId: string;
  at: Date;
}

const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// ---------------------------------------------------------------- Zalo Official Account

/**
 * Chữ ký webhook Zalo OA (header X-ZEvent-Signature): "mac=" + sha256(app_id + nội dung thô + timestamp + OA secret key).
 * Nhận cả dạng có và không có tiền tố "mac=". Lệch giờ quá 10 phút thì từ chối (chống gửi lại).
 */
export function verifyZalo(sig: string | undefined, raw: Buffer, body: { app_id?: string; timestamp?: string | number }, cfg: { appId?: string; secret?: string }, now = Date.now()): boolean {
  if (!sig || !cfg.secret || !cfg.appId) return false;
  if (body.app_id && String(body.app_id) !== cfg.appId) return false;
  const ts = String(body.timestamp ?? '');
  const ms = Number(ts);
  if (!Number.isFinite(ms) || Math.abs(now - ms) > 10 * 60_000) return false;
  const want = createHash('sha256').update(cfg.appId + raw.toString('utf8') + ts + cfg.secret).digest('hex');
  return safeEq(sig.replace(/^mac=/i, '').trim().toLowerCase(), want);
}

/** Sự kiện Zalo OA: chỉ lấy tin chữ khách gửi (user_send_text); ảnh, sticker… ghi thành dòng mô tả để nhân viên biết */
export function parseZalo(body: Record<string, unknown>): InboundMessage | null {
  const ev = String(body.event_name ?? '');
  if (!ev.startsWith('user_send_')) return null;
  const sender = (body.sender ?? {}) as { id?: string };
  const msg = (body.message ?? {}) as { text?: string; msg_id?: string };
  if (!sender.id || !msg.msg_id) return null;
  const kind = ev.slice('user_send_'.length);
  const text = kind === 'text' ? String(msg.text ?? '').trim() : `[Khách gửi ${ZALO_KIND[kind] ?? kind}]`;
  if (!text) return null;
  return { channel: 'ZALO', externalId: String(sender.id), text: text.slice(0, 4000), providerMessageId: String(msg.msg_id), at: new Date(Number(body.timestamp) || Date.now()) };
}
const ZALO_KIND: Record<string, string> = { image: 'ảnh', sticker: 'nhãn dán', gif: 'ảnh động', link: 'liên kết', audio: 'tin thoại', video: 'video', file: 'tệp', location: 'vị trí', business_card: 'danh thiếp' };

/**
 * Gửi tin tư vấn của OA (openapi.zalo.me/v3.0/oa/message/cs), dùng chung access token OA với ZNS. Zalo chỉ cho gửi
 * trong 48 giờ sau tương tác cuối của khách; ngoài khung thì Zalo báo lỗi, ghi lỗi để nhân viên gọi điện hoặc gửi mẫu ZNS.
 */
export async function sendZaloText(zns: ZnsProvider, userId: string, text: string, http: Fetch = fetch): Promise<SendResult> {
  if (!zns.configured()) return { ok: false, error: 'Chưa cấu hình Zalo OA (ZALO_APP_ID, ZALO_APP_SECRET, ZALO_REFRESH_TOKEN)', permanent: true };
  const body = JSON.stringify({ recipient: { user_id: userId }, message: { text: text.slice(0, 2000) } });
  const call = async (token: string) => {
    const r = await http('https://openapi.zalo.me/v3.0/oa/message/cs', { method: 'POST', headers: { 'content-type': 'application/json', access_token: token }, body });
    return (await r.json().catch(() => ({ error: r.status, message: 'Phản hồi không đọc được' }))) as { error: number; message?: string; data?: { message_id?: string } };
  };
  try {
    let j = await call(await zns.token());
    if (j.error === -216 || j.error === -124) j = await call(await zns.token(true));
    if (j.error === 0) return { ok: true, providerId: j.data?.message_id };
    return { ok: false, error: `Zalo ${j.error}: ${j.message ?? ''}`.trim(), permanent: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------- WhatsApp Cloud API

/** Chữ ký webhook Meta: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, nội dung thô) */
export function verifyWhatsApp(sig: string | undefined, raw: Buffer, secret: string | undefined): boolean {
  if (!sig || !secret) return false;
  const want = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  return safeEq(sig.trim().toLowerCase(), want);
}

/** Một webhook WhatsApp có thể chứa nhiều tin; bỏ qua báo trạng thái gửi (statuses) */
export function parseWhatsApp(body: Record<string, unknown>): InboundMessage[] {
  const out: InboundMessage[] = [];
  const entries = Array.isArray(body.entry) ? (body.entry as { changes?: { value?: Record<string, unknown> }[] }[]) : [];
  for (const e of entries) {
    for (const c of e.changes ?? []) {
      const v = c.value ?? {};
      const contacts = (Array.isArray(v.contacts) ? v.contacts : []) as { wa_id?: string; profile?: { name?: string } }[];
      const msgs = (Array.isArray(v.messages) ? v.messages : []) as { from?: string; id?: string; timestamp?: string; type?: string; text?: { body?: string }; button?: { text?: string }; interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } } }[];
      for (const m of msgs) {
        if (!m.from || !m.id) continue;
        const text =
          m.type === 'text' ? String(m.text?.body ?? '').trim()
          : m.type === 'button' ? String(m.button?.text ?? '').trim()
          : m.type === 'interactive' ? String(m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '').trim()
          : `[Khách gửi ${WA_KIND[m.type ?? ''] ?? m.type ?? 'nội dung khác'}]`;
        if (!text) continue;
        const who = contacts.find((x) => x.wa_id === m.from);
        out.push({ channel: 'WHATSAPP', externalId: m.from, phone: '+' + m.from.replace(/^\+/, ''), displayName: who?.profile?.name ?? null, text: text.slice(0, 4000), providerMessageId: m.id, at: new Date((Number(m.timestamp) || Date.now() / 1000) * 1000) });
      }
    }
  }
  return out;
}
const WA_KIND: Record<string, string> = { image: 'ảnh', sticker: 'nhãn dán', audio: 'tin thoại', video: 'video', document: 'tệp', location: 'vị trí', contacts: 'danh bạ', reaction: 'biểu cảm' };

/** Tin chữ tự do (chỉ trong 24 giờ sau tin cuối của khách; ngoài khung Meta trả lỗi 131047) */
export async function sendWhatsAppText(to: string, text: string, http: Fetch = fetch): Promise<SendResult> {
  if (!(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TOKEN)) return { ok: false, error: 'Chưa cấu hình WhatsApp (WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TOKEN)', permanent: true };
  const v = process.env.WHATSAPP_API_VERSION ?? 'v27.0';
  try {
    const r = await http(`https://graph.facebook.com/${v}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: to.replace(/^\+/, ''), type: 'text', text: { preview_url: true, body: text.slice(0, 4096) } }),
    });
    const j = (await r.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { code?: number; message?: string } };
    if (r.ok && j.messages?.[0]?.id) return { ok: true, providerId: j.messages[0].id };
    return { ok: false, error: `WhatsApp ${j.error?.code ?? r.status}: ${j.error?.message ?? ''}`.trim(), permanent: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
